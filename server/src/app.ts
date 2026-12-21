import Fastify, { type FastifyReply } from 'fastify';
import fastifyStatic from '@fastify/static';
import multipart from '@fastify/multipart';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { basename, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  CATEGORIES,
  DEFAULT_HEAT_GROUPING,
  DEFAULT_TIMING_SHEET,
  HEAT_STRATEGIES,
  parseStrictCronoTime,
  type FinalTimeRule,
  type Sex,
  type TimeReader,
} from '@auga/shared';
import type { Db } from './db/index.ts';
import * as repo from './db/repo.ts';
import * as cronoRepo from './db/cronoRepo.ts';
import { exportDb, importDb, type Backup } from './db/backup.ts';
import { mapRegistrations, readTable } from './import/registrations.ts';
import { resultsWorkbook } from './export.ts';
import { registerAuth, type AuthConfig } from './auth.ts';
import { listDevicesByEstaxe, registerCronoAuth, type CronoAuthOptions } from './cronoAuth.ts';
import { createTimeReaderFromEnv } from './timeReader.ts';

const webDist = fileURLToPath(new URL('../../web/dist', import.meta.url));

export const SETTING_DEFAULTS = {
  timingSheet: DEFAULT_TIMING_SHEET,
  heatGrouping: DEFAULT_HEAT_GROUPING,
  timing: { rule: 'median' as FinalTimeRule, timers: 3 },
  display: { rotateSeconds: 10, rowsPerPage: 12, title: '' }, // baleiro = nome da edición
};
type SettingKey = keyof typeof SETTING_DEFAULTS;

/** Valida o corpo do formulario de inscrito; devolve a mensaxe de erro ou os datos limpos. */
function parseSwimmer(
  b: Partial<repo.SwimmerInput> | undefined,
  eventIds: number[],
): string | repo.SwimmerInput {
  const name = String(b?.name ?? '').trim();
  if (!name) return 'Falta o nome';
  if (b?.sex !== 'F' && b?.sex !== 'M') return 'Sexo non válido';
  const birthDate = b.birthDate || null;
  if (birthDate && !/^\d{4}-\d{2}-\d{2}$/.test(birthDate)) return 'Data de nacemento non válida';
  if (b.category != null && !CATEGORIES.includes(b.category)) return 'Categoría non válida';
  const entries = Array.isArray(b.entries) ? b.entries : [];
  for (const e of entries) {
    if (!eventIds.includes(e.eventId)) return 'Proba non válida';
    if (e.seedCs != null && !(Number.isInteger(e.seedCs) && e.seedCs > 0)) return 'Marca non válida';
  }
  return {
    name,
    birthDate,
    sex: b.sex,
    email: String(b.email ?? '').trim(),
    collective: String(b.collective ?? '').trim(),
    category: b.category ?? null,
    entries: entries.map((e) => ({ eventId: e.eventId, seedCs: e.seedCs ?? null })),
  };
}

export interface AppOptions {
  auth?: AuthConfig | null;
  trustProxy?: boolean;
  cronoAuth?: CronoAuthOptions;
  photosDir?: string;
  timeReader?: TimeReader;
  minConfidence?: number;
  readMaxPerMin?: number;
}

