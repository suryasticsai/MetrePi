/** Inline SVG icon set (no emoji, no extra dependency). */
import type { ReactNode } from 'react';

interface Props { size?: number; className?: string }

function Svg({ size = 20, className, children }: Props & { children: ReactNode }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={1.8} strokeLinecap="round" strokeLinejoin="round" className={className} aria-hidden="true">
      {children}
    </svg>
  );
}

export const HomeIcon = (p: Props) => <Svg {...p}><path d="M3 10.5 12 3l9 7.5" /><path d="M5 9.5V21h14V9.5" /><path d="M9 21v-6h6v6" /></Svg>;
export const MapIcon = (p: Props) => <Svg {...p}><path d="m3 6 6-3 6 3 6-3v15l-6 3-6-3-6 3Z" /><path d="M9 3v15M15 6v15" /></Svg>;
export const ScanIcon = (p: Props) => <Svg {...p}><path d="M4 8V5a1 1 0 0 1 1-1h3M16 4h3a1 1 0 0 1 1 1v3M20 16v3a1 1 0 0 1-1 1h-3M8 20H5a1 1 0 0 1-1-1v-3" /><path d="M4 12h16" /></Svg>;
export const UserIcon = (p: Props) => <Svg {...p}><circle cx="12" cy="8" r="4" /><path d="M4 21c0-4 4-6 8-6s8 2 8 6" /></Svg>;
export const CarIcon = (p: Props) => <Svg {...p}><path d="M5 17h14M6 17l1.5-6h9L18 17" /><path d="M4 17v2h3v-2M17 17v2h3v-2" /><circle cx="8" cy="17" r="1.5" /><circle cx="16" cy="17" r="1.5" /><path d="M7 11 9 6h6l2 5" /></Svg>;
export const StarIcon = (p: Props & { filled?: boolean }) => (
  <svg width={p.size ?? 20} height={p.size ?? 20} viewBox="0 0 24 24" fill={p.filled ? 'currentColor' : 'none'} stroke="currentColor" strokeWidth={1.6} strokeLinejoin="round" className={p.className} aria-hidden="true">
    <path d="m12 3 2.7 5.6 6.1.9-4.4 4.3 1 6.1L12 17l-5.4 2.9 1-6.1L3.2 9.5l6.1-.9Z" />
  </svg>
);
export const SendIcon = (p: Props) => <Svg {...p}><path d="M22 2 11 13" /><path d="M22 2 15 22l-4-9-9-4Z" /></Svg>;
export const ShieldIcon = (p: Props) => <Svg {...p}><path d="M12 3 5 6v6c0 4 3 7 7 9 4-2 7-5 7-9V6Z" /><path d="m9 12 2 2 4-4" /></Svg>;
export const CameraIcon = (p: Props) => <Svg {...p}><path d="M4 8h3l2-3h6l2 3h3a1 1 0 0 1 1 1v9a1 1 0 0 1-1 1H4a1 1 0 0 1-1-1V9a1 1 0 0 1 1-1Z" /><circle cx="12" cy="13" r="3.5" /></Svg>;
export const PlusIcon = (p: Props) => <Svg {...p}><path d="M12 5v14M5 12h14" /></Svg>;
export const CheckIcon = (p: Props) => <Svg {...p}><path d="m4 12 5 5L20 6" /></Svg>;
export const XIcon = (p: Props) => <Svg {...p}><path d="M6 6l12 12M18 6 6 18" /></Svg>;
export const LockIcon = (p: Props) => <Svg {...p}><rect x="5" y="10" width="14" height="11" rx="2" /><path d="M8 10V7a4 4 0 0 1 8 0v3" /></Svg>;
export const MailIcon = (p: Props) => <Svg {...p}><rect x="3" y="5" width="18" height="14" rx="2" /><path d="m3 7 9 6 9-6" /></Svg>;
export const PhoneIcon = (p: Props) => <Svg {...p}><path d="M5 4h4l2 5-3 2c1 3 3 5 6 6l2-3 5 2v4a2 2 0 0 1-2 2C10 22 2 14 2 6a2 2 0 0 1 2-2Z" /></Svg>;
export const AlertIcon = (p: Props) => <Svg {...p}><path d="M12 3 2 21h20Z" /><path d="M12 10v5M12 18h.01" /></Svg>;
export const ClockIcon = (p: Props) => <Svg {...p}><circle cx="12" cy="12" r="9" /><path d="M12 7v5l3 2" /></Svg>;
export const PinIcon = (p: Props) => <Svg {...p}><path d="M12 21s7-6 7-12a7 7 0 1 0-14 0c0 6 7 12 7 12Z" /><circle cx="12" cy="9" r="2.5" /></Svg>;
export const RouteIcon = (p: Props) => <Svg {...p}><circle cx="6" cy="18" r="2.5" /><circle cx="18" cy="6" r="2.5" /><path d="M8 16c3-2 2-6 5-8s3-2 5-2" /></Svg>;

