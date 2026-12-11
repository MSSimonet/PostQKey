/**
 * Cifrado autenticado XChaCha20-Poly1305.
 * Nonce aleatorio de 192 bits: la probabilidad de repetir uno es despreciable aun con miles de millones de mensajes.
 * El AAD ata el texto cifrado a su contexto (id de entrada, versión, tipo de ranura).
 */
import { xchacha20poly1305 } from '@noble/ciphers/chacha.js';
import { randomBytes, utf8 } from './bytes';

export const KEY_LEN = 32;
export const NONCE_LEN = 24;

export interface Sealed {
  nonce: Uint8Array;
  ct: Uint8Array;
}

export function seal(key: Uint8Array, plaintext: Uint8Array, aad: string): Sealed {
  if (key.length !== KEY_LEN) throw new Error('clave de 32 bytes requerida');
  const nonce = randomBytes(NONCE_LEN);
  const ct = xchacha20poly1305(key, nonce, utf8(aad)).encrypt(plaintext);
  return { nonce, ct };
}

/** Lanza un error si la clave es incorrecta o si el texto cifrado, el nonce o el AAD fueron alterados. */
export function open(key: Uint8Array, sealed: Sealed, aad: string): Uint8Array {
  if (key.length !== KEY_LEN) throw new Error('clave de 32 bytes requerida');
  return xchacha20poly1305(key, sealed.nonce, utf8(aad)).decrypt(sealed.ct);
}
