import { useCallback, useMemo, useRef, useState } from 'react';
import { Receiver, createTransfer, newOffer, type Outgoing } from '../vault/transfer';
import type { VaultFile } from '../vault/types';
import type { UnlockedVault } from '../vault/vault';
import { ErrorBox, Progress, Screen } from './kit';
import { AnimatedQr, QrCode, QrScanner } from './qr';

const help = (
  <>
    <p>Necesitás los dos dispositivos juntos. En el nuevo elegís "Traer mi bóveda". En el que ya la tiene abierta, "Pasar a otro dispositivo".</p>
    <p>Primero el que ya tiene la bóveda escanea el código del nuevo. Después el nuevo escanea los códigos que van cambiando. Al final las dos pantallas muestran 4 palabras: tienen que ser iguales.</p>
  </>
);

/** En el dispositivo que ya tiene la bóveda abierta. */
export function SendToDevice({ vault, onBack }: { vault: UnlockedVault; onBack: () => void }) {
  const [out, setOut] = useState<Outgoing | null>(null);
  const [error, setError] = useState<string | null>(null);
  const onCode = useCallback(
    (text: string) => {
      if (out) return;
      try {
        // La copia ya guardada y firmada: firmar acá subía el contador sin guardar y dejaba dos archivos distintos con el mismo número.
        setOut(createTransfer(text, vault.toFile()));
        setError(null);
      } catch (e) {
        setError(e instanceof Error ? e.message : String(e));
      }
    },
    [out, vault],
  );

  return (
    <Screen title="Pasar a otro dispositivo" onBack={onBack} help={help}>
      {!out ? (
        <>
          <p>1. En el dispositivo nuevo tocá "Traer mi bóveda desde otro dispositivo" y apuntá esta cámara a su código.</p>
          <QrScanner onCode={onCode} />
        </>
      ) : (
        <>
          <p>2. Ahora el dispositivo nuevo tiene que leer estos códigos. Van cambiando solos; dejalo apuntando hasta que termine.</p>
          <AnimatedQr frames={out.frames} />
          <p>Al terminar, las dos pantallas tienen que mostrar estas palabras:</p>
          <p className="phrase" data-testid="send-words">{out.words}</p>
          <button className="primary" onClick={onBack}>
            Listo
          </button>
        </>
      )}
      <ErrorBox message={error} />
    </Screen>
  );
}

/** En el dispositivo nuevo. */
export function ReceiveFromDevice({ onReceived, onBack }: { onReceived: (f: VaultFile) => Promise<void>; onBack: () => void }) {
  const offer = useMemo(() => newOffer(), []);
  const rx = useRef(new Receiver(offer));
  const [step, setStep] = useState<'show' | 'scan' | 'check'>('show');
  const [progress, setProgress] = useState({ got: 0, total: 0 });
  const [result, setResult] = useState<{ file: VaultFile; words: string } | null>(null);
  const [error, setError] = useState<string | null>(null);

  const onCode = useCallback((text: string) => {
    const r = rx.current;
    if (!r.add(text)) return;
    setProgress({ got: r.received, total: r.total });
    if (r.complete) {
      try {
        setResult(r.finish());
        setStep('check');
      } catch (e) {
        setError(e instanceof Error ? e.message : String(e));
      }
    }
  }, []);

  return (
    <Screen title="Traer mi bóveda desde otro dispositivo" onBack={onBack} help={help}>
      {step === 'show' && (
        <>
          <p>1. En el dispositivo que ya tiene tu bóveda, abrila y tocá "Pasar a otro dispositivo". Después apuntá su cámara a este código.</p>
          <QrCode text={offer.text} label="Código para el otro dispositivo" ecc="L" />
          <details className="more">
            <summary>Ver el código como texto</summary>
            <textarea readOnly value={offer.text} rows={4} aria-label="Código como texto" data-testid="offer-text" />
          </details>
          <button className="primary" onClick={() => setStep('scan')}>
            Ya lo escaneó, seguir
          </button>
        </>
      )}
      {step === 'scan' && (
        <>
          <p>2. Apuntá esta cámara a los códigos que van cambiando en el otro dispositivo.</p>
          {progress.total > 0 && <Progress current={progress.got} total={progress.total} label={`${progress.got} de ${progress.total} partes`} />}
          <QrScanner onCode={onCode} />
        </>
      )}
      {step === 'check' && result && (
        <>
          <p>3. Fijate que el otro dispositivo muestre exactamente estas palabras:</p>
          <p className="phrase" data-testid="receive-words">{result.words}</p>
          <button
            className="primary"
            onClick={() => onReceived(result.file).catch((e: unknown) => setError(e instanceof Error ? e.message : String(e)))}
          >
            Coinciden, guardar
          </button>
          <button className="link danger" onClick={onBack}>
            No coinciden, cancelar
          </button>
        </>
      )}
      <ErrorBox message={error} />
    </Screen>
  );
}
