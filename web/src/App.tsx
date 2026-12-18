import { NavLink, Route, Routes, useLocation } from 'react-router-dom';
import ImportPage from './pages/ImportPage.tsx';
import InscritosPage from './pages/InscritosPage.tsx';
import SeriesPage from './pages/SeriesPage.tsx';
import OctavillasPage from './pages/OctavillasPage.tsx';
import TemposPage from './pages/TemposPage.tsx';
import ResultadosPage from './pages/ResultadosPage.tsx';
import ExposicionPage from './pages/ExposicionPage.tsx';
import AxustesPage from './pages/AxustesPage.tsx';

const LINKS = [
  ['/', '1. Importar'],
  ['/inscritos', '2. Inscritos'],
  ['/series', '3. Series'],
  ['/octavillas', '4. Octavillas'],
  ['/tempos', '5. Tempos'],
  ['/resultados', '6. Resultados'],
  ['/axustes', 'Axustes'],
] as const;

export default function App() {
  const { pathname } = useLocation();
  if (pathname === '/exposicion') return <ExposicionPage />;
  return (
    <>
      <nav className="no-print">
        <strong>🏊 Cronoauga</strong>
        {LINKS.map(([to, label]) => (
          <NavLink key={to} to={to} end>
            {label}
          </NavLink>
        ))}
        <a href="/exposicion" target="_blank" rel="noreferrer">
          Exposición ↗
        </a>
      </nav>
      <main>
        <Routes>
          <Route path="/" element={<ImportPage />} />
          <Route path="/inscritos" element={<InscritosPage />} />
          <Route path="/series" element={<SeriesPage />} />
          <Route path="/octavillas" element={<OctavillasPage />} />
          <Route path="/tempos" element={<TemposPage />} />
          <Route path="/resultados" element={<ResultadosPage />} />
          <Route path="/axustes" element={<AxustesPage />} />
        </Routes>
      </main>
    </>
  );
}
