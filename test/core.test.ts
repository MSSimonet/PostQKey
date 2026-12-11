import { describe, expect, it } from 'vitest';
import { argon2id as nobleArgon2id } from '@noble/hashes/argon2.js';
import { open, seal } from '../src/crypto/aead';
import { randomBytes, utf8 } from '../src/crypto/bytes';
import { combine, decodeShare, encodeShare, split } from '../src/crypto/shamir';
import { generatePassphrase, newRecoveryCode, normalizePhrase, recoveryCodeToEntropy } from '../src/crypto/words';
import {
  type Argon2Fn, TamperedFileError, WrongCredentialsError, createVault, newKeyfile, parseKeyfile, unlockVault, unlockWithRecoveryWords,
} from '../src/vault/vault';
import { ARGON2_FLOOR } from '../src/crypto/kdf';

// En tests usamos Argon2id con poca memoria para que corran rápido; el piso real se valida aparte.
const fastArgon2: Argon2Fn = async (pw, salt) => nobleArgon2id(pw, salt, { t: 1, m: 64, p: 1, dkLen: 32 });

describe('AEAD', () => {
  const key = randomBytes(32);
  it('ida y vuelta', () => {
    const s = seal(key, utf8('secreto'), 'ctx');
    expect(new TextDecoder().decode(open(key, s, 'ctx'))).toBe('secreto');
  });
  it('rechaza un AAD distinto (entrada cambiada de lugar)', () => {
    const s = seal(key, utf8('secreto'), 'entrada|1');
    expect(() => open(key, s, 'entrada|2')).toThrow();
  });
  it('rechaza un byte alterado', () => {
    const s = seal(key, utf8('secreto'), 'ctx');
    s.ct[0]! ^= 1;
    expect(() => open(key, s, 'ctx')).toThrow();
  });
  it('usa un nonce distinto cada vez', () => {
    expect(seal(key, utf8('x'), 'c').nonce).not.toEqual(seal(key, utf8('x'), 'c').nonce);
  });
});

describe('Shamir 2 de 3', () => {
  const secret = randomBytes(32);
  const shares = split(secret, 3, 2);
  it('cualquier par reconstruye el secreto', () => {
    for (const pair of [[0, 1], [0, 2], [1, 2]] as const) {
      expect(combine([shares[pair[0]]!, shares[pair[1]]!])).toEqual(secret);
    }
  });
  it('una sola parte no alcanza', () => {
    expect(() => combine([shares[0]!])).toThrow();
  });
  it('el formato imprimible detecta errores de tipeo', () => {
    const text = encodeShare(shares[0]!);
    expect(decodeShare(text)).toEqual(shares[0]);
    const typo = text.slice(0, 10) + (text[10] === 'a' ? 'b' : 'a') + text.slice(11);
    expect(() => decodeShare(typo)).toThrow(/tipeo/);
  });
  it('3 de 5 también funciona', () => {
    const s5 = split(secret, 5, 3);
    expect(combine([s5[4]!, s5[1]!, s5[2]!])).toEqual(secret);
  });
});

describe('Palabras', () => {
  it('genera frases de 6 palabras distintas', () => {
    const a = generatePassphrase(6);
    expect(a.split(' ')).toHaveLength(6);
    expect(generatePassphrase(6)).not.toBe(a);
  });
  it('rechaza frases de menos de 6 palabras', () => {
    expect(() => generatePassphrase(4)).toThrow();
  });
  it('normaliza tildes, mayúsculas y espacios', () => {
    expect(normalizePhrase('  Ábaco   CAMIÓN ')).toBe('abaco camion');
  });
  it('el código de 24 palabras vuelve a los mismos 32 bytes', () => {
    const { words, entropy } = newRecoveryCode();
    expect(words.split(' ')).toHaveLength(24);
    expect(recoveryCodeToEntropy(words)).toEqual(entropy);
  });
});

