import type { OccupationId } from './onboarding'

/**
 * A qué se dedica la gente, para el buscador de la bienvenida. Cubre los grupos de la
 * clasificación de ocupaciones de INEGI (SINCO 2019) con los nombres como se dicen en México.
 * Cada una apunta al horario de arranque que más se le parece (`kind`, ver src/lib/onboarding.ts):
 * oficina, turnos, independiente, etc. Lo que no está en la lista se guarda tal cual, como "otro".
 */

export interface Profession {
  label: string
  kind: OccupationId
  /** Otras formas de decirlo, ya sin acentos ("doctor", "médica"…). */
  also?: string[]
}

const P = (label: string, kind: OccupationId, also: string[] = []): Profession => ({ label, kind, also })

export const PROFESSIONS: Profession[] = [
  // Estudio
  P('Estudiante de secundaria', 'estudiante', ['secundaria']),
  P('Estudiante de prepa', 'estudiante', ['prepa', 'preparatoria', 'bachillerato', 'cch', 'conalep']),
  P('Estudiante universitario', 'estudiante', ['universidad', 'uni', 'universitaria', 'carrera', 'facultad', 'licenciatura', 'estudiante']),
  P('Estudiante de posgrado', 'estudiante', ['maestria', 'doctorado', 'posgrado', 'tesista']),
  P('Estudio en línea', 'estudiante', ['curso en linea', 'en linea', 'autodidacta']),
  P('Preparándome para un examen', 'estudiante', ['examen de admision', 'ceneval', 'preparandome']),

  // Oficina y empresa
  P('Trabajo de oficina', 'oficina', ['oficina', 'oficinista', 'empleado', 'empleada', 'corporativo', 'godin']),
  P('Administración', 'oficina', ['administrador', 'administradora', 'administrativo', 'administrativa', 'asistente administrativo']),
  P('Contador', 'oficina', ['contadora', 'contaduria', 'contabilidad', 'auxiliar contable']),
  P('Recursos humanos', 'oficina', ['rh', 'reclutador', 'reclutadora']),
  P('Ventas', 'oficina', ['vendedor', 'vendedora', 'ejecutivo de ventas', 'comercial']),
  P('Marketing', 'oficina', ['mercadotecnia', 'mercadologo', 'community manager', 'redes sociales']),
  P('Atención a clientes', 'turnos', ['call center', 'servicio al cliente', 'soporte']),
  P('Abogado', 'oficina', ['abogada', 'licenciado en derecho', 'derecho', 'litigante', 'notario']),
  P('Ingeniero', 'oficina', ['ingeniera', 'ingenieria']),
  P('Arquitecto', 'oficina', ['arquitecta', 'arquitectura']),
  P('Programador', 'oficina', ['programadora', 'desarrollador', 'desarrolladora', 'developer', 'software', 'sistemas']),
  P('Analista de datos', 'oficina', ['datos', 'data', 'analista', 'cientifico de datos']),
  P('Gerente', 'oficina', ['gerenta', 'jefe', 'jefa', 'coordinador', 'coordinadora', 'director', 'directora', 'supervisor']),
  P('Banca y finanzas', 'oficina', ['banco', 'bancario', 'cajero de banco', 'finanzas', 'inversiones', 'actuario']),
  P('Gobierno', 'oficina', ['servidor publico', 'burocrata', 'funcionario', 'funcionaria']),
  P('Investigación', 'oficina', ['investigador', 'investigadora', 'cientifico', 'cientifica', 'laboratorio']),

  // Por mi cuenta
  P('Independiente', 'independiente', ['freelance', 'freelancer', 'por mi cuenta', 'autonomo']),
  P('Emprendedor', 'independiente', ['emprendedora', 'emprendo', 'mi negocio', 'negocio propio', 'startup']),
  P('Diseñador', 'independiente', ['disenador', 'disenadora', 'diseno grafico', 'ilustrador', 'ilustradora']),
  P('Fotógrafo', 'independiente', ['fotografo', 'fotografa', 'fotografia', 'video', 'videografo']),
  P('Creador de contenido', 'independiente', ['youtuber', 'streamer', 'influencer', 'tiktoker', 'creadora de contenido']),
  P('Escritor', 'independiente', ['escritora', 'redactor', 'redactora', 'periodista', 'traductor', 'traductora']),
  P('Músico', 'independiente', ['musico', 'musica', 'cantante', 'dj', 'productor musical']),
  P('Artista', 'independiente', ['pintor', 'pintora', 'escultor', 'actor', 'actriz', 'bailarin', 'bailarina']),
  P('Consultor', 'independiente', ['consultora', 'asesor', 'asesora', 'consultoria']),
  P('Agente inmobiliario', 'independiente', ['bienes raices', 'inmobiliaria', 'corredor']),
  P('Vendo por catálogo', 'independiente', ['catalogo', 'venta por catalogo', 'revendedora', 'vendo en linea', 'tienda en linea']),
  P('Comerciante', 'independiente', ['comercio', 'tianguis', 'puesto', 'tienda', 'abarrotes', 'locatario']),
  P('Estilista', 'independiente', ['peluquero', 'peluquera', 'barbero', 'barbera', 'manicurista', 'maquillista', 'cosmetologa']),
  P('Psicólogo', 'independiente', ['psicologo', 'psicologa', 'terapeuta', 'psicoterapeuta']),
  P('Nutriólogo', 'independiente', ['nutriologo', 'nutriologa', 'nutricionista']),
  P('Dentista', 'independiente', ['odontologo', 'odontologa', 'dentista']),

  // Taller y máquinas
  P('Impresión 3D', 'maquinas', ['impresion 3d', 'impresora 3d', '3d', 'maker']),
  P('Taller mecánico', 'maquinas', ['mecanico', 'mecanica', 'taller', 'hojalatero', 'refaccionaria']),
  P('Carpintero', 'maquinas', ['carpintera', 'carpinteria', 'ebanista', 'muebles']),
  P('Costurera', 'maquinas', ['costurero', 'sastre', 'costura', 'bordado', 'textil']),
  P('Panadero', 'maquinas', ['panadera', 'panaderia', 'reposteria', 'repostera', 'pasteleria']),
  P('Herrero', 'maquinas', ['herrera', 'herreria', 'soldador', 'soldadura']),
  P('Imprenta y serigrafía', 'maquinas', ['imprenta', 'serigrafia', 'sublimacion', 'grabado laser', 'laser', 'cnc']),
  P('Fábrica o manufactura', 'turnos', ['fabrica', 'manufactura', 'operario', 'operaria', 'maquiladora', 'obrero', 'obrera']),

  // Turnos y servicio
  P('Médico', 'turnos', ['medico', 'medica', 'doctor', 'doctora', 'residente', 'interno']),
  P('Enfermero', 'turnos', ['enfermera', 'enfermeria']),
  P('Paramédico', 'turnos', ['paramedico', 'paramedica', 'ambulancia']),
  P('Farmacia', 'turnos', ['farmaceutico', 'farmaceutica', 'farmacia']),
  P('Mesero', 'turnos', ['mesera', 'restaurante', 'bar', 'bartender', 'barista']),
  P('Cocinero', 'turnos', ['cocinera', 'chef', 'cocina', 'cocinero']),
  P('Cajero', 'turnos', ['cajera', 'supermercado', 'tienda de autoservicio', 'oxxo']),
  P('Seguridad', 'turnos', ['guardia', 'vigilante', 'velador', 'policia', 'custodio']),
  P('Chofer', 'turnos', ['chofer de aplicacion', 'uber', 'didi', 'taxista', 'transportista', 'trailero', 'repartidor', 'repartidora']),
  P('Bombero', 'turnos', ['bombera', 'proteccion civil']),
  P('Militar', 'turnos', ['soldado', 'marina', 'ejercito']),
  P('Hotelería', 'turnos', ['hotel', 'recepcionista', 'camarista', 'turismo']),
  P('Aeropuerto o aerolínea', 'turnos', ['sobrecargo', 'piloto', 'azafata', 'aerolinea']),
  P('Limpieza', 'turnos', ['intendencia', 'limpieza', 'trabajadora del hogar']),
  P('Construcción', 'turnos', ['albanil', 'obra', 'construccion', 'residente de obra', 'electricista', 'plomero', 'pintor de casas']),
  P('Campo', 'turnos', ['agricultor', 'agricultora', 'ganadero', 'campesino', 'jornalero', 'rancho']),

  // Enseñar y entrenar
  P('Maestro', 'entreno', ['maestra', 'profesor', 'profesora', 'docente', 'educadora', 'maestro de primaria']),
  P('Doy clases particulares', 'entreno', ['clases particulares', 'tutor', 'tutora', 'asesorias', 'regularizacion']),
  P('Entrenador personal', 'entreno', ['entrenadora', 'coach', 'personal trainer', 'entrenador']),
  P('Instructor de yoga o baile', 'entreno', ['yoga', 'pilates', 'zumba', 'baile', 'instructor', 'instructora']),
  P('Deportista', 'entreno', ['atleta', 'futbolista', 'nadador', 'corredor', 'deportista']),

  // Casa
  P('Casa y familia', 'casa', ['ama de casa', 'amo de casa', 'hogar', 'mama', 'papa', 'mis hijos', 'cuido a mis hijos']),
  P('Cuidado de personas', 'casa', ['cuidador', 'cuidadora', 'cuido a mi mama', 'cuido a mi papa', 'nana', 'ninera']),
  P('Busco trabajo', 'otro', ['desempleado', 'desempleada', 'buscando trabajo', 'sin trabajo']),
  P('Jubilado', 'casa', ['jubilada', 'pensionado', 'pensionada', 'retirado', 'retirada']),
  P('Voluntariado', 'otro', ['voluntario', 'voluntaria', 'ong', 'fundacion', 'iglesia']),
]

