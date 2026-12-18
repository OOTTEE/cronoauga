export function PrintButton({ label = 'Imprimir / PDF' }: { label?: string }) {
  return (
    <button className="no-print" onClick={() => window.print()}>
      🖨 {label}
    </button>
  );
}
