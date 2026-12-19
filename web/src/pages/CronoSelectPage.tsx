import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { api } from '../api.ts';

export default function CronoSelectPage() {
  const [lanes, setLanes] = useState<number | null>(null);
  const [error, setError] = useState('');

  useEffect(() => {
    api<{ lanes: number }>('/api/crono/config')
      .then((d) => setLanes(d.lanes))
      .catch((e: Error) => setError(e.message));
  }, []);

  return (
    <div className="crono-shell">
      <header className="crono-header">
        <h1>🏊 Cronoauga</h1>
        <p className="crono-subtitle">Escolle a túa estaxe</p>
      </header>
      {error && <p className="crono-error">{error}</p>}
      {lanes != null && (
        <div className="crono-lane-grid">
          {Array.from({ length: lanes }, (_, i) => i + 1).map((n) => (
            <Link key={n} to={`/crono/${n}`} className="crono-lane-btn">
              Estaxe {n}
            </Link>
          ))}
        </div>
      )}
    </div>
  );
}
