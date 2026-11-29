# 07 · Modelo de negocio

Fecha: 29 de noviembre de 2026. Fuente de verdad: [`00-decisiones.md`](00-decisiones.md). Investigación de competidores: [`investigacion-apps.md`](investigacion-apps.md).

Todas las cifras en pesos usan **19.66 MXN por dólar** (FIX de Banxico del 27/11/2026, [Banxico](https://www.banxico.org.mx/tipcamb/tipCamMIAction.do?idioma=sp)). Cada supuesto está marcado como **Supuesto**; cada dato externo lleva su fuente. Si algo no se pudo verificar, lo decimos.

---

## 1. Resumen para el dueño

**Precio propuesto de Pro**

| Plan | Precio (IVA incluido) | Equivale a |
| --- | --- | --- |
| Pro mensual | **$99 MXN al mes** | menos que Spotify (139) y que ChatGPT Go (129) |
| Pro anual | **$899 MXN al año** | $74.92 al mes, 24% menos que pagar 12 meses |
| Pro estudiante | **$59 MXN al mes o $539 MXN al año** | 40% menos, con credencial o correo escolar |
| Prueba | 14 días de Pro sin tarjeta | |

**Límites del plan Gratis** (todo lo que no usa IA es ilimitado):

| Qué | Límite en Gratis |
| --- | --- |
| Frases interpretadas con IA | **3 al día** (las que entiende la app sola no cuentan, y una frase solo cuenta si la IA sacó algo útil) |
| Reorganizaciones de la semana con IA | **2 por semana** (las reorganizaciones por reglas son ilimitadas) |
| Traslados calculados con Google Maps | **10 al mes**; después, regla de 15 a 20 minutos |
| Resumen del día | Ilimitado, hecho por la app con plantillas (sin IA) |

**Lo que cuesta cada usuario en IA**

- Usuario Gratis promedio: **2 centavos de dólar al mes** (0.41 pesos). El que usa todo su límite diario: 8 centavos (1.50 pesos). Meta elegida: **menos de 5 centavos en promedio y menos de 10 en el peor caso.** Se cumple.
- Usuario Pro promedio: **25 centavos de dólar al mes** (4.95 pesos) de IA; con Google Maps, unos 9.87 pesos.
- De cada $99 de Pro, después de IVA y comisiones, te quedan entre $60 y $82 según cómo pague la persona. **El margen sobre lo cobrado ronda 87%.**

**Cuándo se paga solo:** con gastos fijos de unos $1,145 pesos al mes y si 3 de cada 100 usuarios pagan Pro, se cubre a partir de unos **1,100 usuarios activos al mes** (unos 33 de Pro). En el escenario base de 12 meses, el negocio deja de perder en el mes 6 y recupera todo lo perdido en el mes 10.

**Cómo cobrar:** en la web, **Mercado Pago Suscripciones** (la comisión más baja que encontramos en pesos); en las apps de iPhone y Android, la compra dentro de la app es obligatoria. Stripe queda como segunda opción para tarjetas internacionales.

---

## 2. Para quién es y por qué lo pagaría

### 2.1 Personas

| Persona | Su semana | Lo que le duele | Lo que AORAA le da |
| --- | --- | --- | --- |
| **Valeria, 20, universitaria** | Clases en dos planteles, trabajo de medio tiempo, va en metro y camión | Entregas que se le juntan; calcular traslados; dormir poco | Dicta "el martes entrego el ensayo de Historia" y la app le aparta horas antes, con traslados en transporte público; el anillo le avisa cuando ya no le cabe |
| **Diego, 29, impresión 3D en casa** | Encargos de clientes, la impresora trabaja sola horas, entregas en distintos puntos | No estar en casa cuando acaba una impresión; prometer fechas que no cumple | Separa tiempo de máquina y tiempo suyo; lo planea en casa a las 17:00 para lanzar la siguiente; le dice si un encargo nuevo cabe antes del viernes |
| **Lupita, 34, enfermera por turnos** | Turnos que rotan, guardias, poco sueño | Planear con turnos cambiantes; protegerse el sueño | Protege sus horas de sueño como bloque intocable y le avisa si va sobresaturada |
| **Marco, 31, entrenador personal** | Clientes en varios gimnasios y casas, se mueve en moto | Traslados entre clientes; la moto en el taller | "La moto está en el taller" y la app recalcula todos sus traslados en otro medio |
| **Ana, 42, mamá que trabaja** | Oficina, escuela de los hijos, mandados | Olvidar mandados de paso; salir tarde | Recordatorio al pasar por la panadería; aviso de "sal ahora" |

**Supuesto:** el primer mercado es México, en español, con pago en pesos.

### 2.2 Propuesta de valor

> **Lo dices como lo dirías a un amigo y AORAA acomoda tu semana de verdad: con tus traslados, tu sueño y tu oficio. En pesos.**

Tres cosas que no encontramos juntas en ninguna app revisada (ver [`investigacion-apps.md`](investigacion-apps.md)):
1. Captura por voz de frases de la vida real, incluidas las de oficio (tiempo de máquina contra tiempo de la persona).
2. Traslados entre tus lugares según tu medio de transporte, que se recalculan cuando ese medio cambia.
3. Un anillo de carga que te dice antes que nadie si la semana ya no cabe, y cómo arreglarlo.

### 2.3 Cómo se posicionan los competidores

| Grupo | Ejemplos | Para quién | Precio | Hueco que deja |
| --- | --- | --- | --- | --- |
| Agendan solos (premium) | Motion, Reclaim, Morgen, Sunsama, Akiflow | Profesionales con muchas juntas | 10 a 34 USD al mes (200 a 670 MXN) | Caros en pesos; pensados para oficina; sin traslados |
| Listas de tareas | Todoist, TickTick, Things | Cualquiera que apunta pendientes | 4 a 7 USD al mes, o pago único | No acomodan la semana |
| Calendarios | Google Calendar, Apple, Fantastical | Eventos y juntas | Gratis o 7 USD al mes | No planean tareas; traslado limitado |
| **AORAA** | | **Estudiantes, oficios, turnos, gente que se mueve por la ciudad** | **99 MXN al mes** | |

Precios y fuentes de cada competidor en [`investigacion-apps.md`](investigacion-apps.md#3-ficha-por-app).

---

## 3. Planes

### 3.1 Qué incluye cada uno

| Función | Gratis | Pro |
| --- | --- | --- |
| Captura por texto y por voz con el intérprete de la app | Ilimitada | Ilimitada |
| Frases interpretadas con IA (difíciles, oficios, restricciones) | 3 al día | Uso justo: 60 al día |
| Preguntas ("¿me cabe el cine el jueves?") | Ilimitadas si las entiende la app; con IA cuentan como frase | Incluidas en las 60 |
| Acomodo automático, anillo de carga, sobrecarga y sugerencias | Ilimitado | Ilimitado |
| Reorganizar la semana por reglas ("todo a la mañana") | Ilimitado | Ilimitado |
| Reorganizar la semana con IA | 2 por semana | Uso justo: 10 al día |
| Resumen del día | Con plantillas, sin IA | Explicado por la IA |
| Lugares, recordatorios por lugar, completar al llegar | Ilimitado | Ilimitado |
| Traslados con Google Maps | 10 al mes; después, regla de 15 a 20 min | Uso justo: 150 al mes |
| "Sal ahora" con tráfico en tiempo real | Con traslado guardado y margen por hora pico | Hasta 1 al día con tráfico en tiempo real |
| Calendarios y apps conectadas | Todas | Todas |
| Sincronización entre dispositivos | Sí | Sí |
| Tareas compartidas | Sí | Sí |
| Estadísticas y repaso semanal | Números de la app | Números y explicación de la IA |

**Por qué conectar calendarios es gratis:** hoy la pantalla de Planes del prototipo pone los calendarios conectados solo en Pro. Proponemos lo contrario: conectar calendarios no gasta IA (principio 1 de `00-decisiones.md`), y mientras más datos tenga la app, mejor planea y más valor ve la persona antes de pagar. **Decisión pendiente del dueño.**

**Por qué la voz es gratis:** la voz es la acción principal. Si la app entiende la frase sola, no cuesta nada; solo cuenta cuando se usa la IA.

### 3.2 Reglas de conteo (para que sea justo)

- Una frase cuenta **solo si se llamó a la IA y devolvió al menos una tarea o una respuesta útil** (idea tomada del límite gratis de Todoist, ver [ayuda de Todoist](https://www.todoist.com/help/articles/dictate-to-add-tasks-with-ramble-P1Raq7vVF)).
- Las frases **fuera de tema** ("escríbeme un poema") **sí cuentan**, para desalentar a quien abusa.
- Las cuotas diarias se reinician a medianoche de la Ciudad de México; las semanales, el lunes.
- La app muestra siempre cuánto te queda (ver medidor en `09-diseno.md`).

### 3.3 Pro anual y estudiante

- **Anual, $899:** el descuento de 24% mejora el flujo de caja y baja la cancelación. Con el anual, tu ingreso neto al mes es menor (ver sección 5), pero cobras por adelantado.
- **Estudiante, $59 al mes o $539 al año:** 40% menos, como el descuento de estudiante de Akiflow; Morgen da 25% (ver [`investigacion-apps.md`](investigacion-apps.md)). Se verifica con correo escolar o foto de credencial, y se renueva cada año. **Supuesto:** muchas escuelas en México no tienen dominio de correo uniforme, por eso se acepta también la credencial.

---

## 4. Cuánto cuesta cada usuario

### 4.1 Precios de los servicios

| Servicio | Precio | Fuente |
| --- | --- | --- |
| Claude Haiku 5.5 | 0.10 USD por millón de tokens de entrada; 0.50 USD por millón de salida | `00-decisiones.md` |
| Claude Sonnet 5.5 | 2 USD y 10 USD por millón | `00-decisiones.md` |
| Google Maps, Compute Routes Essentials (sin tráfico) | 10,000 gratis al mes; luego 5 USD por mil | [Google Maps Platform](https://developers.google.com/maps/billing-and-pricing/pricing) |
| Google Maps, Compute Routes Pro (con tráfico en tiempo real) | 5,000 gratis al mes; luego 10 USD por mil | [Google Maps Platform](https://developers.google.com/maps/billing-and-pricing/pricing); [uso y cobro de Routes](https://developers.google.com/maps/documentation/routes/usage-and-billing) |
| Google Maps, Route Matrix | Mismo precio por elemento (orígenes × destinos) | [uso y cobro de Routes](https://developers.google.com/maps/documentation/routes/usage-and-billing) |
| Autocompletar lugares (Places API) | 10,000 gratis al mes; luego 2.83 USD por mil | [Google Maps Platform](https://developers.google.com/maps/billing-and-pricing/pricing) |
| Supabase Pro | Desde 25 USD al mes: 100,000 usuarios activos, 8 GB de disco, 2 millones de invocaciones de funciones, 10 USD de cómputo incluidos | [Supabase](https://supabase.com/pricing) |
| Supabase Free | 0 USD, 50,000 usuarios activos, 500 MB; **se pausa tras 1 semana sin actividad** | [Supabase](https://supabase.com/pricing) |
| Notificaciones (Firebase Cloud Messaging) | Sin costo | [Firebase](https://firebase.google.com/products/cloud-messaging/) |
| Apple Developer Program | 99 USD al año | [Apple](https://developer.apple.com/programs/whats-included/) |
| Google Play, registro | 25 USD una sola vez (fuentes secundarias) | [Capawesome](https://capawesome.io/blog/how-to-create-apple-developer-and-google-play-accounts/) |

**Supuesto:** el texto de la voz lo produce el reconocimiento del navegador o del teléfono, sin costo por uso para nosotros. Si algún día se usa un servicio de transcripción en la nube, hay que sumarlo.

**Supuesto:** con Supabase Free el proyecto se pausa si nadie lo usa en una semana, así que para producción se cuenta Supabase Pro desde el día uno.

### 4.2 Costo por llamada a la IA

Presupuesto de tokens por llamada (los primeros tres los dio el equipo; el de preguntas es **Supuesto**):

| Llamada | Modelo | Entrada | Salida | Costo |
| --- | --- | --- | --- | --- |
| Interpretar una frase | Haiku | 1,500 | 300 | $0.00030 |
| Interpretar una frase (si escala) | Sonnet | 1,500 | 300 | $0.00600 |
| Resumen del día | Haiku | 2,500 | 400 | $0.00045 |
| Reorganizar la semana | Haiku | 4,000 | 1,200 | $0.00100 |
| Reorganizar la semana (si escala) | Sonnet | 4,000 | 1,200 | $0.02000 |
| Pregunta con consulta al motor (2 vueltas) | Haiku | 2,000 + 2,300 | 200 + 150 | $0.00061 |

**Supuestos de escalamiento a Sonnet** (hay que medirlos con uso real, como pide `00-decisiones.md`):
- Frases: **2%** escalan. Costo esperado por frase: 0.00030 + 2% × 0.006 = **$0.00042**.
- Reorganizaciones: **10%** escalan. Costo esperado: 0.001 + 10% × 0.02 = **$0.0030**. (Cuando escala, ya se pagó el intento con Haiku; por eso se suma.)

**Supuesto de sobrecosto: 20%** extra para reintentos, respuestas mal formadas y validaciones.

**No contamos** el ahorro de la caché de prompts de Anthropic, que bajaría el costo de entrada; es un colchón a favor.

### 4.3 Perfiles de uso y costo de IA al mes

**Supuesto:** mezcla de usuarios Gratis: 60% ligeros, 30% medios, 10% al tope. Mezcla Pro: 40% ligeros, 45% medios, 15% intensos.

| Perfil | Frases con IA | Reorganizaciones con IA | Resúmenes con IA | Preguntas con IA | Costo IA (USD) | Costo IA (MXN) |
| --- | --- | --- | --- | --- | --- | --- |
| Gratis ligero | 8 | 1 | 0 | 0 | $0.0076 | $0.15 |
| Gratis medio | 30 | 4 | 0 | 0 | $0.0295 | $0.58 |
| Gratis al tope (3 al día y 2 por semana) | 90 | 8.7 | 0 | 0 | $0.0765 | $1.50 |
| **Gratis promedio** | | | | | **$0.0211** | **$0.41** |
| Pro ligero | 90 | 8 | 20 | 10 | $0.0922 | $1.81 |
| Pro medio | 240 | 20 | 30 | 40 | $0.2382 | $4.68 |
| Pro intenso | 750 | 60 | 30 | 150 | $0.7191 | $14.14 |
| **Pro promedio** | | | | | **$0.2519** | **$4.95** |
| Pro en el techo de uso justo (60 al día y 10 al día) | 1,800 | 300 | 30 | 0 | $2.0034 | $39.39 |

**Meta del plan Gratis:** costo de IA **menor a 0.05 USD al mes en promedio y menor a 0.10 USD en el peor caso**. Resultado: 0.021 y 0.077. Se cumple.

**Sensibilidad:** si las reorganizaciones escalan a Sonnet el 30% de las veces en vez del 10%, el Gratis promedio sube a unos 0.034 USD y el Pro promedio a unos 0.35 USD. El peor caso Gratis subiría a 0.118 USD; por eso en Gratis se limita a **2 escalamientos a Sonnet al mes** (con ese tope el peor caso queda en unos 0.10 USD).

### 4.4 Google Maps por usuario

**Supuestos:** la mitad de los usuarios Gratis guarda lugares y usa en promedio 5 de sus 10 traslados calculados al mes; un Pro usa 30 traslados y 10 "sal ahora" con tráfico al mes.

| Perfil | Llamadas al mes | Costo si ya se pasó la cuota gratis de Google |
| --- | --- | --- |
| Gratis promedio | 5 sin tráfico | $0.025 USD (0.49 MXN) |
| Pro promedio | 30 sin tráfico + 10 con tráfico | $0.25 USD (4.92 MXN) |
| Pro en el techo (150 + 30) | | $1.05 USD (20.64 MXN) |

Mientras el total de todos los usuarios quede debajo de 10,000 llamadas sin tráfico y 5,000 con tráfico al mes, **Google no cobra**.

**Ojo con la caché:** la página de políticas de la Routes API solo permite guardar latitud y longitud hasta 30 días y los identificadores de lugar sin límite; **no encontramos permiso explícito para guardar duraciones** ([políticas de Routes API](https://developers.google.com/maps/documentation/routes/policies)). Por eso el modelo cuenta una llamada por traslado, sin caché de duraciones. Si una revisión legal confirma que se pueden guardar, el costo baja.

### 4.5 Costo total por usuario al mes (a escala, ya sin cuotas gratis)

| | IA | Maps | Total USD | Total MXN |
| --- | --- | --- | --- | --- |
| Gratis promedio | $0.021 | $0.025 | $0.046 | $0.91 |
| Pro promedio | $0.252 | $0.250 | $0.502 | $9.87 |
| Pro en el techo | $2.003 | $1.050 | $3.053 | $60.03 |

Supabase y las cuentas de desarrollador se cuentan como gastos fijos (sección 7).

---

## 5. Cuánto te queda de cada pago

**IVA:** el precio que ve la persona incluye 16% de IVA, que se le paga al SAT. Desde 2020 las plataformas digitales extranjeras también lo cobran en México ([SAT](https://www.sat.gob.mx/minisitio/PlataformasTecnologicas/PlataformasTecnologicas_ServiciosDigitales/documentos/DisposicionesFiscales_sobre_plataformastecnologicas.pdf); [Siempre al Día](https://siemprealdia.co/mexico/fiscal/regimen-tributario-para-la-economia-digital/)). $99 con IVA = **$85.34 sin IVA**.

**Comisiones** (verificadas en las páginas de cada proveedor):

| Canal | Comisión | Fuente |
| --- | --- | --- |
| Mercado Pago Suscripciones | 3.19% + IVA con dinero al instante; 2.89% + IVA a 10 días; sin cargo fijo según la página | [Mercado Pago](https://www.mercadopago.com.mx/herramientas-para-vender/suscripciones) |
| Stripe México | 3.6% + $3 MXN por cobro con tarjeta nacional; +0.5% tarjeta internacional; +2% si hay conversión de moneda; Stripe Billing 0.7%; todo sin IVA | [Stripe](https://stripe.com/en-mx/pricing) |
| App Store | 15% en suscripciones si estás en el Small Business Program (menos de 1 millón de dólares al año); si no, 30% el primer año y 15% después. Apple calcula tu parte sobre el precio sin impuestos | [Apple](https://developer.apple.com/app-store/small-business-program/); [RevenueCat](https://www.revenuecat.com/blog/engineering/app-store-fees); [MacRumors](https://www.macrumors.com/2020/09/01/apple-raising-app-store-prices-tax-changes) |
| Google Play | 15% en suscripciones desde el primer día | [Android Developers Blog](https://android-developers.googleblog.com/2021/10/evolving-business-model.html) |
| Paddle (revendedor que maneja impuestos) | 5% + 0.50 USD por cobro | [Paddle](https://www.paddle.com/pricing) |

**Ingreso neto por usuario Pro al mes** (después de IVA y comisión; se suma IVA a las comisiones de Stripe y Mercado Pago):

| Canal | Precio | Comisión | Neto al mes | Neto USD |
| --- | --- | --- | --- | --- |
| Mercado Pago, mensual | $99 | $3.66 | **$81.68** | $4.15 |
| Stripe, mensual | $99 | $8.42 | $76.93 | $3.91 |
| App Store / Google Play al 15%, mensual | $99 | 15% del precio sin IVA | $72.54 | $3.69 |
| App Store al 30% (primer año sin programa), mensual | $99 | 30% del precio sin IVA | $59.74 | $3.04 |
| Paddle, mensual | $99 | ~$14.7 | ~$70.6 (sin IVA aparte: Paddle lo maneja) | ~$3.59 |
| Mercado Pago, anual ($899) | $899 al año | $33.27 | $61.81 | $3.14 |
| Stripe, anual | $899 al año | $48.32 | $60.56 | $3.08 |
| Tienda al 15%, anual | $899 al año | | $54.90 | $2.79 |
| Estudiante mensual, Mercado Pago ($59) | $59 | $2.18 | $48.68 | $2.48 |
| Estudiante anual, Mercado Pago ($539) | $539 al año | | $37.06 | $1.89 |

**Supuesto de mezcla de cobro:** 50% Mercado Pago mensual, 25% Mercado Pago anual y 25% tiendas al 15% mensual. **Neto promedio: $74.43 MXN (3.79 USD) por usuario Pro al mes.**

**No incluido:** ISR (impuesto sobre la renta) de quien venda, contracargos, ni el sueldo de quien desarrolla. Cómo se maneja el IVA depende de quién vende (persona física o empresa, con o sin RFC) y del canal; **consúltalo con un contador antes de cobrar**.

---

## 6. Margen por perfil

Ingreso neto menos costo (IA + Maps), por usuario Pro al mes, a $99:

| Perfil | Costo | Margen con Mercado Pago | Margen con Stripe | Margen en tienda al 30% |
| --- | --- | --- | --- | --- |
| Pro ligero | $6.73 | $74.95 | $70.20 | $53.01 |
| Pro medio | $9.60 | $72.08 | $67.33 | $50.14 |
| Pro intenso | $19.05 | $62.63 | $57.88 | $40.69 |
| Pro en el techo de uso justo | $60.03 | $21.65 | $16.90 | -$0.29 |
| **Pro promedio con la mezcla de cobro** | **$9.87** | | | **$64.56 (87% del neto)** |

El techo de uso justo está puesto justo para que **ni el peor usuario Pro haga perder dinero** salvo en el canal más caro, y ahí queda en cero.

---

## 7. Por qué $99 y no $79

El prototipo hoy muestra $79. Comparamos las dos opciones con los mismos supuestos:

| | $79 al mes / $699 al año | **$99 al mes / $899 al año** |
| --- | --- | --- |
| Neto promedio por Pro | $59.08 | **$74.43** |
| Margen por Pro promedio | $49.21 | **$64.56** |
| Punto de equilibrio con 3% que paga | ~1,900 usuarios activos | **~1,100 usuarios activos** |
| Punto de equilibrio con 1.5% que paga | No se alcanza: cada usuario gratis cuesta más de lo que deja | ~15,100 usuarios activos |
| Resultado acumulado en el mes 12 (escenario base) | +$1,335 | **+$7,553** |

Razones para $99:
1. **Aguanta lo que no sabemos todavía:** la tasa real de escalamiento a Sonnet, si la caché de Maps está permitida, y el 30% de Apple el primer año.
2. **Sigue siendo barato en México:** menos que Spotify Individual (139 MXN, [SDP Noticias](https://www.sdpnoticias.com/tecnologia/cuanto-cuesta-spotify-en-mexico-precios-de-cada-plan-actualizados/)) y que ChatGPT Go (129 MXN, [GEO Toolbox](https://geotoolbox.ai/es/blog/precio-chatgpt)); y muy por debajo de los que agendan solos: Sunsama 22 USD (~433 MXN), Akiflow 34 USD (~668 MXN), Morgen 30 USD (~590 MXN) al mes.
3. **"Menos de 100 pesos"** se entiende rápido.
4. Con **estudiante a $59**, el segmento más sensible al precio no se queda fuera.

**Riesgo:** a $99 puede convertir un poco menos que a $79. Recomendamos probar: lanzar a $99 con precio de lanzamiento de $79 los primeros 3 meses para quien se suscriba en ese tiempo, y medir.

---

## 8. Punto de equilibrio y escenario de 12 meses

### 8.1 Gastos fijos al mes

| Concepto | USD | MXN | Nota |
| --- | --- | --- | --- |
| Supabase Pro | 25.00 | 491.50 | [Supabase](https://supabase.com/pricing) |
| Apple Developer (99 al año / 12) | 8.25 | 162.20 | [Apple](https://developer.apple.com/programs/whats-included/) |
| Otros: dominio, correo de la app, monitoreo | 25.00 | 491.50 | **Supuesto**, no verificado |
| **Total** | **58.25** | **1,145** | Google Play: 25 USD una sola vez, fuera del mes |

### 8.2 Punto de equilibrio

Ganancia por usuario activo = (porcentaje que paga × margen por Pro) − (porcentaje gratis × costo por gratis). Con costos a escala (ya sin cuotas gratis de Google):

| % que paga Pro | Ganancia por usuario activo al mes | Usuarios activos para cubrir $1,145 | Usuarios Pro |
| --- | --- | --- | --- |
| 1.5% (pesimista) | $0.08 | ~15,100 | ~227 |
| **3% (base)** | **$1.06** | **~1,100** | **~33** |
| 5% (optimista) | $2.37 | ~480 | ~24 |

**De dónde salen estos porcentajes:** en productos freemium de autoservicio, de 3 a 5% se considera bueno y de 6 a 8% excelente ([Lenny's Newsletter](https://www.lennysnewsletter.com/p/what-is-a-good-free-to-paid-conversion)); un estudio de First Page Sage con más de 80 empresas de software da 3.7% en promedio ([Userpilot](https://userpilot.com/blog/freemium-saas/)); y las apps para consumidores suelen quedar más abajo ([CrazyEgg](https://www.crazyegg.com/blog/free-to-paid-conversion-rate/)). **No encontramos un dato específico de apps de productividad.**

### 8.3 Escenario de 12 meses (a $99)

**Supuestos:** el crecimiento de usuarios activos es un ejemplo, no un pronóstico. Paga Pro el 1% en los meses 1 y 2, el 2% en los meses 3 a 5 y el 3% desde el mes 6. Mezcla de cobro de la sección 5. Google Maps cobra solo lo que pasa de su cuota gratis.

| Mes | Usuarios activos | Pro | Ingreso neto | Costo IA | Costo Maps | Fijos | Resultado del mes | Acumulado |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| 1 | 100 | 1 | $74 | $46 | $0 | $1,145 | -$1,117 | -$1,117 |
| 2 | 200 | 2 | $149 | $92 | $0 | $1,145 | -$1,088 | -$2,205 |
| 3 | 350 | 7 | $521 | $177 | $0 | $1,145 | -$801 | -$3,006 |
| 4 | 500 | 10 | $744 | $253 | $0 | $1,145 | -$654 | -$3,660 |
| 5 | 700 | 14 | $1,042 | $354 | $0 | $1,145 | -$457 | -$4,117 |
| 6 | 900 | 27 | $2,010 | $496 | $0 | $1,145 | +$369 | -$3,749 |
| 7 | 1,150 | 35 | $2,605 | $636 | $0 | $1,145 | +$824 | -$2,925 |
| 8 | 1,400 | 42 | $3,126 | $771 | $0 | $1,145 | +$1,210 | -$1,715 |
| 9 | 1,700 | 51 | $3,796 | $937 | $0 | $1,145 | +$1,714 | -$1 |
| 10 | 2,000 | 60 | $4,466 | $1,102 | $147 | $1,145 | +$2,071 | +$2,070 |
| 11 | 2,400 | 72 | $5,359 | $1,322 | $374 | $1,145 | +$2,518 | +$4,588 |
| 12 | 2,800 | 84 | $6,252 | $1,543 | $600 | $1,145 | +$2,965 | +$7,553 |

Cifras en pesos. En el mes 12, con 2,800 usuarios: si paga el 1.5% (42 Pro), el mes queda en **+$132**; si paga el 5% (140 Pro), en **+$6,741**.

**Lectura:** a esta escala el negocio cubre sus costos, pero **no paga un sueldo**. Para eso hacen falta decenas de miles de usuarios. El costo de IA, que era la preocupación principal, es la parte chica; los gastos fijos pesan más al inicio.

---

## 9. Protección contra abuso (y por qué protege el dinero)

| Capa | Qué hace | Qué costo evita |
| --- | --- | --- |
| 1. Intérprete local primero | Si la app entiende la frase sola, no llama a nadie | La mayoría de las llamadas |
| 2. Cuotas en el servidor | Antes de llamar a la IA, una función de Supabase revisa la cuota del usuario (por día, por semana y por mes) en la base de datos; la app no puede saltársela | Usuarios que modifiquen la app |
| 3. Límite por minuto | Máximo de llamadas a la IA por minuto por usuario: 4 sin cuenta, 6 en Gratis y 12 en Pro (`plan_quotas`), y 1 reorganización en curso a la vez | Scripts y ráfagas |
| 4. Tope de longitud | Máximo 600 caracteres por frase; tope de salida de 300, 400 y 1,200 tokens según la llamada | Mensajes gigantes que inflan la entrada y la salida |
| 5. Temas ajenos | Reglas locales que detectan peticiones fuera de agenda (poemas, tareas escolares que no son planear, código); se rechazan sin llamar a la IA, y si llegan a la IA, la respuesta es un "fuera de tema" de pocos tokens. Cuentan contra la cuota | Usar AORAA como chat gratis |
| 6. Tope de escalamiento a Sonnet | Gratis: 2 al mes. Pro: 3 al día y 30 al mes; después todo se queda en Haiku | El modelo caro, que cuesta 20 veces más |
| 7. Freno global de gasto | Si el gasto del día pasa de 3 veces el promedio de los últimos 7 días, la IA se apaga para todos y la app sigue en modo local con un aviso | Un ataque o un error de código |
| 8. Cuentas falsas | La IA solo se activa con correo verificado; límite blando de cuentas nuevas por dispositivo y dirección IP | Multiplicar cuentas para multiplicar cuotas |

**Cuánto puede costar, como máximo, alguien que abusa:**
- Un usuario Gratis: 0.10 USD al mes en IA (unos 2 pesos), por mucho que lo intente.
- Un usuario Pro: unos 3.05 USD al mes entre IA y Maps (60 pesos), menos de lo que paga.
- Mil cuentas falsas Gratis al tope: unos 100 USD al mes, y la capa 8 lo frena antes.

---

## 10. Cómo cobrar: recomendación

| Proveedor | Ventajas | Desventajas | Comisión sobre $99 |
| --- | --- | --- | --- |
| **Mercado Pago Suscripciones** | La más barata a este precio; la gente en México ya lo usa; acepta tarjeta, saldo y otros medios ([documentación](https://www.mercadopago.com.mx/developers/es/docs/subscriptions)) | API menos flexible que Stripe; pensado para México y Latinoamérica | **$3.66** |
| Stripe | La mejor API para suscripciones; portal del cliente; sirve fuera de México | Más cara por el cargo fijo de $3 y el 0.7% de Billing | $8.42 |
| Paddle | Maneja impuestos en todo el mundo | 5% + 0.50 USD: muy caro para un precio bajo | ~$14.7 |
| App Store / Google Play | Obligatorio para vender suscripciones digitales dentro de las apps nativas ([lineamientos de Apple, 3.1.1](https://developer.apple.com/app-store/review/guidelines/#in-app-purchase)); pago en un toque | 15 a 30% | $12.80 a $25.60 |

**Recomendación:**
1. **Web y PWA (lanzamiento):** Mercado Pago Suscripciones, en pesos.
2. **Apps nativas (cuando salgan con Capacitor):** compras dentro de la app de Apple y Google. Inscribirse al Small Business Program de Apple para pagar 15% y no 30%.
3. **Stripe:** solo si se vende fuera de México o se necesitan funciones de cobro que Mercado Pago no tenga.
4. **Mismo precio en todos lados** y un solo lugar donde vive "quién es Pro" (la tabla de suscripciones en Supabase), sin importar por dónde pagó.

---

## 11. Qué hay que medir en cuanto haya usuarios

1. Porcentaje de frases que la app entiende sola (meta: 85% o más).
2. Porcentaje real de escalamiento a Sonnet en frases y en reorganizaciones.
3. Tokens reales por llamada contra el presupuesto de la sección 4.2.
4. Cuántos usuarios Gratis llegan al tope de 3 frases al día (si son muchos, el límite convierte; si son muy pocos, se puede subir).
5. Llamadas a Google Maps por usuario.
6. Porcentaje que pasa a Pro y cancelación mensual (no tenemos dato propio; **Supuesto** en todo este documento).

---

## 12. Detalles técnicos

### 12.1 Fórmulas

```
costo_llamada = tokens_entrada × precio_entrada + tokens_salida × precio_salida
costo_frase_esperado = haiku + p_escala_frase × sonnet          (p = 2%)
costo_reorg_esperado = haiku + p_escala_reorg × sonnet          (p = 10%)
costo_ia_mes = (frases × costo_frase + reorgs × costo_reorg
                + resúmenes × 0.00045 + preguntas × 0.000605) × 1.2
neto_mp      = precio / 1.16 − precio × 0.0319 × 1.16
neto_stripe  = precio / 1.16 − ((precio × 0.036 + 3) + precio × 0.007) × 1.16
neto_tienda  = precio / 1.16 × (1 − comisión)
```

### 12.2 Cuotas que hay que implementar (valores exactos)

| Clave | Gratis | Pro |
| --- | --- | --- |
| `ai_phrases_per_day` | 3 | 60 |
| `ai_replans_per_week` | 2 | 70 (10 al día) |
| `ai_replans_per_day` | — | 10 |
| `sonnet_escalations_per_month` | 2 | 30 |
| `ai_calls_per_minute` | 6 | 6 |
| `max_input_chars` | 600 | 600 |
| `maps_routes_per_month` | 10 | 150 |
| `maps_traffic_per_day` | 0 | 1 |
| `ai_day_summary` | false | true |

Zona horaria para reiniciar las cuotas: `America/Mexico_City`.

### 12.3 Pendientes de verificar

- Precio exacto y vigente de la transcripción si se usa un servicio en la nube (no se usa en este plan).
- Si los términos de Google Maps permiten guardar duraciones de traslado.
- La comisión de Mercado Pago por suscripción en tu cuenta (la página pública dice 3.19% + IVA; puede variar por cuenta).
- Tratamiento fiscal exacto (persona física o moral, RFC, facturación): con un contador.
