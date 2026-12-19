import { describe, expect, it } from 'vitest';
import { findNextNonEmptyHeat } from './live.ts';

describe('findNextNonEmptyHeat', () => {
  const events = [
    { id: 1, name: '50m Bolboreta', ord: 1 },
    { id: 2, name: '50m Costas', ord: 2 },
  ];
  const heats = [
    { id: 10, eventId: 1, number: 1, lanes: [{ lane: 1 }] },
    { id: 11, eventId: 1, number: 2, lanes: [] }, // baleira
    { id: 12, eventId: 1, number: 3, lanes: [{ lane: 2 }] },
    { id: 20, eventId: 2, number: 4, lanes: [] }, // baleira na seguinte proba
    { id: 21, eventId: 2, number: 5, lanes: [{ lane: 4 }] },
  ];

  it('salta series baleiras, cruza á seguinte proba e devolve null ao final', () => {
    expect(findNextNonEmptyHeat(heats, events, null)?.id).toBe(10);
    expect(findNextNonEmptyHeat(heats, events, 10)?.id).toBe(12);
    expect(findNextNonEmptyHeat(heats, events, 12)?.id).toBe(21);
    expect(findNextNonEmptyHeat(heats, events, 21)).toBeNull();
  });
});
