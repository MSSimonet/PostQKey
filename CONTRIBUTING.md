# Cómo contribuir

Gracias por querer mejorar PostQKey. Este proyecto cuida dos cosas por encima de todo: **que sea seguro** y **que lo pueda usar cualquier persona**. Cada cambio se revisa con esas dos preguntas.

## Antes de empezar

- Para una falla de seguridad, **no abras un issue**: seguí [SECURITY.md](SECURITY.md).
- Para algo más grande que un arreglo chico, abrí primero un issue y conversemos el enfoque.
- Leé el [modelo de amenazas](THREAT_MODEL.md) y [CRIPTOGRAFIA.md](docs/CRIPTOGRAFIA.md) si tu cambio toca el formato de la bóveda o la criptografía.

## Entorno

```bash
npm ci
npm run dev
```

Requiere Node.js 22. Para las pruebas de punta a punta hace falta Chrome o Chromium instalado.

## Antes de mandar un PR

```bash
npm run lint && npm run typecheck && npm test && npm run build && npm run e2e
```

CI corre lo mismo, más `npm audit` (CodeQL solo corre si el repositorio es público).

## Reglas del código

- **TypeScript estricto**, sin `any` salvo justificación.
- **Aleatoriedad solo con `crypto.getRandomValues`** (vía `randomBytes` / `randomInt`). Lint prohíbe `Math.random`.
- **Nada de criptografía casera.** Se usan `@noble` / `@scure` y `hash-wasm`, en versiones exactas. Una primitiva nueva necesita vectores de prueba oficiales.
- **Separación de dominios:** toda etiqueta de HKDF, AAD o firma empieza con `postqkey/v1/` y no se reutiliza para otro propósito.
- **Cambios de formato** del archivo de bóveda: subir la versión del formato, mantener la lectura de la anterior y agregar un test.
- **Sin dependencias en tiempo de ejecución desde CDNs.** Cada dependencia nueva se justifica en el PR.

## Reglas de la interfaz

- Una tarea por pantalla, con un botón principal claro.
- Textos en castellano rioplatense, cortos y sin jerga ("clave", no "credencial").
- Contraste AAA, objetivos táctiles de 48 px como mínimo, todo usable con teclado y lector de pantalla.
- Cada pantalla nueva lleva su texto de **Ayuda**.

## Commits y PRs

- Mensajes en castellano, en imperativo y con una primera línea de hasta 72 caracteres ("Agrega chequeo de…").
- Un PR por tema. Completá la plantilla, incluido qué probaste.
- Si cambia algo visible, agregá una captura.
- Si cambia el comportamiento, actualizá el [CHANGELOG](CHANGELOG.md) en la sección *Sin publicar*.

## Licencia

Al contribuir aceptás que tu aporte se publique bajo [AGPL-3.0](LICENSE).
