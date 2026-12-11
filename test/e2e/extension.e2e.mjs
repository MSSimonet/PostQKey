/* global chrome */
// La extensión cargada en Chrome: importa la copia cifrada, se abre con la frase y completa el login
// solo en el sitio exacto de la cuenta.
import { chromium } from 'playwright-core';
import { preview } from 'vite';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';

const extPath = path.resolve('dist-extension');
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'pqk-ext-'));
const app = await preview({ preview: { port: 4177, strictPort: true }, logLevel: 'silent' });
const login = http
  .createServer((_, res) => {
    res.setHeader('content-type', 'text/html; charset=utf-8');
    res.end('<!doctype html><title>Login</title><form><input id="u" type="email"><input id="p" type="password"><button>Entrar</button></form>');
  })
  .listen(4178);

const ctx = await chromium.launchPersistentContext(path.join(tmp, 'perfil'), {
  executablePath: process.env.CHROME_PATH ?? '/usr/bin/google-chrome',
  headless: true,
  acceptDownloads: true,
  viewport: { width: 900, height: 900 },
  args: ['--no-sandbox', `--disable-extensions-except=${extPath}`, `--load-extension=${extPath}`],
});
let failed = false;
try {
  const sw = ctx.serviceWorkers()[0] ?? (await ctx.waitForEvent('serviceworker'));
  const extId = new URL(sw.url()).host;

  // 1. En la app: bóveda con una cuenta de localhost y otra de otro sitio; descargar copia
  const page = ctx.pages()[0] ?? (await ctx.newPage());
  await page.goto('http://localhost:4177/');
  await page.getByRole('button', { name: 'Crear mi bóveda' }).click();
  let phrase = (await page.locator('.phrase').textContent()).trim();
  await page.getByLabel('Ya la anoté en papel').check();
  await page.getByRole('button', { name: 'Seguir' }).click();
  await page.getByRole('button', { name: /No tengo pendrive/ }).click();
  // sin pendrive la frase pasa a 8 palabras: hay que anotar la nueva
  phrase = (await page.locator('.phrase').textContent()).trim();
  assert.equal(phrase.split(' ').length, 8, 'sin pendrive, 8 palabras');
  await page.getByLabel('Ya la anoté en papel').check();
  await page.getByRole('button', { name: 'Seguir' }).click();
  await page.getByLabel('Tu frase').fill(phrase);
  await page.getByRole('button', { name: 'Crear mi bóveda' }).click();
  await page.getByLabel('Ya lo imprimí o lo anoté').check({ timeout: 60_000 });
  await page.getByRole('button', { name: 'Entrar a mi bóveda' }).click();
  for (const [title, url, user, pw] of [
    ['Sitio de prueba', 'localhost', 'ana@ejemplo.com', 'Clave-Login!2026'],
    ['Otro sitio', 'otro-sitio.com', 'ana', 'No-Debe-Aparecer!1'],
  ]) {
    await page.getByRole('button', { name: 'Agregar una cuenta' }).click();
    await page.getByLabel('Nombre (ej.: Booking)').fill(title);
    await page.getByLabel('Dirección web (opcional)').fill(url);
    await page.getByLabel('Usuario o correo').fill(user);
    await page.getByLabel('Contraseña', { exact: true }).fill(pw);
    await page.getByRole('button', { name: 'Guardar' }).click();
  }
  await page.getByText('Más opciones').click();
  await page.getByRole('button', { name: 'Descargar copia cifrada' }).click();
  await page.getByLabel('Tu frase secreta').fill(phrase);
  const [dl] = await Promise.all([page.waitForEvent('download'), page.getByRole('button', { name: 'Confirmar', exact: true }).click()]);
  const copy = path.join(tmp, 'copia.json');
  await dl.saveAs(copy);

  // 2. Opciones de la extensión: cargar la copia y abrir
  const opts = await ctx.newPage();
  await opts.goto(`chrome-extension://${extId}/options.html`);
  await opts.getByLabel('1. Copia cifrada de tu bóveda').setInputFiles(copy);
  await opts.getByLabel('Tu frase secreta').fill(phrase);
  await opts.getByRole('button', { name: 'Abrir', exact: true }).click();
  await opts.getByText(/Bóveda abierta por 10 minutos/).waitFor({ timeout: 30_000 });
  if (process.env.SHOTS) await opts.locator('main').screenshot({ path: `${process.env.SHOTS}/14-extension-opciones.png` });

  // 3. Página de login y el botón de la extensión
  const site = await ctx.newPage();
  await site.goto('http://localhost:4178/');
  await site.bringToFront();
  const popupPromise = ctx.waitForEvent('page');
  await opts.evaluate(() => chrome.windows.create({ url: 'popup.html', type: 'popup', width: 400, height: 500 }));
  const popup = await popupPromise;
  await popup.getByText('Sitio: localhost').waitFor();
  assert.equal(await popup.getByText('Completar Otro sitio').count(), 0, 'no ofrece cuentas de otros sitios');
  if (process.env.SHOTS) await popup.locator('main').screenshot({ path: `${process.env.SHOTS}/15-extension-popup.png` });
  await popup.getByRole('button', { name: /Completar Sitio de prueba/ }).click();
  await popup.getByText('Listo: se completó Sitio de prueba.').waitFor();
  assert.equal(await site.locator('#u').inputValue(), 'ana@ejemplo.com');
  assert.equal(await site.locator('#p').inputValue(), 'Clave-Login!2026');
  console.log('✓ la extensión completó el login solo en el sitio exacto');

  // 4. Bloquear desde el botón
  await popup.getByRole('button', { name: 'Cerrar la bóveda' }).click();
  await popup.getByRole('button', { name: 'Abrir la bóveda' }).waitFor();
  console.log('✓ la extensión se bloquea y olvida la clave');

  // 5. Si alguien altera la copia guardada, el botón lo avisa en vez de mostrar cuentas
  await opts.getByLabel('Tu frase secreta').fill(phrase);
  await opts.getByRole('button', { name: 'Abrir', exact: true }).click();
  // el aviso de "abierta" del paso 2 sigue en pantalla: esperar a que la clave esté de verdad en la sesión
  for (let i = 0; !(await opts.evaluate(async () => !!(await chrome.storage.session.get('vk')).vk)); i++) {
    if (i > 300) throw new Error('la bóveda no se abrió en la extensión');
    await opts.waitForTimeout(100);
  }
  await opts.evaluate(async () => {
    const { vault } = await chrome.storage.local.get('vault');
    vault.seq += 5;
    await chrome.storage.local.set({ vault });
  });
  await popup.reload();
  await popup.getByText('La firma del archivo no coincide: alguien lo modificó.').waitFor({ timeout: 15_000 });
  console.log('✓ una copia alterada se detecta y no se usa');

  // 6. Quitar la firma tampoco sirve: un archivo sin firma se rechaza
  await opts.evaluate(async () => {
    const { vault } = await chrome.storage.local.get('vault');
    vault.seq -= 5;
    delete vault.signature;
    await chrome.storage.local.set({ vault });
  });
  await popup.reload();
  await popup.getByText(/Este archivo no tiene firma/).waitFor({ timeout: 15_000 });
  console.log('✓ una copia sin firma se rechaza');
} catch (e) {
  failed = true;
  console.error('✗', e);
} finally {
  await ctx.close();
  login.close();
  await new Promise((r) => app.httpServer.close(r));
  fs.rmSync(tmp, { recursive: true, force: true });
}
process.exit(failed ? 1 : 0);
