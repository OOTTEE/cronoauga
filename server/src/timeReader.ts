import { execFile } from 'node:child_process';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { promisify } from 'node:util';
import { normalizeCronoTime, type TimeReader, type TimeReadResult } from '@auga/shared';

const execFileAsync = promisify(execFile);

export interface FakeTimeReaderOptions {
  time?: string | null;
  confidence?: number;
  raw?: string;
  error?: string;
}

/** Lector simulado determinista para tests e desenvolvemento sen rede nin API key. */
export class FakeTimeReader implements TimeReader {
  private readonly result: TimeReadResult;

  constructor(opts: FakeTimeReaderOptions = {}) {
    const rawTime = opts.time !== undefined ? opts.time : '00:34.56';
    const normalized = rawTime != null ? normalizeCronoTime(rawTime) : null;
    this.result = {
      time: normalized,
      confidence: opts.confidence ?? (normalized ? 0.95 : 0),
      raw: opts.raw ?? (rawTime ?? ''),
      ...(opts.error ? { error: opts.error } : {}),
    };
  }

  async read(): Promise<TimeReadResult> {
    return { ...this.result };
  }
}

export interface ClaudeTimeReaderOptions {
  apiKey?: string;
  model?: string;
  timeoutMs?: number;
  maxRetries?: number;
  apiUrl?: string;
  fetchFn?: typeof fetch;
  logger?: (entry: Record<string, unknown>) => void;
}

const DEFAULT_MODEL = 'claude-haiku-5-5';
const DEFAULT_API_URL = 'https://api.anthropic.com/v1/messages';

const PROMPT =
  'Esta foto mostra un cronómetro dixital de piscina cun tempo no formato MM:SS.CC (minutos, segundos e centésimas). ' +
  'Le o tempo principal mostrado na pantalla e devólveo usando a ferramenta report_stopwatch_time. ' +
  'Se a pantalla está borrosa, tapada, con reflexos ou non se pode ler con seguridade, devolve legible=false e time=null en lugar de inventar.';

const STOPWATCH_TOOL = {
  name: 'report_stopwatch_time',
  description: 'Informa do tempo lido no cronómetro dixital de piscina.',
  input_schema: {
    type: 'object',
    properties: {
      time: {
        type: ['string', 'null'],
        description: 'Tempo en formato MM:SS.CC (p. ex. 00:32.45) ou null se é ilexible.',
      },
      confidence: {
        type: 'number',
        minimum: 0,
        maximum: 1,
        description: 'Nivel de confianza da lectura entre 0 e 1.',
      },
      legible: {
        type: 'boolean',
        description: 'true se o tempo se le con claridade; false en caso contrario.',
      },
    },
    required: ['time', 'confidence', 'legible'],
  },
};

function clampConfidence(v: unknown): number {
  const n = Number(v);
  if (!Number.isFinite(n)) return 0;
  return Math.max(0, Math.min(1, n));
}

/**
 * Lector real con Claude (Messages API + visión + saída estruturada por tool use).
 * A API key só existe no servidor; nunca se inclúe nos logs nin nas respostas.
 */
export class ClaudeTimeReader implements TimeReader {
  private readonly apiKey: string;
  private readonly model: string;
  private readonly timeoutMs: number;
  private readonly maxRetries: number;
  private readonly apiUrl: string;
  private readonly fetchFn: typeof fetch;
  private readonly logger: (entry: Record<string, unknown>) => void;

  constructor(opts: ClaudeTimeReaderOptions = {}) {
    this.apiKey = (opts.apiKey ?? '').trim();
    this.model = (opts.model ?? DEFAULT_MODEL).trim() || DEFAULT_MODEL;
    this.timeoutMs = opts.timeoutMs ?? 10_000;
    this.maxRetries = opts.maxRetries ?? 1;
    this.apiUrl = opts.apiUrl ?? DEFAULT_API_URL;
    this.fetchFn = opts.fetchFn ?? fetch;
    this.logger = opts.logger ?? ((entry) => console.info(JSON.stringify(entry)));
  }

  private log(startedAt: number, res: TimeReadResult) {
    this.logger({
      event: 'time_reader',
      model: this.model,
      latencyMs: Date.now() - startedAt,
      confidence: res.confidence,
      ok: res.time != null,
      ...(res.error ? { error: res.error } : {}),
    });
  }

