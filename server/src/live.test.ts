import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { buildApp } from './app.ts';
import { openDb } from './db/index.ts';
import * as repo from './db/repo.ts';

const secretaryAuth = { user: 'admin', password: 'secret', secret: 'sec-key', sessionHours: 12 };

async function loginSecretary(app: ReturnType<typeof buildApp>) {
  const res = await app.inject({
    method: 'POST',
    url: '/api/auth/login',
    payload: { user: 'admin', password: 'secret' },
  });
  return String(res.headers['set-cookie']).split(';')[0];
}

async function loginCrono(app: ReturnType<typeof buildApp>, estaxe: number, pin = '1234') {
  const res = await app.inject({
    method: 'POST',
    url: '/api/crono/pin',
    payload: { pin, estaxe },
  });
  return String(res.headers['set-cookie']).split(';')[0];
}

function seedTwoEventsWithEmptyHeat(db: ReturnType<typeof openDb>) {
  const events = repo.listEvents(db);
  repo.createSwimmer(db, {
    name: 'Ana Silva',
    birthDate: '2000-01-01',
    sex: 'F',
    email: 'ana@ex.org',
    collective: '',
    entries: [
      { eventId: events[0].id, seedCs: 3500 },
      { eventId: events[1].id, seedCs: 3800 },
    ],
  });
  repo.generateHeats(db, 'seeded');
  // Engade unha serie baleira na primeira proba (entre as dúas probas)
  repo.createHeat(db, events[0].id);
  return { events, heats: repo.listHeats(db) };
}

