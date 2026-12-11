import { defineConfig, type Plugin } from 'vite';
import { readFileSync, writeFileSync } from 'node:fs';
import react from '@vitejs/plugin-react';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = dirname(fileURLToPath(import.meta.url));

/**
 * Solo para las pruebas automáticas: el navegador de prueba no puede tocar el botón de la extensión (que es lo que
 * da el permiso activeTab), así que se agrega permiso para localhost. La build normal no lo tiene.
 */
const e2ePermissions = (): Plugin => ({
  name: 'postqkey-e2e-permissions',
  apply: () => process.env.PQK_E2E === '1',
  closeBundle() {
    const file = resolve(__dirname, 'dist-extension/manifest.json');
    const m = JSON.parse(readFileSync(file, 'utf8'));
    m.host_permissions = ['http://localhost/*'];
    writeFileSync(file, JSON.stringify(m, null, 2));
  },
});

/** Build de la extensión (Manifest V3). Reutiliza el núcleo criptográfico de la app. */
export default defineConfig({
  root: resolve(__dirname, 'extension'),
  publicDir: resolve(__dirname, 'extension/public'),
  base: './',
  plugins: [react(), e2ePermissions()],
  worker: { format: 'es' },
  build: {
    outDir: resolve(__dirname, 'dist-extension'),
    emptyOutDir: true,
    target: 'es2022',
    rollupOptions: {
      input: {
        popup: resolve(__dirname, 'extension/popup.html'),
        options: resolve(__dirname, 'extension/options.html'),
        background: resolve(__dirname, 'extension/src/background.ts'),
      },
      output: { entryFileNames: (c) => (c.name === 'background' ? 'background.js' : 'assets/[name]-[hash].js') },
    },
  },
});
