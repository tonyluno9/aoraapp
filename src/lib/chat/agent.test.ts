import { beforeEach, describe, expect, it } from 'vitest'
import type { ChatBlock, ChatRequest, ChatSuccess } from '../../../supabase/functions/_shared/logic/chat.ts'
import { CHAT_TOOL_NAMES } from '../../../supabase/functions/_shared/prompts/chat.ts'
import { useAppStore } from '@/store/useAppStore'
import { useChatStore } from '@/store/useChatStore'
import { addDays, atMinutes, dayKey, minutesOfDay, startOfDay, toDate } from '../dates'
import type { Task } from '../types'
import { runAgent, type ChatStep } from './agent'
import { diffSnapshots, takeSnapshot, undoSnapshots } from './changes'
import { Handles, describeAgenda } from './agentState'
import { TOOL_NAMES, confirmationFor, runTool, type ToolContext } from './tools'

const NOW = new Date()
const day = (offset: number) => dayKey(addDays(startOfDay(NOW), offset))
const at = (offset: number, minutes: number) => atMinutes(addDays(startOfDay(NOW), offset), minutes).toISOString()
const store = () => useAppStore.getState()

function add(patch: Partial<Task> = {}): Task {
  return store().addTask({
    title: 'Dentista', category: 'salud', priority: 'media', status: 'programada', durationMin: 60,
    scheduledAt: at(2, 11 * 60), deadline: null, locked: false, source: 'texto', ...patch,
  })
}

const context = (): ToolContext => ({ handles: new Handles(), now: NOW, source: 'texto' })
const tool = (name: string, input: Record<string, unknown>, id = `c-${Math.random()}`): ChatBlock => ({ type: 'tool_use', id, name, input })

/** Un modelo de mentira: contesta lo que toca en cada paso y guarda lo que recibió. */
function script(...turns: Array<ChatBlock[] | ((request: ChatRequest) => ChatBlock[])>) {
  const seen: ChatRequest[] = []
  const step: ChatStep = async (request) => {
    seen.push(structuredClone(request))
    const turn = turns[seen.length - 1]
    const content = typeof turn === 'function' ? turn(request) : turn
    const stop = content.some((block) => block.type === 'tool_use') ? 'tool_use' : 'end_turn'
    return { ok: true, content, stop, token: stop === 'tool_use' ? 'permiso' : null } satisfies ChatSuccess
  }
  return { step, seen }
}

beforeEach(() => {
  useAppStore.setState({ tasks: [], dayConstraints: [], locationReminders: [] })
  store().setAvailability({ days: [0, 1, 2, 3, 4, 5, 6], startMin: 8 * 60, endMin: 22 * 60 })
  useAppStore.setState((state) => ({ availability: { ...state.availability, fixedBlocks: [] }, profile: { ...state.profile, goals: [], memories: [] } }))
  useChatStore.getState().clear()
})

describe('contrato', () => {
  it('la app sabe hacer todas las herramientas que ofrece el servidor, y ninguna más', () => {
    expect([...TOOL_NAMES].sort()).toEqual([...CHAT_TOOL_NAMES].sort())
  })
})

describe('crear', () => {
  it('«todas las tardes de 6 a 9» es una sola serie que aparece cada día', async () => {
    const ctx = context()
    const before = takeSnapshot()
    const result = await runTool('crear_tareas', { tareas: [{ titulo: 'Bazar', categoria: 'trabajo', fecha: day(1), hora: '18:00', duracion_min: 180, repetir: { cada: 'dia' } }] }, ctx)
    expect(result.isError).toBe(false)
    const { tasks } = store()
    expect(tasks.length).toBeGreaterThan(20)
    expect(tasks.every((task) => task.title === 'Bazar' && minutesOfDay(task.scheduledAt as string) === 18 * 60 && task.durationMin === 180)).toBe(true)
    const changes = diffSnapshots(before, takeSnapshot())
    expect(changes).toHaveLength(1)
    expect(changes[0]).toMatchObject({ kind: 'nueva', title: 'Bazar' })
    expect(changes[0].detail).toContain('cada día')
  })

  it('sin hora le busca un hueco ese día; con sin_hora la deja en pendientes', async () => {
    await runTool('crear_tareas', { tareas: [{ titulo: 'Leer', categoria: 'personal', fecha: day(1) }, { titulo: 'Comprar foco', categoria: 'personal', sin_hora: true }] }, context())
    const read = store().tasks.find((task) => task.title === 'Leer')
    expect(dayKey(read?.scheduledAt as string)).toBe(day(1))
    expect(store().tasks.find((task) => task.title === 'Comprar foco')?.scheduledAt).toBeNull()
  })

  it('avisa si la hora pedida choca con algo', async () => {
    add()
    const result = await runTool('crear_tareas', { tareas: [{ titulo: 'Junta', categoria: 'trabajo', fecha: day(2), hora: '11:30' }] }, context())
    expect(result.content).toContain('OJO')
  })

  it('un dato malo no crea nada a medias', async () => {
    const result = await runTool('crear_tareas', { tareas: [{ titulo: 'Uno', categoria: 'personal' }, { titulo: 'Dos', categoria: 'personal', fecha: '2026-02-31' }] }, context())
    expect(result.isError).toBe(true)
    expect(store().tasks).toHaveLength(0)
  })
})

