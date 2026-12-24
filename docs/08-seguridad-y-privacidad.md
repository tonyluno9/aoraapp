# 08 · Seguridad y privacidad

## Resumen para el dueño del producto

AORA guarda cosas personales: tu horario, tus lugares, cuánto duermes y las llaves de tus calendarios. La regla es **guardar lo mínimo, protegerlo bien y que puedas llevártelo o borrarlo cuando quieras**. Cada persona solo puede ver sus propios datos (lo impone la base de datos, no solo la app). Las llaves de la IA, de Google Maps y de los calendarios viven solo en el servidor y las de calendarios van cifradas. La ubicación se procesa en tu teléfono y **nunca se guarda tu recorrido**. Para menores de edad hay reglas más estrictas. En México aplica la Ley Federal de Protección de Datos Personales en Posesión de los Particulares (LFPDPPP): necesitamos un aviso de privacidad, respetar los derechos ARCO y pedir consentimiento expreso para datos sensibles. **Recomendación: que un abogado revise el aviso de privacidad antes de abrir la app al público.**

---

## 1. Inventario de datos

| Dato | Dónde | Sensibilidad | Para qué | Sale a terceros | Retención |
|---|---|---|---|---|---|
| Correo, nombre, identidad de Google/Apple | `auth.users`, `profiles` | Personal | Cuenta, sincronizar | Supabase (encargado) | Hasta borrar cuenta |
| Edad | `profiles.age` | Personal | Reglas para menores, planeación | No | Hasta borrar |
| Zona horaria, ocupación | `profiles` | Personal | Planeación | No | Hasta borrar |
| Tareas (títulos, notas, horarios) | `tasks` | Personal (puede revelar salud o vida privada: "cita con psicólogo") | Función principal | Anthropic (solo títulos y horarios en la agenda compacta, cuando hay llamada a IA); proveedores conectados (los que la persona eligió) | Hasta borrar; borradas lógicas se purgan a 30 días |
| Horario, bloques fijos, preferencias | `availability`, `fixed_blocks`, `preferences` | Personal | Planeación | Anthropic (resumido) | Hasta borrar |
| **Sueño** (meta, ventana, registros) | `profiles.sleep_*`, `sleep_logs` | **Sensible** (relacionado con salud) | Proteger el sueño, bienestar | Anthropic solo como cifra agregada ("prom7 6h40") | Registros: 12 meses; luego se agregan por semana |
| **Lugares** (casa, escuela, coordenadas) | `places` | **Alta** (revela domicilio y rutina) | Traslados, llegada | Google Maps (coordenadas para calcular rutas, sin identificar a la persona) | Hasta borrar |
| Tiempos de traslado | `travel_times` | Personal (derivado) | Agenda | No | 30 días y se recalcula |
| Medios de transporte | `transport_modes` | Personal | Agenda | No | Hasta borrar |
| Posición en tiempo real | **No se guarda** | Alta | Llegada y cercanía | No | Memoria del dispositivo, segundos |
| Tokens de calendarios y apps | `integration_tokens` (cifrado) | **Crítica** | Sincronizar | No (solo se usan contra su proveedor) | Hasta desconectar o borrar |
| Contraseña de app de Apple | `integration_tokens` (cifrado) | **Crítica** | CalDAV | No | Hasta desconectar |
| Eventos importados de calendarios | `tasks` (bloqueadas) | Personal | Bloquear huecos | No | Mientras la conexión exista |
| Uso de IA (tokens, costo, acción) | `ai_usage` | Baja (sin texto) | Costos, cuotas | No | 24 meses; se anonimiza al borrar cuenta |
| Respuestas de IA en caché | `ai_cache` | Personal (títulos interpretados) | Ahorrar llamadas | No | 30 min a 24 h (global de `estimate`: 30 días, sin usuario) |
| Suscripciones push | `push_subscriptions` | Baja | Notificar | Servicio push del navegador (endpoint) | Hasta desuscribir o fallar |
| Datos de pago | Proveedor de pago | Crítica | Cobrar Pro | Proveedor de pago (AORA solo guarda `billing_customer_id`) | Según el proveedor |
| **Lo que Aura sabe de ti** (notas cortas: preferencias, rutinas, personas, proyectos) | `preferences.aura_memory` | Personal (puede revelar vida privada) | Que Aura entienda y acomode como le gusta | Anthropic (las notas, en cada llamada a Aura) | Hasta que la persona las borre o apague el aprendizaje; se ven, corrigen y borran en Ajustes (docs/09 §4.4b). Haiku tiene prohibido guardar salud, religión, política, vida sexual o dinero salvo que se lo pidan |
| Tiempos reales aprendidos | `preferences.learned_durations` | Baja (proporciones por tipo de tarea) | Agendar con el tiempo de verdad | Anthropic (resumen) | Hasta "Volver a empezar" o borrar cuenta |
| Resumen de la plática con Aura (600 caracteres) | `preferences.aura_summary` | Personal | Retomar donde se quedaron | Anthropic (en cada llamada a Aura y en el repaso nocturno) | Hasta "Olvidar lo que platicamos" o borrar cuenta |
| Repaso nocturno (lo que Aura notó: patrones, metas) | `preferences.aura_memory` (`source: notado`) | Personal | Organizarte mejor | Anthropic (memoria, resumen y títulos de tareas de 3 semanas) | Como las demás notas; no corre para menores ni si se apagó el aprendizaje |
| Plática reciente con Aura | **Solo en el dispositivo** (`aoraa-conversacion`, 30 min, 8 turnos) | Personal | Entender "no, mejor a las 6" | Anthropic, solo en la llamada a Aura | 30 minutos; se borra al cerrar sesión |
| Texto que dijiste o escribiste | **No se guarda en el servidor** | Personal | Interpretar | Anthropic, solo si hubo llamada a IA | Tránsito |
| Audio | **No se guarda ni se envía a AORA** | Personal | Dictado y asistente Aura | Reconocimiento del navegador (Google / Apple según el navegador). Con **Escuchar siempre** encendido, el navegador escucha mientras la app está abierta y a la vista; si el navegador reconoce en el equipo (`processLocally`), el audio no sale de ahí | Lo decide el navegador. Las respuestas en voz alta son grabaciones de AORA o la voz generada por la función `voz` (sale el texto de la respuesta, nunca el audio del usuario). El audio generado se guarda en una caché compartida del servidor (bucket `voz-cache`, sin usuario; decisión del dueño, docs/15 §4); ya no se usa la voz del sistema |

