/** Mostrar y leer códigos QR, sin servicios externos. */
import { useEffect, useMemo, useRef, useState } from 'react';
import { encode } from 'uqr';
import jsQR from 'jsqr';

export function QrCode({ text, label, ecc = 'M' }: { text: string; label: string; ecc?: 'L' | 'M' }) {
  const { size, path } = useMemo(() => {
    const qr = encode(text, { ecc, border: 4 });
    let d = '';
    qr.data.forEach((row, y) => row.forEach((dark, x) => dark && (d += `M${x} ${y}h1v1h-1z`)));
    return { size: qr.size, path: d };
  }, [text, ecc]);
  return (
    <svg className="qr" viewBox={`0 0 ${size} ${size}`} role="img" aria-label={label} shapeRendering="crispEdges">
      <rect width={size} height={size} fill="#fff" />
      <path d={path} fill="#000" />
    </svg>
  );
}

interface Detector {
  detect(source: CanvasImageSource): Promise<{ rawValue: string }[]>;
}

/** Lee QR con la cámara trasera. Usa BarcodeDetector si existe; si no, jsQR sobre cada cuadro de video. */
export function QrScanner({ onCode, paused }: { onCode: (text: string) => void; paused?: boolean }) {
  const video = useRef<HTMLVideoElement>(null);
  const [error, setError] = useState<string | null>(null);
  const [manual, setManual] = useState('');
  const cb = useRef(onCode);
  useEffect(() => {
    cb.current = onCode;
  }, [onCode]);

  useEffect(() => {
    if (paused) return;
    let stream: MediaStream | null = null;
    let raf = 0;
    let stopped = false;
    const canvas = document.createElement('canvas');
    const ctx = canvas.getContext('2d', { willReadFrequently: true });
    const BD = (globalThis as unknown as { BarcodeDetector?: new (o: { formats: string[] }) => Detector }).BarcodeDetector;
    const detector = BD ? new BD({ formats: ['qr_code'] }) : null;

    const tick = async () => {
      if (stopped) return;
      const v = video.current;
      if (v && v.readyState >= 2) {
        try {
          if (detector) {
            for (const r of await detector.detect(v)) cb.current(r.rawValue);
          } else if (ctx) {
            canvas.width = v.videoWidth;
            canvas.height = v.videoHeight;
            ctx.drawImage(v, 0, 0);
            const img = ctx.getImageData(0, 0, canvas.width, canvas.height);
            const r = jsQR(img.data, img.width, img.height, { inversionAttempts: 'dontInvert' });
            if (r) cb.current(r.data);
          }
        } catch {
          // cuadro ilegible: seguir
        }
      }
      raf = requestAnimationFrame(() => void tick());
    };

    navigator.mediaDevices
      ?.getUserMedia({ video: { facingMode: 'environment', width: { ideal: 1280 } }, audio: false })
      .then((s) => {
        if (stopped) return s.getTracks().forEach((t) => t.stop());
        stream = s;
        if (video.current) {
          video.current.srcObject = s;
          void video.current.play();
        }
        void tick();
      })
      .catch(() => setError('No se pudo usar la cámara. Podés pegar el código abajo.'));

    return () => {
      stopped = true;
      cancelAnimationFrame(raf);
      stream?.getTracks().forEach((t) => t.stop());
    };
  }, [paused]);

  return (
    <div className="scanner">
      {!error && <video ref={video} muted playsInline aria-label="Vista de la cámara" />}
      {error && <p className="warning">{error}</p>}
      <details className="more">
        <summary>No tengo cámara: pegar el código</summary>
        <label htmlFor="manual-code">Código</label>
        <textarea id="manual-code" value={manual} onChange={(e) => setManual(e.target.value)} rows={3} />
        <button
          className="secondary"
          onClick={() => {
            manual.split(/\s*\n\s*/).filter(Boolean).forEach((l) => cb.current(l));
            setManual('');
          }}
        >
          Usar este código
        </button>
      </details>
    </div>
  );
}

/** Muestra los cuadros en bucle. */
export function AnimatedQr({ frames, intervalMs = 250 }: { frames: string[]; intervalMs?: number }) {
  const [i, setI] = useState(0);
  useEffect(() => {
    const t = setInterval(() => setI((x) => (x + 1) % frames.length), intervalMs);
    return () => clearInterval(t);
  }, [frames.length, intervalMs]);
  return (
    <>
      <QrCode text={frames[i]!} label={`Código ${i + 1} de ${frames.length}`} />
      <p className="hint" aria-live="off">
        Cuadro {i + 1} de {frames.length}
      </p>
      <textarea className="sr-copy" readOnly value={frames.join('\n')} aria-label="Todos los cuadros como texto" data-testid="frames-text" />
    </>
  );
}
