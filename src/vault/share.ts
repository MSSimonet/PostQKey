/**
 * Compartir cuentas con alguien de confianza, con criptografía híbrida post-cuántica.
 *
 *   1. La otra persona te pasa su "tarjeta de contacto" (claves públicas) y confirman la huella en 12 palabras.
 *   2. Encapsulás un secreto con X-Wing hacia su clave, derivás una clave con HKDF y cifrás con XChaCha20-Poly1305.
 *   3. Firmás el paquete con Ed25519 + ML-DSA-65. Quien lo recibe verifica las dos firmas antes de descifrar.
 *
 * El paquete es un archivo: se puede mandar por mail, Proton Drive o pendrive. Sin la clave privada de la
 * persona destinataria no se puede leer, ni hoy ni con una computadora cuántica.
 */
import { open, seal } from '../crypto/aead';
import { concat, fromBase64, toBase64, utf8 } from '../crypto/bytes';
import { hkdf } from '../crypto/kdf';
import {
  type Identity, type PublicIdentity, decapsulate, encapsulate, fingerprint, fingerprintWords, sign, verify,
} from '../crypto/pq';
import { sha256 } from '@noble/hashes/sha2.js';
import type { Entry } from './types';

export interface ContactCard {
  format: 'postqkey-contact';
  version: 1;
  name: string;
  kem: string;
  ed: string;
  dsa: string;
}

export type SharedEntry = Pick<Entry, 'title' | 'url' | 'username' | 'password' | 'notes'>;

/**
 * Versión 2: el nombre del remitente entra en el encabezado autenticado. En la versión 1 se podía cambiar
 * el nombre que ve quien recibe sin invalidar la firma.
 */
export const SHARE_VERSION = 2 as const;
const MAX_SHARED_ENTRIES = 500;
const MAX_FIELD = 10_000;

export interface SharePackage {
  format: 'postqkey-share';
  version: typeof SHARE_VERSION;
  from: ContactCard;
  /** Huella de la persona destinataria, en base64. */
  to: string;
  createdAt: string;
  kemCt: string;
  nonce: string;
  ct: string;
  sig: { ed: string; dsa: string };
}

export const cardToPub = (c: ContactCard): PublicIdentity => ({ kem: fromBase64(c.kem), ed: fromBase64(c.ed), dsa: fromBase64(c.dsa) });

export function contactCard(id: Identity, name: string): ContactCard {
  return { format: 'postqkey-contact', version: 1, name, kem: toBase64(id.pub.kem), ed: toBase64(id.pub.ed), dsa: toBase64(id.pub.dsa) };
}

export function parseContactCard(data: unknown): ContactCard {
  const c = data as ContactCard;
  if (!c || c.format !== 'postqkey-contact' || c.version !== 1 || !c.kem || !c.ed || !c.dsa) {
    throw new Error('El archivo no es una tarjeta de contacto de PostQKey.');
  }
  const pub = cardToPub(c);
  if (pub.kem.length !== 1216 || pub.ed.length !== 32 || pub.dsa.length !== 1952) throw new Error('La tarjeta de contacto está dañada.');
  return { ...c, name: String(c.name ?? '').slice(0, 80) };
}

export const contactWords = (c: ContactCard) => fingerprintWords(cardToPub(c));

/** Encabezado autenticado: cualquier cambio en remitente (claves o nombre), destinatario o fecha invalida el paquete. */
const header = (p: Pick<SharePackage, 'format' | 'version' | 'from' | 'to' | 'createdAt'>) =>
  `postqkey/v2/share|${p.version}|${toBase64(fingerprint(cardToPub(p.from)))}|${JSON.stringify(String(p.from.name))}|${p.to}|${p.createdAt}`;

const signedBytes = (p: Omit<SharePackage, 'sig'>) =>
  sha256(concat(utf8(header(p)), fromBase64(p.kemCt), fromBase64(p.nonce), fromBase64(p.ct)));

