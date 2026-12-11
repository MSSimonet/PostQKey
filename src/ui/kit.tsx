/** Piezas de interfaz compartidas: una pantalla, un botón principal, progreso y ayuda siempre a mano. */
import { type ReactNode, useEffect, useId, useRef, useState } from 'react';

export function Screen(props: {
  title: string;
  step?: { current: number; total: number; label?: string };
  help: ReactNode;
  children: ReactNode;
  onBack?: () => void;
}) {
  const [helpOpen, setHelpOpen] = useState(false);
  const heading = useRef<HTMLHeadingElement>(null);
  useEffect(() => heading.current?.focus(), [props.title]);
  return (
    <main className="screen">
      <header className="topbar">
        {props.onBack ? (
          <button className="link" onClick={props.onBack}>
            ← Volver
          </button>
        ) : (
          <span />
        )}
        <button className="help" onClick={() => setHelpOpen(true)} aria-haspopup="dialog">
          ? Ayuda
        </button>
      </header>
      {props.step && <Progress {...props.step} />}
      <h1 tabIndex={-1} ref={heading}>
        {props.title}
      </h1>
      {props.children}
      {helpOpen && (
        <Dialog title="Ayuda" onClose={() => setHelpOpen(false)}>
          {props.help}
          <p className="muted">Si seguís con dudas, pedile a alguien de confianza que mire la pantalla con vos. Nunca le digas tu frase a nadie.</p>
        </Dialog>
      )}
    </main>
  );
}

export function Progress({ current, total, label }: { current: number; total: number; label?: string }) {
  const id = useId();
  const text = label ?? `Paso ${current} de ${total}`;
  return (
    <div className="progress">
      <div className="progress-text" id={id}>{text}</div>
      <div className="progress-bar" role="progressbar" aria-labelledby={id} aria-valuemin={0} aria-valuemax={total} aria-valuenow={current} aria-valuetext={text}>
        <progress max={total} value={current} aria-hidden="true" />
      </div>
    </div>
  );
}

export function Dialog(props: { title: string; onClose: () => void; children: ReactNode }) {
  const ref = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    ref.current?.showModal();
  }, []);
  return (
    <dialog ref={ref} onClose={props.onClose} aria-label={props.title}>
      <h2>{props.title}</h2>
      {props.children}
      <button className="primary" onClick={() => ref.current?.close()}>
        Entendido
      </button>
    </dialog>
  );
}

export function Field(props: {
  label: string;
  value: string;
  onChange: (v: string) => void;
  type?: string;
  hint?: string;
  autoComplete?: string;
  multiline?: boolean;
}) {
  const id = useId();
  return (
    <div className="field">
      <label htmlFor={id}>{props.label}</label>
      {props.multiline ? (
        <textarea id={id} value={props.value} onChange={(e) => props.onChange(e.target.value)} rows={3} />
      ) : (
        <input
          id={id}
          type={props.type ?? 'text'}
          value={props.value}
          autoComplete={props.autoComplete ?? 'off'}
          autoCapitalize="none"
          spellCheck={false}
          onChange={(e) => props.onChange(e.target.value)}
        />
      )}
      {props.hint && <p className="hint">{props.hint}</p>}
    </div>
  );
}

export function ErrorBox({ message }: { message: string | null }) {
  if (!message) return null;
  return (
    <div className="error" role="alert">
      {message}
    </div>
  );
}

export function Light({ color, label }: { color: 'red' | 'yellow' | 'green'; label?: string }) {
  const text = { red: 'Cambiar ya', yellow: 'Conviene cambiar', green: 'Bien' }[color];
  return (
    <span className={`light light-${color}`}>
      <span className="dot" aria-hidden="true" />
      {label ?? text}
    </span>
  );
}

/** Descarga un archivo generado en el dispositivo, sin pasar por ningún servidor. */
export function download(name: string, text: string, type = 'text/plain') {
  const url = URL.createObjectURL(new Blob([text], { type }));
  const a = document.createElement('a');
  a.href = url;
  a.download = name;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

let copiedPending = false;

/** Al bloquear: si la app copió una clave y todavía no la borró, se intenta borrar ya (solo funciona con foco). */
export function clearCopiedSecret(): void {
  if (!copiedPending) return;
  copiedPending = false;
  navigator.clipboard?.writeText('').catch(() => undefined);
}

/** Copia y borra el portapapeles a los 30 segundos si sigue teniendo lo mismo. */
export async function copySecret(text: string): Promise<void> {
  await navigator.clipboard.writeText(text);
  copiedPending = true;
  setTimeout(async () => {
    copiedPending = false;
    try {
      if ((await navigator.clipboard.readText()) === text) await navigator.clipboard.writeText('');
    } catch {
      await navigator.clipboard.writeText('').catch(() => undefined);
    }
  }, 30_000);
}

/** Generador de contraseñas: 20 caracteres de un alfabeto sin ambigüedades (sin 0/O, 1/l/I). */
export function generatePassword(length = 20): string {
  const alphabet = 'ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz23456789!#$%&*+-=?@_';
  const out: string[] = [];
  const buf = new Uint32Array(1);
  const limit = Math.floor(2 ** 32 / alphabet.length) * alphabet.length;
  while (out.length < length) {
    crypto.getRandomValues(buf);
    if (buf[0]! < limit) out.push(alphabet[buf[0]! % alphabet.length]!);
  }
  return out.join('');
}
