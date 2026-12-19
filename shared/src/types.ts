export type Sex = 'F' | 'M';
export const SEX_LABEL: Record<Sex, string> = { F: 'Feminino', M: 'Masculino' };

export const CATEGORIES = ['Sénior', 'Máster', 'Universidade de Vigo', 'Infantil'] as const;
export type Category = (typeof CATEGORIES)[number];

export type ResultStatus = 'OK' | 'DNS' | 'DSQ';

export interface EventDef {
  id: number;
  name: string;
  ord: number;
}

export interface Edition {
  id: number;
  name: string;
  eventDate: string | null; // ISO yyyy-mm-dd
  seniorFromYear: number; // nados desde este ano => Sénior
  maxEntries: number;
  lanes: number;
}

/** Fila plana usada polas clasificacións (unha por inscrición). */
export interface ResultRow {
  entryId: number;
  swimmerId: number;
  name: string;
  sex: Sex;
  category: Category;
  outOfCompetition: boolean;
  eventId: number;
  timeCs: number | null;
  status: ResultStatus | null;
  photoFilename?: string | null;
}

export type FinalTimeRule = 'median' | 'mean' | 'first';

/** Octavilla A6 (4 por folla A4): unha por serie, cunha fila por estaxe e un cadro para o tempo. */
export interface TimingSheetConfig {
  cutLines: boolean;
  header: string;
  logoUrl: string;
}

export const DEFAULT_TIMING_SHEET: TimingSheetConfig = {
  cutLines: true,
  header: '',
  logoUrl: '',
};
