import { useCallback, useEffect, useRef, useState } from 'react';
import { PassengerScreen } from './screens/PassengerScreen';
import { DriverScreen } from './screens/DriverScreen';
import { HomeScreen } from './screens/HomeScreen';
import { ScanScreen } from './screens/ScanScreen';
import { RequestsScreen } from './screens/RequestsScreen';
import { NearbyScreen } from './screens/NearbyScreen';
import { TransitScreen } from './screens/TransitScreen';
import { AIScreen } from './screens/AIScreen';
import { ViewerScreen } from './screens/ViewerScreen';

import { AdminScreen } from './screens/AdminScreen';
import { SettingsScreen } from './screens/SettingsScreen';
import { BottomNav, type Tab } from './components/BottomNav';
import { BellIcon, LogoutIcon, SettingsIcon, ShieldIcon, SunIcon, MoonIcon, UserIcon, XIcon } from './components/Icons';
import { AuthCard } from './components/AuthCard';
import { ProfileCard } from './components/ProfileCard';
import { NotificationsPanel } from './components/NotificationsPanel';
import { Toaster } from './components/Toaster';
import { ScrollTopButton } from './components/ScrollTopButton';
import { InstallPrompt } from './components/InstallPrompt';
import { GlobalProgress } from './components/GlobalProgress';
import { useBusReminders } from './hooks/useBusReminders';
import { useBusHandoff } from './hooks/useBusHandoff';
import { ErrorBoundary } from './components/ErrorBoundary';
import { DriverAlerts } from './components/DriverAlerts';
import { api, getToken, getUser, isConfigured, logout as apiLogout, type AccountUser, type DriverRecord } from './lib/api';
import { backendNotificationToLocal, backendRideToTrip } from './lib/backendSync';
import { buildInvite } from './lib/qr';
import { DEFAULT_FARE_CONFIG, LOGO_SRC } from './lib/constants';
import { NOTIFICATION_EVENT, loadNotifications, mergeNotifications, persistNotifications, unreadCount, type AppNotification } from './lib/notifications';
import { parseScannedQr } from './lib/sharelink';
import { base64urlEncode } from './lib/ids';
import { storage } from './lib/storage';
import type { Trip, TripInvite } from './lib/types';

function initials(n?: string) {
  const t = (n || '').trim();
  return t ? t.split(/\s+/).map((x) => x[0]).slice(0, 2).join('').toUpperCase() : 'MP';
}

const TABS: Tab[] = ['home', 'ride', 'scan', 'nearby', 'transit', 'ai', 'requests', 'account', 'settings', 'admin'];

function initialTab(): Tab {
  try {
    const saved = localStorage.getItem('mp2.tab') as Tab | null;
    return saved && TABS.includes(saved) ? saved : 'home';
  } catch { return 'home'; }
}

