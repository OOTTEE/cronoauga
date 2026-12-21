import { useEffect, useRef, useState } from 'react';
import { createRoot } from 'react-dom/client';

interface Options {
  /** Texto do botón que confirma (por defecto «Continuar»). */
  confirmLabel?: string;
  /** Acción destrutiva: o botón vai en vermello. */
  danger?: boolean;
  /** Palabra que hai que escribir para habilitar a confirmación (p. ex. «BORRAR»). */
  typeToConfirm?: string;
}

function ConfirmDialog({
  message,
  options,
  onDone,
}: {
  message: string;
  options: Options;
  onDone: (ok: boolean) => void;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  const result = useRef(false);
  const [typed, setTyped] = useState('');
  useEffect(() => {
    ref.current?.showModal();
  }, []);
  const word = options.typeToConfirm;
  const ready = !word || typed.trim().toUpperCase() === word;
  const finish = (ok: boolean) => {
    result.current = ok;
    ref.current?.close();
  };
  return (
    <dialog
      ref={ref}
      className="confirm-dialog"
      aria-label="Confirmación"
      onClose={() => onDone(result.current)}
    >
      <form
        method="dialog"
        onSubmit={(e) => {
          e.preventDefault();
          if (ready) finish(true);
        }}
      >
        <p className="confirm-message">{message}</p>
        {word && (
          <label className="field">
            Escribe {word} para confirmar
            <input value={typed} onChange={(e) => setTyped(e.target.value)} autoFocus autoComplete="off" />
          </label>
        )}
        <div className="confirm-actions">
          <button type="button" onClick={() => finish(false)} autoFocus={!word}>
            Cancelar
          </button>
          <button type="submit" className={options.danger ? 'danger solid' : 'primary'} disabled={!ready}>
            {options.confirmLabel ?? 'Continuar'}
          </button>
        </div>
      </form>
    </dialog>
  );
}

/** Substituto accesible de window.confirm: <dialog> modal nativo que resolve true/false. */
export function confirmDialog(message: string, options: Options = {}): Promise<boolean> {
  return new Promise((resolve) => {
    const host = document.createElement('div');
    document.body.appendChild(host);
    const root = createRoot(host);
    root.render(
      <ConfirmDialog
        message={message}
        options={options}
        onDone={(ok) => {
          resolve(ok);
          setTimeout(() => {
            root.unmount();
            host.remove();
          });
        }}
      />,
    );
  });
}
