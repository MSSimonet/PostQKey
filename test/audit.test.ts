/**
 * Pruebas negativas y de propiedades de la auditoría interna (docs/AUDITORIA-INTERNA.md).
 * Cada bloque nombra el hallazgo que cubre (H-1, H-2, …) para que se pueda seguir la trazabilidad.
 */
import { describe, expect, it } from 'vitest';
import { argon2id as nobleArgon2id } from '@noble/hashes/argon2.js';
import { open, seal } from '../src/crypto/aead';
import { fromBase64, fromHex, randomBytes, randomInt, toBase64, toHex, utf8 } from '../src/crypto/bytes';
import { ARGON2_CEILING, ARGON2_FLOOR, assertParams } from '../src/crypto/kdf';
import { fingerprintWords, identityFromSeed, sign } from '../src/crypto/pq';
import { combine, decodeShare, encodeShare, split } from '../src/crypto/shamir';
import { contactCard, createShare, openShare } from '../src/vault/share';
import { Receiver, createTransfer, newOffer } from '../src/vault/transfer';
import type { VaultFile } from '../src/vault/types';
import {
  type Argon2Fn, TamperedFileError, UnsignedFileError, WrongCredentialsError, canonicalJson, createVault, fileDigest, newKeyfile, unlockVault,
  unlockWithRecoveryWords, validateVaultFile,
} from '../src/vault/vault';
import { sameSite } from '../extension/src/session';

const fastArgon2: Argon2Fn = async (pw, salt) => nobleArgon2id(pw, salt, { t: 1, m: 64, p: 1, dkLen: 32 });
const passphrase = 'uno dos tres cuatro cinco seis siete ocho';
const entry = (title: string) => ({ title, username: 'u', password: `clave-${title}`, url: 'a.com', notes: '', tier: 'guided' as const, usesPasskey: false });

async function signedVault() {
  const created = await createVault({ passphrase, kdf: ARGON2_FLOOR, argon2: fastArgon2 });
  created.vault.add(entry('A'));
  created.vault.add(entry('B'));
  return { ...created, file: created.vault.signedFile() };
}

const flipBase64 = (b64: string, i: number) => {
  const bytes = fromBase64(b64);
  bytes[i % bytes.length]! ^= 1 << (i % 8);
  return toBase64(bytes);
};

