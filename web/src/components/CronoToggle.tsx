import { api, useApi } from '../api.ts';
import { confirmDialog } from './ConfirmDialog.tsx';

/** Interruptor para activar ou desactivar o acceso dos cronometradores a /crono. */
export function CronoToggle() {
  const st = useApi<{ enabled: boolean }>('/api/secretary/crono/enabled');
  if (!st.data) return null;
  const { enabled } = st.data;
  const toggle = async () => {
    if (
      enabled &&
      !(await confirmDialog(
        'Desactivar a toma de tempos? Os cronometradores non poderán enviar tempos ata que a actives.',
        { confirmLabel: 'Desactivar', danger: true },
      ))
    )
      return;
    st.setData(
      await api<{ enabled: boolean }>('/api/secretary/crono/enabled', {
        method: 'PUT',
        json: { enabled: !enabled },
      }),
    );
  };
  return (
    <button
      type="button"
      role="switch"
      aria-checked={enabled}
      className={`switch ${enabled ? 'on' : 'off'}`}
      onClick={toggle}
    >
      <span className="switch-track" aria-hidden="true">
        <span className="switch-thumb" />
      </span>
      Toma de tempos: <strong>{enabled ? 'ACTIVA' : 'DESACTIVADA'}</strong>
    </button>
  );
}
