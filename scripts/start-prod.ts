// Arranca a app en local cos datos de produción: a copia máis recente de data/prod-cronoauga-*.sqlite.
// As fotos van a data/prod-photos para non mesturalas coas de desenvolvemento.
// Uso: npm run start:prod   (DB_PATH=… para escoller outra copia)
import { spawn } from 'node:child_process';
import { existsSync, readdirSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = resolve(fileURLToPath(new URL('..', import.meta.url)));
const dataDir = join(root, 'data');

let dbPath = process.env.DB_PATH ? resolve(process.env.DB_PATH) : null;
if (!dbPath) {
  // o nome leva a data (AAAAMMDD-HHMM): a orde alfabética é a cronolóxica
  const copies = existsSync(dataDir)
    ? readdirSync(dataDir)
        .filter((f) => /^prod-cronoauga-.*\.sqlite$/.test(f))
        .sort()
    : [];
  if (!copies.length) {
    console.error(
      'Non hai ningunha copia de produción en data/ (data/prod-cronoauga-AAAAMMDD-HHMM.sqlite).\n' +
        'Descarga primeiro a BD do servidor.',
    );
    process.exit(1);
  }
  dbPath = join(dataDir, copies.at(-1)!);
}
if (!existsSync(dbPath)) {
  console.error(`Non existe ${dbPath}`);
  process.exit(1);
}

console.log(`Datos de PRODUCIÓN (copia local): ${dbPath}`);
console.log('Os cambios gárdanse nesta copia, non no servidor.\n');

const npm = process.platform === 'win32' ? 'npm.cmd' : 'npm';
const child = spawn(npm, ['run', 'start', '-w', 'server'], {
  cwd: root,
  stdio: 'inherit',
  shell: process.platform === 'win32',
  env: {
    ...process.env,
    DB_PATH: dbPath,
    PHOTOS_DIR: process.env.PHOTOS_DIR ?? join(dataDir, 'prod-photos'),
  },
});
for (const sig of ['SIGINT', 'SIGTERM'] as const) process.on(sig, () => child.kill(sig));
child.on('exit', (code) => process.exit(code ?? 0));
