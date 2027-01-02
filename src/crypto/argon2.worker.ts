/// <reference lib="webworker" />
/** Argon2id corre acá para que la pantalla no se congele durante el segundo que tarda. */
import { argon2id, calibrate, type Argon2Params } from './kdf';

type Req =
  | { id: number; op: 'hash'; password: Uint8Array; salt: Uint8Array; params: Argon2Params }
  | { id: number; op: 'calibrate'; targetMs: number };

self.onmessage = async (ev: MessageEvent<Req>) => {
  // Los mensajes de la propia app llegan sin origen; se descarta cualquier otro.
  if (ev.origin !== '' && ev.origin !== self.location.origin) return;
  // Los mensajes de la propia app llegan sin origen; se descarta cualquier otro.
  if (ev.origin !== '' && ev.origin !== self.location.origin) return;
  const msg = ev.data;
  try {
    const result = msg.op === 'hash' ? await argon2id(msg.password, msg.salt, msg.params) : await calibrate(msg.targetMs);
    self.postMessage({ id: msg.id, result });
  } catch (e) {
    self.postMessage({ id: msg.id, error: String(e) });
  } finally {
    if (msg.op === 'hash') msg.password.fill(0);
  }
};
