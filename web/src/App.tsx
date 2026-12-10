import { useEffect, useState } from 'react';
import { PassengerScreen } from './screens/PassengerScreen';
import { DriverScreen } from './screens/DriverScreen';
import { HomeScreen } from './screens/HomeScreen';
import { ScanScreen } from './screens/ScanScreen';
import { BottomNav, type Tab } from './components/BottomNav';
import { SunIcon, MoonIcon } from './components/Icons';
import { AuthCard } from './components/AuthCard';
import { ProfileCard } from './components/ProfileCard';
import { getUser, logout as apiLogout, type AccountUser } from './lib/api';
import { base64urlEncode } from './lib/ids';
import { storage } from './lib/storage';
import type { Trip, TripInvite } from './lib/types';

function initials(n?: string) {
  const t = (n || '').trim();
  return t ? t.split(/\s+/).map((x) => x[0]).slice(0, 2).join('').toUpperCase() : 'MP';
}

export function App() {
  const [tab, setTab] = useState<Tab>('home');
  const [user, setUser] = useState<AccountUser | null>(getUser());
  const [history, setHistory] = useState<Trip[]>([]);
  const [invite, setInvite] = useState<TripInvite | null>(null);
  const [theme, setTheme] = useState<'light' | 'dark'>(() => (localStorage.getItem('mp2.theme') as 'light' | 'dark') || 'light');

  useEffect(() => {
    document.documentElement.setAttribute('data-theme', theme);
    localStorage.setItem('mp2.theme', theme);
  }, [theme]);

  // record a completed trip exactly once, then refresh the history list
  useEffect(() => {
    const t = storage.getTrip();
    if (t?.negotiation.state === 'COMPLETED' && t.finalFare) {
      const hist = storage.getHistory();
      if (!hist.some((h) => h.id === t.id)) storage.pushHistory(t);
    }
    setHistory(storage.getHistory());
  }, [tab]);

  // a shared trip link means "join as driver"
  useEffect(() => {
    const m = window.location.hash.match(/[#&]trip=([^&\s]+)/);
    if (!m?.[1]) return;
    try {
      const inv = JSON.parse(decodeURIComponent(atob(m[1].replace(/-/g, '+').replace(/_/g, '/')))) as TripInvite;
      setInvite(inv); setTab('ride');
    } catch { /* ignore malformed */ }
  }, []);

  const role: 'passenger' | 'driver' = invite || user?.role === 'driver' ? 'driver' : 'passenger';

  function joinInvite(inv: TripInvite) {
    window.location.hash = `#trip=${base64urlEncode(JSON.stringify(inv))}`;
    setInvite(inv); setTab('ride');
  }

  return (
    <div className="app has-bottom-nav">
      <header className="app-header">
        <div className="brand">
          <img className="brand-mark" src="./metrepi-logo.png" alt="MetrePi logo" />
          <span className="brand-name">Metre<b>Pi</b></span>
        </div>
        <div className="topbar-right">
          <button type="button" className="icon-btn" onClick={() => setTheme((t) => (t === 'dark' ? 'light' : 'dark'))} aria-label="Toggle dark mode">
            {theme === 'dark' ? <SunIcon size={18} /> : <MoonIcon size={18} />}
          </button>
          <button type="button" className="avatar" id="top-avatar" aria-label="Profile" onClick={() => setTab('account')}>
            {user ? initials(user.name) : 'AS'}
          </button>
        </div>
      </header>

      <main className="content" id="view" tabIndex={-1}>
        {tab === 'home' && <HomeScreen name={user?.name} history={history} onNavigate={setTab} />}
        {tab === 'ride' && (role === 'driver' ? <DriverScreen /> : <PassengerScreen />)}
        {tab === 'scan' && <ScanScreen onJoin={joinInvite} />}
        {tab === 'account' && (
          user ? (
            <ProfileCard user={user} onUser={setUser} onLogout={() => { apiLogout(); setUser(null); setTab('home'); }} />
          ) : (
            <AuthCard onAuth={(u) => setUser(u)} />
          )
        )}
      </main>

      <BottomNav tab={tab} onChange={setTab} />
    </div>
  );
}
