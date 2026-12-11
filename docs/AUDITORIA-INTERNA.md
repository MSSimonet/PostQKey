# Auditoría interna de seguridad (diciembre de 2026)

Revisión adversarial del código de PostQKey 0.5.0 hecha por el propio proyecto. **No es una auditoría independiente**: quien revisa conoce el diseño y puede compartir sus puntos ciegos. Sirve para llegar a una revisión externa con lo obvio ya resuelto, no para reemplazarla.

**Resultado:** 13 hallazgos corregidos (2 altos, 6 medios, 4 bajos y 1 de documentación) y 10 puntos que quedan abiertos, explicados abajo con su riesgo. Ninguno de los hallazgos permitía leer contraseñas sin la frase, el pendrive o la llave.

## Alcance y método

| Área | Qué se miró |
| --- | --- |
| Criptografía | Nonces, AAD, derivación de claves (Argon2id, HKDF), aleatoriedad, comparaciones, separación de dominios, uso de X-Wing, Ed25519 y ML-DSA-65 |
| Formato de archivo | Firma, contador anti-reversión, validación de entrada, manipulación campo por campo |
| Secretos en memoria y bloqueo | Borrado de claves, bloqueo por inactividad y en segundo plano, portapapeles |
| Compartir y QR | Autenticación del remitente, ataques de intercambio, cuadros alterados |
| Extensión | Origen exacto, https, carreras entre abrir el botón y completar, mensajería, almacenamiento de sesión |
| PWA | Service worker, CSP, marcos (clickjacking), actualizaciones |
| Cadena de suministro | Dependencias, lockfile, GitHub Actions, permisos de los workflows |
| Recuperación | Kit de emergencia, Shamir, borrado accidental, pérdida de datos |

Herramientas: lectura línea por línea, vectores oficiales y de Wycheproof (1.641 casos), pruebas negativas y de propiedades, pruebas de punta a punta en Chromium, `npm audit` y análisis estático con Semgrep (444 reglas de JavaScript, TypeScript, secretos y GitHub Actions) ejecutado localmente.

Escala de severidad: **Alta** (pérdida de datos o integridad sin requisitos raros), **Media** (requiere una condición adicional o un error de la persona), **Baja** (defensa en profundidad o impacto acotado), **Informativa**.

## Hallazgos corregidos