  async read(image: Uint8Array, mimeType = 'image/jpeg'): Promise<TimeReadResult> {
    const startedAt = Date.now();
    if (!this.apiKey) {
      const res: TimeReadResult = {
        time: null,
        confidence: 0,
        raw: '',
        error: 'Falta ANTHROPIC_API_KEY no servidor',
      };
      this.log(startedAt, res);
      return res;
    }

    const mediaType = ['image/jpeg', 'image/png', 'image/webp', 'image/gif'].includes(mimeType)
      ? mimeType
      : 'image/jpeg';
    const body = JSON.stringify({
      model: this.model,
      max_tokens: 256,
      tools: [STOPWATCH_TOOL],
      tool_choice: { type: 'tool', name: 'report_stopwatch_time' },
      messages: [
        {
          role: 'user',
          content: [
            {
              type: 'image',
              source: {
                type: 'base64',
                media_type: mediaType,
                data: Buffer.from(image).toString('base64'),
              },
            },
            { type: 'text', text: PROMPT },
          ],
        },
      ],
    });

    let lastError = 'Erro descoñecido lendo o cronómetro';
    for (let attempt = 0; attempt <= this.maxRetries; attempt++) {
      try {
        const response = await this.fetchFn(this.apiUrl, {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            'x-api-key': this.apiKey,
            'anthropic-version': '2023-06-01',
          },
          body,
          signal: AbortSignal.timeout(this.timeoutMs),
        });

        if (!response.ok) {
          lastError = `API de Claude devolveu HTTP ${response.status}`;
          if (response.status >= 500 && attempt < this.maxRetries) continue;
          const fail: TimeReadResult = { time: null, confidence: 0, raw: '', error: lastError };
          this.log(startedAt, fail);
          return fail;
        }

        const payload = (await response.json()) as {
          content?: { type: string; name?: string; input?: Record<string, unknown> }[];
        };
        const toolUse = payload.content?.find(
          (c) => c.type === 'tool_use' && c.name === 'report_stopwatch_time',
        );
        const input = toolUse?.input;
        if (!input) {
          const fail: TimeReadResult = {
            time: null,
            confidence: 0,
            raw: JSON.stringify(payload.content ?? []),
            error: 'Resposta sen datos estruturados',
          };
          this.log(startedAt, fail);
          return fail;
        }

        const raw = typeof input.time === 'string' ? input.time : '';
        const confidence = clampConfidence(input.confidence);
        const legible = input.legible !== false;
        const normalized = legible && raw ? normalizeCronoTime(raw) : null;
        const result: TimeReadResult = {
          time: normalized,
          confidence: normalized ? confidence : Math.min(confidence, 0.5),
          raw,
          ...(!normalized ? { error: 'Non se puido ler un tempo válido na foto' } : {}),
        };
        this.log(startedAt, result);
        return result;
      } catch (err) {
        const msg = err instanceof Error ? err.message : String(err);
        lastError = /abort|timeout/i.test(msg) ? 'Tempo de espera esgotado (timeout)' : 'Erro de rede coa API de Claude';
        if (attempt < this.maxRetries) continue;
      }
    }

    const res: TimeReadResult = { time: null, confidence: 0, raw: '', error: lastError };
    this.log(startedAt, res);
    return res;
  }
}

export type CliRunner = (
  bin: string,
  args: string[],
  opts: { timeout: number; maxBuffer: number },
) => Promise<{ stdout: string; stderr: string }>;

export interface ClaudeCliTimeReaderOptions {
  bin?: string;
  model?: string;
  timeoutMs?: number;
  runCli?: CliRunner;
  logger?: (entry: Record<string, unknown>) => void;
}

function extractCliJson(stdout: string): Record<string, unknown> | null {
  const trimmed = stdout.trim();
  if (!trimmed) return null;
  let outer: unknown = null;
  try {
    outer = JSON.parse(trimmed);
  } catch {
    // non é JSON puro na raíz; intentaremos extraer o bloque {...} abaixo
  }
  if (outer && typeof outer === 'object') {
    const obj = outer as Record<string, unknown>;
    if (obj.structured_output && typeof obj.structured_output === 'object') {
      return obj.structured_output as Record<string, unknown>;
    }
    if ('time' in obj || 'legible' in obj) return obj;
    if (typeof obj.result === 'string') {
      const match = /\{[\s\S]*\}/.exec(obj.result);
      if (match) {
        try {
          return JSON.parse(match[0]) as Record<string, unknown>;
        } catch {
          return null;
        }
      }
    }
  }
  const match = /\{[\s\S]*\}/.exec(trimmed);
  if (!match) return null;
  try {
    return JSON.parse(match[0]) as Record<string, unknown>;
  } catch {
    return null;
  }
}

