/** Marca de Cronoauga: un tramo de corchera (tres flotadores nunha corda). */
export function BrandMark() {
  return (
    <svg className="brand-mark" viewBox="0 0 32 32" aria-hidden="true">
      <path d="M1 16h30" stroke="currentColor" strokeWidth="2" strokeLinecap="round" opacity="0.55" />
      <rect x="3" y="10" width="7" height="12" rx="3.5" fill="#f2c230" />
      <rect x="12.5" y="10" width="7" height="12" rx="3.5" style={{ fill: 'var(--mark-mid, #fff)' }} />
      <rect x="22" y="10" width="7" height="12" rx="3.5" fill="#f2c230" />
    </svg>
  );
}
