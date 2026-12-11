/** Vectores oficiales: prueban que la criptografía es correcta, no solo que el código compila. */
import { describe, expect, it } from 'vitest';
import { argon2id as nobleArgon2id } from '@noble/hashes/argon2.js';
import { xchacha20poly1305 } from '@noble/ciphers/chacha.js';
import { fromHex, toHex, utf8 } from '../src/crypto/bytes';
import { argon2id, hkdf } from '../src/crypto/kdf';
import { hkdf as nobleHkdf } from '@noble/hashes/hkdf.js';
import { sha256 } from '@noble/hashes/sha2.js';

describe('HKDF-SHA-256 (RFC 5869, caso de prueba 1)', () => {
  it('produce el OKM esperado', () => {
    const ikm = fromHex('0b'.repeat(22));
    const salt = fromHex('000102030405060708090a0b0c');
    const info = fromHex('f0f1f2f3f4f5f6f7f8f9');
    const okm = nobleHkdf(sha256, ikm, salt, info, 42);
    expect(toHex(okm)).toBe(
      '3cb25f25faacd57a90434f64d0362f2a2d2d0a90cf1a5a4c5db02d56ecc4c5bf34007208d5b887185865',
    );
  });
  it('nuestro envoltorio usa SHA-256 y 32 bytes por defecto', () => {
    const a = hkdf(utf8('ikm'), utf8('sal'), 'info');
    expect(a).toEqual(nobleHkdf(sha256, utf8('ikm'), utf8('sal'), utf8('info'), 32));
  });
});

describe('Argon2id (RFC 9106, sección 5.3)', () => {
  it('la implementación de referencia en TS coincide con el vector del RFC', () => {
    const tag = nobleArgon2id(fromHex('01'.repeat(32)), fromHex('02'.repeat(16)), {
      t: 3, m: 32, p: 4, dkLen: 32, key: fromHex('03'.repeat(8)), personalization: fromHex('04'.repeat(12)),
    });
    expect(toHex(tag)).toBe('0d640df58d78766c08c037a34a8b53c9d01ef0452d75b65eb52520e96b01e659');
  });
  it('la implementación WASM usada por la app coincide con la de referencia', async () => {
    const params = { memoryKiB: 64, iterations: 3, parallelism: 1 };
    const pw = utf8('correcto caballo batería grapa');
    const salt = utf8('sal-de-16-bytes!');
    const wasm = await argon2id(pw, salt, params);
    const ref = nobleArgon2id(pw, salt, { t: 3, m: 64, p: 1, dkLen: 32 });
    expect(toHex(wasm)).toBe(toHex(ref));
  });
});

describe('XChaCha20-Poly1305 (draft-irtf-cfrg-xchacha, A.3.1)', () => {
  it('cifra el texto de ejemplo con el resultado publicado', () => {
    const key = fromHex('808182838485868788898a8b8c8d8e8f909192939495969798999a9b9c9d9e9f');
    const nonce = fromHex('404142434445464748494a4b4c4d4e4f5051525354555657');
    const aad = fromHex('50515253c0c1c2c3c4c5c6c7');
    const pt = utf8(
      "Ladies and Gentlemen of the class of '99: If I could offer you only one tip for the future, sunscreen would be it.",
    );
    const out = xchacha20poly1305(key, nonce, aad).encrypt(pt);
    expect(toHex(out.slice(-16))).toBe('c0875924c1c7987947deafd8780acf49');
    expect(toHex(out.slice(0, 16))).toBe('bd6d179d3e83d43b9576579493c0e939');
  });
});
