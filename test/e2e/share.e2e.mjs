// Dos personas en navegadores separados: Bea manda su tarjeta, Ana le comparte una cuenta con
// X-Wing + firma Ed25519/ML-DSA-65, y Bea la recibe en su bóveda.
import { chromium } from 'playwright-core';
import { preview } from 'vite';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'pqk-'));
const server = await preview({ preview: { port: 4175, strictPort: true }, logLevel: 'silent' });
const browser = await chromium.launch({ executablePath: process.env.CHROME_PATH ?? '/usr/bin/google-chrome', args: ['--no-sandbox'] });
let failed = false;

async function newPerson() {
  const ctx = await browser.newContext({ viewport: { width: 412, height: 915 }, acceptDownloads: true });
  const page = await ctx.newPage();
  page.errors = [];
  page.on('pageerror', (e) => page.errors.push(String(e)));
  await page.goto('http://localhost:4175/');
  await page.getByRole('button', { name: 'Crear mi bóveda' }).click();
  let phrase = (await page.locator('.phrase').textContent()).trim();
  page.phrase = phrase;
  await page.getByLabel('Ya la anoté en papel').check();
  await page.getByRole('button', { name: 'Seguir' }).click();
  await page.getByRole('button', { name: /No tengo pendrive/ }).click();
  // sin pendrive la frase pasa a 8 palabras: hay que anotar la nueva
  phrase = (await page.locator('.phrase').textContent()).trim();
  page.phrase = phrase;
  assert.equal(phrase.split(' ').length, 8, 'sin pendrive, 8 palabras');
  await page.getByLabel('Ya la anoté en papel').check();
  await page.getByRole('button', { name: 'Seguir' }).click();
  await page.getByLabel('Tu frase').fill(phrase);
  await page.getByRole('button', { name: 'Crear mi bóveda' }).click();
  await page.getByLabel('Ya lo imprimí o lo anoté').check({ timeout: 60_000 });
  await page.getByRole('button', { name: 'Entrar a mi bóveda' }).click();
  return page;
}
const openShare = async (page) => {
  await page.getByText('Más opciones').click();
  await page.getByRole('button', { name: 'Compartir con alguien de confianza' }).click();
  // antes de compartir se vuelve a pedir la frase
  await page.getByRole('heading', { name: 'Confirmá que sos vos' }).waitFor();
  await page.getByRole('button', { name: 'Confirmar', exact: true }).waitFor();
  await page.getByLabel('Tu frase secreta').fill('frase equivocada de seis palabras mal');
  await page.getByRole('button', { name: 'Confirmar', exact: true }).click();
  await page.getByText('No coincide. Probá de nuevo.').waitFor({ timeout: 30_000 });
  await page.getByLabel('Tu frase secreta').fill(page.phrase);
  await page.getByRole('button', { name: 'Confirmar', exact: true }).click();
  await page.getByRole('heading', { name: 'Compartir con alguien de confianza' }).waitFor({ timeout: 30_000 });
};
const save = async (page, trigger, name) => {
  const [dl] = await Promise.all([page.waitForEvent('download'), trigger()]);
  const p = path.join(tmp, name);
  await dl.saveAs(p);
  return p;
};

try {
  const ana = await newPerson();
  const bea = await newPerson();

  // Bea descarga su tarjeta
  await openShare(bea);
  await bea.getByRole('button', { name: 'Mi tarjeta de contacto' }).click();
  await bea.getByLabel('Tu nombre').fill('Bea');
  const beaWords = (await bea.locator('.phrase').textContent()).trim();
  const card = await save(bea, () => bea.getByRole('button', { name: 'Descargar mi tarjeta' }).click(), 'bea.json');

  // Ana agrega una cuenta y se la comparte
  await ana.getByRole('button', { name: 'Agregar una cuenta' }).click();
  await ana.getByLabel('Nombre (ej.: Booking)').fill('Netflix familiar');
  await ana.getByLabel('Contraseña', { exact: true }).fill('Cl4ve-Compartida!2026');
  await ana.getByRole('button', { name: 'Guardar' }).click();
  await openShare(ana);
  await ana.getByRole('button', { name: 'Compartir cuentas' }).click();
  await ana.getByLabel('1. Tarjeta de contacto de la otra persona').setInputFiles(card);
  assert.equal((await ana.locator('.phrase').textContent()).trim(), beaWords, 'Ana ve las mismas 12 palabras que Bea');
  await ana.getByLabel('Las palabras coinciden').check();
  await ana.getByLabel('Netflix familiar').check();
  await ana.getByLabel('Tu nombre (lo va a ver quien reciba)').fill('Ana');
  if (process.env.SHOTS) await ana.screenshot({ path: `${process.env.SHOTS}/11-compartir.png`, fullPage: true });
  const pkg = await save(ana, () => ana.getByRole('button', { name: 'Crear paquete cifrado' }).click(), 'paquete.json');
  assert.ok(!fs.readFileSync(pkg, 'utf8').includes('Cl4ve-Compartida'), 'el paquete no tiene la clave en claro');

  // Bea lo recibe
  await bea.getByRole('button', { name: /Volver/ }).click();
  await bea.getByRole('button', { name: 'Recibir cuentas' }).click();
  await bea.getByLabel('Archivo que te mandaron').setInputFiles(pkg);
  await bea.getByText('Dice venir de').waitFor();
  assert.ok(await bea.getByRole('button', { name: 'Guardar en mi bóveda' }).isDisabled(), 'no guarda sin confirmar las palabras');
  await bea.getByLabel('Llamé a esa persona y me leyó estas mismas palabras').check();
  await bea.getByRole('button', { name: 'Guardar en mi bóveda' }).click();
  await bea.getByText('Se guardaron 1 cuenta(s) en tu bóveda.').waitFor();
  await bea.getByRole('button', { name: /Volver/ }).click(); // al menú de compartir
  await bea.getByRole('button', { name: /Volver/ }).click(); // a mis cuentas
  await bea.getByRole('heading', { name: 'Mis cuentas' }).waitFor();
  assert.equal(await bea.locator('.entry-title', { hasText: 'Netflix familiar' }).count(), 1);
  console.log('✓ Bea recibió la cuenta compartida por Ana (X-Wing + Ed25519/ML-DSA-65)');

  // Ana no puede abrir un paquete dirigido a Bea
  await ana.getByRole('button', { name: /Volver/ }).click();
  await ana.getByRole('button', { name: 'Recibir cuentas' }).click();
  await ana.getByLabel('Archivo que te mandaron').setInputFiles(pkg);
  await ana.getByText('Este paquete es para otra persona.').waitFor();
  console.log('✓ un paquete para Bea no lo abre nadie más');
  assert.deepEqual([...ana.errors, ...bea.errors], []);
} catch (e) {
  failed = true;
  console.error('✗', e);
} finally {
  await browser.close();
  await new Promise((r) => server.httpServer.close(r));
  fs.rmSync(tmp, { recursive: true, force: true });
}
process.exit(failed ? 1 : 0);