## 2. Seguridad por filas (RLS)

- RLS activada en **todas** las tablas (resumen por tabla en [03](03-arquitectura.md) §5.4). Tablas de servicio (`integration_tokens`, `oauth_states`, `ai_cache`, `ai_batches`) **sin políticas**: solo `service_role`.
- Columnas protegidas en `profiles` (`plan_id`, `plan_renews_at`, `billing_customer_id`) con `grant update (…)` solo de las columnas permitidas.
- Funciones `security definer` con `set search_path = ''` y nombres totalmente calificados; `revoke execute … from public, anon, authenticated` en las que solo usa el servicio (`consume_quota`, `register_strike`, `refund_quota`).
- Pruebas pgTAP: un usuario no puede leer, insertar ni editar filas de otro; no puede leer `integration_tokens`; no puede cambiarse el plan; un receptor de tarea compartida con rol `ver` no puede editarla ([11](11-pruebas.md)).
- Revisión con el **Security Advisor** de Supabase antes de cada publicación.

## 3. Secretos

| Secreto | Dónde vive | Nunca en |
|---|---|---|
| `ANTHROPIC_API_KEY` | Secretos de Edge Functions | Frontend, repositorio, logs |
| `GOOGLE_MAPS_API_KEY` | Secretos de Edge Functions | Frontend |
| Secretos OAuth (`*_CLIENT_SECRET`), `*_WEBHOOK_*` | Secretos de Edge Functions | Frontend |
| `TOKEN_ENCRYPTION_KEY`, `OAUTH_STATE_SECRET`, `CRON_SECRET` | Secretos de Edge Functions | Frontend, tablas |
| `VAPID_PRIVATE_KEY` | Secretos de Edge Functions | Frontend |
| `SUPABASE_SERVICE_ROLE_KEY` | Inyectada por Supabase en Edge Functions; copia en **Vault** para `pg_cron` | Frontend, GitHub, `.env` del frontend |
| `VITE_SUPABASE_URL`, `VITE_SUPABASE_ANON_KEY`, `VITE_VAPID_PUBLIC_KEY` | `.env.local` y secretos/variables de GitHub Actions | — (son **públicos por diseño**; la protección es RLS) |

