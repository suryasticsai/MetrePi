import { HomeIcon, MapIcon, ScanIcon, ListIcon, RadarIcon, BusIcon, BrainIcon } from './Icons';

export type Tab = 'home' | 'ride' | 'scan' | 'nearby' | 'transit' | 'ai' | 'requests' | 'account' | 'settings' | 'admin';

const TABS = [
  { id: 'home' as const, label: 'Home', Icon: HomeIcon },
  { id: 'ride' as const, label: 'Ride', Icon: MapIcon },
  { id: 'scan' as const, label: 'Scan', Icon: ScanIcon },
  { id: 'nearby' as const, label: 'Nearby', Icon: RadarIcon },
  { id: 'transit' as const, label: 'Transit', Icon: BusIcon },
  { id: 'ai' as const, label: 'AI', Icon: BrainIcon },
  { id: 'requests' as const, label: 'Requests', Icon: ListIcon },
];

export const NAV_TABS: Tab[] = ['home', 'ride', 'scan', 'nearby', 'transit', 'ai', 'requests'];

export function BottomNav({ tab, onChange, requestsBadge = 0 }: { tab: Tab; onChange: (t: Tab) => void; requestsBadge?: number }) {
  return (
    <nav className="bottom-nav" aria-label="Main">
      {TABS.map(({ id, label, Icon }) => (
        <button key={id} type="button" className={tab === id ? 'on' : ''} onClick={() => onChange(id)} aria-current={tab === id ? 'page' : undefined}>
          <Icon size={20} />
          <span>{label}</span>
          {id === 'requests' && requestsBadge > 0 && <span className="nav-badge" aria-label={`${requestsBadge} open rides`}>{requestsBadge > 9 ? '9+' : requestsBadge}</span>}
        </button>
      ))}
    </nav>
  );
}
