import { existsSync, renameSync } from 'node:fs';
import { networkInterfaces } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { buildApp } from './app.ts';
import { authConfigFromEnv } from './auth.ts';
import { openDb } from './db/index.ts';

// Variables locais en .env (raíz do proxecto, fóra de git). As do contorno teñen prioridade.
const envFile = fileURLToPath(new URL('../../.env', import.meta.url));
if (existsSync(envFile)) process.loadEnvFile(envFile);

const port = Number(process.env.PORT ?? 3000);
const dataFile = (name: string) => fileURLToPath(new URL(`../../data/${name}`, import.meta.url));
const dbPath = process.env.DB_PATH ?? dataFile('cronoauga.sqlite');

// Antes chamábase campus-auga.sqlite: renoméase unha vez (cos seus -wal/-shm) para conservar os datos.
const legacy = dataFile('campus-auga.sqlite');
if (!process.env.DB_PATH && !existsSync(dbPath) && existsSync(legacy))
  for (const ext of ['', '-wal', '-shm'])
    if (existsSync(legacy + ext)) renameSync(legacy + ext, dbPath + ext);

let auth;
try {
  auth = authConfigFromEnv(process.env);
} catch (e) {
  console.error((e as Error).message);
  process.exit(1);
}
if (!auth) console.warn('Sen AUTH_USER/AUTH_PASSWORD: app sen login (só para uso local).');
else if (!process.env.AUTH_SECRET) console.warn('Aviso: sen AUTH_SECRET as sesións pérdense ao reiniciar.');

const flag = (v?: string) => v === '1' || v === 'true';
// HOST=0.0.0.0 para aceptar conexións de fóra (contedor); por defecto só desde este equipo.
const host = process.env.HOST || '127.0.0.1';
const photosDir = process.env.PHOTOS_DIR ?? join(dirname(dbPath), 'photos');
const app = buildApp(openDb(dbPath), {
  auth,
  trustProxy: flag(process.env.TRUST_PROXY),
  cronoAuth: { initialPin: process.env.CRONO_PIN },
  photosDir,
});
app.listen({ port, host }).then(() => {
  console.log(`Cronoauga en http://${host}:${port}`);
  // escoitando en todas as interfaces: amosar as URL da rede local (p. ex. para o móbil)
  if (host === '0.0.0.0')
    for (const a of Object.values(networkInterfaces()).flat())
      if (a && a.family === 'IPv4' && !a.internal)
        console.log(`  na rede local: http://${a.address}:${port}`);
});
