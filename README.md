<p align="center">
  <img src="docs/img/portada.jpg" alt="PostQKey: bóveda de contraseñas zero-knowledge con llave física y criptografía post-cuántica" width="100%">
</p>

<p align="center">
  <a href="https://github.com/MSSimonet/PostQKey/actions/workflows/ci.yml"><img src="https://github.com/MSSimonet/PostQKey/actions/workflows/ci.yml/badge.svg" alt="CI"></a>
  <a href="https://github.com/MSSimonet/PostQKey/actions/workflows/codeql.yml"><img src="https://github.com/MSSimonet/PostQKey/actions/workflows/codeql.yml/badge.svg" alt="CodeQL"></a>
  <a href="CHANGELOG.md"><img src="https://img.shields.io/badge/versión-0.5.0-0b3d91" alt="Versión 0.5.0"></a>
  <a href="LICENSE"><img src="https://img.shields.io/badge/licencia-AGPL--3.0-0b3d91" alt="Licencia AGPL-3.0"></a>
  <img src="https://img.shields.io/badge/TypeScript-estricto-3178c6" alt="TypeScript estricto">
  <img src="https://img.shields.io/badge/post--cuántica-ML--KEM%20%2B%20ML--DSA-6f42c1" alt="Criptografía post-cuántica">
</p>

<p align="center">
  <b>Bóveda de contraseñas que se abre con una llave física y te guía para cambiar tus claves, una cuenta por vez.</b><br>
  Todo se cifra en tu dispositivo. Ni un servidor ni quien robe el archivo pueden leer tus contraseñas.
</p>

<p align="center">
  <a href="#qué-hace">Qué hace</a> ·
  <a href="#cómo-funciona">Cómo funciona</a> ·
  <a href="#seguridad-verificable">Seguridad</a> ·
  <a href="#empezar">Empezar</a> ·
  <a href="#documentación">Documentación</a> ·
  <a href="#hoja-de-ruta">Hoja de ruta</a>
</p>

---

## Por qué existe

La mayoría de la gente reutiliza contraseñas porque cambiarlas es tedioso, y los gestores existentes asumen que el usuario entiende de seguridad. PostQKey parte de la idea opuesta: **la parte difícil la hace la app**, y la interfaz está pensada para que la pueda usar una persona mayor o sin conocimientos técnicos, con letra grande, alto contraste y un solo paso por pantalla.

El nombre viene de *post-quantum key*: el cifrado simétrico de 256 bits ya resiste computadoras cuánticas, y todo lo que usa clave pública (compartir, sincronizar, firmar el archivo) es **híbrido clásico + post-cuántico**, así que para romperlo hay que vencer los dos algoritmos a la vez.

<p align="center">
  <img src="docs/img/recorrido.gif" alt="Recorrido por la app: abrir, semáforo, cambio guiado, llave FIDO2, compartir, QR y modo oscuro" width="360">
</p>

## Qué hace

### Desbloqueo fuerte sin comprar nada
- **Frase de 6 palabras + archivo de llave en un pendrive.** La frase la genera la app (66 bits) y se estira con **Argon2id** calibrado en cada dispositivo; el archivo suma 256 bits. Sin pendrive, la frase es de 8 palabras (88 bits).
- **Llave de seguridad FIDO2** (YubiKey o similar) con la extensión **WebAuthn PRF**: la bóveda se abre tocando la llave. Se puede registrar una segunda de respaldo.
- **Ranuras al estilo LUKS:** agregar o quitar un método de desbloqueo no recifra ningún dato.
- **Kit de emergencia** de 24 palabras, que se puede repartir con **Shamir 2 de 3** entre personas de confianza.

### Asistente de rotación
- **Semáforo de riesgo:** detecta claves repetidas, débiles, viejas o filtradas.
- **Cambio guiado** cuenta por cuenta, con el avance a la vista y tres niveles: automático, guiado y manual para cuentas críticas (banco, ARCA, correo principal).
- **Migración a passkeys** donde el sitio las acepta ("3 de 5 cuentas ya sin contraseña").
- **Chequeo de filtraciones privado** con k-anonimato: solo salen 5 caracteres de una huella SHA-1.

### Compartir y sincronizar, con criptografía post-cuántica
- **Compartir cuentas** con alguien de confianza en un paquete cifrado con **X-Wing (X25519 + ML-KEM-768)** y firmado con **Ed25519 + ML-DSA-65**. Antes, las dos personas confirman por teléfono una huella de 12 palabras.
- **Pasar la bóveda a otro dispositivo tuyo por QR**, sin nube ni red, hacia una clave X-Wing efímera y con 4 palabras de verificación.
- **Archivo de bóveda firmado** con un contador: una copia vieja o modificada se detecta al abrirla.

