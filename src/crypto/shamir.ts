/**
 * Reparto de secreto de Shamir sobre GF(2^8) (polinomio de AES, 0x11B).
 * Con `threshold` partes se reconstruye el secreto; con una menos no se obtiene información alguna
 * (seguridad teórica de la información, no depende de supuestos computacionales).
 */
import { concat, fromHex, randomBytes, toHex, wipe } from './bytes';
import { sha256 } from '@noble/hashes/sha2.js';

const EXP = new Uint8Array(512);
const LOG = new Uint8Array(256);
(() => {
  let x = 1;
  for (let i = 0; i < 255; i++) {
    EXP[i] = x;
    LOG[x] = i;
    // multiplicar por el generador 3: x*2 xor x, reducido módulo 0x11B
    x ^= (x << 1) ^ (x & 0x80 ? 0x11b : 0);
    x &= 0xff;
  }
  for (let i = 255; i < 512; i++) EXP[i] = EXP[i - 255]!;
})();

const mul = (a: number, b: number): number => (a === 0 || b === 0 ? 0 : EXP[LOG[a]! + LOG[b]!]!);
const div = (a: number, b: number): number => {
  if (b === 0) throw new Error('división por cero en GF(256)');
  return a === 0 ? 0 : EXP[LOG[a]! + 255 - LOG[b]!]!;
};

export interface Share {
  x: number;
  y: Uint8Array;
}

export function split(secret: Uint8Array, shares: number, threshold: number): Share[] {
  if (threshold < 2 || threshold > shares || shares > 255) throw new RangeError('parámetros de Shamir inválidos');
  const out: Share[] = Array.from({ length: shares }, (_, i) => ({ x: i + 1, y: new Uint8Array(secret.length) }));
  const coeffs = new Uint8Array(threshold);
  for (let byte = 0; byte < secret.length; byte++) {
    coeffs[0] = secret[byte]!;
    coeffs.set(randomBytes(threshold - 1), 1);
    for (const share of out) {
      // Horner: evalúa el polinomio en x
      let acc = 0;
      for (let k = threshold - 1; k >= 0; k--) acc = mul(acc, share.x) ^ coeffs[k]!;
      share.y[byte] = acc;
    }
  }
  wipe(coeffs);
  return out;
}

/** Interpolación de Lagrange en x = 0. Las partes deben ser distintas y del mismo largo. */
export function combine(parts: Share[]): Uint8Array {
  if (parts.length < 2) throw new Error('se necesitan al menos 2 partes');
  const xs = new Set(parts.map((p) => p.x));
  if (xs.size !== parts.length || parts.some((p) => !Number.isInteger(p.x) || p.x < 1 || p.x > 255)) {
    throw new Error('partes repetidas o inválidas');
  }
  const len = parts[0]!.y.length;
  if (parts.some((p) => p.y.length !== len)) throw new Error('las partes tienen largos distintos');
  const secret = new Uint8Array(len);
  for (let byte = 0; byte < len; byte++) {
    let acc = 0;
    for (const pi of parts) {
      let basis = 1;
      for (const pj of parts) if (pj.x !== pi.x) basis = mul(basis, div(pj.x, pj.x ^ pi.x));
      acc ^= mul(pi.y[byte]!, basis);
    }
    secret[byte] = acc;
  }
  return secret;
}

/** Formato imprimible: PQK1-<x>-<datos hex>-<checksum>. El checksum detecta errores de tipeo, no es secreto. */
export function encodeShare(s: Share): string {
  const body = concat(new Uint8Array([s.x]), s.y);
  const check = toHex(sha256(body).slice(0, 4));
  return `PQK1-${s.x}-${toHex(s.y)}-${check}`;
}

export function decodeShare(text: string): Share {
  const m = /^PQK1-(\d{1,3})-([0-9a-f]+)-([0-9a-f]{8})$/i.exec(text.trim().replace(/\s+/g, ''));
  if (!m) throw new Error('formato de parte inválido');
  const x = Number(m[1]);
  // x vive en GF(256) sin el cero: 1 a 255. Sin este control, "PQK1-256-…" se truncaba a 0 al armar el checksum.
  if (!Number.isInteger(x) || x < 1 || x > 255) throw new Error('formato de parte inválido');
  const y = fromHex(m[2]!);
  const body = concat(new Uint8Array([x]), y);
  if (toHex(sha256(body).slice(0, 4)) !== m[3]!.toLowerCase()) throw new Error('la parte tiene un error de tipeo');
  return { x, y };
}
