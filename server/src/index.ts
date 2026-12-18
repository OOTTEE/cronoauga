import { existsSync, renameSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { buildApp } from './app.ts';
import { openDb } from './db/index.ts';

const port = Number(process.env.PORT ?? 3000);
const dataFile = (name: string) => fileURLToPath(new URL(`../../data/${name}`, import.meta.url));
const dbPath = process.env.DB_PATH ?? dataFile('cronoauga.sqlite');

// Antes chamábase campus-auga.sqlite: renoméase unha vez (cos seus -wal/-shm) para conservar os datos.
const legacy = dataFile('campus-auga.sqlite');
if (!process.env.DB_PATH && !existsSync(dbPath) && existsSync(legacy))
  for (const ext of ['', '-wal', '-shm'])
    if (existsSync(legacy + ext)) renameSync(legacy + ext, dbPath + ext);

const app = buildApp(openDb(dbPath));
app.listen({ port, host: '127.0.0.1' }).then(() => console.log(`Cronoauga en http://localhost:${port}`));
