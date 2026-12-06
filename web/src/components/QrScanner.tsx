import { useEffect, useRef, useState } from 'react';
import jsQR from 'jsqr';

interface Props {
  onResult: (text: string) => void;
  /** Stop after first successful scan. Default true. */
  once?: boolean;
}

/**
 * Camera QR scanner using getUserMedia + jsQR (no external service).
 * Requires a secure context (https on github.io) + camera permission.
 */
export function QrScanner({ onResult, once = true }: Props) {
  const videoRef = useRef<HTMLVideoElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const [error, setError] = useState<string | null>(null);
  const [active, setActive] = useState(true);
  const doneRef = useRef(false);
  const streamRef = useRef<MediaStream | null>(null);

  useEffect(() => {
    let raf = 0;
    let cancelled = false;

    async function start() {
      try {
        if (!navigator.mediaDevices?.getUserMedia) {
          setError('Camera not available on this device/browser.');
          return;
        }
        const stream = await navigator.mediaDevices.getUserMedia({
          video: { facingMode: 'environment' },
          audio: false,
        });
        streamRef.current = stream;
        const video = videoRef.current;
        if (!video) return;
        video.srcObject = stream;
        await video.play().catch(() => {});

        const canvas = canvasRef.current ?? document.createElement('canvas');
        const ctx = canvas.getContext('2d', { willReadFrequently: true });
        if (!ctx) {
          setError('Canvas unavailable.');
          return;
        }

        const tick = () => {
          if (cancelled) return;
          if (video.readyState >= 2 && video.videoWidth > 0) {
            canvas.width = video.videoWidth;
            canvas.height = video.videoHeight;
            ctx.drawImage(video, 0, 0, canvas.width, canvas.height);
            const img = ctx.getImageData(0, 0, canvas.width, canvas.height);
            const code = jsQR(img.data, img.width, img.height, { inversionAttempts: 'attemptBoth' });
            if (code?.data && !doneRef.current) {
              if (once) doneRef.current = true;
              onResult(code.data);
              if (once) {
                streamRef.current?.getTracks().forEach((t) => t.stop());
                setActive(false);
              }
            }
          }
          raf = requestAnimationFrame(tick);
        };
        raf = requestAnimationFrame(tick);
      } catch (err) {
        setError(
          err instanceof Error
            ? `Camera error: ${err.message}. You can paste the link instead.`
            : 'Camera error. You can paste the link instead.',
        );
      }
    }

    void start();
    return () => {
      cancelled = true;
      cancelAnimationFrame(raf);
      streamRef.current?.getTracks().forEach((t) => t.stop());
    };
  }, [onResult, once]);

  return (
    <div className="qr-scanner">
      {error ? (
        <p className="hint error">{error}</p>
      ) : (
        <>
          <div className="qr-video-wrap">
            <video ref={videoRef} playsInline muted className="qr-video" />
            <div className="qr-frame" aria-hidden="true" />
          </div>
          {active && <p className="hint">Point the camera at the passenger's QR code…</p>}
        </>
      )}
      <canvas ref={canvasRef} style={{ display: 'none' }} />
    </div>
  );
}