/**
 * Lector de cronómetro mediante Claude CLI (`claude -p ... --output-format json --allowedTools Read`).
 * Garda a foto nun ficheiro temporal que se borra sempre ao rematar.
 */
export class ClaudeCliTimeReader implements TimeReader {
  private readonly bin: string;
  private readonly model: string;
  private readonly timeoutMs: number;
  private readonly runCli: CliRunner;
  private readonly logger: (entry: Record<string, unknown>) => void;

  constructor(opts: ClaudeCliTimeReaderOptions = {}) {
    this.bin = (opts.bin ?? 'claude').trim() || 'claude';
    this.model = (opts.model ?? '').trim();
    this.timeoutMs = opts.timeoutMs ?? 30_000;
    this.runCli =
      opts.runCli ??
      (async (bin, args, execOpts) => {
        const { stdout, stderr } = await execFileAsync(bin, args, {
          ...execOpts,
          encoding: 'utf8',
        });
        return { stdout, stderr };
      });
    this.logger = opts.logger ?? ((entry) => console.info(JSON.stringify(entry)));
  }

  private log(startedAt: number, res: TimeReadResult) {
    this.logger({
      event: 'time_reader',
      provider: 'claude-cli',
      model: this.model || 'cli-default',
      latencyMs: Date.now() - startedAt,
      confidence: res.confidence,
      ok: res.time != null,
      ...(res.error ? { error: res.error } : {}),
    });
  }

  async read(image: Uint8Array, mimeType = 'image/jpeg'): Promise<TimeReadResult> {
    const startedAt = Date.now();
    const ext =
      mimeType === 'image/png' ? 'png' : mimeType === 'image/webp' ? 'webp' : 'jpg';
    const tmpDir = mkdtempSync(join(tmpdir(), 'cronoauga-cli-'));
    const imgPath = join(tmpDir, `crono.${ext}`);
    try {
      writeFileSync(imgPath, image);
      const prompt =
        `Le a imaxe en "${imgPath}". Mostra un cronómetro dixital de piscina con formato MM:SS.CC. ` +
        'Responde ÚNICAMENTE cun obxecto JSON válido coa forma {"time":"MM:SS.CC"|null,"confidence":0..1,"legible":true|false}. ' +
        'Se non se le con seguridade, devolve legible=false e time=null sen inventar.';
      const args = [
        '-p',
        prompt,
        '--output-format',
        'json',
        '--allowedTools',
        'Read',
        '--add-dir',
        tmpDir,
      ];
      if (this.model) args.push('--model', this.model);

      const { stdout } = await this.runCli(this.bin, args, {
        timeout: this.timeoutMs,
        maxBuffer: 5 * 1024 * 1024,
      });
      const parsed = extractCliJson(stdout);
      if (!parsed) {
        const fail: TimeReadResult = {
          time: null,
          confidence: 0,
          raw: stdout.slice(0, 300),
          error: 'Claude CLI non devolveu un JSON válido',
        };
        this.log(startedAt, fail);
        return fail;
      }

      const raw = typeof parsed.time === 'string' ? parsed.time : '';
      const confidence = clampConfidence(parsed.confidence);
      const legible = parsed.legible !== false;
      const normalized = legible && raw ? normalizeCronoTime(raw) : null;
      const result: TimeReadResult = {
        time: normalized,
        confidence: normalized ? confidence : Math.min(confidence, 0.5),
        raw,
        ...(!normalized ? { error: 'Non se puido ler un tempo válido na foto' } : {}),
      };
      this.log(startedAt, result);
      return result;
    } catch (err) {
      const code = (err as NodeJS.ErrnoException)?.code;
      const msg = err instanceof Error ? err.message : String(err);
      const error =
        code === 'ENOENT'
          ? `Non se atopou o binario de Claude CLI (${this.bin})`
          : /killed|timeout|ETIMEDOUT/i.test(msg)
            ? 'Tempo de espera esgotado en Claude CLI (timeout)'
            : `Erro executando Claude CLI: ${msg.slice(0, 160)}`;
      const fail: TimeReadResult = { time: null, confidence: 0, raw: '', error };
      this.log(startedAt, fail);
      return fail;
    } finally {
      rmSync(tmpDir, { recursive: true, force: true });
    }
  }
}

