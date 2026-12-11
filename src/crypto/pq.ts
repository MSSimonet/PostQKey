/**
 * Criptografía híbrida post-cuántica.
 *
 * - KEM: X-Wing (ML-KEM-768 + X25519, draft-connolly-cfrg-xwing-kem). Para romperlo hay que romper los dos.
 * - Firma: Ed25519 + ML-DSA-65 (FIPS 204) sobre el mismo mensaje. Una firma es válida solo si las dos lo son.
 *
 * Toda la identidad sale de una semilla de 32 bytes con HKDF, así que solo hay que guardar (cifrado) esa semilla.
 */
import { ml_kem768_x25519 as xwing } from '@noble/post-quantum/hybrid.js';
import { ml_dsa65 } from '@noble/post-quantum/ml-dsa.js';
import { ed25519 } from '@noble/curves/ed25519.js';
import { sha256 } from '@noble/hashes/sha2.js';
import { wordlist } from '@scure/bip39/wordlists/spanish.js';
import { concat, utf8 } from './bytes';
import { hkdf } from './kdf';

const SIG_CONTEXT = utf8('postqkey/v1/sig');

/**
 * Verificación Ed25519 estricta (RFC 8032, sección 5.1.7), no ZIP-215: rechaza codificaciones no canónicas de R
 * y de la clave pública. @noble/curves es permisiva por defecto; Wycheproof (caso 151) lo detectó.
 */
export const ED25519_VERIFY_OPTS = { zip215: false } as const;

export interface PublicIdentity {
  /** Clave pública X-Wing (1216 bytes). */
  kem: Uint8Array;
  /** Clave pública Ed25519 (32 bytes). */
  ed: Uint8Array;
  /** Clave pública ML-DSA-65 (1952 bytes). */
  dsa: Uint8Array;
}

export interface Identity {
  pub: PublicIdentity;
  kemSecret: Uint8Array;
  edSecret: Uint8Array;
  dsaSecret: Uint8Array;
}

export function identityFromSeed(seed: Uint8Array): Identity {
  if (seed.length !== 32) throw new Error('semilla de identidad de 32 bytes requerida');
  const salt = utf8('postqkey/v1/identity');
  const kem = xwing.keygen(hkdf(seed, salt, 'kem/x-wing'));
  const ed = ed25519.keygen(hkdf(seed, salt, 'sig/ed25519'));
  const dsa = ml_dsa65.keygen(hkdf(seed, salt, 'sig/ml-dsa-65'));
  return {
    pub: { kem: kem.publicKey, ed: ed.publicKey, dsa: dsa.publicKey },
    kemSecret: kem.secretKey,
    edSecret: ed.secretKey,
    dsaSecret: dsa.secretKey,
  };
}

export function encapsulate(recipientKem: Uint8Array): { cipherText: Uint8Array; sharedSecret: Uint8Array } {
  return xwing.encapsulate(recipientKem);
}

export function decapsulate(cipherText: Uint8Array, kemSecret: Uint8Array): Uint8Array {
  return xwing.decapsulate(cipherText, kemSecret);
}

export interface HybridSignature {
  ed: Uint8Array;
  dsa: Uint8Array;
}

export function sign(msg: Uint8Array, id: Identity): HybridSignature {
  const m = concat(SIG_CONTEXT, msg);
  return { ed: ed25519.sign(m, id.edSecret), dsa: ml_dsa65.sign(msg, id.dsaSecret, { context: SIG_CONTEXT }) };
}

/** Las dos firmas tienen que ser válidas. Nunca lanza por firmas mal formadas: devuelve false. */
export function verify(sig: HybridSignature, msg: Uint8Array, pub: Pick<PublicIdentity, 'ed' | 'dsa'>): boolean {
  try {
    const okEd = ed25519.verify(sig.ed, concat(SIG_CONTEXT, msg), pub.ed, ED25519_VERIFY_OPTS);
    const okDsa = ml_dsa65.verify(sig.dsa, msg, pub.dsa, { context: SIG_CONTEXT });
    return okEd && okDsa;
  } catch {
    return false;
  }
}

/** Huella de una identidad: SHA-256 de las tres claves públicas. */
export function fingerprint(pub: PublicIdentity): Uint8Array {
  return sha256(concat(utf8('postqkey/v1/fingerprint'), pub.kem, pub.ed, pub.dsa));
}

/**
 * Huella en 12 palabras (132 bits), para confirmarla por teléfono o en persona antes de compartir.
 * Con 6 palabras (66 bits) un atacante con muchos recursos podía fabricar una tarjeta con la misma huella
 * variando la parte X25519 de su clave (unas 2^66 operaciones). Con 132 bits eso queda fuera de alcance.
 */
export const FINGERPRINT_WORDS = 12;

export function fingerprintWords(pub: PublicIdentity): string {
  const fp = fingerprint(pub);
  let bits = '';
  for (const b of fp) bits += b.toString(2).padStart(8, '0');
  return Array.from({ length: FINGERPRINT_WORDS }, (_, i) => wordlist[parseInt(bits.slice(i * 11, i * 11 + 11), 2)]!).join(' ');
}

/** Par X-Wing efímero, para una sola transferencia. */
export function ephemeralKem(): { publicKey: Uint8Array; secretKey: Uint8Array } {
  return xwing.keygen();
}

/** Palabras cortas de verificación para una sesión (4 palabras = 44 bits). */
export function sessionWords(...parts: Uint8Array[]): string {
  const h = sha256(concat(utf8('postqkey/v1/session-words'), ...parts));
  let bits = '';
  for (const b of h.slice(0, 6)) bits += b.toString(2).padStart(8, '0');
  return Array.from({ length: 4 }, (_, i) => wordlist[parseInt(bits.slice(i * 11, i * 11 + 11), 2)]!).join(' ');
}