function fold(text: string): string {
  return text
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9ñ\s]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
}

/** Las profesiones que se parecen a lo escrito: primero las que empiezan igual. */
export function searchProfessions(query: string, limit = 8): Profession[] {
  const q = fold(query)
  if (!q) return []
  const scored = PROFESSIONS.map((profession) => {
    const names = [fold(profession.label), ...(profession.also ?? [])]
    const score = names.some((name) => name.startsWith(q))
      ? 3
      : names.some((name) => name.split(' ').some((word) => word.startsWith(q)))
        ? 2
        : names.some((name) => name.includes(q))
          ? 1
          : 0
    return { profession, score }
  })
  return scored
    .filter((item) => item.score > 0)
    .sort((a, b) => b.score - a.score)
    .slice(0, limit)
    .map((item) => item.profession)
}

/** La profesión que nombra un trozo de frase ("soy enfermera" → Enfermero), o null. */
function professionIn(piece: string): Profession | null {
  const text = ` ${fold(piece)} `
  let best: { profession: Profession; length: number } | null = null
  for (const profession of PROFESSIONS) {
    for (const name of [fold(profession.label), ...(profession.also ?? [])]) {
      if (name.length >= 2 && text.includes(` ${name} `) && (!best || name.length > best.length)) {
        best = { profession, length: name.length }
      }
    }
  }
  return best?.profession ?? null
}