describe('Bóveda', () => {
  const passphrase = 'ábaco cometa nube faro trigo luna mar sol';
  const kdf = ARGON2_FLOOR;

  it('se abre con frase + pendrive y no con la frase sola', async () => {
    const kf = newKeyfile();
    const { vault } = await createVault({ passphrase, keyfile: kf.bytes, kdf, argon2: fastArgon2 });
    vault.add({ title: 'Booking', username: 'yo', password: 'vieja', url: 'https://booking.com', notes: '', tier: 'guided', usesPasskey: false });
    const file = vault.signedFile();

    const reopened = await unlockVault(file, { kind: 'passphrase+keyfile', passphrase: 'ABACO cometa nube faro trigo luna mar sol', keyfile: parseKeyfile(kf.text) }, fastArgon2);
    expect(reopened.list()[0]!.password).toBe('vieja');

    await expect(unlockVault(file, { kind: 'passphrase', passphrase }, fastArgon2)).rejects.toBeInstanceOf(WrongCredentialsError);
    await expect(
      unlockVault(file, { kind: 'passphrase+keyfile', passphrase, keyfile: randomBytes(32) }, fastArgon2),
    ).rejects.toBeInstanceOf(WrongCredentialsError);
  });

  it('el archivo no contiene texto plano', async () => {
    const { vault } = await createVault({ passphrase, kdf, argon2: fastArgon2 });
    vault.add({ title: 'ARCA', username: 'cuit-20123', password: 'SuperSecreta!', url: '', notes: '', tier: 'manual', usesPasskey: false });
    const json = JSON.stringify(vault.toFile());
    expect(json).not.toContain('SuperSecreta');
    expect(json).not.toContain('ARCA');
    expect(json).not.toContain('cuit-20123');
  });

  it('el kit de emergencia abre la bóveda, también repartido con Shamir', async () => {
    const { vault, recoveryWords, recoveryEntropy } = await createVault({ passphrase, kdf, argon2: fastArgon2 });
    const file = vault.toFile();
    expect((await unlockWithRecoveryWords(file, recoveryWords, fastArgon2)).id).toBe(file.id);

    const [a, , c] = split(recoveryEntropy, 3, 2);
    const rebuilt = combine([decodeShare(encodeShare(a!)), decodeShare(encodeShare(c!))]);
    expect((await unlockVault(file, { kind: 'recovery', entropy: rebuilt }, fastArgon2)).id).toBe(file.id);
  });

  it('cambiar la clave guarda la anterior en el historial', async () => {
    const { vault } = await createVault({ passphrase, kdf, argon2: fastArgon2 });
    const e = vault.add({ title: 'Mail', username: 'x', password: 'v1', url: '', notes: '', tier: 'guided', usesPasskey: false });
    const updated = vault.update(e.id, { password: 'v2' });
    expect(updated.history[0]!.password).toBe('v1');
    expect(vault.toFile().entries[0]!.rev).toBe(2);
  });

  it('detecta una entrada cambiada por otra (ataque de intercambio)', async () => {
    const { vault, recoveryWords } = await createVault({ passphrase, kdf, argon2: fastArgon2 });
    vault.add({ title: 'A', username: '', password: 'a', url: '', notes: '', tier: 'guided', usesPasskey: false });
    vault.add({ title: 'B', username: '', password: 'b', url: '', notes: '', tier: 'guided', usesPasskey: false });
    const file = vault.signedFile();
    const [ea, eb] = file.entries;
    file.entries[0] = { ...ea!, nonce: eb!.nonce, ct: eb!.ct };
    await expect(unlockWithRecoveryWords(file, recoveryWords, fastArgon2)).rejects.toBeInstanceOf(TamperedFileError);
  });

  it('detecta una versión vieja de una entrada (reversión)', async () => {
    const { vault, recoveryWords } = await createVault({ passphrase, kdf, argon2: fastArgon2 });
    const e = vault.add({ title: 'A', username: '', password: 'a1', url: '', notes: '', tier: 'guided', usesPasskey: false });
    const old = vault.signedFile().entries[0]!;
    vault.update(e.id, { password: 'a2' });
    const file = vault.signedFile();
    file.entries[0] = { ...old, rev: file.entries[0]!.rev };
    await expect(unlockWithRecoveryWords(file, recoveryWords, fastArgon2)).rejects.toBeInstanceOf(TamperedFileError);
    // Y la versión vieja completa de la entrada (con su rev original) tampoco pasa: la firma cubre todo.
    file.entries[0] = old;
    await expect(unlockWithRecoveryWords(file, recoveryWords, fastArgon2)).rejects.toBeInstanceOf(TamperedFileError);
  });

  it('una ranura FIDO2 (PRF) agregada después abre la misma bóveda', async () => {
    const { vault } = await createVault({ passphrase, kdf, argon2: fastArgon2 });
    const prf = randomBytes(32);
    await vault.addSlot({ kind: 'fido2-prf', prfOutput: prf }, 'YubiKey');
    const file = vault.signedFile();
    expect((await unlockVault(file, { kind: 'fido2-prf', prfOutput: prf }, fastArgon2)).id).toBe(file.id);
  });

  it('bloquear borra la clave de memoria', async () => {
    const { vault } = await createVault({ passphrase, kdf, argon2: fastArgon2 });
    vault.lock();
    expect(() => vault.list()).toThrow(/bloqueada/);
  });

  it('rechaza parámetros de Argon2id débiles en un archivo manipulado', async () => {
    const { vault } = await createVault({ passphrase, kdf, argon2: fastArgon2 });
    const file = { ...vault.toFile(), kdf: { memoryKiB: 8, iterations: 1, parallelism: 1 } };
    await expect(unlockVault(file, { kind: 'passphrase', passphrase }, fastArgon2)).rejects.toThrow(/piso/);
  });
});
