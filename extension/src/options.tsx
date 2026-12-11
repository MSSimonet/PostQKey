import { StrictMode, useEffect, useState } from 'react';
import { createRoot } from 'react-dom/client';
import { argon2InWorker } from '../../src/crypto/argon2-client';
import { parseKeyfile, unlockVault, validateVaultFile, exportKeyForSession } from '../../src/vault/vault';
import type { VaultFile } from '../../src/vault/types';
import { ErrorBox, Field, Screen } from '../../src/ui/kit';
import { UNLOCK_MINUTES, getVaultFile, lastSeenSeq, lock, setSessionKey, setVaultFile } from './session';
import '../../src/ui/styles.css';

function Options() {
  const [file, setFile] = useState<VaultFile | undefined>();
  const [phrase, setPhrase] = useState('');
  const [keyfile, setKeyfile] = useState<Uint8Array | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [done, setDone] = useState<string | null>(null);
  const [staleOk, setStaleOk] = useState(false);
  useEffect(() => {
    void getVaultFile().then(setFile);
  }, []);
  const needsKeyfile = file?.slots.some((s) => s.kind === 'passphrase+keyfile');

  return (
    <Screen
      title="PostQKey para el navegador"
      help={
        <>
          <p>Primero cargá la copia cifrada de tu bóveda (en la app: Más opciones, Descargar copia cifrada). Después abrila con tu frase.</p>
          <p>La extensión solo completa una contraseña si el sitio es exactamente el de esa cuenta. En un sitio falso parecido no ofrece nada.</p>
        </>
      }
    >
      <div className="field">
        <label htmlFor="vault">{file ? 'Reemplazar la copia de la bóveda' : '1. Copia cifrada de tu bóveda'}</label>
        <input
          id="vault"
          type="file"
          accept=".json,application/json"
          onChange={async (e) => {
            setError(null);
            try {
              const f = validateVaultFile(JSON.parse(await e.target.files![0]!.text()));
              if ((f.seq ?? 0) < (await lastSeenSeq(f.id)) && !staleOk) {
                setStaleOk(true);
                throw new Error('Esta copia es más vieja que la que ya cargaste en este navegador. Si igual querés usarla, elegila de nuevo.');
              }
              await setVaultFile(f);
              await lock();
              setFile(f);
              setDone('Copia cargada.');
            } catch (err) {
              setError(err instanceof Error ? err.message : String(err));
            }
          }}
        />
      </div>
      {file && (
        <>
          <h2>{needsKeyfile ? '2. Abrir con frase y pendrive' : '2. Abrir con tu frase'}</h2>
          <Field label="Tu frase secreta" value={phrase} onChange={setPhrase} type="password" />
          {needsKeyfile && (
            <div className="field">
              <label htmlFor="keyfile">Archivo de llave del pendrive</label>
              <input
                id="keyfile"
                type="file"
                onChange={async (e) => {
                  try {
                    setKeyfile(parseKeyfile(await e.target.files![0]!.text()));
                  } catch (err) {
                    setError(err instanceof Error ? err.message : String(err));
                  }
                }}
              />
            </div>
          )}
          <button
            className="primary"
            disabled={busy || !phrase || (needsKeyfile && !keyfile)}
            onClick={async () => {
              setBusy(true);
              setError(null);
              setDone(null);
              try {
                const v = await unlockVault(
                  file,
                  needsKeyfile ? { kind: 'passphrase+keyfile', passphrase: phrase, keyfile: keyfile! } : { kind: 'passphrase', passphrase: phrase },
                  argon2InWorker,
                );
                const vk = exportKeyForSession(v);
                await setSessionKey(vk);
                vk.fill(0);
                v.lock();
                setPhrase('');
                setDone(`Bóveda abierta por ${UNLOCK_MINUTES} minutos. Ya podés cerrar esta pestaña y usar el botón de PostQKey en cada sitio.`);
              } catch (err) {
                setError(err instanceof Error ? err.message : String(err));
              } finally {
                setBusy(false);
              }
            }}
          >
            {busy ? 'Abriendo…' : 'Abrir'}
          </button>
        </>
      )}
      {done && <p className="ok-banner">{done}</p>}
      <ErrorBox message={error} />
    </Screen>
  );
}

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <Options />
  </StrictMode>,
);
