# AORA Task

> Tú dilo, AORA lo acomoda.

AORA Task es una app de gestión inteligente de tareas. Le mandas un audio o escribes lo que tienes que hacer con tus palabras, y la app lo interpreta, le busca un hueco real en tu semana (con traslados, sueño y máquinas que trabajan solas) y te avisa cuando un día ya no te cabe.

> **Dos modos.** Sin llaves configuradas corre en **modo local**: todo en el navegador, intérprete y motor deterministas, datos en `localStorage`. Con las variables de Supabase se activa el **modo nube**: cuentas, sincronización, IA (Claude Haiku 5.5, y Sonnet 5.5 solo si hace falta), Google Maps, calendarios conectados y notificaciones. La IA solo se llama cuando el intérprete local no entiende la frase.
>
> **Para ponerlo en marcha** con llaves reales sigue [docs/10-puesta-en-marcha.md](docs/10-puesta-en-marcha.md). Toda la documentación está en [docs/](docs/README.md); el estado del trabajo, en [docs/13-estado.md](docs/13-estado.md).

## Qué hace

- **Captura en lenguaje natural.** Una frase como *"Mañana tengo que entregar el reporte de Cálculo, el viernes voy al dentista a las tres y necesito estudiar para el examen del martes"* se convierte en tres tareas con día, hora, duración, categoría y prioridad.
- **Dictado por voz.** El modo de voz usa el micrófono con el reconocimiento de voz del navegador (Safari o Chrome). Si no hay permiso o el navegador no lo soporta, puedes usar la frase de demostración, que se escribe palabra por palabra sin micrófono.
- **Agendado automático.** Un motor voraz coloca cada tarea en el primer hueco libre antes de su fecha límite, respetando tu horario, tus bloques fijos y una holgura entre tareas. Cada decisión trae su explicación.
- **Anillo de carga.** Cada día muestra qué porcentaje de tu tiempo disponible ya está ocupado. Arriba de 100% el anillo cambia a ámbar.
- **Sugerencias de sobrecarga.** Si un día se pasa, la app propone tres arreglos con tus tareas reales: mover, recortar o eliminar.
- **Aviso anticipado.** Si en los próximos siete días hay uno que ya no te cabe, la pantalla Hoy te lo dice y te lleva a las sugerencias.
- **Vista semanal con arrastre.** Arrastra bloques a otro día u hora; los bloques fijos no se mueven. Con el teclado, `Alt` + flechas mueve el bloque 15 minutos o un día.
- **Inicio con botón de audio** grande, cuadro para escribir y el tablero de tu semana.
- **IA solo cuando hace falta.** El intérprete local da un nivel de confianza; si no entiende, llama a Claude Haiku 5.5 a través del servidor, con cuotas por plan, caché y bloqueo de temas ajenos.
- **Lugares y traslados.** Tus lugares (casa, escuela, gimnasio…), tiempo de traslado entre tareas en lugares distintos (Google Maps o reglas), medios de transporte con disponibilidad ("el coche está en el mecánico") y aviso de "sal ahora".
- **Tareas desatendidas.** Una impresión 3D de 8 horas solo te ocupa para arrancarla y recogerla; la máquina trabaja sola.
- **Recursos con horario**, sueño protegido y estado del sueño, preferencias de horario, repeticiones reales, subtareas y tareas compartidas.
- **Ubicación** (opcional): completar al llegar (preguntando o automático) y recordatorios al pasar cerca, al estar o en ruta.
- **Conexiones** con Google Calendar, Google Classroom, Outlook / Microsoft 365, Notion, Todoist y Apple Calendar (en modo nube).
- **App instalable** (PWA) con notificaciones.
- **Paleta de comandos** (`⌘K` / `Ctrl+K`) y atajos: `N` nueva tarea, `T` hoy, `W` semana.

La interfaz está en español de México, con tema oscuro y claro.

## Demo en línea

**https://tonyluno9.github.io/aoraapp/**

Se publica sola en GitHub Pages con cada push a `main` (ver `.github/workflows/deploy.yml`).

## Cómo correrlo

Requisitos: Node.js 18 o superior.

```bash
npm install && npm run dev
```

Abre la URL que imprime Vite (por defecto `http://localhost:5173`).

### Pruebas

```bash
npm test          # corre las pruebas una vez
npm run test:watch  # las vuelve a correr al guardar
npm run check     # tipos de TypeScript + pruebas
```

Las pruebas viven junto al código (`src/lib/*.test.ts`, `src/store/*.test.ts`) y cubren el intérprete, el motor de agendado, la carga diaria y las acciones del estado. Corren siempre en la zona horaria del centro de México para que las fechas no dependan de la máquina.

En GitHub, cada pull request corre tipos, pruebas y compilación (`.github/workflows/ci.yml`), y la publicación en Pages no sale si una prueba falla.

### Datos guardados

El estado vive en `localStorage` bajo la clave `aoraa-task`, con versión (`STORE_VERSION` en `src/store/useAppStore.ts`). Si cambias la forma de los datos, sube la versión y agrega el paso en `migratePersistedState`; sin migración, zustand descarta lo guardado.

