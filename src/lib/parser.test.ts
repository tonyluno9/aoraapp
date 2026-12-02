import { describe, expect, it } from 'vitest'
import { parsePhrase } from './parser'
import { DEMO_DICTATION } from './fakeAI'

// Viernes 20 de noviembre de 2026, 10:00, hora del centro de México.
const NOW = new Date(2026, 10, 20, 10, 0)

function local(iso: string | null) {
  if (!iso) return null
  const date = new Date(iso)
  return {
    day: date.getDate(),
    month: date.getMonth() + 1,
    weekday: date.getDay(),
    time: `${String(date.getHours()).padStart(2, '0')}:${String(date.getMinutes()).padStart(2, '0')}`,
  }
}

describe('parsePhrase: tareas que se repiten', () => {
  it('"todas las tardes … de 6 a 9": diaria, hoy de 18:00 a 21:00, título limpio', () => {
    const [task] = parsePhrase('ponme todas las tardes que tengo que vender en un bazar de 6 a 9', NOW)
    expect(task.title).toBe('Vender en un bazar')
    expect(task.recurrenceRule).toEqual({ freq: 'diaria' })
    expect(local(task.scheduledAt)).toMatchObject({ day: 20, time: '18:00' })
    expect(task.durationMin).toBe(180)
  })

  it('ya pasada la hora de hoy, empieza mañana', () => {
    const [task] = parsePhrase('todas las noches leer a las 9', new Date(2026, 10, 20, 22, 0))
    expect(local(task.scheduledAt)).toMatchObject({ day: 21, time: '21:00' })
    expect(task.recurrenceRule).toEqual({ freq: 'diaria' })
  })

  it('"todas las mañanas a las 7" es de la mañana', () => {
    const [task] = parsePhrase('todas las mañanas correr a las 7', NOW)
    expect(local(task.scheduledAt)).toMatchObject({ day: 21, time: '07:00' })
  })

  it('"todos los lunes y miércoles": semanal en esos dos días', () => {
    const [task] = parsePhrase('ir al gimnasio todos los lunes y miércoles a las 6 de la tarde', NOW)
    expect(task.title).toBe('Ir al gimnasio')
    expect(task.recurrenceRule).toEqual({ freq: 'semanal', days: [1, 3] })
    expect(local(task.scheduledAt)).toMatchObject({ weekday: 1, day: 23, time: '18:00' })
  })

  it('"entre semana" y "diario" sin hora', () => {
    const [dog] = parsePhrase('entre semana sacar al perro a las 8 de la noche', NOW)
    expect(dog.recurrenceRule).toEqual({ freq: 'diaria', days: [1, 2, 3, 4, 5] })
    const [english] = parsePhrase('estudiar inglés diario', NOW)
    expect(english.title).toBe('Estudiar inglés')
    expect(english.recurrenceRule).toEqual({ freq: 'diaria' })
    expect(english.scheduledAt).toBeNull()
    expect(local(english.preferredDay)).toMatchObject({ day: 20 })
  })
})

describe('parsePhrase: frase de demostración', () => {
  it('saca las tres tareas con su día y hora', () => {
    const tasks = parsePhrase(DEMO_DICTATION, NOW)
    expect(tasks).toHaveLength(3)
    expect(tasks.map((task) => task.title)).toEqual([
      'Entregar el reporte de Cálculo',
      'Ir al dentista',
      'Estudiar para el examen',
    ])
    expect(local(tasks[1].scheduledAt)).toMatchObject({ weekday: 5, day: 27, time: '15:00' })
    expect(tasks[0].category).toBe('escuela')
    expect(tasks[1].category).toBe('salud')
  })
})

