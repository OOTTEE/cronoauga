import { describe, expect, it } from 'vitest';
import { openDb } from './index.ts';
import * as repo from './repo.ts';

const swimmer = (name: string, events: string[], extra: Partial<repo.ImportRow> = {}): repo.ImportRow => ({
  name,
  birthDate: '1990-01-01',
  sex: 'F',
  email: `${name}@x.gl`,
  collective: 'Externo',
  events: events.map((eventName, i) => ({ eventName, seedCs: 3000 + i })),
  ...extra,
});

function seeded(n = 3) {
  const db = openDb(':memory:');
  repo.upsertSwimmers(
    db,
    Array.from({ length: n }, (_, i) => swimmer(`N${i}`, ['50m Libres'])),
  );
  return db;
}

describe('repo', () => {
  it('crea o esquema cunha edición activa e as 4 probas', () => {
    const db = openDb(':memory:');
    expect(repo.listEvents(db).map((e) => e.name)).toEqual([
      '50m Bolboreta',
      '50m Costas',
      '50m Braza',
      '50m Libres',
    ]);
    expect(repo.getEdition(db)).toMatchObject({ seniorFromYear: 1987, lanes: 8, maxEntries: 100 });
  });

  it('reimportar actualiza sen duplicar e sincroniza as inscricións', () => {
    const db = openDb(':memory:');
    repo.upsertSwimmers(db, [swimmer('Ana', ['50m Libres', '50m Braza'])]);
    const r = repo.upsertSwimmers(db, [swimmer(' ana ', ['50m Libres'], { email: 'Ana@x.gl' })]);
    expect(r).toEqual({ created: 0, updated: 1 });
    expect(repo.listSwimmers(db).map((s) => s.entries.length)).toEqual([1]);
  });

  it('rexenerar series mantén as bloqueadas', () => {
    const db = seeded();
    repo.generateHeats(db, 'seeded');
    const [h] = repo.listHeats(db);
    repo.setHeatLocked(db, h.id, true);
    repo.upsertSwimmers(db, [swimmer('Nova', ['50m Libres'])]);
    repo.generateHeats(db, 'seeded');
    const heats = repo.listHeats(db);
    expect(heats.find((x) => x.id === h.id)?.lanes).toEqual(h.lanes);
    expect(heats.map((x) => x.number)).toEqual([1, 2]);
  });

  it('numera as series de forma absoluta aínda rexenerando unha soa proba', () => {
    const db = openDb(':memory:');
    repo.upsertSwimmers(db, [
      swimmer('A', ['50m Bolboreta', '50m Libres']),
      swimmer('B', ['50m Costas'], { sex: 'M' }),
    ]);
    repo.generateHeats(db, 'seeded');
    repo.generateHeats(db, 'legacy', repo.listEvents(db)[3].id);
    expect(repo.listHeats(db).map((h) => h.title)).toEqual([
      'Serie 1 - 50m Bolboreta - Feminino',
      'Serie 2 - 50m Costas - Masculino',
      'Serie 3: 50m Libres Feminino',
    ]);
  });

  it('mover a unha estaxe ocupada insire sen substituír, desprazando cara á estaxe libre máis próxima', () => {
    const db = seeded(6);
    repo.generateHeats(db, 'legacy'); // dúas series de 3 nas estaxes 3, 4, 5
    const [a, b] = repo.listHeats(db);
    const moved = a.lanes[0].entryId;
    repo.moveEntry(db, moved, b.id, 4); // entre as estaxes 3 e 4; a libre máis próxima é a 2
    const lanesOf = (h: repo.HeatView) => Object.fromEntries(h.lanes.map((l) => [l.lane, l.entryId]));
    const before = lanesOf(b);
    expect(lanesOf(repo.listHeats(db)[1])).toEqual({ 2: before[3], 3: moved, 4: before[4], 5: before[5] });
  });

  it('non deixa mover a unha serie chea (todas as estaxes da piscina)', () => {
    const db = seeded(9);
    repo.generateHeats(db, 'seeded'); // 8 + 1
    const [one, full] = repo.listHeats(db);
    expect(() => repo.moveEntry(db, one.lanes[0].entryId, full.id, 1)).toThrow('A serie está completa');
  });

  it('mover a unha serie sen indicar estaxe ocupa a primeira libre e bloquea as series tocadas', () => {
    const db = seeded(6);
    repo.generateHeats(db, 'legacy');
    const [a, b] = repo.listHeats(db);
    repo.moveEntry(db, a.lanes[0].entryId, b.id);
    const [a2, b2] = repo.listHeats(db);
    expect(b2.lanes.find((l) => l.entryId === a.lanes[0].entryId)?.lane).toBe(6);
    expect([a2.locked, b2.locked]).toEqual([true, true]);
  });

  it('non deixa mover a unha serie doutra proba', () => {
    const db = openDb(':memory:');
    repo.upsertSwimmers(db, [swimmer('A', ['50m Libres', '50m Braza'])]);
    repo.generateHeats(db, 'legacy');
    const [braza, libres] = repo.listHeats(db);
    expect(() => repo.moveEntry(db, libres.lanes[0].entryId, braza.id, 1)).toThrow(repo.HeatEditError);
  });

  it('crea series baleiras e só deixa borrar as baleiras', () => {
    const db = seeded(1);
    repo.generateHeats(db, 'legacy');
    repo.createHeat(db, repo.listEvents(db)[3].id);
    const [full, empty] = repo.listHeats(db);
    expect(empty).toMatchObject({ number: 2, title: 'Serie 2: 50m Libres', lanes: [], locked: true });
    expect(() => repo.deleteHeat(db, full.id)).toThrow(repo.HeatEditError);
    repo.deleteHeat(db, empty.id);
    expect(repo.listHeats(db)).toHaveLength(1);
  });

  it('ao editar reordena cada proba: adultos, infantil e baleiras ao final', () => {
    const db = openDb(':memory:');
    repo.upsertSwimmers(db, [
      swimmer('A', ['50m Libres']),
      swimmer('B', ['50m Libres'], { sex: 'M' }),
      swimmer('C', ['50m Libres'], { birthDate: '2016-01-01' }),
    ]);
    repo.generateHeats(db, 'legacy');
    repo.createHeat(db, repo.listEvents(db)[3].id);
    const males = repo.listHeats(db).find((h) => h.sex === 'M')!;
    repo.moveEntry(db, males.lanes[0].entryId, repo.listHeats(db)[3].id);
    expect(repo.listHeats(db).map((h) => h.title)).toEqual([
      'Serie 1: 50m Libres Feminino',
      'Serie 2: 50m Libres',
      'Serie 3: 50m Libres Infantil Mixta',
      'Serie 4: 50m Libres Masculino',
    ]);
  });

  it('gardar lecturas calcula o resultado coa regra', () => {
    const db = seeded(1);
    const [{ entryId }] = repo.resultRows(db);
    repo.saveTiming(db, entryId, { readings: [3500, 3400, 3450] }, 'median');
    expect(repo.resultRows(db)[0]).toMatchObject({ timeCs: 3450, status: 'OK' });
  });

  it('un DNS garda o estado sen tempo', () => {
    const db = seeded(1);
    const [{ entryId }] = repo.resultRows(db);
    repo.saveTiming(db, entryId, { readings: [3500], status: 'DNS' }, 'median');
    expect(repo.resultRows(db)[0]).toMatchObject({ timeCs: null, status: 'DNS' });
  });

  describe('xestión manual de inscritos', () => {
    const input = (extra: Partial<repo.SwimmerInput> = {}): repo.SwimmerInput => ({
      name: 'Ana',
      birthDate: '1990-01-01',
      sex: 'F',
      email: 'ana@x.gl',
      collective: 'Externo',
      entries: [{ eventId: 4, seedCs: 3000 }],
      ...extra,
    });

    it('dá de alta e edita todos os campos conservando as inscricións que seguen', () => {
      const db = openDb(':memory:');
      const id = repo.createSwimmer(db, input());
      const [entry] = repo.listSwimmers(db)[0].entries;
      repo.updateSwimmer(
        db,
        id,
        input({
          name: 'Ana Pérez',
          birthDate: '1980-01-01',
          sex: 'M',
          email: 'ap@x.gl',
          entries: [
            { eventId: 4, seedCs: 2900 },
            { eventId: 1, seedCs: null },
          ],
        }),
      );
      const [s] = repo.listSwimmers(db);
      expect(s).toMatchObject({ name: 'Ana Pérez', sex: 'M', email: 'ap@x.gl', category: 'Máster' });
      expect(s.entries).toContainEqual({ entryId: entry.entryId, eventId: 4, seedCs: 2900 });
      expect(s.entries).toHaveLength(2);
    });

    it('non deixa crear dúas persoas co mesmo nome e email', () => {
      const db = openDb(':memory:');
      repo.createSwimmer(db, input());
      expect(() => repo.createSwimmer(db, input({ name: ' ana ' }))).toThrow(repo.DuplicateSwimmerError);
    });

    it('eliminar un inscrito borra as súas series se quedan baleiras', () => {
      const db = seeded(1);
      repo.generateHeats(db, 'seeded');
      repo.deleteSwimmer(db, repo.listSwimmers(db)[0].id);
      expect([repo.listSwimmers(db), repo.listHeats(db)]).toEqual([[], []]);
    });

    it('eliminar todos baleira inscritos e series', () => {
      const db = seeded(5);
      repo.generateHeats(db, 'legacy');
      repo.deleteAllSwimmers(db);
      expect([repo.listSwimmers(db), repo.listHeats(db), repo.resultRows(db)]).toEqual([[], [], []]);
    });
  });
});
