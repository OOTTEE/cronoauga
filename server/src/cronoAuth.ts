import { createHmac, randomBytes, randomUUID, timingSafeEqual } from 'node:crypto';
import type { FastifyInstance, FastifyReply, FastifyRequest } from 'fastify';
import type { Db } from './db/index.ts';
import * as repo from './db/repo.ts';

export interface CronoPinState {
  pin: string;
  version: number;
  secret: string;
}

export interface CronoSession {
  estaxe: number;
  version: number;
  deviceId: string;
}

export interface CronoAuthOptions {
  initialPin?: string;
  maxFails?: number;
  lockMs?: number;
  /** Chamado ao desactivar a toma de tempos (p. ex. para pechar as conexións SSE abertas). */
  onDisabled?: () => void;
}

export interface CronoDeviceInfo {
  deviceId: string;
  estaxe: number;
  lastSeenAt: string;
  userAgent: string;
  connected: boolean;
}

const CRONO_COOKIE = 'cronoauga_crono';
const CRONO_COOKIE_MAX_AGE = 60 * 60 * 24 * 30; // 30 días (todo o evento)
const ONLINE_WINDOW_MS = 60_000;
const PIN_RE = /^\d{4}$/;

const safeEqual = (a: string, b: string) => {
  const x = createHmac('sha256', 'crono-cmp').update(a).digest();
  const y = createHmac('sha256', 'crono-cmp').update(b).digest();
  return timingSafeEqual(x, y);
};

function readCookie(req: FastifyRequest, name: string): string | null {
  for (const part of (req.headers.cookie ?? '').split(';')) {
    const [k, ...v] = part.trim().split('=');
    if (k === name) return decodeURIComponent(v.join('='));
  }
  return null;
}

export function getCronoPin(db: Db, initialPin?: string): CronoPinState {
  const existing = db.prepare('SELECT value FROM setting WHERE key = ?').get('cronoPin') as
    | { value: string }
    | undefined;
  if (existing) {
    const parsed = JSON.parse(existing.value) as CronoPinState;
    if (parsed.pin && parsed.version && parsed.secret) return parsed;
  }
  const pin = initialPin && PIN_RE.test(initialPin) ? initialPin : '1234';
  const state: CronoPinState = {
    pin,
    version: 1,
    secret: randomBytes(32).toString('hex'),
  };
  repo.setSetting(db, 'cronoPin', state);
  return state;
}

export function updateCronoPin(db: Db, newPin: string, initialPin?: string): CronoPinState {
  if (!PIN_RE.test(newPin)) throw new Error('O PIN debe ter exactamente 4 díxitos');
  const cur = getCronoPin(db, initialPin);
  const next: CronoPinState = {
    pin: newPin,
    version: cur.version + 1,
    secret: cur.secret,
  };
  repo.setSetting(db, 'cronoPin', next);
  return next;
}

export function touchCronoDevice(db: Db, deviceId: string, estaxe: number, userAgent = '') {
  const now = new Date().toISOString();
  db.prepare(
    `INSERT INTO crono_device (device_id, estaxe, last_seen_at, user_agent)
     VALUES (?, ?, ?, ?)
     ON CONFLICT (device_id) DO UPDATE SET estaxe = excluded.estaxe, last_seen_at = excluded.last_seen_at, user_agent = excluded.user_agent`,
  ).run(deviceId, estaxe, now, userAgent.slice(0, 200));
}

export function listDevicesByEstaxe(
  db: Db,
  activeDeviceIds: Set<string> = new Set(),
): { estaxe: number; connected: boolean; devices: CronoDeviceInfo[] }[] {
  const lanes = repo.getEdition(db).lanes;
  const rows = db
    .prepare(
      'SELECT device_id AS deviceId, estaxe, last_seen_at AS lastSeenAt, user_agent AS userAgent FROM crono_device ORDER BY last_seen_at DESC',
    )
    .all() as { deviceId: string; estaxe: number; lastSeenAt: string; userAgent: string }[];
  const now = Date.now();
  return Array.from({ length: lanes }, (_, i) => {
    const estaxe = i + 1;
    const devices = rows
      .filter((r) => r.estaxe === estaxe)
      .map((r) => ({
        ...r,
        connected: activeDeviceIds.has(r.deviceId) || now - Date.parse(r.lastSeenAt) < ONLINE_WINDOW_MS,
      }));
    return {
      estaxe,
      connected: devices.some((d) => d.connected),
      devices,
    };
  });
}

export const isCronoEnabled = (db: Db) =>
  repo.getSetting(db, 'cronoEnabled', { enabled: true }).enabled;

const DISABLED_ERROR = { error: 'Toma de tempos desactivada', disabled: true };

