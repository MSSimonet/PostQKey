import { useCallback, useEffect, useState } from 'react';
import { type UnlockedVault, validateVaultFile } from '../vault/vault';
import { deleteVault, lastSeenSeq, loadVault, rememberSeq, requestPersistence, saveVault } from '../vault/storage';
import type { Entry, VaultFile } from '../vault/types';
import { Create } from './Create';
import { EntryForm } from './EntryForm';
import { Home } from './Home';
import { Rotate } from './Rotate';
import { Unlock } from './Unlock';
import { SecurityKeys } from './SecurityKeys';
import { Passkeys } from './Passkeys';
import { Share } from './Share';
import { ReceiveFromDevice, SendToDevice } from './DeviceTransfer';
import { ErrorBox, Screen, clearCopiedSecret, download } from './kit';
import { Reauth } from './Reauth';
import { Rekey } from './Rekey';

const IDLE_MS = 2 * 60_000;

type View =
  | { name: 'loading' }
  | { name: 'welcome' }
  | { name: 'create' }
  | { name: 'locked'; file: VaultFile }
  | { name: 'home' }
  | { name: 'edit'; entry?: Entry }
  | { name: 'keys' }
  | { name: 'rekey' }
  | { name: 'passkeys' }
  | { name: 'share' }
  | { name: 'send-device' }
  | { name: 'receive-device' }
  | { name: 'rotate'; queue: Entry[]; reasons: Map<string, string[]> }
  | { name: 'reauth'; action: string; then: () => void };

