import { existsSync, mkdtempSync, readdirSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { buildApp } from './app.ts';
import { openDb } from './db/index.ts';
import * as repo from './db/repo.ts';
import { FakeTimeReader } from './timeReader.ts';

const secretaryAuth = { user: 'admin', password: 'secret', secret: 'sec-key', sessionHours: 12 };

async function loginSecretary(app: ReturnType<typeof buildApp>) {
  const res = await app.inject({
    method: 'POST',
    url: '/api/auth/login',
    payload: { user: 'admin', password: 'secret' },
  });
  return String(res.headers['set-cookie']).split(';')[0];
}

async function loginCrono(app: ReturnType<typeof buildApp>, estaxe: number) {
  const res = await app.inject({
    method: 'POST',
    url: '/api/crono/pin',
    payload: { pin: '1234', estaxe },
  });
  return String(res.headers['set-cookie']).split(';')[0];
}

function seedHeatsWithEmpty(db: ReturnType<typeof openDb>) {
  const events = repo.listEvents(db);
  repo.updateEdition(db, { eventDate: '2026-06-01', seniorFromYear: 1987 });
  repo.createSwimmer(db, {
    name: 'Marta Gómez',
    birthDate: '1998-04-01',
    sex: 'F',
    email: 'marta@ex.org',
    collective: '',
    entries: [
      { eventId: events[0].id, seedCs: 3400 },
      { eventId: events[1].id, seedCs: 3800 },
    ],
  });
  repo.createSwimmer(db, {
    name: 'Sofía Díaz',
    birthDate: '1995-05-01',
    sex: 'F',
    email: 'sofia@ex.org',
    collective: '',
    entries: [{ eventId: events[0].id, seedCs: 3500 }],
  });
  repo.generateHeats(db, 'seeded');
  // Serie baleira no medio (entre proba 1 e proba 2)
  repo.createHeat(db, events[0].id);
  return { events, heats: repo.listHeats(db) };
}

describe('panel de validación do secretario (TASK-24)', () => {
  it('aceptar, corrixir (válido/inválido), rexeitar, desbloquear, aprobación bloqueada e aprobar serie con avance e evidencia', async () => {
    const photosDir = mkdtempSync(join(tmpdir(), 'crono-val-'));
    try {
      const db = openDb(':memory:');
      const { heats } = seedHeatsWithEmpty(db);
      const nonEmpty = heats.filter((h) => h.lanes.length > 0);
      const h1 = nonEmpty[0];
      const h2 = nonEmpty[1];
      const laneA = h1.lanes[0].lane;
      const laneB = h1.lanes[1].lane;

      const app = buildApp(db, {
        auth: secretaryAuth,
        cronoAuth: { initialPin: '1234' },
        photosDir,
        timeReader: new FakeTimeReader({ time: '00:34.10', confidence: 0.96 }),
      });
      const sec = await loginSecretary(app);
      await app.inject({
        method: 'PUT',
        url: '/api/secretary/live/heat',
        headers: { cookie: sec },
        payload: { heatId: h1.id },
      });

      const cronoA = await loginCrono(app, laneA);
      const cronoB = await loginCrono(app, laneB);

      // Crono A sobe foto e envía tempo
      const fakeJpg = Buffer.from([0xff, 0xd8, 0xff, 0xd9]);
      const readA = (
        await app.inject({
          method: 'POST',
          url: `/api/crono/${laneA}/read`,
          headers: { cookie: cronoA },
          payload: { imageBase64: fakeJpg.toString('base64') },
        })
      ).json();
      await app.inject({
        method: 'POST',
        url: `/api/crono/${laneA}/envio`,
        headers: { cookie: cronoA },
        payload: {
          heatId: h1.id,
          tipo: 'tiempo',
          tiempoConfirmado: '00:34.10',
          tiempoLeido: readA.time,
          confianza: readA.confidence,
          photoFilename: readA.photoFilename,
        },
      });

      // Crono B envía tempo
      await app.inject({
        method: 'POST',
        url: `/api/crono/${laneB}/envio`,
        headers: { cookie: cronoB },
        payload: { heatId: h1.id, tipo: 'tiempo', tiempoConfirmado: '00:35.50' },
      });

      // Panel mostra pendentes e canApprove = false
      const p1 = (await app.inject({ url: '/api/secretary/live/panel', headers: { cookie: sec } })).json();
      expect(p1.canApprove).toBe(false);
      expect(p1.lanes.find((l: { estaxe: number }) => l.estaxe === laneA).deviceConnected).toBe(true);

      // Aprobar bloqueado por estaxes pendentes -> 409
      expect(
        (
          await app.inject({
            method: 'POST',
            url: `/api/secretary/live/heats/${h1.id}/approve`,
            headers: { cookie: sec },
          })
        ).statusCode,
      ).toBe(409);

      // Rexeitar estaxe B -> octavilla de B volve a esperando (canSubmit = true)
      await app.inject({
        method: 'POST',
        url: `/api/secretary/live/heats/${h1.id}/lanes/${laneB}/reject`,
        headers: { cookie: sec },
      });
      const octB = (
        await app.inject({ url: `/api/crono/${laneB}/octavilla`, headers: { cookie: cronoB } })
      ).json();
      expect(octB.canSubmit).toBe(true);
      expect(octB.envio.estado).toBe('rechazado');

      // Aceptar estaxe A e comprobar desbloqueo
      await app.inject({
        method: 'POST',
        url: `/api/secretary/live/heats/${h1.id}/lanes/${laneA}/accept`,
        headers: { cookie: sec },
      });
      await app.inject({
        method: 'POST',
        url: `/api/secretary/live/heats/${h1.id}/lanes/${laneA}/unlock`,
        headers: { cookie: sec },
      });
      const octAUnlocked = (
        await app.inject({ url: `/api/crono/${laneA}/octavilla`, headers: { cookie: cronoA } })
      ).json();
      expect(octAUnlocked.canSubmit).toBe(true);

      // Reaceptar A
      await app.inject({
        method: 'POST',
        url: `/api/secretary/live/heats/${h1.id}/lanes/${laneA}/accept`,
        headers: { cookie: sec },
      });

      // Corrixir B: formato inválido -> 400; formato válido -> validado
      expect(
        (
          await app.inject({
            method: 'POST',
            url: `/api/secretary/live/heats/${h1.id}/lanes/${laneB}/correct`,
            headers: { cookie: sec },
            payload: { tipo: 'tiempo', tiempo: '35.2' },
          })
        ).statusCode,
      ).toBe(400);
      expect(
        (
          await app.inject({
            method: 'POST',
            url: `/api/secretary/live/heats/${h1.id}/lanes/${laneB}/correct`,
            headers: { cookie: sec },
            payload: { tipo: 'tiempo', tiempo: '00:35.20' },
          })
        ).statusCode,
      ).toBe(200);

      // Agora canApprove = true; aprobar garda resultados e salta a serie baleira ata h2
      const pReady = (
        await app.inject({ url: '/api/secretary/live/panel', headers: { cookie: sec } })
      ).json();
      expect(pReady.canApprove).toBe(true);

      const approved = (
        await app.inject({
          method: 'POST',
          url: `/api/secretary/live/heats/${h1.id}/approve`,
          headers: { cookie: sec },
        })
      ).json();
      expect(approved.heatId).toBe(h2.id);

      // Resultados conteñen tempos e ligazón á foto de evidencia accesible polo secretario
      const results = (await app.inject({ url: '/api/results', headers: { cookie: sec } })).json();
      const rowA = results.rows.find((r: { entryId: number }) => r.entryId === h1.lanes[0].entryId);
      const rowB = results.rows.find((r: { entryId: number }) => r.entryId === h1.lanes[1].entryId);
      expect(rowA).toMatchObject({ timeCs: 3410, status: 'OK', photoFilename: readA.photoFilename });
      expect(rowB).toMatchObject({ timeCs: 3520, status: 'OK' });

      const photoRes = await app.inject({
        url: `/api/secretary/crono/photos/${readA.photoFilename}`,
        headers: { cookie: sec },
      });
      expect(photoRes.statusCode).toBe(200);
      expect(photoRes.rawPayload).toEqual(fakeJpg);
    } finally {
      rmSync(photosDir, { recursive: true, force: true });
    }
  });

  it('forzar avance pasa de serie aínda que falten estaxes e déixaas sen tempo', async () => {
    const db = openDb(':memory:');
    const { heats } = seedHeatsWithEmpty(db);
    const nonEmpty = heats.filter((h) => h.lanes.length > 0);
    const h1 = nonEmpty[0];
    const h2 = nonEmpty[1];

    const app = buildApp(db, { auth: secretaryAuth, cronoAuth: { initialPin: '1234' } });
    const sec = await loginSecretary(app);
    await app.inject({
      method: 'PUT',
      url: '/api/secretary/live/heat',
      headers: { cookie: sec },
      payload: { heatId: h1.id },
    });

    // Só se valida a primeira estaxe; a segunda queda pendente/baleira
    await app.inject({
      method: 'POST',
      url: `/api/secretary/live/heats/${h1.id}/lanes/${h1.lanes[0].lane}/correct`,
      headers: { cookie: sec },
      payload: { tipo: 'NP' },
    });

    const forced = (
      await app.inject({
        method: 'POST',
        url: `/api/secretary/live/heats/${h1.id}/force-advance`,
        headers: { cookie: sec },
      })
    ).json();
    expect(forced.heatId).toBe(h2.id);

    const results = (await app.inject({ url: '/api/results', headers: { cookie: sec } })).json();
    const r0 = results.rows.find((r: { entryId: number }) => r.entryId === h1.lanes[0].entryId);
    const r1 = results.rows.find((r: { entryId: number }) => r.entryId === h1.lanes[1].entryId);
    expect(r0.status).toBe('DNS');
    expect(r1.status).toBeNull();
  });

  it('confirmar nadador in situ créao como inscrición normal coa categoría calculada e entra na clasificación', async () => {
    const db = openDb(':memory:');
    const { heats } = seedHeatsWithEmpty(db);
    const h1 = heats.find((h) => h.lanes.length > 0)!;
    const occupied = new Set(h1.lanes.map((l) => l.lane));
    const emptyLane = [1, 2, 3, 4, 5, 6, 7, 8].find((n) => !occupied.has(n))!;

    const app = buildApp(db, { auth: secretaryAuth, cronoAuth: { initialPin: '1234' } });
    const sec = await loginSecretary(app);
    await app.inject({
      method: 'PUT',
      url: '/api/secretary/live/heat',
      headers: { cookie: sec },
      payload: { heatId: h1.id },
    });
    const crono = await loginCrono(app, emptyLane);

    // Cronometrador engade nadador in situ e envía tempo
    await app.inject({
      method: 'POST',
      url: `/api/crono/${emptyLane}/insitu`,
      headers: { cookie: crono },
      payload: { heatId: h1.id, name: 'Brais InSitu', sex: 'M', birthYear: 1980 },
    });
    await app.inject({
      method: 'POST',
      url: `/api/crono/${emptyLane}/envio`,
      headers: { cookie: crono },
      payload: { heatId: h1.id, tipo: 'tiempo', tiempoConfirmado: '00:33.00' },
    });

    // Antes de confirmar polo secretario, non aparece nos resultados
    const resBefore = (await app.inject({ url: '/api/results', headers: { cookie: sec } })).json();
    expect(resBefore.rows.some((r: { name: string }) => r.name === 'Brais InSitu')).toBe(false);

    // Secretario confirma in situ (ano 1980 < 1987 -> Máster), valida todas as estaxes e aproba
    const confirmed = (
      await app.inject({
        method: 'POST',
        url: `/api/secretary/live/heats/${h1.id}/lanes/${emptyLane}/confirm-insitu`,
        headers: { cookie: sec },
        payload: { name: 'Brais InSitu', sex: 'M', birthYear: 1980 },
      })
    ).json();
    expect(confirmed).toMatchObject({ category: 'Máster', insituConfirmed: true });

    await app.inject({
      method: 'POST',
      url: `/api/secretary/live/heats/${h1.id}/lanes/${emptyLane}/accept`,
      headers: { cookie: sec },
    });
    for (const l of h1.lanes) {
      await app.inject({
        method: 'POST',
        url: `/api/secretary/live/heats/${h1.id}/lanes/${l.lane}/correct`,
        headers: { cookie: sec },
        payload: { tipo: 'NP' },
      });
    }
    const appRes = await app.inject({
      method: 'POST',
      url: `/api/secretary/live/heats/${h1.id}/approve`,
      headers: { cookie: sec },
    });
    expect(appRes.statusCode).toBe(200);

    const resAfter = (await app.inject({ url: '/api/results', headers: { cookie: sec } })).json();
    const row = resAfter.rows.find((r: { name: string }) => r.name === 'Brais InSitu');
    expect(row).toMatchObject({ category: 'Máster', timeCs: 3300, status: 'OK' });
  });

  it('reinicio borra envíos, tempos, resultados, nadadores in situ e fotos, e volve ao principio', async () => {
    const photosDir = mkdtempSync(join(tmpdir(), 'crono-reset-'));
    try {
      const db = openDb(':memory:');
      const { heats } = seedHeatsWithEmpty(db);
      const h1 = heats.find((h) => h.lanes.length > 0)!;
      const laneA = h1.lanes[0].lane;
      const occupied = new Set(h1.lanes.map((l) => l.lane));
      const emptyLane = [1, 2, 3, 4, 5, 6, 7, 8].find((n) => !occupied.has(n))!;

      const app = buildApp(db, {
        auth: secretaryAuth,
        cronoAuth: { initialPin: '1234' },
        photosDir,
        timeReader: new FakeTimeReader({ time: '00:34.10', confidence: 0.95 }),
      });
      const sec = await loginSecretary(app);
      await app.inject({
        method: 'PUT',
        url: '/api/secretary/live/heat',
        headers: { cookie: sec },
        payload: { heatId: h1.id },
      });

      // Foto + envío + validación + nadador in situ
      const cronoA = await loginCrono(app, laneA);
      const readRes = (
        await app.inject({
          method: 'POST',
          url: `/api/crono/${laneA}/read`,
          headers: { cookie: cronoA },
          payload: { imageBase64: Buffer.from([0xff, 0xd8, 0xff, 0xd9]).toString('base64') },
        })
      ).json();
      await app.inject({
        method: 'POST',
        url: `/api/crono/${laneA}/envio`,
        headers: { cookie: cronoA },
        payload: {
          heatId: h1.id,
          tipo: 'tiempo',
          tiempoConfirmado: '00:34.10',
          photoFilename: readRes.photoFilename,
        },
      });
      await app.inject({
        method: 'POST',
        url: `/api/secretary/live/heats/${h1.id}/lanes/${laneA}/accept`,
        headers: { cookie: sec },
      });
      await app.inject({
        method: 'POST',
        url: `/api/secretary/live/heats/${h1.id}/force-advance`,
        headers: { cookie: sec },
      });

      const cronoEmpty = await loginCrono(app, emptyLane);
      await app.inject({
        method: 'PUT',
        url: '/api/secretary/live/heat',
        headers: { cookie: sec },
        payload: { heatId: h1.id },
      });
      await app.inject({
        method: 'POST',
        url: `/api/crono/${emptyLane}/insitu`,
        headers: { cookie: cronoEmpty },
        payload: { heatId: h1.id, name: 'Temporal InSitu', sex: 'F', birthYear: 2000 },
      });
      expect(existsSync(join(photosDir, readRes.photoFilename))).toBe(true);

      // Reinicio
      const resetRes = await app.inject({
        method: 'POST',
        url: '/api/secretary/live/reset',
        headers: { cookie: sec },
      });
      expect(resetRes.statusCode).toBe(200);
      expect(resetRes.json()).toMatchObject({ ok: true, deletedPhotos: 1, state: { heatId: null } });
      expect(readdirSync(photosDir)).toHaveLength(0);

      // Envíos, tempos, resultados e nadador in situ eliminados; inscritos e series normais conservados
      const results = (await app.inject({ url: '/api/results', headers: { cookie: sec } })).json();
      expect(results.rows.every((r: { status: string | null }) => r.status == null)).toBe(true);
      const swimmers = (await app.inject({ url: '/api/swimmers', headers: { cookie: sec } })).json();
      expect(swimmers).toHaveLength(2);
      expect(swimmers.some((s: { name: string }) => s.name === 'Temporal InSitu')).toBe(false);
    } finally {
      rmSync(photosDir, { recursive: true, force: true });
    }
  });
});
