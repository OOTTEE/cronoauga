import { describe, expect, it } from 'vitest';
import { buildApp } from './app.ts';
import { openDb } from './db/index.ts';

const secretaryAuth = { user: 'admin', password: 'secret', secret: 'sec-key', sessionHours: 12 };

async function loginSecretary(app: ReturnType<typeof buildApp>) {
  const res = await app.inject({
    method: 'POST',
    url: '/api/auth/login',
    payload: { user: 'admin', password: 'secret' },
  });
  return String(res.headers['set-cookie']).split(';')[0];
}

describe('crono PIN auth (TASK-20)', () => {
  it('PIN correcto crea cookie persistente HttpOnly, admite varios dispositivos e rexistra contacto', async () => {
    const app = buildApp(openDb(':memory:'), {
      auth: secretaryAuth,
      cronoAuth: { initialPin: '4321' },
    });

    const cfg = (await app.inject('/api/crono/config')).json();
    expect(cfg.lanes).toBe(8);

    const before = (await app.inject('/api/crono/session')).json();
    expect(before).toEqual({ authenticated: false });

    const ok1 = await app.inject({
      method: 'POST',
      url: '/api/crono/pin',
      payload: { pin: '4321', estaxe: 3 },
      headers: { 'user-agent': 'Phone-A' },
    });
    expect(ok1.statusCode).toBe(200);
    const setCookie = String(ok1.headers['set-cookie']);
    expect(setCookie).toContain('HttpOnly');
    expect(setCookie).toContain('Max-Age=');
    const cookie1 = setCookie.split(';')[0];

    // Segundo dispositivo na mesma estaxe (rescate instantáneo)
    const ok2 = await app.inject({
      method: 'POST',
      url: '/api/crono/pin',
      payload: { pin: '4321', estaxe: 3 },
      headers: { 'user-agent': 'Phone-B' },
    });
    expect(ok2.statusCode).toBe(200);

    const ses = (await app.inject({ url: '/api/crono/session', headers: { cookie: cookie1 } })).json();
    expect(ses).toMatchObject({ authenticated: true, estaxe: 3 });

    // Endpoint de dispositivos do secretario
    const secCookie = await loginSecretary(app);
    const devs = (
      await app.inject({ url: '/api/secretary/crono/devices', headers: { cookie: secCookie } })
    ).json();
    const lane3 = devs.lanes.find((l: { estaxe: number }) => l.estaxe === 3);
    expect(lane3.connected).toBe(true);
    expect(lane3.devices).toHaveLength(2);
  });

  it('PIN incorrecto non crea sesión e bloquea tras superar o límite de intentos', async () => {
    const app = buildApp(openDb(':memory:'), {
      auth: secretaryAuth,
      cronoAuth: { initialPin: '2468', maxFails: 3, lockMs: 60_000 },
    });

    for (let i = 0; i < 3; i++) {
      const bad = await app.inject({
        method: 'POST',
        url: '/api/crono/pin',
        payload: { pin: '0000', estaxe: 1 },
      });
      expect(bad.statusCode).toBe(401);
      expect(bad.headers['set-cookie']).toBeUndefined();
    }

    const blocked = await app.inject({
      method: 'POST',
      url: '/api/crono/pin',
      payload: { pin: '2468', estaxe: 1 },
    });
    expect(blocked.statusCode).toBe(429);
  });

  it('cambiar o PIN revoga cookies anteriores e o novo PIN funciona', async () => {
    const app = buildApp(openDb(':memory:'), {
      auth: secretaryAuth,
      cronoAuth: { initialPin: '1111' },
    });
    const secCookie = await loginSecretary(app);

    const first = await app.inject({
      method: 'POST',
      url: '/api/crono/pin',
      payload: { pin: '1111', estaxe: 2 },
    });
    const oldCookie = String(first.headers['set-cookie']).split(';')[0];

    const changed = await app.inject({
      method: 'PUT',
      url: '/api/secretary/crono/pin',
      headers: { cookie: secCookie },
      payload: { pin: '9876' },
    });
    expect(changed.statusCode).toBe(200);
    expect(changed.json()).toMatchObject({ pin: '9876', version: 2 });

    // A cookie vella queda invalidada
    const revoked = (await app.inject({ url: '/api/crono/session', headers: { cookie: oldCookie } })).json();
    expect(revoked).toEqual({ authenticated: false });

    // O PIN antigo xa non vale, o novo si
    expect(
      (
        await app.inject({
          method: 'POST',
          url: '/api/crono/pin',
          payload: { pin: '1111', estaxe: 2 },
        })
      ).statusCode,
    ).toBe(401);
    expect(
      (
        await app.inject({
          method: 'POST',
          url: '/api/crono/pin',
          payload: { pin: '9876', estaxe: 2 },
        })
      ).statusCode,
    ).toBe(200);
  });

  it('unha sesión de cronometrador recibe 401 nas rutas da API do secretario', async () => {
    const app = buildApp(openDb(':memory:'), {
      auth: secretaryAuth,
      cronoAuth: { initialPin: '5555' },
    });

    const login = await app.inject({
      method: 'POST',
      url: '/api/crono/pin',
      payload: { pin: '5555', estaxe: 4 },
    });
    const cronoCookie = String(login.headers['set-cookie']).split(';')[0];

    for (const url of ['/api/swimmers', '/api/secretary/crono/pin', '/api/secretary/crono/devices']) {
      const res = await app.inject({ url, headers: { cookie: cronoCookie } });
      expect(res.statusCode).toBe(401);
    }
  });

  it('logout limpa a cookie, elimina o dispositivo da estaxe e permite entrar noutra estaxe', async () => {
    const app = buildApp(openDb(':memory:'), {
      auth: secretaryAuth,
      cronoAuth: { initialPin: '1234' },
    });
    const secCookie = await loginSecretary(app);

    const login1 = await app.inject({
      method: 'POST',
      url: '/api/crono/pin',
      payload: { pin: '1234', estaxe: 2 },
    });
    const cookie1 = String(login1.headers['set-cookie']).split(';')[0];

    const out = await app.inject({
      method: 'POST',
      url: '/api/crono/logout',
      headers: { cookie: cookie1 },
    });
    expect(out.statusCode).toBe(200);
    expect(String(out.headers['set-cookie'])).toContain('Max-Age=0');

    const devs = (
      await app.inject({ url: '/api/secretary/crono/devices', headers: { cookie: secCookie } })
    ).json();
    expect(devs.lanes.find((l: { estaxe: number }) => l.estaxe === 2).devices).toHaveLength(0);

    // Pode entrar noutra estaxe co PIN
    const login2 = await app.inject({
      method: 'POST',
      url: '/api/crono/pin',
      payload: { pin: '1234', estaxe: 5 },
    });
    expect(login2.statusCode).toBe(200);
    expect(login2.json().estaxe).toBe(5);
  });

  it('desactivar a toma de tempos bloquea /api/crono/* sen revogar as sesións', async () => {
    const app = buildApp(openDb(':memory:'), { auth: secretaryAuth, cronoAuth: { initialPin: '4321' } });
    const login = () =>
      app.inject({ method: 'POST', url: '/api/crono/pin', payload: { pin: '4321', estaxe: 1 } });
    const cookie = String((await login()).headers['set-cookie']).split(';')[0];
    const secCookie = await loginSecretary(app);
    const toggle = (enabled: boolean) =>
      app.inject({
        method: 'PUT',
        url: '/api/secretary/crono/enabled',
        payload: { enabled },
        headers: { cookie: secCookie },
      });
    const octavilla = () => app.inject({ url: '/api/crono/1/octavilla', headers: { cookie } });

    await toggle(false);
    expect((await app.inject('/api/crono/config')).json().enabled).toBe(false);
    expect((await octavilla()).json()).toMatchObject({ disabled: true });
    expect((await octavilla()).statusCode).toBe(403);
    expect((await login()).statusCode).toBe(403);

    await toggle(true);
    expect((await octavilla()).statusCode).toBe(200);
  });
});