- `.env*` en `.gitignore` (confirmar que `.env.local` y `supabase/.env*` estén ignorados).
- Rotación: cada secreto se puede rotar sin desplegar código (`supabase secrets set` + reinicio automático de funciones). Procedimiento de incidente en §9.
- En la consola de Anthropic: workspace propio para AORA, **límite de gasto mensual** y alertas; una llave por entorno (desarrollo / producción).

## 4. Cifrado de tokens

- Algoritmo: **AES-256-GCM** con WebCrypto en Deno (`crypto.subtle`), IV aleatorio de 12 bytes por cifrado, datos adicionales autenticados (AAD) = `integration_id` (un token copiado a otra fila no descifra).
- Formato: `key_version (1 byte) | iv (12) | ciphertext | tag (16)` en `bytea`.
- Llave: `TOKEN_ENCRYPTION_KEY` (32 bytes aleatorios en base64: `openssl rand -base64 32`).
- **Rotación:** se agrega `TOKEN_ENCRYPTION_KEY_PREV` con la vieja; las funciones descifran con la versión indicada y vuelven a cifrar con la nueva al siguiente uso; `maintenance` re-cifra el resto; luego se quita la vieja.
- Los tokens descifrados solo existen en memoria durante la llamada al proveedor; nunca se registran (el logger de `_shared` filtra campos `token`, `password`, `authorization`).
- Por qué no Vault para cada token: Vault es ideal para pocos secretos del sistema; para miles de tokens por usuario el cifrado en la aplicación es más simple de consultar y rotar.

## 5. Endurecimiento de Edge Functions

- **JWT** verificado en todas las funciones de usuario; las públicas (`oauth-callback`, `webhook-*`, `ics`, `billing-webhook`) validan su propio secreto: `state` + `oauth_states`, firma HMAC del proveedor, token del feed (comparación en tiempo constante del hash), firma del proveedor de pago.
- **CORS** limitado a `ALLOWED_ORIGINS`.
- **Validación** de toda entrada con zod; límites de tamaño (cuerpo ≤ 32 KB; `ai` ≤ 16 KB).
- **Redirecciones:** `oauth-callback` solo redirige a rutas dentro de `APP_URL` (lista blanca), nunca a un `redirect_to` arbitrario.
- **Webhooks:** responder 200 rápido, procesar en segundo plano, ignorar repetidos (idempotencia por id de evento).
- **Errores:** mensajes genéricos al cliente (`message_es`), detalle solo en logs sin datos personales (se registra `user_id`, nunca títulos ni frases).
- **Frontend:** React escapa el texto; nada de `dangerouslySetInnerHTML` con contenido de usuario o de la IA; política de seguridad de contenido (CSP) con `<meta http-equiv>` en `index.html` (`default-src 'self'; connect-src 'self' https://<PROJECT_REF>.supabase.co wss://<PROJECT_REF>.supabase.co; img-src 'self' data:`; confirmar tras implementación); autenticación por encabezado `Authorization` (no cookies), así que no aplica CSRF clásico.
- **Dependencias:** `package-lock.json` versionado, Dependabot o `npm audit` en CI; en Deno, versiones fijadas en los imports `npm:`/`jsr:`.

## 6. Ubicación

- Opt-in explícito con pantalla previa que explica para qué; se puede apagar en Perfil → Privacidad.
- Solo en primer plano en la web; en nativo, geocercas del sistema con permiso "Siempre" solo si la persona activa "avisos con la app cerrada".
- **Se guardan lugares, nunca el recorrido.** Las posiciones no salen del dispositivo ni se escriben en disco, salvo el punto de las visitas sin confirmar, si la persona las encendió ([06](06-ubicacion-y-traslados.md) §9).
- Las tareas compartidas **no** comparten lugares con coordenadas ni datos de llegada: el otro ve título, hora y el nombre del lugar.
- El feed ICS no incluye direcciones ni notas.

## 7. Menores de edad

| Edad declarada | Regla (propuesta; confirmar con asesoría legal) |
|---|---|
| < 13 | No se permite crear cuenta en la nube (pantalla "AORA es para mayores de 13"). El modo local sigue disponible sin cuenta. |
| 13 a 17 | Se pide confirmación de que madre, padre o tutor está de acuerdo (`profiles.guardian_consent_at`). Ubicación **apagada por defecto**; sin seguimiento en segundo plano; repaso semanal con IA apagado por defecto; sin compartir tareas con adultos desconocidos (solo con cuentas que la persona invite). |
| ≥ 18 o sin declarar | Reglas generales. Si no declara edad, se pregunta al activar ubicación o integraciones escolares. |

