import { describe, expect, it } from 'vitest';
import { argon2id as nobleArgon2id } from '@noble/hashes/argon2.js';
import { fromBase64, randomBytes, toBase64, utf8 } from '../src/crypto/bytes';
import { ARGON2_FLOOR } from '../src/crypto/kdf';
import { decapsulate, encapsulate, fingerprintWords, identityFromSeed, sign, verify } from '../src/crypto/pq';
import { contactCard, contactWords, createShare, openShare, parseContactCard } from '../src/vault/share';
import { type Argon2Fn, TamperedFileError, createVault, unlockWithRecoveryWords } from '../src/vault/vault';

const fastArgon2: Argon2Fn = async (pw, salt) => nobleArgon2id(pw, salt, { t: 1, m: 64, p: 1, dkLen: 32 });
const alice = identityFromSeed(randomBytes(32));
const bob = identityFromSeed(randomBytes(32));

describe('identidad híbrida', () => {
  it('es determinística a partir de la semilla y tiene los tamaños de los estándares', () => {
    const seed = randomBytes(32);
    const a = identityFromSeed(seed);
    expect(identityFromSeed(seed).pub).toEqual(a.pub);
    expect(a.pub.kem).toHaveLength(1216); // X-Wing: ML-KEM-768 (1184) + X25519 (32)
    expect(a.pub.ed).toHaveLength(32);
    expect(a.pub.dsa).toHaveLength(1952); // ML-DSA-65 (FIPS 204)
  });
  it('la huella son 12 palabras estables (132 bits)', () => {
    expect(fingerprintWords(alice.pub).split(' ')).toHaveLength(12);
    expect(fingerprintWords(alice.pub)).toBe(fingerprintWords(alice.pub));
    expect(fingerprintWords(alice.pub)).not.toBe(fingerprintWords(bob.pub));
  });
});

describe('X-Wing (ML-KEM-768 + X25519)', () => {
  it('ambos lados obtienen el mismo secreto', () => {
    const { cipherText, sharedSecret } = encapsulate(bob.pub.kem);
    expect(cipherText).toHaveLength(1120);
    expect(decapsulate(cipherText, bob.kemSecret)).toEqual(sharedSecret);
  });
  it('otra clave privada obtiene otro secreto', () => {
    const { cipherText, sharedSecret } = encapsulate(bob.pub.kem);
    expect(decapsulate(cipherText, alice.kemSecret)).not.toEqual(sharedSecret);
  });
  it('alterar la parte clásica (X25519) del texto cifrado cambia el secreto', () => {
    const { cipherText, sharedSecret } = encapsulate(bob.pub.kem);
    const ct = cipherText.slice();
    ct[ct.length - 1]! ^= 1;
    expect(decapsulate(ct, bob.kemSecret)).not.toEqual(sharedSecret);
  });
});

describe('firma Ed25519 + ML-DSA-65', () => {
  const msg = utf8('mensaje');
  const sig = sign(msg, alice);
  it('verifica con la clave correcta', () => expect(verify(sig, msg, alice.pub)).toBe(true));
  it('falla con otro mensaje o con otra clave', () => {
    expect(verify(sig, utf8('otro'), alice.pub)).toBe(false);
    expect(verify(sig, msg, bob.pub)).toBe(false);
  });
  it('falla si se rompe solo la parte post-cuántica', () => {
    const dsa = sig.dsa.slice();
    dsa[10]! ^= 1;
    expect(verify({ ed: sig.ed, dsa }, msg, alice.pub)).toBe(false);
  });
  it('falla si se rompe solo la parte clásica', () => {
    const ed = sig.ed.slice();
    ed[0]! ^= 1;
    expect(verify({ ed, dsa: sig.dsa }, msg, alice.pub)).toBe(false);
  });
});

