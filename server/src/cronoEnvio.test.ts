import { existsSync, mkdtempSync, readFileSync, rmSync } from 'node:fs';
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

function setupTwoHeats(db: ReturnType<typeof openDb>) {
  const events = repo.listEvents(db);
  repo.createSwimmer(db, {
    name: 'Laura Pérez',
    birthDate: '2000-03-10',
    sex: 'F',
    email: 'laura@ex.org',
    collective: '',
    entries: [
      { eventId: events[0].id, seedCs: 3500 },
      { eventId: events[1].id, seedCs: 3900 },
    ],
  });
  repo.generateHeats(db, 'seeded');
  return repo.listHeats(db);
}

describe('octavilla virtual e envíos (TASK-22)', () => {
  it('lectura de foto con TimeReader simulado non garda ata confirmación e inclúe a foto no backup', async () => {
    const dir1 = mkdtempSync(join(tmpdir(), 'crono-photos-1-'));
    const dir2 = mkdtempSync(join(tmpdir(), 'crono-photos-2-'));
    try {
      const db1 = openDb(':memory:');
      const heats = setupTwoHeats(db1);
      const heat = heats[0];
      const estaxe = heat.lanes[0].lane;
      const app = buildApp(db1, {
        auth: secretaryAuth,
        cronoAuth: { initialPin: '1234' },
        photosDir: dir1,
        timeReader: new FakeTimeReader({ time: '00:34.56', confidence: 0.92 }),
      });
      const sec = await loginSecretary(app);
      await app.inject({
        method: 'PUT',
        url: '/api/secretary/live/heat',
        headers: { cookie: sec },
        payload: { heatId: heat.id },
      });
      const crono = await loginCrono(app, estaxe);

      // 1. Ler foto -> devolve proposta pero aínda non hai envío gardado
      const fakeJpg = Buffer.from([0xff, 0xd8, 0xff, 0xd9]);
      const readRes = await app.inject({
        method: 'POST',
        url: `/api/crono/${estaxe}/read`,
        headers: { cookie: crono },
        payload: { imageBase64: fakeJpg.toString('base64'), mimeType: 'image/jpeg' },
      });
      expect(readRes.statusCode).toBe(200);
      const readBody = readRes.json();
      expect(readBody).toMatchObject({ time: '00:34.56', confidence: 0.92, lowConfidence: false });
      expect(readBody.photoFilename).toBeTruthy();

      const beforeConfirm = (
        await app.inject({ url: `/api/crono/${estaxe}/octavilla`, headers: { cookie: crono } })
      ).json();
      expect(beforeConfirm.envio).toBeNull();

      // 2. Cronometrador confirma e envía
      const sendRes = await app.inject({
        method: 'POST',
        url: `/api/crono/${estaxe}/envio`,
        headers: { cookie: crono },
        payload: {
          heatId: heat.id,
          tipo: 'tiempo',
          tiempoConfirmado: '00:34.56',
          tiempoLeido: readBody.time,
          confianza: readBody.confidence,
          photoFilename: readBody.photoFilename,
        },
      });
      expect(sendRes.statusCode).toBe(200);
      expect(sendRes.json()).toMatchObject({
        tipo: 'tiempo',
        tiempoConfirmadoCs: 3456,
        estado: 'pendiente',
        fotoPath: readBody.photoFilename,
      });

      // 3. Backup inclúe a foto e restauración recupéraa no novo volume
      const backup = (await app.inject({ url: '/api/backup', headers: { cookie: sec } })).json();
      expect(backup.photos[readBody.photoFilename]).toBe(fakeJpg.toString('base64'));

      const db2 = openDb(':memory:');
      const app2 = buildApp(db2, { auth: secretaryAuth, photosDir: dir2 });
      const sec2 = await loginSecretary(app2);
      const restore = await app2.inject({
        method: 'POST',
        url: '/api/backup',
        headers: { cookie: sec2 },
        payload: backup,
      });
      expect(restore.statusCode).toBe(200);
      expect(existsSync(join(dir2, readBody.photoFilename))).toBe(true);
      expect(readFileSync(join(dir2, readBody.photoFilename))).toEqual(fakeJpg);
    } finally {
      rmSync(dir1, { recursive: true, force: true });
      rmSync(dir2, { recursive: true, force: true });
    }
  });

  it('entrada manual rexeita formatos inválidos e acepta 00:00.00', async () => {
    const db = openDb(':memory:');
    const heats = setupTwoHeats(db);
    const heat = heats[0];
    const estaxe = heat.lanes[0].lane;
    const app = buildApp(db, { auth: secretaryAuth, cronoAuth: { initialPin: '1234' } });
    const sec = await loginSecretary(app);
    await app.inject({
      method: 'PUT',
      url: '/api/secretary/live/heat',
      headers: { cookie: sec },
      payload: { heatId: heat.id },
    });
    const crono = await loginCrono(app, estaxe);

    const bad = await app.inject({
      method: 'POST',
      url: `/api/crono/${estaxe}/envio`,
      headers: { cookie: crono },
      payload: { heatId: heat.id, tipo: 'tiempo', tiempoConfirmado: '34.56' },
    });
    expect(bad.statusCode).toBe(400);
    expect(bad.json().error).toMatch(/00:00\.00/);

    const ok = await app.inject({
      method: 'POST',
      url: `/api/crono/${estaxe}/envio`,
      headers: { cookie: crono },
      payload: { heatId: heat.id, tipo: 'tiempo', tiempoConfirmado: '01:02.34' },
    });
    expect(ok.statusCode).toBe(200);
    expect(ok.json().tiempoConfirmadoCs).toBe(6234);
  });

  it('permite marcar NP e DQ con motivo opcional, reenviar en pendente e bloquea tras validar', async () => {
    const db = openDb(':memory:');
    const heats = setupTwoHeats(db);
    const heat = heats[0];
    const estaxe = heat.lanes[0].lane;
    const app = buildApp(db, { auth: secretaryAuth, cronoAuth: { initialPin: '1234' } });
    const sec = await loginSecretary(app);
    await app.inject({
      method: 'PUT',
      url: '/api/secretary/live/heat',
      headers: { cookie: sec },
      payload: { heatId: heat.id },
    });
    const crono = await loginCrono(app, estaxe);

    const np = await app.inject({
      method: 'POST',
      url: `/api/crono/${estaxe}/envio`,
      headers: { cookie: crono },
      payload: { heatId: heat.id, tipo: 'NP' },
    });
    expect(np.statusCode).toBe(200);
    expect(np.json()).toMatchObject({ tipo: 'NP', estado: 'pendiente' });

    // Reenvío en pendente substitúe o anterior (agora DQ con motivo)
    const dq = await app.inject({
      method: 'POST',
      url: `/api/crono/${estaxe}/envio`,
      headers: { cookie: crono },
      payload: { heatId: heat.id, tipo: 'DQ', motivoDq: 'Saída nula' },
    });
    expect(dq.statusCode).toBe(200);
    expect(dq.json()).toMatchObject({ tipo: 'DQ', motivoDq: 'Saída nula', estado: 'pendiente' });

    // Unha vez validado, bloquea reenvíos
    db.prepare('UPDATE envio_estaxe SET estado = ? WHERE heat_id = ? AND estaxe = ?').run(
      'validado',
      heat.id,
      estaxe,
    );
    const blocked = await app.inject({
      method: 'POST',
      url: `/api/crono/${estaxe}/envio`,
      headers: { cookie: crono },
      payload: { heatId: heat.id, tipo: 'NP' },
    });
    expect(blocked.statusCode).toBe(409);
  });

  it('engade un nadador in situ nunha estaxe baleira coa categoría calculada (incluída Infantil)', async () => {
    const db = openDb(':memory:');
    repo.updateEdition(db, { eventDate: '2026-06-01', seniorFromYear: 1987 });
    const heats = setupTwoHeats(db);
    const heat = heats[0];
    const emptyLane = heat.lanes[0].lane === 1 ? 2 : 1;
    const app = buildApp(db, { auth: secretaryAuth, cronoAuth: { initialPin: '1234' } });
    const sec = await loginSecretary(app);
    await app.inject({
      method: 'PUT',
      url: '/api/secretary/live/heat',
      headers: { cookie: sec },
      payload: { heatId: heat.id },
    });
    const crono = await loginCrono(app, emptyLane);

    const created = await app.inject({
      method: 'POST',
      url: `/api/crono/${emptyLane}/insitu`,
      headers: { cookie: crono },
      payload: { heatId: heat.id, name: 'Iago Novo', sex: 'M', birthYear: 2015 },
    });
    expect(created.statusCode).toBe(200);
    expect(created.json()).toMatchObject({ name: 'Iago Novo', sex: 'M', category: 'Infantil' });

    const oct = (
      await app.inject({ url: `/api/crono/${emptyLane}/octavilla`, headers: { cookie: crono } })
    ).json();
    expect(oct.swimmer).toMatchObject({ name: 'Iago Novo', category: 'Infantil', insitu: true });
  });

  it('rexeita envíos doutra estaxe ou dunha serie que non está en curso e serve manifest PWA', async () => {
    const db = openDb(':memory:');
    const heats = setupTwoHeats(db);
    const app = buildApp(db, { auth: secretaryAuth, cronoAuth: { initialPin: '1234' } });
    const sec = await loginSecretary(app);
    await app.inject({
      method: 'PUT',
      url: '/api/secretary/live/heat',
      headers: { cookie: sec },
      payload: { heatId: heats[0].id },
    });
    const crono1 = await loginCrono(app, 1);

    // Outra estaxe -> 403
    expect(
      (
        await app.inject({
          method: 'POST',
          url: '/api/crono/2/envio',
          headers: { cookie: crono1 },
          payload: { heatId: heats[0].id, tipo: 'NP' },
        })
      ).statusCode,
    ).toBe(403);

    // Outra serie que non está en curso -> 409
    expect(
      (
        await app.inject({
          method: 'POST',
          url: '/api/crono/1/envio',
          headers: { cookie: crono1 },
          payload: { heatId: heats[1].id, tipo: 'NP' },
        })
      ).statusCode,
    ).toBe(409);

    // Manifest PWA apuntando á estaxe
    const manifest = await app.inject('/api/crono/3/manifest.webmanifest');
    expect(manifest.statusCode).toBe(200);
    expect(manifest.json()).toMatchObject({ start_url: '/crono/3', display: 'standalone' });
  });
});