| # | Severidad | Área | Hallazgo | Corrección | Prueba |
| --- | --- | --- | --- | --- | --- |
| H-1 | **Alta** | Formato | La firma del archivo era opcional: si faltaba, no se verificaba. Quien pudiera escribir el archivo (nube, pendrive) borraba la firma y con eso podía quitar entradas, volver una entrada a una versión vieja completa o revertir todo el archivo sin aviso. | La firma es obligatoria en la app y en la extensión. Una bóveda nueva sale firmada desde el primer momento. | `test/audit.test.ts` (H-1), `test/e2e/extension.e2e.mjs` paso 6 |
| H-2 | Baja | Cripto | Ed25519 se verificaba en modo permisivo (ZIP-215) y aceptaba una codificación no canónica de R. No permite falsificar firmas, pero sí variantes de una firma válida. **Lo encontró el caso 151 de Wycheproof.** | Verificación estricta RFC 8032 (`zip215: false`). | `test/official-vectors.test.ts` |
| H-3 | Media | Compartir | El nombre del remitente no estaba autenticado: se podía cambiar sin invalidar la firma, y la pantalla decía "Firmado por *nombre*". Además se podía guardar sin confirmar las palabras, y el contenido no se validaba (un remitente malicioso podía mandar objetos donde van textos). | Formato de paquete 2: el nombre entra en el encabezado autenticado. La pantalla dice "Dice venir de" y no deja guardar sin marcar que las 6 palabras coinciden. Entradas validadas: solo textos, con límites. Los paquetes del formato 1 se rechazan con un mensaje claro. | `test/audit.test.ts` (H-3), `test/e2e/share.e2e.mjs` |
| H-4 | **Alta** | Recuperación | "Empezar de cero en este dispositivo" borraba la bóveda con un solo toque, sin confirmar. Si era la única copia, se perdían todas las contraseñas. | Pantalla propia con advertencia, botón para descargar la copia cifrada primero, y hay que escribir BORRAR. | Revisión manual; pantalla cubierta por axe |
| H-5 | Media | Extensión | Entre abrir el botón y tocar "Completar", la pestaña podía navegar a otro sitio y la contraseña se inyectaba igual. `activeTab` lo limita en la build normal, pero no había defensa propia. El puerto se ignoraba (`banco.com:8443` contaba como `banco.com`). La extensión no tenía aviso de reversión, aunque MASVS.md decía que sí. | Revalida el sitio justo antes de inyectar y otra vez dentro de la página (`location.origin`, solo el marco principal). Compara el puerto. Recuerda el contador por bóveda y avisa antes de cargar una copia más vieja. | `test/audit.test.ts` (H-5), e2e de la extensión |
| H-6 | Media | Autenticación | No se volvía a pedir la frase o la llave antes de descargar una copia, compartir o pasar la bóveda a otro dispositivo. Quien encontrara la bóveda abierta dos minutos podía llevársela. | Pantalla "Confirmá que sos vos" antes de esas tres operaciones; compara en tiempo constante la clave desenvuelta con la abierta. | `test/audit.test.ts` (H-6), e2e de compartir, QR y extensión |
| H-7 | Media | PWA | El service worker servía `index.html` desde la copia guardada primero y nunca la renovaba: una versión con un arreglo de seguridad podía no llegar nunca. | La página va primero a la red y usa la copia solo sin conexión; los archivos con hash siguen en caché. | Revisión manual |
| H-8 | Baja | PWA | Una CSP en `<meta>` no puede fijar `frame-ancestors`, y GitHub Pages no permite encabezados: otro sitio podía mostrar la app dentro de un marco (clickjacking). | La app no se dibuja dentro de un marco. | Revisión manual |
| H-9 | Baja | Formato | Los parámetros de Argon2id tenían piso pero no techo ni control de tipo: un archivo manipulado podía pedir 4 GiB de memoria y colgar el dispositivo. | Techo de 1 GiB, 16 pasadas y paralelismo 4; enteros obligatorios; validación de la estructura y del contador. | `test/audit.test.ts` (H-9) |
| H-10 | Baja | Recuperación | Una parte de Shamir con índice 256 o mayor se aceptaba (el checksum se calculaba sobre el byte truncado) y rompía la reconstrucción. | Índices de 1 a 255, controlados al leer y al combinar. | `test/audit.test.ts` (H-10) |
| H-11 | Baja | QR | Pasar a otro dispositivo firmaba de nuevo sin guardar: quedaban dos archivos distintos con el mismo contador. Al recibir no se comprobaba la reversión. | Se envía la copia ya guardada y firmada; al recibir se rechaza una copia más vieja que la vista en ese dispositivo. | `test/audit.test.ts` (H-11) |
| H-12 | Media | Cadena de suministro | Las GitHub Actions se referenciaban por etiqueta (movible), `actions/checkout` dejaba el token guardado en `.git/config` mientras corrían los scripts de instalación de npm, y el workflow de release tiene permiso de escritura. | Acciones fijadas por hash de commit, `persist-credentials: false`, `npm ci --ignore-scripts`, y versiones exactas para las bibliotecas criptográficas. | Revisión manual |
| H-13 | Media | Documentación | MASVS.md decía "bibliotecas auditadas" y citaba CodeQL como evidencia. @noble/post-quantum y hash-wasm no tienen auditoría independiente, y CodeQL no corre mientras el repositorio sea privado. Los vectores oficiales cubrían 3 primitivas de 7. | MASVS.md corregido con el estado real de cada biblioteca y de cada herramienta. Vectores para todas las primitivas (abajo). | Este documento |

## Vectores oficiales agregados

Antes: HKDF, Argon2id y XChaCha20-Poly1305 (un caso cada uno). Ahora, además, todos los casos válidos **e inválidos** de estas fuentes ([test/vectors/README.md](../test/vectors/README.md) lista el origen y el SHA-256 de cada archivo):

| Primitiva | Fuente | Casos |
| --- | --- | --- |
| X-Wing (KEM híbrido) | Vectores del borrador draft-connolly-cfrg-xwing-kem: claves, texto cifrado y secreto byte a byte | 3 |
| ML-KEM-768 | Wycheproof | 201 |
| X25519 | Wycheproof | 518 |
| Ed25519 | Wycheproof + RFC 8032 §7.1 | 211 |
| ML-DSA-65, verificación | Wycheproof | 210 |
| ML-DSA-65, generación y firma determinística | Wycheproof (semilla y clave expandida; se omiten los casos de interfaz interna y de firma aleatorizada) | 183 |
| XChaCha20-Poly1305 | Wycheproof (cifrar y descifrar) | 315 |

## Puntos abiertos

