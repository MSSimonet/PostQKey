# Revisión contra OWASP MASVS 2

Autoevaluación de PostQKey 0.4.0 contra el [OWASP Mobile Application Security Verification Standard](https://mas.owasp.org/MASVS/) v2. MASVS está pensado para apps nativas; PostQKey es una PWA y una extensión de navegador, así que cada control se interpreta para la web y se aclara cuando no aplica.

> No es una auditoría externa. Es la revisión del propio proyecto, con evidencia enlazada para que cualquiera pueda verificarla.

**Resumen:** 16 controles cumplidos, 4 parciales, 4 que no aplican a una app web. La revisión encontró y corrigió 3 problemas (abajo).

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
| CRYPTO-1. Criptografía fuerte y actual | ✅ | XChaCha20-Poly1305, Argon2id (RFC 9106) con piso de 64 MiB, HKDF-SHA-256, X-Wing, Ed25519 + ML-DSA-65. Bibliotecas auditadas; tests con vectores oficiales ([vectors.test.ts](../test/vectors.test.ts)). |
| CRYPTO-2. Gestión de claves correcta | ✅ | Jerarquía KEK → VK, separación de dominios `postqkey/v1/…`, borrado de claves al cerrar, aleatoriedad solo con `crypto.getRandomValues` (lint lo exige). Ver [CRIPTOGRAFIA.md](CRIPTOGRAFIA.md). |

### MASVS-AUTH: autenticación

| Control | Estado | Evidencia |
| --- | --- | --- |
| AUTH-1. Protocolos de autenticación seguros | ✅ | WebAuthn con PRF y `userVerification: required`; las credenciales quedan atadas al dominio. |
| AUTH-2. Autenticación local segura | ✅ | El desbloqueo es criptográfico (sin la frase o la llave no hay clave), no un simple "chequeo" que se pueda saltear. Argon2id calibrado contra fuerza bruta. |
| AUTH-3. Autenticación extra para operaciones sensibles | 🟡 | Quitar una forma de abrir exige que quede al menos otra (sin contar el kit de emergencia), así nadie se queda afuera por error. **Falta:** pedir de nuevo la frase o la llave antes de exportar o compartir. |

### MASVS-NETWORK: comunicaciones

| Control | Estado | Evidencia |
| --- | --- | --- |
| NETWORK-1. Tráfico seguro | ✅ | La única conexión es el chequeo de filtraciones, por HTTPS, y la CSP (`connect-src`) bloquea cualquier otro destino. El QR entre dispositivos no usa la red. |
| NETWORK-2. Identidad del servidor | ➖ | El navegador no permite fijar certificados. Mitigación: lo que se envía es un prefijo de 5 caracteres de un SHA-1 (k-anonimato), sin datos que identifiquen la cuenta. |

### MASVS-PLATFORM: interacción con la plataforma

| Control | Estado | Evidencia |
| --- | --- | --- |
| PLATFORM-1. Mecanismos de comunicación seguros | ✅ | La extensión no tiene content scripts permanentes ni permisos de host; inyecta solo al tocar el botón (`activeTab`) y solo en el dominio exacto con https ([session.ts](../extension/src/session.ts)). |
| PLATFORM-2. WebViews seguras | ➖ | No hay WebViews. |
| PLATFORM-3. Interfaz segura | ✅ | Las contraseñas se muestran solo a pedido; [accesibilidad automática](../test/e2e/a11y.e2e.mjs) con axe-core (WCAG 2.2 AA) en 28 pantallas, claro y oscuro. |

### MASVS-CODE: calidad del código

| Control | Estado | Evidencia |
| --- | --- | --- |
| CODE-1. Plataforma actualizada | ✅ | Requiere navegadores con WebAuthn PRF y `BarcodeDetector` o equivalente; avisa cuando falta soporte. |
| CODE-2. Mecanismo de actualización | 🟡 | El service worker activa la versión nueva en la siguiente carga (`skipWaiting` + `clients.claim`). **Falta:** avisar en pantalla que hay una versión nueva. |
| CODE-3. Componentes sin vulnerabilidades conocidas | ✅ | `npm audit` en CI (falla con severidad moderada), Dependabot semanal, CodeQL, SBOM CycloneDX en cada release. |
| CODE-4. Valida la entrada no confiable | ✅ | Archivos importados: validación de formato, piso de Argon2id, AAD y firma híbrida verificada antes de usar nada. QR y paquetes: suma de control, firma y AEAD. Tests de manipulación en [core.test.ts](../test/core.test.ts) y [pq.test.ts](../test/pq.test.ts). |

### MASVS-RESILIENCE: resistencia a ingeniería inversa

| Control | Estado | Evidencia |
| --- | --- | --- |
| RESILIENCE-1. Integridad de la plataforma | ➖ | Una página web no puede detectar root o jailbreak. El modelo de amenazas lo declara fuera de alcance. |
| RESILIENCE-2. Anti-manipulación | ✅ | El **archivo de bóveda** está firmado y versionado: una copia alterada o vieja se detecta (probado en la app y en la extensión). Cada release publica un SBOM. |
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

1. Pedir de nuevo la frase o la llave antes de exportar o compartir (AUTH-3).
2. Aviso de versión nueva disponible (CODE-2).
3. Revisión externa independiente de la criptografía.