export function createShare(me: Identity, myName: string, recipient: ContactCard, entries: SharedEntry[]): SharePackage {
  const from = contactCard(me, myName);
  const to = toBase64(fingerprint(cardToPub(recipient)));
  const createdAt = new Date().toISOString();
  const { cipherText, sharedSecret } = encapsulate(cardToPub(recipient).kem);
  const key = hkdf(sharedSecret, cipherText, 'postqkey/v1/share-key');
  sharedSecret.fill(0);
  const base = { format: 'postqkey-share' as const, version: SHARE_VERSION, from, to, createdAt };
  const payload = utf8(JSON.stringify({ entries }));
  const { nonce, ct } = seal(key, payload, header(base));
  key.fill(0);
  payload.fill(0);
  const unsigned = { ...base, kemCt: toBase64(cipherText), nonce: toBase64(nonce), ct: toBase64(ct) };
  const s = sign(signedBytes(unsigned), me);
  return { ...unsigned, sig: { ed: toBase64(s.ed), dsa: toBase64(s.dsa) } };
}

export class ShareError extends Error {
  override name = 'ShareError';
}

/** Aunque la firma sea válida, quien manda puede ser malicioso: solo se aceptan textos, con límites. */
function sanitizeEntries(data: unknown): SharedEntry[] {
  if (!Array.isArray(data) || data.length > MAX_SHARED_ENTRIES) throw new ShareError('El paquete no tiene un formato válido.');
  const text = (v: unknown) => {
    if (typeof v !== 'string' || v.length > MAX_FIELD) throw new ShareError('El paquete no tiene un formato válido.');
    return v;
  };
  return data.map((e: Record<string, unknown>) => {
    if (!e || typeof e !== 'object') throw new ShareError('El paquete no tiene un formato válido.');
    return { title: text(e.title), url: text(e.url), username: text(e.username), password: text(e.password), notes: text(e.notes) };
  });
}

/** Verifica destinatario y firmas antes de descifrar. */
export function openShare(me: Identity, data: unknown): { from: ContactCard; entries: SharedEntry[]; createdAt: string } {
  const p = data as SharePackage;
  if (!p || typeof p !== 'object' || p.format !== 'postqkey-share' || !p.sig) throw new ShareError('El archivo no es un paquete compartido de PostQKey.');
  if (p.version !== SHARE_VERSION) throw new ShareError('Este paquete es de otra versión de PostQKey. Pedile a quien lo mandó que actualice y lo vuelva a crear.');
  if (typeof p.to !== 'string' || typeof p.createdAt !== 'string' || typeof p.from?.name !== 'string') {
    throw new ShareError('El archivo no es un paquete compartido de PostQKey.');
  }
  const from = parseContactCard(p.from);
  if (p.to !== toBase64(fingerprint(me.pub))) throw new ShareError('Este paquete es para otra persona.');
  const sig = { ed: fromBase64(p.sig.ed), dsa: fromBase64(p.sig.dsa) };
  if (!verify(sig, signedBytes(p), cardToPub(from))) throw new ShareError('La firma no es válida: el paquete fue alterado o no viene de quien dice.');
  const kemCt = fromBase64(p.kemCt);
  const ss = decapsulate(kemCt, me.kemSecret);
  const key = hkdf(ss, kemCt, 'postqkey/v1/share-key');
  ss.fill(0);
  let parsed: { entries?: unknown };
  try {
    const pt = open(key, { nonce: fromBase64(p.nonce), ct: fromBase64(p.ct) }, header(p));
    parsed = JSON.parse(new TextDecoder().decode(pt)) as { entries?: unknown };
    pt.fill(0);
  } catch {
    throw new ShareError('No se pudo descifrar el paquete.');
  } finally {
    key.fill(0);
  }
  return { from, entries: sanitizeEntries(parsed?.entries), createdAt: p.createdAt };
}
