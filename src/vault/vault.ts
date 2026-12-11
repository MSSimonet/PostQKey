/**
 * Bóveda con ranuras de desbloqueo (envelope encryption, al estilo LUKS).
 *
 *   ranura ──(KEK derivada)──▶ desenvuelve VK ──▶ descifra cada entrada
 *
 * Agregar o quitar una ranura no recifra las entradas. VK solo existe en memoria mientras la bóveda está abierta.
 */
import { open, seal } from '../crypto/aead';
import { concat, fromBase64, randomBytes, toBase64, utf8, wipe } from '../crypto/bytes';
import { type Argon2Params, ARGON2_FLOOR, INFO, argon2id as defaultArgon2, assertParams, hkdf } from '../crypto/kdf';
import { normalizePhrase, newRecoveryCode, recoveryCodeToEntropy } from '../crypto/words';
import type { Entry, EntryRecord, NewEntry, SlotKind, SlotRecord, VaultFile } from './types';

export type Argon2Fn = (password: Uint8Array, salt: Uint8Array, p: Argon2Params) => Promise<Uint8Array>;

export const KEYFILE_LEN = 32;
const KEYFILE_HEADER = 'POSTQKEY-KEYFILE-V1';

export class WrongCredentialsError extends Error {
  constructor() {
    super('No se pudo abrir la bóveda: la frase, el archivo o el código no coinciden.');
    this.name = 'WrongCredentialsError';
  }
}

/** Llaves FIDO2 registradas en un archivo, para pedirle a la que se toque que evalúe PRF. */
export function fidoKeys(file: VaultFile): { slotId: string; credentialId: string; salt: Uint8Array; label: string }[] {
  return file.slots
    .filter((s) => s.kind === 'fido2-prf' && s.credentialId)
    .map((s) => ({ slotId: s.id, credentialId: s.credentialId!, salt: fromBase64(s.salt), label: s.label }));
}

const slotAad = (vaultId: string, s: Pick<SlotRecord, 'id' | 'kind'>) => `postqkey/v1/slot|${vaultId}|${s.id}|${s.kind}`;
const entryAad = (vaultId: string, id: string, rev: number) => `postqkey/v1/entry|${vaultId}|${id}|${rev}`;
const now = () => new Date().toISOString();

// ---------------------------------------------------------------------------------------------------------------
// Archivo de clave del pendrive

export function newKeyfile(): { bytes: Uint8Array; text: string } {
  const bytes = randomBytes(KEYFILE_LEN);
  return { bytes, text: `${KEYFILE_HEADER}\n${toBase64(bytes)}\n` };
}

export function parseKeyfile(text: string): Uint8Array {
  const [header, body] = text.trim().split(/\r?\n/);
  if (header !== KEYFILE_HEADER || !body) throw new Error('Este archivo no es una llave de PostQKey.');
  const bytes = fromBase64(body.trim());
  if (bytes.length !== KEYFILE_LEN) throw new Error('El archivo de llave está dañado.');
  return bytes;
}

// ---------------------------------------------------------------------------------------------------------------
// Derivación de la clave de cada ranura (KEK)

export type Credentials =
  | { kind: 'passphrase+keyfile'; passphrase: string; keyfile: Uint8Array }
  | { kind: 'passphrase'; passphrase: string }
  | { kind: 'recovery'; entropy: Uint8Array }
  | { kind: 'fido2-prf'; prfOutput: Uint8Array };

async function deriveKek(cred: Credentials, salt: Uint8Array, kdf: Argon2Params, argon2: Argon2Fn): Promise<Uint8Array> {
  switch (cred.kind) {
    case 'passphrase+keyfile': {
      const stretched = await argon2(utf8(normalizePhrase(cred.passphrase)), salt, kdf);
      const ikm = concat(stretched, cred.keyfile);
      const kek = hkdf(ikm, salt, INFO.passphraseKeyfileKek);
      wipe(stretched, ikm);
      return kek;
    }
    case 'passphrase': {
      const stretched = await argon2(utf8(normalizePhrase(cred.passphrase)), salt, kdf);
      const kek = hkdf(stretched, salt, INFO.passphraseKek);
      wipe(stretched);
      return kek;
    }
    case 'recovery':
      if (cred.entropy.length !== 32) throw new Error('código de recuperación de 256 bits requerido');
      return hkdf(cred.entropy, salt, INFO.recoveryKek);
    case 'fido2-prf':
      if (cred.prfOutput.length !== 32) throw new Error('salida PRF de 32 bytes requerida');
      return hkdf(cred.prfOutput, salt, INFO.fidoPrfKek);
  }
}

