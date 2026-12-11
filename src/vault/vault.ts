/**
 * Bóveda con ranuras de desbloqueo (envelope encryption, al estilo LUKS).
 *
 *   ranura ──(KEK derivada)──▶ desenvuelve VK ──▶ descifra cada entrada
 *
 * Agregar o quitar una ranura no recifra las entradas. VK solo existe en memoria mientras la bóveda está abierta.
 */
import { open, seal } from '../crypto/aead';
import { concat, equalConstantTime, fromBase64, randomBytes, toBase64, utf8, wipe } from '../crypto/bytes';
import { type Argon2Params, ARGON2_FLOOR, INFO, argon2id as defaultArgon2, assertParams, hkdf } from '../crypto/kdf';
import { normalizePhrase, newRecoveryCode, recoveryCodeToEntropy } from '../crypto/words';
import type { Entry, EntryRecord, NewEntry, SlotKind, SlotRecord, VaultFile } from './types';
import { type Identity, identityFromSeed, sign, verify } from '../crypto/pq';
import { sha256 } from '@noble/hashes/sha2.js';

export type Argon2Fn = (password: Uint8Array, salt: Uint8Array, p: Argon2Params) => Promise<Uint8Array>;

export const KEYFILE_LEN = 32;
export const MIN_WORDS_WITHOUT_KEYFILE = 8;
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
const identityAad = (vaultId: string) => `postqkey/v1/identity|${vaultId}`;

/** JSON canónico: claves ordenadas, así el resumen no depende de cómo se guardó o copió el archivo. */
export function canonicalJson(v: unknown): string {
  if (Array.isArray(v)) return `[${v.map(canonicalJson).join(',')}]`;
  if (v && typeof v === 'object') {
    const o = v as Record<string, unknown>;
    return `{${Object.keys(o)
      .filter((k) => o[k] !== undefined)
      .sort()
      .map((k) => `${JSON.stringify(k)}:${canonicalJson(o[k])}`)
      .join(',')}}`;
  }
  return JSON.stringify(v ?? null);
}

/**
 * Resumen de todo lo que importa del archivo, en orden fijo. La firma cubre esto.
 * Formato de firma 2: suma formato, versión, fecha de creación y fecha de guardado.
 * El formato 1 se sigue aceptando para copias firmadas antes; al guardar de nuevo pasan al 2.
 */
export function fileDigest(f: VaultFile): Uint8Array {
  const pubs = f.identity ? [f.identity.kem, f.identity.ed, f.identity.dsa] : null;
  const body =
    f.sigVersion === 2
      ? canonicalJson(['postqkey/v2/file', f.format, f.version, f.id, f.createdAt, f.savedAt ?? null, f.seq ?? 0, f.kdf, f.slots, f.entries, pubs])
      : canonicalJson(['postqkey/v1/file', f.id, f.seq ?? 0, f.kdf, f.slots, f.entries, pubs]);
  return sha256(utf8(body));
}

export class TamperedFileError extends Error {
  constructor(message = 'La firma del archivo no coincide: alguien lo modificó.') {
    super(message);
    this.name = 'TamperedFileError';
  }
}

/**
 * Un archivo sin firma se rechaza siempre. Si se aceptara, quien pueda escribir el archivo (la nube, el pendrive)
 * borraría la firma y el contador y con eso podría quitar entradas o volver a versiones viejas sin que se note.
 */
export class UnsignedFileError extends TamperedFileError {
  constructor() {
    super('Este archivo no tiene firma. Puede ser una copia alterada o de una versión muy vieja de PostQKey.');
    this.name = 'UnsignedFileError';
  }
}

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
  // Sin pendrive, la frase es el único secreto: 8 palabras (88 bits) como mínimo.
  if (!opts.keyfile && normalizePhrase(opts.passphrase).split(' ').length < MIN_WORDS_WITHOUT_KEYFILE) {
    throw new Error(`Sin pendrive, la frase tiene que tener al menos ${MIN_WORDS_WITHOUT_KEYFILE} palabras.`);
  }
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
  const vault = new UnlockedVault(file, vk, argon2);
  // Firmada desde el primer momento: no existe ningún archivo legítimo sin firma.
  vault.signedFile();
  return { vault, recoveryWords: recovery.words, recoveryEntropy: recovery.entropy };
}

