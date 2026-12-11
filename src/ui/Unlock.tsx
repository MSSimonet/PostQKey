import { useState } from 'react';
import { argon2InWorker } from '../crypto/argon2-client';
import { combine, decodeShare } from '../crypto/shamir';
import { recoveryCodeToEntropy } from '../crypto/words';
import { type UnlockedVault, fidoKeys, parseKeyfile, unlockVault } from '../vault/vault';
import { evaluatePrf } from '../vault/fido';
import { wipe } from '../crypto/bytes';
import type { VaultFile } from '../vault/types';
import { lastSeenSeq } from '../vault/storage';
import { ErrorBox, Field, Screen, download } from './kit';

export function Unlock({ file, onOpen, onReset }: { file: VaultFile; onOpen: (v: UnlockedVault) => void; onReset: () => void }) {
  const needsKeyfile = file.slots.some((s) => s.kind === 'passphrase+keyfile');
  const keys = fidoKeys(file);
  const [mode, setMode] = useState<'normal' | 'recovery' | 'reset'>('normal');
  const [confirmText, setConfirmText] = useState('');
  const seq = file.seq ?? 0;
  const older = seq < lastSeenSeq(file.id);
  const copyInfo = (
    <>
      <p className="hint" data-testid="copy-info">
        Copia número {seq}
        {file.savedAt ? `, guardada el ${new Date(file.savedAt).toLocaleString('es-AR', { dateStyle: 'long', timeStyle: 'short' })}` : ''}.
      </p>
      {older && (
        <p className="warning" role="alert">
          Esta copia es más vieja que la última que abriste en este dispositivo. Puede faltarte lo que guardaste después.
        </p>
      )}
    </>
  );
  const [phrase, setPhrase] = useState('');
  const [keyfile, setKeyfile] = useState<Uint8Array | null>(null);
  const [recovery, setRecovery] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function run(fn: () => Promise<UnlockedVault>) {
    setBusy(true);
    setError(null);
    try {
      onOpen(await fn());
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(false);
    }
  }

  if (mode === 'reset') {
    // Borrar es irreversible: si es la única copia, se pierden todas las contraseñas. Antes era un solo toque.
    return (
      <Screen
        title="Borrar la bóveda de este dispositivo"
        onBack={() => setMode('normal')}
        help={<p>Esto borra la bóveda guardada en este dispositivo. Si no tenés otra copia, tus contraseñas se pierden para siempre. Antes de borrar, descargá una copia cifrada.</p>}
      >
        <p className="warning">Si esta es tu única copia, vas a perder todas tus contraseñas. No hay forma de recuperarlas.</p>
        <button
          className="primary"
          onClick={() => download(`postqkey-${new Date().toISOString().slice(0, 10)}.json`, JSON.stringify(file, null, 2), 'application/json')}
        >
          Descargar una copia cifrada primero
        </button>
        <Field label='Para borrar, escribí BORRAR' value={confirmText} onChange={setConfirmText} autoComplete="off" />
        <button className="danger-button" disabled={confirmText.trim().toUpperCase() !== 'BORRAR'} onClick={onReset}>
          Borrar la bóveda de este dispositivo
        </button>
      </Screen>
    );
  }

  if (mode === 'recovery') {
    return (
      <Screen
        title="Entrar con el kit de emergencia"
        onBack={() => setMode('normal')}
        help={<p>Escribí las 24 palabras del kit, separadas por espacios. Si lo repartiste en partes, pegá 2 partes, una por renglón.</p>}
      >
        <Field label="Las 24 palabras, o 2 partes (una por renglón)" value={recovery} onChange={setRecovery} multiline />
        <ErrorBox message={error} />
        <button
          className="primary"
          disabled={busy || !recovery.trim()}
          onClick={() =>
            run(async () => {
              const lines = recovery.trim().split(/\n+/).filter(Boolean);
              const entropy = lines.length >= 2 && lines.every((l) => l.trim().toUpperCase().startsWith('PQK1-'))
                ? combine(lines.map(decodeShare))
                : recoveryCodeToEntropy(recovery);
              return unlockVault(file, { kind: 'recovery', entropy }, argon2InWorker);
            })
          }
        >
          {busy ? 'Abriendo…' : 'Abrir mi bóveda'}
        </button>
      </Screen>
    );
  }

  return (
    <Screen
      title="Abrir mi bóveda"
      help={
        <p>
          {keys.length > 0 ? 'Conectá tu llave de seguridad y tocá "Abrir con mi llave". También podés usar tu frase. ' : ''}Escribí tu frase{needsKeyfile ? ', conectá el pendrive y elegí el archivo postqkey.key' : ''}. Si perdiste algo, usá el kit
          de emergencia.
        </p>
      }
    >
      {copyInfo}
      {keys.length > 0 && (
        <>
          <button
            className="primary big-key"
            disabled={busy}
            onClick={() =>
              run(async () => {
                try {
                  const { credentialId, prfOutput } = await evaluatePrf(keys);
                  const slot = keys.find((k) => k.credentialId === credentialId);
                  if (!slot) throw new Error('Esa llave no está registrada en esta bóveda.');
                  try {
                    return await unlockVault(file, { kind: 'fido2-prf', prfOutput }, argon2InWorker, slot.slotId);
                  } finally {
                    wipe(prfOutput);
                  }
                } catch (e) {
                  if (e instanceof Error && e.name === 'NotAllowedError') throw new Error('Se canceló o pasó el tiempo. Conectá la llave y tocala cuando parpadee.', { cause: e });
                  throw e;
                }
              })
            }
          >
            {busy ? 'Tocá tu llave…' : 'Abrir con mi llave'}
          </button>
          <p className="hint">O con tu frase{needsKeyfile ? ' y el pendrive' : ''}:</p>
        </>
      )}
      <Field label="Tu frase secreta" value={phrase} onChange={setPhrase} type="password" autoComplete="off" />
      {needsKeyfile && (
        <div className="field">
          <label htmlFor="keyfile">Archivo de llave del pendrive</label>
          <input
            id="keyfile"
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
          {keyfile && <p className="hint ok">Llave leída correctamente.</p>}
        </div>
      )}
      <ErrorBox message={error} />
      <button
        className={keys.length > 0 ? 'secondary' : 'primary'}
        disabled={busy || !phrase || (needsKeyfile && !keyfile)}
        onClick={() =>
          run(() =>
            unlockVault(
              file,
              needsKeyfile ? { kind: 'passphrase+keyfile', passphrase: phrase, keyfile: keyfile! } : { kind: 'passphrase', passphrase: phrase },
              argon2InWorker,
            ),
          )
        }
      >
        {busy ? 'Abriendo…' : 'Abrir'}
      </button>
      <button className="link" onClick={() => setMode('recovery')}>
        Perdí la frase o el pendrive
      </button>
      <button className="link danger" onClick={() => setMode('reset')}>
        Empezar de cero en este dispositivo
      </button>
    </Screen>
  );
}
