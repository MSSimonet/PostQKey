# Criptografía

## Ranuras de desbloqueo

```
frase ──Argon2id──┐
                  ├─HKDF-SHA-256(info="postqkey/v1/kek/passphrase+keyfile")──▶ KEK ──XChaCha20-Poly1305──▶ VK envuelta
pendrive (32 B) ──┘

código de 24 palabras (256 bits) ──HKDF(info="…/recovery")──▶ KEK ──▶ VK envuelta
salida PRF de FIDO2 (32 B)       ──HKDF(info="…/fido2-prf")──▶ KEK ──▶ VK envuelta
```

Cada ranura tiene su propia sal aleatoria de 32 bytes. El AAD de cada VK envuelta es `postqkey/v1/slot|<bóveda>|<ranura>|<tipo>`, así una ranura no puede hacerse pasar por otra.

## Llave FIDO2 (WebAuthn PRF)

- Al registrar, la app pide `prf.eval.first = SHA-256("postqkey/v1/prf-input" ‖ sal de la ranura)`. Si la llave no devuelve el resultado al registrar, pide un segundo toque con `navigator.credentials.get`.
- Para abrir, una sola llamada `get` lista todas las llaves registradas con `evalByCredential`: responde la que se toque, y su id indica qué ranura probar.
- `userVerification: "required"`: la llave pide su PIN o huella. Credencial no residente, sin attestation.
- La credencial queda atada al dominio (`rpId`) donde se registró; en otro dominio hay que registrarla de nuevo.

## Entradas

Cada entrada es un JSON cifrado con `XChaCha20-Poly1305(VK, nonce aleatorio de 24 B, AAD = "postqkey/v1/entry|<bóveda>|<entrada>|<revisión>")`. Cambiar una entrada de lugar o volver a una revisión anterior hace fallar la autenticación.

## Parámetros

| Elemento | Valor | Referencia |
| --- | --- | --- |
| Argon2id | ≥ 64 MiB, ≥ 3 pasadas, p = 1; la memoria se calibra hasta ~1 s | RFC 9106, OWASP Password Storage |
| HKDF | SHA-256, 32 bytes | RFC 5869 |
| AEAD | XChaCha20-Poly1305, nonce de 192 bits | draft-irtf-cfrg-xchacha |
| Frase | 6 palabras al azar de la lista BIP-39 en español (66 bits) con pendrive; 8 (88 bits) sin pendrive | |
| Código de recuperación | BIP-39 de 24 palabras (256 bits + checksum) | BIP-39 |
| Shamir | GF(2^8), polinomio 0x11B, 2 de 3 por defecto | Shamir 1979 |

## Vectores de prueba

`test/vectors.test.ts` verifica HKDF (RFC 5869 caso 1), Argon2id (RFC 9106 §5.3, y la implementación WASM contra la de referencia) y XChaCha20-Poly1305 (draft-irtf-cfrg-xchacha A.3.1). `test/official-vectors.test.ts` agrega los vectores del borrador de X-Wing y todos los casos de Wycheproof para ML-KEM-768, ML-DSA-65, Ed25519, X25519 y XChaCha20-Poly1305 ([fuentes](../test/vectors/README.md)).

Ed25519 se verifica en modo estricto (RFC 8032 §5.1.7, no ZIP-215): una firma con R o clave pública no canónica se rechaza.

## Post-cuántica

**Identidad.** Cada bóveda tiene una semilla de 32 bytes cifrada con VK (AAD `postqkey/v1/identity|<bóveda>`). De ella salen, con HKDF, tres pares de claves:

| Uso | Algoritmo | Clave pública |
| --- | --- | --- |
| Recibir secretos | X-Wing = ML-KEM-768 (FIPS 203) + X25519 | 1216 bytes |
| Firmar (clásica) | Ed25519 | 32 bytes |
| Firmar (post-cuántica) | ML-DSA-65 (FIPS 204), contexto `postqkey/v1/sig` | 1952 bytes |

