import { useEffect, useState } from 'react';
import { qrSvg } from '../lib/qr';

interface Props {
  value: string;
  caption?: string;
  size?: number;
}

export function QrPanel({ value, caption, size = 240 }: Props) {
  const [svg, setSvg] = useState<string>('');
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let alive = true;
    qrSvg(value, size)
      .then((s) => alive && setSvg(s))
      .catch((e) => alive && setError(e instanceof Error ? e.message : 'QR error'));
    return () => {
      alive = false;
    };
  }, [value, size]);

  return (
    <div className="qr-panel">
      {error ? (
        <p className="hint error">{error}</p>
      ) : (
        <div className="qr-svg" dangerouslySetInnerHTML={{ __html: svg }} role="img" aria-label="QR code" />
      )}
      {caption && <p className="hint">{caption}</p>}
    </div>
  );
}
