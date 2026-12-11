# Cambios

Formato basado en [Keep a Changelog](https://keepachangelog.com/es-ES/1.1.0/), versiones [SemVer](https://semver.org/lang/es/).

## [0.2.0] - sin publicar

### Agregado
- Llave de seguridad FIDO2 con la extensión WebAuthn PRF: registrar, abrir tocando la llave, llave de respaldo y quitar.
- Pantalla "Formas de abrir la bóveda" con todas las ranuras.
- Migración guiada a passkeys con progreso.
- Prueba de punta a punta en Chrome con llave FIDO2 virtual, también en CI.

## [0.1.0] - sin publicar

### Agregado
- Bóveda local cifrada con XChaCha20-Poly1305 y ranuras de desbloqueo.
- Desbloqueo con frase de 6 palabras + archivo de llave en pendrive (Argon2id calibrado + HKDF).
- Kit de emergencia de 24 palabras, con reparto opcional Shamir 2 de 3.
- Semáforo de riesgo (repetida, débil, vieja, filtrada, sitio con passkey) y asistente "Cambiar las claves" de a una cuenta.
- Chequeo de filtraciones con k-anonimato (Have I Been Pwned).
- Interfaz de una pantalla por paso, letra grande, contraste AAA, modo oscuro, ayuda en cada pantalla.
- PWA instalable que funciona sin conexión; bloqueo automático.
- Tests con vectores oficiales; CI, CodeQL, releases con SBOM y procedencia firmada.