describe('parsePhrase: horas', () => {
  it('"hoy a las 9" dicho a las 10 se queda hoy, no la semana siguiente', () => {
    const [task] = parsePhrase('hoy a las 9 de la mañana revisar correos', NOW)
    expect(local(task.scheduledAt)).toMatchObject({ day: 20, time: '09:00' })
  })

  it('"a las 3 y media" es 15:30 y no ensucia el título', () => {
    const [task] = parsePhrase('dentista mañana a las 3 y media', NOW)
    expect(local(task.scheduledAt)).toMatchObject({ day: 21, time: '15:30' })
    expect(task.title).toBe('Dentista')
  })

  it('"a las 12 de la noche" es medianoche', () => {
    const [task] = parsePhrase('mañana a las 12 de la noche entregar el ensayo', NOW)
    expect(local(task.scheduledAt)?.time).toBe('00:00')
  })

  it('una hora imposible no se toma como hora', () => {
    const [task] = parsePhrase('mañana a las 25 junta', NOW)
    expect(task.scheduledAt).toBeNull()
  })

  it('entiende "a mediodía" y la hora en formato 17:00', () => {
    expect(local(parsePhrase('mañana a mediodía comer con Ana', NOW)[0].scheduledAt)?.time).toBe(
      '12:00',
    )
    const [junta] = parsePhrase('mañana junta 17:00', NOW)
    expect(local(junta.scheduledAt)?.time).toBe('17:00')
    expect(junta.title).toBe('Junta')
  })
})

describe('parsePhrase: fechas', () => {
  it('"el viernes" dicho en viernes es el de la próxima semana', () => {
    const [task] = parsePhrase('el viernes voy al gimnasio', NOW)
    expect(local(task.deadline)?.day).toBe(27)
  })

  it('una fecha que no existe no se convierte en otra', () => {
    const [task] = parsePhrase('pagar la renta el 31 de febrero', NOW)
    expect(task.deadline).toBeNull()
  })
})

describe('parsePhrase: cómo parte la frase', () => {
  it('"dos horas y media" es una sola tarea de 150 minutos', () => {
    const tasks = parsePhrase('estudiar dos horas y media para el examen', NOW)
    expect(tasks).toHaveLength(1)
    expect(tasks[0].durationMin).toBe(150)
  })

  it('no parte una lista de cosas en varias tareas', () => {
    expect(parsePhrase('comprar pan y leche deslactosada', NOW)).toHaveLength(1)
    expect(parsePhrase('llamar a mamá y a papá', NOW)).toHaveLength(1)
    const [groceries, ...rest] = parsePhrase('comprar pan y leche mañana a las 3 y media', NOW)
    expect(rest).toHaveLength(0)
    expect(groceries.title).toBe('Comprar pan y leche')
    expect(local(groceries.scheduledAt)).toMatchObject({ day: 21, time: '15:30' })
  })

  it('sí parte dos tareas distintas unidas con "y"', () => {
    expect(parsePhrase('comprar pan y estudiar para el examen', NOW)).toHaveLength(2)
  })

  it('un día o una hora sueltos entre comas se pegan a la tarea', () => {
    const tasks = parsePhrase('mañana, a las 5, dentista', NOW)
    expect(tasks).toHaveLength(1)
    expect(tasks[0].title).toBe('Dentista')
    expect(local(tasks[0].scheduledAt)).toMatchObject({ day: 21, time: '17:00' })
  })
})

describe('parsePhrase: categoría y prioridad', () => {
  it('las palabras clave se buscan como palabras, no dentro de otras', () => {
    expect(parsePhrase('felicitar a Lupe', NOW)[0].category).toBe('personal')
    expect(parsePhrase('cita con el doctor', NOW)[0].category).toBe('salud')
  })

  it('"tengo que" no vuelve urgente todo', () => {
    expect(parsePhrase('tengo que lavar el coche el jueves', NOW)[0].priority).toBe('media')
    expect(parsePhrase('es urgente pagar la luz', NOW)[0].priority).toBe('alta')
    expect(parsePhrase('mañana entregar el ensayo', NOW)[0].priority).toBe('alta')
  })

  it('normaliza acentos escritos como caracteres combinados', () => {
    const decomposed = 'mañana revisar apuntes'
    const [task] = parsePhrase(decomposed, NOW)
    expect(local(task.deadline)?.day).toBe(21)
  })
})

