interface Props {
  label: string;
  sub?: string;
}

/** Animated radar]: expanding rings + centre dot over the live map while searching. */
export function RadarOverlay({ label, sub }: Props) {
  return (
    <div className="radar-overlay" aria-live="polite">
      <div className="radar-rings" aria-hidden="true">
        <span /><span /><span />
        <span className="sweep" />
        <i />
      </div>
      <div className="radar-label">
        <b>{label}</b>
        {sub && <span>{sub}</span>}
      </div>
    </div>
  );
}
