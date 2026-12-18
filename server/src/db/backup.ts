import { tx, type Db } from './index.ts';

// Orde de inserción respectando as claves foráneas.
const TABLES = ['edition', 'event', 'swimmer', 'entry', 'heat', 'heat_lane', 'timing', 'result', 'setting'];

export interface Backup {
  app: 'cronoauga' | 'campus-auga'; // 'campus-auga' = copias anteriores ao cambio de nome
  version: number;
  tables: Record<string, Record<string, unknown>[]>;
}

export function exportDb(db: Db): Backup {
  const { user_version } = db.prepare('PRAGMA user_version').get() as { user_version: number };
  return {
    app: 'cronoauga',
    version: user_version,
    tables: Object.fromEntries(
      TABLES.map((t) => [t, db.prepare(`SELECT * FROM ${t}`).all() as Record<string, unknown>[]]),
    ),
  };
}

export function importDb(db: Db, b: Backup) {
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
}
