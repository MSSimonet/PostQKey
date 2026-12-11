/**
 * Estado de la extensión.
 * - chrome.storage.local: solo el archivo de bóveda cifrado.
 * - chrome.storage.session: la clave de bóveda (VK) mientras está abierta. Vive en memoria, se borra al cerrar
 *   el navegador, no la ven los content scripts, y la extensión la borra a los 10 minutos o al quedar inactivo.
 */
import { fromBase64, toBase64 } from '../../src/crypto/bytes';
import type { VaultFile } from '../../src/vault/types';

export const UNLOCK_MINUTES = 10;

export async function getVaultFile(): Promise<VaultFile | undefined> {
  return (await chrome.storage.local.get('vault')).vault as VaultFile | undefined;
}

export async function setVaultFile(f: VaultFile): Promise<void> {
  const seen = await lastSeenSeq(f.id);
  await chrome.storage.local.set({ vault: f, [`seq:${f.id}`]: Math.max(seen, f.seq ?? 0) });
}

/** Último contador cargado en este navegador para esa bóveda: una copia más vieja se avisa antes de reemplazarla. */
export async function lastSeenSeq(vaultId: string): Promise<number> {
  const key = `seq:${vaultId}`;
  return Number((await chrome.storage.local.get(key))[key] ?? 0);
}

export async function getSessionKey(): Promise<Uint8Array | null> {
  const { vk, expires } = (await chrome.storage.session.get(['vk', 'expires'])) as { vk?: string; expires?: number };
  if (!vk || !expires || Date.now() > expires) {
    await lock();
    return null;
  }
  return fromBase64(vk);
}

export async function setSessionKey(vk: Uint8Array): Promise<void> {
  const expires = Date.now() + UNLOCK_MINUTES * 60_000;
  await chrome.storage.session.set({ vk: toBase64(vk), expires });
  await chrome.alarms.create('lock', { when: expires });
}

export async function lock(): Promise<void> {
  await chrome.storage.session.remove(['vk', 'expires']);
  await chrome.alarms.clear('lock');
}

/** Dominio exacto: mismo host (sin "www."), y solo https, salvo localhost para pruebas. */
export function sameSite(entryUrl: string, tabUrl: string): boolean {
  try {
    const tab = new URL(tabUrl);
    const secure = tab.protocol === 'https:' || (tab.protocol === 'http:' && tab.hostname === 'localhost');
    if (!secure || !entryUrl) return false;
    const entry = new URL(entryUrl.includes('://') ? entryUrl : `https://${entryUrl}`);
    const strip = (h: string) => h.toLowerCase().replace(/^www\./, '');
    // El puerto también cuenta (otro puerto es otro servicio), salvo en localhost para las pruebas.
    if (tab.hostname !== 'localhost' && entry.port !== tab.port) return false;
    return strip(entry.hostname) === strip(tab.hostname);
  } catch {
    return false;
  }
}
