/**
 * Consulta de filtraciones con k-anonimato (Have I Been Pwned, Pwned Passwords).
 * Solo salen del dispositivo los primeros 5 caracteres del SHA-1; el servicio devuelve cientos de sufijos
 * y la comparación se hace acá. Con "Add-Padding" la respuesta tiene tamaño parejo y no delata el prefijo.
 */
import { sha1 } from '@noble/hashes/legacy.js';
import { toHex, utf8 } from '../crypto/bytes';

export function splitHash(password: string): { prefix: string; suffix: string } {
  const h = toHex(sha1(utf8(password))).toUpperCase();
  return { prefix: h.slice(0, 5), suffix: h.slice(5) };
}

export function countInRange(body: string, suffix: string): number {
  for (const line of body.split('\n')) {
    const [s, n] = line.trim().split(':');
    if (s === suffix) return Number(n) || 0;
  }
  return 0;
}

export async function timesPwned(password: string, fetchFn: typeof fetch = fetch): Promise<number> {
  const { prefix, suffix } = splitHash(password);
  const res = await fetchFn(`https://api.pwnedpasswords.com/range/${prefix}`, { headers: { 'Add-Padding': 'true' } });
  if (!res.ok) throw new Error(`No se pudo consultar filtraciones (${res.status}).`);
  return countInRange(await res.text(), suffix);
}