describe('serie en curso global e SSE (TASK-21)', () => {
  it('persiste a serie en curso en SQLite tras reiniciar e salta series baleiras ao avanzar', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'cronoauga-live-'));
    const dbFile = join(dir, 'test.sqlite');
    try {
      const db1 = openDb(dbFile);
      const { heats } = seedTwoEventsWithEmptyHeat(db1);
      const nonEmpty = heats.filter((h) => h.lanes.length > 0);
      expect(heats.some((h) => h.lanes.length === 0)).toBe(true);

      const app1 = buildApp(db1, { auth: secretaryAuth, cronoAuth: { initialPin: '1234' } });
      const sec1 = await loginSecretary(app1);

      const setRes = await app1.inject({
        method: 'PUT',
        url: '/api/secretary/live/heat',
        headers: { cookie: sec1 },
        payload: { heatId: nonEmpty[0].id },
      });
      expect(setRes.statusCode).toBe(200);
      expect(setRes.json().heatId).toBe(nonEmpty[0].id);
      await app1.close();
      db1.close();

      // Reabrir BD simulando reinicio do servidor
      const db2 = openDb(dbFile);
      const app2 = buildApp(db2, { auth: secretaryAuth, cronoAuth: { initialPin: '1234' } });
      const sec2 = await loginSecretary(app2);
      const liveAfterRestart = (
        await app2.inject({ url: '/api/secretary/live', headers: { cookie: sec2 } })
      ).json();
      expect(liveAfterRestart.state.heatId).toBe(nonEmpty[0].id);

      // Avanzar salta a serie baleira e pasa á segunda proba
      const adv = (
        await app2.inject({
          method: 'POST',
          url: '/api/secretary/live/advance',
          headers: { cookie: sec2 },
        })
      ).json();
      expect(adv.heatId).toBe(nonEmpty[1].id);
      expect(adv.eventId).toBe(nonEmpty[1].eventId);

      // Volver atrás á primeira serie
      const back = (
        await app2.inject({
          method: 'PUT',
          url: '/api/secretary/live/heat',
          headers: { cookie: sec2 },
          payload: { heatId: nonEmpty[0].id },
        })
      ).json();
      expect(back.heatId).toBe(nonEmpty[0].id);
      await app2.close();
      db2.close();
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it('octavilla devolve nadador ou estaxe baleira, respecta permisos e bloqueos tras volver atrás', async () => {
    const db = openDb(':memory:');
    const { heats } = seedTwoEventsWithEmptyHeat(db);
    const first = heats.find((h) => h.lanes.length > 0)!;
    const occupiedLane = first.lanes[0].lane;
    const emptyLane = occupiedLane === 1 ? 2 : 1;

    const app = buildApp(db, { auth: secretaryAuth, cronoAuth: { initialPin: '1234' } });
    const sec = await loginSecretary(app);

    // Sen cookie de cronometrador -> 401
    expect((await app.inject(`/api/crono/${occupiedLane}/octavilla`)).statusCode).toBe(401);
    expect((await app.inject('/api/crono/stream')).statusCode).toBe(401);

    await app.inject({
      method: 'PUT',
      url: '/api/secretary/live/heat',
      headers: { cookie: sec },
      payload: { heatId: first.id },
    });

    const cronoOcc = await loginCrono(app, occupiedLane);
    const cronoEmpty = await loginCrono(app, emptyLane);

    // Non pode ler outra estaxe -> 403
    expect(
      (await app.inject({ url: `/api/crono/${emptyLane}/octavilla`, headers: { cookie: cronoOcc } }))
        .statusCode,
    ).toBe(403);

    const occOct = (
      await app.inject({ url: `/api/crono/${occupiedLane}/octavilla`, headers: { cookie: cronoOcc } })
    ).json();
    expect(occOct.active).toBe(true);
    expect(occOct.swimmer.name).toBe('Ana Silva');
    expect(occOct.canSubmit).toBe(true);

    const emptyOct = (
      await app.inject({ url: `/api/crono/${emptyLane}/octavilla`, headers: { cookie: cronoEmpty } })
    ).json();
    expect(emptyOct.active).toBe(true);
    expect(emptyOct.swimmer).toBeNull();

    // Estaxe validada queda bloqueada ata que o secretario a desbloquea
    const now = new Date().toISOString();
    db.prepare(
      `INSERT INTO envio_estaxe (heat_id, estaxe, tipo, tiempo_confirmado_cs, estado, created_at, updated_at)
       VALUES (?, ?, 'tiempo', 3510, 'validado', ?, ?)`,
    ).run(first.id, occupiedLane, now, now);

    const lockedOct = (
      await app.inject({ url: `/api/crono/${occupiedLane}/octavilla`, headers: { cookie: cronoOcc } })
    ).json();
    expect(lockedOct.canSubmit).toBe(false);

    await app.inject({
      method: 'POST',
      url: `/api/secretary/live/heats/${first.id}/lanes/${occupiedLane}/unlock`,
      headers: { cookie: sec },
    });
    const unlockedOct = (
      await app.inject({ url: `/api/crono/${occupiedLane}/octavilla`, headers: { cookie: cronoOcc } })
    ).json();
    expect(unlockedOct.canSubmit).toBe(true);
  });

  it('o canal SSE entrega cambios en tempo real e envía o estado actual ao reconectar', async () => {
    const db = openDb(':memory:');
    const { heats } = seedTwoEventsWithEmptyHeat(db);
    const nonEmpty = heats.filter((h) => h.lanes.length > 0);
    const app = buildApp(db, { auth: secretaryAuth, cronoAuth: { initialPin: '1234' } });
    const address = await app.listen({ port: 0, host: '127.0.0.1' });

    try {
      const secLogin = await fetch(`${address}/api/auth/login`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ user: 'admin', password: 'secret' }),
      });
      const secCookie = secLogin.headers.get('set-cookie')!.split(';')[0];

      const cronoLogin = await fetch(`${address}/api/crono/pin`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ pin: '1234', estaxe: 1 }),
      });
      const cronoCookie = cronoLogin.headers.get('set-cookie')!.split(';')[0];

      // Primeira conexión SSE
      const ctrl1 = new AbortController();
      const res1 = await fetch(`${address}/api/crono/stream`, {
        headers: { cookie: cronoCookie },
        signal: ctrl1.signal,
      });
      expect(res1.status).toBe(200);
      const reader1 = res1.body!.getReader();
      const dec = new TextDecoder();

      const firstChunk = dec.decode((await reader1.read()).value);
      expect(firstChunk).toContain('"heatId":null');

      // O secretario cambia a serie en curso
      await fetch(`${address}/api/secretary/live/heat`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json', cookie: secCookie },
        body: JSON.stringify({ heatId: nonEmpty[0].id }),
      });

      const updateChunk = dec.decode((await reader1.read()).value);
      expect(updateChunk).toContain(`"heatId":${nonEmpty[0].id}`);
      ctrl1.abort();

      // Mentres o cliente está desconectado, o secretario avanza á seguinte serie
      await fetch(`${address}/api/secretary/live/advance`, {
        method: 'POST',
        headers: { cookie: secCookie },
      });

      // Ao reconectar recibe inmediatamente a nova serie en curso
      const ctrl2 = new AbortController();
      const res2 = await fetch(`${address}/api/crono/stream`, {
        headers: { cookie: cronoCookie },
        signal: ctrl2.signal,
      });
      const reader2 = res2.body!.getReader();
      const reconChunk = dec.decode((await reader2.read()).value);
      expect(reconChunk).toContain(`"heatId":${nonEmpty[1].id}`);
      ctrl2.abort();
    } finally {
      await app.close();
    }
  });
});
