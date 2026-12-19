import {
  centerOutLanes,
  classify,
  finalTime,
  getStrategy,
  heatRank,
  type Category,
  type Edition,
  type EventDef,
  type FinalTimeRule,
  type HeatEntry,
  type HeatGroup,
  type HeatGrouping,
  type ResultRow,
  type ResultStatus,
  type Sex,
} from '@auga/shared';
import { tx, type Db } from './index.ts';

type Row = Record<string, unknown>;
const all = <T>(db: Db, sql: string, ...p: (string | number | null)[]) => db.prepare(sql).all(...p) as T[];
const get = <T>(db: Db, sql: string, ...p: (string | number | null)[]) =>
  db.prepare(sql).get(...p) as T | undefined;

export const nameKey = (name: string) =>
  name
    .normalize('NFD')
    .replace(/\p{Diacritic}/gu, '')
    .replace(/\s+/g, ' ')
    .trim()
    .toLowerCase();

// ---------- Edición e probas ----------

export function getEdition(db: Db): Edition {
  return get<Edition>(
    db,
    `SELECT id, name, event_date AS eventDate, senior_from_year AS seniorFromYear,
            max_entries AS maxEntries, lanes FROM edition WHERE active = 1`,
  )!;
}

export function updateEdition(db: Db, e: Partial<Omit<Edition, 'id'>>) {
  const cur = getEdition(db);
  const n = { ...cur, ...e };
  db.prepare(
    `UPDATE edition SET name=?, event_date=?, senior_from_year=?, max_entries=?, lanes=? WHERE id=?`,
  ).run(n.name, n.eventDate, n.seniorFromYear, n.maxEntries, n.lanes, cur.id);
  reclassify(db);
  return getEdition(db);
}

export const listEvents = (db: Db) =>
  all<EventDef>(db, 'SELECT id, name, ord FROM event WHERE edition_id = ? ORDER BY ord', getEdition(db).id);

// ---------- Nadadores ----------

export interface ImportRow {
  name: string;
  birthDate: string | null;
  sex: Sex;
  email: string;
  collective: string;
  events: { eventName: string; seedCs: number | null }[];
}

export interface SwimmerView {
  id: number;
  name: string;
  birthDate: string | null;
  sex: Sex;
  email: string;
  collective: string;
  category: Category;
  categoryManual: boolean;
  outOfCompetition: boolean;
  entries: { entryId: number; eventId: number; seedCs: number | null }[];
}

export function listSwimmers(db: Db): SwimmerView[] {
  const swimmers = all<Row>(
    db,
    `SELECT id, name, birth_date AS birthDate, sex, email, collective, category,
            category_manual AS categoryManual, out_of_competition AS outOfCompetition
     FROM swimmer WHERE edition_id = ? ORDER BY name COLLATE NOCASE`,
    getEdition(db).id,
  );
  const entries = all<Row>(
    db,
    'SELECT id AS entryId, swimmer_id AS swimmerId, event_id AS eventId, seed_cs AS seedCs FROM entry',
  );
  return swimmers.map((s) => ({
    ...(s as unknown as SwimmerView),
    categoryManual: !!s.categoryManual,
    outOfCompetition: !!s.outOfCompetition,
    entries: entries
      .filter((e) => e.swimmerId === s.id)
      .map((e) => ({
        entryId: e.entryId as number,
        eventId: e.eventId as number,
        seedCs: e.seedCs as number | null,
      })),
  }));
}

