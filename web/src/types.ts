import type { Category, HeatGroup, ResultStatus, Sex } from '@auga/shared';

export interface Swimmer {
  id: number;
  name: string;
  birthDate: string | null;
  sex: Sex;
  email: string;
  collective: string;
  category: Category;
  categoryManual: boolean;
  outOfCompetition: boolean;
  entries: { entryId: number; eventId: number; seedCs: number | null }[];
}

export interface Lane {
  lane: number;
  entryId: number;
  swimmerId: number;
  name: string;
  sex: Sex;
  category: Category;
  birthDate: string | null;
  seedCs: number | null;
}

export interface Heat {
  id: number;
  eventId: number;
  sex: HeatGroup;
  category: Category | null;
  number: number;
  title: string;
  locked: boolean;
  lanes: Lane[];
}

export interface TimingLane extends Lane {
  readings: { timer: number; timeCs: number }[];
  result: { timeCs: number | null; status: ResultStatus; source: 'auto' | 'manual' } | null;
}
