import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { buildApp } from './app.ts';
import { openDb } from './db/index.ts';
import { authConfigFromEnv } from './auth.ts';

const FIXTURE = new URL('../../fixtures/inscricions-exemplo.xlsx', import.meta.url);

async function importFixture(app: ReturnType<typeof buildApp>) {
  const form = new FormData();
  form.append('file', new Blob([readFileSync(FIXTURE)]), 'respostas.xlsx');
  const preview = (await app.inject({ method: 'POST', url: '/api/import/preview', payload: form })).json();
  return (
    await app.inject({ method: 'POST', url: '/api/import/commit', payload: { rows: preview.rows } })
  ).json();
}

describe('API', () => {
  it('fluxo completo: importar, series, tempos e resultados', async () => {
    const app = buildApp(openDb(':memory:'));
    expect(await importFixture(app)).toEqual({ created: 16, updated: 0 });

    const heats = (
      await app.inject({ method: 'POST', url: '/api/heats/generate', payload: { strategy: 'seeded' } })
    ).json();
    expect(heats.length).toBeGreaterThan(0);
    const lane = heats[0].lanes[0];
    await app.inject({
      method: 'PUT',
      url: `/api/entries/${lane.entryId}/timing`,
      payload: { readings: [3500, 3400, 3450] },
    });

    const timing = (await app.inject(`/api/heats/${heats[0].id}/timing`)).json();
    expect(timing.lanes[0].result).toMatchObject({ timeCs: 3450, status: 'OK' });
    const { rows } = (await app.inject('/api/results')).json();
    expect(rows.find((r: { entryId: number }) => r.entryId === lane.entryId).timeCs).toBe(3450);
    const xlsx = await app.inject('/api/export/results.xlsx');
    expect(xlsx.statusCode).toBe(200);
    expect(xlsx.rawPayload.subarray(0, 2).toString()).toBe('PK');
  });

  it('a copia de seguridade restaura a BD igual', async () => {
    const a = buildApp(openDb(':memory:'));
    await importFixture(a);
    const backup = (await a.inject('/api/backup')).json();
    const b = buildApp(openDb(':memory:'));
    expect((await b.inject({ method: 'POST', url: '/api/backup', payload: backup })).statusCode).toBe(200);
    expect((await b.inject('/api/backup')).json()).toEqual(backup);
  });

  it('rexeita unha copia non válida', async () => {
    const app = buildApp(openDb(':memory:'));
    expect((await app.inject({ method: 'POST', url: '/api/backup', payload: { foo: 1 } })).statusCode).toBe(
      400,
    );
  });

  it('rexeita un inscrito con datos non válidos', async () => {
    const app = buildApp(openDb(':memory:'));
    const res = await app.inject({
      method: 'POST',
      url: '/api/swimmers',
      payload: { name: 'Ana', sex: 'X' },
    });
    expect([res.statusCode, res.json().error]).toEqual([400, 'Sexo non válido']);
  });

  it('non borra todos os inscritos sen confirmación explícita', async () => {
    const app = buildApp(openDb(':memory:'));
    await importFixture(app);
    expect((await app.inject({ method: 'DELETE', url: '/api/swimmers' })).statusCode).toBe(400);
    expect((await app.inject('/api/swimmers')).json()).toHaveLength(16);
  });
});

describe('login', () => {
  const auth = { user: 'admin', password: 'segredo', secret: 'x', sessionHours: 12 };
  const login = (app: ReturnType<typeof buildApp>, password: string) =>
    app.inject({ method: 'POST', url: '/api/auth/login', payload: { user: 'admin', password } });

  it('protexe a API: 401 sen sesión, login KO/OK, acceso coa cookie e 429 tras 5 fallos', async () => {
    const app = buildApp(openDb(':memory:'), { auth });
    expect((await app.inject('/api/swimmers')).statusCode).toBe(401);
    expect((await app.inject('/api/health')).statusCode).toBe(200);

    const ko = await login(app, 'mal');
    expect(ko.statusCode).toBe(401);
    expect(ko.headers['set-cookie']).toBeUndefined();

    const ok = await login(app, 'segredo');
    const cookie = String(ok.headers['set-cookie']).split(';')[0];
    expect((await app.inject({ url: '/api/swimmers', headers: { cookie } })).statusCode).toBe(200);
    expect((await app.inject({ url: '/api/swimmers', headers: { cookie: cookie + 'x' } })).statusCode).toBe(
      401,
    );

    for (let i = 0; i < 5; i++) await login(app, 'mal'); // o login OK anterior reinicia o contador
    expect((await login(app, 'segredo')).statusCode).toBe(429);
  });

  it('AUTH_REQUIRED sen credenciais impide arrancar; sen variables a app queda aberta', () => {
    expect(() => authConfigFromEnv({ AUTH_REQUIRED: '1' })).toThrow(/AUTH_USER/);
    expect(authConfigFromEnv({})).toBeNull();
  });
});
