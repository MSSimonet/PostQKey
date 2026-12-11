import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { App } from './ui/App';
import './ui/styles.css';

/**
 * Contra clickjacking: una CSP en <meta> no puede fijar frame-ancestors, y GitHub Pages no permite encabezados.
 * Si la app está dentro de un marco de otro sitio, no se muestra.
 */
const framed = (() => {
  try {
    return window.top !== window.self;
  } catch {
    return true;
  }
})();

if (framed) {
  document.body.textContent = 'PostQKey no funciona dentro de otra página. Abrila directamente en su dirección.';
} else {
  createRoot(document.getElementById('root')!).render(
    <StrictMode>
      <App />
    </StrictMode>,
  );
}

if ('serviceWorker' in navigator && import.meta.env.PROD) {
  navigator.serviceWorker.register('./sw.js').catch(() => undefined);
}