### En el navegador
- **Extensión (Chrome/Edge, Manifest V3)** que completa usuario y contraseña **solo en el dominio exacto** guardado y solo en https. La clave vive en memoria de sesión y se borra a los 10 minutos o al quedar inactiva la compu.
- **PWA instalable y 100% local:** funciona sin conexión, sin cuentas ni servidores propios.

## Capturas

| Crear la frase | Semáforo | Cambio guiado | Modo oscuro |
| :---: | :---: | :---: | :---: |
| <img src="docs/img/1-frase.png" width="190" alt="Pantalla con la frase de 6 palabras generada al azar"> | <img src="docs/img/3-semaforo.png" width="190" alt="Lista de cuentas con semáforo rojo, amarillo y verde"> | <img src="docs/img/5-rotar-progreso.png" width="190" alt="Cambio de clave de una cuenta, 1 de 3 listas"> | <img src="docs/img/8-oscuro.png" width="190" alt="La lista de cuentas en modo oscuro"> |
| **Llave FIDO2** | **Compartir** | **QR entre dispositivos** | **Extensión** |
| <img src="docs/img/10-abrir-con-llave.png" width="190" alt="Abrir la bóveda con la llave de seguridad"> | <img src="docs/img/11-compartir.png" width="190" alt="Compartir cuentas tras confirmar 12 palabras"> | <img src="docs/img/13-qr-animado.png" width="190" alt="QR animado para pasar la bóveda a otro dispositivo"> | <img src="docs/img/15-extension-popup.png" width="190" alt="Botón de la extensión ofreciendo la cuenta del sitio actual"> |

## Cómo funciona

```mermaid
flowchart LR
  subgraph Desbloqueo
    F[Frase + pendrive] --> A[Argon2id + HKDF]
    K[Llave FIDO2] --> P[WebAuthn PRF + HKDF]
    E[Kit de emergencia<br>24 palabras / Shamir] --> H[HKDF]
  end
  A & P & H -->|KEK envuelve| VK((Clave de bóveda<br>256 bits))
  VK --> X[Entradas cifradas<br>XChaCha20-Poly1305]
  VK --> S[Semilla de identidad]
  S --> ID[X-Wing · Ed25519 · ML-DSA-65]
  ID --> SH[Compartir / QR / archivo firmado]
  X --> R[Asistente de rotación]
  X --> DB[(IndexedDB · copia cifrada · extensión)]
```

Cada método de desbloqueo deriva su propia clave (KEK) que envuelve la misma clave de bóveda. Cada entrada se cifra por separado y queda atada a su id y su versión, así no se puede cambiar de lugar ni volver atrás. El detalle, con parámetros y referencias, está en [docs/CRIPTOGRAFIA.md](docs/CRIPTOGRAFIA.md) y la organización del código en [docs/ARQUITECTURA.md](docs/ARQUITECTURA.md).

## Seguridad verificable

- [Modelo de amenazas](THREAT_MODEL.md), incluido lo que la app **no** protege.
- Tests contra **vectores oficiales y de Wycheproof** para todas las primitivas (X-Wing, ML-KEM-768, ML-DSA-65, Ed25519, X25519, XChaCha20-Poly1305, HKDF, Argon2id), con casos válidos e inválidos, y pruebas negativas y de propiedades del archivo.
- [Auditoría interna](docs/AUDITORIA-INTERNA.md) con severidad por hallazgo, lo corregido y lo que queda abierto.
- **Pruebas de punta a punta en Chrome en cada push:** abrir con una llave FIDO2 virtual, compartir entre dos personas, pasar la bóveda por QR (con decodificación real de la imagen) y autocompletar con la extensión, incluido que no completa en otro sitio y que rechaza una copia alterada.
- **Accesibilidad automática** con axe-core (WCAG 2.2 AA) en 28 pantallas, claro y oscuro, más navegación con teclado.
- [Revisión contra OWASP MASVS 2](docs/MASVS.md) con evidencia por control.
- CSP estricta sin scripts de terceros; aleatoriedad solo con `crypto.getRandomValues` (lint prohíbe `Math.random`).
- Auditoría de dependencias y Dependabot en CI, GitHub Actions fijadas por hash. CodeQL queda configurado para cuando el repositorio sea público. Cada release publica un **SBOM** (CycloneDX).
- [Política de reporte de vulnerabilidades](SECURITY.md).