describe('series', () => {
  const series = async () => {
    const ctx = context()
    await runTool('crear_tareas', { tareas: [{ titulo: 'Bazar', categoria: 'trabajo', fecha: day(1), hora: '18:00', duracion_min: 60, repetir: { cada: 'dia' } }] }, ctx)
    const handle = (offset: number) => ctx.handles.of(store().tasks.find((task) => dayKey(task.scheduledAt as string) === day(offset))?.id as string)
    return { ctx, handle }
  }
  const times = () => store().tasks.map((task) => minutesOfDay(task.scheduledAt as string))

  it('mover un solo día no toca los demás', async () => {
    const { ctx, handle } = await series()
    const total = store().tasks.length
    await runTool('cambiar_tareas', { cambios: [{ id: handle(3), alcance: 'este_dia', hora: '20:00' }] }, ctx)
    expect(times().filter((minutes) => minutes === 20 * 60)).toHaveLength(1)
    expect(store().tasks).toHaveLength(total)
  })

  it('cambiar toda la serie desde cualquier día los mueve a todos', async () => {
    const { ctx, handle } = await series()
    const total = store().tasks.length
    await runTool('cambiar_tareas', { cambios: [{ id: handle(4), alcance: 'toda_la_serie', hora: '17:00', titulo: 'Bazar del centro' }] }, ctx)
    expect(new Set(times())).toEqual(new Set([17 * 60]))
    expect(store().tasks).toHaveLength(total)
    expect(store().tasks.every((task) => task.title === 'Bazar del centro')).toBe(true)
  })

  it('borrar un día no lo vuelve a crear; borrar la serie quita todo', async () => {
    const { ctx, handle } = await series()
    await runTool('borrar_tareas', { ids: [handle(2)] }, ctx)
    store().expandRecurrences(28)
    expect(store().tasks.some((task) => dayKey(task.scheduledAt as string) === day(2))).toBe(false)
    await runTool('borrar_tareas', { ids: [handle(5)], alcance: 'toda_la_serie' }, ctx)
    expect(store().tasks).toHaveLength(0)
  })
})

describe('el turno', () => {
  it('actúa, le regresa cómo quedó y contesta', async () => {
    const { step, seen } = script(
      [tool('crear_tareas', { tareas: [{ titulo: 'Pagar la luz', categoria: 'personal', fecha: day(1), hora: '09:00' }] }, 'a')],
      [{ type: 'text', text: 'Quedó **mañana** a las 9.' }],
    )
    const result = await runAgent('recuérdame pagar la luz mañana a las 9', { source: 'texto', step, now: NOW })
    expect(result).toMatchObject({ kind: 'done', text: 'Quedó mañana a las 9.', link: `/dia/${day(1)}` })
    expect(seen[1].token).toBe('permiso')
    expect(seen[1].exchanges[0].results[0]).toMatchObject({ id: 'a' })
    expect(seen[1].exchanges[0].results[0].content).toContain('Pagar la luz')
    // Los ids reales no salen del dispositivo.
    expect(JSON.stringify(seen)).not.toContain(store().tasks[0].id)
  })

  it('un cambio grande no se hace hasta que dice que sí', async () => {
    for (let index = 0; index < 5; index += 1) add({ title: `Tarea ${index}`, scheduledAt: at(1, 9 * 60 + index * 60) })
    const { step } = script((request) => [tool('borrar_tareas', { ids: Array.from(request.context.agenda.matchAll(/^ {2}(t\d+) /gm)).map((match) => match[1]) })])
    const result = await runAgent('borra lo de mañana', { source: 'texto', step, now: NOW })
    expect(result.kind).toBe('confirm')
    expect(store().tasks).toHaveLength(5)
    if (result.kind !== 'confirm') return
    expect(result.question).toContain('borrar 5 tareas')
    await result.run()
    expect(store().tasks).toHaveLength(0)
  })

  it('pregunta con opciones y espera', async () => {
    const { step } = script([tool('preguntar', { pregunta: '¿Mañana o el jueves?', opciones: ['Mañana', 'El jueves'] })])
    expect(await runAgent('ponme el dentista', { source: 'texto', step, now: NOW })).toEqual({ kind: 'ask', question: '¿Mañana o el jueves?', options: ['Mañana', 'El jueves'] })
  })

  it('si falla al empezar, sigue la ruta de siempre; si falla a medias, no repite lo hecho', async () => {
    const down: ChatStep = async () => ({ ok: false, error: 'ai_unavailable', message: 'no' })
    expect((await runAgent('hola', { source: 'texto', step: down, now: NOW })).kind).toBe('unavailable')
    let calls = 0
    const half: ChatStep = async () => {
      calls += 1
      if (calls > 1) return { ok: false, error: 'offline', message: 'no' }
      return { ok: true, stop: 'tool_use', token: 'x', content: [tool('crear_tareas', { tareas: [{ titulo: 'Uno', categoria: 'personal' }] })] }
    }
    expect((await runAgent('anota uno', { source: 'texto', step: half, now: NOW })).kind).toBe('done')
    expect(store().tasks).toHaveLength(1)
  })
})