export interface GeminiTimeReaderOptions {
  apiKey?: string;
  model?: string;
  timeoutMs?: number;
  maxRetries?: number;
  apiBaseUrl?: string;
  fetchFn?: typeof fetch;
  logger?: (entry: Record<string, unknown>) => void;
}

const DEFAULT_GEMINI_MODEL = 'gemini-2.5-flash';
const DEFAULT_GEMINI_BASE_URL = 'https://generativelanguage.googleapis.com/v1beta/models';
const DEFAULT_VERTEX_EXPRESS_BASE_URL = 'https://aiplatform.googleapis.com/v1/publishers/google/models';

const GEMINI_PROMPT =
  'Esta foto mostra un cronómetro dixital de piscina cun tempo no formato MM:SS.CC (minutos, segundos e centésimas). ' +
  'Le o tempo principal mostrado na pantalla e devolve un obxecto JSON cos campos time (formato MM:SS.CC ou null), ' +
  'confidence (0..1) e legible (boolean). Se a pantalla está borrosa, tapada, con reflexos ou non se le con seguridade, ' +
  'devolve legible=false e time=null en lugar de inventar.';

/**
 * Lector real coa API REST de Gemini (`generateContent` + visión + saída JSON estruturada).
 * A API key envíase só na cabeceira `x-goog-api-key` desde o servidor; nunca chega ao cliente nin aos logs.
 */
export class GeminiTimeReader implements TimeReader {
  private readonly apiKey: string;
  private readonly model: string;
  private readonly timeoutMs: number;
  private readonly maxRetries: number;
  private readonly apiBaseUrl: string;
  private readonly fetchFn: typeof fetch;
  private readonly logger: (entry: Record<string, unknown>) => void;

  constructor(opts: GeminiTimeReaderOptions = {}) {
    this.apiKey = (opts.apiKey ?? '').trim();
    this.model = (opts.model ?? DEFAULT_GEMINI_MODEL).trim() || DEFAULT_GEMINI_MODEL;
    this.timeoutMs = opts.timeoutMs ?? 20_000;
    this.maxRetries = opts.maxRetries ?? 1;
    const defaultBase = this.apiKey.startsWith('AQ.')
      ? DEFAULT_VERTEX_EXPRESS_BASE_URL
      : DEFAULT_GEMINI_BASE_URL;
    this.apiBaseUrl = (opts.apiBaseUrl ?? defaultBase).replace(/\/+$/, '');
    this.fetchFn = opts.fetchFn ?? fetch;
    this.logger = opts.logger ?? ((entry) => console.info(JSON.stringify(entry)));
  }

  private log(startedAt: number, res: TimeReadResult) {
    this.logger({
      event: 'time_reader',
      provider: 'gemini',
      model: this.model,
      latencyMs: Date.now() - startedAt,
      confidence: res.confidence,
      ok: res.time != null,
      ...(res.error ? { error: res.error } : {}),
    });
  }

