import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { basename, join } from 'node:path';
import { tx, type Db } from './index.ts';

// Orde de inserción respectando as claves foráneas.
const TABLES = [
  'edition',
  'event',
  'swimmer',
  'entry',
  'heat',
  'heat_lane',
  'timing',
  'result',
  'setting',
  'crono_device',
  'live_state',
  'envio_estaxe',
];

export interface Backup {
  app: 'cronoauga' | 'campus-auga'; // 'campus-auga' = copias anteriores ao cambio de nome
  version: number;
  tables: Record<string, Record<string, unknown>[]>;
  photos?: Record<string, string>; // filename -> base64
}

export function exportDb(db: Db, photosDir?: string): Backup {
  const { user_version } = db.prepare('PRAGMA user_version').get() as { user_version: number };
  const tables = Object.fromEntries(
    TABLES.map((t) => [t, db.prepare(`SELECT * FROM ${t}`).all() as Record<string, unknown>[]]),
  );
  const photos: Record<string, string> = {};
  if (photosDir && existsSync(photosDir)) {
    for (const row of tables.envio_estaxe ?? []) {
      const fp = row.foto_path;
      if (typeof fp === 'string' && fp) {
        const name = basename(fp);
        const full = join(photosDir, name);
        if (existsSync(full)) photos[name] = readFileSync(full).toString('base64');
      }
    }
  }
  return {
    app: 'cronoauga',
    version: user_version,
    tables,
    ...(Object.keys(photos).length > 0 ? { photos } : {}),
  };
}

export function importDb(db: Db, b: Backup, photosDir?: string) {
  if ((b?.app !== 'cronoauga' && b?.app !== 'campus-auga') || !b.tables)
    throw new Error('Ficheiro de copia non válido');
  tx(db, () => {
    for (const t of [...TABLES].reverse()) db.exec(`DELETE FROM ${t}`);
    for (const t of TABLES)
      for (const row of b.tables[t] ?? []) {
        const cols = Object.keys(row);
        db.prepare(`INSERT INTO ${t} (${cols.join(',')}) VALUES (${cols.map(() => '?').join(',')})`).run(
          ...(cols.map((c) => row[c]) as (string | number | null)[]),
        );
      }
  });
  if (photosDir && b.photos) {
    mkdirSync(photosDir, { recursive: true });
    for (const [name, b64] of Object.entries(b.photos)) {
      const safe = basename(name);
      if (safe && typeof b64 === 'string') writeFileSync(join(photosDir, safe), Buffer.from(b64, 'base64'));
    }
  }
}