describe('H-1: la firma del archivo es obligatoria', () => {
  it('una bóveda recién creada ya sale firmada', async () => {
    const { vault } = await createVault({ passphrase, kdf: ARGON2_FLOOR, argon2: fastArgon2 });
    const f = vault.toFile();
    expect(f.signature).toBeDefined();
    expect(f.identity).toBeDefined();
    expect(f.seq).toBe(1);
  });

  it('quitar la firma no sirve para saltear la verificación', async () => {
    const { file, recoveryWords } = await signedVault();
    const stripped: VaultFile = { ...file, signature: undefined };
    await expect(unlockWithRecoveryWords(stripped, recoveryWords, fastArgon2)).rejects.toBeInstanceOf(UnsignedFileError);
  });

  it('quitar firma, contador e identidad juntos tampoco (y con eso no se pueden borrar entradas)', async () => {
    const { file, recoveryWords } = await signedVault();
    const stripped: VaultFile = { ...file, entries: file.entries.slice(1) };
    delete stripped.signature;
    delete stripped.seq;
    delete stripped.identity;
    await expect(unlockWithRecoveryWords(stripped, recoveryWords, fastArgon2)).rejects.toBeInstanceOf(UnsignedFileError);
  });

  it('borrar una entrada de un archivo firmado se detecta', async () => {
    const { file, recoveryWords } = await signedVault();
    await expect(unlockWithRecoveryWords({ ...file, entries: file.entries.slice(1) }, recoveryWords, fastArgon2)).rejects.toBeInstanceOf(
      TamperedFileError,
    );
  });

  it('propiedad: cambiar un solo bit de cualquier campo cifrado o firmado hace fallar la apertura', async () => {
    const { file, recoveryWords } = await signedVault();
    const mutations: ((f: VaultFile, i: number) => void)[] = [
      (f, i) => (f.entries[i % f.entries.length]!.ct = flipBase64(f.entries[i % f.entries.length]!.ct, i)),
      (f, i) => (f.entries[i % f.entries.length]!.nonce = flipBase64(f.entries[i % f.entries.length]!.nonce, i)),
      (f, i) => (f.entries[i % f.entries.length]!.rev += 1 + (i % 3)),
      (f, i) => (f.slots[0]!.salt = flipBase64(f.slots[0]!.salt, i)),
      (f, i) => (f.slots[0]!.label = `${f.slots[0]!.label}${i}`),
      (f, i) => (f.identity!.sealedSeed = flipBase64(f.identity!.sealedSeed, i)),
      (f, i) => (f.identity!.dsa = flipBase64(f.identity!.dsa, i)),
      (f, i) => (f.identity!.ed = flipBase64(f.identity!.ed, i)),
      (f, i) => (f.signature!.ed = flipBase64(f.signature!.ed, i)),
      (f, i) => (f.signature!.dsa = flipBase64(f.signature!.dsa, i)),
      (f, i) => (f.kdf = { ...f.kdf, iterations: f.kdf.iterations + 1 + (i % 2) }),
      (f, i) => (f.seq = (f.seq ?? 0) + 1 + i),
    ];
    for (const [k, mutate] of mutations.entries()) {
      for (let i = 0; i < 3; i++) {
        const f = structuredClone(file);
        mutate(f, i * 7 + k);
        await expect(unlockWithRecoveryWords(f, recoveryWords, fastArgon2), `mutación ${k}/${i}`).rejects.toThrow();
      }
    }
  });

  it('una copia vieja legítima sigue abriendo (el aviso de reversión lo da el dispositivo, no la firma)', async () => {
    const { vault, recoveryWords } = await signedVault();
    const old = vault.toFile();
    vault.add(entry('C'));
    vault.signedFile();
    const reopened = await unlockWithRecoveryWords(old, recoveryWords, fastArgon2);
    expect(reopened.list()).toHaveLength(2);
  });
});

describe('H-6: confirmar la frase antes de exportar', () => {
  it('acepta la frase correcta y rechaza otra, también la de otra bóveda', async () => {
    const kf = newKeyfile();
    const { vault } = await createVault({ passphrase, keyfile: kf.bytes, kdf: ARGON2_FLOOR, argon2: fastArgon2 });
    expect(await vault.verifyCredentials({ kind: 'passphrase+keyfile', passphrase, keyfile: kf.bytes })).toBe(true);
    expect(await vault.verifyCredentials({ kind: 'passphrase+keyfile', passphrase: 'otra frase de seis palabras en total', keyfile: kf.bytes })).toBe(
      false,
    );
    expect(await vault.verifyCredentials({ kind: 'passphrase+keyfile', passphrase, keyfile: randomBytes(32) })).toBe(false);
    expect(await vault.verifyCredentials({ kind: 'passphrase', passphrase })).toBe(false);

    const other = await createVault({ passphrase, keyfile: kf.bytes, kdf: ARGON2_FLOOR, argon2: fastArgon2 });
    // Misma frase y mismo pendrive, otra bóveda: no tiene que servir para esta.
    const foreign = other.vault.toFile().slots[0]!;
    const mixed = await unlockVault(other.vault.toFile(), { kind: 'passphrase+keyfile', passphrase, keyfile: kf.bytes }, fastArgon2);
    expect(mixed.id).not.toBe(vault.id);
    expect(foreign.salt).not.toBe(vault.toFile().slots[0]!.salt);
  });

  it('una bóveda bloqueada no confirma nada', async () => {
    const { vault } = await createVault({ passphrase, kdf: ARGON2_FLOOR, argon2: fastArgon2 });
    vault.lock();
    await expect(vault.verifyCredentials({ kind: 'passphrase', passphrase })).rejects.toThrow(/bloqueada/);
  });
});