/** Inserta ou actualiza por (email, nome normalizado). Sincroniza as inscricións de cada nadador. */
export function upsertSwimmers(db: Db, rows: ImportRow[]) {
  const ed = getEdition(db);
  const events = new Map(listEvents(db).map((e) => [e.name, e.id]));
  let created = 0;
  let updated = 0;
  tx(db, () => {
    for (const r of rows) {
      const key = nameKey(r.name);
      const { category, outOfCompetition } = classify(r.birthDate, r.collective, ed);
      const existing = get<{ id: number; manual: number }>(
        db,
        'SELECT id, category_manual AS manual FROM swimmer WHERE edition_id=? AND email=? AND name_key=?',
        ed.id,
        r.email,
        key,
      );
      let id: number;
      if (existing) {
        id = existing.id;
        db.prepare(
          `UPDATE swimmer SET name=?, birth_date=?, sex=?, collective=?, out_of_competition=?,
             category = CASE WHEN category_manual = 1 THEN category ELSE ? END WHERE id=?`,
        ).run(r.name, r.birthDate, r.sex, r.collective, +outOfCompetition, category, id);
        updated++;
      } else {
        id = Number(
          db
            .prepare(
              `INSERT INTO swimmer (edition_id, name, name_key, birth_date, sex, email, collective, category, out_of_competition)
               VALUES (?,?,?,?,?,?,?,?,?)`,
            )
            .run(ed.id, r.name, key, r.birthDate, r.sex, r.email, r.collective, category, +outOfCompetition)
            .lastInsertRowid,
        );
        created++;
      }
      syncEntries(
        db,
        id,
        r.events
          .filter((e) => events.has(e.eventName))
          .map((e) => ({ eventId: events.get(e.eventName)!, seedCs: e.seedCs })),
      );
    }
  });
  return { created, updated };
}

/** Deixa as inscricións do nadador en `wanted`: conserva as existentes (e as súas series e tempos). */
function syncEntries(db: Db, swimmerId: number, wanted: { eventId: number; seedCs: number | null }[]) {
  const ids = wanted.map((e) => e.eventId);
  for (const cur of all<{ id: number; eventId: number }>(
    db,
    'SELECT id, event_id AS eventId FROM entry WHERE swimmer_id=?',
    swimmerId,
  ))
    if (!ids.includes(cur.eventId)) db.prepare('DELETE FROM entry WHERE id=?').run(cur.id);
  for (const e of wanted)
    db.prepare(
      `INSERT INTO entry (swimmer_id, event_id, seed_cs) VALUES (?,?,?)
       ON CONFLICT (swimmer_id, event_id) DO UPDATE SET seed_cs = excluded.seed_cs`,
    ).run(swimmerId, e.eventId, e.seedCs);
  removeEmptyHeats(db);
}

function removeEmptyHeats(db: Db) {
  // as bloqueadas consérvanse aínda que queden baleiras (p. ex. series creadas a man)
  if (
    db.prepare('DELETE FROM heat WHERE locked=0 AND id NOT IN (SELECT heat_id FROM heat_lane)').run().changes
  )
    renumberHeats(db);
}

/**
 * Numeración absoluta: as series quedan 1..N seguidas na orde de celebración das probas e, dentro
 * de cada proba, na orde de `heatRank` (adultos F, M, mixta; Infantil; baleiras) conservando a orde
 * que xa tiñan dentro de cada grupo. Sen reiniciar por proba, sexo ou categoría. O título recolle o número.
 */
function renumberHeats(db: Db) {
  const heats = all<{
    id: number;
    title: string;
    ord: number;
    number: number;
    sex: HeatGroup;
    category: Category | null;
    empty: number;
  }>(
    db,
    `SELECT h.id, h.title, e.ord, h.number, h.sex, h.category,
            NOT EXISTS (SELECT 1 FROM heat_lane l WHERE l.heat_id = h.id) AS empty
     FROM heat h JOIN event e ON e.id = h.event_id
     WHERE e.edition_id = ?`,
    getEdition(db).id,
  ).sort(
    (a, b) =>
      a.ord - b.ord ||
      heatRank({ ...a, empty: !!a.empty }) - heatRank({ ...b, empty: !!b.empty }) ||
      a.number - b.number ||
      a.id - b.id,
  );
  // en dous pasos por se hai restricións de unicidade sobre o número
  const set = db.prepare('UPDATE heat SET number=?, title=? WHERE id=?');
  heats.forEach((h, i) => set.run(-(i + 1), h.title, h.id));
  heats.forEach((h, i) => set.run(i + 1, h.title.replace(/^Serie \d+/, `Serie ${i + 1}`), h.id));
}