describe('compartir cuentas', () => {
  const entries = [{ title: 'Netflix', url: 'netflix.com', username: 'familia', password: 'S3creta!', notes: '' }];
  const bobCard = parseContactCard(JSON.parse(JSON.stringify(contactCard(bob, 'Bob'))));

  it('Bob abre lo que Alice le compartió y ve quién lo mandó', () => {
    const pkg = JSON.parse(JSON.stringify(createShare(alice, 'Alice', bobCard, entries)));
    expect(JSON.stringify(pkg)).not.toContain('S3creta');
    const out = openShare(bob, pkg);
    expect(out.entries).toEqual(entries);
    expect(contactWords(out.from)).toBe(fingerprintWords(alice.pub));
  });
  it('otra persona no puede abrirlo', () => {
    const pkg = createShare(alice, 'Alice', bobCard, entries);
    expect(() => openShare(alice, pkg)).toThrow(/otra persona/);
  });
  it('rechaza un remitente falsificado', () => {
    const mallory = identityFromSeed(randomBytes(32));
    const pkg = createShare(mallory, 'Mallory', bobCard, entries);
    const forged = { ...pkg, from: contactCard(alice, 'Alice') };
    expect(() => openShare(bob, forged)).toThrow(/firma/);
  });
  it('rechaza un paquete alterado', () => {
    const pkg = createShare(alice, 'Alice', bobCard, entries);
    const ct = fromBase64(pkg.ct);
    ct[0]! ^= 1;
    expect(() => openShare(bob, { ...pkg, ct: toBase64(ct) })).toThrow(/firma/);
  });
  it('rechaza tarjetas de contacto dañadas', () => {
    expect(() => parseContactCard({ ...contactCard(bob, 'B'), kem: 'AAAA' })).toThrow(/dañada/);
    expect(() => parseContactCard({ hola: 1 })).toThrow();
  });
});

describe('archivo de bóveda firmado', () => {
  it('el contador sube y la firma se verifica al abrir', async () => {
    const { vault, recoveryWords } = await createVault({ passphrase: 'uno dos tres cuatro cinco seis siete ocho', kdf: ARGON2_FLOOR, argon2: fastArgon2 });
    const f1 = vault.signedFile();
    vault.add({ title: 'A', username: '', password: 'x', url: '', notes: '', tier: 'guided', usesPasskey: false });
    const f2 = vault.signedFile();
    expect(f2.seq).toBe((f1.seq ?? 0) + 1);
    expect((await unlockWithRecoveryWords(f2, recoveryWords, fastArgon2)).id).toBe(f2.id);
  });
  it('detecta un contador falsificado (copia vieja disfrazada de nueva)', async () => {
    const { vault, recoveryWords } = await createVault({ passphrase: 'uno dos tres cuatro cinco seis siete ocho', kdf: ARGON2_FLOOR, argon2: fastArgon2 });
    const f = vault.signedFile();
    await expect(unlockWithRecoveryWords({ ...f, seq: 99 }, recoveryWords, fastArgon2)).rejects.toBeInstanceOf(TamperedFileError);
  });
  it('detecta una identidad reemplazada', async () => {
    const { vault, recoveryWords } = await createVault({ passphrase: 'uno dos tres cuatro cinco seis siete ocho', kdf: ARGON2_FLOOR, argon2: fastArgon2 });
    const f = vault.signedFile();
    const other = (await createVault({ passphrase: 'uno dos tres cuatro cinco seis siete ocho', kdf: ARGON2_FLOOR, argon2: fastArgon2 })).vault.signedFile();
    await expect(unlockWithRecoveryWords({ ...f, identity: other.identity }, recoveryWords, fastArgon2)).rejects.toThrow();
  });
});

describe('firma independiente del orden de las claves', () => {
  it('un archivo con las claves JSON reordenadas sigue verificando', async () => {
    const { vault, recoveryWords } = await createVault({ passphrase: 'uno dos tres cuatro cinco seis siete ocho', kdf: ARGON2_FLOOR, argon2: fastArgon2 });
    vault.add({ title: 'A', username: 'u', password: 'p', url: 'a.com', notes: '', tier: 'guided', usesPasskey: false });
    const f = vault.signedFile();
    const sortDeep = (v: unknown): unknown =>
      Array.isArray(v) ? v.map(sortDeep) : v && typeof v === 'object'
        ? Object.fromEntries(Object.keys(v).sort().reverse().map((k) => [k, sortDeep((v as Record<string, unknown>)[k])]))
        : v;
    const shuffled = sortDeep(f) as typeof f;
    expect((await unlockWithRecoveryWords(shuffled, recoveryWords, fastArgon2)).id).toBe(f.id);
  });
});