export function buildApp(db: Db, opts: AppOptions = {}) {
  // trustProxy: detrás dun proxy inverso, usar X-Forwarded-For/Proto (IP real e HTTPS para a cookie Secure).
  const app = Fastify({ bodyLimit: 20 * 1024 * 1024, trustProxy: opts.trustProxy ?? false });
  registerAuth(app, opts.auth ?? null); // antes das rutas: o hook protexe /api/*
  const cronoAuth = registerCronoAuth(app, db, {
    ...opts.cronoAuth,
    onDisabled: () => {
      for (const c of cronoClients.keys()) c.raw.end();
      cronoClients.clear();
      cronoAuth.activeDeviceIds.clear();
    },
  });
  const timeReader = opts.timeReader ?? createTimeReaderFromEnv();
  const minConfidence =
    opts.minConfidence ?? (Number(process.env.TIME_READER_MIN_CONFIDENCE) || 0.8);
  const readMaxPerMin = opts.readMaxPerMin ?? (Number(process.env.TIME_READER_MAX_PER_MIN) || 20);
  const photosDir = opts.photosDir;
  const readHits = new Map<string, number[]>();
  app.register(multipart, { limits: { fileSize: 10 * 1024 * 1024 } });

  // Clientes SSE (pantalla de exposición e panel do secretario): avísase cando cambian os datos.
  const clients = new Set<FastifyReply>();
  const cronoClients = new Map<FastifyReply, { estaxe: number; deviceId: string }>();
  const notify = () => {
    for (const c of clients) c.raw.write('data: changed\n\n');
  };
  const notifyLive = () => {
    const payload = `data: ${JSON.stringify(cronoRepo.getLiveState(db))}\n\n`;
    for (const c of cronoClients.keys()) c.raw.write(payload);
    notify();
  };
  app.addHook('onResponse', async (req, reply) => {
    if (req.method !== 'GET' && req.url.startsWith('/api') && reply.statusCode < 400) notify();
  });
  app.get('/api/stream', (req, reply) => {
    reply.hijack();
    reply.raw.writeHead(200, {
      'Content-Type': 'text/event-stream',
      'Cache-Control': 'no-cache',
      Connection: 'keep-alive',
      'X-Accel-Buffering': 'no', // nginx: non agrupar os eventos
    });
    reply.raw.write('retry: 2000\n\n');
    clients.add(reply);
    req.raw.on('close', () => clients.delete(reply));
  });

  // Canal SSE en tempo real para as octavillas dos cronometradores (TASK-21)
  app.get('/api/crono/stream', (req, reply) => {
    const session = cronoAuth.requireCronoSession(req, reply);
    if (!session) return;
    reply.hijack();
    reply.raw.writeHead(200, {
      'Content-Type': 'text/event-stream',
      'Cache-Control': 'no-cache',
      Connection: 'keep-alive',
      'X-Accel-Buffering': 'no',
    });
    reply.raw.write('retry: 2000\n\n');
    reply.raw.write(`data: ${JSON.stringify(cronoRepo.getLiveState(db))}\n\n`);
    cronoClients.set(reply, { estaxe: session.estaxe, deviceId: session.deviceId });
    cronoAuth.activeDeviceIds.add(session.deviceId);
    req.raw.on('close', () => {
      cronoClients.delete(reply);
      const stillOpen = [...cronoClients.values()].some((c) => c.deviceId === session.deviceId);
      if (!stillOpen) cronoAuth.activeDeviceIds.delete(session.deviceId);
    });
  });

  app.get<{ Params: { estaxe: string } }>('/api/crono/:estaxe/octavilla', async (req, reply) => {
    const estaxe = Number(req.params.estaxe);
    const session = cronoAuth.requireCronoSession(req, reply, estaxe);
    if (!session) return;
    return { ...cronoRepo.getOctavilla(db, estaxe), minConfidence };
  });

  app.get<{ Params: { estaxe: string } }>('/api/crono/:estaxe/manifest.webmanifest', async (req, reply) => {
    const estaxe = Number(req.params.estaxe);
    const lanes = repo.getEdition(db).lanes;
    if (!Number.isInteger(estaxe) || estaxe < 1 || estaxe > lanes)
      return reply.code(404).send({ error: 'Estaxe non válida' });
    reply.header('Content-Type', 'application/manifest+json; charset=utf-8');
    return {
      name: `Cronoauga Estaxe ${estaxe}`,
      short_name: `Estaxe ${estaxe}`,
      start_url: `/crono/${estaxe}`,
      scope: `/crono/${estaxe}`,
      display: 'standalone',
      background_color: '#f5f7fa',
      theme_color: '#0c4987',
    };
  });

  // Lectura de foto do cronómetro (TimeReader: simulado ou Claude)
  app.post<{ Params: { estaxe: string }; Body?: { imageBase64?: string; mimeType?: string } }>(
    '/api/crono/:estaxe/read',
    async (req, reply) => {
      const estaxe = Number(req.params.estaxe);
      const session = cronoAuth.requireCronoSession(req, reply, estaxe);
      if (!session) return;
      const live = cronoRepo.getLiveState(db);
      if (!live.heatId) return reply.code(409).send({ error: 'Non hai ningunha serie en curso' });

      // Límite de peticións por dispositivo
      const now = Date.now();
      const recent = (readHits.get(session.deviceId) ?? []).filter((t) => now - t < 60_000);
      if (recent.length >= readMaxPerMin)
        return reply.code(429).send({ error: 'Demasiadas lecturas de foto. Agarda un momento.' });
      recent.push(now);
      readHits.set(session.deviceId, recent);

      let buf: Buffer | null = null;
      let mimeType = 'image/jpeg';
      if (req.isMultipart()) {
        const file = await req.file();
        if (file) {
          buf = await file.toBuffer();
          mimeType = file.mimetype || 'image/jpeg';
        }
      } else if (req.body?.imageBase64) {
        const raw = req.body.imageBase64.replace(/^data:[^;]+;base64,/, '');
        buf = Buffer.from(raw, 'base64');
        mimeType = req.body.mimeType || 'image/jpeg';
      }
      if (!buf || buf.length === 0) return reply.code(400).send({ error: 'Falta a imaxe do cronómetro' });

      let photoFilename: string | null = null;
      if (photosDir) {
        mkdirSync(photosDir, { recursive: true });
        photoFilename = `heat-${live.heatId}-estaxe-${estaxe}-${Date.now()}.jpg`;
        writeFileSync(join(photosDir, photoFilename), buf);
      }

      const result = await timeReader.read(buf, mimeType);
      return {
        ...result,
        photoFilename,
        lowConfidence: result.time != null && result.confidence < minConfidence,
        minConfidence,
      };
    },
  );

  // Envío confirmado polo cronometrador (tempo 00:00.00, NP ou DQ)
  app.post<{
    Params: { estaxe: string };
    Body: {
      heatId?: number;
      tipo?: cronoRepo.EnvioTipo;
      tiempoConfirmado?: string | null;
      tiempoLeido?: string | null;
      confianza?: number | null;
      motivoDq?: string;
      photoFilename?: string | null;
    };
  }>('/api/crono/:estaxe/envio', async (req, reply) => {
    const estaxe = Number(req.params.estaxe);
    const session = cronoAuth.requireCronoSession(req, reply, estaxe);
    if (!session) return;

    const heatId = Number(req.body?.heatId);
    const tipo = req.body?.tipo;
    if (!Number.isInteger(heatId)) return reply.code(400).send({ error: 'Falta a serie' });
    if (tipo !== 'tiempo' && tipo !== 'NP' && tipo !== 'DQ')
      return reply.code(400).send({ error: 'Tipo de envío non válido (tiempo, NP ou DQ)' });

    let tiempoConfirmadoCs: number | null = null;
    if (tipo === 'tiempo') {
      tiempoConfirmadoCs = parseStrictCronoTime(String(req.body?.tiempoConfirmado ?? ''));
      if (tiempoConfirmadoCs == null)
        return reply
          .code(400)
          .send({ error: 'Formato de tempo non válido. Usa obrigatoriamente 00:00.00 (mm:ss.cc)' });
    }
    const tiempoLeidoCs =
      req.body?.tiempoLeido != null ? parseStrictCronoTime(String(req.body.tiempoLeido)) : null;
    const fotoPath = req.body?.photoFilename ? basename(String(req.body.photoFilename)) : undefined;

    try {
      const envio = cronoRepo.upsertEnvio(db, {
        heatId,
        estaxe,
        tipo,
        tiempoLeidoCs,
        confianza: typeof req.body?.confianza === 'number' ? req.body.confianza : null,
        tiempoConfirmadoCs,
        motivoDq: req.body?.motivoDq ?? '',
        fotoPath,
      });
      notifyLive();
      return envio;
    } catch (e) {
      if (e instanceof cronoRepo.CronoError) return reply.code(e.statusCode).send({ error: e.message });
      throw e;
    }
  });

  // Nadador engadido in situ nunha estaxe baleira
  app.post<{
    Params: { estaxe: string };
    Body: { heatId?: number; name?: string; sex?: Sex; birthYear?: number };
  }>('/api/crono/:estaxe/insitu', async (req, reply) => {
    const estaxe = Number(req.params.estaxe);
    const session = cronoAuth.requireCronoSession(req, reply, estaxe);
    if (!session) return;
    try {
      const created = cronoRepo.addInSituSwimmer(db, {
        heatId: Number(req.body?.heatId),
        estaxe,
        name: String(req.body?.name ?? ''),
        sex: req.body?.sex as Sex,
        birthYear: Number(req.body?.birthYear),
      });
      notifyLive();
      return created;
    } catch (e) {
      if (e instanceof cronoRepo.CronoError) return reply.code(e.statusCode).send({ error: e.message });
      throw e;
    }
  });

  // Control global da serie en curso (só secretario)
  app.get('/api/secretary/live', async () => ({
    state: cronoRepo.getLiveState(db),
    events: repo.listEvents(db),
    heats: repo.listHeats(db),
  }));

  app.put<{ Body: { heatId: number | null } }>('/api/secretary/live/heat', async (req, reply) => {
    try {
      const state = cronoRepo.setLiveHeat(
        db,
        req.body?.heatId == null ? null : Number(req.body.heatId),
      );
      notifyLive();
      return state;
    } catch (e) {
      return reply.code(404).send({ error: (e as Error).message });
    }
  });

  app.post('/api/secretary/live/advance', async () => {
    const state = cronoRepo.advanceLiveHeat(db);
    notifyLive();
    return state;
  });

  app.post<{ Params: { heatId: string; estaxe: string } }>(
    '/api/secretary/live/heats/:heatId/lanes/:estaxe/unlock',
    async (req) => {
      const envio = cronoRepo.unlockLane(db, Number(req.params.heatId), Number(req.params.estaxe));
      notifyLive();
      return { ok: true, envio };
    },
  );

  // Panel de validación do secretario (TASK-24)
  app.get('/api/secretary/live/panel', async () => {
    const devices = listDevicesByEstaxe(db, cronoAuth.activeDeviceIds);
    return cronoRepo.getValidationPanel(db, devices);
  });

  app.post<{ Params: { heatId: string; estaxe: string } }>(
    '/api/secretary/live/heats/:heatId/lanes/:estaxe/accept',
    async (req, reply) => {
      try {
        const envio = cronoRepo.acceptLane(db, Number(req.params.heatId), Number(req.params.estaxe));
        notifyLive();
        return envio;
      } catch (e) {
        if (e instanceof cronoRepo.CronoError) return reply.code(e.statusCode).send({ error: e.message });
        throw e;
      }
    },
  );

  app.post<{
    Params: { heatId: string; estaxe: string };
    Body: { tipo?: cronoRepo.EnvioTipo; tiempo?: string; motivoDq?: string };
  }>('/api/secretary/live/heats/:heatId/lanes/:estaxe/correct', async (req, reply) => {
    const tipo = req.body?.tipo ?? 'tiempo';
    if (tipo !== 'tiempo' && tipo !== 'NP' && tipo !== 'DQ')
      return reply.code(400).send({ error: 'Tipo non válido' });
    let tiempoConfirmadoCs: number | null = null;
    if (tipo === 'tiempo') {
      tiempoConfirmadoCs = parseStrictCronoTime(String(req.body?.tiempo ?? ''));
      if (tiempoConfirmadoCs == null)
        return reply
          .code(400)
          .send({ error: 'Formato de tempo non válido. Usa 00:00.00 (mm:ss.cc)' });
    }
    try {
      const envio = cronoRepo.correctLane(db, Number(req.params.heatId), Number(req.params.estaxe), {
        tipo,
        tiempoConfirmadoCs,
        motivoDq: req.body?.motivoDq,
      });
      notifyLive();
      return envio;
    } catch (e) {
      if (e instanceof cronoRepo.CronoError) return reply.code(e.statusCode).send({ error: e.message });
      throw e;
    }
  });

  app.post<{ Params: { heatId: string; estaxe: string } }>(
    '/api/secretary/live/heats/:heatId/lanes/:estaxe/reject',
    async (req) => {
      const envio = cronoRepo.rejectLane(db, Number(req.params.heatId), Number(req.params.estaxe));
      notifyLive();
      return { ok: true, envio };
    },
  );

  app.post<{
    Params: { heatId: string; estaxe: string };
    Body?: { name?: string; sex?: Sex; birthYear?: number };
  }>('/api/secretary/live/heats/:heatId/lanes/:estaxe/confirm-insitu', async (req, reply) => {
    try {
      const confirmed = cronoRepo.confirmInSituSwimmer(
        db,
        Number(req.params.heatId),
        Number(req.params.estaxe),
        req.body ?? {},
      );
      notifyLive();
      return confirmed;
    } catch (e) {
      if (e instanceof cronoRepo.CronoError) return reply.code(e.statusCode).send({ error: e.message });
      throw e;
    }
  });

  app.post<{ Params: { heatId: string } }>(
    '/api/secretary/live/heats/:heatId/approve',
    async (req, reply) => {
      try {
        const state = cronoRepo.approveHeat(db, Number(req.params.heatId));
        notifyLive();
        return state;
      } catch (e) {
        if (e instanceof cronoRepo.CronoError) return reply.code(e.statusCode).send({ error: e.message });
        throw e;
      }
    },
  );

  app.post<{ Params: { heatId: string } }>(
    '/api/secretary/live/heats/:heatId/force-advance',
    async (req, reply) => {
      try {
        const state = cronoRepo.forceAdvanceHeat(db, Number(req.params.heatId));
        notifyLive();
        return state;
      } catch (e) {
        if (e instanceof cronoRepo.CronoError) return reply.code(e.statusCode).send({ error: e.message });
        throw e;
      }
    },
  );

  app.post('/api/secretary/live/reset', async () => {
    const result = cronoRepo.resetTomaDeTiempos(db, photosDir);
    notifyLive();
    return { ok: true, ...result };
  });

  app.get<{ Params: { filename: string } }>('/api/secretary/crono/photos/:filename', async (req, reply) => {
    if (!photosDir) return reply.code(404).send({ error: 'Almacenamento de fotos non configurado' });
    const safe = basename(req.params.filename);
    const full = join(photosDir, safe);
    if (!existsSync(full)) return reply.code(404).send({ error: 'Foto non atopada' });
    reply.header('Content-Type', 'image/jpeg');
    return reply.send(readFileSync(full));
  });

  app.get('/api/health', async () => ({ ok: true }));
  app.get('/api/edition', async () => repo.getEdition(db));
  app.put<{ Body: Parameters<typeof repo.updateEdition>[1] }>('/api/edition', async (req) =>
    repo.updateEdition(db, req.body),
  );
  app.get('/api/events', async () => repo.listEvents(db));

  // Importación en dous pasos: vista previa (ficheiro) e confirmación (filas validadas).
  app.post('/api/import/preview', async (req, reply) => {
    const file = await req.file();
    if (!file) return reply.code(400).send({ error: 'Falta o ficheiro' });
    const table = await readTable(await file.toBuffer(), file.filename);
    return mapRegistrations(
      table,
      repo.listEvents(db).map((e) => e.name),
      repo.getEdition(db).maxEntries,
    );
  });
  app.post<{ Body: { rows: repo.ImportRow[] } }>('/api/import/commit', async (req, reply) => {
    if (!Array.isArray(req.body?.rows)) return reply.code(400).send({ error: 'Faltan as filas' });
    return repo.upsertSwimmers(db, req.body.rows);
  });

  app.get('/api/swimmers', async () => repo.listSwimmers(db));
  const saveSwimmer = (reply: FastifyReply, body: Partial<repo.SwimmerInput>, id?: number) => {
    const input = parseSwimmer(
      body,
      repo.listEvents(db).map((e) => e.id),
    );
    if (typeof input === 'string') return reply.code(400).send({ error: input });
    try {
      if (id == null) return { id: repo.createSwimmer(db, input) };
      repo.updateSwimmer(db, id, input);
      return { id };
    } catch (e) {
      if (e instanceof repo.DuplicateSwimmerError) return reply.code(409).send({ error: e.message });
      throw e;
    }
  };
  app.post<{ Body: Partial<repo.SwimmerInput> }>('/api/swimmers', async (req, reply) =>
    saveSwimmer(reply, req.body),
  );
  // Con `name` é a edición completa do formulario; sen el, cambios rápidos (categoría, fóra de concurso).
  app.patch<{ Params: { id: string }; Body: Parameters<typeof repo.updateSwimmer>[2] }>(
    '/api/swimmers/:id',
    async (req, reply) => {
      if (req.body?.name != null) return saveSwimmer(reply, req.body, Number(req.params.id));
      repo.updateSwimmer(db, Number(req.params.id), req.body);
      return { ok: true };
    },
  );
  app.delete<{ Params: { id: string } }>('/api/swimmers/:id', async (req) => {
    repo.deleteSwimmer(db, Number(req.params.id));
    return { ok: true };
  });
  // Borrado masivo: esíxese ?confirm=all para que non se poida lanzar por erro.
  app.delete<{ Querystring: { confirm?: string } }>('/api/swimmers', async (req, reply) => {
    if (req.query.confirm !== 'all') return reply.code(400).send({ error: 'Falta confirmar o borrado' });
    repo.deleteAllSwimmers(db);
    return { ok: true };
  });

  app.get('/api/heat-strategies', async () => HEAT_STRATEGIES.map(({ id, name }) => ({ id, name })));
  app.get('/api/heats', async () => repo.listHeats(db));
  app.post<{ Body: { strategy?: string; eventId?: number } }>('/api/heats/generate', async (req) => {
    const grouping = repo.getSetting(db, 'heatGrouping', SETTING_DEFAULTS.heatGrouping);
    repo.generateHeats(db, req.body?.strategy ?? 'legacy', req.body?.eventId, grouping);
    return repo.listHeats(db);
  });
  // Edicións manuais: un erro de regra (outra proba, serie completa, borrar con nadadores) é un 409.
  const editHeats = async (reply: FastifyReply, fn: () => void) => {
    try {
      fn();
    } catch (e) {
      if (e instanceof repo.HeatEditError) return reply.code(409).send({ error: e.message });
      throw e;
    }
    return repo.listHeats(db);
  };
  app.post<{ Body: { eventId: number } }>('/api/heats', async (req, reply) =>
    editHeats(reply, () => repo.createHeat(db, Number(req.body?.eventId))),
  );
  app.delete<{ Params: { id: string } }>('/api/heats/:id', async (req, reply) =>
    editHeats(reply, () => repo.deleteHeat(db, Number(req.params.id))),
  );
  app.patch<{ Params: { id: string }; Body: { locked: boolean } }>('/api/heats/:id', async (req) => {
    repo.setHeatLocked(db, Number(req.params.id), !!req.body.locked);
    return { ok: true };
  });
  app.post<{ Body: { entryId: number; heatId: number; lane?: number | null } }>(
    '/api/heats/move',
    async (req, reply) =>
      editHeats(reply, () => repo.moveEntry(db, req.body.entryId, req.body.heatId, req.body.lane)),
  );

  app.get<{ Params: { id: string } }>('/api/heats/:id/timing', async (req, reply) => {
    return repo.heatTiming(db, Number(req.params.id)) ?? reply.code(404).send({ error: 'Serie non atopada' });
  });
  app.put<{ Params: { id: string }; Body: repo.TimingInput }>('/api/entries/:id/timing', async (req) => {
    const { rule } = repo.getSetting(db, 'timing', SETTING_DEFAULTS.timing);
    repo.saveTiming(db, Number(req.params.id), req.body, rule);
    return { ok: true };
  });

  app.get('/api/results', async () => ({ events: repo.listEvents(db), rows: repo.resultRows(db) }));
  app.get('/api/export/results.xlsx', async (_req, reply) =>
    reply
      .header('Content-Type', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet')
      .header('Content-Disposition', 'attachment; filename="resultados.xlsx"')
      .send(await resultsWorkbook(db)),
  );

  app.get<{ Params: { key: SettingKey } }>('/api/settings/:key', async (req, reply) => {
    const def = SETTING_DEFAULTS[req.params.key];
    return def
      ? repo.getSetting(db, req.params.key, def)
      : reply.code(404).send({ error: 'Axuste descoñecido' });
  });
  app.put<{ Params: { key: SettingKey }; Body: object }>('/api/settings/:key', async (req, reply) => {
    if (!SETTING_DEFAULTS[req.params.key]) return reply.code(404).send({ error: 'Axuste descoñecido' });
    repo.setSetting(db, req.params.key, req.body);
    return repo.getSetting(db, req.params.key, SETTING_DEFAULTS[req.params.key]);
  });

  app.get('/api/backup', async (_req, reply) =>
    reply
      .header(
        'Content-Disposition',
        `attachment; filename="cronoauga-${new Date().toISOString().slice(0, 10)}.json"`,
      )
      .send(exportDb(db, photosDir)),
  );
  app.post<{ Body: Backup }>('/api/backup', async (req, reply) => {
    try {
      importDb(db, req.body, photosDir);
      return { ok: true };
    } catch (e) {
      return reply.code(400).send({ error: (e as Error).message });
    }
  });

  if (existsSync(webDist)) {
    app.register(fastifyStatic, { root: webDist });
    app.setNotFoundHandler((req, reply) =>
      req.url.startsWith('/api')
        ? reply.code(404).send({ error: 'Non atopado' })
        : reply.sendFile('index.html'),
    );
  }
  return app;
}