describe('parsePhrase: títulos limpios al dictar', () => {
  const title = (text: string) => parsePhrase(text, NOW)[0]?.title

  it('quita las frases de mando y deja solo la tarea', () => {
    expect(title('ahora agéndame una tarea de una cita en el consultorio a las 3 de la tarde')).toBe('Cita en el consultorio')
    expect(title('Ahora quiero que me agendes una cita de trabajo')).toBe('Cita de trabajo')
    expect(title('apúntame comprar pan mañana')).toBe('Comprar pan')
    expect(title('ponme un recordatorio para llamar a mamá el viernes')).toBe('Llamar a mamá')
    expect(title('anota que tengo junta con el cliente el lunes a las 10')).toBe('Junta con el cliente')
    expect(title('oye, agrega en mi calendario ir al dentista el jueves')).toBe('Ir al dentista')
  })

  it('"una tarea que sea / que se llame / llamada…" deja solo el nombre, en una sola tarea', () => {
    expect(parsePhrase('agrega una tarea que sea checar stand clickers', NOW).map((task) => task.title)).toEqual(['Checar stand clickers'])
    expect(parsePhrase('agrégame una tarea que se llame comprar pan', NOW).map((task) => task.title)).toEqual(['Comprar pan'])
    expect(parsePhrase('crea una tarea llamada revisar correo', NOW).map((task) => task.title)).toEqual(['Revisar correo'])
    expect(parsePhrase('pon un recordatorio que diga pagar la luz', NOW).map((task) => task.title)).toEqual(['Pagar la luz'])
  })

  it('"agrega a pendientes que…" deja solo la tarea y le da hora en esta semana', () => {
    const [task, ...rest] = parsePhrase('agrega a pendientes que tengo que automatizar el envío de etiquetas', NOW)
    expect(rest).toHaveLength(0)
    expect(task.title).toBe('Automatizar el envío de etiquetas')
    // Viernes 20 → domingo 22, 23:59.
    expect(new Date(task.deadline as string)).toEqual(new Date(2026, 10, 22, 23, 59))
    expect(parsePhrase('pon en mis pendientes llamar al contador', NOW).map((item) => item.title)).toEqual(['Llamar al contador'])
    // Con día dicho, manda el día.
    expect(new Date(parsePhrase('agrega a pendientes pagar la luz el martes', NOW)[0].deadline as string).getDate()).toBe(24)
    // En sábado, la semana que sigue.
    const saturday = parsePhrase('anota en mi lista comprar cinta', new Date(2026, 10, 21, 10))[0]
    expect(new Date(saturday.deadline as string)).toEqual(new Date(2026, 10, 29, 23, 59))
  })

  it('el mando "agéndame una tarea de…" no vuelve escolar la tarea', () => {
    expect(parsePhrase('ahora agéndame una tarea de una cita en el consultorio a las 3 de la tarde', NOW)[0].category).toBe('salud')
    expect(parsePhrase('tengo la tarea de matemáticas para el lunes', NOW)[0].category).toBe('escuela')
  })

  it('conserva la hora aunque la frase traiga mando', () => {
    const [task] = parsePhrase('ahora agéndame una tarea de una cita en el consultorio a las 3 de la tarde', NOW)
    expect(local(task.scheduledAt)?.time).toBe('15:00')
  })

  it('no rompe títulos normales', () => {
    expect(title('estudiar para el examen el martes')).toBe('Estudiar para el examen')
    expect(title('cita con el doctor mañana')).toBe('Cita con el doctor')
  })
})

describe('dictado largo de la bienvenida', () => {
  // Así lo escribe el dictado de Chrome: puntos sin espacio, "3:00 de la tarde", todo de corrido.
  const DICTADO =
    'La propuesta de trabajo.Desde las 3:00 de la tarde tengo que llevar el cuestionario al Consejo de Ciencia hacer vídeos para tiktok ah hacer los pedidos de tik tok entregar mi reporte. tengo junta en el Consejo de Ciencia'

  it('parte por puntos y por verbos dichos de corrido', () => {
    expect(parsePhrase(DICTADO, NOW).map((task) => task.title)).toEqual([
      'La propuesta de trabajo',
      'Llevar el cuestionario al Consejo de Ciencia',
      'Hacer vídeos para tiktok',
      'Hacer los pedidos de tik tok',
      'Entregar mi reporte',
      'Junta en el Consejo de Ciencia',
    ])
  })

  it('"3:00 de la tarde" son las 15:00, no las 3 de la madrugada', () => {
    const task = parsePhrase(DICTADO, NOW).find((item) => item.title.startsWith('Llevar'))
    expect(new Date(task?.scheduledAt ?? '').getHours()).toBe(15)
    expect(new Date(parsePhrase('junta a las 07:00', NOW)[0].scheduledAt ?? '').getHours()).toBe(7)
  })

  it('no parte cuando el verbo es parte de la misma tarea', () => {
    expect(parsePhrase('voy a hacer la tarea de cálculo', NOW)).toHaveLength(1)
    expect(parsePhrase('tengo que llevar el cuestionario para entregar el lunes', NOW)).toHaveLength(1)
  })
})

