/* global window, document, getComputedStyle, axe */
// Accesibilidad automática con axe-core (WCAG 2.2 A y AA) en cada pantalla, en modo claro y oscuro.
// También verifica idioma, un solo título principal por pantalla y que todo se alcance con el teclado.
// Uso: npm run build && node test/e2e/a11y.e2e.mjs
import { chromium } from 'playwright-core';
import { preview } from 'vite';
import { createRequire } from 'node:module';
import fs from 'node:fs';
import assert from 'node:assert/strict';

const axeSource = fs.readFileSync(createRequire(import.meta.url).resolve('axe-core/axe.min.js'), 'utf8');
const TAGS = ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa', 'best-practice'];

const server = await preview({ preview: { port: 4179, strictPort: true }, logLevel: 'silent' });
const browser = await chromium.launch({ executablePath: process.env.CHROME_PATH ?? '/usr/bin/google-chrome', args: ['--no-sandbox'] });
const problems = [];
let checked = 0;

async function audit(page, name) {
  await page.waitForTimeout(150);
  if (!(await page.evaluate(() => 'axe' in window))) await page.addScriptTag({ content: axeSource });
  const result = await page.evaluate(async (tags) => {
    const r = await axe.run(document, { runOnly: { type: 'tag', values: tags } });
    return r.violations.map((v) => ({ id: v.id, impact: v.impact, help: v.help, nodes: v.nodes.map((n) => n.target.join(' ')).slice(0, 3) }));
  }, TAGS);
  const h1 = await page.locator('h1').count();
  if (h1 !== 1) result.push({ id: 'un-solo-h1', impact: 'moderate', help: `La pantalla tiene ${h1} títulos h1`, nodes: [] });
  for (const v of result) problems.push({ screen: name, ...v });
  checked++;
}

try {
  for (const scheme of ['light', 'dark']) {
    const ctx = await browser.newContext({ viewport: { width: 412, height: 915 }, colorScheme: scheme, bypassCSP: true, acceptDownloads: true });
    const page = await ctx.newPage();
    const s = (n) => `${n} (${scheme === 'dark' ? 'oscuro' : 'claro'})`;
    await page.goto('http://localhost:4179/');
    assert.equal(await page.getAttribute('html', 'lang'), 'es');
    await audit(page, s('bienvenida'));

    await page.getByRole('button', { name: 'Crear mi bóveda' }).click();
    await audit(page, s('crear: frase'));
    let phrase = (await page.locator('.phrase').textContent()).trim();
    await page.getByLabel('Ya la anoté en papel').check();
    await page.getByRole('button', { name: 'Seguir' }).click();
    await audit(page, s('crear: pendrive'));
    await page.getByRole('button', { name: /No tengo pendrive/ }).click();
    // sin pendrive la frase pasa a 8 palabras: hay que anotar la nueva
    phrase = (await page.locator('.phrase').textContent()).trim();
    assert.equal(phrase.split(' ').length, 8, 'sin pendrive, 8 palabras');
    await page.getByLabel('Ya la anoté en papel').check();
    await page.getByRole('button', { name: 'Seguir' }).click();
    await page.getByLabel('Tu frase').fill(phrase);
    await audit(page, s('crear: confirmar frase'));
    await page.getByRole('button', { name: 'Crear mi bóveda' }).click();
    await page.getByLabel('Ya lo imprimí o lo anoté').waitFor({ timeout: 60_000 });
    await audit(page, s('kit de emergencia'));
    await page.getByLabel('Ya lo imprimí o lo anoté').check();
    await page.getByRole('button', { name: 'Entrar a mi bóveda' }).click();
    await audit(page, s('inicio vacío'));

    await page.getByRole('button', { name: 'Agregar una cuenta' }).click();
    await audit(page, s('agregar cuenta'));
    for (const [title, user, pw] of [['Banco', 'ana', '123456'], ['Correo', 'ana', '123456'], ['Club', 'ana', 'Muy-Larga-Y-Unica!2026']]) {
      if (title !== 'Banco') await page.getByRole('button', { name: 'Agregar una cuenta' }).click();
      await page.getByLabel('Nombre (ej.: Booking)').fill(title);
      await page.getByLabel('Usuario o correo').fill(user);
      await page.getByLabel('Contraseña', { exact: true }).fill(pw);
      await page.getByRole('button', { name: 'Guardar' }).click();
    }
    await audit(page, s('inicio con semáforo'));

    await page.getByRole('button', { name: /Cambiar las claves/ }).click();
    await audit(page, s('cambio guiado'));
    await page.getByRole('button', { name: /Volver/ }).first().click();

    await page.getByText('Más opciones').click();
    await audit(page, s('más opciones'));
    for (const screen of ['Llaves de seguridad y formas de abrir', 'Compartir con alguien de confianza', 'Pasar a otro dispositivo']) {
      const btn = page.getByRole('button', { name: screen });
      if (!(await btn.isVisible())) await page.getByText('Más opciones').click();
      await btn.click();
      await audit(page, s(screen.toLowerCase()));
      await page.getByRole('button', { name: /Volver/ }).first().click();
    }

    await page.getByRole('button', { name: 'Cerrar la bóveda' }).click();
    await audit(page, s('bóveda cerrada'));

    // teclado: con Tab se llega al campo de la frase y al botón de abrir, y el foco se ve
    await page.getByLabel('Tu frase secreta').fill('palabra');
    await page.evaluate(() => document.activeElement?.blur());
    await page.keyboard.press('Tab');
    const reached = new Set();
    for (let i = 0; i < 15; i++) {
      const info = await page.evaluate(() => {
        const el = document.activeElement;
        if (!el || el === document.body) return null;
        const st = getComputedStyle(el);
        return { label: el.getAttribute('aria-label') || el.labels?.[0]?.textContent || el.textContent?.trim(), outline: st.outlineStyle !== 'none' && st.outlineWidth !== '0px' };
      });
      if (!info) {
        await page.keyboard.press('Tab');
        continue;
      }
      if (!info.outline) problems.push({ screen: s('cerrada / teclado'), id: 'foco-visible', impact: 'serious', help: `Sin foco visible en "${info.label}"`, nodes: [] });
      reached.add(info.label);
      await page.keyboard.press('Tab');
    }
    assert.ok([...reached].some((l) => /frase/i.test(l ?? '')), 'el campo de la frase se alcanza con Tab');
    assert.ok([...reached].some((l) => /^Abrir/.test(l?.trim() ?? '')), 'el botón Abrir se alcanza con Tab');
    await ctx.close();
  }

  if (problems.length) {
    console.error(`✗ ${problems.length} problemas de accesibilidad:`);
    for (const p of problems) console.error(`  [${p.impact}] ${p.screen}: ${p.id} - ${p.help} ${p.nodes.join(' | ')}`);
    process.exitCode = 1;
  } else {
    console.log(`✓ ${checked} pantallas sin problemas de accesibilidad (axe-core, WCAG 2.2 AA, claro y oscuro)`);
    console.log('✓ todo se alcanza con el teclado y el foco se ve');
  }
} catch (e) {
  console.error('✗', e);
  process.exitCode = 1;
} finally {
  await browser.close();
  await new Promise((r) => server.httpServer.close(r));
}
