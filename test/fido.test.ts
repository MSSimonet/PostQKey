import { describe, expect, it } from 'vitest';
import { argon2id as nobleArgon2id } from '@noble/hashes/argon2.js';
import { randomBytes, toBase64 } from '../src/crypto/bytes';
import { ARGON2_FLOOR } from '../src/crypto/kdf';
import { fromBase64Url, prfInput, toBase64Url } from '../src/vault/fido';
import { type Argon2Fn, WrongCredentialsError, createVault, fidoKeys, unlockVault } from '../src/vault/vault';

const fastArgon2: Argon2Fn = async (pw, salt) => nobleArgon2id(pw, salt, { t: 1, m: 64, p: 1, dkLen: 32 });

describe('FIDO2 PRF', () => {
  it('la entrada PRF depende de la sal y tiene separación de dominio', () => {
    const salt = randomBytes(32);
    expect(prfInput(salt)).toHaveLength(32);
    expect(prfInput(salt)).not.toEqual(salt);
    expect(prfInput(salt)).not.toEqual(prfInput(randomBytes(32)));
  });

  it('base64url ida y vuelta', () => {
    for (let n = 0; n < 40; n++) {
      const b = randomBytes(n);
      const s = toBase64Url(b);
      expect(s).not.toMatch(/[+/=]/);
      expect(fromBase64Url(s)).toEqual(b);
    }
  });

  it('dos llaves registradas abren la misma bóveda, cada una solo con su propia salida PRF', async () => {
    const { vault } = await createVault({ passphrase: 'uno dos tres cuatro cinco seis siete ocho', kdf: ARGON2_FLOOR, argon2: fastArgon2 });
    const k1 = { prf: randomBytes(32), salt: randomBytes(32) };
    const k2 = { prf: randomBytes(32), salt: randomBytes(32) };
    await vault.addSlot({ kind: 'fido2-prf', prfOutput: k1.prf }, 'Azul', { credentialId: 'cred-1', salt: toBase64(k1.salt) });
    await vault.addSlot({ kind: 'fido2-prf', prfOutput: k2.prf }, 'Respaldo', { credentialId: 'cred-2', salt: toBase64(k2.salt) });
    const file = vault.signedFile();

    const keys = fidoKeys(file);
    expect(keys.map((k) => k.credentialId)).toEqual(['cred-1', 'cred-2']);
    expect(keys[0]!.salt).toEqual(k1.salt);

    expect((await unlockVault(file, { kind: 'fido2-prf', prfOutput: k2.prf }, fastArgon2, keys[1]!.slotId)).id).toBe(file.id);
    await expect(unlockVault(file, { kind: 'fido2-prf', prfOutput: k1.prf }, fastArgon2, keys[1]!.slotId)).rejects.toBeInstanceOf(
      WrongCredentialsError,
    );
  });

  it('no deja quitar la última forma de abrir que no sea el kit de emergencia', async () => {
    const { vault } = await createVault({ passphrase: 'uno dos tres cuatro cinco seis siete ocho', kdf: ARGON2_FLOOR, argon2: fastArgon2 });
    const main = vault.slots.find((s) => s.kind === 'passphrase')!;
    expect(() => vault.removeSlot(main.id)).toThrow(/última/);
    const key = await vault.addSlot({ kind: 'fido2-prf', prfOutput: randomBytes(32) }, 'Llave', { credentialId: 'c' });
    vault.removeSlot(main.id);
    expect(() => vault.removeSlot(key.id)).toThrow(/última/);
  });
});
