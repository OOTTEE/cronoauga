/** Tempos en centésimas de segundo. */

const pad = (n: number) => String(n).padStart(2, '0');

/** Segundos decimais do formulario (ex. 59.02) -> centésimas. */
export const secondsToCs = (s: number) => Math.round(s * 100);

/**
 * Entrada flexible: "35.42", "35,42", "1:05.3", "1:05", "10542" (díxitos: mm ss cc).
 * Devolve null se non é válida.
 */
export function parseTime(input: string): number | null {
  const s = input.trim().replace(',', '.');
  if (!s) return null;
  if (/^\d+$/.test(s)) {
    if (s.length <= 2) return Number(s) * 100;
    const cs = Number(s.slice(-2));
    const sec = Number(s.slice(-4, -2));
    const min = Number(s.slice(0, -4) || 0);
    return sec < 60 ? (min * 60 + sec) * 100 + cs : null;
  }
  const m = /^(?:(\d+):)?(\d+(?:\.\d{1,2})?)$/.exec(s);
  if (!m) return null;
  const min = m[1] ? Number(m[1]) : 0;
  const sec = Number(m[2]);
  if (m[1] && sec >= 60) return null;
  return Math.round((min * 60 + sec) * 100);
}

/** Tempo dunha proba: "35.42" ou "1:05.42". */
export function formatTime(cs: number | null | undefined): string {
  if (cs == null) return '';
  const min = Math.floor(cs / 6000);
  const rest = cs % 6000;
  const sec = `${Math.floor(rest / 100)}.${pad(rest % 100)}`;
  return min ? `${min}:${sec.padStart(5, '0')}` : sec;
}

/** TOTAL como na folla Resumo: "mm:ss.cc". */
export function formatTotal(cs: number): string {
  const min = Math.floor(cs / 6000);
  const rest = cs % 6000;
  return `${pad(min)}:${pad(Math.floor(rest / 100))}.${pad(rest % 100)}`;
}

const STRICT_CRONO_RE = /^(\d{2}):(\d{2})\.(\d{2})$/;

/**
 * Validación estrita do formato obrigatorio da octavilla virtual: `00:00.00` (mm:ss.cc).
 * Reutiliza `parseTime` e rexeita calquera outro formato ou segundos >= 60.
 */
export function parseStrictCronoTime(input: string): number | null {
  const s = input.trim();
  const m = STRICT_CRONO_RE.exec(s);
  if (!m) return null;
  if (Number(m[2]) >= 60) return null;
  return parseTime(s);
}

/**
 * Lecturas do cronómetro: `[H:]MM:SS.fff` ou `SS.ff`. As fraccións de 1–3 díxitos lense como
 * décimas/centésimas/milésimas; a terceira cifra descártase (non se redondea), como no regulamento.
 */
const CRONO_RE = /^(?:(?:(\d{1,2}):)?(\d{1,2}):)?(\d{1,2})\.(\d{1,3})$/;

/**
 * Normaliza lecturas do cronómetro a "mm:ss.cc". Acepta o formato da pantalla `H:MM'SS"mmm`
 * (p. ex. `0:01'05"237`), `0:01:05.237`, `00:32.45`, `0:32,45` ou `32.45`.
 * Devolve null se a cadea non é un tempo válido.
 */
export function normalizeCronoTime(input: string): string | null {
  const s = input
    .replace(/\s+/g, '')
    .replace(/["”″]|''/g, '.')
    .replace(/['’′]/g, ':')
    .replace(',', '.');
  const m = CRONO_RE.exec(s);
  if (!m) return null;
  const [, h, min, sec, frac] = m;
  if (Number(sec) >= 60 || (h !== undefined && Number(min) >= 60)) return null;
  const cs = Math.floor(Number(frac.padEnd(3, '0')) / 10);
  const total = ((Number(h ?? 0) * 60 + Number(min ?? 0)) * 60 + Number(sec)) * 100 + cs;
  return total < 600_000 ? formatTotal(total) : null;
}