export function App() {
  useBusReminders();
  useBusHandoff();
  const [tab, setTabState] = useState<Tab>(initialTab);
  const setTab = (t: Tab) => {
    setTabState(t);
    try { localStorage.setItem('mp2.tab', t); } catch { /* ignore */ }
    try { window.scrollTo(0, 0); } catch { /* ignore */ }
  };
  const [openRidesCount, setOpenRidesCount] = useState(0);
  const [user, setUser] = useState<AccountUser | null>(getUser());
  // Requests badge for drivers: count of open rides waiting.
  useEffect(() => {
    if (!user || !isConfigured()) { setOpenRidesCount(0); return; }
    let alive = true;
    const poll = async () => {
      try {
        const list = await api.listOpenRides();
        if (alive) setOpenRidesCount(list.length);
      } catch { if (alive) setOpenRidesCount(0); }
    };
    void poll();
    const t = setInterval(() => void poll(), 30000);
    return () => { alive = false; clearInterval(t); };
  }, [user]);
  const [history, setHistory] = useState<Trip[]>([]);
  const [invite, setInvite] = useState<TripInvite | null>(null);
  const [viewerInvite, setViewerInvite] = useState<TripInvite | null>(null);
  const [theme, setTheme] = useState<'light' | 'dark'>(() => (localStorage.getItem('mp2.theme') as 'light' | 'dark') || 'light');
  const [notifOpen, setNotifOpen] = useState(false);
  const [menuOpen, setMenuOpen] = useState(false);
  const [unread, setUnread] = useState(() => unreadCount());
  const [notifRefreshing, setNotifRefreshing] = useState(false);
  const [scannedDriver, setScannedDriver] = useState<(DriverRecord & { approved?: boolean }) | null>(null);
  const userRef = useRef<AccountUser | null>(user);
  userRef.current = user;

  useEffect(() => {
    document.documentElement.setAttribute('data-theme', theme);
    localStorage.setItem('mp2.theme', theme);
  }, [theme]);

  // Scroll-reveal: cards rise/fade as they enter the viewport (progressive).
  useEffect(() => {
    if (typeof IntersectionObserver === 'undefined') return;
    if (window.matchMedia?.('(prefers-reduced-motion: reduce)').matches) return;
    const els = Array.from(document.querySelectorAll<HTMLElement>('.screen .card')).filter((el) => !el.classList.contains('revealed'));
    els.forEach((el) => el.classList.add('reveal-init'));
    const io = new IntersectionObserver((entries) => {
      for (const e of entries) {
        if (e.isIntersecting) {
          e.target.classList.remove('reveal-init');
          e.target.classList.add('revealed');
          io.unobserve(e.target);
        }
      }
    }, { threshold: 0.08 });
    els.forEach((el) => io.observe(el));
    return () => io.disconnect();
  }, [tab, viewerInvite]);

  // unread badge follows the local notification store
  useEffect(() => {
    const sync = () => setUnread(unreadCount());
    window.addEventListener(NOTIFICATION_EVENT, sync);
    return () => window.removeEventListener(NOTIFICATION_EVENT, sync);
  }, []);

  const refreshBackendNotifications = useCallback(async () => {
    if (!isConfigured() || !getToken()) return;
    setNotifRefreshing(true);
    try {
      const remote = await api.listNotifications();
      const mapped = remote.map(backendNotificationToLocal);
      persistNotifications(mergeNotifications(loadNotifications(), mapped));
    } catch { /* offline: local notifications still show */ }
    finally { setNotifRefreshing(false); }
  }, []);

  // pull admin notices for signed-in users (on sign-in + hourly-ish refresh)
  useEffect(() => {
    if (!user) return;
    void refreshBackendNotifications();
    const t = setInterval(() => void refreshBackendNotifications(), 5 * 60 * 1000);
    return () => clearInterval(t);
  }, [user, refreshBackendNotifications]);

  // record a completed trip exactly once, then refresh the history list
  useEffect(() => {
    const t = storage.getTrip();
    if (t?.negotiation.state === 'COMPLETED' && t.finalFare) {
      const hist = storage.getHistory();
      if (!hist.some((h) => h.id === t.id)) storage.pushHistory(t);
    }
    setHistory(storage.getHistory());
  }, [tab]);

  // Shared links: web trip invites (#trip=), compact backend invites
  // (#/invite?d=…) and driver profiles (#/driver?d=…) all open from any camera.
  useEffect(() => {
    function fromHash() {
      const href = window.location.href;
      const parsed = parseScannedQr(href);
      if (parsed.kind === 'trip' || parsed.kind === 'request') {
        // Shared tracking links (&view=1) open view-only — no controls for viewers.
        if (/[?&]view=1/.test(href)) {
          setViewerInvite(parsed.invite);
        } else {
          setViewerInvite(null);
          setInvite(parsed.invite);
          setTab('ride');
        }
      } else if (parsed.kind === 'driver') {
        setScannedDriver(parsed.driver);
        setTab('scan');
      }
    }
    fromHash();
    window.addEventListener('hashchange', fromHash);
    return () => window.removeEventListener('hashchange', fromHash);
  }, []);

  const role: 'passenger' | 'driver' = invite || user?.role === 'driver' ? 'driver' : 'passenger';

  async function handleNotificationOpen(n: AppNotification) {
    setNotifOpen(false);
    if (n.rideId && isConfigured()) {
      try {
        const d = await api.getRide(n.rideId);
        const ride = d.ride;
        const status = String(ride.status || '').toUpperCase();
        // Drivers open the ride directly to negotiate; passengers land on Requests.
        if (userRef.current?.role === 'driver' && status === 'PENDING') {
          joinInvite(buildInvite(backendRideToTrip(ride, (d.offers || []) as never[], d.driver, DEFAULT_FARE_CONFIG)));
          return;
        }
      } catch { /* fall through to Requests */ }
      setTab('requests');
      return;
    }
    switch (n.kind) {
      case 'kyc': setTab('account'); break;
      case 'settings': case 'profile': setTab('settings'); break;
      case 'receipt': setTab('requests'); break;
      case 'ride': case 'rides': case 'sos': case 'backend': setTab('requests'); break;
      default: break;
    }
  }

  function joinInvite(inv: TripInvite) {
    window.location.hash = `#trip=${base64urlEncode(JSON.stringify(inv))}`;
    setInvite(inv); setTab('ride');
  }

  function signOut() {
    apiLogout();
    storage.setTrip(null); // opening the app logged-out shows a fresh book-a-ride form
    storage.setDriverTrip(null);
    storage.setDriverInvite(null);
    setUser(null);
    setMenuOpen(false);
    setTab('home');
  }

  function go(t: Tab) {
    setMenuOpen(false);
    setTab(t);
  }

  return (
    <div className="app-shell">
      <header className="app-header">
        <div className="brand">
          <img className="brand-logo" src={LOGO_SRC} alt="MetrePi logo" />
          <span className="brand-name">Metre<b>Pi</b></span>
        </div>
        <div className="topbar-right">
          <button type="button" className="icon-btn bell-btn" onClick={() => { setNotifOpen((o) => !o); setMenuOpen(false); void refreshBackendNotifications(); }} aria-label="Notifications" aria-expanded={notifOpen}>
            <BellIcon size={19} />
            {unread > 0 && <span className="bell-badge" aria-label={`${unread} unread`}>{unread > 9 ? '9+' : unread}</span>}
          </button>
          <button type="button" className="icon-btn" onClick={() => go('settings')} aria-label="Settings">
            <SettingsIcon size={18} />
          </button>
          <button type="button" className="icon-btn" onClick={() => setTheme((t) => (t === 'dark' ? 'light' : 'dark'))} aria-label="Toggle dark mode">
            {theme === 'dark' ? <SunIcon size={18} /> : <MoonIcon size={18} />}
          </button>
          <button type="button" className="avatar" id="top-avatar" aria-label="Account menu" aria-expanded={menuOpen} onClick={() => { setMenuOpen((o) => !o); setNotifOpen(false); }}>
            {user ? initials(user.name) : 'AS'}
          </button>
        </div>
      </header>

      {menuOpen && (
        <div className="menu-backdrop" role="presentation" onClick={() => setMenuOpen(false)}>
          <nav className="avatar-menu" aria-label="Account" onClick={(e) => e.stopPropagation()}>
            <div className="avatar-menu-head">
              <span>{user ? user.name : 'Guest'}</span>
              <button type="button" className="icon-btn" onClick={() => setMenuOpen(false)} aria-label="Close menu"><XIcon size={15} /></button>
            </div>
            <button type="button" onClick={() => go('account')}><UserIcon size={16} /> My account</button>
            <button type="button" onClick={() => go('settings')}><SettingsIcon size={16} /> Settings</button>
            <button type="button" onClick={() => go('requests')}><BellIcon size={16} /> My requests</button>
            {user?.role === 'admin' && <button type="button" onClick={() => go('admin')}><ShieldIcon size={16} /> Admin panel</button>}
            {user && <button type="button" onClick={signOut}><LogoutIcon size={16} /> Sign out</button>}
          </nav>
        </div>
      )}

      <NotificationsPanel open={notifOpen} onClose={() => setNotifOpen(false)} onRefresh={() => void refreshBackendNotifications()} refreshing={notifRefreshing} onOpen={(n) => void handleNotificationOpen(n)} />
      {user && <DriverAlerts onOpenRide={joinInvite} />}

      <div className="app has-bottom-nav">
        <main className="content" id="view" tabIndex={-1}>
        <ErrorBoundary>
          {viewerInvite ? (
            <ViewerScreen invite={viewerInvite} onBack={() => { setViewerInvite(null); try { window.history.replaceState(null, '', window.location.pathname); } catch { /* ignore */ } setTab('home'); }} />
          ) : (<>{tab === 'home' && <HomeScreen name={user?.name} history={history} onNavigate={setTab} onRateSaved={async (rate) => {
            if (!userRef.current || !getToken()) return 'Saved on this device. Sign in to sync.';
            const u = await api.registerUser({ name: userRef.current.name, upiId: userRef.current.upiId || '', preferredRate: rate });
            setUser(u);
            return 'Saved to your account.';
          }} />}
          {tab === 'ride' && (role === 'driver' ? <DriverScreen /> : <PassengerScreen />)}
          {tab === 'scan' && <ScanScreen onJoin={joinInvite} onView={(inv) => setViewerInvite(inv)} initialDriver={scannedDriver} />}
          {tab === 'nearby' && <NearbyScreen onNavigate={setTab} />}
          {tab === 'transit' && <TransitScreen onNavigate={setTab} />}
          {tab === 'ai' && <AIScreen onNavigate={setTab} />}
          {tab === 'requests' && <RequestsScreen onJoin={joinInvite} onNavigate={setTab} />}
          {tab === 'settings' && <SettingsScreen user={user} onUser={setUser} onNavigate={setTab} />}
          {tab === 'admin' && <AdminScreen user={user} onNavigate={setTab} />}
          {tab === 'account' && (
            user ? (
              <ProfileCard user={user} onUser={setUser} onLogout={signOut} onOpenAdmin={() => setTab('admin')} onOpenSettings={() => setTab('settings')} />
            ) : (
              <AuthCard onAuth={(u) => setUser(u)} />
            )
          )}
        </>)}
        </ErrorBoundary>
        </main>
        <footer className="app-footer">MetrePi · agree a per-km fare · zero commission · pay the driver directly</footer>
      </div>

      <GlobalProgress />
      <Toaster />
      <InstallPrompt />
      <ScrollTopButton />
      <BottomNav tab={tab} onChange={setTab} requestsBadge={openRidesCount} />
    </div>
  );
}