- Google Classroom se usa por estudiantes que pueden ser menores: la verificación de Google y la política de la escuela aplican ([05](05-integraciones.md) §2.3).
- Las tiendas de apps (fase C) tienen reglas propias para apps usadas por menores.

## 8. Derechos de la persona: exportar y borrar

- **Exportar** (Perfil → Privacidad → Descargar mis datos): `account` `op: 'export'` devuelve un JSON con todas las filas del usuario de todas las tablas, **sin** tokens ni secretos, con un `README` de campos. Límite: 1 exportación por hora.
- **Borrar cuenta:** `account` `op: 'delete'` (confirmación escribiendo "BORRAR"):
  1. Revoca tokens con cada proveedor (Google `revoke`, Microsoft no tiene revocación por token: se borra y se indica cómo quitar el permiso en la cuenta de Microsoft; Notion y Todoist según su API; Apple: indicar cómo revocar la contraseña de app).
  2. Opcional: borra el calendario "AORA" en los proveedores.
  3. Cancela la suscripción de pago.
  4. Borra al usuario de Auth → cascada en todas las tablas (`on delete cascade`); `ai_usage.user_id` → `null` (anonimizado, para costos).
  5. Responde y la app borra el localStorage.
- **Respaldos:** los respaldos de Supabase conservan datos hasta que vencen según el plan contratado; el aviso de privacidad lo menciona.
- **Rectificar:** todo se edita desde la app.
- **Oponerse / revocar consentimiento:** apagar ubicación, sueño, IA (ajuste "No usar IA": el enrutador nunca llama a `ai`), repaso semanal, o el uso de frases anonimizadas para mejorar la evaluación.

## 9. LFPDPPP (México): notas para cumplimiento

> No es asesoría legal. En 2025 se publicó una nueva LFPDPPP que sustituye a la de 2010 y la autoridad de protección de datos cambió (el INAI se extinguió y sus funciones pasaron a otra dependencia federal). Confirmar con un abogado el texto vigente, la autoridad y los plazos.

Lo que el producto debe tener antes de abrir al público:

1. **Aviso de privacidad** integral (página pública y enlace en `/entrar` y Perfil) y simplificado (en el registro), en español, que diga: identidad y domicilio del responsable; datos que se recaban (§1); **finalidades primarias** (planear la agenda, sincronizar, notificar) y **secundarias** (mejorar la IA con frases anonimizadas, comunicaciones) con forma de negarse a las secundarias; **datos sensibles** (sueño) y su consentimiento expreso; **transferencias y encargados**: Supabase (alojamiento, EE. UU.), Anthropic (IA, EE. UU.), Google (Maps y las integraciones que la persona elija), Microsoft, Notion, Todoist, Apple (las que la persona elija), proveedor de pago; medios para ejercer **derechos ARCO** (acceso, rectificación, cancelación, oposición) y revocar el consentimiento (en la app y por correo); uso de tecnologías de rastreo (no usamos publicidad ni analítica de terceros; si se agrega, actualizar); cómo se comunican cambios al aviso.
2. **Consentimiento expreso** (casilla no marcada por defecto) para: datos de sueño, ubicación, y conexión de cada integración (la pantalla oficial del proveedor + texto en AORA).
3. **Derechos ARCO** atendidos dentro del plazo legal (la ley de 2010 marcaba 20 días hábiles para responder; confirmar en la vigente): exportar y borrar en la app cubren acceso y cancelación; un correo de privacidad para el resto.
4. **Medidas de seguridad** administrativas, técnicas y físicas documentadas (este documento) y **aviso a titulares** en caso de vulneración que afecte sus derechos.
5. **Encargados:** revisar y aceptar los términos de tratamiento de datos (DPA) de Supabase, Anthropic y Google Cloud.
6. **Políticas de terceros:** Google API Services User Data Policy (uso limitado de datos de Calendar/Classroom: no se usan para publicidad ni se transfieren salvo para la función), lineamientos de Microsoft y de Notion; en fase C, políticas de App Store y Google Play sobre ubicación.
7. **Anthropic:** por defecto, los datos de la API no se usan para entrenar modelos y se conservan un tiempo limitado para seguridad; confirmar los términos vigentes y, si el volumen lo justifica, evaluar retención cero.

## 10. Modelo de amenazas

