import { useRef, useState } from 'react';
import { wipe } from '../crypto/bytes';
import { encodeShare, split } from '../crypto/shamir';
import { type UnlockedVault, parseKeyfile } from '../vault/vault';
import { KitScreen } from './Create';
import { ErrorBox, Field, Screen } from './kit';

/**
 * "Recifrar todo": nueva clave de bóveda, kit de emergencia nuevo y llaves FIDO2 quitadas.
 * Se guarda apenas termina; después se muestra el kit nuevo una sola vez.
 */
export function Rekey({ vault, onSaved, onDone, onBack }: { vault: UnlockedVault; onSaved: () => Promise<void>; onDone: () => void; onBack: () => void }) {
  const file = vault.toFile();
  const needsKeyfile = file.slots.some((s) => s.kind === 'passphrase+keyfile');
  const hasKeys = file.slots.some((s) => s.kind === 'fido2-prf');
  const [phrase, setPhrase] = useState('');
  const [keyfile, setKeyfile] = useState<Uint8Array | null>(null);
  const [understood, setUnderstood] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [kit, setKit] = useState<{ words: string; shares: string[] | null } | null>(null);
  const entropy = useRef<Uint8Array | null>(null);

  if (kit) {
    return (
      <KitScreen
        inCreate={false}
        kit={kit}
        onSplit={() => {
          if (entropy.current) setKit({ ...kit, shares: split(entropy.current, 3, 2).map(encodeShare) });
        }}
        onDone={() => {
          wipe(entropy.current ?? undefined);
          entropy.current = null;
          onDone();
        }}
      />
    );
  }

  return (
    <Screen
      title="Recifrar todo"
      onBack={onBack}
      help={
        <>
          <p>Usalo si perdiste una llave, el pendrive o una parte del kit, o si creés que alguien vio tu bóveda abierta.</p>
          <p>Las copias viejas del archivo siguen abriendo con lo de antes: borralas de la nube y del pendrive cuando termines.</p>
        </>
      }
    >
      <p className="warning">
        Después de esto el kit de emergencia anterior deja de servir y vas a recibir uno nuevo.
        {hasKeys ? ' Las llaves de seguridad se quitan: volvé a registrarlas.' : ''} Si usás la extensión del navegador, cargá de nuevo la copia.
      </p>
      <Field label="Tu frase secreta" value={phrase} onChange={setPhrase} type="password" autoComplete="off" />
      {needsKeyfile && (
        <div className="field">
          <label htmlFor="rekey-keyfile">Archivo de llave del pendrive</label>
          <input
            id="rekey-keyfile"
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
      <label className="check">
        <input type="checkbox" checked={understood} onChange={(e) => setUnderstood(e.target.checked)} />
        Entiendo que el kit de emergencia anterior deja de servir
      </label>
      <ErrorBox message={error} />
      <button
        className="primary"
        disabled={busy || !understood || !phrase || (needsKeyfile && !keyfile)}
        onClick={async () => {
          setBusy(true);
          setError(null);
          try {
            const fresh = await vault.rekey(
              needsKeyfile ? { kind: 'passphrase+keyfile', passphrase: phrase, keyfile: keyfile! } : { kind: 'passphrase', passphrase: phrase },
            );
            await onSaved();
            entropy.current = fresh.entropy;
            setPhrase('');
            setKit({ words: fresh.words, shares: null });
          } catch (e) {
            setError(e instanceof Error ? e.message : String(e));
          } finally {
            setBusy(false);
          }
        }}
      >
        {busy ? 'Recifrando…' : 'Recifrar todo'}
      </button>
    </Screen>
  );
}