async function makeSlot(
  vaultId: string,
  vk: Uint8Array,
  cred: Credentials,
  label: string,
  kdf: Argon2Params,
  argon2: Argon2Fn,
  extra: Partial<SlotRecord> = {},
): Promise<SlotRecord> {
  const id = crypto.randomUUID();
  const salt = extra.salt ? fromBase64(extra.salt) : randomBytes(32);
  const kek = await deriveKek(cred, salt, kdf, argon2);
  const { nonce, ct } = seal(kek, vk, slotAad(vaultId, { id, kind: cred.kind }));
  wipe(kek);
  return {
    ...extra,
    id,
    kind: cred.kind,
    label,
    salt: toBase64(salt),
    nonce: toBase64(nonce),
    wrapped: toBase64(ct),
    createdAt: now(),
  };
}

// ---------------------------------------------------------------------------------------------------------------
// Crear y abrir

export interface CreateOptions {
  passphrase: string;
  /** Si se omite, la ranura principal es "solo frase" (modo débil, avisado en la interfaz). */
  keyfile?: Uint8Array;
  kdf?: Argon2Params;
  argon2?: Argon2Fn;
}

export interface Created {
  vault: UnlockedVault;
  /** 24 palabras para el kit de emergencia. Se muestra una sola vez. */
  recoveryWords: string;
  /** Entropía del código, para repartirla con Shamir si la persona lo elige. Borrar después de usar. */
  recoveryEntropy: Uint8Array;
}

export async function createVault(opts: CreateOptions): Promise<Created> {
  const kdf = opts.kdf ?? ARGON2_FLOOR;
  assertParams(kdf);
  const argon2 = opts.argon2 ?? defaultArgon2;
  const id = crypto.randomUUID();
  const vk = randomBytes(32);

  const main: Credentials = opts.keyfile
    ? { kind: 'passphrase+keyfile', passphrase: opts.passphrase, keyfile: opts.keyfile }
    : { kind: 'passphrase', passphrase: opts.passphrase };
  const recovery = newRecoveryCode();

  const slots = [
    await makeSlot(id, vk, main, opts.keyfile ? 'Frase + pendrive' : 'Solo frase', kdf, argon2),
    await makeSlot(id, vk, { kind: 'recovery', entropy: recovery.entropy }, 'Kit de emergencia', kdf, argon2),
  ];
  const file: VaultFile = { format: 'postqkey-vault', version: 1, id, createdAt: now(), kdf, slots, entries: [] };
  return { vault: new UnlockedVault(file, vk, argon2), recoveryWords: recovery.words, recoveryEntropy: recovery.entropy };
}

export function validateVaultFile(data: unknown): VaultFile {
  const f = data as VaultFile;
  if (!f || f.format !== 'postqkey-vault' || f.version !== 1 || !Array.isArray(f.slots) || !Array.isArray(f.entries)) {
    throw new Error('El archivo no es una bóveda de PostQKey válida.');
  }
  assertParams(f.kdf);
  return f;
}

/**
 * Prueba las ranuras del tipo correspondiente (o solo `slotId`, si se indica, como con una llave FIDO2 concreta).
 * Un fallo de autenticación AEAD significa credenciales incorrectas.
 */
export async function unlockVault(
  file: VaultFile,
  cred: Credentials,
  argon2: Argon2Fn = defaultArgon2,
  slotId?: string,
): Promise<UnlockedVault> {
  validateVaultFile(file);
  for (const slot of file.slots.filter((s) => s.kind === cred.kind && (!slotId || s.id === slotId))) {
    const kek = await deriveKek(cred, fromBase64(slot.salt), file.kdf, argon2);
    try {
      const vk = open(kek, { nonce: fromBase64(slot.nonce), ct: fromBase64(slot.wrapped) }, slotAad(file.id, slot));
      return new UnlockedVault(structuredClone(file), vk, argon2);
    } catch {
      // probar la siguiente ranura
    } finally {
      wipe(kek);
    }
  }
  throw new WrongCredentialsError();
}

export const unlockWithRecoveryWords = (file: VaultFile, words: string, argon2?: Argon2Fn) =>
  unlockVault(file, { kind: 'recovery', entropy: recoveryCodeToEntropy(words) }, argon2);

// ---------------------------------------------------------------------------------------------------------------
// Bóveda abierta

