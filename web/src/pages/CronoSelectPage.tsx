import { useCallback, useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { api } from '../api.ts';
import { CronoDisabled } from '../components/CronoDisabled.tsx';
import { BrandMark } from '../components/BrandMark.tsx';

export default function CronoSelectPage() {
  const [lanes, setLanes] = useState<number | null>(null);
  const [enabled, setEnabled] = useState(true);
  const [error, setError] = useState('');

  const load = useCallback(() => {
    api<{ lanes: number; enabled: boolean }>('/api/crono/config')
      .then((d) => {
        setLanes(d.lanes);
        setEnabled(d.enabled);
      })
      .catch((e: Error) => setError(e.message));
  }, []);
  useEffect(load, [load]);

  if (!enabled) return <CronoDisabled onRetry={load} />;

  return (
    <div className="crono-shell">
      <header className="crono-header">
        <span className="crono-brand">
          <BrandMark /> Cronoauga
        </span>
        <h1>Escolle a túa estaxe</h1>
      </header>
      {error && <p className="crono-error">{error}</p>}
      {lanes != null && (
        <div className="crono-lane-grid">
          {Array.from({ length: lanes }, (_, i) => i + 1).map((n) => (
            <Link key={n} to={`/crono/${n}`} className="crono-lane-btn">
              Estaxe <strong>{n}</strong>
            </Link>
          ))}
        </div>
      )}
    </div>
  );
}
