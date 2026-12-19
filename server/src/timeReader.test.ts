import { describe, expect, it } from 'vitest';
import { buildApp } from './app.ts';
import { openDb } from './db/index.ts';
import * as repo from './db/repo.ts';
import {
  ClaudeCliTimeReader,
  ClaudeTimeReader,
  createTimeReaderFromEnv,
  FakeTimeReader,
  GeminiTimeReader,
} from './timeReader.ts';

const secretaryAuth = { user: 'admin', password: 'secret', secret: 'sec-key', sessionHours: 12 };

async function setupActiveHeat(opts: {
  timeReader: FakeTimeReader | ClaudeTimeReader;
  minConfidence?: number;
  readMaxPerMin?: number;
}) {
  const db = openDb(':memory:');
  const ev = repo.listEvents(db)[0];
  repo.createSwimmer(db, {
    name: 'Carlos',
    birthDate: '1999-05-05',
    sex: 'M',
    email: 'carlos@ex.org',
    collective: '',
    entries: [{ eventId: ev.id, seedCs: 3200 }],
  });
  repo.generateHeats(db, 'seeded');
  const heat = repo.listHeats(db)[0];
  const estaxe = heat.lanes[0].lane;
  const app = buildApp(db, {
    auth: secretaryAuth,
    cronoAuth: { initialPin: '1234' },
    timeReader: opts.timeReader,
    minConfidence: opts.minConfidence ?? 0.8,
    readMaxPerMin: opts.readMaxPerMin ?? 20,
  });
  const secLogin = await app.inject({
    method: 'POST',
    url: '/api/auth/login',
    payload: { user: 'admin', password: 'secret' },
  });
  const secCookie = String(secLogin.headers['set-cookie']).split(';')[0];
  await app.inject({
    method: 'PUT',
    url: '/api/secretary/live/heat',
    headers: { cookie: secCookie },
    payload: { heatId: heat.id },
  });
  const cronoLogin = await app.inject({
    method: 'POST',
    url: '/api/crono/pin',
    payload: { pin: '1234', estaxe },
  });
  const cronoCookie = String(cronoLogin.headers['set-cookie']).split(';')[0];
  return { app, estaxe, cronoCookie };
}

