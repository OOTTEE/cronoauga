/** Cada migración aplícase unha vez (PRAGMA user_version). Non modificar as xa publicadas: engadir novas. */
export const migrations: string[] = [
  `
  CREATE TABLE edition (
    id INTEGER PRIMARY KEY,
    name TEXT NOT NULL,
    event_date TEXT,
    senior_from_year INTEGER NOT NULL DEFAULT 1987,
    max_entries INTEGER NOT NULL DEFAULT 100,
    lanes INTEGER NOT NULL DEFAULT 8,
    active INTEGER NOT NULL DEFAULT 0
  );
  CREATE TABLE event (
    id INTEGER PRIMARY KEY,
    edition_id INTEGER NOT NULL REFERENCES edition(id) ON DELETE CASCADE,
    name TEXT NOT NULL,
    ord INTEGER NOT NULL
  );
  CREATE TABLE swimmer (
    id INTEGER PRIMARY KEY,
    edition_id INTEGER NOT NULL REFERENCES edition(id) ON DELETE CASCADE,
    name TEXT NOT NULL,
    name_key TEXT NOT NULL,
    birth_date TEXT,
    sex TEXT NOT NULL CHECK (sex IN ('F','M')),
    email TEXT NOT NULL DEFAULT '',
    collective TEXT NOT NULL DEFAULT '',
    category TEXT NOT NULL,
    category_manual INTEGER NOT NULL DEFAULT 0,
    out_of_competition INTEGER NOT NULL DEFAULT 0,
    UNIQUE (edition_id, email, name_key)
  );
  CREATE TABLE entry (
    id INTEGER PRIMARY KEY,
    swimmer_id INTEGER NOT NULL REFERENCES swimmer(id) ON DELETE CASCADE,
    event_id INTEGER NOT NULL REFERENCES event(id) ON DELETE CASCADE,
    seed_cs INTEGER,
    UNIQUE (swimmer_id, event_id)
  );
  CREATE TABLE heat (
    id INTEGER PRIMARY KEY,
    event_id INTEGER NOT NULL REFERENCES event(id) ON DELETE CASCADE,
    sex TEXT NOT NULL,
    number INTEGER NOT NULL,
    title TEXT NOT NULL,
    locked INTEGER NOT NULL DEFAULT 0
  );
  CREATE TABLE heat_lane (
    heat_id INTEGER NOT NULL REFERENCES heat(id) ON DELETE CASCADE,
    lane INTEGER NOT NULL,
    entry_id INTEGER NOT NULL UNIQUE REFERENCES entry(id) ON DELETE CASCADE,
    PRIMARY KEY (heat_id, lane)
  );
  CREATE TABLE timing (
    entry_id INTEGER NOT NULL REFERENCES entry(id) ON DELETE CASCADE,
    timer INTEGER NOT NULL,
    time_cs INTEGER NOT NULL,
    PRIMARY KEY (entry_id, timer)
  );
  CREATE TABLE result (
    entry_id INTEGER PRIMARY KEY REFERENCES entry(id) ON DELETE CASCADE,
    time_cs INTEGER,
    status TEXT NOT NULL DEFAULT 'OK' CHECK (status IN ('OK','DNS','DSQ')),
    source TEXT NOT NULL DEFAULT 'auto' CHECK (source IN ('auto','manual'))
  );
  CREATE TABLE setting (key TEXT PRIMARY KEY, value TEXT NOT NULL);
  `,
  // categoría do grupo da serie (null = adultos xuntos ou serie manual)
  `ALTER TABLE heat ADD COLUMN category TEXT;`,
  // dispositivos de cronometrador conectados por estaxe (TASK-20)
  `CREATE TABLE crono_device (
    device_id TEXT PRIMARY KEY,
    estaxe INTEGER NOT NULL,
    last_seen_at TEXT NOT NULL,
    user_agent TEXT NOT NULL DEFAULT ''
  );`,
  // estado global da serie en curso e envíos por estaxe (TASK-21 / TASK-22)
  `CREATE TABLE live_state (
    id INTEGER PRIMARY KEY CHECK (id = 1),
    event_id INTEGER REFERENCES event(id) ON DELETE SET NULL,
    heat_id INTEGER REFERENCES heat(id) ON DELETE SET NULL,
    updated_at TEXT NOT NULL
  );
  CREATE TABLE envio_estaxe (
    id INTEGER PRIMARY KEY,
    heat_id INTEGER NOT NULL REFERENCES heat(id) ON DELETE CASCADE,
    estaxe INTEGER NOT NULL,
    tipo TEXT NOT NULL CHECK (tipo IN ('tiempo', 'NP', 'DQ')),
    tiempo_leido_cs INTEGER,
    confianza REAL,
    tiempo_confirmado_cs INTEGER,
    motivo_dq TEXT NOT NULL DEFAULT '',
    foto_path TEXT,
    estado TEXT NOT NULL DEFAULT 'pendiente' CHECK (estado IN ('pendiente', 'validado', 'rechazado')),
    insitu_swimmer_id INTEGER REFERENCES swimmer(id) ON DELETE SET NULL,
    insitu_confirmed INTEGER NOT NULL DEFAULT 0,
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL,
    UNIQUE (heat_id, estaxe)
  );`,
  // soporte para nadadores engadidos in situ pendentes de confirmación do secretario (TASK-22 / TASK-24)
  `ALTER TABLE swimmer ADD COLUMN insitu INTEGER NOT NULL DEFAULT 0;
   ALTER TABLE swimmer ADD COLUMN insitu_confirmed INTEGER NOT NULL DEFAULT 1;`,
];

export const DEFAULT_EVENTS = ['50m Bolboreta', '50m Costas', '50m Braza', '50m Libres'];
