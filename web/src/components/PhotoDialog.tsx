import { useEffect, useRef } from 'react';

/** Foto de evidencia nun <dialog> modal nativo: Escape, foco atrapado e clic fóra pechan. */
export function PhotoDialog({ src, onClose }: { src: string; onClose: () => void }) {
  const ref = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const d = ref.current;
    if (d && !d.open) d.showModal();
  }, []);
  return (
    <dialog
      ref={ref}
      className="photo-modal"
      aria-label="Foto de evidencia do cronómetro"
      onClose={onClose}
      onClick={(e) => e.target === ref.current && ref.current?.close()}
    >
      <img src={src} alt="Foto de evidencia do cronómetro" />
      <button type="button" autoFocus onClick={() => ref.current?.close()}>
        Pechar
      </button>
    </dialog>
  );
}
