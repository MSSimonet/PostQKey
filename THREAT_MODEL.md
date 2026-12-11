# Modelo de amenazas

PostQKey protege bien los datos guardados y en tránsito. **No** puede proteger un dispositivo que ya está infectado mientras la bóveda está abierta. Este documento dice qué cubre y qué no.

## Qué se protege

- Las contraseñas, usuarios, direcciones y notas de cada cuenta.
- La clave de bóveda (VK, 256 bits aleatorios) que las cifra.

## Diseño en una línea

Cada forma de desbloqueo (ranura) deriva una clave que envuelve una copia de VK; VK cifra cada entrada por separado con XChaCha20-Poly1305. Detalle en [docs/CRIPTOGRAFIA.md](docs/CRIPTOGRAFIA.md).

## Amenazas

| Amenaza | Protección | Riesgo que queda |
| --- | --- | --- |
| Roban el archivo de la bóveda (copia, nube, pendrive) | Todo cifrado; abrir requiere frase **y** archivo de llave del pendrive | Ninguno práctico con frase de 6 palabras generada por la app (66 bits) + llave (256 bits) |
| Fuerza bruta sobre la frase | Argon2id con 64 MiB o más, calibrado por dispositivo; el archivo de llave suma 256 bits | Bajo en modo "solo frase"; nulo con pendrive |
| Archivo manipulado con parámetros débiles | La app rechaza Argon2id por debajo del piso (64 MiB, 3 pasadas) | Ninguno |
| Intercambio o reversión de entradas | AAD = id de bóveda + id de entrada + revisión | Se puede reemplazar el archivo entero por una copia vieja completa (ver "Fuera de alcance") |
| Phishing de la frase | La frase solo se escribe en la app; passkeys y la llave FIDO2 están atadas al dominio | Medio mientras se use solo frase |
| Copia del pendrive sin que lo sepas | La frase sigue siendo necesaria | Medio; se elimina con una llave FIDO2 |
| Robo de la llave FIDO2 | La llave pide PIN o huella (`userVerification: required`); se puede quitar su ranura desde otro método | Bajo |
| Pérdida de frase o pendrive | Kit de emergencia de 24 palabras, opcionalmente repartido con Shamir 2 de 3 | Bajo si el kit está en un lugar seguro |
| Una parte de Shamir en manos equivocadas | Una sola parte no revela ningún bit del código | Ninguno con una parte; con dos, acceso total |
| Filtraciones en otros sitios | Chequeo con k-anonimato (5 caracteres del SHA-1) contra Have I Been Pwned | El servicio ve el prefijo y la IP |
| Malware en un teléfono sin parches | Bloqueo a los 2 minutos y al pasar a segundo plano; portapapeles que se borra a los 30 s | **Alto** mientras la bóveda está abierta |
| Script inyectado en la página | CSP estricta (`script-src 'self'`), sin dependencias en tiempo de ejecución desde CDNs | Bajo |
| Cadena de suministro (npm) | Pocas dependencias, `npm audit` en CI, Dependabot, SBOM y procedencia firmada en cada release | Bajo |
| Computadora cuántica futura | Cifrado simétrico de 256 bits; intercambio híbrido X25519 + ML-KEM-768 en la fase 5 | Bajo |

## Fuera de alcance (por ahora)

- **Dispositivo comprometido con la bóveda abierta.** Ninguna app de usuario puede defenderse de un sistema operativo hackeado. Recomendación: abrir cuentas críticas solo desde una computadora actualizada.
- **Reversión del archivo completo.** Quien controle el almacenamiento puede devolver una copia vieja entera. La fase 5 agrega un registro firmado con contador monotónico.
- **Ataques de canal lateral en JavaScript.** Se usan implementaciones auditadas, pero el navegador no garantiza tiempo constante ni borrado de memoria.
- **Coacción.** Si alguien te obliga a abrir la bóveda, la criptografía no ayuda.

## Supuestos

- El generador aleatorio del navegador (`crypto.getRandomValues`) es seguro.
- @noble/ciphers, @noble/hashes, @scure/bip39 y hash-wasm son correctos (los tests los comparan contra vectores oficiales).
- La persona usa la frase que generó la app, no una propia.
