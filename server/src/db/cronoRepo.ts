import { existsSync, readdirSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import { classify, findNextNonEmptyHeat, type Category, type Sex } from '@auga/shared';
import { tx, type Db } from './index.ts';
import * as repo from './repo.ts';

export type EnvioTipo = 'tiempo' | 'NP' | 'DQ';
export type EnvioEstado = 'pendiente' | 'validado' | 'rechazado';

export class CronoError extends Error {
  readonly statusCode: number;
  constructor(message: string, statusCode = 400) {
    super(message);
    this.statusCode = statusCode;
  }
}

export interface LiveState {
  eventId: number | null;
  heatId: number | null;
  updatedAt: string | null;
}

export interface EnvioEstaxeView {
  id: number;
  heatId: number;
  estaxe: number;
  tipo: EnvioTipo;
  tiempoLeidoCs: number | null;
  confianza: number | null;
  tiempoConfirmadoCs: number | null;
  motivoDq: string;
  fotoPath: string | null;
  estado: EnvioEstado;
  insituSwimmerId: number | null;
  insituConfirmed: boolean;
  createdAt: string;
  updatedAt: string;
}

export interface OctavillaView {
  active: boolean;
  estaxe: number;
  event: { id: number; name: string } | null;
  heat: { id: number; number: number; title: string; sex: string; category: Category | null } | null;
  swimmer: {
    entryId: number;
    swimmerId: number;
    name: string;
    sex: Sex;
    category: Category;
    birthDate: string | null;
    insitu: boolean;
    insituConfirmed: boolean;
  } | null;
  envio: EnvioEstaxeView | null;
  canSubmit: boolean;
}

type RawEnvio = {
  id: number;
  heatId: number;
  estaxe: number;
  tipo: EnvioTipo;
  tiempoLeidoCs: number | null;
  confianza: number | null;
  tiempoConfirmadoCs: number | null;
  motivoDq: string;
  fotoPath: string | null;
  estado: EnvioEstado;
  insituSwimmerId: number | null;
  insituConfirmed: number;
  createdAt: string;
  updatedAt: string;
};

function mapEnvio(row: RawEnvio | undefined): EnvioEstaxeView | null {
  if (!row) return null;
  return { ...row, insituConfirmed: !!row.insituConfirmed };
}

export function getLiveState(db: Db): LiveState {
  const row = db
    .prepare('SELECT event_id AS eventId, heat_id AS heatId, updated_at AS updatedAt FROM live_state WHERE id = 1')
    .get() as LiveState | undefined;
  return row ?? { eventId: null, heatId: null, updatedAt: null };
}

export function setLiveHeat(db: Db, heatId: number | null): LiveState {
  const now = new Date().toISOString();
  if (heatId == null) {
    db.prepare(
      `INSERT INTO live_state (id, event_id, heat_id, updated_at) VALUES (1, NULL, NULL, ?)
       ON CONFLICT (id) DO UPDATE SET event_id = NULL, heat_id = NULL, updated_at = excluded.updated_at`,
    ).run(now);
    return getLiveState(db);
  }
  const heat = db.prepare('SELECT id, event_id AS eventId FROM heat WHERE id = ?').get(heatId) as
    | { id: number; eventId: number }
    | undefined;
  if (!heat) throw new CronoError('Serie non atopada', 404);
  db.prepare(
    `INSERT INTO live_state (id, event_id, heat_id, updated_at) VALUES (1, ?, ?, ?)
     ON CONFLICT (id) DO UPDATE SET event_id = excluded.event_id, heat_id = excluded.heat_id, updated_at = excluded.updated_at`,
  ).run(heat.eventId, heat.id, now);
  return getLiveState(db);
}

export function advanceLiveHeat(db: Db): LiveState {
  const cur = getLiveState(db);
  const events = repo.listEvents(db);
  const heats = repo.listHeats(db);
  const next = findNextNonEmptyHeat(heats, events, cur.heatId);
  return setLiveHeat(db, next ? next.id : null);
}

export function getEnvio(db: Db, heatId: number, estaxe: number): EnvioEstaxeView | null {
  const row = db
    .prepare(
      `SELECT id, heat_id AS heatId, estaxe, tipo,
              tiempo_leido_cs AS tiempoLeidoCs, confianza, tiempo_confirmado_cs AS tiempoConfirmadoCs,
              motivo_dq AS motivoDq, foto_path AS fotoPath, estado,
              insitu_swimmer_id AS insituSwimmerId, insitu_confirmed AS insituConfirmed,
              created_at AS createdAt, updated_at AS updatedAt
       FROM envio_estaxe WHERE heat_id = ? AND estaxe = ?`,
    )
    .get(heatId, estaxe) as RawEnvio | undefined;
  return mapEnvio(row);
}

export function listEnviosByHeat(db: Db, heatId: number): EnvioEstaxeView[] {
  const rows = db
    .prepare(
      `SELECT id, heat_id AS heatId, estaxe, tipo,
              tiempo_leido_cs AS tiempoLeidoCs, confianza, tiempo_confirmado_cs AS tiempoConfirmadoCs,
              motivo_dq AS motivoDq, foto_path AS fotoPath, estado,
              insitu_swimmer_id AS insituSwimmerId, insitu_confirmed AS insituConfirmed,
              created_at AS createdAt, updated_at AS updatedAt
       FROM envio_estaxe WHERE heat_id = ? ORDER BY estaxe`,
    )
    .all(heatId) as RawEnvio[];
  return rows.map((r) => ({ ...r, insituConfirmed: !!r.insituConfirmed }));
}

export function unlockLane(db: Db, heatId: number, estaxe: number): EnvioEstaxeView | null {
  const existing = getEnvio(db, heatId, estaxe);
  if (!existing) return null;
  const now = new Date().toISOString();
  db.prepare('UPDATE envio_estaxe SET estado = ?, updated_at = ? WHERE heat_id = ? AND estaxe = ?').run(
    'pendiente',
    now,
    heatId,
    estaxe,
  );
  return getEnvio(db, heatId, estaxe);
}

export interface UpsertEnvioInput {
  heatId: number;
  estaxe: number;
  tipo: EnvioTipo;
  tiempoLeidoCs?: number | null;
  confianza?: number | null;
  tiempoConfirmadoCs?: number | null;
  motivoDq?: string;
  fotoPath?: string | null;
}

export function upsertEnvio(db: Db, input: UpsertEnvioInput): EnvioEstaxeView {
  const live = getLiveState(db);
  if (!live.heatId || live.heatId !== input.heatId) {
    throw new CronoError('Só se poden enviar tempos para a serie en curso', 409);
  }
  const existing = getEnvio(db, input.heatId, input.estaxe);
  if (existing && existing.estado === 'validado') {
    throw new CronoError('Este envío xa foi validado polo secretario e está bloqueado', 409);
  }
  const lane = db
    .prepare(
      `SELECT s.id AS swimmerId, s.insitu, s.insitu_confirmed AS insituConfirmed
       FROM heat_lane hl JOIN entry en ON en.id = hl.entry_id JOIN swimmer s ON s.id = en.swimmer_id
       WHERE hl.heat_id = ? AND hl.lane = ?`,
    )
    .get(input.heatId, input.estaxe) as
    | { swimmerId: number; insitu: number; insituConfirmed: number }
    | undefined;
  const insituSwimmerId = lane?.insitu ? lane.swimmerId : (existing?.insituSwimmerId ?? null);
  const insituConfirmed = lane?.insitu ? lane.insituConfirmed : (existing?.insituConfirmed ? 1 : 0);
  const now = new Date().toISOString();
  const fotoPath = input.fotoPath !== undefined ? input.fotoPath : (existing?.fotoPath ?? null);
  db.prepare(
    `INSERT INTO envio_estaxe
       (heat_id, estaxe, tipo, tiempo_leido_cs, confianza, tiempo_confirmado_cs, motivo_dq, foto_path, estado,
        insitu_swimmer_id, insitu_confirmed, created_at, updated_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, 'pendiente', ?, ?, ?, ?)
     ON CONFLICT (heat_id, estaxe) DO UPDATE SET
       tipo = excluded.tipo,
       tiempo_leido_cs = excluded.tiempo_leido_cs,
       confianza = excluded.confianza,
       tiempo_confirmado_cs = excluded.tiempo_confirmado_cs,
       motivo_dq = excluded.motivo_dq,
       foto_path = excluded.foto_path,
       estado = 'pendiente',
       insitu_swimmer_id = excluded.insitu_swimmer_id,
       insitu_confirmed = excluded.insitu_confirmed,
       updated_at = excluded.updated_at`,
  ).run(
    input.heatId,
    input.estaxe,
    input.tipo,
    input.tiempoLeidoCs ?? null,
    input.confianza ?? null,
    input.tiempoConfirmadoCs ?? null,
    (input.motivoDq ?? '').trim(),
    fotoPath,
    insituSwimmerId,
    insituConfirmed,
    now,
    now,
  );
  return getEnvio(db, input.heatId, input.estaxe)!;
}

export interface InSituInput {
  heatId: number;
  estaxe: number;
  name: string;
  sex: Sex;
  birthYear: number;
}

export function addInSituSwimmer(db: Db, input: InSituInput) {
  const live = getLiveState(db);
  if (!live.heatId || live.heatId !== input.heatId) {
    throw new CronoError('Só se pode engadir un nadador in situ na serie en curso', 409);
  }
  const heat = db.prepare('SELECT id, event_id AS eventId FROM heat WHERE id = ?').get(input.heatId) as
    | { id: number; eventId: number }
    | undefined;
  if (!heat) throw new CronoError('Serie non atopada', 404);

  const occupied = db
    .prepare('SELECT 1 AS x FROM heat_lane WHERE heat_id = ? AND lane = ?')
    .get(input.heatId, input.estaxe);
  if (occupied) throw new CronoError('Esta estaxe xa ten un nadador asignado', 409);

  const name = input.name.trim();
  if (!name) throw new CronoError('Falta o nome do nadador', 400);
  if (input.sex !== 'F' && input.sex !== 'M') throw new CronoError('Sexo non válido', 400);
  if (!Number.isInteger(input.birthYear) || input.birthYear < 1900 || input.birthYear > new Date().getFullYear())
    throw new CronoError('Ano de nacemento non válido', 400);

  const edition = repo.getEdition(db);
  const birthDate = `${input.birthYear}-01-01`;
  const { category, outOfCompetition } = classify(birthDate, '', edition);
  const key = repo.nameKey(name);
  const email = `insitu-${input.heatId}-${input.estaxe}-${Date.now()}@local`;

  return tx(db, () => {
    const swimmerId = Number(
      db
        .prepare(
          `INSERT INTO swimmer
             (edition_id, name, name_key, birth_date, sex, email, collective, category, category_manual,
              out_of_competition, insitu, insitu_confirmed)
           VALUES (?, ?, ?, ?, ?, ?, '', ?, 0, ?, 1, 0)`,
        )
        .run(edition.id, name, key, birthDate, input.sex, email, category, +outOfCompetition)
        .lastInsertRowid,
    );
    const entryId = Number(
      db
        .prepare('INSERT INTO entry (swimmer_id, event_id, seed_cs) VALUES (?, ?, NULL)')
        .run(swimmerId, heat.eventId).lastInsertRowid,
    );
    db.prepare('INSERT INTO heat_lane (heat_id, lane, entry_id) VALUES (?, ?, ?)').run(
      input.heatId,
      input.estaxe,
      entryId,
    );
    db.prepare('UPDATE heat SET locked = 1 WHERE id = ?').run(input.heatId);
    return {
      swimmerId,
      entryId,
      name,
      sex: input.sex,
      birthDate,
      category,
      outOfCompetition,
      insitu: true,
      insituConfirmed: false,
    };
  });
}

export function getOctavilla(db: Db, estaxe: number): OctavillaView {
  const live = getLiveState(db);
  if (!live.heatId) {
    return { active: false, estaxe, event: null, heat: null, swimmer: null, envio: null, canSubmit: false };
  }
  const heat = repo.listHeats(db).find((h) => h.id === live.heatId);
  if (!heat) {
    return { active: false, estaxe, event: null, heat: null, swimmer: null, envio: null, canSubmit: false };
  }
  const ev = repo.listEvents(db).find((e) => e.id === heat.eventId) ?? null;
  const lane = heat.lanes.find((l) => l.lane === estaxe) ?? null;
  const swimmerMeta = lane
    ? (db
        .prepare('SELECT insitu, insitu_confirmed AS insituConfirmed FROM swimmer WHERE id = ?')
        .get(lane.swimmerId) as { insitu: number; insituConfirmed: number } | undefined)
    : undefined;
  const envio = getEnvio(db, heat.id, estaxe);
  return {
    active: true,
    estaxe,
    event: ev ? { id: ev.id, name: ev.name } : null,
    heat: {
      id: heat.id,
      number: heat.number,
      title: heat.title,
      sex: heat.sex,
      category: heat.category,
    },
    swimmer: lane
      ? {
          entryId: lane.entryId,
          swimmerId: lane.swimmerId,
          name: lane.name,
          sex: lane.sex,
          category: lane.category,
          birthDate: lane.birthDate,
          insitu: !!swimmerMeta?.insitu,
          insituConfirmed: swimmerMeta ? !!swimmerMeta.insituConfirmed : true,
        }
      : null,
    envio,
    canSubmit: !envio || envio.estado !== 'validado',
  };
}

// ---------- Panel de validación do secretario (TASK-24) ----------

export type PanelLaneStatus = 'vacio' | 'esperando' | 'pendiente' | 'validado';

export interface ValidationPanelLane {
  estaxe: number;
  deviceConnected: boolean;
  lastSeenAt: string | null;
  status: PanelLaneStatus;
  swimmer: {
    entryId: number;
    swimmerId: number;
    name: string;
    sex: Sex;
    category: Category;
    birthDate: string | null;
    insitu: boolean;
    insituConfirmed: boolean;
  } | null;
  envio: EnvioEstaxeView | null;
}

export function getValidationPanel(
  db: Db,
  devicesByEstaxe: { estaxe: number; connected: boolean; devices: { lastSeenAt: string }[] }[],
) {
  const state = getLiveState(db);
  const events = repo.listEvents(db);
  const heats = repo.listHeats(db);
  const edition = repo.getEdition(db);
  const heat = state.heatId ? (heats.find((h) => h.id === state.heatId) ?? null) : null;
  const ev = heat ? (events.find((e) => e.id === heat.eventId) ?? null) : null;
  const envios = heat ? listEnviosByHeat(db, heat.id) : [];

  const lanes: ValidationPanelLane[] = Array.from({ length: edition.lanes }, (_, i) => {
    const estaxe = i + 1;
    const dev = devicesByEstaxe.find((d) => d.estaxe === estaxe);
    const lane = heat?.lanes.find((l) => l.lane === estaxe) ?? null;
    const swimmerMeta = lane
      ? (db
          .prepare('SELECT insitu, insitu_confirmed AS insituConfirmed FROM swimmer WHERE id = ?')
          .get(lane.swimmerId) as { insitu: number; insituConfirmed: number } | undefined)
      : undefined;
    const envio = envios.find((e) => e.estaxe === estaxe) ?? null;
    let status: PanelLaneStatus = 'vacio';
    if (lane) {
      if (!envio || envio.estado === 'rechazado') status = 'esperando';
      else if (envio.estado === 'pendiente') status = 'pendiente';
      else status = 'validado';
    }
    return {
      estaxe,
      deviceConnected: !!dev?.connected,
      lastSeenAt: dev?.devices[0]?.lastSeenAt ?? null,
      status,
      swimmer: lane
        ? {
            entryId: lane.entryId,
            swimmerId: lane.swimmerId,
            name: lane.name,
            sex: lane.sex,
            category: lane.category,
            birthDate: lane.birthDate,
            insitu: !!swimmerMeta?.insitu,
            insituConfirmed: swimmerMeta ? !!swimmerMeta.insituConfirmed : true,
          }
        : null,
      envio,
    };
  });

  const occupied = lanes.filter((l) => l.swimmer != null);
  const canApprove =
    heat != null &&
    occupied.length > 0 &&
    occupied.every((l) => l.status === 'validado' && l.swimmer!.insituConfirmed);

  return {
    state,
    events,
    heats,
    event: ev,
    heat,
    lanes,
    canApprove,
  };
}

export function acceptLane(db: Db, heatId: number, estaxe: number): EnvioEstaxeView {
  const existing = getEnvio(db, heatId, estaxe);
  if (!existing || existing.estado === 'rechazado')
    throw new CronoError('Non hai ningún envío pendente nesta estaxe', 409);
  const now = new Date().toISOString();
  db.prepare('UPDATE envio_estaxe SET estado = ?, updated_at = ? WHERE heat_id = ? AND estaxe = ?').run(
    'validado',
    now,
    heatId,
    estaxe,
  );
  return getEnvio(db, heatId, estaxe)!;
}

export function correctLane(
  db: Db,
  heatId: number,
  estaxe: number,
  input: { tipo: EnvioTipo; tiempoConfirmadoCs: number | null; motivoDq?: string },
): EnvioEstaxeView {
  const heat = db.prepare('SELECT 1 AS x FROM heat WHERE id = ?').get(heatId);
  if (!heat) throw new CronoError('Serie non atopada', 404);
  const existing = getEnvio(db, heatId, estaxe);
  const now = new Date().toISOString();
  db.prepare(
    `INSERT INTO envio_estaxe
       (heat_id, estaxe, tipo, tiempo_leido_cs, confianza, tiempo_confirmado_cs, motivo_dq, foto_path, estado,
        insitu_swimmer_id, insitu_confirmed, created_at, updated_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, 'validado', ?, ?, ?, ?)
     ON CONFLICT (heat_id, estaxe) DO UPDATE SET
       tipo = excluded.tipo,
       tiempo_confirmado_cs = excluded.tiempo_confirmado_cs,
       motivo_dq = excluded.motivo_dq,
       estado = 'validado',
       updated_at = excluded.updated_at`,
  ).run(
    heatId,
    estaxe,
    input.tipo,
    existing?.tiempoLeidoCs ?? null,
    existing?.confianza ?? null,
    input.tiempoConfirmadoCs,
    (input.motivoDq ?? '').trim(),
    existing?.fotoPath ?? null,
    existing?.insituSwimmerId ?? null,
    existing?.insituConfirmed ? 1 : 0,
    now,
    now,
  );
  return getEnvio(db, heatId, estaxe)!;
}

export function rejectLane(db: Db, heatId: number, estaxe: number): EnvioEstaxeView | null {
  const existing = getEnvio(db, heatId, estaxe);
  if (!existing) return null;
  const now = new Date().toISOString();
  db.prepare('UPDATE envio_estaxe SET estado = ?, updated_at = ? WHERE heat_id = ? AND estaxe = ?').run(
    'rechazado',
    now,
    heatId,
    estaxe,
  );
  return getEnvio(db, heatId, estaxe);
}

export function confirmInSituSwimmer(
  db: Db,
  heatId: number,
  estaxe: number,
  patch: { name?: string; sex?: Sex; birthYear?: number } = {},
) {
  const lane = db
    .prepare(
      `SELECT s.id AS swimmerId, s.name, s.sex, s.birth_date AS birthDate
       FROM heat_lane hl JOIN entry en ON en.id = hl.entry_id JOIN swimmer s ON s.id = en.swimmer_id
       WHERE hl.heat_id = ? AND hl.lane = ?`,
    )
    .get(heatId, estaxe) as { swimmerId: number; name: string; sex: Sex; birthDate: string | null } | undefined;
  if (!lane) throw new CronoError('Non hai ningún nadador asignado nesta estaxe', 404);

  const name = (patch.name ?? lane.name).trim();
  if (!name) throw new CronoError('Falta o nome', 400);
  const sex = (patch.sex ?? lane.sex) as Sex;
  if (sex !== 'F' && sex !== 'M') throw new CronoError('Sexo non válido', 400);
  const currentYear = lane.birthDate ? Number(lane.birthDate.slice(0, 4)) : null;
  const birthYear = patch.birthYear ?? currentYear;
  if (!birthYear || !Number.isInteger(birthYear) || birthYear < 1900 || birthYear > new Date().getFullYear())
    throw new CronoError('Ano de nacemento non válido', 400);

  const birthDate = `${birthYear}-01-01`;
  const edition = repo.getEdition(db);
  const { category, outOfCompetition } = classify(birthDate, '', edition);
  const key = repo.nameKey(name);

  return tx(db, () => {
    db.prepare(
      `UPDATE swimmer
       SET name = ?, name_key = ?, birth_date = ?, sex = ?, category = ?, out_of_competition = ?, insitu_confirmed = 1
       WHERE id = ?`,
    ).run(name, key, birthDate, sex, category, +outOfCompetition, lane.swimmerId);
    db.prepare(
      'UPDATE envio_estaxe SET insitu_swimmer_id = ?, insitu_confirmed = 1 WHERE heat_id = ? AND estaxe = ?',
    ).run(lane.swimmerId, heatId, estaxe);
    return {
      swimmerId: lane.swimmerId,
      name,
      sex,
      birthDate,
      category,
      outOfCompetition,
      insituConfirmed: true,
    };
  });
}

function persistValidatedResults(db: Db, heatId: number) {
  const heat = repo.listHeats(db).find((h) => h.id === heatId);
  if (!heat) throw new CronoError('Serie non atopada', 404);
  const envios = listEnviosByHeat(db, heatId);
  for (const lane of heat.lanes) {
    const envio = envios.find((e) => e.estaxe === lane.lane);
    if (!envio || envio.estado !== 'validado') continue;
    db.prepare('DELETE FROM timing WHERE entry_id = ?').run(lane.entryId);
    if (envio.tipo === 'tiempo' && envio.tiempoConfirmadoCs != null) {
      db.prepare('INSERT INTO timing (entry_id, timer, time_cs) VALUES (?, 1, ?)').run(
        lane.entryId,
        envio.tiempoConfirmadoCs,
      );
      db.prepare(
        `INSERT INTO result (entry_id, time_cs, status, source) VALUES (?, ?, 'OK', 'manual')
         ON CONFLICT (entry_id) DO UPDATE SET time_cs = excluded.time_cs, status = excluded.status, source = excluded.source`,
      ).run(lane.entryId, envio.tiempoConfirmadoCs);
    } else if (envio.tipo === 'NP') {
      db.prepare(
        `INSERT INTO result (entry_id, time_cs, status, source) VALUES (?, NULL, 'DNS', 'auto')
         ON CONFLICT (entry_id) DO UPDATE SET time_cs = NULL, status = 'DNS', source = 'auto'`,
      ).run(lane.entryId);
    } else if (envio.tipo === 'DQ') {
      db.prepare(
        `INSERT INTO result (entry_id, time_cs, status, source) VALUES (?, NULL, 'DSQ', 'auto')
         ON CONFLICT (entry_id) DO UPDATE SET time_cs = NULL, status = 'DSQ', source = 'auto'`,
      ).run(lane.entryId);
    }
  }
}

export function approveHeat(db: Db, heatId: number): LiveState {
  const heat = repo.listHeats(db).find((h) => h.id === heatId);
  if (!heat) throw new CronoError('Serie non atopada', 404);
  const envios = listEnviosByHeat(db, heatId);
  for (const lane of heat.lanes) {
    const envio = envios.find((e) => e.estaxe === lane.lane);
    if (!envio || envio.estado !== 'validado') {
      throw new CronoError(`A estaxe ${lane.lane} aínda non está validada`, 409);
    }
    const meta = db
      .prepare('SELECT insitu, insitu_confirmed AS insituConfirmed FROM swimmer WHERE id = ?')
      .get(lane.swimmerId) as { insitu: number; insituConfirmed: number } | undefined;
    if (meta?.insitu && !meta.insituConfirmed) {
      throw new CronoError(`O nadador in situ da estaxe ${lane.lane} aínda non foi confirmado`, 409);
    }
  }
  return tx(db, () => {
    persistValidatedResults(db, heatId);
    return advanceLiveHeat(db);
  });
}

export function forceAdvanceHeat(db: Db, heatId: number): LiveState {
  const heat = repo.listHeats(db).find((h) => h.id === heatId);
  if (!heat) throw new CronoError('Serie non atopada', 404);
  return tx(db, () => {
    persistValidatedResults(db, heatId);
    return advanceLiveHeat(db);
  });
}

/**
 * Reinicia completamente a toma de tempos: borra envíos, lecturas, resultados,
 * nadadores in situ e fotos gardadas, e restablece a serie en curso ao principio (null).
 * Mantén intactos os inscritos normais e as series configuradas.
 */
export function resetTomaDeTiempos(db: Db, photosDir?: string) {
  const state = tx(db, () => {
    db.prepare('DELETE FROM envio_estaxe').run();
    db.prepare('DELETE FROM timing').run();
    db.prepare('DELETE FROM result').run();
    db.prepare('DELETE FROM swimmer WHERE insitu = 1').run();
    return setLiveHeat(db, null);
  });

  let deletedPhotos = 0;
  if (photosDir && existsSync(photosDir)) {
    for (const file of readdirSync(photosDir)) {
      rmSync(join(photosDir, file), { force: true, recursive: true });
      deletedPhotos++;
    }
  }
  return { state, deletedPhotos };
}
