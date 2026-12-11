import { HomeIcon, MapIcon, ScanIcon, UserIcon, ListIcon } from './Icons';

export type Tab = 'home' | 'ride' | 'scan' | 'requests' | 'account' | 'settings' | 'admin';

const TABS = [
  { id: 'home' as const, label: 'Home', Icon: HomeIcon },
  { id: 'ride' as const, label: 'Ride', Icon: MapIcon },
  { id: 'scan' as const, label: 'Scan', Icon: ScanIcon },
  { id: 'requests' as const, label: 'Requests', Icon: ListIcon },
  { id: 'account' as const, label: 'Account', Icon: UserIcon },
];

export function BottomNav({ tab, onChange }: { tab: Tab; onChange: (t: Tab) => void }) {
  return (
    <nav className="bottom-nav" aria-label="Main">
      {TABS.map(({ id, label, Icon }) => (
        <button key={id} type="button" className={tab === id ? 'on' : ''} onClick={() => onChange(id)} aria-current={tab === id ? 'page' : undefined}>
          <Icon size={21} />
          <span>{label}</span>
        </button>
      ))}
    </nav>
  );
}