export function App() {
  const [view, setView] = useState<View>({ name: 'loading' });
  const [vault, setVault] = useState<UnlockedVault | null>(null);
  const [entries, setEntries] = useState<Entry[]>([]);
  const [breached, setBreached] = useState<Set<string>>(new Set());
  const [error, setError] = useState<string | null>(null);
  const [staleOk, setStaleOk] = useState(false);
  /** Operaciones que sacan datos de la bóveda: primero se confirma con la frase o la llave. */
  const confirmThen = (action: string, then: () => void) => setView({ name: 'reauth', action, then });

  useEffect(() => {
    loadVault()
      .then((f) => setView(f ? { name: 'locked', file: f } : { name: 'welcome' }))
      .catch(() => setView({ name: 'welcome' }));
  }, []);

  const persist = useCallback(async (v: UnlockedVault) => {
    const file = v.signedFile();
    await saveVault(file);
    rememberSeq(file.id, file.seq ?? 0);
    setEntries(v.list());
  }, []);

  const lock = useCallback(() => {
    if (!vault) return;
    const file = vault.toFile();
    vault.lock();
    clearCopiedSecret();
    setVault(null);
    setEntries([]);
    setBreached(new Set());
    setView({ name: 'locked', file });
  }, [vault]);

  // Bloqueo automático: 2 minutos sin uso o al pasar a segundo plano.
  // Mientras se muestra un kit nuevo (Recifrar todo) no corre el tiempo: copiar 24 palabras en papel no genera
  // eventos y el kit se perdería. Pasar a segundo plano sigue bloqueando.
  const idlePaused = view.name === 'rekey';
  useEffect(() => {
    if (!vault) return;
    const arm = () => (idlePaused ? undefined : setTimeout(lock, IDLE_MS));
    let timer = arm();
    const reset = () => {
      clearTimeout(timer);
      timer = arm();
    };
    const onHide = () => document.visibilityState === 'hidden' && lock();
    const events = ['pointerdown', 'keydown', 'scroll'] as const;
    events.forEach((ev) => window.addEventListener(ev, reset, { passive: true }));
    document.addEventListener('visibilitychange', onHide);
    return () => {
      clearTimeout(timer);
      events.forEach((ev) => window.removeEventListener(ev, reset));
      document.removeEventListener('visibilitychange', onHide);
    };
  }, [vault, lock, idlePaused]);

  const opened = async (v: UnlockedVault) => {
    setVault(v);
    await persist(v);
    rememberSeq(v.id, v.toFile().seq ?? 0);
    void requestPersistence();
    setView({ name: 'home' });
  };

  switch (view.name) {
    case 'loading':
      return null;
    case 'welcome':
      return (
        <Screen
          title="PostQKey"
          help={<p>PostQKey guarda tus contraseñas cifradas en este dispositivo. Nadie más puede leerlas: ni nosotros, ni quien robe el archivo.</p>}
        >
          <p className="lead">Tus contraseñas, guardadas bajo llave. Solo vos podés abrirlas.</p>
          <button className="primary" onClick={() => setView({ name: 'create' })}>
            Crear mi bóveda
          </button>
          <button className="secondary" onClick={() => setView({ name: 'receive-device' })}>
            Traer mi bóveda desde otro dispositivo
          </button>
          <div className="field">
            <label htmlFor="import">Ya tengo una copia de mi bóveda</label>
            <input
              id="import"
              type="file"
              accept=".json,application/json"
              onChange={async (e) => {
                setError(null);
                const f = e.target.files?.[0];
                if (!f) return;
                try {
                  const file = validateVaultFile(JSON.parse(await f.text()));
                  if ((file.seq ?? 0) < lastSeenSeq(file.id) && !staleOk) {
                    setStaleOk(true);
                    throw new Error('Esta copia es más vieja que la última que abriste en este dispositivo. Si igual querés usarla, elegila de nuevo.');
                  }
                  await saveVault(file);
                  setView({ name: 'locked', file });
                } catch (err) {
                  setError(err instanceof Error ? err.message : String(err));
                }
              }}
            />
          </div>
          <ErrorBox message={error} />
        </Screen>
      );
    case 'create':
      return <Create onDone={opened} onCancel={() => setView({ name: 'welcome' })} />;
    case 'locked':
      return (
        <Unlock
          file={view.file}
          onOpen={opened}
          onReset={async () => {
            await deleteVault();
            setView({ name: 'welcome' });
          }}
        />
      );
    case 'home':
      return (
        <Home
          entries={entries}
          breached={breached}
          onBreached={setBreached}
          onAdd={() => setView({ name: 'edit' })}
          onEdit={(entry) => setView({ name: 'edit', entry })}
          onRotate={(queue, reasons) => setView({ name: 'rotate', queue, reasons })}
          onLock={lock}
          onKeys={() => setView({ name: 'keys' })}
          onPasskeys={() => setView({ name: 'passkeys' })}
          onShare={() => confirmThen('compartir cuentas', () => setView({ name: 'share' }))}
          onSendDevice={() => confirmThen('pasar la bóveda a otro dispositivo', () => setView({ name: 'send-device' }))}
          onExport={() =>
            confirmThen('descargar una copia', () => {
              if (vault) download(`postqkey-${new Date().toISOString().slice(0, 10)}.json`, JSON.stringify(vault.toFile(), null, 2), 'application/json');
              setView({ name: 'home' });
            })
          }
        />
      );
    case 'reauth':
      return <Reauth vault={vault!} action={view.action} onOk={view.then} onCancel={() => setView({ name: 'home' })} />;
    case 'keys':
      return (
        <SecurityKeys vault={vault!} onChanged={() => persist(vault!)} onBack={() => setView({ name: 'home' })} onRekey={() => setView({ name: 'rekey' })} />
      );
    case 'rekey':
      return (
        <Rekey
          vault={vault!}
          onSaved={() => persist(vault!)}
          onDone={() => setView({ name: 'keys' })}
          onBack={() => setView({ name: 'keys' })}
        />
      );
    case 'send-device':
      return <SendToDevice vault={vault!} onBack={() => setView({ name: 'home' })} />;
    case 'receive-device':
      return (
        <ReceiveFromDevice
          onBack={() => setView({ name: 'welcome' })}
          onReceived={async (file) => {
            if ((file.seq ?? 0) < lastSeenSeq(file.id)) {
              throw new Error('Esta copia es más vieja que la última que abriste en este dispositivo. Pasala desde el dispositivo que tiene la versión más nueva.');
            }
            await saveVault(file);
            rememberSeq(file.id, file.seq ?? 0);
            setView({ name: 'locked', file });
          }}
        />
      );
    case 'share':
      return (
        <Share
          vault={vault!}
          entries={entries}
          onImport={async (shared, from) => {
            for (const e of shared) {
              vault!.add({ ...e, notes: [e.notes, `Compartida por ${from || 'un contacto'}`].filter(Boolean).join('\n'), tier: 'guided', usesPasskey: false });
            }
            await persist(vault!);
          }}
          onBack={() => setView({ name: 'home' })}
        />
      );
    case 'passkeys':
      return (
        <Passkeys
          entries={entries}
          onDone={async (id) => {
            vault!.update(id, { usesPasskey: true });
            await persist(vault!);
          }}
          onBack={() => setView({ name: 'home' })}
        />
      );
    case 'edit':
      return (
        <EntryForm
          initial={view.entry}
          onCancel={() => setView({ name: 'home' })}
          onDelete={
            view.entry &&
            (async () => {
              vault!.remove(view.entry!.id);
              await persist(vault!);
              setView({ name: 'home' });
            })
          }
          onSave={async (data) => {
            if (view.entry) vault!.update(view.entry.id, data);
            else vault!.add(data);
            await persist(vault!);
            setView({ name: 'home' });
          }}
        />
      );
    case 'rotate':
      return (
        <Rotate
          queue={view.queue}
          reasons={view.reasons}
          onChanged={async (id, password) => {
            vault!.update(id, { password });
            setBreached((b) => new Set([...b].filter((x) => x !== id)));
            await persist(vault!);
          }}
          onPasskey={async (id) => {
            vault!.update(id, { usesPasskey: true });
            await persist(vault!);
          }}
          onExit={() => setView({ name: 'home' })}
        />
      );
  }
}
