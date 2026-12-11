/** Persistencia local en IndexedDB. Solo se guarda el archivo cifrado; nunca la clave ni texto plano. */
import type { VaultFile } from './types';

const DB = 'postqkey';
const STORE = 'vault';
const KEY = 'current';

function db(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open(DB, 1);
    req.onupgradeneeded = () => req.result.createObjectStore(STORE);
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

async function tx<T>(mode: IDBTransactionMode, fn: (s: IDBObjectStore) => IDBRequest<T>): Promise<T> {
  const d = await db();
  return new Promise((resolve, reject) => {
    const req = fn(d.transaction(STORE, mode).objectStore(STORE));
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

export const loadVault = () => tx<VaultFile | undefined>('readonly', (s) => s.get(KEY));
export const saveVault = (f: VaultFile) => tx('readwrite', (s) => s.put(f, KEY)).then(() => undefined);
export const deleteVault = () => tx('readwrite', (s) => s.delete(KEY)).then(() => undefined);

/** Pide al navegador que no borre los datos por falta de espacio. */
export async function requestPersistence(): Promise<boolean> {
  return (await navigator.storage?.persist?.()) ?? false;
}
