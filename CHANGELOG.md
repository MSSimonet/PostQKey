# Cambios

Formato basado en [Keep a Changelog](https://keepachangelog.com/es-ES/1.1.0/), versiones [SemVer](https://semver.org/lang/es/).

## [Sin publicar]

### Seguridad
- Auditoría interna completa ([docs/AUDITORIA-INTERNA.md](docs/AUDITORIA-INTERNA.md)): 18 hallazgos corregidos y 5 puntos abiertos documentados.
- "Recifrar todo": nueva clave de bóveda y kit de emergencia nuevo, para cuando se pierde una llave, el pendrive o el kit.
- Huella de contacto de 12 palabras (132 bits) en lugar de 6.
- Sin pendrive, la frase tiene 8 palabras.
- Formato de firma 2: cubre también formato, versión y fechas.
- La pantalla de abrir muestra el número y la fecha de la copia y avisa si es más vieja que la última vista.
- Al bloquear se intenta borrar del portapapeles una clave copiada.
- La firma del archivo de bóveda es obligatoria; un archivo sin firma se rechaza en la app y en la extensión.
- Verificación Ed25519 estricta (RFC 8032), detectada con Wycheproof.
- Se vuelve a pedir la frase o la llave antes de descargar una copia, compartir o pasar la bóveda a otro dispositivo.
- Borrar la bóveda del dispositivo pide confirmación escrita y ofrece descargar una copia antes.
- Compartir: el nombre del remitente queda autenticado (formato de paquete 2) y no se guarda sin confirmar las 6 palabras.
- Extensión: revalida el sitio antes de completar, compara el puerto y avisa si se carga una copia más vieja.
- Service worker: la página se busca primero en la red, así llegan las versiones nuevas.
- Techo para los parámetros de Argon2id, índices de Shamir validados, bloqueo dentro de marcos.
- GitHub Actions fijadas por hash, sin credenciales persistidas y sin scripts de instalación; versiones exactas para las bibliotecas criptográficas.

### Agregado
- Vectores de X-Wing y de Wycheproof (ML-KEM-768, ML-DSA-65, Ed25519, X25519, XChaCha20-Poly1305), y pruebas negativas y de propiedades.

### Cambiado (incompatible)
- Los paquetes compartidos del formato 1 ya no se aceptan: hay que crearlos de nuevo.
- Las copias sin firma (anteriores a la 0.3.0) ya no abren; abrirlas una vez con la 0.5.0 las firma.

## [0.5.0] - 2026-12-11

### Agregado
- Accesibilidad automática en CI: axe-core (WCAG 2.2 A y AA) en 28 pantallas, modo claro y oscuro, navegación con teclado y foco visible.
- Revisión contra OWASP MASVS 2 con evidencia por control ([docs/MASVS.md](docs/MASVS.md)).
- Documento de arquitectura, guía de contribución, código de conducta y plantillas de issues y PR.
- Guion para quien observa y cuestionario SUS en castellano para las pruebas de usabilidad.

### Corregido
- El campo de la frase al abrir ya no invita al gestor de contraseñas del navegador a guardarla.
- Las barras de progreso tienen nombre accesible para lectores de pantalla.
- La página de opciones de la extensión ya no muestra "abierta" mientras abre de nuevo.

## [0.4.0] - 2026-12-11

### Agregado
- Pasar la bóveda a otro dispositivo propio por QR, cifrada con una clave X-Wing efímera y con 4 palabras de verificación.
- Extensión de navegador (Manifest V3) que completa solo en el dominio exacto y en https, con bloqueo a los 10 minutos o por inactividad.
- Pruebas de punta a punta del QR entre dispositivos y de la extensión en CI.

### Cambiado
- La firma del archivo se calcula sobre JSON canónico, así sobrevive a almacenamientos que reordenan las claves.

## [0.3.0] - 2026-12-11

### Agregado
- Identidad post-cuántica por bóveda: X-Wing (ML-KEM-768 + X25519), Ed25519 y ML-DSA-65, derivadas de una semilla cifrada.
- Compartir cuentas con alguien de confianza: tarjeta de contacto, huella de 6 palabras, paquete cifrado y firmado.
- Archivo de bóveda firmado con contador; aviso al importar una copia más vieja.
- Prueba de punta a punta entre dos personas en CI.

## [0.2.0] - 2026-12-11

### Agregado
- Llave de seguridad FIDO2 con la extensión WebAuthn PRF: registrar, abrir tocando la llave, llave de respaldo y quitar.
- Pantalla "Formas de abrir la bóveda" con todas las ranuras.
- Migración guiada a passkeys con progreso.
- Prueba de punta a punta en Chrome con llave FIDO2 virtual, también en CI.

## [0.1.0] - 2026-12-11

### Agregado
- Bóveda local cifrada con XChaCha20-Poly1305 y ranuras de desbloqueo.
- Desbloqueo con frase de 6 palabras + archivo de llave en pendrive (Argon2id calibrado + HKDF).
- Kit de emergencia de 24 palabras, con reparto opcional Shamir 2 de 3.
- Semáforo de riesgo (repetida, débil, vieja, filtrada, sitio con passkey) y asistente "Cambiar las claves" de a una cuenta.
- Chequeo de filtraciones con k-anonimato (Have I Been Pwned).
- Interfaz de una pantalla por paso, letra grande, contraste AAA, modo oscuro, ayuda en cada pantalla.
- PWA instalable que funciona sin conexión; bloqueo automático.
- Tests con vectores oficiales; CI, CodeQL, releases con SBOM y procedencia firmada.
