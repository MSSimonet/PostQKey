// Pasar la bóveda de un dispositivo a otro con el flujo de QR (por texto, porque el navegador de prueba no tiene cámara).
import { chromium } from 'playwright-core';
import { preview } from 'vite';
import assert from 'node:assert/strict';

const server = await preview({ preview: { port: 4176, strictPort: true }, logLevel: 'silent' });
const browser = await chromium.launch({ executablePath: process.env.CHROME_PATH ?? '/usr/bin/google-chrome', args: ['--no-sandbox'] });
let failed = false;
try {
  const ctxA = await browser.newContext({ viewport: { width: 412, height: 915 } });
  const ctxB = await browser.newContext({ viewport: { width: 412, height: 915 } });
  const a = await ctxA.newPage();
  const b = await ctxB.newPage();
  const errors = [];
  for (const p of [a, b]) p.on('pageerror', (e) => errors.push(String(e)));

  // A: bóveda con dos cuentas
  await a.goto('http://localhost:4176/');
  await a.getByRole('button', { name: 'Crear mi bóveda' }).click();
  let phrase = (await a.locator('.phrase').textContent()).trim();
  await a.getByLabel('Ya la anoté en papel').check();
  await a.getByRole('button', { name: 'Seguir' }).click();
  await a.getByRole('button', { name: /No tengo pendrive/ }).click();
  // sin pendrive la frase pasa a 8 palabras: hay que anotar la nueva
  phrase = (await a.locator('.phrase').textContent()).trim();
  assert.equal(phrase.split(' ').length, 8, 'sin pendrive, 8 palabras');
  await a.getByLabel('Ya la anoté en papel').check();
  await a.getByRole('button', { name: 'Seguir' }).click();
  await a.getByLabel('Tu frase').fill(phrase);
  await a.getByRole('button', { name: 'Crear mi bóveda' }).click();
  await a.getByLabel('Ya lo imprimí o lo anoté').check({ timeout: 60_000 });
  await a.getByRole('button', { name: 'Entrar a mi bóveda' }).click();
  for (const t of ['Banco', 'Correo']) {
    await a.getByRole('button', { name: 'Agregar una cuenta' }).click();
    await a.getByLabel('Nombre (ej.: Booking)').fill(t);
    await a.getByLabel('Contraseña', { exact: true }).fill(`Clave-${t}-Larga!2026`);
    await a.getByRole('button', { name: 'Guardar' }).click();
  }

  // B: dispositivo nuevo muestra su código
  await b.goto('http://localhost:4176/');
  await b.getByRole('button', { name: 'Traer mi bóveda desde otro dispositivo' }).click();
  if (process.env.SHOTS) await b.screenshot({ path: `${process.env.SHOTS}/12-traer-boveda.png`, fullPage: true });
  const offer = await b.getByTestId('offer-text').inputValue();

  // A "escanea" el código de B y muestra los cuadros
  await a.getByText('Más opciones').click();
  await a.getByRole('button', { name: 'Pasar a otro dispositivo' }).click();
  await a.getByRole('heading', { name: 'Confirmá que sos vos' }).waitFor();
  await a.getByLabel('Tu frase secreta').fill(phrase);
  await a.getByRole('button', { name: 'Confirmar', exact: true }).click();
  await a.getByText('No tengo cámara: pegar el código').click();
  await a.getByLabel('Código', { exact: true }).fill(offer);
  await a.getByRole('button', { name: 'Usar este código' }).click();
  const frames = await a.getByTestId('frames-text').inputValue();
  const sendWords = (await a.getByTestId('send-words').textContent()).trim();
  if (process.env.SHOTS) await a.screenshot({ path: `${process.env.SHOTS}/13-qr-animado.png`, fullPage: true });
  console.log(`  ${frames.split('\n').length} cuadros de QR`);

  // B "escanea" los cuadros, en desorden
  await b.getByRole('button', { name: 'Ya lo escaneó, seguir' }).click();
  await b.getByText('No tengo cámara: pegar el código').click();
  await b.getByLabel('Código', { exact: true }).fill(frames.split('\n').reverse().join('\n'));
  await b.getByRole('button', { name: 'Usar este código' }).click();
  assert.equal((await b.getByTestId('receive-words').textContent()).trim(), sendWords, 'las dos pantallas muestran las mismas palabras');
  await b.getByRole('button', { name: 'Coinciden, guardar' }).click();

  // B abre la bóveda con la misma frase
  await b.getByLabel('Tu frase secreta').fill(phrase);
  await b.getByRole('button', { name: 'Abrir', exact: true }).click();
  await b.getByRole('heading', { name: 'Mis cuentas' }).waitFor({ timeout: 30_000 });
  assert.equal(await b.locator('.entry').count(), 2);
  console.log('✓ la bóveda pasó al otro dispositivo por QR (X-Wing) y abre con la misma frase');
  assert.deepEqual(errors, []);
} catch (e) {
  failed = true;
  console.error('✗', e);
} finally {
  await browser.close();
  await new Promise((r) => server.httpServer.close(r));
}
process.exit(failed ? 1 : 0);