describe('H-9: límites de Argon2id en archivos importados', () => {
  it('rechaza memoria, pasadas o paralelismo absurdos (archivo que cuelga el dispositivo)', () => {
    expect(() => assertParams({ ...ARGON2_FLOOR, memoryKiB: ARGON2_CEILING.memoryKiB + 1 })).toThrow(/fuera de rango/);
    expect(() => assertParams({ ...ARGON2_FLOOR, iterations: 1_000_000 })).toThrow(/fuera de rango/);
    expect(() => assertParams({ ...ARGON2_FLOOR, parallelism: 64 })).toThrow(/fuera de rango/);
    expect(() => assertParams({ ...ARGON2_FLOOR, memoryKiB: 65536.5 })).toThrow();
    expect(() => assertParams({ memoryKiB: '65536', iterations: 3, parallelism: 1 } as never)).toThrow();
    expect(() => assertParams(ARGON2_CEILING)).not.toThrow();
  });
  it('validateVaultFile rechaza estructuras raras sin romperse', () => {
    for (const bad of [null, 1, 'x', [], {}, { format: 'postqkey-vault', version: 1 }, { format: 'postqkey-vault', version: 2, slots: [], entries: [] }]) {
      expect(() => validateVaultFile(bad)).toThrow();
    }
    const ok = { format: 'postqkey-vault', version: 1, id: 'x', slots: [], entries: [], kdf: ARGON2_FLOOR };
    expect(() => validateVaultFile({ ...ok, seq: -1 })).toThrow();
    expect(() => validateVaultFile({ ...ok, seq: 1.5 })).toThrow();
    expect(() => validateVaultFile(ok)).not.toThrow();
  });
});

describe('H-10: Shamir', () => {
  it('propiedad: cualquier subconjunto de t partes reconstruye; con t-1 no se obtiene el secreto', () => {
    for (let round = 0; round < 40; round++) {
      const n = 2 + randomInt(5);
      const t = 2 + randomInt(n - 1);
      const secret = randomBytes(1 + randomInt(48));
      const shares = split(secret, n, t);
      const pick = [...shares].sort(() => randomInt(3) - 1).slice(0, t);
      expect(combine(pick)).toEqual(secret);
      if (t > 2) expect(combine(pick.slice(0, t - 1))).not.toEqual(secret);
    }
  });
  it('rechaza índices fuera de GF(256) aunque el checksum se calcule sobre el byte truncado', () => {
    const [s] = split(randomBytes(32), 3, 2);
    const good = encodeShare(s!);
    expect(decodeShare(good)).toEqual(s);
    for (const x of [0, 256, 300, 999]) {
      const forged = good.replace(/^PQK1-\d+-/, `PQK1-${x}-`);
      expect(() => decodeShare(forged)).toThrow();
    }
    expect(() => combine([{ x: 256, y: new Uint8Array(4) }, { x: 1, y: new Uint8Array(4) }])).toThrow();
    expect(() => combine([{ x: 1, y: new Uint8Array(4) }, { x: 1, y: new Uint8Array(4) }])).toThrow();
  });
});