  async read(image: Uint8Array, mimeType = 'image/jpeg'): Promise<TimeReadResult> {
    const startedAt = Date.now();
    if (!this.apiKey) {
      const res: TimeReadResult = {
        time: null,
        confidence: 0,
        raw: '',
        error: 'Falta GEMINI_API_KEY no servidor',
      };
      this.log(startedAt, res);
      return res;
    }

    const mediaType = ['image/jpeg', 'image/png', 'image/webp', 'image/gif'].includes(mimeType)
      ? mimeType
      : 'image/jpeg';
    const url = `${this.apiBaseUrl}/${encodeURIComponent(this.model)}:generateContent`;
    const thinkingConfig = this.model.startsWith('gemini-3')
      ? { thinkingLevel: 'MINIMAL' }
      : this.model.startsWith('gemini-2.5-')
        ? { thinkingBudget: 0 }
        : undefined;
    const body = JSON.stringify({
      contents: [
        {
          role: 'user',
          parts: [
            {
              inline_data: {
                mime_type: mediaType,
                data: Buffer.from(image).toString('base64'),
              },
            },
            { text: GEMINI_PROMPT },
          ],
        },
      ],
      generationConfig: {
        ...(thinkingConfig ? { thinkingConfig } : {}),
        responseMimeType: 'application/json',
        responseSchema: {
          type: 'OBJECT',
          properties: {
            time: { type: 'STRING', nullable: true },
            confidence: { type: 'NUMBER' },
            legible: { type: 'BOOLEAN' },
          },
          required: ['confidence', 'legible'],
        },
      },
    });

    let lastError = 'Erro descoñecido lendo o cronómetro con Gemini';
    for (let attempt = 0; attempt <= this.maxRetries; attempt++) {
      try {
        const response = await this.fetchFn(url, {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            'x-goog-api-key': this.apiKey,
          },
          body,
          signal: AbortSignal.timeout(this.timeoutMs),
        });

        if (!response.ok) {
          let detail = '';
          try {
            const errJson = (await response.json()) as { error?: { message?: string } };
            if (errJson?.error?.message) {
              detail = `: ${errJson.error.message.replaceAll(this.apiKey, '[redacted]').slice(0, 160)}`;
            }
          } catch {
            // ignorar se o corpo de erro non é JSON
          }
          lastError = `API de Gemini devolveu HTTP ${response.status}${detail}`;
          if (response.status >= 500 && attempt < this.maxRetries) continue;
          const fail: TimeReadResult = { time: null, confidence: 0, raw: '', error: lastError };
          this.log(startedAt, fail);
          return fail;
        }

        const payload = (await response.json()) as {
          candidates?: { content?: { parts?: { text?: string }[] } }[];
        };
        const text = payload.candidates?.[0]?.content?.parts?.[0]?.text ?? '';
        const parsed = extractCliJson(text);
        if (!parsed) {
          const fail: TimeReadResult = {
            time: null,
            confidence: 0,
            raw: text.slice(0, 300),
            error: 'Gemini non devolveu un JSON válido',
          };
          this.log(startedAt, fail);
          return fail;
        }

        const raw = typeof parsed.time === 'string' ? parsed.time : '';
        const confidence = clampConfidence(parsed.confidence);
        const legible = parsed.legible !== false;
        const normalized = legible && raw ? normalizeCronoTime(raw) : null;
        const result: TimeReadResult = {
          time: normalized,
          confidence: normalized ? confidence : Math.min(confidence, 0.5),
          raw,
          ...(!normalized ? { error: 'Non se puido ler un tempo válido na foto' } : {}),
        };
        this.log(startedAt, result);
        return result;
      } catch (err) {
        const msg = err instanceof Error ? err.message : String(err);
        lastError = /abort|timeout/i.test(msg)
          ? 'Tempo de espera esgotado (timeout) en Gemini'
          : 'Erro de rede coa API de Gemini';
        if (attempt < this.maxRetries) continue;
      }
    }

    const res: TimeReadResult = { time: null, confidence: 0, raw: '', error: lastError };
    this.log(startedAt, res);
    return res;
  }
}

export function createTimeReaderFromEnv(env: NodeJS.ProcessEnv = process.env): TimeReader {
  const mode = (env.TIME_READER ?? 'fake').toLowerCase();
  const customTimeout = Number(env.TIME_READER_TIMEOUT_MS);
  const timeoutMs = Number.isFinite(customTimeout) && customTimeout > 0 ? customTimeout : undefined;
  if (mode === 'claude') {
    return new ClaudeTimeReader({
      apiKey: env.ANTHROPIC_API_KEY,
      model: env.TIME_READER_MODEL || DEFAULT_MODEL,
      timeoutMs,
    });
  }
  if (mode === 'gemini') {
    return new GeminiTimeReader({
      apiKey: env.GEMINI_API_KEY,
      model: env.TIME_READER_MODEL || DEFAULT_GEMINI_MODEL,
      apiBaseUrl: env.GEMINI_API_BASE_URL || undefined,
      timeoutMs,
    });
  }
  if (mode === 'claude-cli') {
    const timeout = Number(env.TIME_READER_CLI_TIMEOUT_MS);
    return new ClaudeCliTimeReader({
      bin: env.CLAUDE_CLI_BIN || 'claude',
      model: env.TIME_READER_MODEL || undefined,
      timeoutMs: Number.isFinite(timeout) && timeout > 0 ? timeout : 30_000,
    });
  }
  return new FakeTimeReader({
    time: env.FAKE_TIME_READER_VALUE ?? '00:34.56',
    confidence: env.FAKE_TIME_READER_CONFIDENCE ? Number(env.FAKE_TIME_READER_CONFIDENCE) : 0.95,
  });
}