export function registerCronoAuth(app: FastifyInstance, db: Db, opts: CronoAuthOptions = {}) {
  const maxFails = opts.maxFails ?? (Number(process.env.CRONO_PIN_MAX_FAILS) || 5);
  const lockMs = opts.lockMs ?? (Number(process.env.CRONO_PIN_LOCK_MS) || 60_000);
  const initialPin = opts.initialPin ?? process.env.CRONO_PIN;
  // Inicializa o PIN ao arrancar para garantir persistencia inmediata.
  getCronoPin(db, initialPin);

  const activeDeviceIds = new Set<string>();
  const fails = new Map<string, number[]>();

  const recentFails = (ip: string) => {
    const now = Date.now();
    const list = (fails.get(ip) ?? []).filter((t) => now - t < lockMs);
    fails.set(ip, list);
    return list;
  };

  const sign = (secret: string, payload: string) =>
    createHmac('sha256', secret).update(payload).digest('base64url');

  const getSession = (req: FastifyRequest): CronoSession | null => {
    const raw = readCookie(req, CRONO_COOKIE);
    if (!raw) return null;
    const [estaxeStr, verStr, deviceId, sig] = raw.split('|');
    const estaxe = Number(estaxeStr);
    const version = Number(verStr);
    if (!Number.isInteger(estaxe) || estaxe < 1 || !Number.isInteger(version) || !deviceId || !sig)
      return null;
    const state = getCronoPin(db, initialPin);
    if (version !== state.version) return null;
    if (!safeEqual(sig, sign(state.secret, `${estaxe}|${version}|${deviceId}`))) return null;
    return { estaxe, version, deviceId };
  };

  const buildCookie = (req: FastifyRequest, value: string, maxAge: number) =>
    `${CRONO_COOKIE}=${encodeURIComponent(value)}; Path=/; HttpOnly; SameSite=Lax; Max-Age=${maxAge}` +
    (req.protocol === 'https' ? '; Secure' : '');

  const requireCronoSession = (
    req: FastifyRequest,
    reply: FastifyReply,
    expectedEstaxe?: number,
  ): CronoSession | null => {
    if (!isCronoEnabled(db)) {
      reply.code(403).send(DISABLED_ERROR);
      return null;
    }
    const session = getSession(req);
    if (!session) {
      reply.code(401).send({ error: 'PIN requerido ou sesión revogada' });
      return null;
    }
    if (expectedEstaxe != null && session.estaxe !== expectedEstaxe) {
      reply.code(403).send({ error: `Esta sesión pertence á Estaxe ${session.estaxe}` });
      return null;
    }
    touchCronoDevice(db, session.deviceId, session.estaxe, String(req.headers['user-agent'] ?? ''));
    return session;
  };

  // Rutas públicas de acceso de cronometrador
  app.get('/api/crono/config', async () => ({
    lanes: repo.getEdition(db).lanes,
    enabled: isCronoEnabled(db),
  }));

  app.get('/api/crono/session', async (req) => {
    const session = getSession(req);
    if (!session) return { authenticated: false };
    touchCronoDevice(db, session.deviceId, session.estaxe, String(req.headers['user-agent'] ?? ''));
    return { authenticated: true, estaxe: session.estaxe, deviceId: session.deviceId };
  });

  app.post<{ Body: { pin?: string; estaxe?: number } }>('/api/crono/pin', async (req, reply) => {
    if (!isCronoEnabled(db)) return reply.code(403).send(DISABLED_ERROR);
    const lanes = repo.getEdition(db).lanes;
    const estaxe = Number(req.body?.estaxe);
    if (!Number.isInteger(estaxe) || estaxe < 1 || estaxe > lanes)
      return reply.code(400).send({ error: `Estaxe non válida (1-${lanes})` });

    const tries = recentFails(req.ip);
    if (tries.length >= maxFails)
      return reply.code(429).send({ error: 'Demasiados intentos de PIN. Agarda un minuto.' });

    const pin = String(req.body?.pin ?? '').trim();
    const state = getCronoPin(db, initialPin);
    if (!PIN_RE.test(pin) || !safeEqual(pin, state.pin)) {
      tries.push(Date.now());
      const remaining = Math.max(0, maxFails - tries.length);
      return reply.code(401).send({
        error:
          remaining > 0
            ? `PIN incorrecto (quedan ${remaining} intentos)`
            : 'PIN incorrecto. Dispositivo bloqueado temporalmente.',
      });
    }

    fails.delete(req.ip);
    const existing = getSession(req);
    const deviceId = existing?.deviceId ?? randomUUID();
    const payload = `${estaxe}|${state.version}|${deviceId}`;
    const value = `${payload}|${sign(state.secret, payload)}`;
    reply.header('Set-Cookie', buildCookie(req, value, CRONO_COOKIE_MAX_AGE));
    touchCronoDevice(db, deviceId, estaxe, String(req.headers['user-agent'] ?? ''));
    return { ok: true, estaxe, deviceId };
  });

  app.post('/api/crono/logout', async (req, reply) => {
    const session = getSession(req);
    if (session) {
      activeDeviceIds.delete(session.deviceId);
      db.prepare('DELETE FROM crono_device WHERE device_id = ?').run(session.deviceId);
    }
    reply.header('Set-Cookie', buildCookie(req, '', 0));
    return { ok: true };
  });

  // Rutas exclusivas do secretario (protexidas polo hook de auth.ts)
  app.get('/api/secretary/crono/pin', async () => {
    const { pin, version } = getCronoPin(db, initialPin);
    return { pin, version };
  });

  app.put<{ Body: { pin?: string } }>('/api/secretary/crono/pin', async (req, reply) => {
    const pin = String(req.body?.pin ?? '').trim();
    if (!PIN_RE.test(pin)) return reply.code(400).send({ error: 'O PIN debe ter 4 díxitos' });
    const next = updateCronoPin(db, pin, initialPin);
    return { pin: next.pin, version: next.version };
  });

  app.get('/api/secretary/crono/enabled', async () => ({ enabled: isCronoEnabled(db) }));

  app.put<{ Body: { enabled?: boolean } }>('/api/secretary/crono/enabled', async (req, reply) => {
    if (typeof req.body?.enabled !== 'boolean')
      return reply.code(400).send({ error: 'enabled debe ser true ou false' });
    repo.setSetting(db, 'cronoEnabled', { enabled: req.body.enabled });
    if (!req.body.enabled) opts.onDisabled?.();
    return { enabled: req.body.enabled };
  });

  app.get('/api/secretary/crono/devices', async () => ({
    lanes: listDevicesByEstaxe(db, activeDeviceIds),
  }));

  return { getSession, requireCronoSession, activeDeviceIds };
}
