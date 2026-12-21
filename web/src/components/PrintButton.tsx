import { Icon } from './Icon.tsx';

export function PrintButton({ label = 'Imprimir / PDF' }: { label?: string }) {
  return (
    <button className="no-print" onClick={() => window.print()}>
      <Icon name="print" /> {label}
    </button>
  );
}
