import { describe, expect, it } from 'vitest';
import { assess, estimateBits, rotationQueue } from '../src/vault/risk';
import { countInRange, splitHash } from '../src/vault/pwned';
import type { Entry } from '../src/vault/types';

const base = (over: Partial<Entry>): Entry => ({
  id: crypto.randomUUID(), title: 't', username: '', password: 'Xk9#mQ2$vL7!pR4@', url: '', notes: '',
  passwordChangedAt: new Date().toISOString(), tier: 'guided', usesPasskey: false, history: [], ...over,
});

describe('semáforo', () => {
  it('rojo si está repetida o es débil, verde si está bien, amarillo si es vieja', () => {
    const a = base({ password: 'mismaClaveLarga#2024' });
    const b = base({ password: 'mismaClaveLarga#2024' });
    const weak = base({ password: 'perro123' });
    const ok = base({ password: 'Tq8%zW3!nB6@hY1#' });
    const old = base({ password: 'Jd5&sF9^cV2*gN7+', passwordChangedAt: '2023-01-01T00:00:00Z' });
    const r = assess([a, b, weak, ok, old]);
    expect(r.get(a.id)!.light).toBe('red');
    expect(r.get(weak.id)!.light).toBe('red');
    expect(r.get(ok.id)!.light).toBe('green');
    expect(r.get(old.id)!.light).toBe('yellow');
  });
  it('una filtración pesa más que todo lo demás', () => {
    const e = base({});
    expect(assess([e], { breached: new Set([e.id]) }).get(e.id)!.light).toBe('red');
  });
  it('sugiere passkey donde el sitio la acepta', () => {
    const e = base({ url: 'https://www.github.com/login' });
    const r = assess([e], { passkeyDomains: new Set(['github.com']) }).get(e.id)!;
    expect(r.light).toBe('yellow');
    expect(r.reasons).toContain('El sitio acepta passkey');
  });
  it('la cola deja las cuentas críticas al final', () => {
    const critical = base({ password: 'a', tier: 'manual' });
    const guided = base({ password: 'b', tier: 'guided' });
    const q = rotationQueue([critical, guided], assess([critical, guided]));
    expect(q.map((e) => e.tier)).toEqual(['guided', 'manual']);
  });
  it('no confunde repetición de caracteres con fuerza', () => {
    expect(estimateBits('aaaaaaaaaaaaaaaaaaaa')).toBeLessThan(20);
  });
});

describe('Have I Been Pwned (k-anonimato)', () => {
  it('envía solo 5 caracteres del hash', () => {
    // SHA-1("password") = 5BAA61E4C9B93F3F0682250B6CF8331B7EE68FD8
    expect(splitHash('password')).toEqual({ prefix: '5BAA6', suffix: '1E4C9B93F3F0682250B6CF8331B7EE68FD8' });
  });
  it('lee el conteo de la respuesta', () => {
    const body = '0018A45C4D1DEF81644B54AB7F969B88D65:1\r\n1E4C9B93F3F0682250B6CF8331B7EE68FD8:9659365\r\n';
    expect(countInRange(body, '1E4C9B93F3F0682250B6CF8331B7EE68FD8')).toBe(9659365);
    expect(countInRange(body, 'FFFF')).toBe(0);
  });
});
