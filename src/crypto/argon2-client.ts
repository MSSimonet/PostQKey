import type { Argon2Params } from './kdf';

let worker: Worker | null = null;
let seq = 0;
const pending = new Map<number, { resolve: (v: unknown) => void; reject: (e: Error) => void }>();

function getWorker(): Worker {
  if (!worker) {
    worker = new Worker(new URL('./argon2.worker.ts', import.meta.url), { type: 'module' });
    worker.onmessage = (ev: MessageEvent<{ id: number; result?: unknown; error?: string }>) => {
      const p = pending.get(ev.data.id);
      pending.delete(ev.data.id);
      if (ev.data.error) p?.reject(new Error(ev.data.error));
      else p?.resolve(ev.data.result);
    };
  }
  return worker;
}

function call<T>(msg: Record<string, unknown>, transfer: Transferable[] = []): Promise<T> {
  const id = ++seq;
  return new Promise<T>((resolve, reject) => {
    pending.set(id, { resolve: resolve as (v: unknown) => void, reject });
    getWorker().postMessage({ ...msg, id }, transfer);
  });
}

export const argon2InWorker = (password: Uint8Array, salt: Uint8Array, params: Argon2Params) => {
  const copy = password.slice();
  return call<Uint8Array>({ op: 'hash', password: copy, salt, params }, [copy.buffer]);
};

export const calibrateInWorker = (targetMs = 1000) => call<Argon2Params>({ op: 'calibrate', targetMs });