export class UnlockedVault {
  #file: VaultFile;
  #vk: Uint8Array | null;
  readonly #argon2: Argon2Fn;

  constructor(file: VaultFile, vk: Uint8Array, argon2: Argon2Fn) {
    this.#file = file;
    this.#vk = vk;
    this.#argon2 = argon2;
  }

  get id(): string {
    return this.#file.id;
  }

  get slots(): readonly Omit<SlotRecord, 'wrapped' | 'nonce' | 'salt'>[] {
    return this.#file.slots.map(({ id, kind, label, createdAt, credentialId }) => ({ id, kind, label, createdAt, credentialId }));
  }

  get isLocked(): boolean {
    return this.#vk === null;
  }

  #key(): Uint8Array {
    if (!this.#vk) throw new Error('La bóveda está bloqueada.');
    return this.#vk;
  }

  /** Copia serializable, solo con texto cifrado. */
  toFile(): VaultFile {
    return structuredClone(this.#file);
  }

  list(): Entry[] {
    const vk = this.#key();
    return this.#file.entries.map((r) => {
      const pt = open(vk, { nonce: fromBase64(r.nonce), ct: fromBase64(r.ct) }, entryAad(this.#file.id, r.id, r.rev));
      return JSON.parse(new TextDecoder().decode(pt)) as Entry;
    });
  }

  get(id: string): Entry | undefined {
    return this.list().find((e) => e.id === id);
  }

  #write(entry: Entry, rev: number): EntryRecord {
    const pt = utf8(JSON.stringify(entry));
    const { nonce, ct } = seal(this.#key(), pt, entryAad(this.#file.id, entry.id, rev));
    wipe(pt);
    return { id: entry.id, rev, nonce: toBase64(nonce), ct: toBase64(ct) };
  }

  add(input: NewEntry): Entry {
    const entry: Entry = { ...input, id: crypto.randomUUID(), history: [], passwordChangedAt: input.passwordChangedAt ?? now() };
    this.#file.entries.push(this.#write(entry, 1));
    return entry;
  }

  update(id: string, patch: Partial<Omit<Entry, 'id' | 'history'>>): Entry {
    const idx = this.#file.entries.findIndex((r) => r.id === id);
    const current = this.get(id);
    if (idx < 0 || !current) throw new Error('Entrada inexistente.');
    const next: Entry = { ...current, ...patch, id };
    if (patch.password !== undefined && patch.password !== current.password) {
      next.passwordChangedAt = patch.passwordChangedAt ?? now();
      // La clave anterior queda 30 días por si el cambio en el sitio falló a mitad de camino.
      const cutoff = Date.now() - 30 * 864e5;
      next.history = [{ password: current.password, replacedAt: now() }, ...current.history].filter(
        (h) => Date.parse(h.replacedAt) >= cutoff,
      );
    }
    this.#file.entries[idx] = this.#write(next, this.#file.entries[idx]!.rev + 1);
    return next;
  }

  remove(id: string): void {
    this.#file.entries = this.#file.entries.filter((r) => r.id !== id);
  }

  async addSlot(cred: Credentials, label: string, extra: Partial<SlotRecord> = {}): Promise<SlotRecord> {
    const slot = await makeSlot(this.#file.id, this.#key(), cred, label, this.#file.kdf, this.#argon2, extra);
    this.#file.slots.push(slot);
    return slot;
  }

  /** Nunca deja la bóveda sin una forma de abrirla que no sea el kit de emergencia. */
  removeSlot(id: string): void {
    const remaining = this.#file.slots.filter((s) => s.id !== id);
    if (!remaining.some((s) => s.kind !== 'recovery')) throw new Error('No se puede quitar la última forma de desbloqueo diaria.');
    this.#file.slots = this.#file.slots.filter((s) => s.id !== id);
  }

  /** Reemplaza el kit de emergencia (por ejemplo, si una parte de Shamir se perdió). */
  async rotateRecovery(): Promise<{ words: string; entropy: Uint8Array }> {
    const fresh = newRecoveryCode();
    const old = this.#file.slots.filter((s) => s.kind === 'recovery').map((s) => s.id);
    await this.addSlot({ kind: 'recovery', entropy: fresh.entropy }, 'Kit de emergencia');
    this.#file.slots = this.#file.slots.filter((s) => !old.includes(s.id));
    return fresh;
  }

  lock(): void {
    wipe(this.#vk ?? undefined);
    this.#vk = null;
  }
}

export type { SlotKind };
