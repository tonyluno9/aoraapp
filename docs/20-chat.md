# 20 · Un solo chat con Aura

La pantalla principal (`/hoy`) es una plática. Le pides con tus palabras y Aura arma tareas, horario, metas, lugares y rutina; lo que cambió sale como tarjeta con **Deshacer** y **Ver**.

## 1. Etapas

1. El chat como pantalla principal, con historial, tarjetas y preguntas adentro.
2. Aura con herramientas: consulta la agenda, actúa, ve cómo quedó y corrige.
3. Aura empieza la plática: tu día, mañana si no cabe todo y «¿hiciste…?».

## 2. Navegación

- Tres secciones: **Chat**, **Calendario** y **Tú**. En el teléfono, fuera del chat, el aro queda en la barra.
- El tablero de antes vive en `/resumen`. Pendientes, Metas y Repaso se abren desde el chat, desde Tú o pidiéndoselos a Aura.
- En el chat, contestar no te cambia de pantalla: deja un «Ver». Solo «abre mi semana» y parecidos navegan.

## 3. Cómo se atiende un mensaje

1. **Al instante y sin IA:** abrir pantallas, colores, deshacer, cancelar y contestar una pregunta que Aura ya hizo. También los presets (docs/19), si el mensaje es corto; uno largo lo entiende Aura completo.
2. **Aura con herramientas** (`src/lib/chat/agent.ts` y la función `chat`): recibe la hora, 7 días de agenda con sus huecos, pendientes, rutina, metas, lugares, lo que sabe de ti y la plática reciente.
3. **Respaldo:** si la función no contesta al empezar, sigue la ruta anterior (función `ai`) y, sin IA, las reglas. Si falla a medias no se repite por otra vía: se dice que revises.

El modelo solo ve ids cortos (`t1`, `m1`), válidos en ese mensaje. Los ids reales no salen del dispositivo.

## 4. Herramientas

Se declaran en `supabase/functions/_shared/prompts/chat.ts` y se hacen en `src/lib/chat/tools.ts`; una prueba revisa que sean las mismas. Cada dato se valida antes de tocar algo: si una tarea de la lista viene mal, no se crea ninguna y el modelo recibe el motivo.

Lo que se repite se cambia por día (`este_dia`) o completo (`toda_la_serie`).

## 5. Seguridad de los cambios

- **Se pregunta antes** de borrar más de 3 tareas, mover un día con más de 3, borrar una meta o quitar varios bloques de la rutina.
- **Deshacer** regresa todo lo de ese mensaje y respeta lo que hiciste después. Solo lo ofrece lo último que se hizo.
- Lo que viene de un calendario conectado no se mueve ni se borra.

## 6. Aura empieza la plática

`src/lib/chat/proactive.ts`, sin IA y sin gastar mensajes:

- Cómo viene tu día, una vez, antes de las 17:00.
- Desde las 18:00, si mañana no cabe todo.
- «¿Hiciste…?» de lo que terminó hace 10 minutos o más. Máximo dos abiertas y un tope por día según el nivel de avisos (2, 4 u 8).

Con los avisos apagados o en tus horas de sueño no dice nada. Los choques los sigue mostrando «Aura propone», cuando la plática está en pausa.

## 7. Costo y límites

- Un mensaje consume **un** uso de la bolsa `aura`, aunque dé varios pasos (máximo 6). Los pasos siguientes llevan un permiso firmado que vence.
- Todos los pasos cuentan para el tope de costo por usuario.
- **Falta medir** el costo real por mensaje antes de ajustar los límites de los planes.

## 8. Historial

Vive en el dispositivo (200 mensajes). Se borra al cerrar sesión o en Ajustes → Lo que Aura sabe de ti. Todavía **no** se sincroniza entre dispositivos.

## 9. Publicar

1. Desplegar las funciones `chat` (nueva) y `maintenance` (respeta los días que quitaste de una serie).
2. Publicar la app. Si la app sale antes que `chat`, usa el respaldo.