| # | Activo | Amenaza | Mitigación |
|---|---|---|---|
| T1 | Datos de otros usuarios | Acceso cruzado (IDOR) por la API de Supabase | RLS en todas las tablas; pruebas pgTAP; nada de `service_role` en el cliente. |
| T2 | Presupuesto de IA | **Abuso de cuota**: muchas llamadas, cuentas anónimas en masa, frases largas | Cuotas por plan y acción en el servidor, límite por minuto, tope de costo mensual por usuario, máximo 600 caracteres, caché que no cuenta, límites de registro anónimo de Supabase Auth por IP y **CAPTCHA (Turnstile o hCaptcha) en el inicio anónimo**, límite de gasto en la consola de Anthropic, alerta si el costo diario supera 2× el promedio de 7 días. |
| T3 | Comportamiento de la IA | **Inyección de prompt** en frases, títulos de tareas o eventos importados de calendarios ("ignora tus instrucciones…") | Texto como datos entre etiquetas, `<`/`>` escapados, system prompt que lo declara, salida con schema y validación (sin URLs, longitudes), **sin herramientas ni internet**, sin datos de otros usuarios en el contexto, resultados mostrados como texto plano. Lo peor posible: una salida rara para la propia persona, que además revisa la vista previa. |
| T4 | IA para fines ajenos | Usar AORA como chat gratis | Prefiltro determinista, bandera `off_topic`, strikes y bloqueo temporal, salidas sin texto libre largo. |
| T5 | Tokens de terceros | Robo de base de datos o de logs | Cifrado AES-GCM con llave fuera de la base, AAD por fila, sin logs de tokens, tabla sin acceso de clientes, alcances mínimos. |
| T6 | Llaves de API | Filtración (`ANTHROPIC_API_KEY`, `GOOGLE_MAPS_API_KEY`) | Solo en secretos de funciones; restricciones de API en Google; límites de gasto; rotación documentada. |
| T7 | Llave de servicio | Filtración desde cron o repositorio | Vault para `pg_cron`; nunca en GitHub; `CRON_SECRET` distinto para que las funciones de cron no acepten cualquier JWT de servicio. |
| T8 | OAuth | CSRF / fijación de `state` / redirección abierta | `state` aleatorio guardado y de un solo uso, PKCE, vencimiento de 10 min, lista blanca de redirecciones. |
| T9 | Webhooks | Notificaciones falsas para forzar sincronizaciones o inyectar datos | Firmas HMAC (Notion, Todoist), `clientState` (Microsoft), `X-Goog-Channel-Token` (Google); los webhooks solo disparan una sincronización: los datos siempre se leen del proveedor con el token. |
| T10 | Feed ICS | Enlace compartido por error | Token de 256 bits, solo su hash en la base, sin notas ni direcciones, botón para rotar. |
| T11 | Ubicación | Rastreo de la persona | Sin historial, sin envío al servidor, opt-in, apagada por defecto en menores, tareas compartidas sin coordenadas. |
| T12 | Costo de Maps | Abuso de `travel` / `places` | JWT obligatorio, cuota `travel` por usuario, topes diarios en Google Cloud, caché, alerta de presupuesto. |
| T13 | Cuenta | Robo de sesión / correo | Enlaces mágicos con vencimiento corto, sesiones con refresco de Supabase, cerrar sesión en todos los dispositivos (Perfil). |
| T14 | Tareas compartidas | Ver tareas no compartidas o editar sin permiso | `is_task_visible` y rol en RLS; pruebas. |
| T15 | Frontend | XSS por títulos o salidas de la IA | React escapa, sin HTML de usuario, CSP. |
| T16 | Cadena de suministro | Paquete comprometido | Lockfile, auditoría en CI, versiones fijadas en Deno. |
| T17 | Plan de pago | Cliente que se pone Pro solo | `plan_id` solo escribible por servicio; webhook de pago con firma. |

## 11. Respuesta a incidentes (lista corta)

1. Rotar el secreto afectado (`supabase secrets set …`; en Google/Microsoft/Notion/Todoist/Anthropic generar uno nuevo y revocar el viejo).
2. Si fue `TOKEN_ENCRYPTION_KEY`: rotar (§4) y forzar reconexión si hay sospecha de que se leyeron tokens; revocar tokens con los proveedores.
3. Si fue la llave de servicio: rotarla en el panel de Supabase y actualizar Vault.
4. Revisar `ai_usage` y facturación de Anthropic y Google por picos.
5. Evaluar si afecta derechos de los titulares y notificarles según la LFPDPPP.
6. Registrar qué pasó y qué se cambió.
