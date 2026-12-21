import { useCallback, useEffect, useState } from 'react';
import { NavLink, Route, Routes, useLocation } from 'react-router-dom';
import { api, UNAUTHORIZED } from './api.ts';
import LoginPage from './pages/LoginPage.tsx';
import ImportPage from './pages/ImportPage.tsx';
import InscritosPage from './pages/InscritosPage.tsx';
import SeriesPage from './pages/SeriesPage.tsx';
import OctavillasPage from './pages/OctavillasPage.tsx';
import TemposPage from './pages/TemposPage.tsx';
import ValidacionPage from './pages/ValidacionPage.tsx';
import ResultadosPage from './pages/ResultadosPage.tsx';
import ExposicionPage from './pages/ExposicionPage.tsx';
import AxustesPage from './pages/AxustesPage.tsx';
import CronoSelectPage from './pages/CronoSelectPage.tsx';
import CronoPage from './pages/CronoPage.tsx';
import CronoQrPage from './pages/CronoQrPage.tsx';
import { BrandMark } from './components/BrandMark.tsx';
import { Icon } from './components/Icon.tsx';

// [ruta, número do paso (ou ''), etiqueta]
const LINKS = [
  ['/', '1.', 'Importar'],
  ['/inscritos', '2.', 'Inscritos'],
  ['/series', '3.', 'Series'],
  ['/octavillas', '4.', 'Octavillas'],
  ['/tempos', '5.', 'Tempos'],
  ['/validacion', '', 'Toma de tempos'],
  ['/resultados', '6.', 'Resultados'],
  ['/axustes', '', 'Axustes'],
] as const;

type Auth = { enabled: boolean; user: string | null };

export default function App() {
  const { pathname } = useLocation();
  const isCrono = pathname === '/crono' || pathname.startsWith('/crono/');
  const [auth, setAuth] = useState<Auth | null>(null);
  const [menuOpen, setMenuOpen] = useState(false);
  useEffect(() => setMenuOpen(false), [pathname]);
  const check = useCallback(() => {
    api<Auth>('/api/auth/me').then(setAuth, () => setAuth({ enabled: true, user: null }));
  }, []);
  useEffect(() => {
    if (isCrono) return;
    check();
    const out = () => setAuth((a) => (a ? { ...a, user: null } : a));
    window.addEventListener(UNAUTHORIZED, out);
    return () => window.removeEventListener(UNAUTHORIZED, out);
  }, [check, isCrono]);
  const logout = async () => {
    await api('/api/auth/logout', { method: 'POST' });
    check();
  };

  if (isCrono) {
    return (
      <Routes>
        <Route path="/crono" element={<CronoSelectPage />} />
        <Route path="/crono/:estaxe" element={<CronoPage />} />
      </Routes>
    );
  }

  if (!auth) return null;
  if (auth.enabled && !auth.user) return <LoginPage onLogin={check} />;
  if (pathname === '/exposicion') return <ExposicionPage />;
  const current = LINKS.find(([to]) => to === pathname);
  return (
    <div className="app">
      <header className="topbar no-print">
        <button
          type="button"
          className="menu-btn"
          aria-label="Menú"
          aria-expanded={menuOpen}
          aria-controls="mainnav"
          onClick={() => setMenuOpen((o) => !o)}
        >
          <Icon name={menuOpen ? 'close' : 'menu'} />
        </button>
        <span className="topbar-brand">Cronoauga</span>
        {current && <span className="topbar-page">{current[2]}</span>}
      </header>
      {menuOpen && <div className="nav-backdrop no-print" onClick={() => setMenuOpen(false)} />}
      <nav id="mainnav" className={`sidenav no-print${menuOpen ? ' open' : ''}`}>
        <div className="brand">
          <BrandMark />
          <span>
            <strong>Cronoauga</strong>
            <small>Festival Campus Auga</small>
          </span>
        </div>
        <div className="nav-links">
          {LINKS.map(([to, step, label]) => (
            <NavLink key={to} to={to} end className={step ? 'nav-step' : 'nav-tool'}>
              {step && <span className="step">{step}</span>}
              {step ? ' ' : ''}
              {label}
            </NavLink>
          ))}
        </div>
        <div className="nav-foot">
          <a href="/exposicion" target="_blank" rel="noreferrer">
            <Icon name="external" /> Exposición
          </a>
          {auth.enabled && (
            <button className="logout ghost" onClick={logout}>
              <Icon name="logout" /> Saír
            </button>
          )}
        </div>
      </nav>
      <main>
        <Routes>
          <Route path="/" element={<ImportPage />} />
          <Route path="/inscritos" element={<InscritosPage />} />
          <Route path="/series" element={<SeriesPage />} />
          <Route path="/octavillas" element={<OctavillasPage />} />
          <Route path="/tempos" element={<TemposPage />} />
          <Route path="/validacion" element={<ValidacionPage />} />
          <Route path="/resultados" element={<ResultadosPage />} />
          <Route path="/axustes" element={<AxustesPage />} />
          <Route path="/qr-cronometradores" element={<CronoQrPage />} />
        </Routes>
      </main>
    </div>
  );
}
