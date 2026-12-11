/**
 * Palabras en español (lista BIP-39 de 2048 palabras, 11 bits cada una).
 * - Frases de desbloqueo: palabras elegidas al azar por la app, nunca por la persona.
 * - Código de recuperación: 24 palabras = 256 bits de entropía + checksum (BIP-39).
 */
import { wordlist } from '@scure/bip39/wordlists/spanish.js';
import { entropyToMnemonic, mnemonicToEntropy, validateMnemonic } from '@scure/bip39';
import { randomBytes, randomInt } from './bytes';

export const BITS_PER_WORD = Math.log2(wordlist.length);

export function generatePassphrase(words = 6): string {
  if (words < 6) throw new RangeError('mínimo 6 palabras (66 bits)');
  return Array.from({ length: words }, () => wordlist[randomInt(wordlist.length)]!).join(' ');
}

/** Normaliza lo que tipea la persona: minúsculas, sin tildes extra ni espacios dobles. */
export function normalizePhrase(input: string): string {
  return input.normalize('NFKD').replace(/[̀-ͯ]/g, '').toLowerCase().trim().split(/\s+/).join(' ');
}

export function newRecoveryCode(): { words: string; entropy: Uint8Array } {
  const entropy = randomBytes(32);
  return { words: entropyToMnemonic(entropy, wordlist), entropy };
}

export function recoveryCodeToEntropy(words: string): Uint8Array {
  const normalized = words.normalize('NFKD').toLowerCase().trim().split(/\s+/).join(' ');
  if (!validateMnemonic(normalized, wordlist)) throw new Error('código de recuperación inválido');
  return mnemonicToEntropy(normalized, wordlist);
}