/** Datos editables dun nadador. `category: null` = calculada; un valor = fixada a man. */
export interface SwimmerInput {
  name: string;
  birthDate: string | null;
  sex: Sex;
  email: string;
  collective: string;
  category?: Category | null;
  entries: { eventId: number; seedCs: number | null }[];
}

export class DuplicateSwimmerError extends Error {
  constructor() {
    super('Xa hai unha persoa inscrita con ese nome e email');
  }
}

function saveSwimmer(db: Db, id: number | null, p: SwimmerInput): number {
  const ed = getEdition(db);
  const key = nameKey(p.name);
  const dup = get<{ id: number }>(
    db,
    'SELECT id FROM swimmer WHERE edition_id=? AND email=? AND name_key=? AND id IS NOT ?',
    ed.id,
    p.email,
    key,
    id,
  );
  if (dup) throw new DuplicateSwimmerError();
  const auto = classify(p.birthDate, p.collective, ed);
  const category = p.category ?? auto.category;
  const manual = +(p.category != null);
  const values = [
    p.name,
    key,
    p.birthDate,
    p.sex,
    p.email,
    p.collective,
    category,
    manual,
    +auto.outOfCompetition,
  ];
  let swimmerId = id;
  tx(db, () => {
    if (swimmerId == null)
      swimmerId = Number(
        db
          .prepare(
            `INSERT INTO swimmer (name, name_key, birth_date, sex, email, collective, category, category_manual,
               out_of_competition, edition_id) VALUES (?,?,?,?,?,?,?,?,?,?)`,
          )
          .run(...values, ed.id).lastInsertRowid,
      );
    else
      db.prepare(
        `UPDATE swimmer SET name=?, name_key=?, birth_date=?, sex=?, email=?, collective=?, category=?,
           category_manual=?, out_of_competition=? WHERE id=?`,
      ).run(...values, swimmerId);
    syncEntries(db, swimmerId, p.entries);
  });
  return swimmerId!;
}

export const createSwimmer = (db: Db, p: SwimmerInput) => saveSwimmer(db, null, p);

/** Edición completa (formulario) ou parcial (só categoría / fóra de concurso, desde a táboa). */
export function updateSwimmer(db: Db, id: number, p: Partial<SwimmerInput> & { outOfCompetition?: boolean }) {
  if (p.name != null) {
    saveSwimmer(db, id, p as SwimmerInput);
    return;
  }
  if (p.category)
    db.prepare('UPDATE swimmer SET category=?, category_manual=1 WHERE id=?').run(p.category, id);
  if (p.outOfCompetition != null)
    db.prepare('UPDATE swimmer SET out_of_competition=? WHERE id=?').run(+p.outOfCompetition, id);
}

/** Borra o nadador coas súas inscricións, estaxes e tempos; as series que quedan baleiras tamén. */
export function deleteSwimmer(db: Db, id: number) {
  tx(db, () => {
    db.prepare('DELETE FROM swimmer WHERE id=?').run(id);
    removeEmptyHeats(db);
  });
}

/** Borra todos os inscritos da edición activa e as súas series. */
export function deleteAllSwimmers(db: Db) {
  const ed = getEdition(db);
  tx(db, () => {
    db.prepare('DELETE FROM swimmer WHERE edition_id=?').run(ed.id);
    removeEmptyHeats(db);
  });
}

function reclassify(db: Db) {
  const ed = getEdition(db);
  for (const s of all<Row>(
    db,
    'SELECT id, birth_date, collective, category_manual FROM swimmer WHERE edition_id=?',
    ed.id,
  )) {
    const c = classify(s.birth_date as string | null, s.collective as string, ed);
    db.prepare(
      'UPDATE swimmer SET out_of_competition=?, category = CASE WHEN category_manual=1 THEN category ELSE ? END WHERE id=?',
    ).run(+c.outOfCompetition, c.category, s.id as number);
  }
}