/** "Soy" / "trabajo de" / "me dedico a": lo que queda es la ocupación como la dijo. */
function cleanPiece(piece: string): string {
  const cleaned = piece
    .trim()
    .replace(/[.!¡¿?]+/g, '')
    .replace(/^(?:pues|bueno|este|eh|tambi[eé]n|adem[aá]s)[\s,]+/i, '')
    .replace(/^(?:me\s+dedico\s+a(?:l)?|trabajo\s+(?:de|como|en)|soy|estoy\s+en|estudio|hago)\s+/i, '')
    .replace(/^(?:un|una|el|la|los|las)\s+/i, '')
    .trim()
    .slice(0, 40)
  return cleaned ? cleaned.charAt(0).toLocaleUpperCase('es-MX') + cleaned.slice(1) : ''
}

/**
 * "Soy estudiante, trabajo de mesero y también soy veterinaria" → Estudiante universitario y
 * Mesero, más "Veterinaria" (no está en la lista: se queda como la dijo). Hasta tres.
 */
export function matchProfessions(raw: string): { found: Profession[]; custom: string[] } {
  // "También" y "además" se quedan en el trozo y `cleanPiece` los quita (\b no sirve con acentos).
  const pieces = raw.split(/\s*(?:,|;|\sy\s|\spero\s)\s*/i).filter((piece) => piece.trim())
  const found: Profession[] = []
  const custom: string[] = []
  for (const piece of pieces) {
    const profession = professionIn(piece)
    if (profession) {
      if (!found.includes(profession)) found.push(profession)
    } else {
      const label = cleanPiece(piece)
      // Un trozo de una o dos letras ("y", "eh") no es una ocupación.
      if (label.length > 2 && !custom.includes(label)) custom.push(label)
    }
  }
  return { found: found.slice(0, 3), custom: custom.slice(0, 3 - Math.min(3, found.length)) }
}

/** Los horarios de arranque de lo elegido, sin repetir y hasta dos (como en la pantalla de horario). */
export function kindsOf(labels: string[]): OccupationId[] {
  const kinds = labels.map((label) => PROFESSIONS.find((profession) => profession.label === label)?.kind ?? 'otro')
  return Array.from(new Set(kinds)).slice(0, 2)
}
