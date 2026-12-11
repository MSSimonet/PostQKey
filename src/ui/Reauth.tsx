import { useState } from 'react';
import { wipe } from '../crypto/bytes';
import { evaluatePrf } from '../vault/fido';
import { type UnlockedVault, fidoKeys, parseKeyfile } from '../vault/vault';
import { ErrorBox, Field, Screen } from './kit';

/**
 * Antes de sacar datos de la bóveda (copia, paquete para otra persona, otro dispositivo) se vuelve a pedir
 * la frase o la llave. Así, alguien que encuentra la bóveda abierta un minuto no puede llevársela entera.
 */
export function Reauth({ vault, action, onOk, onCancel }: { vault: UnlockedVault; action: string; onOk: () => void; onCancel: () => void }) {
  const file = vault.toFile();
  const needsKeyfile = file.slots.some((s) => s.kind === 'passphrase+keyfile');
  const keys = fidoKeys(file);
  const [phrase, setPhrase] = useState('');
  const [keyfile, setKeyfile] = useState<Uint8Array | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function check(fn: () => Promise<boolean>) {
    setBusy(true);
    setError(null);
    try {
      if (await fn()) onOk();
      else setError('No coincide. Probá de nuevo.');
    } catch (e) {
      setError(e instanceof Error && e.name === 'NotAllowedError' ? 'Se canceló o pasó el tiempo.' : e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(false);
    }
  }

  return (
    <Screen
      title="Confirmá que sos vos"
      onBack={onCancel}
      help={<p>Para {action} te pedimos de nuevo tu frase{keys.length > 0 ? ' o tu llave' : ''}. Así nadie puede llevarse tus contraseñas si deja la bóveda abierta un momento.</p>}
    >
      <p>Para {action}, escribí tu frase{needsKeyfile ? ' y elegí el archivo del pendrive' : ''}.</p>
      {keys.length > 0 && (
        <button
          className="primary big-key"
          disabled={busy}
          onClick={() =>
            check(async () => {
              const { credentialId, prfOutput } = await evaluatePrf(keys);
              const slot = keys.find((k) => k.credentialId === credentialId);
              try {
                return !!slot && (await vault.verifyCredentials({ kind: 'fido2-prf', prfOutput }, slot.slotId));
              } finally {
                wipe(prfOutput);
              }
            })
          }
        >
          {busy ? 'Tocá tu llave…' : 'Confirmar con mi llave'}
        </button>
      )}
      <Field label="Tu frase secreta" value={phrase} onChange={setPhrase} type="password" autoComplete="off" />
      {needsKeyfile && (
        <div className="field">
          <label htmlFor="reauth-keyfile">Archivo de llave del pendrive</label>
          <input
            id="reauth-keyfile"
            type="file"
            onChange={async (e) => {
              setError(null);
              const f = e.target.files?.[0];
              if (!f) return;
              try {
                setKeyfile(parseKeyfile(await f.text()));
              } catch (err) {
                setKeyfile(null);
                setError(err instanceof Error ? err.message : String(err));
              }
            }}
          />
        </div>
      )}
      <ErrorBox message={error} />
      <button
        className={keys.length > 0 ? 'secondary' : 'primary'}
        disabled={busy || !phrase || (needsKeyfile && !keyfile)}
        onClick={() =>
          check(() =>
            vault.verifyCredentials(
              needsKeyfile ? { kind: 'passphrase+keyfile', passphrase: phrase, keyfile: keyfile! } : { kind: 'passphrase', passphrase: phrase },
            ),
          )
        }
      >
        {busy ? 'Comprobando…' : 'Confirmar'}
      </button>
    </Screen>
  );
}