// ---------- Series ----------

export interface HeatView {
  id: number;
  eventId: number;
  sex: HeatGroup;
  category: Category | null;
  number: number;
  title: string;
  locked: boolean;
  lanes: {
    lane: number;
    entryId: number;
    swimmerId: number;
    name: string;
    sex: Sex;
    category: Category;
    birthDate: string | null;
    seedCs: number | null;
  }[];
}

export function listHeats(db: Db): HeatView[] {
  const heats = all<Row>(
    db,
    `SELECT h.id, h.event_id AS eventId, h.sex, h.category, h.number, h.title, h.locked
     FROM heat h JOIN event e ON e.id = h.event_id WHERE e.edition_id = ? ORDER BY e.ord, h.number`,
    getEdition(db).id,
  );
  const lanes = all<Row & HeatView['lanes'][number]>(
    db,
    `SELECT hl.heat_id AS heatId, hl.lane, hl.entry_id AS entryId, s.id AS swimmerId, s.name, s.sex, s.category,
            s.birth_date AS birthDate, en.seed_cs AS seedCs
     FROM heat_lane hl JOIN entry en ON en.id = hl.entry_id JOIN swimmer s ON s.id = en.swimmer_id ORDER BY hl.lane`,
  );
  return heats.map((h) => ({
    ...(h as unknown as HeatView),
    locked: !!h.locked,
    lanes: lanes
      .filter((l) => l.heatId === h.id)
      .map(({ lane, entryId, swimmerId, name, sex, category, birthDate, seedCs }) => ({
        lane,
        entryId,
        swimmerId,
        name,
        sex,
        category,
        birthDate,
        seedCs,
      })),
  }));
}

/** Rexenera as series non bloqueadas (de todas as probas ou dunha). */
export function generateHeats(db: Db, strategyId: string, eventId?: number, grouping?: HeatGrouping) {
  const ed = getEdition(db);
  const events = listEvents(db).filter((e) => !eventId || e.id === eventId);
  tx(db, () => {
    for (const ev of events) db.prepare('DELETE FROM heat WHERE event_id=? AND locked=0').run(ev.id);
    const used = new Map<number, Set<number>>();
    for (const h of all<{ eventId: number; number: number }>(
      db,
      'SELECT event_id AS eventId, number FROM heat',
    ))
      used.set(h.eventId, (used.get(h.eventId) ?? new Set()).add(h.number));
    const entries = all<HeatEntry>(
      db,
      `SELECT en.id AS entryId, en.event_id AS eventId, e.name AS eventName, s.sex, s.category,
              en.seed_cs AS seedCs
       FROM entry en JOIN event e ON e.id = en.event_id JOIN swimmer s ON s.id = en.swimmer_id
       WHERE en.id NOT IN (SELECT entry_id FROM heat_lane) AND e.edition_id = ?`,
      ed.id,
    ).filter((e) => events.some((ev) => ev.id === e.eventId));
    for (const h of getStrategy(strategyId).generate(entries, {
      lanes: ed.lanes,
      grouping,
      usedNumbers: used,
    })) {
      const heatId = db
        .prepare('INSERT INTO heat (event_id, sex, category, number, title) VALUES (?,?,?,?,?)')
        .run(h.eventId, h.sex, h.category, h.number, h.title).lastInsertRowid;
      for (const l of h.lanes)
        db.prepare('INSERT INTO heat_lane (heat_id, lane, entry_id) VALUES (?,?,?)').run(
          heatId,
          l.lane,
          l.entryId,
        );
    }
    renumberHeats(db);
  });
}

export const setHeatLocked = (db: Db, heatId: number, locked: boolean) =>
  db.prepare('UPDATE heat SET locked=? WHERE id=?').run(+locked, heatId);

export class HeatEditError extends Error {}

