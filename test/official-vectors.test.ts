/**
 * Vectores oficiales y de Wycheproof para todas las primitivas que usa PostQKey.
 *
 * Cada archivo de test/vectors/ es una copia sin modificar (comprimida con gzip) de la fuente indicada en
 * test/vectors/README.md, con su SHA-256. Se prueban los casos válidos y también los inválidos: una
 * implementación que acepta una firma mal formada es tan peligrosa como una que rechaza una buena.
 */
import { readFileSync } from 'node:fs';
import { gunzipSync } from 'node:zlib';
import { describe, expect, it } from 'vitest';
import { ed25519, x25519 } from '@noble/curves/ed25519.js';
import { ml_dsa65 } from '@noble/post-quantum/ml-dsa.js';
import { ml_kem768 } from '@noble/post-quantum/ml-kem.js';
import { ml_kem768_x25519 as xwing } from '@noble/post-quantum/hybrid.js';
import { xchacha20poly1305 } from '@noble/ciphers/chacha.js';
import { concat, fromHex, toHex } from '../src/crypto/bytes';
import { ED25519_VERIFY_OPTS, decapsulate, encapsulate } from '../src/crypto/pq';

interface Group<T> {
  tests: T[];
  [k: string]: unknown;
}
interface Suite<T> {
  algorithm: string;
  numberOfTests: number;
  testGroups: Group<T>[];
}

const load = <T>(name: string): T => JSON.parse(gunzipSync(readFileSync(new URL(`./vectors/${name}.gz`, import.meta.url))).toString('utf8')) as T;
const all = <T>(s: Suite<T>) => s.testGroups.flatMap((g) => g.tests.map((t) => ({ g, t })));

/** Wycheproof marca algunos casos como "acceptable": la norma permite aceptarlos o rechazarlos. */
const expectResult = (ok: boolean, result: string, id: unknown) => {
  if (result === 'valid') expect(ok, `caso ${String(id)} debería ser válido`).toBe(true);
  else if (result === 'invalid') expect(ok, `caso ${String(id)} debería ser inválido`).toBe(false);
};

const attempt = (fn: () => boolean): boolean => {
  try {
    return fn();
  } catch {
    return false;
  }
};

describe('X-Wing (draft-connolly-cfrg-xwing-kem, vectores del borrador)', () => {
  const vectors = load<{ seed: string; eseed: string; ss: string; sk: string; pk: string; ct: string }[]>('xwing_test_vectors.json');
  it('hay vectores', () => expect(vectors.length).toBeGreaterThanOrEqual(3));
  for (const [i, v] of vectors.entries()) {
    it(`vector ${i + 1}: claves, texto cifrado y secreto coinciden byte a byte`, () => {
      const kp = xwing.keygen(fromHex(v.seed));
      expect(toHex(kp.publicKey)).toBe(v.pk);
      // El borrador define la clave privada como la semilla de 32 bytes.
      expect(toHex(kp.secretKey)).toBe(v.sk);
      const enc = xwing.encapsulate(fromHex(v.pk), fromHex(v.eseed));
      expect(toHex(enc.cipherText)).toBe(v.ct);
      expect(toHex(enc.sharedSecret)).toBe(v.ss);
      // Y el envoltorio de la app decapsula igual.
      expect(toHex(decapsulate(fromHex(v.ct), fromHex(v.sk)))).toBe(v.ss);
    });
  }
  it('el envoltorio encapsulate de la app produce textos de 1120 bytes que la referencia decapsula', () => {
    const v = vectors[0]!;
    const { cipherText, sharedSecret } = encapsulate(fromHex(v.pk));
    expect(cipherText).toHaveLength(1120);
    expect(xwing.decapsulate(cipherText, fromHex(v.sk))).toEqual(sharedSecret);
  });
});

describe('ML-KEM-768 (FIPS 203, Wycheproof)', () => {
  type T = { tcId: number; seed: string; ek: string; c: string; K: string; result: string; flags: string[] };
  const suite = load<Suite<T>>('wycheproof_mlkem_768_test.json');
  it(`los ${suite.numberOfTests} casos dan el resultado esperado`, () => {
    let n = 0;
    for (const { t } of all(suite)) {
      const ok = attempt(() => {
        const { publicKey, secretKey } = ml_kem768.keygen(fromHex(t.seed));
        if (toHex(publicKey) !== t.ek) return false;
        return toHex(ml_kem768.decapsulate(fromHex(t.c), secretKey)) === t.K;
      });
      expectResult(ok, t.result, t.tcId);
      n++;
    }
    expect(n).toBe(suite.numberOfTests);
  });
});

describe('X25519 (RFC 7748, Wycheproof)', () => {
  type T = { tcId: number; public: string; private: string; shared: string; result: string; flags: string[] };
  const suite = load<Suite<T>>('wycheproof_x25519_test.json');
  it(`los ${suite.numberOfTests} casos dan el resultado esperado`, () => {
    for (const { t } of all(suite)) {
      const ok = attempt(() => toHex(x25519.getSharedSecret(fromHex(t.private), fromHex(t.public))) === t.shared);
      // Los casos "acceptable" de Wycheproof son puntos de orden bajo: aceptarlos o rechazarlos está permitido.
      expectResult(ok, t.result, t.tcId);
    }
  });
});

