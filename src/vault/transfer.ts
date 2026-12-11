/**
 * Pasar la bóveda a otro dispositivo propio sin servidor: QR de ida y QR animado de vuelta.
 *
 *   dispositivo nuevo                         dispositivo con la bóveda abierta
 *   ─────────────────                         ─────────────────────────────────
 *   par X-Wing efímero ── QR con clave pública ──▶ escanea
 *                                              encapsula, cifra el archivo de bóveda
 *   escanea los cuadros ◀── QR animado (N cuadros) ── muestra en bucle
 *   desencapsula, descifra, compara 4 palabras con la otra pantalla
 *
 * El archivo de bóveda ya viaja cifrado con VK; la capa X-Wing agrega que quien filme la pantalla no obtiene nada,
 * ni siquiera los metadatos, y que solo el dispositivo que mostró el primer QR puede leerlo.
 */
import { open, seal } from '../crypto/aead';
import { concat, randomBytes, toHex, utf8 } from '../crypto/bytes';
import { hkdf } from '../crypto/kdf';
import { decapsulate, encapsulate, ephemeralKem, sessionWords } from '../crypto/pq';
import { fromBase64Url, toBase64Url } from './fido';
import type { VaultFile } from './types';
import { validateVaultFile } from './vault';

const OFFER_PREFIX = 'PQKOFFER1:';
const FRAME_PREFIX = 'PQKT1';
export const CHUNK = 900;
const KEM_CT_LEN = 1120;
const NONCE_LEN = 24;

const aad = (sid: string) => `postqkey/v1/transfer|${sid}`;

export interface Offer {
  text: string;
  publicKey: Uint8Array;
  secretKey: Uint8Array;
}

/** Dispositivo nuevo: genera el QR que muestra al otro. */
export function newOffer(): Offer {
  const { publicKey, secretKey } = ephemeralKem();
  return { text: OFFER_PREFIX + toBase64Url(publicKey), publicKey, secretKey };
}

export function parseOffer(text: string): Uint8Array {
  const t = text.trim();
  if (!t.startsWith(OFFER_PREFIX)) throw new Error('Ese código no es de PostQKey.');
  const pk = fromBase64Url(t.slice(OFFER_PREFIX.length));
  if (pk.length !== 1216) throw new Error('El código está incompleto. Probá escanearlo de nuevo.');
  return pk;
}

export interface Outgoing {
  frames: string[];
  words: string;
}

/** Dispositivo con la bóveda abierta: cifra el archivo hacia la clave del QR y lo parte en cuadros. */
export function createTransfer(offerText: string, file: VaultFile): Outgoing {
  const pk = parseOffer(offerText);
  const sid = toHex(randomBytes(4));
  const { cipherText, sharedSecret } = encapsulate(pk);
  const key = hkdf(sharedSecret, cipherText, 'postqkey/v1/transfer-key');
  sharedSecret.fill(0);
  const sealed = seal(key, utf8(JSON.stringify(file)), aad(sid));
  key.fill(0);
  const payload = toBase64Url(concat(cipherText, sealed.nonce, sealed.ct));
  const n = Math.ceil(payload.length / CHUNK);
  const frames = Array.from({ length: n }, (_, i) => `${FRAME_PREFIX}|${sid}|${i + 1}|${n}|${payload.slice(i * CHUNK, (i + 1) * CHUNK)}`);
  return { frames, words: sessionWords(pk, cipherText) };
}

/** Dispositivo nuevo: junta los cuadros en cualquier orden, ignora repetidos y los de otra sesión. */
export class Receiver {
  #sid: string | null = null;
  #total = 0;
  #parts = new Map<number, string>();
  readonly #offer: Offer;

  constructor(offer: Offer) {
    this.#offer = offer;
  }

  get received(): number {
    return this.#parts.size;
  }

  get total(): number {
    return this.#total;
  }

  get complete(): boolean {
    return this.#total > 0 && this.#parts.size === this.#total;
  }

  /** Devuelve true si el cuadro era nuevo. */
  add(text: string): boolean {
    const m = /^PQKT1\|([0-9a-f]{8})\|(\d{1,4})\|(\d{1,4})\|([A-Za-z0-9_-]+)$/.exec(text.trim());
    if (!m) return false;
    const [, sid, iStr, nStr, chunk] = m;
    const i = Number(iStr);
    const n = Number(nStr);
    if (n < 1 || i < 1 || i > n) return false;
    if (this.#sid && sid !== this.#sid) return false;
    if (!this.#sid) {
      this.#sid = sid!;
      this.#total = n;
    }
    if (n !== this.#total || this.#parts.has(i)) return false;
    this.#parts.set(i, chunk!);
    return true;
  }

  /** Descifra. Las palabras tienen que coincidir con las que muestra el otro dispositivo. */
  finish(): { file: VaultFile; words: string } {
    if (!this.complete || !this.#sid) throw new Error('Faltan partes.');
    const bytes = fromBase64Url(Array.from({ length: this.#total }, (_, k) => this.#parts.get(k + 1)!).join(''));
    const ct = bytes.slice(0, KEM_CT_LEN);
    const nonce = bytes.slice(KEM_CT_LEN, KEM_CT_LEN + NONCE_LEN);
    const body = bytes.slice(KEM_CT_LEN + NONCE_LEN);
    const ss = decapsulate(ct, this.#offer.secretKey);
    const key = hkdf(ss, ct, 'postqkey/v1/transfer-key');
    ss.fill(0);
    try {
      const pt = open(key, { nonce, ct: body }, aad(this.#sid));
      const file = validateVaultFile(JSON.parse(new TextDecoder().decode(pt)));
      return { file, words: sessionWords(this.#offer.publicKey, ct) };
    } catch (e) {
      throw new Error('No se pudo descifrar: el código no corresponde a este dispositivo.', { cause: e });
    } finally {
      key.fill(0);
    }
  }
}