describe('H-3: compartir (formato 2)', () => {
  const alice = identityFromSeed(randomBytes(32));
  const bob = identityFromSeed(randomBytes(32));
  const entries = [{ title: 'Netflix', url: 'netflix.com', username: 'familia', password: 'S3creta!', notes: '' }];

  it('cambiar el nombre del remitente invalida el paquete', () => {
    const pkg = createShare(alice, 'Alicia', contactCard(bob, 'Bob'), entries);
    expect(openShare(bob, pkg).from.name).toBe('Alicia');
    expect(() => openShare(bob, { ...pkg, from: { ...pkg.from, name: 'Banco Nación' } })).toThrow();
  });
  it('rechaza paquetes del formato 1 con un mensaje claro', () => {
    const pkg = createShare(alice, 'Alicia', contactCard(bob, 'Bob'), entries);
    expect(() => openShare(bob, { ...pkg, version: 1 })).toThrow(/otra versión/);
  });
  it('propiedad: cambiar un bit del texto cifrado, del KEM o de una firma hace fallar la apertura', () => {
    const pkg = createShare(alice, 'Alicia', contactCard(bob, 'Bob'), entries);
    for (let i = 0; i < 12; i++) {
      expect(() => openShare(bob, { ...pkg, ct: flipBase64(pkg.ct, i * 13) })).toThrow();
      expect(() => openShare(bob, { ...pkg, kemCt: flipBase64(pkg.kemCt, i * 97) })).toThrow();
      expect(() => openShare(bob, { ...pkg, nonce: flipBase64(pkg.nonce, i) })).toThrow();
      expect(() => openShare(bob, { ...pkg, sig: { ...pkg.sig, dsa: flipBase64(pkg.sig.dsa, i * 101) } })).toThrow();
      expect(() => openShare(bob, { ...pkg, sig: { ...pkg.sig, ed: flipBase64(pkg.sig.ed, i * 5) } })).toThrow();
    }
  });
  it('un remitente malicioso no puede meter objetos donde van textos', () => {
    // Se arma a mano un paquete válido y firmado con contenido de tipos incorrectos.
    const weird = [{ title: { toString: 1 }, url: 'x', username: 'x', password: 'x', notes: 'x' }] as never;
    const pkg = createShare(alice, 'Alicia', contactCard(bob, 'Bob'), weird);
    expect(() => openShare(bob, pkg)).toThrow(/formato/);
    const many = Array.from({ length: 501 }, () => entries[0]!);
    expect(() => openShare(bob, createShare(alice, 'Alicia', contactCard(bob, 'Bob'), many))).toThrow(/formato/);
  });
});

describe('H-11: transferencia entre dispositivos', () => {
  it('un cuadro alterado hace fallar el descifrado, sin aceptar datos', async () => {
    const { file } = await signedVault();
    const offer = newOffer();
    const out = createTransfer(offer.text, file);
    const rx = new Receiver(offer);
    out.frames.forEach((f, i) => {
      if (i !== 1) return rx.add(f);
      const parts = f.split('|');
      const chunk = parts[4]!;
      const c = chunk[5] === 'A' ? 'B' : 'A';
      parts[4] = chunk.slice(0, 5) + c + chunk.slice(6);
      rx.add(parts.join('|'));
    });
    expect(rx.complete).toBe(true);
    expect(() => rx.finish()).toThrow();
  });
  it('ignora cuadros mal formados', () => {
    const rx = new Receiver(newOffer());
    for (const bad of ['', 'PQKT1', 'PQKT1|zz|1|1|a', 'PQKT1|00000000|0|1|a', 'PQKT1|00000000|2|1|a', 'PQKT1|00000000|1|1|a+b', 'PQKT2|00000000|1|1|a']) {
      expect(rx.add(bad)).toBe(false);
    }
  });
});

describe('H-5: extensión, dominio exacto', () => {
  it('rechaza trucos de URL', () => {
    expect(sameSite('booking.com', 'https://booking.com@evil.com/')).toBe(false);
    expect(sameSite('booking.com', 'https://booking.com.evil.com/')).toBe(false);
    expect(sameSite('booking.com', 'https://evil.com/?booking.com')).toBe(false);
    expect(sameSite('booking.com', 'https://evil.com/#https://booking.com')).toBe(false);
    expect(sameSite('booking.com', 'https://bооking.com/')).toBe(false); // "о" cirílica
    expect(sameSite('booking.com', 'https://booking.com./')).toBe(false);
    expect(sameSite('booking.com', 'javascript:alert(1)//booking.com')).toBe(false);
    expect(sameSite('booking.com', 'data:text/html,booking.com')).toBe(false);
    expect(sameSite('booking.com', 'file:///booking.com')).toBe(false);
  });
  it('otro puerto es otro servicio', () => {
    expect(sameSite('https://booking.com', 'https://booking.com:8443/')).toBe(false);
    expect(sameSite('https://booking.com:8443', 'https://booking.com:8443/login')).toBe(true);
    expect(sameSite('booking.com', 'https://booking.com:443/')).toBe(true);
  });
});