describe('dictado con pausas y repeticiones', () => {
  it('"ir temprano" sin a dónde no es otra tarea: es cuándo hacer la siguiente', () => {
    for (const frase of [
      'mañana tengo que ir temprano, mañana tengo que hacer mis paquetes para TikTok',
      'mañana tengo que ir temprano mañana tengo que hacer mis paquetes para TikTok',
    ]) {
      const tasks = parsePhrase(frase, NOW)
      expect(tasks.map((task) => task.title), frase).toEqual(['Hacer mis paquetes para TikTok'])
      const at = new Date(tasks[0].scheduledAt ?? '')
      expect(at.getDate()).toBe(21)
      expect(at.getHours()).toBeLessThan(12)
    }
  })

  it('el día al final se queda con su tarea si no hay otro', () => {
    const tasks = parsePhrase('entregar el reporte el viernes tengo que estudiar', NOW)
    expect(tasks.map((task) => task.title)).toEqual(['Entregar el reporte', 'Estudiar'])
  })

  it('"ir temprano al doctor" sí es una tarea', () => {
    expect(parsePhrase('tengo que ir temprano al doctor y comprar pan', NOW).map((task) => task.title)).toEqual([
      'Ir temprano al doctor',
      'Comprar pan',
    ])
  })
})

describe('turnos y rangos que cruzan la medianoche', () => {
  it('"entro a trabajar a las 10 de la noche y salgo a las 6" es un turno de 8 horas', () => {
    const [shift, doctor] = parsePhrase('Hoy entro a trabajar a las 10 de la noche y salgo a las 6. Mañana a las 4 de la tarde tengo cita con el doctor', NOW)
    expect(shift.title).toBe('Turno de trabajo')
    expect(shift.durationMin).toBe(480)
    expect(new Date(shift.scheduledAt as string).getHours()).toBe(22)
    expect(doctor.title).toBe('Cita con el doctor')
    expect(new Date(doctor.scheduledAt as string).getHours()).toBe(16)
  })

  it('"de 7 a 3 de la tarde" son 8 horas desde las 7', () => {
    const [task] = parsePhrase('mañana entro a trabajar a las 7 y salgo a las 3 de la tarde', NOW)
    expect(task.durationMin).toBe(480)
    expect(new Date(task.scheduledAt as string).getHours()).toBe(7)
  })
})

describe('isListPhrase', () => {
  it('reconoce "agrega a pendientes…" y no otras frases', async () => {
    const { isListPhrase } = await import('./parser')
    expect(isListPhrase('Oye, agrega a pendientes que tengo que automatizar el envío de etiquetas')).toBe(true)
    expect(isListPhrase('pon en mi lista comprar cinta')).toBe(true)
    expect(isListPhrase('mañana tengo que ir al dentista')).toBe(false)
  })
})

describe('"de la mañana" es la hora, no el día de la tarea que sigue', () => {
  it('"hoy a las 9 de la mañana revisar correo" es una sola tarea', () => {
    const now = new Date(2026, 11, 1, 6, 0)
    expect(parsePhrase('hoy a las 9 de la mañana revisar correo y hoy a las 9 de la noche llamar a mamá', now).map((task) => task.title)).toEqual([
      'Revisar correo',
      'Llamar a mamá',
    ])
  })
})

describe('"recuérdame…" es un recordatorio, y la frase de mando no queda en el título', () => {
  it('con o sin acento, "avísame", "quiero que me recuerdes"', () => {
    const now = new Date(2026, 11, 2, 9, 0)
    const parse = (said: string) => parsePhrase(said, now).map((task) => [task.title, task.reminderMin])
    expect(parse('recuérdame hacer la tarea de física')).toEqual([['Hacer la tarea de física', 0]])
    expect(parse('Recuérdame que tengo que llamar a Ana a las 5')).toEqual([['Llamar a Ana', 0]])
    expect(parse('quiero que me recuerdes comprar pan')).toEqual([['Comprar pan', 0]])
    expect(parse('llamar a Ana a las 5')).toEqual([['Llamar a Ana', undefined]])
  })
})
