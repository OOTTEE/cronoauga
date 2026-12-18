import Fastify, { type FastifyReply } from 'fastify';
import fastifyStatic from '@fastify/static';
import multipart from '@fastify/multipart';
import { existsSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import {
  CATEGORIES,
  DEFAULT_HEAT_GROUPING,
  DEFAULT_TIMING_SHEET,
  HEAT_STRATEGIES,
  type FinalTimeRule,
} from '@auga/shared';
import type { Db } from './db/index.ts';
import * as repo from './db/repo.ts';
import { exportDb, importDb, type Backup } from './db/backup.ts';
import { mapRegistrations, readTable } from './import/registrations.ts';
import { resultsWorkbook } from './export.ts';
import { registerAuth, type AuthConfig } from './auth.ts';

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

export function buildApp(db: Db, opts: { auth?: AuthConfig | null; trustProxy?: boolean } = {}) {
  // trustProxy: detrás dun proxy inverso, usar X-Forwarded-For/Proto (IP real e HTTPS para a cookie Secure).
  const app = Fastify({ bodyLimit: 20 * 1024 * 1024, trustProxy: opts.trustProxy ?? false });
  registerAuth(app, opts.auth ?? null); // antes das rutas: o hook protexe /api/*
  app.register(multipart, { limits: { fileSize: 10 * 1024 * 1024 } });

  // Clientes SSE (pantalla de exposición): avísase cando cambian os datos.
  const clients = new Set<FastifyReply>();
  const notify = () => {
    for (const c of clients) c.raw.write('data: changed\n\n');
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
      .send(exportDb(db)),
  );
  app.post<{ Body: Backup }>('/api/backup', async (req, reply) => {
    try {
      importDb(db, req.body);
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