describe('Ed25519 (RFC 8032, Wycheproof)', () => {
  type T = { tcId: number; msg: string; sig: string; result: string; flags: string[] };
  const suite = load<Suite<T>>('wycheproof_ed25519_test.json');
  it(`los ${suite.numberOfTests} casos de verificación dan el resultado esperado con las opciones de la app`, () => {
    for (const { g, t } of all(suite)) {
      const pk = fromHex((g.publicKey as { pk: string }).pk);
      const ok = attempt(() => ed25519.verify(fromHex(t.sig), fromHex(t.msg), pk, ED25519_VERIFY_OPTS));
      expectResult(ok, t.result, t.tcId);
    }
  });
  it('RFC 8032, sección 7.1, TEST 1 (mensaje vacío)', () => {
    const sk = fromHex('9d61b19deffd5a60ba844af492ec2cc44449c5697b326919703bac031cae7f60');
    const pk = ed25519.getPublicKey(sk);
    expect(toHex(pk)).toBe('d75a980182b10ab7d54bfed3c964073a0ee172f3daa62325af021a68f707511a');
    const sig = ed25519.sign(new Uint8Array(0), sk);
    expect(toHex(sig)).toBe(
      'e5564300c360ac729086e2cc806e828a84877f1eb8e5d974d873e065224901555fb8821590a33bacc61e39701cf9b46bd25bf5f0595bbe24655141438e7a100b',
    );
  });
});

describe('ML-DSA-65 (FIPS 204, Wycheproof)', () => {
  type V = { tcId: number; msg: string; sig: string; ctx?: string; result: string; flags: string[] };
  const verifySuite = load<Suite<V>>('wycheproof_mldsa_65_verify_test.json');
  it(`los ${verifySuite.numberOfTests} casos de verificación dan el resultado esperado`, () => {
    for (const { g, t } of all(verifySuite)) {
      const ok = attempt(() =>
        ml_dsa65.verify(fromHex(t.sig), fromHex(t.msg), fromHex(g.publicKey as string), t.ctx !== undefined ? { context: fromHex(t.ctx) } : {}),
      );
      expectResult(ok, t.result, t.tcId);
    }
  });

  type S = { tcId: number; msg: string; mu?: string; ctx?: string; sig: string; result: string; flags: string[] };
  const signSeed = load<Suite<S>>('wycheproof_mldsa_65_sign_seed_test.json');
  it('generación de claves desde semilla y firma determinística coinciden byte a byte', () => {
    let signed = 0;
    for (const { g, t } of all(signSeed)) {
      // "Internal" prueba la interfaz de bajo nivel con mu externo, que la app no usa; "Randomized" no es reproducible.
      if (t.flags.includes('Internal') || t.flags.includes('Randomized')) continue;
      const ok = attempt(() => {
        const kp = ml_dsa65.keygen(fromHex(g.privateSeed as string));
        if (toHex(kp.publicKey) !== g.publicKey) return false;
        const opts = { extraEntropy: false as const, ...(t.ctx !== undefined ? { context: fromHex(t.ctx) } : {}) };
        return toHex(ml_dsa65.sign(fromHex(t.msg), kp.secretKey, opts)) === t.sig;
      });
      expectResult(ok, t.result, t.tcId);
      signed++;
    }
    expect(signed).toBeGreaterThan(0);
  });

  const signNoSeed = load<Suite<S>>('wycheproof_mldsa_65_sign_noseed_test.json');
  it('firma con clave privada expandida y rechazo de claves privadas mal formadas', () => {
    let signed = 0;
    for (const { g, t } of all(signNoSeed)) {
      if (t.flags.includes('Internal') || t.flags.includes('Randomized')) continue;
      const ok = attempt(() => {
        const opts = { extraEntropy: false as const, ...(t.ctx !== undefined ? { context: fromHex(t.ctx) } : {}) };
        return toHex(ml_dsa65.sign(fromHex(t.msg), fromHex(g.privateKey as string), opts)) === t.sig;
      });
      expectResult(ok, t.result, t.tcId);
      signed++;
    }
    expect(signed).toBeGreaterThan(0);
  });
});

describe('XChaCha20-Poly1305 (Wycheproof)', () => {
  type T = { tcId: number; key: string; iv: string; aad: string; msg: string; ct: string; tag: string; result: string; flags: string[] };
  const suite = load<Suite<T>>('wycheproof_xchacha20_poly1305_test.json');
  it(`los ${suite.numberOfTests} casos (cifrar y descifrar) dan el resultado esperado`, () => {
    for (const { t } of all(suite)) {
      const sealed = concat(fromHex(t.ct), fromHex(t.tag));
      const okOpen = attempt(() => toHex(xchacha20poly1305(fromHex(t.key), fromHex(t.iv), fromHex(t.aad)).decrypt(sealed)) === t.msg);
      expectResult(okOpen, t.result, t.tcId);
      if (t.result === 'valid') {
        expect(toHex(xchacha20poly1305(fromHex(t.key), fromHex(t.iv), fromHex(t.aad)).encrypt(fromHex(t.msg)))).toBe(t.ct + t.tag);
      }
    }
  });
});
