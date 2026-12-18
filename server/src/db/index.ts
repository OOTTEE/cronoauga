import { DatabaseSync } from 'node:sqlite';
import { mkdirSync } from 'node:fs';
import { dirname } from 'node:path';
import { DEFAULT_EVENTS, migrations } from './migrations.ts';

export type Db = DatabaseSync;

export function openDb(path: string): Db {
  if (path !== ':memory:') mkdirSync(dirname(path), { recursive: true });
  const db = new DatabaseSync(path);
  db.exec('PRAGMA foreign_keys = ON; PRAGMA journal_mode = WAL;');
  migrate(db);
  seed(db);
  return db;
}

function migrate(db: Db) {
  const { user_version: v } = db.prepare('PRAGMA user_version').get() as { user_version: number };
  for (let i = v; i < migrations.length; i++) {
    tx(db, () => {
      db.exec(migrations[i]);
      db.exec(`PRAGMA user_version = ${i + 1}`);
    });
  }
}

function seed(db: Db) {
  if (db.prepare('SELECT 1 FROM edition').get()) return;
  tx(db, () => {
    const year = new Date().getFullYear();
    const { lastInsertRowid } = db
      .prepare('INSERT INTO edition (name, active) VALUES (?, 1)')
      .run(`Competición ${year}`);
    const ins = db.prepare('INSERT INTO event (edition_id, name, ord) VALUES (?, ?, ?)');
    DEFAULT_EVENTS.forEach((name, i) => ins.run(lastInsertRowid, name, i + 1));
  });
}

export function tx<T>(db: Db, fn: () => T): T {
  db.exec('BEGIN');
  try {
    const r = fn();
    db.exec('COMMIT');
    return r;
  } catch (e) {
    db.exec('ROLLBACK');
    throw e;
  }
}
