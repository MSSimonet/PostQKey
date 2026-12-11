/**
 * Semáforo de riesgo. Todo se calcula en el dispositivo.
 * rojo: filtrada, repetida o débil · amarillo: vieja (> 12 meses) o sitio con passkey sin usar · verde: bien.
 */
import type { Entry } from './types';

export type Light = 'red' | 'yellow' | 'green';

export interface Risk {
  light: Light;
  reasons: string[];
  /** Mayor = más urgente. Ordena la lista de "Rotar todo". */
  score: number;
}

const YEAR_MS = 365 * 864e5;

/** Estimación conservadora de entropía por tamaño de alfabeto. No reemplaza a zxcvbn, pero no da falsos "fuertes". */
export function estimateBits(pw: string): number {
  if (!pw) return 0;
  let pool = 0;
  if (/[a-z]/.test(pw)) pool += 26;
  if (/[A-Z]/.test(pw)) pool += 26;
  if (/[0-9]/.test(pw)) pool += 10;
  if (/[^a-zA-Z0-9]/.test(pw)) pool += 33;
  const unique = new Set(pw).size;
  // penaliza repeticiones: "aaaaaaaaaaaa" no tiene 56 bits
  return Math.round(Math.min(pw.length, unique * 2) * Math.log2(pool));
}

export interface RiskContext {
  /** Ids de entradas cuya clave apareció en filtraciones (Have I Been Pwned). */
  breached?: ReadonlySet<string>;
  /** Dominios conocidos que aceptan passkeys. */
  passkeyDomains?: ReadonlySet<string>;
  now?: number;
}

export function hostOf(url: string): string {
  try {
    return new URL(url.includes('://') ? url : `https://${url}`).hostname.replace(/^www\./, '');
  } catch {
    return '';
  }
}

export function assess(entries: Entry[], ctx: RiskContext = {}): Map<string, Risk> {
  const now = ctx.now ?? Date.now();
  const counts = new Map<string, number>();
  for (const e of entries) if (e.password) counts.set(e.password, (counts.get(e.password) ?? 0) + 1);

  const out = new Map<string, Risk>();
  for (const e of entries) {
    const reasons: string[] = [];
    let score = 0;
    if (e.usesPasskey) {
      out.set(e.id, { light: 'green', reasons: ['Usa passkey'], score: 0 });
      continue;
    }
    if (ctx.breached?.has(e.id)) {
      reasons.push('Apareció en una filtración');
      score += 100;
    }
    if ((counts.get(e.password) ?? 0) > 1) {
      reasons.push('Repetida en otra cuenta');
      score += 60;
    }
    if (estimateBits(e.password) < 60) {
      reasons.push('Es débil');
      score += 40;
    }
    const red = score > 0;
    const age = now - Date.parse(e.passwordChangedAt);
    if (age > YEAR_MS) {
      reasons.push(`Tiene más de ${Math.floor(age / YEAR_MS)} año${age >= 2 * YEAR_MS ? 's' : ''}`);
      score += 10;
    }
    if (ctx.passkeyDomains?.has(hostOf(e.url))) {
      reasons.push('El sitio acepta passkey');
      score += 5;
    }
    out.set(e.id, { light: red ? 'red' : score > 0 ? 'yellow' : 'green', reasons, score });
  }
  return out;
}

/** Orden de "Rotar todo": primero lo urgente; las cuentas críticas (manuales) van al final con aviso propio. */
export function rotationQueue(entries: Entry[], risks: Map<string, Risk>): Entry[] {
  const tierOrder = { auto: 0, guided: 1, manual: 2 } as const;
  return entries
    .filter((e) => (risks.get(e.id)?.light ?? 'green') !== 'green')
    .sort((a, b) => tierOrder[a.tier] - tierOrder[b.tier] || risks.get(b.id)!.score - risks.get(a.id)!.score);
}
