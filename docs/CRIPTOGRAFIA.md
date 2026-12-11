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
| Frase | 6 palabras al azar de la lista BIP-39 en español (66 bits) | |
| Código de recuperación | BIP-39 de 24 palabras (256 bits + checksum) | BIP-39 |
| Shamir | GF(2^8), polinomio 0x11B, 2 de 3 por defecto | Shamir 1979 |

## Vectores de prueba

`test/vectors.test.ts` verifica HKDF (RFC 5869 caso 1), Argon2id (RFC 9106 §5.3, y la implementación WASM contra la de referencia) y XChaCha20-Poly1305 (draft-irtf-cfrg-xchacha A.3.1).

## Post-cuántica

**Identidad.** Cada bóveda tiene una semilla de 32 bytes cifrada con VK (AAD `postqkey/v1/identity|<bóveda>`). De ella salen, con HKDF, tres pares de claves:

| Uso | Algoritmo | Clave pública |
| --- | --- | --- |
| Recibir secretos | X-Wing = ML-KEM-768 (FIPS 203) + X25519 | 1216 bytes |
| Firmar (clásica) | Ed25519 | 32 bytes |
| Firmar (post-cuántica) | ML-DSA-65 (FIPS 204), contexto `postqkey/v1/sig` | 1952 bytes |

La huella es `SHA-256("postqkey/v1/fingerprint" ‖ kem ‖ ed ‖ dsa)`, mostrada como 6 palabras (66 bits) para verificarla por teléfono.

**Compartir cuentas.** `X-Wing.encapsulate(clave del destinatario)` → secreto compartido → `HKDF(secreto, sal = texto cifrado KEM, "postqkey/v1/share-key")` → XChaCha20-Poly1305 con AAD = remitente, destinatario y fecha. El paquete completo se firma con Ed25519 **y** ML-DSA-65; quien recibe verifica las dos antes de descifrar. Para leerlo hay que romper ML-KEM y X25519 a la vez.

**Archivo firmado.** Cada guardado sube `seq` y firma `SHA-256(id, seq, kdf, ranuras, entradas, claves públicas)`. Al abrir, la app deriva la identidad desde la semilla cifrada, comprueba que coincide con las claves públicas del archivo y verifica la firma. Cada dispositivo recuerda el `seq` más alto visto y avisa si se importa una copia más vieja.

## Próximas fases

- Sincronización automática entre dispositivos propios por QR en la red local, reutilizando la identidad y el formato de paquete.
- Migrar a WebCrypto nativo (ML-KEM, ML-DSA) cuando los navegadores lo habiliten de forma estable.
