import { useState } from 'react';
import { argon2InWorker } from '../crypto/argon2-client';
import { combine, decodeShare } from '../crypto/shamir';
import { recoveryCodeToEntropy } from '../crypto/words';
import { type UnlockedVault, parseKeyfile, unlockVault } from '../vault/vault';
import type { VaultFile } from '../vault/types';
import { ErrorBox, Field, Screen } from './kit';

export function Unlock({ file, onOpen, onReset }: { file: VaultFile; onOpen: (v: UnlockedVault) => void; onReset: () => void }) {
  const needsKeyfile = file.slots.some((s) => s.kind === 'passphrase+keyfile');
  const [mode, setMode] = useState<'normal' | 'recovery'>('normal');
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
          Escribí tu frase de 6 palabras{needsKeyfile ? ', conectá el pendrive y elegí el archivo postqkey.key' : ''}. Si perdiste algo, usá el kit
          de emergencia.
        </p>
      }
    >
      <Field label="Tu frase secreta" value={phrase} onChange={setPhrase} type="password" autoComplete="current-password" />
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
        className="primary"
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
      <button className="link danger" onClick={onReset}>
        Empezar de cero en este dispositivo
      </button>
    </Screen>
  );
}