describe('deshacer por mensaje', () => {
  it('regresa todo lo de ese mensaje y respeta lo que hiciste después', async () => {
    const dentist = add()
    const gone = add({ title: 'Junta', scheduledAt: at(3, 10 * 60) })
    const ctx = context()
    const before = takeSnapshot()
    await runTool('cambiar_tareas', { cambios: [{ id: ctx.handles.of(dentist.id), hora: '16:00' }] }, ctx)
    await runTool('borrar_tareas', { ids: [ctx.handles.of(gone.id)] }, ctx)
    await runTool('crear_tareas', { tareas: [{ titulo: 'Correr', categoria: 'deporte', fecha: day(1), hora: '07:00' }] }, ctx)
    await runTool('ajustar_rutina', { dormir: '23:30' }, ctx)
    const after = takeSnapshot()
    expect(diffSnapshots(before, after).map((change) => change.kind).sort()).toEqual(['ajuste', 'borrada', 'cambiada', 'nueva'])
    const later = add({ title: 'Después' })
    undoSnapshots(before, after)
    const titles = store().tasks.map((task) => task.title).sort()
    expect(titles).toEqual(['Dentista', 'Después', 'Junta'])
    expect(store().tasks.find((task) => task.id === dentist.id)?.scheduledAt).toBe(dentist.scheduledAt)
    expect(store().tasks.some((task) => task.id === later.id)).toBe(true)
    expect(store().profile.bedtimeMin).toBe(before.profile.bedtimeMin)
  })
})

describe('lo demás', () => {
  it('cambia la rutina y crea metas', async () => {
    const ctx = context()
    expect((await runTool('ajustar_rutina', { agregar_bloques: [{ nombre: 'Clases', dias: ['lunes', 'miércoles'], inicio: '08:00', fin: '12:00' }] }, ctx)).isError).toBe(false)
    expect(store().availability.fixedBlocks[0]).toMatchObject({ label: 'Clases', days: [1, 3], startMin: 480, endMin: 720 })
    const goal = await runTool('crear_meta', { titulo: 'Leer más', sesion: 'Leer', categoria: 'personal', veces_por_semana: 3, minutos: 30 }, ctx)
    expect(goal.content).toContain('m1')
    expect(confirmationFor('cambiar_meta', { id: 'm1', accion: 'borrar' }, ctx)).toContain('Leer más')
  })

  it('lo que viene de un calendario conectado no se mueve ni se borra', async () => {
    const fixed = add({ locked: true, externalOrigin: 'google' } as Partial<Task>)
    const ctx = context()
    const id = ctx.handles.of(fixed.id)
    expect((await runTool('cambiar_tareas', { cambios: [{ id, hora: '15:00' }] }, ctx)).isError).toBe(true)
    expect((await runTool('borrar_tareas', { ids: [id] }, ctx)).isError).toBe(true)
  })

  it('la agenda que ve Aura trae hoy, lo libre y los pendientes', () => {
    add({ title: 'Sin hora', scheduledAt: null, status: 'pendiente' })
    add()
    const agenda = describeAgenda(store(), new Handles(), NOW)
    expect(agenda).toContain(`${day(0)}`)
    expect(agenda).toContain('PENDIENTES SIN HORA (1)')
    expect(agenda).toMatch(/11:00-12:00 Dentista \[salud\]/)
    expect(toDate(at(2, 660)).getHours()).toBe(11)
  })
})