describe('TimeReader e endpoint /api/crono/:estaxe/read (TASK-23)', () => {
  it('camiño feliz con FakeTimeReader, marca confianza baixa e aplica permisos e límite de peticións', async () => {
    const { app, estaxe, cronoCookie } = await setupActiveHeat({
      timeReader: new FakeTimeReader({ time: '0:32,45', confidence: 0.65 }),
      minConfidence: 0.8,
      readMaxPerMin: 2,
    });
    const img = Buffer.from([0xff, 0xd8, 0xff, 0xd9]).toString('base64');

    // Sen sesión -> 401
    expect(
      (
        await app.inject({
          method: 'POST',
          url: `/api/crono/${estaxe}/read`,
          payload: { imageBase64: img },
        })
      ).statusCode,
    ).toBe(401);

    // Outra estaxe -> 403
    const other = estaxe === 1 ? 2 : 1;
    expect(
      (
        await app.inject({
          method: 'POST',
          url: `/api/crono/${other}/read`,
          headers: { cookie: cronoCookie },
          payload: { imageBase64: img },
        })
      ).statusCode,
    ).toBe(403);

    // Camiño feliz (variante normalizada + lowConfidence)
    const ok1 = await app.inject({
      method: 'POST',
      url: `/api/crono/${estaxe}/read`,
      headers: { cookie: cronoCookie },
      payload: { imageBase64: img },
    });
    expect(ok1.statusCode).toBe(200);
    expect(ok1.json()).toMatchObject({ time: '00:32.45', confidence: 0.65, lowConfidence: true });

    // Segunda lectura OK, terceira limitada (429)
    expect(
      (
        await app.inject({
          method: 'POST',
          url: `/api/crono/${estaxe}/read`,
          headers: { cookie: cronoCookie },
          payload: { imageBase64: img },
        })
      ).statusCode,
    ).toBe(200);
    expect(
      (
        await app.inject({
          method: 'POST',
          url: `/api/crono/${estaxe}/read`,
          headers: { cookie: cronoCookie },
          payload: { imageBase64: img },
        })
      ).statusCode,
    ).toBe(429);
  });

  it('camiño de erro devolve time=null con mensaxe e non filtra API key', async () => {
    const logs: Record<string, unknown>[] = [];
    const reader = new ClaudeTimeReader({ apiKey: '', logger: (e) => logs.push(e) });
    const { app, estaxe, cronoCookie } = await setupActiveHeat({ timeReader: reader });
    const img = Buffer.from([0xff, 0xd8, 0xff, 0xd9]).toString('base64');

    const res = await app.inject({
      method: 'POST',
      url: `/api/crono/${estaxe}/read`,
      headers: { cookie: cronoCookie },
      payload: { imageBase64: img },
    });
    expect(res.statusCode).toBe(200);
    expect(res.json()).toMatchObject({ time: null, confidence: 0 });
    expect(res.json().error).toMatch(/ANTHROPIC_API_KEY/);
    expect(logs).toHaveLength(1);
    expect(JSON.stringify(logs[0])).not.toContain('sk-ant');
  });

  it('ClaudeTimeReader parsea saída estruturada de Messages API e normaliza o tempo (sen chamada real)', async () => {
    const logs: Record<string, unknown>[] = [];
    const mockFetch: typeof fetch = async () =>
      new Response(
        JSON.stringify({
          content: [
            {
              type: 'tool_use',
              name: 'report_stopwatch_time',
              input: { time: '0:32,45', confidence: 0.94, legible: true },
            },
          ],
        }),
        { status: 200, headers: { 'Content-Type': 'application/json' } },
      );
    const reader = new ClaudeTimeReader({
      apiKey: 'sk-ant-test-secret',
      model: 'claude-haiku-5-5',
      fetchFn: mockFetch,
      logger: (e) => logs.push(e),
    });
    const res = await reader.read(Buffer.from([0xff, 0xd8, 0xff, 0xd9]), 'image/jpeg');
    expect(res).toEqual({ time: '00:32.45', confidence: 0.94, raw: '0:32,45' });
    expect(logs).toHaveLength(1);
    expect(JSON.stringify(logs[0])).not.toContain('sk-ant-test-secret');
  });

  it('ClaudeCliTimeReader parsea saída JSON do CLI, normaliza o tempo e xestiona erros sen invocar binario real', async () => {
    expect(createTimeReaderFromEnv({ TIME_READER: 'claude-cli' })).toBeInstanceOf(ClaudeCliTimeReader);

    const logs: Record<string, unknown>[] = [];
    let capturedArgs: string[] = [];
    const okReader = new ClaudeCliTimeReader({
      bin: 'claude',
      model: 'haiku',
      runCli: async (_bin, args) => {
        capturedArgs = args;
        return {
          stdout: JSON.stringify({
            type: 'result',
            result: '```json\n{"time":"0:32,45","confidence":0.91,"legible":true}\n```',
          }),
          stderr: '',
        };
      },
      logger: (e) => logs.push(e),
    });

    const ok = await okReader.read(Buffer.from([0xff, 0xd8, 0xff, 0xd9]), 'image/jpeg');
    expect(ok).toEqual({ time: '00:32.45', confidence: 0.91, raw: '0:32,45' });
    expect(capturedArgs).toContain('--output-format');
    expect(capturedArgs).toContain('--allowedTools');
    expect(capturedArgs).toContain('Read');
    expect(capturedArgs).toContain('--model');
    expect(capturedArgs).toContain('haiku');

    const failReader = new ClaudeCliTimeReader({
      bin: 'claude-missing',
      runCli: async () => {
        const err = new Error('spawn claude-missing ENOENT') as NodeJS.ErrnoException;
        err.code = 'ENOENT';
        throw err;
      },
      logger: (e) => logs.push(e),
    });
    const ko = await failReader.read(Buffer.from([0xff, 0xd8, 0xff, 0xd9]), 'image/jpeg');
    expect(ko).toMatchObject({ time: null, confidence: 0 });
    expect(ko.error).toMatch(/claude-missing/);
    expect(logs).toHaveLength(2);
  });

  it('GeminiTimeReader parsea saída JSON de generateContent, normaliza o tempo e non filtra API key', async () => {
    expect(createTimeReaderFromEnv({ TIME_READER: 'gemini' })).toBeInstanceOf(GeminiTimeReader);

    const logs: Record<string, unknown>[] = [];
    let capturedUrl = '';
    let capturedHeaders: Record<string, string> = {};
    const okReader = new GeminiTimeReader({
      apiKey: 'AIza-secret-test',
      model: 'gemini-2.5-flash',
      fetchFn: async (input, init) => {
        capturedUrl = String(input);
        capturedHeaders = (init?.headers ?? {}) as Record<string, string>;
        return new Response(
          JSON.stringify({
            candidates: [
              {
                content: {
                  parts: [
                    {
                      text: '{"large_digits":"00125","small_digits":"711","confidence":0.93,"legible":true}',
                    },
                  ],
                },
              },
            ],
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } },
        );
      },
      logger: (e) => logs.push(e),
    });

    const ok = await okReader.read(Buffer.from([0xff, 0xd8, 0xff, 0xd9]), 'image/jpeg');
    expect(ok).toEqual({ time: '01:25.71', confidence: 0.93, raw: '0:01:25.711' });
    expect(capturedUrl).toContain('gemini-2.5-flash:generateContent');
    expect(capturedUrl).not.toContain('AIza-secret-test');
    expect(capturedHeaders['x-goog-api-key']).toBe('AIza-secret-test');
    expect(JSON.stringify(logs[0])).not.toContain('AIza-secret-test');

    const missingKey = new GeminiTimeReader({ apiKey: '', logger: (e) => logs.push(e) });
    const ko = await missingKey.read(Buffer.from([0xff, 0xd8, 0xff, 0xd9]), 'image/jpeg');
    expect(ko).toMatchObject({ time: null, confidence: 0 });
    expect(ko.error).toMatch(/GEMINI_API_KEY/);

    // Clave Vertex AI Express Mode (AQ.*) usa automaticamente aiplatform.googleapis.com e role='user'
    let vertexUrl = '';
    let vertexBody = '';
    const vertexReader = new GeminiTimeReader({
      apiKey: 'AQ.vertex-express-test',
      model: 'gemini-2.5-flash',
      fetchFn: async (input, init) => {
        vertexUrl = String(input);
        vertexBody = String(init?.body ?? '');
        return new Response(
          JSON.stringify({
            candidates: [
              { content: { parts: [{ text: '{"time":"00:34.12","confidence":0.95,"legible":true}' }] } },
            ],
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } },
        );
      },
      logger: () => {},
    });
    const vRes = await vertexReader.read(Buffer.from([0xff, 0xd8, 0xff, 0xd9]), 'image/jpeg');
    expect(vRes.time).toBe('00:34.12');
    expect(vertexUrl).toBe(
      'https://aiplatform.googleapis.com/v1/publishers/google/models/gemini-2.5-flash:generateContent',
    );
    const parsedVertexBody = JSON.parse(vertexBody);
    expect(parsedVertexBody.contents[0].role).toBe('user');
    expect(parsedVertexBody.generationConfig.thinkingConfig).toEqual({ thinkingBudget: 0 });

    // Modelos gemini-3* usan thinkingLevel: MINIMAL para evitar timeouts por razoamento
    let g3Body = '';
    const g3Reader = new GeminiTimeReader({
      apiKey: 'AIza-test',
      model: 'gemini-3.8-flash',
      fetchFn: async (_input, init) => {
        g3Body = String(init?.body ?? '');
        return new Response(
          JSON.stringify({
            candidates: [
              { content: { parts: [{ text: '{"time":"00:34.12","confidence":0.95,"legible":true}' }] } },
            ],
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } },
        );
      },
      logger: () => {},
    });
    await g3Reader.read(Buffer.from([0xff, 0xd8, 0xff, 0xd9]), 'image/jpeg');
    expect(JSON.parse(g3Body).generationConfig.thinkingConfig).toEqual({ thinkingLevel: 'MINIMAL' });
  });
});