export const SunIcon = (p: Props) => <Svg {...p}><circle cx="12" cy="12" r="4" /><path d="M12 2v2M12 20v2M4.9 4.9l1.4 1.4M17.7 17.7l1.4 1.4M2 12h2M20 12h2M4.9 19.1l1.4-1.4M17.7 6.3l1.4-1.4" /></Svg>;
export const MoonIcon = (p: Props) => <Svg {...p}><path d="M21 12.8A9 9 0 1 1 11.2 3 7 7 0 0 0 21 12.8Z" /></Svg>;
export const RefreshIcon = (p: Props) => <Svg {...p}><path d="M21 12a9 9 0 1 1-2.6-6.3" /><path d="M21 3v6h-6" /></Svg>;
export const BellIcon = (p: Props) => <Svg {...p}><path d="M18 8a6 6 0 1 0-12 0c0 7-3 8-3 8h18s-3-1-3-8" /><path d="M13.7 21a2 2 0 0 1-3.4 0" /></Svg>;
export const SettingsIcon = (p: Props) => <Svg {...p}><circle cx="12" cy="12" r="3" /><path d="M19.4 15a1.7 1.7 0 0 0 .34 1.87l.06.06a2 2 0 1 1-2.83 2.83l-.06-.06A1.7 1.7 0 0 0 15 19.36a1.7 1.7 0 0 0-1 1.51V21a2 2 0 1 1-4 0v-.09A1.7 1.7 0 0 0 9 19.36a1.7 1.7 0 0 0-1.87-.34l-.06.06a2 2 0 1 1-2.83-2.83l.06-.06A1.7 1.7 0 0 0 4.64 15a1.7 1.7 0 0 0-1.51-1H3a2 2 0 1 1 0-4h.09A1.7 1.7 0 0 0 4.64 9a1.7 1.7 0 0 0-.34-1.87l-.06-.06a2 2 0 1 1 2.83-2.83l.06.06A1.7 1.7 0 0 0 9 4.64a1.7 1.7 0 0 0 1-1.51V3a2 2 0 1 1 4 0v.09c0 .68.4 1.3 1 1.51.6.22 1.3.1 1.87-.34l.06-.06a2 2 0 1 1 2.83 2.83l-.06.06A1.7 1.7 0 0 0 19.36 9c.22.6.84 1 1.51 1H21a2 2 0 1 1 0 4h-.09c-.68 0-1.3.4-1.51 1Z" /></Svg>;
export const LogoutIcon = (p: Props) => <Svg {...p}><path d="M9 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h4" /><path d="m16 17 5-5-5-5M21 12H9" /></Svg>;
export const WalletIcon = (p: Props) => <Svg {...p}><path d="M3 7a2 2 0 0 1 2-2h14a1 1 0 0 1 1 1v10a1 1 0 0 1-1 1H5a2 2 0 0 1-2-2Z" /><path d="M16 13h4" /></Svg>;
export const InfoIcon = (p: Props) => <Svg {...p}><circle cx="12" cy="12" r="9" /><path d="M12 16v-5M12 8h.01" /></Svg>;
export const ChevronRightIcon = (p: Props) => <Svg {...p}><path d="m9 6 6 6-6 6" /></Svg>;
export const ArrowUpIcon = (p: Props) => <Svg {...p}><path d="M12 19V5M5 12l7-7 7 7" /></Svg>;
export const ListIcon = (p: Props) => <Svg {...p}><path d="M8 6h13M8 12h13M8 18h13M3 6h.01M3 12h.01M3 18h.01" /></Svg>;
export const UsersIcon = (p: Props) => <Svg {...p}><circle cx="9" cy="8" r="3.5" /><path d="M2.5 20c.8-3.2 3.4-5 6.5-5s5.7 1.8 6.5 5" /><path d="M16 5.2a3.5 3.5 0 0 1 0 5.9M21.5 20c-.5-2.2-1.9-3.8-3.9-4.5" /></Svg>;
export const TruckIcon = (p: Props) => <Svg {...p}><path d="M2 6h12v10H2zM14 9h4l3 3v4h-7" /><circle cx="7" cy="18" r="1.8" /><circle cx="17" cy="18" r="1.8" /></Svg>;
export const BikeIcon = (p: Props) => <Svg {...p}><circle cx="5.5" cy="17" r="3.5" /><circle cx="18.5" cy="17" r="3.5" /><path d="m5.5 17 4-7h4l5 7M9.5 10h5l2 4" /></Svg>;
export const BusIcon = (p: Props) => <Svg {...p}><rect x="3" y="7" width="18" height="12" rx="2" /><path d="M3 10h2v3H3zM21 10h2v3h-2z" /><circle cx="6" cy="21" r="1.5" /><circle cx="18" cy="21" r="1.5" /></Svg>;
export const BusStopIcon = (p: Props) => <Svg {...p}><path d="M12 3L1 12h22L12 3z" /><circle cx="12" cy="12" r="2" /></Svg>;
export const TrainIcon = (p: Props) => <Svg {...p}><rect x="5" y="3" width="14" height="14" rx="3" /><path d="M5 10h14M9 21l1.5-3M15 21l-1.5-3" /><circle cx="9" cy="13" r=".8" /><circle cx="15" cy="13" r=".8" /></Svg>;
export const BrainIcon = (p: Props) => <Svg {...p}><path d="M12 5a3 3 0 0 0-5.6-1.5A3 3 0 0 0 4 9a3 3 0 0 0 1 5.5A3 3 0 0 0 9 19a3 3 0 0 0 3-2.5Z" /><path d="M12 5a3 3 0 0 1 5.6-1.5A3 3 0 0 1 20 9a3 3 0 0 1-1 5.5A3 3 0 0 1 15 19a3 3 0 0 1-3-2.5Z" /><path d="M12 5v11.5" /></Svg>;
export const SparkIcon = (p: Props) => <Svg {...p}><path d="M11 3l1.7 4.8L17.5 9.5l-4.8 1.7L11 16l-1.7-4.8L4.5 9.5l4.8-1.7Z" /><path d="M18 14l.9 2.1 2.1.9-2.1.9L18 20l-.9-2.1-2.1-.9 2.1-.9Z" /></Svg>;
export const RadarIcon = (p: Props) => <Svg {...p}><circle cx="12" cy="12" r="2" /><path d="M12 12 18 6" /><circle cx="12" cy="12" r="6.5" /><circle cx="12" cy="12" r="10" /></Svg>;
export const LocateIcon = (p: Props) => <Svg {...p}><circle cx="12" cy="12" r="3" /><path d="M12 2v3M12 19v3M2 12h3M19 12h3" /><circle cx="12" cy="12" r="7" /></Svg>;
export const SwapIcon = (p: Props) => <Svg {...p}><path d="M7 4v13M4 14l3 3 3-3M17 20V7M14 10l3-3 3 3" /></Svg>;
export const ExpandIcon = (p: Props) => <Svg {...p}><path d="M9 4H4v5M15 4h5v5M9 20H4v-5M15 20h5v-5" /></Svg>;
export const CompressIcon = (p: Props) => <Svg {...p}><path d="M4 9h5V4M20 9h-5V4M4 15h5v5M20 15h-5v5" /></Svg>;
export const CopyIcon = (p: Props) => <Svg {...p}><rect x="9" y="9" width="12" height="12" rx="2" /><path d="M5 15H4a1 1 0 0 1-1-1V4a1 1 0 0 1 1-1h10a1 1 0 0 1 1 1v1" /></Svg>;
