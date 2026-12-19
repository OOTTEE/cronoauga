import { createHmac, randomBytes, timingSafeEqual } from 'node:crypto';
import type { FastifyInstance, FastifyRequest } from 'fastify';

/**
 * Login moi básico: un único usuario definido por variables de contorno.
 * A sesión é unha cookie asinada (HMAC) co usuario e a caducidade; non se garda nada no servidor.
 */
export interface AuthConfig {
  user: string;
  password: string;
  secret: string;
  sessionHours: number;
}

const COOKIE = 'cronoauga_session';
const MAX_FAILS = 5;
const FAIL_WINDOW_MS = 60_000;

/** Le a configuración do contorno. Sen credenciais devolve null (app aberta, uso local). */
export function authConfigFromEnv(env: NodeJS.ProcessEnv): AuthConfig | null {
  const { AUTH_USER: user, AUTH_PASSWORD: password } = env;
  if (!user || !password) {
    if (env.AUTH_REQUIRED === '1' || env.AUTH_REQUIRED === 'true')
      throw new Error('AUTH_REQUIRED está activo pero faltan AUTH_USER e/ou AUTH_PASSWORD');
    return null;
  }
  const hours = Number(env.AUTH_SESSION_HOURS);
  return {
    user,
    password,
    // Sen AUTH_SECRET as sesións caen ao reiniciar o servidor.
    secret: env.AUTH_SECRET || randomBytes(32).toString('hex'),
    sessionHours: Number.isFinite(hours) && hours > 0 ? hours : 12,
  };
}

const safeEqual = (a: string, b: string) => {
  const x = createHmac('sha256', 'cmp').update(a).digest();
  const y = createHmac('sha256', 'cmp').update(b).digest();
  return timingSafeEqual(x, y); // mesmo tamaño sempre: non filtra a lonxitude
};

function readCookie(req: FastifyRequest, name: string) {
  for (const part of (req.headers.cookie ?? '').split(';')) {
    const [k, ...v] = part.trim().split('=');
    if (k === name) return decodeURIComponent(v.join('='));
  }
  return null;
}

export function registerAuth(app: FastifyInstance, cfg: AuthConfig | null) {
  const sign = (payload: string) => createHmac('sha256', cfg!.secret).update(payload).digest('base64url');
  const sessionUser = (req: FastifyRequest): string | null => {
    if (!cfg) return null;
    const raw = readCookie(req, COOKIE);
    const [user, exp, sig] = raw?.split('|') ?? [];
    if (!user || !exp || !sig || !safeEqual(sig, sign(`${user}|${exp}`))) return null;
    return Number(exp) > Date.now() && user === cfg.user ? user : null;
  };
  const cookie = (req: FastifyRequest, value: string, maxAge: number) =>
    `${COOKIE}=${encodeURIComponent(value)}; Path=/; HttpOnly; SameSite=Lax; Max-Age=${maxAge}` +
    (req.protocol === 'https' ? '; Secure' : '');

  // Intentos fallidos por IP (xanela deslizante dun minuto).
  const fails = new Map<string, number[]>();
  const recentFails = (ip: string) => {
    const now = Date.now();
    const list = (fails.get(ip) ?? []).filter((t) => now - t < FAIL_WINDOW_MS);
    fails.set(ip, list);
    return list;
  };

  app.get('/api/auth/me', async (req) => ({ enabled: !!cfg, user: sessionUser(req) }));

  app.post<{ Body: { user?: string; password?: string } }>('/api/auth/login', async (req, reply) => {
    if (!cfg) return { enabled: false, user: null };
    const tries = recentFails(req.ip);
    if (tries.length >= MAX_FAILS)
      return reply.code(429).send({ error: 'Demasiados intentos. Agarda un minuto.' });
    const okUser = safeEqual(String(req.body?.user ?? ''), cfg.user);
    const okPass = safeEqual(String(req.body?.password ?? ''), cfg.password);
    if (!okUser || !okPass) {
      tries.push(Date.now());
      return reply.code(401).send({ error: 'Usuario ou contrasinal incorrectos' });
    }
    fails.delete(req.ip);
    const exp = Date.now() + cfg.sessionHours * 3600_000;
    const value = `${cfg.user}|${exp}|${sign(`${cfg.user}|${exp}`)}`;
    reply.header('Set-Cookie', cookie(req, value, Math.round(cfg.sessionHours * 3600)));
    return { enabled: true, user: cfg.user };
  });

  app.post('/api/auth/logout', async (req, reply) => {
    reply.header('Set-Cookie', cookie(req, '', 0));
    return { ok: true };
  });

  // Todo /api/* (incluído o SSE) require sesión, agás auth, health e as rutas de cronometrador (/api/crono/*).
  app.addHook('onRequest', async (req, reply) => {
    if (!cfg) return;
    const path = req.url.split('?')[0];
    if (
      !path.startsWith('/api/') ||
      path.startsWith('/api/auth/') ||
      path.startsWith('/api/crono/') ||
      path === '/api/health'
    )
      return;
    if (!sessionUser(req)) return reply.code(401).send({ error: 'Sesión non iniciada' });
  });
}
