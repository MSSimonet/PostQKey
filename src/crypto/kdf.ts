/**
 * Derivación de claves.
 * - Argon2id (RFC 9106) para frases elegidas por personas: resistente a GPU y ASIC por consumo de memoria.
 * - HKDF-SHA-256 (RFC 5869) para material que ya tiene entropía alta (archivo del pendrive, código de recuperación,
 *   salida PRF de una llave FIDO2) y para separar dominios con distintos valores de `info`.
 */
import { argon2id as argon2idWasm } from 'hash-wasm';
import { hkdf as nobleHkdf } from '@noble/hashes/hkdf.js';
import { sha256 } from '@noble/hashes/sha2.js';
import { utf8 } from './bytes';

export interface Argon2Params {
  /** Memoria en KiB. */
  memoryKiB: number;
  /** Pasadas sobre la memoria. */
  iterations: number;
  parallelism: number;
}

/** Piso del proyecto: 64 MiB y 3 pasadas, por encima de la recomendación mínima de OWASP (19 MiB, 2 pasadas). */
export const ARGON2_FLOOR: Argon2Params = { memoryKiB: 64 * 1024, iterations: 3, parallelism: 1 };

/**
 * Techo: un archivo manipulado no puede pedir 4 GiB de memoria o millones de pasadas para colgar el dispositivo.
 * Queda muy por encima de lo que elige la calibración (como mucho 256 MiB).
 */
export const ARGON2_CEILING: Argon2Params = { memoryKiB: 1024 * 1024, iterations: 16, parallelism: 4 };

export function assertParams(p: Argon2Params): void {
  const ints = [p?.memoryKiB, p?.iterations, p?.parallelism].every((n) => Number.isSafeInteger(n));
  if (!ints || p.memoryKiB < ARGON2_FLOOR.memoryKiB || p.iterations < ARGON2_FLOOR.iterations || p.parallelism < 1) {
    throw new Error('parámetros de Argon2id por debajo del piso de seguridad');
  }
  if (p.memoryKiB > ARGON2_CEILING.memoryKiB || p.iterations > ARGON2_CEILING.iterations || p.parallelism > ARGON2_CEILING.parallelism) {
    throw new Error('parámetros de Argon2id fuera de rango');
  }
}

export async function argon2id(password: Uint8Array, salt: Uint8Array, p: Argon2Params): Promise<Uint8Array> {
  return argon2idWasm({
    password,
    salt,
    iterations: p.iterations,
    memorySize: p.memoryKiB,
    parallelism: p.parallelism,
    hashLength: 32,
    outputType: 'binary',
  });
}

export function hkdf(ikm: Uint8Array, salt: Uint8Array, info: string, length = 32): Uint8Array {
  return nobleHkdf(sha256, ikm, salt, utf8(info), length);
}

/** Etiquetas de separación de dominio. Cambiar una invalida todas las bóvedas existentes. */
export const INFO = {
  passphraseKek: 'postqkey/v1/kek/passphrase',
  passphraseKeyfileKek: 'postqkey/v1/kek/passphrase+keyfile',
  recoveryKek: 'postqkey/v1/kek/recovery',
  fidoPrfKek: 'postqkey/v1/kek/fido2-prf',
} as const;

/**
 * Calibra Argon2id en este dispositivo: sube la memoria desde el piso hasta acercarse a la meta de tiempo.
 * Nunca baja del piso, aunque el dispositivo sea lento.
 */
export async function calibrate(targetMs = 1000, maxMemoryKiB = 256 * 1024): Promise<Argon2Params> {
  const salt = new Uint8Array(16);
  let params = { ...ARGON2_FLOOR };
  for (;;) {
    const t0 = performance.now();
    await argon2id(utf8('calibración'), salt, params);
    const elapsed = performance.now() - t0;
    const next = params.memoryKiB * 2;
    if (elapsed * 2 > targetMs || next > maxMemoryKiB) return params;
    params = { ...params, memoryKiB: next };
  }
}