describe('primitivas: propiedades', () => {
  it('AEAD: cualquier bit cambiado en nonce, texto cifrado o AAD se rechaza', () => {
    const key = randomBytes(32);
    for (let i = 0; i < 64; i++) {
      const msg = randomBytes(randomInt(200));
      const s = seal(key, msg, `ctx|${i}`);
      expect(open(key, s, `ctx|${i}`)).toEqual(msg);
      const ct = s.ct.slice();
      ct[randomInt(ct.length)]! ^= 1 << randomInt(8);
      expect(() => open(key, { nonce: s.nonce, ct }, `ctx|${i}`)).toThrow();
      const nonce = s.nonce.slice();
      nonce[randomInt(24)]! ^= 1 << randomInt(8);
      expect(() => open(key, { nonce, ct: s.ct }, `ctx|${i}`)).toThrow();
      expect(() => open(key, s, `ctx|${i + 1}`)).toThrow();
    }
  });
  it('AEAD: rechaza claves de largo incorrecto', () => {
    expect(() => seal(randomBytes(16), utf8('x'), '')).toThrow();
    expect(() => open(randomBytes(31), { nonce: randomBytes(24), ct: randomBytes(17) }, '')).toThrow();
  });
  it('base64 y hex: ida y vuelta para cualquier largo; hex inválido se rechaza', () => {
    for (let n = 0; n < 70; n++) {
      const b = randomBytes(n);
      expect(fromBase64(toBase64(b))).toEqual(b);
      expect(fromHex(toHex(b))).toEqual(b);
    }
    expect(() => fromHex('abc')).toThrow();
    expect(() => fromHex('zz')).toThrow();
  });
  it('randomInt nunca sale del rango y rechaza límites inválidos', () => {
    for (let i = 0; i < 2000; i++) {
      const v = randomInt(7);
      expect(v >= 0 && v < 7 && Number.isInteger(v)).toBe(true);
    }
    for (const bad of [0, -1, 1.5, 2 ** 32 + 1, Number.NaN]) expect(() => randomInt(bad)).toThrow();
  });
  it('JSON canónico: el orden de las claves no cambia el resultado', () => {
    const a = { b: 1, a: [{ y: 2, x: 'z' }], c: { e: null, d: true } };
    const b = { c: { d: true, e: null }, a: [{ x: 'z', y: 2 }], b: 1 };
    expect(canonicalJson(a)).toBe(canonicalJson(b));
    expect(canonicalJson({ a: undefined, b: 1 })).toBe(canonicalJson({ b: 1 }));
  });
});

describe('A-4: huella de 12 palabras', () => {
  it('son 12 palabras (132 bits) y cambian con cualquier byte de la clave X25519', () => {
    const id = identityFromSeed(randomBytes(32));
    const words = fingerprintWords(id.pub);
    expect(words.split(' ')).toHaveLength(12);
    const kem = id.pub.kem.slice();
    kem[kem.length - 1]! ^= 1;
    expect(fingerprintWords({ ...id.pub, kem })).not.toBe(words);
  });
});

describe('A-7: sin pendrive, al menos 8 palabras', () => {
  it('rechaza una frase de 6 palabras sin pendrive y la acepta con pendrive', async () => {
    const six = 'uno dos tres cuatro cinco seis';
    await expect(createVault({ passphrase: six, kdf: ARGON2_FLOOR, argon2: fastArgon2 })).rejects.toThrow(/8 palabras/);
    await expect(createVault({ passphrase: six, keyfile: newKeyfile().bytes, kdf: ARGON2_FLOOR, argon2: fastArgon2 })).resolves.toBeDefined();
  });
});

