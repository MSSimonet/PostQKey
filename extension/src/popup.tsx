import { StrictMode, useEffect, useState } from 'react';
import { createRoot } from 'react-dom/client';
import { UnlockedVault } from '../../src/vault/vault';
import { argon2id } from '../../src/crypto/kdf';
import type { Entry } from '../../src/vault/types';
import { getSessionKey, getVaultFile, lock, sameSite } from './session';
import '../../src/ui/styles.css';

/**
 * Corre dentro de la página: completa el primer campo de contraseña visible y el usuario anterior a él.
 * Antes vuelve a comprobar el origen: entre que se abrió el botón y el toque, la pestaña pudo navegar a otro sitio.
 * Esta función se serializa y se inyecta, así que no puede usar nada de afuera.
 */
function fill(expectedOrigin: string, username: string, password: string): 'ok' | 'no-field' | 'wrong-site' {
  if (location.origin !== expectedOrigin || window.top !== window) return 'wrong-site';
  const visible = (el: HTMLElement) => !!(el.offsetWidth || el.offsetHeight || el.getClientRects().length);
  const pw = Array.from(document.querySelectorAll<HTMLInputElement>('input[type="password"]')).find(visible);
  if (!pw) return 'no-field';
  const set = (el: HTMLInputElement, v: string) => {
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!.call(el, v);
    el.dispatchEvent(new Event('input', { bubbles: true }));
    el.dispatchEvent(new Event('change', { bubbles: true }));
  };
  const scope = pw.form ?? document;
  const candidates = Array.from(scope.querySelectorAll<HTMLInputElement>('input[type="email"], input[type="text"], input:not([type])')).filter(visible);
  const user = candidates.filter((el) => el.compareDocumentPosition(pw) & Node.DOCUMENT_POSITION_FOLLOWING).pop();
  if (user && username) set(user, username);
  set(pw, password);
  return 'ok';
}

/** La pestaña normal activa más reciente (la que estaba mirando la persona al abrir el botón). */
async function currentTab(): Promise<chrome.tabs.Tab | undefined> {
  const tabs = await chrome.tabs.query({ active: true, windowType: 'normal' });
  return tabs.sort((a, b) => (b.lastAccessed ?? 0) - (a.lastAccessed ?? 0))[0];
}

function Popup() {
  const [state, setState] = useState<'loading' | 'empty' | 'locked' | 'open'>('loading');
  const [tab, setTab] = useState<chrome.tabs.Tab>();
  const [matches, setMatches] = useState<Entry[]>([]);
  const [msg, setMsg] = useState<string | null>(null);

  useEffect(() => {
    void (async () => {
      const file = await getVaultFile();
      if (!file) return setState('empty');
      const vk = await getSessionKey();
      if (!vk) return setState('locked');
      const v = new UnlockedVault(file, vk, argon2id);
      v.verifySignature();
      const t = await currentTab();
      setTab(t);
      setMatches(t?.url ? v.list().filter((e) => sameSite(e.url, t.url!)) : []);
      v.lock();
      setState('open');
    })().catch((e) => {
      setMsg(e instanceof Error ? e.message : String(e));
      setState('locked');
    });
  }, []);

  const host = tab?.url ? new URL(tab.url).hostname : '';
  return (
    <main className="screen popup">
      <h1>PostQKey</h1>
      {state === 'empty' && (
        <>
          <p>Todavía no cargaste tu bóveda en este navegador.</p>
          <button className="primary" onClick={() => chrome.runtime.openOptionsPage()}>
            Cargar mi bóveda
          </button>
        </>
      )}
      {state === 'locked' && (
        <button className="primary" onClick={() => chrome.runtime.openOptionsPage()}>
          Abrir la bóveda
        </button>
      )}
      {state === 'open' && (
        <>
          <p className="hint">Sitio: {host || 'ninguno'}</p>
          {matches.length === 0 ? (
            <p>No hay cuentas guardadas para este sitio exacto.</p>
          ) : (
            <ul className="entries">
              {matches.map((e) => (
                <li key={e.id}>
                  <button
                    className="entry"
                    onClick={async () => {
                      // Revalidar justo antes de inyectar: la pestaña pudo cambiar de sitio desde que se abrió el botón.
                      const now = await chrome.tabs.get(tab!.id!);
                      if (!now.url || !sameSite(e.url, now.url) || new URL(now.url).origin !== new URL(tab!.url!).origin) {
                        setMsg('La pestaña cambió de sitio. Cerrá y volvé a abrir PostQKey.');
                        return;
                      }
                      const origin = new URL(now.url).origin;
                      const [r] = await chrome.scripting.executeScript({ target: { tabId: tab!.id!, allFrames: false }, func: fill, args: [origin, e.username, e.password] });
                      setMsg(
                        r?.result === 'ok'
                          ? `Listo: se completó ${e.title}.`
                          : r?.result === 'wrong-site'
                            ? 'La pestaña cambió de sitio. No se completó nada.'
                            : 'No encontré un campo de contraseña en esta página.',
                      );
                    }}
                  >
                    <span className="entry-title">Completar {e.title}</span>
                    <span className="entry-sub">{e.username}</span>
                  </button>
                </li>
              ))}
            </ul>
          )}
          <button className="secondary" onClick={() => lock().then(() => setState('locked'))}>
            Cerrar la bóveda
          </button>
        </>
      )}
      {msg && <p role="status">{msg}</p>}
    </main>
  );
}

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <Popup />
  </StrictMode>,
);
