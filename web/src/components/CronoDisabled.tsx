import { useEffect } from 'react';

/** Pantalla que ven os cronometradores cando o secretario desactiva a toma de tempos. */
export function CronoDisabled({ onRetry }: { onRetry: () => void }) {
  // Volve comprobar cada 30 s: cando se reactive, a pantalla recupérase soa.
  useEffect(() => {
    const t = setInterval(onRetry, 30_000);
    return () => clearInterval(t);
  }, [onRetry]);
  return (
    <div className="crono-shell">
      <header className="crono-header">
        <h1>Toma de tempos desactivada</h1>
        <p className="crono-subtitle">
          O secretario aínda non activou a toma de tempos. Esta pantalla actualizarase soa cando se active.
        </p>
      </header>
      <button type="button" className="crono-btn" onClick={onRetry}>
        Reintentar
      </button>
    </div>
  );
}

export const isDisabledError = (msg: string) => /desactivada/i.test(msg);
