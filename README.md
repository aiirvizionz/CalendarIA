<div align="center">

# CalendarIA

### Convierte texto, imágenes y voz en propuestas de eventos revisables para Google Calendar.

[![CI](https://github.com/aiirvizionz/CalendarIA/actions/workflows/ci.yml/badge.svg)](https://github.com/aiirvizionz/CalendarIA/actions/workflows/ci.yml)
![Node.js](https://img.shields.io/badge/Node.js-24-339933?logo=nodedotjs&logoColor=white)
![Gemini](https://img.shields.io/badge/Gemini-Interactions_API-8E75B2?logo=googlegemini&logoColor=white)
![Google Calendar](https://img.shields.io/badge/Google_Calendar-API-4285F4?logo=googlecalendar&logoColor=white)
![Render](https://img.shields.io/badge/Deploy-Render-000000?logo=render&logoColor=white)
![Sentry](https://img.shields.io/badge/Observability-Sentry-362D59?logo=sentry&logoColor=white)

**[Abrir CalendarIA](https://calendaria.dev/)** · **[Política de privacidad](https://calendaria.dev/privacy.html)** · **[Términos de servicio](https://calendaria.dev/terms.html)**

</div>

---

## Estado actual

**CalendarIA 2.0.0** es una aplicación web de agenda inteligente que integra Gemini con Google Calendar. La versión estable actual permite crear eventos manualmente o convertir texto, imágenes y voz en una propuesta estructurada que el usuario puede revisar antes de enviarla a Google Calendar.

La regla central del producto es sencilla:

> **La IA propone. El usuario revisa. Google Calendar conserva el evento.**

```text
Texto ──────┐
Imagen ─────┼──► Gemini ──► Propuesta estructurada ──► Revisión ──► Google Calendar
Voz ────────┘

Manual ───────────────────────────────────────────────► Google Calendar
```

Google Calendar es la fuente de verdad de la agenda. CalendarIA no mantiene una base de datos propia de eventos ni depende de `localStorage` para conservarlos.

---

## Funciones disponibles en la versión estable

### Creación manual

El formulario manual permite capturar:

- título;
- fecha;
- hora o evento de todo el día;
- categoría;
- duración personalizada (1 a 1440 minutos; 60 por defecto);
- repetición diaria, semanal, mensual o anual, intervalo y número de ocurrencias opcional;
- ubicación y descripción opcionales;
- hasta cinco avisos, incluidos avisos personalizados de hasta cuatro semanas.

### Análisis con Gemini

La IA admite tres tipos de entrada:

- **Texto:** hasta 3000 caracteres.
- **Imagen:** JPG, PNG o WebP de hasta 4 MB; el navegador intenta optimizar imágenes grandes antes del envío.
- **Voz:** captura mono mediante Web Audio/`AudioWorklet`, convertida a WAV PCM de 16 bits y limitada a 60 segundos.

Gemini devuelve un evento por defecto; el modo múltiple para imágenes devuelve varias propuestas revisables. El modo individual usa los campos `titulo`, `fecha`, `hora` y `categoria`. El resultado pasa por Structured Outputs y por una segunda validación de dominio antes de mostrarse al usuario.

Si la entrada no incluye una hora explícita, la versión estable utiliza estos valores por categoría:

| Categoría | Hora propuesta por defecto |
|---|---:|
| Examen | 08:00 |
| Estudio | 16:00 |
| Social | 18:00 |
| Presentación | 09:00 |
| Tarea | 09:00 |
| Otro | 09:00 |

La interacción se envía a Gemini con `store: false`. CalendarIA no agenda automáticamente el resultado: primero lo presenta en la pantalla de revisión.

---

## Modelo de evento actual

La versión estable trabaja con este contrato:

```json
{
  "title": "Examen de Redes",
  "date": "2026-08-18",
  "time": "08:00",
  "category": "examen",
  "reminders": [10, 60]
}
```

### Categorías permitidas

Las categorías se personalizan por usuario y sus preferencias se guardan en Supabase. Las claves históricas permanecen estables.

### Recordatorios permitidos

- 10 minutos
- 1 hora
- 6 horas
- 1 día
- 1 semana

Los cinco avisos anteriores son accesos rápidos. El formulario manual admite avisos personalizados entre 0 y 40320 minutos. La duración predeterminada es de 60 minutos; los eventos de todo el día abarcan una fecha completa. La descripción conserva la referencia a CalendarIA y permite añadir texto propio. Estas opciones avanzadas están disponibles en la creación manual y en las propuestas de Gemini, que requieren revisión antes de guardar.

---

## Integración con Google Calendar

CalendarIA solicita los scopes:

```text
openid
email
profile
https://www.googleapis.com/auth/calendar.events
```

El flujo utiliza **OAuth 2.0 Authorization Code + PKCE**.

### Lectura de agenda

La aplicación consulta el calendario principal y muestra eventos que cumplen las condiciones de la implementación actual:

- tipo de evento `default`;
- creados por la cuenta autenticada (`creator.self`);
- aún no finalizados;
- ordenados por la próxima fecha de inicio.

CalendarIA puede leer eventos de todo el día ya existentes en Google Calendar y puede detectar series recurrentes existentes. Para la interfaz, las ocurrencias de una misma serie se agrupan y se muestra su próxima ocurrencia junto con una etiqueta de frecuencia básica.

### Recurrencias

La creación manual permite repetir eventos usando reglas `RRULE` validadas por el servidor. La lista agrupa series existentes y la vista mensual consulta sus ocurrencias reales en Google Calendar.

Cuando se elimina desde CalendarIA una tarjeta que representa una serie recurrente, la implementación actual utiliza el identificador de la serie, por lo que la acción elimina la **serie recurrente completa** tras la confirmación del usuario.

### Prevención de duplicados

Antes de crear un evento, el backend busca una coincidencia por:

```text
título normalizado + fecha local + hora local
```

Si encuentra una coincidencia, devuelve el evento existente y evita crear una copia.

### Edición

La interfaz permite editar eventos propios desde la lista o el calendario mensual: título, inicio, fin, ubicación, descripción, categoría y avisos. Se consultan los datos actuales antes de editar y se envían únicamente los campos modificados con control de versión ETag. Para eventos recurrentes se edita solo la ocurrencia seleccionada, no toda la serie. La conversión entre evento de día completo y evento con hora, y la edición de series completas, se mantienen en Google Calendar.

---

## Sesión, OAuth y cookies

El modo predeterminado utiliza cookies cifradas; la alternativa Redis server-side es opcional. El modo predeterminado funciona así:

### `calendaria_session`

Cookie `HttpOnly` cifrada y autenticada con **AES-256-GCM**. Su payload puede contener:

- perfil básico de Google (`sub`, nombre, email y fotografía);
- access token;
- refresh token disponible;
- expiración del access token;
- token CSRF;
- expiración de la sesión.

Su duración máxima configurada es de **7 días**.

### `calendaria_google_grant`

Cookie `HttpOnly` separada, también cifrada con AES-256-GCM. Conserva la concesión necesaria para reutilizar el refresh token y reducir solicitudes repetidas de consentimiento de Google.

Su duración máxima configurada es de **180 días**.

### `calendaria_oauth`

Cookie temporal cifrada utilizada durante el callback de OAuth. Conserva `state` y el verificador PKCE durante un máximo aproximado de **10 minutos** y está restringida a la ruta del callback.

En producción las cookies usan `Secure` y `SameSite=Lax`.

**Cerrar sesión** elimina `calendaria_session`, pero no equivale a revocar la autorización de Google ni elimina automáticamente `calendaria_google_grant`. La revocación completa puede realizarse desde la configuración de aplicaciones de terceros de la Cuenta de Google.

---

## Privacidad y separación de datos

Los eventos consultados desde Google Calendar **no se envían a Gemini**.

Los flujos están separados:

```text
Google Calendar ──► agenda visible y operaciones solicitadas

Texto / imagen / voz del usuario ──► Gemini ──► propuesta de evento
```

CalendarIA no mantiene una base de datos propia de perfiles o eventos. El frontend elimina claves heredadas de almacenamiento local y no utiliza `localStorage` como fuente de verdad.

La observabilidad de producción utiliza **Sentry** de forma opcional mediante `SENTRY_DSN`. El backend usa el SDK oficial de Node y el navegador activa errores, tracing y Replay solo cuando existe configuración. `sendDefaultPii` permanece desactivado y Replay enmascara texto, inputs y contenido multimedia.

La política de privacidad pública describe con más detalle el tratamiento actual de cookies, tokens, Google Calendar, Gemini, logs técnicos y proveedores:

**https://calendaria.dev/privacy.html**

---

## Seguridad aplicada

### OAuth y sesión

- Authorization Code + PKCE.
- `state` temporal para validar el callback.
- cookies `HttpOnly` cifradas/autenticadas mediante AES-256-GCM.
- clave AES derivada de `SESSION_SECRET` mediante SHA-256.
- `Secure` en producción.
- `SameSite=Lax`.
- CSRF token para operaciones de escritura autenticadas.

### API y navegador

- Content Security Policy.
- HSTS en producción.
- `X-Content-Type-Options: nosniff`.
- `X-Frame-Options: DENY`.
- Referrer Policy.
- Permissions Policy.
- Request IDs.
- respuestas `/api/*` con `Cache-Control: no-store`.
- límite JSON de 12 MB.
- timeouts de servidor y servicios externos.
- errores 5xx sanitizados para el cliente.

### Rate limiting

La versión estable utiliza límites **en memoria del proceso**:

- tráfico público: 120 solicitudes/minuto/IP;
- IA: 60 solicitudes/15 min/IP;
- IA: 20 solicitudes/15 min/usuario;
- Calendar API: 30 solicitudes/minuto/usuario.

Por defecto los límites siguen en memoria. El modo distribuido opcional usa Redis REST con incremento y expiración atómicos; cuando está activado falla de forma controlada si Redis no está disponible.

### Gemini

- system instruction controlado por backend;
- Structured Outputs;
- segunda validación de dominio;
- allowlist de tipos MIME;
- límites de tamaño;
- hasta 3 intentos para errores transitorios del proveedor;
- `store: false` en la solicitud;
- logs correlacionados por `analysisId`/`requestId` sin incluir deliberadamente el texto, imagen, audio ni API key enviados por el usuario.

---

## Arquitectura

```text
CalendarIA
│
├── Browser
│   ├── public/index.html
│   ├── public/js/app.js                 UI y flujo principal
│   ├── public/js/api.js                 cliente HTTP same-origin
│   ├── public/js/media.js               imagen y captura de audio
│   └── public/js/pcm-recorder-worklet.js
│
├── Express API
│   ├── server.js                        rutas, seguridad y API
│   ├── src/config.js                    configuración
│   ├── src/lib/event.js                 contrato y validación
│   ├── src/lib/session.js               cookies cifradas y CSRF
│   ├── src/lib/rate-limit.js            límites en memoria
│   ├── src/services/gemini.js           extracción multimodal
│   └── src/services/google.js           OAuth y Google Calendar
│
├── Gemini Interactions API
└── Google Calendar API
```

El frontend utiliza HTML, CSS y **Vanilla JavaScript ES Modules**, sin framework de UI ni proceso de bundling.

---

## Stack tecnológico

| Capa | Tecnología |
|---|---|
| Frontend | HTML5, CSS, Vanilla JavaScript ES Modules |
| Backend | Node.js 24, Express 4 |
| IA | Gemini Interactions API |
| Salida IA | Structured Outputs + validación de dominio |
| Autorización | Google OAuth 2.0 + PKCE |
| Agenda | Google Calendar API |
| Audio | Web Audio API, AudioWorklet, WAV PCM 16-bit |
| Cookies | HttpOnly + AES-256-GCM |
| Tests | `node:test` |
| CI | GitHub Actions |
| Deploy | Render |

---

## Variables de entorno

En producción se utilizan principalmente:

```text
SESSION_SECRET
APP_BASE_URL
SENTRY_DSN
SENTRY_ENVIRONMENT
SENTRY_TRACES_SAMPLE_RATE
SENTRY_BROWSER_TRACES_SAMPLE_RATE
SENTRY_REPLAYS_SESSION_SAMPLE_RATE
SENTRY_REPLAYS_ON_ERROR_SAMPLE_RATE
GEMINI_API_KEY
GEMINI_MODEL
GOOGLE_OAUTH_CLIENT_ID
GOOGLE_OAUTH_CLIENT_SECRET
PORT
NODE_ENV
```

`SESSION_SECRET` debe tener al menos 32 bytes.

La configuración de Render del repositorio despliega `main`, ejecuta `npm ci && npm run ci`, inicia con `npm start` y comprueba `/health`.

---

## Desarrollo local

Requisitos:

- Node.js 24.x
- npm
- credenciales de Gemini si se desea usar IA
- credenciales OAuth de Google si se desea usar Google Calendar

Instalación:

```bash
npm ci
```

Ejecución:

```bash
npm start
```

Validación:

```bash
npm run check
npm test
# o ambos:
npm run ci
```

---

## Estado funcional

### Implementado

- [x] Creación manual de eventos.
- [x] Extracción de un evento mediante texto.
- [x] Análisis de imágenes JPG/PNG/WebP.
- [x] Captura y análisis de voz.
- [x] Revisión humana de propuestas de IA.
- [x] OAuth 2.0 + PKCE.
- [x] Google Calendar como fuente de verdad.
- [x] Consulta de próximos eventos creados por el usuario.
- [x] Lectura y agrupación visual de series recurrentes existentes.
- [x] Prevención básica de duplicados.
- [x] Renovación de access tokens mediante refresh token.
- [x] Eliminación remota de eventos.
- [x] Rate limiting y CSRF.
- [x] CSP y hardening HTTP.
- [x] Tests con `node:test` y CI en GitHub Actions.
- [x] Interfaz responsive.
- [x] Edición de eventos propios y ocurrencias individuales desde lista/calendario.
- [x] Creación manual de recurrencias básicas.
- [x] Duración personalizada de eventos manuales.
- [x] Eventos de todo el día desde el formulario manual.
- [x] Ubicación y descripción personalizadas desde el formulario manual.
- [x] Avisos personalizados (hasta cinco por evento).
- [x] Extracción de varios eventos a partir de una imagen.
- [x] Integración opcional de observabilidad con Sentry (requiere DSN configurado).

### Fases 3–9: implementación y activación

- Interpretación avanzada de Gemini: duración, día completo, ubicación, descripción y repetición explícita; revisables en propuestas individuales y múltiples.
- Los eventos nuevos siempre se guardan en el calendario principal de Google, que también muestra la agenda. No se necesita el permiso adicional de listado de calendarios.
- PWA: manifest y service worker; operaciones de calendario requieren Internet, sin caché de datos privados.
- Sincronización incremental: consulta metadatos con syncToken, paginación y recuperación HTTP 410; si cambia algo, se vuelve a leer la agenda de Google. No guarda copias de eventos.
- Sesiones server-side y rate limiting distribuido: adaptador Redis REST opcional, claves de sesión opacas, datos cifrados y expiración.
- Webhooks: canales de Google Calendar para detectar cambios del calendario principal; verificación de token y recurso. Registro bajo demanda, duración solicitada de una hora y renovación mientras la app está en uso. Estado en memoria, no compartido entre instancias; el polling incremental sigue siendo el mecanismo de recuperación.

| Variable (Render) | Por defecto | Activación |
| --- | --- | --- |
| ENABLE_INCREMENTAL_SYNC | false | true activa comprobación periódica mientras la app está visible (90 s). |
| ENABLE_CALENDAR_WEBHOOKS | false | true junto con incremental y HTTPS público. Validar registro de canales y recepción en producción. |
| ENABLE_REDIS_SESSIONS | false | true con URL/token de Redis REST; reconectar Google, porque las cookies anteriores no migran. |
| ENABLE_DISTRIBUTED_RATE_LIMIT | false | true con URL/token de Redis REST. |
| UPSTASH_REDIS_REST_URL / UPSTASH_REDIS_REST_TOKEN | no configuradas | Configurar como secretos de Render. No incluir en el repositorio. |

Redis almacena sesión y concesión cifradas, con TTL de 7/180 días; no almacena eventos. /health solo informa vida del proceso; el estado de Redis se registra en logs. El limitador conserva contadores locales por instancia y reintenta bajo demanda tras 15 segundos, sin repetir mutaciones. Las referencias remotas existentes fallan de forma segura con 503 durante la caída. Un nuevo inicio de sesión puede crear sesiones cifradas en memoria, con referencias opacas, revocación local, expiración máxima de una hora y límite de 2000 registros. Se pierden al reiniciar o cambiar de instancia. Para una concesión de Google recién verificada sin referencia Redis existente, el respaldo utiliza la cookie HttpOnly cifrada AES-256-GCM del modo predeterminado (180 días), independiente de la sesión. Nunca autoriza una sesión por sí sola: requiere un nuevo flujo OAuth con identidad coincidente y un refresh token válido. Al recuperar Redis, el siguiente inicio guarda la concesión en Redis. No se reutilizan copias de referencias remotas durante una caída. El respaldo de sesiones y cuotas no se comparte entre instancias. El modo predeterminado no cambia OAuth ni sesiones. No habilitar modos opcionales hasta realizar pruebas de integración y revisar las políticas públicas de proveedores. No se ha validado la instalación PWA en todos los navegadores ni el registro real de canales.

---

## Políticas públicas

La política de privacidad se encuentra en:

**https://calendaria.dev/privacy.html**

Los Términos de servicio se encuentran en:

**https://calendaria.dev/terms.html**

Las versiones del repositorio están en [`public/privacy.html`](public/privacy.html) y [`public/terms.html`](public/terms.html).

---

## Autor

**David Alejandro Lopez Huerta**  
Estudiante de Ingeniería en Sistemas · FIME, UANL

Proyecto enfocado en integración de IA multimodal, desarrollo web, APIs de Google y diseño seguro de aplicaciones públicas.

[GitHub @aiirvizionz](https://github.com/aiirvizionz)

---

<div align="center">

**CalendarIA · La IA propone. Tú decides qué entra a tu calendario.**

</div>

### Resiliencia de categorías (2026-12-15)

La Edge Function `event-types` usa la conexión PostgreSQL de Supabase (`SUPABASE_DB_URL`) con TLS verificado, un pool de una conexión y el rol local `service_role` dentro de cada transacción. Evita la ruta Data API / REST que presentó HTTP 526; no modifica certificados ni desactiva su validación. Se conserva la verificación del token de Google contra UserInfo, y todas las consultas están parametrizadas y acotadas al sujeto autenticado. Las políticas RLS y el bloqueo del acceso directo no cambian.

GET inicializa valores predeterminados en una transacción solo cuando no hay categorías; PUT actualiza por clave, preserva IDs existentes y elimina únicamente las claves retiradas de la selección en una sola transacción. Una falla revierte todos los cambios. Un bloqueo transaccional por cuenta serializa GET/PUT/DELETE. Se reintenta una sola vez GET ante fallos transitorios; no se repiten escrituras de resultado incierto. No se crean datos falsos ni se guarda una lista vacía como respaldo.

Despliegue: `supabase functions deploy event-types --project-ref synuwdoinjjcihyzfvon`. El endpoint GET `/functions/v1/event-types/health` responde solo `{"ok":true|false}` (200/503), con comprobación de lectura y caché por instancia de 15 s; no revela datos de usuarios. El acceso normal sigue exigiendo un token de Google. No requiere migraciones ni secretos nuevos. Comprobar las categorías autenticadas y los logs después del despliegue.

### Organización del cliente

El editor de categorías mantiene una única lista de borradores, compartida por escritorio y móvil. `category-draft.mjs` valida y serializa el borrador completo reservando las claves existentes antes de asignar nuevas; la respuesta del PUT actualiza la interfaz sin recargar la página. `google-colors.mjs` centraliza la paleta, `http-client.js` la gestión HTTP/CSRF y `ui-feedback.js` los avisos. La creación manual y la revisión de IA usan el mismo flujo de `app.js` para categorías predeterminadas y personalizadas. Google Calendar sigue siendo la fuente de verdad; se conserva la limpieza de almacenamiento local antiguo desde el módulo activo. El lanzador de pruebas aislado vive en `scripts/run-tests.js`.

### Consentimiento OAuth

El inicio normal no envía `prompt=consent`. Google decide si necesita autorización. Si el callback no recibe un refresh token nuevo, se comprueba el token guardado únicamente para el mismo `sub` verificado por Google. Solo si no existe uno válido se reinicia OAuth con consentimiento explícito una vez, protegido con un nuevo state y PKCE. Errores temporales no fuerzan consentimiento. Cerrar sesión conserva la concesión; desconectar intenta revocarla. Google puede pedir autorización otra vez al revocar permisos, cambiar scopes, expirar tokens o eliminar cookies.

### Auditoría 2026-12-15 — primera intervención

Se conserva Node.js/Express. La URL gobierna la navegación y la creación devuelve el evento normalizado; se reconcilia por ID con hasta tres lecturas sin sobrescribir inmediatamente lo confirmado. La API limita el JSON general a 32 KB y procesa el cuerpo de IA solo tras autenticar y limitar. El presupuesto IA reserva 30 análisis por cuenta/día, 300 globales/día (UTC), máximo un análisis concurrente por cuenta y ocho por proceso; Redis aplica los límites compartidos cuando está disponible. Activar `AI_REQUIRE_SHARED_BUDGET=true` después de comprobar Redis para exigir presupuesto compartido y fallar cerrado solo para IA; mientras tanto el respaldo por proceso no sobrevive reinicios ni coordina instancias. Los límites cuentan análisis, no dólares; hay hasta dos intentos por análisis. Los nombres de categoría proceden de Supabase, no del cliente. Sesión de 7 días absolutos; las anteriores sin issuedAt se invalidan una vez. Desconectar elimina preferencias antes de revocar y exige confirmación HTTP de Google; si falla un paso, no se anuncia éxito. Cerrar sesión conserva explícitamente la concesión de Google. No se ha verificado el rendimiento ni el flujo real de Google después del despliegue.

La función de categorías exige audiencia OAuth configurada en `GOOGLE_OAUTH_CLIENT_ID` (secret de la Edge Function, es un identificador público, NO el client secret). No desplegar la función endurecida hasta establecer y verificar ese valor. 
Pendientes: SRI/build con hash, validaciones completas de medios, calendario interactivo, filtros, pruebas E2E/axe/Lighthouse, SCA y configuración de terceros. No se cambian scopes ni se introduce analítica sin revisión de privacidad. 

### Carga estable de la interfaz

El dashboard carga todos sus estilos locales desde el HTML, con el tema persistido aplicado antes del primer render. El código del footer anterior y la paleta del prototipo se retiraron; el footer actual es HTML estático. No hay una segunda interfaz de respaldo: si falla un módulo o una hoja crítica, solo se muestra un aviso de reintento. Los archivos estáticos y HTML no consumen la cuota de la API. Las rutas API y límites de IA/calendario conservan sus protecciones. Se eliminan las consultas de sesión duplicadas y se solicitan meses del calendario al abrir su vista. El service worker solo guarda los archivos offline, actualiza su versión y limpia las cachés anteriores. La prueba de recarga agota la cuota API y comprueba que HTML, JS, CSS y SVG siguen disponibles.
