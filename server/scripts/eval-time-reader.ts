/**
 * Script manual (fóra de CI) para medir a precisión do TimeReader (Claude ou Gemini) cunha carpeta de fotos reais do crono.
 *
 * Uso:
 *   TIME_READER=gemini GEMINI_API_KEY=... npx tsx server/scripts/eval-time-reader.ts ./fotos-crono [expected.json]
 *   TIME_READER=claude ANTHROPIC_API_KEY=sk-ant-... npx tsx server/scripts/eval-time-reader.ts ./fotos-crono [expected.json]
 *
 * O ficheiro opcional `expected.json` é un mapa {"foto1.jpg": "00:32.45", ...}.
 */
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { extname, join } from 'node:path';
import { ClaudeTimeReader, GeminiTimeReader } from '../src/timeReader.ts';

const dir = process.argv[2];
const expectedPath = process.argv[3];

if (!dir || !existsSync(dir)) {
  console.error(
    'Uso: TIME_READER=gemini GEMINI_API_KEY=... npx tsx server/scripts/eval-time-reader.ts <carpeta-fotos> [expected.json]',
  );
  process.exit(1);
}

const expected: Record<string, string> =
  expectedPath && existsSync(expectedPath) ? JSON.parse(readFileSync(expectedPath, 'utf8')) : {};

const mode = (
  process.env.TIME_READER || (process.env.GEMINI_API_KEY && !process.env.ANTHROPIC_API_KEY ? 'gemini' : 'claude')
).toLowerCase();

const reader =
  mode === 'gemini'
    ? new GeminiTimeReader({
        apiKey: process.env.GEMINI_API_KEY,
        model: process.env.TIME_READER_MODEL,
        logger: () => {},
      })
    : new ClaudeTimeReader({
        apiKey: process.env.ANTHROPIC_API_KEY,
        model: process.env.TIME_READER_MODEL,
        logger: () => {},
      });

const IMG_EXTS = new Set(['.jpg', '.jpeg', '.png', '.webp']);
const files = readdirSync(dir)
  .filter((f) => IMG_EXTS.has(extname(f).toLowerCase()))
  .sort();

if (!files.length) {
  console.error('Non se atoparon imaxes (.jpg/.png/.webp) en', dir);
  process.exit(1);
}

let exact = 0;
let checked = 0;
let totalMs = 0;

for (const file of files) {
  const buf = readFileSync(join(dir, file));
  const ext = extname(file).toLowerCase();
  const mime = ext === '.png' ? 'image/png' : ext === '.webp' ? 'image/webp' : 'image/jpeg';
  const t0 = Date.now();
  const res = await reader.read(buf, mime);
  const ms = Date.now() - t0;
  totalMs += ms;

  const exp = expected[file];
  let status = '-';
  if (exp !== undefined) {
    checked++;
    if (res.time === exp) {
      exact++;
      status = 'OK';
    } else {
      status = `FAIL (esperado ${exp})`;
    }
  }
  console.log(
    `${file.padEnd(28)} lido=${String(res.time ?? 'null').padEnd(10)} conf=${res.confidence.toFixed(2)} ${ms}ms ${status}${res.error ? ` [${res.error}]` : ''}`,
  );
}

console.log(`\nResumo: ${files.length} fotos · latencia media ${Math.round(totalMs / files.length)}ms`);
if (checked > 0) {
  console.log(`Precisión exacta: ${exact}/${checked} (${Math.round((exact / checked) * 100)}%)`);
}