La huella es `SHA-256("postqkey/v1/fingerprint" ‖ kem ‖ ed ‖ dsa)`, mostrada como 12 palabras (132 bits) para verificarla por teléfono. Con 6 palabras, variar los 32 bytes de X25519 permitía buscar una tarjeta falsa con la misma huella en unas 2^66 operaciones.

**Compartir cuentas.** `X-Wing.encapsulate(clave del destinatario)` → secreto compartido → `HKDF(secreto, sal = texto cifrado KEM, "postqkey/v1/share-key")` → XChaCha20-Poly1305 con AAD = huella y nombre del remitente, destinatario y fecha (formato de paquete 2). El paquete completo se firma con Ed25519 **y** ML-DSA-65; quien recibe verifica las dos antes de descifrar. Para leerlo hay que romper ML-KEM y X25519 a la vez.

**Archivo firmado.** Cada guardado sube `seq` y firma `SHA-256(id, seq, kdf, ranuras, entradas, claves públicas)`. Al abrir, la app deriva la identidad desde la semilla cifrada, comprueba que coincide con las claves públicas del archivo y verifica la firma. Un archivo sin firma se rechaza siempre. Desde el formato de firma 2 el resumen incluye también formato, versión, `createdAt` y `savedAt`.

**Recifrar todo.** Genera una VK nueva, vuelve a cifrar entradas y semilla de identidad, crea la ranura principal y un kit de emergencia nuevos y quita las ranuras FIDO2 (solo la llave física puede envolver la VK nueva). La identidad y su huella no cambian. Cada dispositivo (y la extensión) recuerda el `seq` más alto visto y avisa si se importa una copia más vieja.

## Pasar la bóveda a otro dispositivo (QR)

1. El dispositivo nuevo genera un par X-Wing **efímero** y muestra `PQKOFFER1:` + su clave pública (1216 bytes) en un QR.
2. El dispositivo viejo encapsula hacia esa clave, deriva `HKDF(secreto, sal = texto cifrado KEM, "postqkey/v1/transfer-key")` y cifra el archivo de bóveda firmado con XChaCha20-Poly1305 (AAD con el id de sesión).
3. El resultado (texto cifrado KEM ‖ nonce ‖ datos) viaja en cuadros `PQKT1|sesión|i|n|trozo` de 900 caracteres, mostrados en un QR animado. El receptor junta los cuadros en cualquier orden.
4. Las dos pantallas muestran 4 palabras derivadas de la clave efímera y del texto cifrado KEM; si no coinciden, alguien cambió el QR de la oferta.

Lo que viaja sigue siendo el archivo cifrado con VK: quien lo reciba igual necesita la frase y el pendrive (o la llave) para abrirlo. La clave efímera se descarta al terminar.

## Extensión de navegador

- `chrome.storage.local` guarda solo el archivo de bóveda cifrado y firmado.
- Al abrir desde la página de opciones (frase + pendrive), la VK se guarda en `chrome.storage.session`, que vive en memoria, no la ven los content scripts (`TRUSTED_CONTEXTS`) y se borra al cerrar el navegador. Una alarma la borra a los 10 minutos y `chrome.idle` al quedar inactiva o bloqueada la compu.
- Cada vez que se abre el botón, verifica la firma híbrida del archivo antes de mostrar cuentas. Como `chrome.storage` no conserva el orden de las claves, el resumen firmado se calcula sobre JSON canónico (claves ordenadas).
- Completa solo si el host de la pestaña coincide exactamente con el guardado (sin `www.`) y la pestaña es https. Usa `activeTab` + `scripting`: no tiene permiso para leer ningún sitio hasta que la persona toca el botón.
- Las llaves FIDO2 registradas en la web no sirven en la extensión (WebAuthn ata la credencial al origen); ahí se abre con frase + pendrive.

## Próximas fases

- Migrar a WebCrypto nativo (ML-KEM, ML-DSA) cuando los navegadores lo habiliten de forma estable.