describe('A-9: formato de firma 2', () => {
  it('la firma cubre formato, versión y fechas; no se puede bajar al formato 1', async () => {
    const { file, recoveryWords } = await signedVault();
    expect(file.sigVersion).toBe(2);
    expect(file.savedAt).toBeDefined();
    for (const f of [
      { ...file, createdAt: '2020-01-01T00:00:00.000Z' },
      { ...file, savedAt: '2030-01-01T00:00:00.000Z' },
      { ...file, sigVersion: undefined },
    ]) {
      await expect(unlockWithRecoveryWords(f, recoveryWords, fastArgon2)).rejects.toBeInstanceOf(TamperedFileError);
    }
  });
  it('una copia firmada con el formato 1 (versiones anteriores) sigue abriendo', async () => {
    const { vault, recoveryWords } = await signedVault();
    const legacy = vault.toFile();
    delete legacy.sigVersion;
    delete legacy.savedAt;
    delete legacy.signature;
    const s = sign(fileDigest(legacy), vault.identity());
    legacy.signature = { ed: toBase64(s.ed), dsa: toBase64(s.dsa) };
    const reopened = await unlockWithRecoveryWords(legacy, recoveryWords, fastArgon2);
    expect(reopened.list()).toHaveLength(2);
    expect(reopened.signedFile().sigVersion).toBe(2);
  });
});

describe('A-1: recifrar todo', () => {
  it('cambia la VK: entradas e identidad intactas, kit viejo y llaves fuera, frase sigue andando', async () => {
    const kf = newKeyfile();
    const { vault, recoveryWords } = await createVault({ passphrase, keyfile: kf.bytes, kdf: ARGON2_FLOOR, argon2: fastArgon2 });
    vault.add(entry('A'));
    await vault.addSlot({ kind: 'fido2-prf', prfOutput: randomBytes(32) }, 'Llave', { credentialId: 'c' });
    const before = vault.signedFile();
    const oldVk = vault.exportKey();
    const words = fingerprintWords(vault.identity().pub);

    const fresh = await vault.rekey({ kind: 'passphrase+keyfile', passphrase, keyfile: kf.bytes });
    const after = vault.signedFile();

    expect(after.slots.map((s) => s.kind).sort()).toEqual(['passphrase+keyfile', 'recovery']);
    expect(vault.list().map((e) => e.password)).toEqual(['clave-A']);
    expect(fingerprintWords(vault.identity().pub)).toBe(words);
    expect(vault.exportKey()).not.toEqual(oldVk);

    await expect(unlockWithRecoveryWords(after, recoveryWords, fastArgon2)).rejects.toBeInstanceOf(WrongCredentialsError);
    expect((await unlockWithRecoveryWords(after, fresh.words, fastArgon2)).list()).toHaveLength(1);
    const reopened = await unlockVault(after, { kind: 'passphrase+keyfile', passphrase, keyfile: kf.bytes }, fastArgon2);
    expect(fingerprintWords(reopened.identity().pub)).toBe(words);

    // La VK vieja no descifra nada de lo nuevo.
    const rec = after.entries[0]!;
    expect(() => open(oldVk, { nonce: fromBase64(rec.nonce), ct: fromBase64(rec.ct) }, `postqkey/v1/entry|${after.id}|${rec.id}|${rec.rev}`)).toThrow();
    // La copia vieja sigue abriendo con lo de antes (por eso hay que borrarla): queda documentado.
    expect((await unlockWithRecoveryWords(before, recoveryWords, fastArgon2)).id).toBe(before.id);
  });
  it('con la frase equivocada no cambia nada', async () => {
    const { vault } = await signedVault();
    const before = vault.toFile();
    await expect(vault.rekey({ kind: 'passphrase', passphrase: 'otra frase de ocho palabras que no es esta' })).rejects.toBeInstanceOf(
      WrongCredentialsError,
    );
    expect(vault.toFile()).toEqual(before);
    expect(vault.list()).toHaveLength(2);
  });
});