export function validateVaultFile(data: unknown): VaultFile {
  const f = data as VaultFile;
  if (
    !f || typeof f !== 'object' || f.format !== 'postqkey-vault' || f.version !== 1 || typeof f.id !== 'string' ||
    !Array.isArray(f.slots) || !Array.isArray(f.entries) || !f.kdf || typeof f.kdf !== 'object'
  ) {
    throw new Error('El archivo no es una bóveda de PostQKey válida.');
  }
  if (f.seq !== undefined && (!Number.isSafeInteger(f.seq) || f.seq < 0)) throw new Error('El archivo no es una bóveda de PostQKey válida.');
  if (f.sigVersion !== undefined && f.sigVersion !== 2) throw new Error('El archivo no es una bóveda de PostQKey válida.');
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
      const vault = new UnlockedVault(structuredClone(file), vk, argon2);
      vault.verifySignature();
      return vault;
    } catch (e) {
      if (e instanceof TamperedFileError) throw e;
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
  #identity: Identity | null = null;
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

  /**
   * Vuelve a pedir una forma de abrir antes de una operación sensible (exportar, compartir, pasar a otro
   * dispositivo). Es correcta solo si desenvuelve exactamente la misma VK que está abierta.
   */
  async verifyCredentials(cred: Credentials, slotId?: string): Promise<boolean> {
    const vk = this.#key();
    for (const slot of this.#file.slots.filter((s) => s.kind === cred.kind && (!slotId || s.id === slotId))) {
      const kek = await deriveKek(cred, fromBase64(slot.salt), this.#file.kdf, this.#argon2);
      try {
        const got = open(kek, { nonce: fromBase64(slot.nonce), ct: fromBase64(slot.wrapped) }, slotAad(this.#file.id, slot));
        const ok = equalConstantTime(got, vk);
        wipe(got);
        if (ok) return true;
      } catch {
        // probar la siguiente ranura
      } finally {
        wipe(kek);
      }
    }
    return false;
  }

  #key(): Uint8Array {
    if (!this.#vk) throw new Error('La bóveda está bloqueada.');
    return this.#vk;
  }

  /** Copia serializable, solo con texto cifrado. */
  toFile(): VaultFile {
    return structuredClone(this.#file);
  }

  /** Identidad post-cuántica de la bóveda. La primera vez se crea y su semilla queda cifrada con VK. */
  identity(): Identity {
    if (this.#identity) return this.#identity;
    const vk = this.#key();
    const stored = this.#file.identity;
    let seed: Uint8Array;
    if (stored) {
      seed = open(vk, { nonce: fromBase64(stored.nonce), ct: fromBase64(stored.sealedSeed) }, identityAad(this.#file.id));
    } else {
      seed = randomBytes(32);
    }
    const id = identityFromSeed(seed);
    if (stored) {
      // La clave pública guardada tiene que corresponder a la semilla: si no, alguien cambió el archivo.
      if (stored.ed !== toBase64(id.pub.ed) || stored.dsa !== toBase64(id.pub.dsa) || stored.kem !== toBase64(id.pub.kem)) {
        throw new TamperedFileError();
      }
    } else {
      const { nonce, ct } = seal(vk, seed, identityAad(this.#file.id));
      this.#file.identity = { kem: toBase64(id.pub.kem), ed: toBase64(id.pub.ed), dsa: toBase64(id.pub.dsa), nonce: toBase64(nonce), sealedSeed: toBase64(ct) };
    }
    wipe(seed);
    this.#identity = id;
    return id;
  }

  /** Sube el contador y firma. Usar para cada guardado. */
  signedFile(): VaultFile {
    const id = this.identity();
    this.#file.seq = (this.#file.seq ?? 0) + 1;
    this.#file.savedAt = now();
    this.#file.sigVersion = 2;
    delete this.#file.signature;
    const s = sign(fileDigest(this.#file), id);
    this.#file.signature = { ed: toBase64(s.ed), dsa: toBase64(s.dsa) };
    return this.toFile();
  }

  /** La firma es obligatoria y tiene que ser válida con la identidad de esta misma bóveda. */
  verifySignature(): void {
    const f = this.#file;
    if (!f.signature || !f.identity) throw new UnsignedFileError();
    const pub = this.identity().pub;
    const unsigned = { ...f, signature: undefined };
    const ok = verify({ ed: fromBase64(f.signature.ed), dsa: fromBase64(f.signature.dsa) }, fileDigest(unsigned), pub);
    if (!ok) throw new TamperedFileError();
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

  /**
   * "Recifrar todo": nueva clave de bóveda (VK). Sirve cuando se perdió una llave o un pendrive, o si se sospecha
   * que alguien vio la VK: las copias viejas del archivo siguen abriendo con lo de antes, pero todo lo que se guarde
   * desde ahora queda fuera de su alcance.
   *
   * Hace falta la forma de abrir principal (para crear su ranura nueva). El kit de emergencia se reemplaza por uno
   * nuevo y las llaves FIDO2 se quitan: hay que volver a registrarlas, porque solo la llave física puede envolver la
   * VK nueva. La identidad post-cuántica (y su huella) se conserva.
   */
  async rekey(main: Extract<Credentials, { kind: 'passphrase' | 'passphrase+keyfile' }>): Promise<{ words: string; entropy: Uint8Array }> {
    const oldVk = this.#key();
    if (!(await this.verifyCredentials(main))) throw new WrongCredentialsError();
    const id = this.identity();
    const entries = this.list();
    const seedSealed = this.#file.identity!;
    const seed = open(oldVk, { nonce: fromBase64(seedSealed.nonce), ct: fromBase64(seedSealed.sealedSeed) }, identityAad(this.#file.id));
    const newVk = randomBytes(32);
    const recovery = newRecoveryCode();
    const kdf = this.#file.kdf;
    const label = main.kind === 'passphrase+keyfile' ? 'Frase + pendrive' : 'Solo frase';
    const slots = [
      await makeSlot(this.#file.id, newVk, main, label, kdf, this.#argon2),
      await makeSlot(this.#file.id, newVk, { kind: 'recovery', entropy: recovery.entropy }, 'Kit de emergencia', kdf, this.#argon2),
    ];
    // A partir de acá no hay más operaciones que puedan fallar a mitad de camino: se arma todo y se reemplaza junto.
    const sealedSeed = seal(newVk, seed, identityAad(this.#file.id));
    wipe(seed);
    this.#vk = newVk;
    const records = entries.map((e) => {
      const rev = (this.#file.entries.find((r) => r.id === e.id)?.rev ?? 0) + 1;
      return this.#write(e, rev);
    });
    this.#file.slots = slots;
    this.#file.entries = records;
    this.#file.identity = { ...seedSealed, nonce: toBase64(sealedSeed.nonce), sealedSeed: toBase64(sealedSeed.ct) };
    wipe(oldVk);
    this.#identity = id;
    return recovery;
  }

  /** @internal Ver exportKeyForSession. */
  exportKey(): Uint8Array {
    return this.#key().slice();
  }

  lock(): void {
    wipe(this.#vk ?? undefined);
    this.#vk = null;
    if (this.#identity) wipe(this.#identity.kemSecret, this.#identity.edSecret, this.#identity.dsaSecret);
    this.#identity = null;
  }
}

/**
 * Copia de VK para guardarla en la memoria de sesión de la extensión de navegador.
 * Solo para ese uso: quien la recibe es responsable de borrarla.
 */
export function exportKeyForSession(v: UnlockedVault): Uint8Array {
  return v.exportKey();
}

export type { SlotKind };
