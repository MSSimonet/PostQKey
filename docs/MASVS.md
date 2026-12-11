# Revisión contra OWASP MASVS 2

Autoevaluación de PostQKey 0.5.0, actualizada con la [auditoría interna](AUDITORIA-INTERNA.md) de diciembre de 2026, contra el [OWASP Mobile Application Security Verification Standard](https://mas.owasp.org/MASVS/) v2. MASVS está pensado para apps nativas; PostQKey es una PWA y una extensión de navegador, así que cada control se interpreta para la web y se aclara cuando no aplica.

> No es una auditoría externa. Es la revisión del propio proyecto, con evidencia enlazada para que cualquiera pueda verificarla.

**Resumen:** 16 controles cumplidos, 4 parciales, 4 que no aplican a una app web. La primera revisión corrigió 3 problemas (abajo); la auditoría interna corrigió 18 más y deja 5 puntos abiertos, detallados en [AUDITORIA-INTERNA.md](AUDITORIA-INTERNA.md).

## Hallazgos corregidos en esta revisión

| # | Control | Hallazgo | Corrección |
| --- | --- | --- | --- |
| 1 | STORAGE-2 | El campo de la frase al abrir pedía `autocomplete="current-password"`, lo que invitaba al gestor del navegador a guardar la frase maestra. | Ahora es `autocomplete="off"`, como el resto de los campos secretos. |
| 2 | PLATFORM-3 | Las barras de progreso no tenían nombre accesible: un lector de pantalla anunciaba "barra de progreso" sin decir de qué. | Nombre y texto de valor ("Paso 2 de 3"); lo verifica axe-core en CI. |
| 3 | CODE-4 | La firma del archivo dependía del orden de las claves del JSON, y `chrome.storage` lo cambia: una copia legítima podía verse como alterada. | Resumen firmado sobre JSON canónico, con test. |

## Controles

Estado: ✅ cumple · 🟡 parcial · ➖ no aplica

### MASVS-STORAGE: almacenamiento

| Control | Estado | Evidencia |
| --- | --- | --- |
| STORAGE-1. Los datos sensibles se guardan de forma segura | ✅ | Todo se guarda cifrado con XChaCha20-Poly1305 y una clave que nunca se escribe en disco ([vault.ts](../src/vault/vault.ts)). En la extensión, la clave vive solo en `chrome.storage.session` (memoria). |
| STORAGE-2. Se evita la fuga de datos sensibles | 🟡 | Portapapeles que se borra a los 30 s; `autocomplete="off"` y sin corrector en campos secretos; bloqueo a los 2 minutos y al pasar a segundo plano. **Falta:** la web no puede impedir capturas de pantalla ni las miniaturas del selector de apps. |

### MASVS-CRYPTO: criptografía

| Control | Estado | Evidencia |
| --- | --- | --- |
| CRYPTO-1. Criptografía fuerte y actual | 🟡 | XChaCha20-Poly1305, Argon2id (RFC 9106) con piso y techo, HKDF-SHA-256, X-Wing, Ed25519 (verificación estricta RFC 8032) + ML-DSA-65. Vectores oficiales y de Wycheproof para todas las primitivas, casos válidos e inválidos ([official-vectors.test.ts](../test/official-vectors.test.ts), [vectors.test.ts](../test/vectors.test.ts)). **Estado de las bibliotecas:** @noble/curves (auditada por Trail of Bits en 2.3.0 y Cure53), @noble/ciphers (Cure53, 1.0.0) y @noble/hashes (Cure53, 1.0.0, sin incluir `argon2` ni `sha1`) tienen auditorías independientes de versiones anteriores a las usadas. **@noble/post-quantum y hash-wasm no tienen auditoría independiente.** Por eso es parcial. |
| CRYPTO-2. Gestión de claves correcta | ✅ | Jerarquía KEK → VK, separación de dominios `postqkey/v1/…`, borrado de claves al cerrar, aleatoriedad solo con `crypto.getRandomValues` (lint lo exige). Ver [CRIPTOGRAFIA.md](CRIPTOGRAFIA.md). |

### MASVS-AUTH: autenticación

| Control | Estado | Evidencia |
| --- | --- | --- |
| AUTH-1. Protocolos de autenticación seguros | ✅ | WebAuthn con PRF y `userVerification: required`; las credenciales quedan atadas al dominio. |
| AUTH-2. Autenticación local segura | ✅ | El desbloqueo es criptográfico (sin la frase o la llave no hay clave), no un simple "chequeo" que se pueda saltear. Argon2id calibrado contra fuerza bruta. |
| AUTH-3. Autenticación extra para operaciones sensibles | ✅ | Antes de descargar una copia, compartir o pasar la bóveda a otro dispositivo se vuelve a pedir la frase o la llave ([Reauth.tsx](../src/ui/Reauth.tsx)). Borrar la bóveda del dispositivo pide escribir BORRAR. Quitar una forma de abrir exige que quede al menos otra. |

### MASVS-NETWORK: comunicaciones

| Control | Estado | Evidencia |
| --- | --- | --- |
| NETWORK-1. Tráfico seguro | ✅ | La única conexión es el chequeo de filtraciones, por HTTPS, y la CSP (`connect-src`) bloquea cualquier otro destino. El QR entre dispositivos no usa la red. |
| NETWORK-2. Identidad del servidor | ➖ | El navegador no permite fijar certificados. Mitigación: lo que se envía es un prefijo de 5 caracteres de un SHA-1 (k-anonimato), sin datos que identifiquen la cuenta. |

### MASVS-PLATFORM: interacción con la plataforma

| Control | Estado | Evidencia |
| --- | --- | --- |
| PLATFORM-1. Mecanismos de comunicación seguros | ✅ | La extensión no tiene content scripts permanentes ni permisos de host; inyecta solo al tocar el botón (`activeTab`), solo en el dominio y puerto exactos con https, y vuelve a comprobar el origen dentro de la página antes de completar ([session.ts](../extension/src/session.ts), [popup.tsx](../extension/src/popup.tsx)). |
| PLATFORM-2. WebViews seguras | ➖ | No hay WebViews. |
| PLATFORM-3. Interfaz segura | ✅ | Las contraseñas se muestran solo a pedido; [accesibilidad automática](../test/e2e/a11y.e2e.mjs) con axe-core (WCAG 2.2 AA) en 28 pantallas, claro y oscuro. |

### MASVS-CODE: calidad del código

| Control | Estado | Evidencia |
| --- | --- | --- |
| CODE-1. Plataforma actualizada | ✅ | Requiere navegadores con WebAuthn PRF y `BarcodeDetector` o equivalente; avisa cuando falta soporte. |
| CODE-2. Mecanismo de actualización | 🟡 | El service worker busca la página en la red primero y usa la copia guardada solo sin conexión, así una versión nueva llega en la siguiente carga. **Falta:** avisar en pantalla que hay una versión nueva. |
| CODE-3. Componentes sin vulnerabilidades conocidas | ✅ | `npm audit` en CI (falla con severidad moderada), Dependabot semanal, versiones exactas para las bibliotecas criptográficas, GitHub Actions fijadas por hash, SBOM CycloneDX en cada release. **CodeQL está configurado pero no corre mientras el repositorio sea privado**; mientras tanto se usa Semgrep localmente (ver la auditoría interna). |
| CODE-4. Valida la entrada no confiable | ✅ | Archivos importados: validación de estructura, piso y techo de Argon2id, AAD y firma híbrida **obligatoria** verificada antes de usar nada. QR y paquetes: suma de control, firma, AEAD y contenido validado (solo textos, con límites). Pruebas negativas y de propiedades en [audit.test.ts](../test/audit.test.ts), [core.test.ts](../test/core.test.ts) y [pq.test.ts](../test/pq.test.ts). |

### MASVS-RESILIENCE: resistencia a ingeniería inversa

| Control | Estado | Evidencia |
| --- | --- | --- |
| RESILIENCE-1. Integridad de la plataforma | ➖ | Una página web no puede detectar root o jailbreak. El modelo de amenazas lo declara fuera de alcance. |
| RESILIENCE-2. Anti-manipulación | ✅ | El **archivo de bóveda** está firmado y versionado y un archivo sin firma se rechaza: una copia alterada se detecta (probado en la app y en la extensión). Una copia más vieja que la última vista en ese dispositivo o navegador se avisa; entre dispositivos distintos no se puede detectar (punto abierto A-2). Cada release publica un SBOM. |
| RESILIENCE-3. Anti-análisis estático | ➖ | Código abierto a propósito: la seguridad no depende de esconder el código (principio de Kerckhoffs). |
| RESILIENCE-4. Anti-análisis dinámico | 🟡 | No aplica como ofuscación; sí hay bloqueo automático y la clave se borra de memoria al cerrar. |

### MASVS-PRIVACY: privacidad

| Control | Estado | Evidencia |
| --- | --- | --- |
| PRIVACY-1. Acceso mínimo a datos | ✅ | Sin cuentas, sin telemetría, sin analítica. La extensión pide solo `storage`, `activeTab`, `scripting`, `alarms` e `idle`. |
| PRIVACY-2. Evita identificar a la persona | ✅ | Ningún dato sale del dispositivo, salvo el prefijo de 5 caracteres del chequeo de filtraciones, que es opcional. |
| PRIVACY-3. Transparencia | ✅ | Cada pantalla tiene **Ayuda** en lenguaje simple; el chequeo de filtraciones explica qué se envía antes de hacerlo. |
| PRIVACY-4. Control de la persona | ✅ | La persona elige qué compartir, puede exportar todo en cualquier momento y borrar la bóveda del dispositivo. |

## Próximos pasos

1. Resolver los puntos abiertos de la [auditoría interna](AUDITORIA-INTERNA.md#puntos-abiertos), empezando por la reversión entre dispositivos (A-2).
2. Aviso de versión nueva disponible (CODE-2).
3. Revisión externa independiente, que incluya @noble/post-quantum y hash-wasm.