| Comando           | Qué hace                                        |
| ----------------- | ----------------------------------------------- |
| `npm run dev`     | Servidor de desarrollo con recarga en caliente  |
| `npm run build`   | Revisa los tipos y genera la versión en `dist/` |
| `npm run preview` | Sirve localmente la versión compilada           |
| `npm run lint`    | Revisión de tipos con TypeScript                |

Para volver a los datos de ejemplo: **Perfil → Reiniciar datos**, o borra la clave `aoraa-task` de `localStorage`.

## Stack

- [Vite](https://vitejs.dev/) + [React 18](https://react.dev/)
- TypeScript en modo estricto (sin `any`)
- [Tailwind CSS 3](https://tailwindcss.com/) con tokens de diseño en `tailwind.config.js`
- [React Router 6](https://reactrouter.com/)
- [Zustand](https://zustand-demo.pmnd.rs/) persistido en `localStorage`
- [Framer Motion](https://www.framer.com/motion/) para animaciones (respeta `prefers-reduced-motion`)
- [date-fns](https://date-fns.org/) con locale `es`
- [lucide-react](https://lucide.dev/) para íconos

### Sistema de diseño

Ningún componente escribe colores hexadecimales. Todos salen de los tokens definidos en `tailwind.config.js`:

`ink` · `surface` · `elevated` · `line` · `text` · `muted` · `accent` · `accentDim` · `warn` · `warnDim` · `danger`

La tipografía es Host Grotesk en dos pesos (400 y 500); lo medido (porcentajes, horas, duraciones) va en Atkinson Hyperlegible Mono con la clase `measured`, con cinco tamaños: `title`, `subtitle`, `body`, `aux` y `micro`.

## Estructura

```
docs/                       Documentación: decisiones, casos de uso, arquitectura, IA, negocio…
public/                     Manifiesto de la PWA, service worker e íconos
src/
├── App.tsx                 Rutas de la app
├── components/             brand, calendar, capture, home, layout, task, ui
├── lib/
│   ├── parser.ts           Intérprete con nivel de confianza y datos de perfil
│   ├── scheduler.ts        Planeador: traslados, sueño, recursos, tareas desatendidas
│   ├── capacity.ts         Carga, sueño y saturación de la semana
│   ├── travel.ts           Traslados por reglas y medio de transporte
│   ├── recurrence.ts       Repeticiones
│   ├── ai/                 Enrutador "¿hace falta IA?", reglas y cliente de la función ai
│   ├── cloud/              Supabase opcional: sesión, repositorios, cola sin conexión
│   ├── location/           Llegada y recordatorios por lugar
│   └── notifications/      Avisos, "sal ahora" y Web Push
├── screens/                Una pantalla por ruta; settings/ para /ajustes/*
└── store/                  Estado persistido (versión 5, con migraciones)
supabase/
├── migrations/             Tablas, seguridad por filas, cuotas y cron
├── functions/              Edge Functions: ai, travel, places, oauth, sync-*, notify…
└── tests/                  pgTAP
```

### Rutas

| Ruta                  | Pantalla                                   |
| --------------------- | ------------------------------------------ |
| `/bienvenida`         | Introducción en tres pasos                 |
| `/entrar`             | Acceso simulado                            |
| `/configurar-horario` | Días, rango de horas y bloques fijos       |
| `/hoy` (y `/inicio`)  | Inicio: botón de audio y tablero de la semana |
| `/capturar`           | Abre la hoja de captura sobre Inicio       |
| `/semana`             | Semana con traslados, máquinas y sueño     |
| `/dia/:fecha`         | Un día completo                            |
| `/sobrecarga?dia=`    | Carga de un día y sugerencias para aliviarlo |
| `/pendientes`         | Tareas sin agendar y vencidas              |
| `/tarea/:id`          | Detalle y edición de una tarea             |
| `/repaso`             | Repaso de la semana con números            |
| `/conexiones`         | Calendarios y apps                         |
| `/planes`             | Planes Gratis, Pro y Estudiante            |
| `/ajustes/*`          | Perfil, sueño, horario, lugares, transporte, recursos, avisos, ubicación, plan, apariencia, cuenta (`/perfil` redirige aquí) |

## Estado del proyecto

Las nueve fases del prototipo están completas. Encima se construyó la versión con servidor, IA y conexiones descrita en [docs/](docs/README.md); el detalle de qué está hecho y qué falta está en [docs/13-estado.md](docs/13-estado.md).

### Accesibilidad

- Enlace "Saltar al contenido" y foco al contenido en cada cambio de pantalla; cada pantalla tiene su propio título de pestaña.
- Diálogos, hoja de captura y paleta con foco atrapado, cierre con `Esc` y foco de regreso al control que los abrió.
- La paleta de comandos se anuncia como lista de opciones, con la opción activa y el número de resultados.
- Tarjetas de tarea sin controles anidados: el título es el enlace al detalle y los botones de acción quedan aparte.
- Los anillos de carga anuncian su porcentaje; los decorativos quedan ocultos a lectores de pantalla.
- Bloques de la semana movibles con el teclado y deslizadores de horario que anuncian la hora, no minutos.
- Animaciones de Framer Motion reducidas cuando el sistema pide menos movimiento.
- Texto secundario y chips con contraste AA sobre todos los fondos.
