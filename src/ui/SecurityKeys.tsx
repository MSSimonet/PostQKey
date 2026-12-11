import { useEffect, useState } from 'react';
import { toBase64, wipe } from '../crypto/bytes';
import { type PrfSupport, prfSupport, registerSecurityKey } from '../vault/fido';
import type { UnlockedVault } from '../vault/vault';
import { ErrorBox, Field, Screen } from './kit';

const KIND_LABEL = {
  'passphrase+keyfile': 'Frase + pendrive',
  passphrase: 'Solo frase',
  recovery: 'Kit de emergencia',
  'fido2-prf': 'Llave de seguridad',
} as const;

export function SecurityKeys({ vault, onChanged, onBack, onRekey }: { vault: UnlockedVault; onChanged: () => Promise<void>; onBack: () => void; onRekey: () => void }) {
  const [support, setSupport] = useState<PrfSupport>('unknown');
  const [label, setLabel] = useState('Mi llave');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [done, setDone] = useState<string | null>(null);
  const [confirm, setConfirm] = useState<string | null>(null);
  useEffect(() => {
    void prfSupport().then(setSupport);
  }, []);
  const keys = vault.slots.filter((s) => s.kind === 'fido2-prf');

  return (
    <Screen
      title="Formas de abrir la bóveda"
      onBack={onBack}
      help={
        <>
          <p>Una llave de seguridad (por ejemplo una YubiKey) es un aparatito USB. Con ella abrís la bóveda tocándola, sin escribir la frase.</p>
          <p>Conviene registrar dos llaves y guardar una en otro lugar, por si perdés la primera. La frase y el kit de emergencia siguen funcionando.</p>
        </>
      }
    >
      <ul className="entries">
        {vault.slots.map((s) => (
          <li key={s.id} className="slot">
            <span>
              <b>{s.kind === 'fido2-prf' ? s.label : KIND_LABEL[s.kind]}</b>
              <br />
              <span className="hint">
                {s.kind === 'fido2-prf' ? 'Llave de seguridad · ' : ''}desde {new Date(s.createdAt).toLocaleDateString('es-AR')}
              </span>
            </span>
            {s.kind === 'fido2-prf' &&
              (confirm === s.id ? (
                <button
                  className="danger-button"
                  onClick={async () => {
                    vault.removeSlot(s.id);
                    await onChanged();
                    setConfirm(null);
                  }}
                >
                  Sí, quitar
                </button>
              ) : (
                <button className="link danger" onClick={() => setConfirm(s.id)}>
                  Quitar
                </button>
              ))}
          </li>
        ))}
      </ul>

      <h2>{keys.length === 0 ? 'Agregar una llave de seguridad' : 'Agregar otra llave (de respaldo)'}</h2>
      {support === 'no' ? (
        <p className="warning">Este navegador no permite usar llaves para cifrar. Probá con Chrome, Edge o Safari actualizados.</p>
      ) : (
        <>
          <Field label="Nombre de la llave" value={label} onChange={setLabel} hint="Para reconocerla después, por ejemplo: YubiKey azul." />
          <button
            className="primary"
            disabled={busy || !label.trim()}
            onClick={async () => {
              setBusy(true);
              setError(null);
              setDone(null);
              try {
                const key = await registerSecurityKey(vault.id, label.trim());
                await vault.addSlot({ kind: 'fido2-prf', prfOutput: key.prfOutput }, label.trim(), {
                  credentialId: key.credentialId,
                  salt: toBase64(key.salt),
                });
                wipe(key.prfOutput);
                await onChanged();
                setDone(`Listo: "${label.trim()}" ya abre tu bóveda.`);
                setLabel('Llave de respaldo');
              } catch (e) {
                setError(e instanceof Error && e.name === 'NotAllowedError' ? 'Se canceló o pasó el tiempo. Probá de nuevo y tocá la llave cuando parpadee.' : e instanceof Error ? e.message : String(e));
              } finally {
                setBusy(false);
              }
            }}
          >
            {busy ? 'Tocá tu llave cuando parpadee…' : 'Conectar y registrar llave'}
          </button>
          {done && <p className="ok-banner">{done}</p>}
        </>
      )}
      <ErrorBox message={error} />
      <h2>Si perdiste una llave, el pendrive o el kit</h2>
      <p>Quitar una forma de abrir no alcanza si alguien tiene una copia vieja del archivo. "Recifrar todo" cambia la clave interna de la bóveda, te da un kit de emergencia nuevo y quita las llaves (después las volvés a registrar).</p>
      <button className="secondary" onClick={onRekey}>
        Recifrar todo
      </button>
    </Screen>
  );
}