const heatOf = (db: Db, heatId: number) =>
  get<{ id: number; eventId: number }>(db, 'SELECT id, event_id AS eventId FROM heat WHERE id=?', heatId);

/**
 * Move unha inscrición a unha serie da mesma proba sen substituír nunca a ninguén.
 * - `lane` = punto de inserción: antes da estaxe `lane` (estaxes+1 = despois da última). Se esa estaxe está
 *   libre ocúpase; se non, os nadadores entre o punto e a estaxe libre máis próxima desprázanse unha estaxe.
 * - Sen `lane`: primeira estaxe libre do centro cara fóra.
 * - Serie chea (todas as estaxes da piscina): erro.
 * As series tocadas quedan bloqueadas para que rexenerar non desfaga a edición manual, e renumérase.
 */
export function moveEntry(db: Db, entryId: number, heatId: number, lane?: number | null) {
  tx(db, () => {
    const target = heatOf(db, heatId);
    const entry = get<{ eventId: number }>(db, 'SELECT event_id AS eventId FROM entry WHERE id=?', entryId);
    if (!target || !entry) throw new HeatEditError('Serie ou inscrición non atopada');
    if (target.eventId !== entry.eventId)
      throw new HeatEditError('Só se pode mover a unha serie da mesma proba');
    const lanes = getEdition(db).lanes;
    const from = get<{ heatId: number }>(db, 'SELECT heat_id AS heatId FROM heat_lane WHERE entry_id=?', entryId);
    const taken = new Map(
      all<{ lane: number; entryId: number }>(
        db,
        'SELECT lane, entry_id AS entryId FROM heat_lane WHERE heat_id=? AND entry_id<>?',
        heatId,
        entryId,
      ).map((l) => [l.lane, l.entryId]),
    );
    const free = Array.from({ length: lanes }, (_, i) => i + 1).filter((n) => !taken.has(n));
    if (!free.length) throw new HeatEditError('A serie está completa');
    db.prepare('DELETE FROM heat_lane WHERE entry_id=?').run(entryId);
    let at: number;
    if (lane == null) at = centerOutLanes(lanes).find((n) => !taken.has(n))!;
    else {
      const gap = Math.min(Math.max(1, Math.floor(lane)), lanes + 1);
      // estaxe libre máis próxima ao punto de inserción (a igual distancia, cara abaixo)
      const dist = (f: number) => (f >= gap ? f - gap : gap - 1 - f);
      const f = free.reduce((best, n) => (dist(n) < dist(best) ? n : best));
      const shift = db.prepare('UPDATE heat_lane SET lane=? WHERE heat_id=? AND lane=?');
      if (f >= gap) {
        for (let n = f - 1; n >= gap; n--) shift.run(n + 1, heatId, n);
        at = gap;
      } else {
        for (let n = f + 1; n <= gap - 1; n++) shift.run(n - 1, heatId, n);
        at = gap - 1;
      }
    }
    db.prepare('INSERT INTO heat_lane (heat_id, lane, entry_id) VALUES (?,?,?)').run(heatId, at, entryId);
    db.prepare('UPDATE heat SET locked=1 WHERE id IN (?, ?)').run(heatId, from?.heatId ?? -1);
    renumberHeats(db);
  });
}

/** Engade unha serie baleira (mixta, bloqueada) ao final da proba. */
export function createHeat(db: Db, eventId: number) {
  const ev = listEvents(db).find((e) => e.id === eventId);
  if (!ev) throw new HeatEditError('Proba non atopada');
  tx(db, () => {
    const { n } = get<{ n: number }>(
      db,
      'SELECT COALESCE(MAX(number), 0) + 1 AS n FROM heat WHERE event_id=?',
      eventId,
    )!;
    db.prepare('INSERT INTO heat (event_id, sex, category, number, title, locked) VALUES (?,?,?,?,?,1)').run(
      eventId,
      'X',
      null,
      n,
      `Serie ${n}: ${ev.name}`,
    );
    renumberHeats(db);
  });
}

