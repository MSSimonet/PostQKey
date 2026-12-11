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
| Intercambio o reversión de entradas | AAD = id de bóveda + id de entrada + revisión | Ninguno |
| Copia vieja del archivo completo | Archivo firmado (Ed25519 + ML-DSA-65) con contador; el dispositivo recuerda el más alto visto y avisa | Un dispositivo nuevo, que nunca vio la bóveda, no puede saber cuál es la última |
| Impostor que manda su tarjeta en lugar de la de tu contacto | Huella de 12 palabras confirmada por teléfono antes de compartir | Bajo si se confirma de verdad |
| Paquete compartido interceptado o alterado | X-Wing hacia la clave del destinatario + firma híbrida verificada antes de descifrar | Ninguno práctico |
| Phishing de la frase | La frase solo se escribe en la app; passkeys y la llave FIDO2 están atadas al dominio | Medio mientras se use solo frase |
| Copia del pendrive sin que lo sepas | La frase sigue siendo necesaria | Medio; se elimina con una llave FIDO2 |
| Robo de la llave FIDO2 | La llave pide PIN o huella (`userVerification: required`); se puede quitar su ranura desde otro método | Bajo |
| Pérdida de frase o pendrive | Kit de emergencia de 24 palabras, opcionalmente repartido con Shamir 2 de 3 | Bajo si el kit está en un lugar seguro |
| Una parte de Shamir en manos equivocadas | Una sola parte no revela ningún bit del código | Ninguno con una parte; con dos, acceso total |
| Filtraciones en otros sitios | Chequeo con k-anonimato (5 caracteres del SHA-1) contra Have I Been Pwned | El servicio ve el prefijo y la IP |
| QR de la oferta reemplazado al pasar la bóveda a otro dispositivo | 4 palabras de sesión que se comparan en las dos pantallas; lo que viaja sigue cifrado con VK | Bajo si se comparan de verdad |
| Sitio falso parecido (phishing) con la extensión | Completa solo en el host exacto guardado y solo en https | Bajo |
| Página maliciosa que intenta leer la extensión | La VK está en almacenamiento de sesión solo para contextos de la extensión; sin content scripts permanentes ni permisos de host | Bajo |
| Extensión con la bóveda abierta y la compu desatendida | Bloqueo a los 10 minutos, al quedar inactiva y al cerrar el navegador | Medio durante esos minutos |
| Malware en un teléfono sin parches | Bloqueo a los 2 minutos y al pasar a segundo plano; portapapeles que se borra a los 30 s | **Alto** mientras la bóveda está abierta |
| Script inyectado en la página | CSP estricta (`script-src 'self'`), sin dependencias en tiempo de ejecución desde CDNs | Bajo |
| Cadena de suministro (npm) | Pocas dependencias, `npm audit` en CI, Dependabot, SBOM y procedencia firmada en cada release | Bajo |
| Computadora cuántica futura ("guardar ahora, descifrar después") | Cifrado simétrico de 256 bits; compartir con X-Wing (ML-KEM-768 + X25519); firmas con ML-DSA-65 | Bajo |

## Fuera de alcance (por ahora)

- **Dispositivo comprometido con la bóveda abierta.** Ninguna app de usuario puede defenderse de un sistema operativo hackeado. Recomendación: abrir cuentas críticas solo desde una computadora actualizada.
- **Ataques de canal lateral en JavaScript.** Se usan bibliotecas conocidas y probadas con vectores (no todas tienen auditoría independiente), pero el navegador no garantiza tiempo constante ni borrado de memoria.
- **Coacción.** Si alguien te obliga a abrir la bóveda, la criptografía no ayuda.

## Supuestos

- El generador aleatorio del navegador (`crypto.getRandomValues`) es seguro.
- @noble/ciphers, @noble/hashes, @noble/curves, @noble/post-quantum, @scure/bip39 y hash-wasm son correctos (los tests los comparan contra vectores oficiales).
- La persona usa la frase que generó la app, no una propia.
