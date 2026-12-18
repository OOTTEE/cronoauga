import { CATEGORIES, SEX_LABEL, type Category, type Sex } from '../types.ts';

export interface HeatEntry {
  entryId: number;
  eventId: number;
  eventName: string;
  sex: Sex;
  category: Category;
  seedCs: number | null;
}

/** Sexo da serie, ou 'X' se é mixta. */
export type HeatGroup = Sex | 'X';

export interface GeneratedHeat {
  eventId: number;
  sex: HeatGroup;
  /** Categoría da serie se se separa por categoría (ou 'Infantil'); null = adultos xuntos. */
  category: Category | null;
  number: number;
  title: string;
  lanes: { lane: number; entryId: number }[];
}

/**
 * Como se agrupan as inscricións de cada proba en series.
 * - byCategory=false: Infantil por unha banda e o resto de categorías xuntas («Adultos»).
 * - byCategory=true: cada categoría polo seu lado.
 * `mixed[grupo]` = series mixtas (true) ou separadas por sexo (false).
 */
export interface HeatGrouping {
  byCategory: boolean;
  mixed: Partial<Record<GroupKey, boolean>>;
  /** Estaxes ocupadas en cada serie (do centro cara fóra); sen valor, o da estratexia. */
  lanesPerHeat?: number | null;
}
export type GroupKey = Category | 'Adultos';

/** Equivale ao Apps Script orixinal: Menores mixtos, adultos por sexo. */
export const DEFAULT_HEAT_GROUPING: HeatGrouping = { byCategory: false, mixed: { Infantil: true } };

export interface HeatOptions {
  lanes: number;
  grouping?: HeatGrouping;
  /** Números de serie xa ocupados (series bloqueadas), que non se reutilizan. */
  usedNumbers?: Map<number, Set<number>>;
}

export interface HeatStrategy {
  id: string;
  name: string;
  generate(entries: HeatEntry[], opts: HeatOptions): GeneratedHeat[];
}

/** Grupos configurables segundo `byCategory`, na orde de celebración: Infantil ao final. */
export function groupKeys(byCategory: boolean): GroupKey[] {
  return byCategory ? [...CATEGORIES] : ['Adultos', 'Infantil'];
}

/**
 * Posto dunha serie dentro da súa proba: adultos Feminino (por categoría), Masculino, Mixta;
 * despois Infantil (Mixta ou Feminino, Masculino) e ao final as series baleiras.
 */
export function heatRank(h: { sex: HeatGroup; category: Category | null; empty?: boolean }): number {
  if (h.empty) return 1000;
  if (h.category === 'Infantil') return 100 + (h.sex === 'M' ? 1 : 0);
  return { F: 0, M: 10, X: 20 }[h.sex] + (h.category ? CATEGORIES.indexOf(h.category) : 0);
}

interface Group {
  sex: HeatGroup;
  category: Category | null;
  label: string;
  match: (e: HeatEntry) => boolean;
}

/** Grupos de series dunha proba, na orde de `heatRank`. */
export function heatGroups(grouping: HeatGrouping = DEFAULT_HEAT_GROUPING): Group[] {
  const out: Group[] = [];
  for (const key of groupKeys(grouping.byCategory)) {
    const category = key === 'Adultos' ? null : key;
    const inKey = (e: HeatEntry) => (key === 'Adultos' ? e.category !== 'Infantil' : e.category === key);
    const prefix = category ?? '';
    if (grouping.mixed[key])
      out.push({ sex: 'X', category, label: [prefix, 'Mixta'].filter(Boolean).join(' '), match: inKey });
    else
      for (const sex of ['F', 'M'] as const)
        out.push({
          sex,
          category,
          label: [prefix, SEX_LABEL[sex]].filter(Boolean).join(' '),
          match: (e) => inKey(e) && e.sex === sex,
        });
  }
  return out.sort((a, b) => heatRank(a) - heatRank(b));
}

/** Estaxes por serie: o configurado (entre 1 e as da piscina) ou o valor por defecto da estratexia. */
function perHeat(grouping: HeatGrouping | undefined, lanes: number, def: number) {
  const n = grouping?.lanesPerHeat;
  return n ? Math.min(Math.max(1, Math.floor(n)), lanes) : def;
}

/** Contador absoluto de series que salta os números xa ocupados. */
function numberer(usedNumbers?: Map<number, Set<number>>) {
  const used = new Set([...(usedNumbers?.values() ?? [])].flatMap((x) => [...x]));
  let counter = 0;
  return () => {
    do counter++;
    while (used.has(counter));
    return counter;
  };
}

/** Recorre as probas (por id) e os seus grupos, en orde. */
function eachGroup(
  entries: HeatEntry[],
  grouping: HeatGrouping | undefined,
  fn: (list: HeatEntry[], group: Group) => void,
) {
  const eventIds = [...new Set(entries.map((e) => e.eventId))].sort((a, b) => a - b);
  for (const eventId of eventIds) {
    // orde de entrada = orde das respostas do formulario
    const inEvent = entries.filter((e) => e.eventId === eventId).sort((a, b) => a.entryId - b.entryId);
    for (const group of heatGroups(grouping)) {
      const list = inEvent.filter(group.match);
      if (list.length) fn(list, group);
    }
  }
}

