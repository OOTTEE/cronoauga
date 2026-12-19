import type { EventDef } from './types.ts';

export interface LiveHeatSummary {
  id: number;
  eventId: number;
  number: number;
  lanes: { lane: number }[];
}

/**
 * Devolve a seguinte serie con nadadores despois de `currentHeatId` seguindo a orde
 * (proba.ord, serie.number). Salta series baleiras e cruza á seguinte proba se remata a actual.
 * Se `currentHeatId` é null, devolve a primeira serie con nadadores.
 */
export function findNextNonEmptyHeat<T extends LiveHeatSummary>(
  heats: T[],
  events: EventDef[],
  currentHeatId: number | null,
): T | null {
  const eventOrd = new Map(events.map((e) => [e.id, e.ord]));
  const ordered = [...heats].sort(
    (a, b) => (eventOrd.get(a.eventId) ?? 0) - (eventOrd.get(b.eventId) ?? 0) || a.number - b.number || a.id - b.id,
  );
  const startIdx = currentHeatId == null ? -1 : ordered.findIndex((h) => h.id === currentHeatId);
  for (let i = startIdx + 1; i < ordered.length; i++) {
    if (ordered[i].lanes.length > 0) return ordered[i];
  }
  return null;
}