> [!IMPORTANT]
> Proyecto en desarrollo y sin auditoría externa. Usalo para aprender y probar, todavía no como único lugar de tus contraseñas importantes.

## Empezar

Requiere Node.js 22.

```bash
npm ci
npm run dev               # http://localhost:5173
npm test                  # tests unitarios, vectores oficiales y pruebas de la auditoría interna
npm run build             # build estática en dist/
npm run e2e               # Chrome: FIDO2, compartir, QR, accesibilidad y extensión (después de build)
npm run build:extension   # extensión en dist-extension/
```

Para probar la extensión: `chrome://extensions` → *Modo de desarrollador* → *Cargar descomprimida* → elegir `dist-extension/`.

### Estructura

```
src/crypto/     primitivas: AEAD, Argon2id (Web Worker), HKDF, Shamir, palabras, post-cuántica
src/vault/      formato de bóveda, ranuras, firma, rotación, FIDO2, compartir, QR
src/ui/         interfaz React (una pantalla por tarea)
extension/      extensión de navegador (Manifest V3)
test/           tests unitarios y de punta a punta (test/e2e)
docs/           criptografía, arquitectura, usabilidad y capturas
```

**Stack:** TypeScript, React 19, Vite, Vitest, Playwright, [@noble/ciphers](https://github.com/paulmillr/noble-ciphers), [@noble/hashes](https://github.com/paulmillr/noble-hashes), [@noble/curves](https://github.com/paulmillr/noble-curves), [@noble/post-quantum](https://github.com/paulmillr/noble-post-quantum), [@scure/bip39](https://github.com/paulmillr/scure-bip39) y [hash-wasm](https://github.com/Daninet/hash-wasm). Carga inicial: ~195 KB comprimidos.

## Documentación

| Documento | Contenido |
| --- | --- |
| [CRIPTOGRAFIA.md](docs/CRIPTOGRAFIA.md) | Ranuras, KDF, AEAD, FIDO2 PRF, X-Wing, firmas híbridas, QR y extensión |
| [ARQUITECTURA.md](docs/ARQUITECTURA.md) | Módulos, flujo de datos y decisiones de diseño |
| [THREAT_MODEL.md](THREAT_MODEL.md) | Amenazas, protecciones y riesgo que queda |
| [MASVS.md](docs/MASVS.md) | Revisión contra OWASP MASVS 2 |
| [usabilidad.md](docs/usabilidad.md) | Protocolo de pruebas con personas mayores |
| [CHANGELOG.md](CHANGELOG.md) | Historial de versiones |

## Hoja de ruta

- [x] **Fase 1. Base:** repositorio, CI, modelo de amenazas.
- [x] **Fase 2. Bóveda local:** frase + pendrive, kit de emergencia con Shamir, PWA.
- [x] **Fase 3. Asistente de rotación:** semáforo, filtraciones, niveles guiado y crítico.
- [x] **Fase 4. Llave FIDO2 y passkeys:** ranura WebAuthn PRF, segunda llave, migración guiada.
- [x] **Fase 5. Post-cuántica:** compartir con X-Wing, firmas Ed25519 + ML-DSA-65, archivo firmado, QR entre dispositivos, extensión de navegador.
- [ ] **Fase 6. Calidad y usabilidad**
  - [x] Revisión contra [OWASP MASVS 2](docs/MASVS.md), con 3 hallazgos corregidos.
  - [x] Accesibilidad automática en CI (axe-core, WCAG 2.2 AA, 28 pantallas).
  - [ ] Pruebas con una persona mayor siguiendo el [protocolo](docs/usabilidad.md).
  - [ ] Pedir de nuevo la frase o la llave antes de exportar o compartir; aviso de versión nueva.
- [ ] WebCrypto nativo para ML-KEM y ML-DSA cuando los navegadores lo habiliten.

## Contribuir

Las ideas, reportes y mejoras son bienvenidos. Leé [CONTRIBUTING.md](CONTRIBUTING.md) y el [código de conducta](CODE_OF_CONDUCT.md). Para fallas de seguridad, seguí [SECURITY.md](SECURITY.md) en lugar de abrir un issue.

## Licencia

[AGPL-3.0](LICENSE). Si lo ofrecés como servicio, el código de tus cambios tiene que ser público.

<p align="center"><sub>Hecho con cuidado en Argentina por <a href="https://github.com/MSSimonet">MSSimonet</a>.</sub></p>
