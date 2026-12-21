import { STATUS_TEXT, type PanelLane } from '../live.ts';

type Status = PanelLane['status'];

/**
 * Corchera: o progreso da serie como unha corda de flotadores, un por estaxe,
 * coloreado e debuxado segundo o estado (validado, pendente, agardando, baleiro).
 */
export function LaneRope({
  lanes,
  current,
}: {
  lanes: { estaxe: number; status: Status }[];
  current?: number | null;
}) {
  const count = (s: Status) => lanes.filter((l) => l.status === s).length;
  const summary = (
    [
      [count('validado'), 'validada', 'validadas'],
      [count('pendiente'), 'pendente', 'pendentes'],
      [count('esperando'), 'agardando', 'agardando'],
    ] as const
  )
    .filter(([n]) => n)
    .map(([n, one, many]) => `${n} ${n === 1 ? one : many}`)
    .join(' · ');
  return (
    <div className="rope" role="img" aria-label={`Estado da serie: ${summary || 'sen nadadores'}`}>
      <ol className="rope-floats">
        {lanes.map((l) => (
          <li
            key={l.estaxe}
            className={`float f-${l.status}${l.estaxe === current ? ' current' : ''}`}
            title={`Estaxe ${l.estaxe} · ${STATUS_TEXT[l.status]}`}
          >
            {l.estaxe}
          </li>
        ))}
      </ol>
      {summary && <span className="rope-summary">{summary}</span>}
    </div>
  );
}
