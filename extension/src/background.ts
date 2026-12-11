import { lock } from './session';

// Bloqueo al vencer el tiempo o cuando la compu queda inactiva o bloqueada.
chrome.alarms.onAlarm.addListener((a) => {
  if (a.name === 'lock') void lock();
});
chrome.idle.setDetectionInterval(120);
chrome.idle.onStateChanged.addListener((state) => {
  if (state !== 'active') void lock();
});
chrome.storage.session.setAccessLevel?.({ accessLevel: 'TRUSTED_CONTEXTS' });
