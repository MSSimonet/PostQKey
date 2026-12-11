// Prueba de punta a punta en Chrome con una llave FIDO2 virtual que soporta PRF (protocolo DevTools WebAuthn).
// Crea la bóveda, registra la llave, cierra, abre tocando la llave y verifica que una llave desconocida no abre.
// Uso: npm run build && npm run e2e      (CHROME_PATH para otro binario de Chrome)
import { chromium } from 'playwright-core';
import { preview } from 'vite';
import assert from 'node:assert/strict';

const server = await preview({ preview: { port: 4174, strictPort: true }, logLevel: 'silent' });
const url = 'http://localhost:4174/';
const browser = await chromium.launch({ executablePath: process.env.CHROME_PATH ?? '/usr/bin/google-chrome', args: ['--no-sandbox'] });
let failed = false;
try {
  const ctx = await browser.newContext({ viewport: { width: 412, height: 915 }, acceptDownloads: true });
  const page = await ctx.newPage();
  const errors = [];
  page.on('pageerror', (e) => errors.push(String(e)));

  const cdp = await ctx.newCDPSession(page);
  await cdp.send('WebAuthn.enable');
  const { authenticatorId } = await cdp.send('WebAuthn.addVirtualAuthenticator', {
    options: { protocol: 'ctap2', transport: 'usb', hasResidentKey: true, hasUserVerification: true, isUserVerified: true, hasPrf: true, automaticPresenceSimulation: true },
  });

  await page.goto(url);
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

  // registrar la llave
  await page.getByText('Más opciones').click();
  await page.getByRole('button', { name: 'Llaves de seguridad y formas de abrir' }).click();
  await page.getByLabel('Nombre de la llave').fill('YubiKey azul');
  await page.getByRole('button', { name: 'Conectar y registrar llave' }).click();
  await page.getByText('Listo: "YubiKey azul" ya abre tu bóveda.').waitFor({ timeout: 30_000 });
  if (process.env.SHOTS) await page.screenshot({ path: `${process.env.SHOTS}/9-llaves.png`, fullPage: true });
  await page.getByRole('button', { name: /Volver/ }).click();

  // cerrar y abrir con la llave
  await page.getByRole('button', { name: 'Cerrar la bóveda' }).click();
  if (process.env.SHOTS) await page.screenshot({ path: `${process.env.SHOTS}/10-abrir-con-llave.png`, fullPage: true });
  await page.getByRole('button', { name: 'Abrir con mi llave' }).click();
  await page.getByRole('heading', { name: 'Mis cuentas' }).waitFor({ timeout: 30_000 });
  console.log('✓ abrió con la llave FIDO2 (PRF)');

  // otra llave (sin la credencial registrada) no abre
  await page.getByRole('button', { name: 'Cerrar la bóveda' }).click();
  await cdp.send('WebAuthn.removeVirtualAuthenticator', { authenticatorId });
  await cdp.send('WebAuthn.addVirtualAuthenticator', {
    options: { protocol: 'ctap2', transport: 'usb', hasResidentKey: true, hasUserVerification: true, isUserVerified: true, hasPrf: true, automaticPresenceSimulation: true },
  });
  await page.getByRole('button', { name: 'Abrir con mi llave' }).click();
  await page.getByRole('alert').waitFor({ timeout: 60_000 });
  console.log('✓ una llave desconocida no abre:', (await page.getByRole('alert').textContent()).trim());

  // la frase sigue funcionando
  await page.getByLabel('Tu frase secreta').fill(phrase);
  await page.getByRole('button', { name: 'Abrir', exact: true }).click();
  await page.getByRole('heading', { name: 'Mis cuentas' }).waitFor({ timeout: 30_000 });
  console.log('✓ la frase sigue abriendo la bóveda');

  // Recifrar todo: kit nuevo, la llave se quita y la frase sigue abriendo
  await page.getByText('Más opciones').click();
  await page.getByRole('button', { name: 'Llaves de seguridad y formas de abrir' }).click();
  await page.getByRole('button', { name: 'Recifrar todo' }).click();
  await page.getByLabel('Tu frase secreta').fill(phrase);
  await page.getByLabel('Entiendo que el kit de emergencia anterior deja de servir').check();
  await page.getByRole('button', { name: 'Recifrar todo' }).click();
  await page.getByRole('heading', { name: 'Tu kit de emergencia' }).waitFor({ timeout: 60_000 });
  assert.equal(await page.locator('ol.words li').count(), 24);
  await page.getByLabel('Ya lo imprimí o lo anoté').check();
  await page.getByRole('button', { name: 'Entrar a mi bóveda' }).click();
  await page.getByRole('heading', { name: 'Formas de abrir la bóveda' }).waitFor();
  assert.equal(await page.getByText('YubiKey azul', { exact: true }).count(), 0, 'la llave se quitó');
  await page.getByRole('button', { name: /Volver/ }).click();
  await page.getByRole('button', { name: 'Cerrar la bóveda' }).click();
  assert.equal(await page.getByRole('button', { name: 'Abrir con mi llave' }).count(), 0);
  await page.getByLabel('Tu frase secreta').fill(phrase);
  await page.getByRole('button', { name: 'Abrir', exact: true }).click();
  await page.getByRole('heading', { name: 'Mis cuentas' }).waitFor({ timeout: 30_000 });
  console.log('✓ recifrar todo: kit nuevo, llave quitada y la frase sigue abriendo');
  assert.deepEqual(errors, []);
} catch (e) {
  failed = true;
  console.error('✗', e);
} finally {
  await browser.close();
  await new Promise((r) => server.httpServer.close(r));
}
process.exit(failed ? 1 : 0);
