import { useRef, useState } from 'react';
import { generatePassphrase, normalizePhrase } from '../crypto/words';
import { encodeShare, split } from '../crypto/shamir';
import { wipe } from '../crypto/bytes';
import { calibrateInWorker, argon2InWorker } from '../crypto/argon2-client';
import { createVault, newKeyfile, type UnlockedVault } from '../vault/vault';
import { ErrorBox, Field, Screen, download } from './kit';

type Step = 'phrase' | 'usb' | 'confirm' | 'working' | 'kit';
const TOTAL = 4;

export function Create({ onDone, onCancel }: { onDone: (v: UnlockedVault) => void; onCancel: () => void }) {
  const [step, setStep] = useState<Step>('phrase');
  const [phrase, setPhrase] = useState(() => generatePassphrase(6));
  /** Sin pendrive, la frase es lo único que protege la bóveda: pasa a 8 palabras (88 bits). */
  const [noUsb, setNoUsb] = useState(false);
  const words = noUsb ? 8 : 6;
  const [wrote, setWrote] = useState(false);
  const [keyfile, setKeyfile] = useState<ReturnType<typeof newKeyfile> | null>(null);
  const [vault, setVault] = useState<UnlockedVault | null>(null);
  const [kit, setKit] = useState<{ words: string; shares: string[] | null } | null>(null);
  const [typed, setTyped] = useState('');
  const [error, setError] = useState<string | null>(null);
  const kitEntropy = useRef<Uint8Array | null>(null);

  if (step === 'phrase') {
    return (
      <Screen
        title="Esta es tu frase secreta"
        step={{ current: 1, total: TOTAL }}
        onBack={
          noUsb
            ? () => {
                setNoUsb(false);
                setPhrase(generatePassphrase(6));
                setWrote(false);
                setStep('usb');
              }
            : onCancel
        }
        help={<p>La frase abre tu bóveda. La eligió la app al azar porque así es mucho más difícil de adivinar. Anotala en un papel, con letra clara, y guardalo en casa.</p>}
      >
        {noUsb && (
          <p className="warning">Como no vas a usar pendrive, tu frase tiene que ser más larga: ahora son 8 palabras. Anotá esta frase nueva.</p>
        )}
        <p className="phrase" aria-live="polite">{phrase}</p>
        <p>Anotala en papel ahora. Sin esta frase no se puede abrir la bóveda.</p>
        <button className="secondary" onClick={() => setPhrase(generatePassphrase(words))}>
          Darme otra frase
        </button>
        <label className="check">
          <input type="checkbox" checked={wrote} onChange={(e) => setWrote(e.target.checked)} />
          Ya la anoté en papel
        </label>
        <button className="primary" disabled={!wrote} onClick={() => setStep(noUsb ? 'confirm' : 'usb')}>
          Seguir
        </button>
      </Screen>
    );
  }

  if (step === 'usb') {
    return (
      <Screen
        title="Guardá la llave en tu pendrive"
        step={{ current: 2, total: TOTAL }}
        onBack={() => setStep('phrase')}
        help={
          <p>
            El pendrive funciona como la llave de una puerta: aunque alguien adivine tu frase, sin el pendrive no puede entrar. Conectalo, tocá el
            botón y elegí el pendrive como lugar para guardar el archivo <b>postqkey.key</b>.
          </p>
        }
      >
        <p>Conectá un pendrive y guardá en él el archivo de llave. Para abrir la bóveda vas a necesitar la frase y el pendrive.</p>
        <button
          className="primary"
          onClick={() => {
            const kf = keyfile ?? newKeyfile();
            setKeyfile(kf);
            download('postqkey.key', kf.text);
          }}
        >
          {keyfile ? 'Guardar de nuevo' : 'Guardar llave en el pendrive'}
        </button>
        {keyfile && (
          <button className="primary" onClick={() => setStep('confirm')}>
            Ya la guardé, seguir
          </button>
        )}
        <button
          className="link"
          onClick={() => {
            setKeyfile(null);
            setNoUsb(true);
            setPhrase(generatePassphrase(8));
            setWrote(false);
            setStep('phrase');
          }}
        >
          No tengo pendrive ahora (menos seguro)
        </button>
      </Screen>
    );
  }

  if (step === 'confirm' || step === 'working') {
    const ok = normalizePhrase(typed) === normalizePhrase(phrase);
    return (
      <Screen
        title="Escribí tu frase para confirmar"
        step={{ current: 3, total: TOTAL }}
        onBack={step === 'confirm' ? () => setStep(noUsb ? 'phrase' : 'usb') : undefined}
        help={<p>Escribí las {words} palabras que anotaste, separadas por un espacio. No importan las mayúsculas ni las tildes.</p>}
      >
        <Field label="Tu frase" value={typed} onChange={setTyped} autoComplete="off" />
        <ErrorBox message={error} />
        <button
          className="primary"
          disabled={!ok || step === 'working'}
          onClick={async () => {
            setStep('working');
            setError(null);
            try {
              const kdf = await calibrateInWorker(1000);
              const created = await createVault({ passphrase: phrase, keyfile: keyfile?.bytes, kdf, argon2: argon2InWorker });
              setVault(created.vault);
              setKit({ words: created.recoveryWords, shares: null });
              kitEntropy.current = created.recoveryEntropy;
              setStep('kit');
            } catch (e) {
              setError(e instanceof Error ? e.message : String(e));
              setStep('confirm');
            }
          }}
        >
          {step === 'working' ? 'Preparando tu bóveda…' : 'Crear mi bóveda'}
        </button>
      </Screen>
    );
  }

  // Muestra el kit una sola vez, después de crear la bóveda.
  return (
    <KitScreen
      kit={kit!}
      onSplit={() => {
        if (!kitEntropy.current) return;
        const shares = split(kitEntropy.current, 3, 2).map(encodeShare);
        setKit({ ...kit!, shares });
      }}
      onDone={() => {
        wipe(kitEntropy.current ?? undefined);
        kitEntropy.current = null;
        onDone(vault!);
      }}
    />
  );
}

