# Documentación de AORA Task

**En pocas palabras:** aquí está todo lo que hay que saber para convertir el prototipo de AORA (que hoy vive solo en el navegador) en una app real con cuentas, IA barata, conexiones a calendarios, lugares y traslados, y notificaciones. El documento `00` manda sobre todos los demás. Los documentos se leen en orden, pero cada uno se entiende solo.

| # | Documento | De qué trata |
|---|---|---|
| 00 | [Decisiones y requisitos](00-decisiones.md) | Lo que pidió el dueño del producto. **Fuente de verdad.** |
| 01 | [Visión y requerimientos](01-vision-y-requerimientos.md) | Problema, personas, alcance, requerimientos funcionales (RF) y no funcionales (RNF), lo que queda fuera. |
| 02 | [Casos de uso](02-casos-de-uso.md) | Diagramas de actores y 43 casos de uso con flujo, alternativas y si usan IA. |
| 03 | [Arquitectura](03-arquitectura.md) | Componentes, despliegue, modo local vs. nube, modelo de datos, seguridad por filas, máquina de estados, diagramas de secuencia y estructura de carpetas. |
| 04 | [Inteligencia artificial](04-ia.md) | El enrutador "¿hace falta IA?", cada acción con su esquema, presupuesto de tokens, prompts, antiabuso, cuotas, costos y plan de evaluación. |
| 05 | [Integraciones](05-integraciones.md) | Google Calendar, Classroom, Outlook, Notion, Todoist, Apple, Google Tasks / To Do, Google Maps y Web Push: permisos, consolas, sincronización y conflictos. |
| 06 | [Ubicación y traslados](06-ubicacion-y-traslados.md) | Lugares, matriz de distancias, reglas de traslado, transporte, cambios al motor, detección de llegada y recordatorios por lugar. |
| 07 | [Modelo de negocio](07-modelo-de-negocio.md) | Planes, precio de Pro en pesos, costo por usuario y límites del plan Gratis. *(Lo escribe otro agente.)* |
| 08 | [Seguridad y privacidad](08-seguridad-y-privacidad.md) | Inventario de datos, RLS, secretos, cifrado de tokens, ubicación, menores, exportar y borrar, LFPDPPP y modelo de amenazas. |
| 09 | [Diseño](09-diseno.md) | Identidad visual, tema claro, pantalla principal y patrones tomados de apps reconocidas. *(Lo escribe otro agente.)* |
| 10 | [Puesta en marcha](10-puesta-en-marcha.md) | Lista paso a paso para crear Supabase, conseguir cada llave y desplegar. |
| 11 | [Pruebas](11-pruebas.md) | Estrategia de pruebas: unitarias, enrutador, cuotas, motor, funciones, manuales y evaluación de IA. |
| 12 | [Hoja de ruta](12-hoja-de-ruta.md) | Fases A a D: qué se construye esta noche y qué espera llaves. |
| 13 | [Estado del trabajo](13-estado.md) | **Léelo primero:** qué quedó hecho, qué se probó, qué falta y tus decisiones pendientes. |
| 14 | [Qué falta y manual](14-manual-de-pendientes.md) | Lista de todo lo que falta (tú, código, pruebas) y el manual paso a paso para completarlo. |
| 15 | [La voz de AORA](15-voz.md) | La voz elegida, cómo suena natural (tonos, risas, respiraciones), las tres capas y dónde habla. |
| 20 | [Un solo chat con Aura](20-chat.md) | La pantalla principal: cómo se atiende un mensaje, herramientas, deshacer, confirmaciones y mensajes por su cuenta. |
| — | [Investigación de apps](investigacion-apps.md) | Cómo están hechas las apps de tareas y calendario reconocidas y qué tomamos. *(Lo escribe otro agente.)* |

## Convenciones

- **Idioma:** español de México, de tú.
- **Diagramas:** Mermaid (se ven en GitHub y en VS Code con la extensión de Mermaid).
- **Identificadores:** `RF-xx` requerimiento funcional, `RNF-xx` no funcional, `CU-xx` caso de uso.
- **"(confirmar tras implementación)"** marca nombres de variables, rutas o funciones que el equipo puede renombrar al programar. Si cambian, actualiza el documento en el mismo commit.
- **Modelos de IA:** `claude-haiku-5-5` por defecto, `claude-sonnet-5-5` solo al escalar. Precios en `00-decisiones.md`.
