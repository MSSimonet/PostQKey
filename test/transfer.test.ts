import { describe, expect, it } from 'vitest';
import { argon2id as nobleArgon2id } from '@noble/hashes/argon2.js';
import { encode } from 'uqr';
import jsQR from 'jsqr';
import { ARGON2_FLOOR } from '../src/crypto/kdf';
import { CHUNK, Receiver, createTransfer, newOffer, parseOffer } from '../src/vault/transfer';
import { type Argon2Fn, createVault, unlockWithRecoveryWords } from '../src/vault/vault';

const fastArgon2: Argon2Fn = async (pw, salt) => nobleArgon2id(pw, salt, { t: 1, m: 64, p: 1, dkLen: 32 });

async function sampleVault(n = 20) {
  const created = await createVault({ passphrase: 'uno dos tres cuatro cinco seis siete ocho', kdf: ARGON2_FLOOR, argon2: fastArgon2 });
  for (let i = 0; i < n; i++) {
    created.vault.add({ title: `Cuenta ${i}`, username: `usuario${i}@ejemplo.com`, password: `Clave-${i}-xyz!`, url: `sitio${i}.com`, notes: '', tier: 'guided', usesPasskey: false });
  }
  return created;
}

/** Dibuja un QR en píxeles y lo lee con jsQR, como haría la cámara. */
function roundTripQr(text: string): string | null {
  const qr = encode(text, { ecc: 'M', border: 4 });
  const scale = 4;
  const w = qr.size * scale;
  const rgba = new Uint8ClampedArray(w * w * 4);
  for (let y = 0; y < w; y++)
    for (let x = 0; x < w; x++) {
      const dark = qr.data[Math.floor(y / scale)]![Math.floor(x / scale)];
      const o = (y * w + x) * 4;
      rgba[o] = rgba[o + 1] = rgba[o + 2] = dark ? 0 : 255;
      rgba[o + 3] = 255;
    }
  return jsQR(rgba, w, w)?.data ?? null;
}

describe('pasar la bóveda a otro dispositivo', () => {
  it('llega entera, con las mismas palabras en las dos pantallas, y se abre con las credenciales de siempre', async () => {
    const { vault, recoveryWords } = await sampleVault();
    const file = vault.signedFile();
    const offer = newOffer();
    const out = createTransfer(offer.text, file);
    expect(out.frames.length).toBeGreaterThan(1);
    expect(out.frames.join('')).not.toContain('Cuenta 0');

    const rx = new Receiver(offer);
    // en desorden y con repetidos, como cuando la cámara se saltea cuadros
    for (const f of [...out.frames].reverse()) rx.add(f);
    for (const f of out.frames) expect(rx.add(f)).toBe(false);
    expect(rx.complete).toBe(true);
    const got = rx.finish();
    expect(got.words).toBe(out.words);
    expect(got.file).toEqual(file);
    const reopened = await unlockWithRecoveryWords(got.file, recoveryWords, fastArgon2);
    expect(reopened.list()).toHaveLength(20);
  });

  it('otro dispositivo no puede descifrar los cuadros', async () => {
    const { vault } = await sampleVault(2);
    const out = createTransfer(newOffer().text, vault.signedFile());
    const rx = new Receiver(newOffer());
    out.frames.forEach((f) => rx.add(f));
    expect(() => rx.finish()).toThrow(/no corresponde/);
  });

  it('ignora cuadros de otra sesión o mal formados', async () => {
    const { vault } = await sampleVault(2);
    const offer = newOffer();
    const a = createTransfer(offer.text, vault.signedFile());
    const b = createTransfer(offer.text, vault.signedFile());
    const rx = new Receiver(offer);
    expect(rx.add(a.frames[0]!)).toBe(true);
    expect(rx.add(b.frames[0]!)).toBe(false);
    expect(rx.add('hola')).toBe(false);
  });

  it('rechaza códigos ajenos o cortados', () => {
    expect(() => parseOffer('https://ejemplo.com')).toThrow(/no es de PostQKey/);
    expect(() => parseOffer(newOffer().text.slice(0, 100))).toThrow(/incompleto/);
  });

  it('el QR de la oferta y un cuadro completo se leen bien como imagen', async () => {
    const offer = newOffer();
    expect(roundTripQr(offer.text)).toBe(offer.text);
    const { vault } = await sampleVault(5);
    const frame = createTransfer(offer.text, vault.signedFile()).frames[0]!;
    expect(frame.length).toBeGreaterThan(CHUNK);
    expect(roundTripQr(frame)).toBe(frame);
  });
});