export function KitScreen(props: { kit: { words: string; shares: string[] | null }; onSplit: () => void; onDone: () => void; inCreate?: boolean }) {
  const [saved, setSaved] = useState(false);
  const words = props.kit.words.split(' ');
  return (
    <Screen
      title="Tu kit de emergencia"
      step={props.inCreate === false ? undefined : { current: 4, total: TOTAL, label: 'Paso 4 de 4, el último' }}
      help={
        <p>
          Imprimí esta hoja o copiá las palabras a mano. Guardala lejos de la computadora. Si elegís repartirla, cada parte va a un lugar distinto:
          una para vos, una para alguien de confianza y una en otro lugar seguro.
        </p>
      }
    >
      <p>Este código abre la bóveda si perdés la frase o el pendrive. Se muestra una sola vez.</p>
      <ol className="words printable">
        {words.map((w, i) => (
          <li key={i}>{w}</li>
        ))}
      </ol>
      {props.kit.shares ? (
        <div className="printable">
          <p>
            <b>Repartido en 3 partes. Con 2 cualquiera se recupera la bóveda.</b>
          </p>
          {props.kit.shares.map((s, i) => (
            <p key={s} className="share">
              Parte {i + 1}: <code>{s}</code>
            </p>
          ))}
        </div>
      ) : (
        <button className="secondary" onClick={props.onSplit}>
          Repartir en 3 partes (para un contacto de confianza)
        </button>
      )}
      <button className="secondary" onClick={() => window.print()}>
        Imprimir
      </button>
      <label className="check">
        <input type="checkbox" checked={saved} onChange={(e) => setSaved(e.target.checked)} />
        Ya lo imprimí o lo anoté
      </label>
      <button className="primary" disabled={!saved} onClick={props.onDone}>
        Entrar a mi bóveda
      </button>
    </Screen>
  );
}
