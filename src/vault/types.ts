import type { Argon2Params } from '../crypto/kdf';

export type SlotKind = 'passphrase+keyfile' | 'passphrase' | 'recovery' | 'fido2-prf';

/** Una ranura guarda una copia de la clave de bóveda (VK) envuelta con la clave de esa forma de desbloqueo. */
export interface SlotRecord {
  id: string;
  kind: SlotKind;
  label: string;
  salt: string;
  nonce: string;
  wrapped: string;
  createdAt: string;
  /** Solo FIDO2: id de la credencial WebAuthn en base64. */
  credentialId?: string;
}

export interface EntryRecord {
  id: string;
  /** Se incrementa en cada cambio y forma parte del AAD. */
  rev: number;
  nonce: string;
  ct: string;
}

/** Archivo de bóveda: todo lo sensible va cifrado. Es seguro guardarlo en la nube o en un pendrive. */
export interface VaultFile {
  format: 'postqkey-vault';
  version: 1;
  id: string;
  createdAt: string;
  kdf: Argon2Params;
  slots: SlotRecord[];
  entries: EntryRecord[];
  /** Identidad post-cuántica: claves públicas en claro, semilla privada cifrada con VK. Se crea la primera vez que se usa. */
  identity?: { kem: string; ed: string; dsa: string; nonce: string; sealedSeed: string };
  /** Contador que sube en cada guardado; detecta copias viejas. */
  seq?: number;
  /** Cuándo se guardó esta copia (ISO 8601). Firmado desde el formato de firma 2. */
  savedAt?: string;
  /** 2: la firma cubre también formato, versión, fechas. Sin este campo, formato de firma 1. */
  sigVersion?: 2;
  /** Firma híbrida Ed25519 + ML-DSA-65 sobre el contenido y el contador. */
  signature?: { ed: string; dsa: string };
}

/** Cómo se rota la clave de esta cuenta. */
export type RotationTier = 'auto' | 'guided' | 'manual';

export interface Entry {
  id: string;
  title: string;
  username: string;
  password: string;
  url: string;
  notes: string;
  /** ISO 8601. */
  passwordChangedAt: string;
  tier: RotationTier;
  usesPasskey: boolean;
  history: { password: string; replacedAt: string }[];
}

export type NewEntry = Omit<Entry, 'id' | 'history' | 'passwordChangedAt'> & { passwordChangedAt?: string };