/** Orde de estaxes do centro cara fóra: 8 -> [4,5,3,6,2,7,1,8]. */
export function centerOutLanes(lanes: number): number[] {
  const mid = Math.ceil(lanes / 2);
  const order = [mid];
  for (let d = 1; order.length < lanes; d++) {
    if (mid + d <= lanes) order.push(mid + d);
    if (mid - d >= 1) order.push(mid - d);
  }
  return order;
}

/**
 * Estratexia provisional: series de 8 por grupo, ordenadas por marca (sen marca = máis lentos),
 * series lentas primeiro e a máis rápida ao final; mellor marca de cada serie no centro.
 */
export const seededStrategy: HeatStrategy = {
  id: 'seeded',
  name: 'Por marca (centro cara fóra)',
  generate(entries, { lanes, grouping, usedNumbers }) {
    const perRace = perHeat(grouping, lanes, lanes);
    const laneOrder = centerOutLanes(lanes).slice(0, perRace);
    const nextNumber = numberer(usedNumbers);
    const heats: GeneratedHeat[] = [];
    eachGroup(entries, grouping, (list, group) => {
      // máis rápidos primeiro; sen marca ao final
      list.sort((a, b) => (a.seedCs ?? Infinity) - (b.seedCs ?? Infinity) || a.entryId - b.entryId);
      const chunks: HeatEntry[][] = [];
      for (let i = 0; i < list.length; i += perRace) chunks.push(list.slice(i, i + perRace));
      for (const chunk of chunks.reverse()) {
        const number = nextNumber();
        heats.push({
          eventId: chunk[0].eventId,
          sex: group.sex,
          category: group.category,
          number,
          title: `Serie ${number} - ${chunk[0].eventName} - ${group.label}`,
          lanes: chunk.map((e, i) => ({ lane: laneOrder[i], entryId: e.entryId })),
        });
      }
    });
    return heats;
  },
};

/** Reparto de makeRaces.gs: tamaños de serie (da máis lenta á máis rápida) para `total` nadadores. */
function legacyRaceSizes(total: number, perRace: number): number[] {
  const sizes: number[] = [];
  let pending = total;
  while (pending > perRace) {
    sizes.push(perRace);
    pending -= perRace;
  }
  sizes.unshift(pending);
  // a primeira serie non pode ter menos da metade das estaxes: xúntase coa seguinte e repártese
  if (total > perRace && pending <= Math.floor(perRace / 2)) {
    sizes[0] = Math.floor((pending + perRace) / 2);
    sizes[1] = Math.ceil((pending + perRace) / 2);
  }
  return sizes.filter((n) => n > 0);
}

type Mark = number | '';
/** compareInscriptions.gs tal cal (sen marca ao final), para dar a mesma orde co mesmo motor de sort. */
const compareInscriptions = (a: { mark: Mark }, b: { mark: Mark }) => {
  if (a.mark === '') return 1;
  if (b.mark === '') return -1;
  return a.mark - b.mark;
};

/**
 * Porta do Apps Script orixinal (organizeRaces/makeRaces/editSheet), cos grupos configurables
 * (por defecto os do orixinal: feminino, masculino e Menores mixtos):
 * - ocúpase a metade da piscina (8 estaxes -> 4, na orde 4,5,3,6) e a mellor marca vai á estaxe 4;
 * - os máis lentos e sen marca primeiro; a serie sobrante pequena reequilíbrase coa seguinte;
 * - numeración correlativa entre todas as probas ("Serie N: 50m Bolboreta Feminino").
 * Diferenzas conscientes: Infantil vai ao final da proba (o orixinal poñíaa primeiro) e non se salta
 * a primeira serie feminina cando nunha proba non hai menores.
 */
export const legacyStrategy: HeatStrategy = {
  id: 'legacy',
  name: 'Apps Script orixinal (estaxes centrais)',
  generate(entries, { lanes, grouping, usedNumbers }) {
    const perRace = perHeat(grouping, lanes, Math.floor(lanes / 2));
    const laneOrder = centerOutLanes(lanes).slice(0, perRace);
    const nextNumber = numberer(usedNumbers);
    const heats: GeneratedHeat[] = [];
    eachGroup(entries, grouping, (inGroup, group) => {
      const list = inGroup.map((e) => ({ e, mark: (e.seedCs || '') as Mark })).sort(compareInscriptions);
      const sizes = legacyRaceSizes(list.length, perRace);
      // os máis rápidos enchen a última serie; recórrese cara atrás
      const races: HeatEntry[][] = [];
      let next = 0;
      for (let n = sizes.length - 1; n >= 0; n--) {
        races[n] = list.slice(next, next + sizes[n]).map((x) => x.e);
        next += sizes[n];
      }
      for (const race of races) {
        const number = nextNumber();
        heats.push({
          eventId: race[0].eventId,
          sex: group.sex,
          category: group.category,
          number,
          title: `Serie ${number}: ${race[0].eventName} ${group.label}`,
          lanes: race.map((e, i) => ({ lane: laneOrder[i], entryId: e.entryId })),
        });
      }
    });
    return heats;
  },
};

export const HEAT_STRATEGIES: HeatStrategy[] = [legacyStrategy, seededStrategy];
export const getStrategy = (id: string) => HEAT_STRATEGIES.find((s) => s.id === id) ?? legacyStrategy;
