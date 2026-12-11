/**
 * Llave FIDO2 con la extensión WebAuthn PRF (hmac-secret por debajo).
 *
 * La llave calcula HMAC(secreto interno, entrada) y devuelve 32 bytes. El secreto nunca sale del chip, así que
 * sin la llave física (y su PIN) no hay forma de obtener esos bytes. Con ellos se deriva la KEK de la ranura.
 *
 * Soporte (dic 2026): Chrome y Edge 116+, Safari 18+, Firefox de escritorio 139+. YubiKey 5 con firmware 5.2+.
 * En Android funciona por USB, no por NFC; en iOS las llaves externas no exponen PRF.
 */
import { sha256 } from '@noble/hashes/sha2.js';
import { concat, fromBase64, randomBytes, toBase64, utf8 } from '../crypto/bytes';

const PRF_DOMAIN = utf8('postqkey/v1/prf-input');

/** La entrada que se le da a la llave sale de la sal de la ranura, con separación de dominio. */
export function prfInput(slotSalt: Uint8Array): Uint8Array {
  return sha256(concat(PRF_DOMAIN, slotSalt));
}

export const toBase64Url = (b: Uint8Array) => toBase64(b).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
export const fromBase64Url = (s: string) => fromBase64(s.replace(/-/g, '+').replace(/_/g, '/') + '='.repeat((4 - (s.length % 4)) % 4));

const buf = (b: Uint8Array): ArrayBuffer => b.slice().buffer as ArrayBuffer;

export type PrfSupport = 'yes' | 'no' | 'unknown';

/** Detecta si el navegador anuncia PRF. "unknown" significa que hay que probar con la llave. */
export async function prfSupport(): Promise<PrfSupport> {
  if (typeof PublicKeyCredential === 'undefined') return 'no';
  const pkc = PublicKeyCredential as unknown as { getClientCapabilities?: () => Promise<Record<string, boolean>> };
  if (!pkc.getClientCapabilities) return 'unknown';
  try {
    const caps = await pkc.getClientCapabilities();
    if (caps['extension:prf'] === true) return 'yes';
    if (caps['extension:prf'] === false) return 'no';
  } catch {
    // algunos navegadores lo exponen pero fallan; probar igual
  }
  return 'unknown';
}

interface PrfResults {
  prf?: { enabled?: boolean; results?: { first?: ArrayBuffer } };
}

export class PrfUnsupportedError extends Error {
  constructor() {
    super('Esta llave o este navegador no permiten derivar claves (falta la extensión PRF). Probá con Chrome y una YubiKey 5.');
    this.name = 'PrfUnsupportedError';
  }
}

export interface RegisteredKey {
  credentialId: string;
  salt: Uint8Array;
  prfOutput: Uint8Array;
}

/**
 * Registra una llave y obtiene su salida PRF. Si la llave no la devuelve al registrar (pasa con varias),
 * pide un segundo toque para evaluarla.
 */
export async function registerSecurityKey(vaultId: string, label: string): Promise<RegisteredKey> {
  const salt = randomBytes(32);
  const input = prfInput(salt);
  const cred = (await navigator.credentials.create({
    publicKey: {
      rp: { name: 'PostQKey', id: location.hostname },
      user: { id: buf(sha256(utf8(`postqkey/v1/user|${vaultId}`)).slice(0, 16)), name: label, displayName: label },
      challenge: buf(randomBytes(32)),
      pubKeyCredParams: [
        { type: 'public-key', alg: -8 }, // Ed25519
        { type: 'public-key', alg: -7 }, // ES256
        { type: 'public-key', alg: -257 }, // RS256
      ],
      authenticatorSelection: { residentKey: 'discouraged', userVerification: 'required' },
      timeout: 120_000,
      attestation: 'none',
      extensions: { prf: { eval: { first: buf(input) } } } as AuthenticationExtensionsClientInputs,
    },
  })) as PublicKeyCredential | null;
  if (!cred) throw new Error('No se registró ninguna llave.');
  const ext = cred.getClientExtensionResults() as PrfResults;
  if (ext.prf?.enabled === false) throw new PrfUnsupportedError();
  const credentialId = toBase64Url(new Uint8Array(cred.rawId));
  const first = ext.prf?.results?.first;
  const prfOutput = first ? new Uint8Array(first) : (await evaluatePrf([{ credentialId, salt }])).prfOutput;
  return { credentialId, salt, prfOutput };
}

/** Pide a la llave que evalúe PRF. Acepta varias llaves registradas: la que se toque responde. */
export async function evaluatePrf(keys: { credentialId: string; salt: Uint8Array }[]): Promise<{ credentialId: string; prfOutput: Uint8Array }> {
  if (keys.length === 0) throw new Error('No hay llaves registradas.');
  const evalByCredential: Record<string, { first: ArrayBuffer }> = {};
  for (const k of keys) evalByCredential[k.credentialId] = { first: buf(prfInput(k.salt)) };
  const assertion = (await navigator.credentials.get({
    publicKey: {
      challenge: buf(randomBytes(32)),
      rpId: location.hostname,
      allowCredentials: keys.map((k) => ({ type: 'public-key' as const, id: buf(fromBase64Url(k.credentialId)) })),
      userVerification: 'required',
      timeout: 120_000,
      extensions: { prf: { evalByCredential } } as AuthenticationExtensionsClientInputs,
    },
  })) as PublicKeyCredential | null;
  if (!assertion) throw new Error('No se tocó ninguna llave.');
  const first = (assertion.getClientExtensionResults() as PrfResults).prf?.results?.first;
  if (!first) throw new PrfUnsupportedError();
  return { credentialId: toBase64Url(new Uint8Array(assertion.rawId)), prfOutput: new Uint8Array(first) };
}