| # | Severidad | Punto | Por qué sigue abierto | Qué haría falta |
| --- | --- | --- | --- | --- |
| A-1 | Media | La clave de bóveda (VK) nunca cambia. Quitar una llave perdida o una ranura no protege las copias viejas del archivo donde esa ranura sigue existiendo, y quien haya obtenido la VK una vez (por ejemplo, de una extensión comprometida) puede leer versiones futuras. | Cambiar la VK obliga a volver a envolverla con todas las formas de abrir, y las llaves FIDO2 necesitan estar presentes. | Función "Recifrar todo": nueva VK, nuevo kit de emergencia y volver a registrar las llaves. |
| A-2 | Media | La reversión solo se detecta por dispositivo. Una copia vieja, firmada y legítima abre sin aviso en un dispositivo que nunca vio una más nueva. | Sin servidor no hay una fuente de verdad sobre cuál es la última versión. | Mostrar la fecha y el número de la copia al abrir, y opcionalmente anclar el contador en la llave FIDO2 o en otro dispositivo. |
| A-3 | Media | @noble/post-quantum 0.8.0 no tiene auditoría independiente (su autor hizo una autoauditoría de la 0.6.1). hash-wasm, que calcula Argon2id, tampoco. El `argon2` y el `sha1` de @noble/hashes quedaron fuera de su auditoría de 2022. | Depende de terceros. | Mitigado: el esquema es híbrido (X25519 y Ed25519 de @noble/curves, auditada por Trail of Bits en la 2.3.0 y por Cure53), los vectores oficiales pasan y Argon2id de hash-wasm se compara con la implementación de referencia. La revisión externa debería incluir estas dos bibliotecas. |
| A-4 | Media | La huella de un contacto son 6 palabras (66 bits). Los 32 bytes de X25519 dentro de la clave X-Wing se pueden variar libremente, así que un atacante con muchos recursos podría buscar una tarjeta propia con las mismas 6 palabras que la de otra persona (unas 2^66 operaciones de SHA-256: caro, pero al alcance de un actor estatal). | Más palabras hacen más difícil la verificación por teléfono para personas mayores. | Pasar a 8 o 9 palabras, o comparar la huella completa con un QR cuando las dos personas están juntas. |
| A-5 | Baja | JavaScript no permite borrar textos de la memoria. Las contraseñas descifradas viven como textos en el estado de la interfaz hasta que el recolector de basura las libera; `wipe` sobre bytes es lo mejor posible, no una garantía. | Limitación de la plataforma web. | Declarado en el modelo de amenazas. |
| A-6 | Baja | El portapapeles se limpia a los 30 segundos solo si la página sigue abierta, y bloquear la bóveda no lo limpia. | El navegador no deja leer ni escribir el portapapeles sin foco. | Intentar limpiarlo al bloquear cuando la página tiene foco. |
| A-7 | Baja | El modo "solo frase" (sin pendrive) depende de 66 bits más Argon2id de ~1 segundo contra un ataque sin conexión. | Es una elección de la persona, avisada en pantalla. | Exigir 7 u 8 palabras en ese modo. |
| A-8 | Baja | jsQR interpreta imágenes de la cámara (entrada no confiable) y no está auditada. | Lo que sale de jsQR después se valida y se descifra con autenticación, así que un error ahí no alcanza los datos. | Preferir `BarcodeDetector` nativo cuando existe (ya es así). |
| A-9 | Informativa | El resumen firmado no incluye `format`, `version` ni `createdAt`. | Cambiarlo invalida todas las firmas existentes y necesita migración. | Incluirlos en la próxima versión del formato. |
| A-10 | Informativa | CodeQL no corre mientras el repositorio sea privado. | GitHub lo ofrece gratis solo en repositorios públicos. | Mientras tanto: Semgrep local (444 reglas, 0 hallazgos reales; 2 avisos de `href` con variable en `Rotate.tsx` revisados: la dirección se arma siempre como `https://<host>/…`). |

## Lo que se revisó y está bien

- Nonces de 192 bits al azar para cada cifrado; no se reutiliza ninguno ni hay contadores que se puedan desincronizar.
- Cada AAD ata el texto cifrado a la bóveda, la ranura o la entrada y su revisión; un intercambio de entradas falla.
- Etiquetas de dominio distintas para cada KEK, la identidad, las firmas, compartir y el QR.
- Aleatoriedad solo con `crypto.getRandomValues`; muestreo por rechazo sin sesgo para frases y contraseñas.
- El secreto compartido de X-Wing pasa por HKDF con el texto cifrado como sal, y el paquete se firma después de cifrar con el remitente dentro del AAD, así que no se puede quitar la firma y volver a firmar con otra identidad.
- WebAuthn con `userVerification: required`, PRF con separación de dominio y una sal distinta por llave.
- Bloqueo a los 2 minutos sin uso y al pasar a segundo plano; la VK y las claves de identidad se sobrescriben al bloquear.
- La extensión no tiene content scripts permanentes ni permisos de host, y guarda la VK solo en `chrome.storage.session` durante 10 minutos.
- `npm audit`: 0 vulnerabilidades conocidas.

## Cómo reproducir

```bash
npm ci --ignore-scripts
npm test                                   # incluye test/official-vectors.test.ts y test/audit.test.ts
npm run build && npm run e2e               # necesita Chromium; ver CONTRIBUTING.md
```
