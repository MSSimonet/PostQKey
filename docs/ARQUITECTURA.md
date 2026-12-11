# Arquitectura

PostQKey es una aplicación **100% del lado del cliente**: no hay servidor propio, base de datos remota ni cuentas. Todo lo que se ve en este documento corre en el navegador de la persona.

## Capas

```mermaid
flowchart TB
  UI["src/ui · React<br>una pantalla por tarea"] --> V["src/vault · dominio<br>bóveda, ranuras, rotación, compartir, QR"]
  EXT["extension/ · Manifest V3<br>opciones, botón, service worker"] --> V
  V --> C["src/crypto · primitivas<br>AEAD, KDF, Shamir, palabras, post-cuántica"]
  C --> L["@noble/* · @scure/bip39 · hash-wasm"]
  V --> ST[("IndexedDB · chrome.storage")]
```

La dependencia va siempre hacia abajo: `crypto` no conoce la bóveda, `vault` no conoce React y la interfaz nunca toca una clave sin pasar por `UnlockedVault`.

| Módulo | Responsabilidad |
| --- | --- |
| `src/crypto/bytes.ts` | Utilidades de bytes, comparación en tiempo constante, aleatoriedad sin sesgo |
| `src/crypto/aead.ts` | XChaCha20-Poly1305 con AAD obligatoria |
| `src/crypto/kdf.ts`, `argon2.worker.ts` | Argon2id calibrado en un Web Worker (la interfaz no se congela), HKDF-SHA-256 |
| `src/crypto/shamir.ts` | Shamir sobre GF(256) con partes imprimibles y suma de control |
| `src/crypto/words.ts` | Frases y kit de emergencia con la lista BIP-39 en castellano |
| `src/crypto/pq.ts` | Identidad, X-Wing, firma híbrida Ed25519 + ML-DSA-65, huellas en palabras |
| `src/vault/vault.ts` | Formato del archivo, ranuras al estilo LUKS, `UnlockedVault`, firma del archivo |
| `src/vault/risk.ts`, `pwned.ts` | Semáforo, cola de rotación, chequeo de filtraciones con k-anonimato |
| `src/vault/fido.ts` | WebAuthn PRF: registro y evaluación de llaves |
| `src/vault/share.ts`, `transfer.ts` | Paquetes para compartir y transferencia por QR |
| `extension/src/session.ts` | Estado de la extensión y regla de dominio exacto |

## Ciclo de vida de la clave de bóveda

1. **Cerrada:** solo existe el archivo cifrado. Ninguna clave en memoria.
2. **Abriendo:** el método elegido (frase + pendrive, llave FIDO2 o kit) deriva una KEK que desenvuelve la VK de su ranura. La KEK se borra apenas termina.
3. **Abierta:** `UnlockedVault` guarda la VK en un campo privado. Las entradas se descifran a pedido y no se guardan descifradas.
4. **Cerrando:** `lock()` sobrescribe la VK con ceros. Pasa al tocar *Cerrar*, a los 2 minutos sin uso, o cuando la app pasa a segundo plano.

En la extensión, la VK vive en `chrome.storage.session` (memoria, solo contextos de la extensión) durante 10 minutos como máximo.

## Persistencia

- **App:** IndexedDB guarda el archivo cifrado y firmado. `localStorage` guarda solo el contador más alto visto (`seq`), para detectar copias viejas.
- **Respaldo:** un archivo `.json` cifrado que la persona descarga. Es el mismo formato que IndexedDB.
- **Extensión:** `chrome.storage.local` con el mismo archivo.

## Decisiones de diseño

| Decisión | Por qué |
| --- | --- |
| Sin servidor | Lo que no existe no se puede hackear ni cerrar. Sincronizar es explícito (archivo o QR). |
| Ranuras que envuelven una VK aleatoria | Agregar o quitar un método no recifra las entradas; patrón probado en LUKS y recomendado por Yubico para PRF. |
| Cifrado por entrada con AAD (id + revisión) | Impide mover entradas entre bóvedas o volver una a una versión anterior. |
| Argon2id con piso de 64 MiB | Un archivo manipulado no puede bajar los parámetros para facilitar la fuerza bruta. |
| Híbrido clásico + post-cuántico | Si uno de los dos algoritmos cae, el otro sigue protegiendo. |
| Bibliotecas `@noble` | Sin dependencias, en TypeScript puro. curves, ciphers y hashes tienen auditorías independientes; post-quantum todavía no (ver [AUDITORIA-INTERNA.md](AUDITORIA-INTERNA.md)). |
| `vite-plugin-pwa` descartado | Traía dependencias con vulnerabilidades; el service worker propio tiene 24 líneas. |
| CSP solo en la build | El servidor de desarrollo inyecta estilos en línea; la build sale con `script-src 'self'`. |

## Pruebas

| Tipo | Qué cubre | Dónde |
| --- | --- | --- |
| Vectores oficiales | HKDF (RFC 5869), Argon2id (RFC 9106), XChaCha20-Poly1305 | `test/vectors.test.ts` |
| Vectores X-Wing y Wycheproof | X-Wing, ML-KEM-768, ML-DSA-65, Ed25519, X25519, XChaCha20-Poly1305 | `test/official-vectors.test.ts` |
| Negativas y de propiedades | Firma obligatoria, manipulación campo por campo, Shamir, compartir, QR, extensión | `test/audit.test.ts` |
| Unitarias | Bóveda, ranuras, manipulación, riesgo, Shamir, post-cuántica, QR | `test/*.test.ts` |
| Punta a punta | FIDO2 virtual, compartir, QR entre dispositivos, extensión, accesibilidad | `test/e2e/*.e2e.mjs` |
