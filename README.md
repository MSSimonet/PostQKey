# PostQKey

[![CI](https://github.com/MSSimonet/PostQKey/actions/workflows/ci.yml/badge.svg)](https://github.com/MSSimonet/PostQKey/actions/workflows/ci.yml)
[![CodeQL](https://github.com/MSSimonet/PostQKey/actions/workflows/codeql.yml/badge.svg)](https://github.com/MSSimonet/PostQKey/actions/workflows/codeql.yml)
[![Licencia: AGPL-3.0](https://img.shields.io/badge/licencia-AGPL--3.0-blue.svg)](LICENSE)

**Bóveda de contraseñas zero-knowledge que se abre con una llave física y te guía para cambiar tus claves, una cuenta por vez.**

El nombre viene de *post-quantum key*: el cifrado simétrico ya resiste computadoras cuánticas, y todo lo que usa clave pública (compartir cuentas, firmar el archivo) es híbrido clásico + post-cuántico: **X-Wing (X25519 + ML-KEM-768)** y **Ed25519 + ML-DSA-65**.

Todo se cifra en tu dispositivo. Nadie más puede leer tus contraseñas: ni un servidor, ni quien robe el archivo. Pensada para que la pueda usar cualquier persona, también alguien mayor o sin conocimientos técnicos.

| Semáforo de riesgo | Cambio guiado | Abrir con la llave |
| --- | --- | --- |
| <img src="docs/img/3-semaforo.png" width="240" alt="Lista de cuentas con semáforo rojo, amarillo y verde"> | <img src="docs/img/5-rotar-progreso.png" width="240" alt="Pantalla para cambiar la clave de una cuenta, 1 de 3 listas"> | <img src="docs/img/10-abrir-con-llave.png" width="240" alt="Pantalla para abrir la bóveda con la llave de seguridad"> |

## Qué tiene adentro

- **Cifrado de cada entrada** con XChaCha20-Poly1305; la entrada queda atada a su id y su versión, así no se puede cambiar de lugar ni volver atrás.
- **Desbloqueo con dos factores sin comprar nada:** una frase de 6 palabras generada al azar (Argon2id, calibrado en cada dispositivo) más un archivo de llave en un pendrive.
- **Llave de seguridad FIDO2** (YubiKey) con la extensión WebAuthn PRF: la bóveda se abre tocando la llave, y se puede registrar una segunda de respaldo. Probado en CI con una llave virtual de Chrome.
- **Ranuras de desbloqueo** al estilo LUKS: agregar o quitar una llave no recifra ningún dato.
- **Kit de emergencia** de 24 palabras, que se puede repartir con **Shamir 2 de 3** para dejarle una parte a alguien de confianza.
- **Compartir cuentas con alguien de confianza** con un paquete cifrado con X-Wing y firmado con Ed25519 + ML-DSA-65. Antes de mandar, las dos personas confirman por teléfono una huella de 6 palabras.
- **Archivo de bóveda firmado** con un contador que sube en cada guardado: si alguien te pasa una copia vieja o la modifica, la app lo detecta.
- **Pasar la bóveda a otro dispositivo tuyo por QR**, sin nube ni red: el dispositivo nuevo muestra una clave X-Wing efímera, el viejo cifra la bóveda hacia ella y la manda en una secuencia de QR. Las dos pantallas muestran 4 palabras para confirmar que nadie se metió en el medio.
- **Extensión de navegador** (Chrome/Edge, Manifest V3) que completa usuario y contraseña **solo en el dominio exacto** guardado y solo en https. La clave vive en memoria de sesión y se borra a los 10 minutos, al quedar inactiva la compu o al cerrar el navegador.
- **Migración guiada a passkeys**, con el avance a la vista ("3 de 5 cuentas ya sin contraseña").
- **Semáforo y asistente de rotación:** detecta claves repetidas, débiles, viejas o filtradas, sugiere passkeys donde el sitio las acepta, y deja las cuentas críticas (banco, ARCA, correo principal) para cambio manual con aviso.
- **Chequeo de filtraciones privado** con k-anonimato: solo salen 5 caracteres de una huella SHA-1.
- **100% local:** PWA instalable que funciona sin conexión. La copia de respaldo es un archivo cifrado.

## Seguridad, verificable

- [Modelo de amenazas](THREAT_MODEL.md), incluido lo que la app **no** protege.
- [Detalle criptográfico](docs/CRIPTOGRAFIA.md) con parámetros y referencias.
- Pruebas de punta a punta en Chrome en cada push: abrir con una **llave FIDO2 virtual**, **compartir entre dos personas** con criptografía post-cuántica, **pasar la bóveda a otro dispositivo por QR** y **autocompletar con la extensión** (incluido que no completa en otro sitio y que rechaza una copia alterada).
- Tests contra **vectores oficiales** (RFC 5869, RFC 9106, draft XChaCha20) y pruebas de manipulación del archivo.
- CSP estricta, sin scripts de terceros en tiempo de ejecución; aleatoriedad solo con `crypto.getRandomValues` (lint lo exige).
- CI con auditoría de dependencias, CodeQL y Dependabot. Cada release publica un **SBOM** y una **atestación de procedencia firmada** (SLSA, Sigstore).
- [Política de reporte de vulnerabilidades](SECURITY.md).

> Proyecto en desarrollo y sin auditoría externa. Usalo para aprender y probar, no todavía como único lugar de tus contraseñas importantes.

## Arquitectura

```
 Frase + pendrive ──┐
 Kit de emergencia ─┼──▶ Clave de bóveda (VK, 256 bits) ──▶ Entradas cifradas ──▶ IndexedDB / archivo de respaldo
 Llave FIDO2 (PRF) ┘                │
                                     └──▶ Asistente de rotación (solo con la bóveda abierta)
```

## Probarlo

```bash
npm ci
npm run dev      # http://localhost:5173
npm test         # 64 tests, incluidos vectores oficiales
npm run build    # build estática en dist/
npm run e2e      # Chrome: llave FIDO2 virtual, compartir, QR entre dispositivos y extensión (después de npm run build)
npm run build:extension   # extensión en dist-extension/ (cargarla en chrome://extensions como "sin empaquetar")
```

Stack: TypeScript, React, Vite, [@noble/ciphers](https://github.com/paulmillr/noble-ciphers), [@noble/hashes](https://github.com/paulmillr/noble-hashes), [@scure/bip39](https://github.com/paulmillr/scure-bip39), [@noble/post-quantum](https://github.com/paulmillr/noble-post-quantum), [@noble/curves](https://github.com/paulmillr/noble-curves), [hash-wasm](https://github.com/Daninet/hash-wasm) (Argon2id en un Web Worker). Carga inicial: ~141 KB comprimidos.

## Hoja de ruta

- [x] **Fase 1. Base:** repositorio, CI, modelo de amenazas.
- [x] **Fase 2. Bóveda local:** frase + pendrive, kit de emergencia con Shamir, PWA.
- [x] **Fase 3. Asistente de rotación** (primera versión): semáforo, filtraciones, niveles guiado y crítico.
- [x] **Fase 4. Llave FIDO2 y passkeys:** ranura WebAuthn PRF, segunda llave, migración guiada a passkeys.
- [x] **Fase 5. Compartir con criptografía post-cuántica:** X-Wing, firmas Ed25519 + ML-DSA-65, archivo firmado con contador.
- [x] **Sincronización entre dispositivos propios** por QR, cifrada con X-Wing.
- [x] **Extensión de navegador** para autocompletar solo en el dominio exacto.
- [ ] **Fase 6. Pruebas de usabilidad** con una persona mayor ([protocolo](docs/usabilidad.md)) y revisión contra OWASP MASVS.

## Licencia

[AGPL-3.0](LICENSE). Si lo ofrecés como servicio, el código de tus cambios tiene que ser público.