/** Borra unha serie; só se está baleira. */
export function deleteHeat(db: Db, heatId: number) {
  tx(db, () => {
    if (get(db, 'SELECT 1 AS x FROM heat_lane WHERE heat_id=?', heatId))
      throw new HeatEditError('Só se poden borrar series baleiras');
    db.prepare('DELETE FROM heat WHERE id=?').run(heatId);
    renumberHeats(db);
  });
}

// ---------- Tempos e resultados ----------

export interface TimingInput {
  readings: (number | null)[];
  status?: ResultStatus;
  manualCs?: number | null;
}

export function saveTiming(db: Db, entryId: number, input: TimingInput, rule: FinalTimeRule) {
  tx(db, () => {
    db.prepare('DELETE FROM timing WHERE entry_id=?').run(entryId);
    input.readings.forEach((t, i) => {
      if (t != null)
        db.prepare('INSERT INTO timing (entry_id, timer, time_cs) VALUES (?,?,?)').run(entryId, i + 1, t);
    });
    const status = input.status ?? 'OK';
    const manual = input.manualCs != null;
    const time =
      status === 'OK'
        ? manual
          ? input.manualCs!
          : finalTime(
              input.readings.filter((x): x is number => x != null),
              rule,
            )
        : null;
    if (status === 'OK' && time == null) db.prepare('DELETE FROM result WHERE entry_id=?').run(entryId);
    else
      db.prepare(
        `INSERT INTO result (entry_id, time_cs, status, source) VALUES (?,?,?,?)
         ON CONFLICT (entry_id) DO UPDATE SET time_cs=excluded.time_cs, status=excluded.status, source=excluded.source`,
      ).run(entryId, time, status, manual ? 'manual' : 'auto');
  });
}

export function heatTiming(db: Db, heatId: number) {
  const heat = listHeats(db).find((h) => h.id === heatId);
  if (!heat) return null;
  return {
    ...heat,
    lanes: heat.lanes.map((l) => ({
      ...l,
      readings: all<{ timer: number; timeCs: number }>(
        db,
        'SELECT timer, time_cs AS timeCs FROM timing WHERE entry_id=?',
        l.entryId,
      ),
      result:
        get<{ timeCs: number | null; status: ResultStatus; source: string }>(
          db,
          'SELECT time_cs AS timeCs, status, source FROM result WHERE entry_id=?',
          l.entryId,
        ) ?? null,
    })),
  };
}

export function resultRows(db: Db): ResultRow[] {
  return all<Row>(
    db,
    `SELECT en.id AS entryId, s.id AS swimmerId, s.name, s.sex, s.category, s.out_of_competition AS ooc,
            en.event_id AS eventId, r.time_cs AS timeCs, r.status, ee.foto_path AS photoFilename
     FROM entry en
     JOIN swimmer s ON s.id = en.swimmer_id
     LEFT JOIN result r ON r.entry_id = en.id
     LEFT JOIN heat_lane hl ON hl.entry_id = en.id
     LEFT JOIN envio_estaxe ee ON ee.heat_id = hl.heat_id AND ee.estaxe = hl.lane
     WHERE s.edition_id = ? AND (s.insitu = 0 OR s.insitu_confirmed = 1)`,
    getEdition(db).id,
  ).map(({ ooc, ...r }) => ({ ...(r as unknown as ResultRow), outOfCompetition: !!ooc }));
}

// ---------- Axustes ----------

export function getSetting<T>(db: Db, key: string, def: T): T {
  const r = get<{ value: string }>(db, 'SELECT value FROM setting WHERE key=?', key);
  return r ? { ...def, ...JSON.parse(r.value) } : def;
}

export const setSetting = (db: Db, key: string, value: unknown) =>
  db
    .prepare(
      'INSERT INTO setting (key, value) VALUES (?,?) ON CONFLICT (key) DO UPDATE SET value=excluded.value',
    )
    .run(key, JSON.stringify(value));
