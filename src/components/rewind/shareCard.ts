import { rangeLabel, shareStats, shareText, type WeekRewind } from '@/lib/weekRewind'

/**
 * La tarjeta para presumir la semana (docs/09 §18): una imagen de 1080 × 1920, del tamaño
 * de una historia. Se dibuja en un canvas con los tokens del tema activo (claro u oscuro,
 * con el acento del estilo elegido) y las dos letras de la app; nada de colores sueltos.
 */

export const CARD_WIDTH = 1080
export const CARD_HEIGHT = 1920

/** Los mismos trazos del logo (AppIcon), en una caja de 512. */
const LOGO_TRACK = 'M256 44a212 212 0 1 1 0 424a212 212 0 1 1 0-424ZM256 116a140 140 0 1 0 0 280a140 140 0 1 0 0-280Z'
const LOGO_ARC = 'M256 44A212 212 0 0 1 256 468A36 36 0 0 1 256 396A140 140 0 0 0 256 116A36 36 0 0 1 256 44Z'

interface Palette {
  ink: string
  surface: string
  line: string
  text: string
  muted: string
  accent: string
  accent2: string
  accentSoft: string
  sans: string
  mono: string
}

function readPalette(): Palette {
  const root = getComputedStyle(document.documentElement)
  const channel = (name: string) => root.getPropertyValue(`--${name}`).trim()
  const rgb = (name: string, alpha = 1) => `rgb(${channel(name)} / ${alpha})`
  return {
    ink: rgb('ink'),
    surface: rgb('surface'),
    line: rgb('line'),
    text: rgb('text'),
    muted: rgb('muted'),
    accent: rgb('accent'),
    accent2: rgb('accent-2'),
    accentSoft: rgb('accent', 0.22),
    sans: getComputedStyle(document.body).fontFamily,
    mono: channel('font-measured'),
  }
}

async function loadFonts(palette: Palette): Promise<void> {
  if (!('fonts' in document)) return
  await Promise.all(
    [`500 64px ${palette.sans}`, `400 64px ${palette.sans}`, `500 64px ${palette.mono}`].map((font) =>
      document.fonts.load(font).catch(() => []),
    ),
  )
}

/** Recorta con "…" lo que no cabe en `maxWidth`. */
function fit(ctx: CanvasRenderingContext2D, text: string, maxWidth: number): string {
  if (ctx.measureText(text).width <= maxWidth) return text
  let value = text
  while (value.length > 1 && ctx.measureText(`${value}…`).width > maxWidth) value = value.slice(0, -1)
  return `${value.trimEnd()}…`
}

function wrap(ctx: CanvasRenderingContext2D, text: string, maxWidth: number, maxLines: number): string[] {
  const lines: string[] = []
  let current = ''
  for (const word of text.split(' ')) {
    const next = current ? `${current} ${word}` : word
    if (ctx.measureText(next).width <= maxWidth) {
      current = next
    } else {
      if (current) lines.push(current)
      current = word
    }
  }
  if (current) lines.push(current)
  if (lines.length <= maxLines) return lines
  const kept = lines.slice(0, maxLines)
  kept[maxLines - 1] = fit(ctx, `${kept[maxLines - 1]} ${lines.slice(maxLines).join(' ')}`, maxWidth)
  return kept
}

function roundRect(ctx: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, r: number) {
  ctx.beginPath()
  ctx.moveTo(x + r, y)
  ctx.arcTo(x + w, y, x + w, y + h, r)
  ctx.arcTo(x + w, y + h, x, y + h, r)
  ctx.arcTo(x, y + h, x, y, r)
  ctx.arcTo(x, y, x + w, y, r)
  ctx.closePath()
}

function drawLogo(ctx: CanvasRenderingContext2D, palette: Palette, x: number, y: number, size: number) {
  ctx.save()
  ctx.translate(x, y)
  ctx.scale(size / 512, size / 512)
  ctx.fillStyle = palette.accentSoft
  ctx.fill(new Path2D(LOGO_TRACK), 'evenodd')
  const gradient = ctx.createLinearGradient(0, 0, 0, 512)
  gradient.addColorStop(0, palette.accent)
  gradient.addColorStop(1, palette.accent2)
  ctx.fillStyle = gradient
  ctx.fill(new Path2D(LOGO_ARC))
  ctx.restore()
}

function drawShareCard(canvas: HTMLCanvasElement, rewind: WeekRewind, palette: Palette): void {
  canvas.width = CARD_WIDTH
  canvas.height = CARD_HEIGHT
  const ctx = canvas.getContext('2d')
  if (!ctx) return
  const left = 128
  const right = CARD_WIDTH - 128
  const width = right - left

  // Fondo y la superficie con su línea fina (la dirección Console de la app).
  ctx.fillStyle = palette.ink
  ctx.fillRect(0, 0, CARD_WIDTH, CARD_HEIGHT)
  roundRect(ctx, 64, 64, CARD_WIDTH - 128, CARD_HEIGHT - 128, 40)
  ctx.fillStyle = palette.surface
  ctx.fill()
  ctx.lineWidth = 2
  ctx.strokeStyle = palette.line
  ctx.stroke()

  // Marca y semana.
  drawLogo(ctx, palette, left, 140, 72)
  ctx.textBaseline = 'middle'
  ctx.fillStyle = palette.text
  ctx.font = `500 44px ${palette.sans}`
  ctx.fillText('AORA', left + 96, 178)
  ctx.textAlign = 'right'
  ctx.fillStyle = palette.muted
  ctx.font = `400 34px ${palette.sans}`
  ctx.fillText(rangeLabel(rewind.start, rewind.end), right, 178)
  ctx.textAlign = 'left'

  ctx.textBaseline = 'alphabetic'
  ctx.fillStyle = palette.text
  ctx.font = `500 112px ${palette.sans}`
  ctx.fillText('Mi semana', left - 4, 420)

  // El aro: lo cumplido contra lo agendado.
  const cx = CARD_WIDTH / 2
  const cy = 760
  const radius = 220
  const share = rewind.totals.planned > 0 ? Math.min(1, rewind.totals.done / rewind.totals.planned) : 0
  ctx.lineWidth = 36
  ctx.lineCap = 'round'
  ctx.strokeStyle = palette.line
  ctx.beginPath()
  ctx.arc(cx, cy, radius, 0, Math.PI * 2)
  ctx.stroke()
  const gradient = ctx.createLinearGradient(cx - radius, cy - radius, cx + radius, cy + radius)
  gradient.addColorStop(0, palette.accent)
  gradient.addColorStop(1, palette.accent2)
  ctx.strokeStyle = gradient
  ctx.beginPath()
  ctx.arc(cx, cy, radius, -Math.PI / 2, -Math.PI / 2 + Math.PI * 2 * share)
  ctx.stroke()

  ctx.textAlign = 'center'
  ctx.fillStyle = palette.text
  ctx.font = `500 180px ${palette.mono}`
  ctx.fillText(String(rewind.totals.done), cx, cy + 40)
  ctx.fillStyle = palette.muted
  ctx.font = `400 34px ${palette.mono}`
  ctx.fillText(`de ${rewind.totals.planned}`, cx, cy + 110)
  ctx.font = `400 40px ${palette.sans}`
  ctx.fillText(rewind.totals.done === 1 ? 'actividad cumplida' : 'actividades cumplidas', cx, cy + radius + 100)
  ctx.textAlign = 'left'

  // Cuatro cifras partidas por líneas finas.
  const top = 1180
  const rowHeight = 220
  const stats = shareStats(rewind)
  ctx.strokeStyle = palette.line
  ctx.lineWidth = 2
  for (const y of [top, top + rowHeight, top + rowHeight * 2]) {
    ctx.beginPath()
    ctx.moveTo(left, y)
    ctx.lineTo(right, y)
    ctx.stroke()
  }
  ctx.beginPath()
  ctx.moveTo(cx, top)
  ctx.lineTo(cx, top + rowHeight * 2)
  ctx.stroke()
  stats.forEach((stat, index) => {
    const column = index % 2
    const row = Math.floor(index / 2)
    const x = column === 0 ? left : cx + 48
    const cellWidth = column === 0 ? cx - left - 48 : right - cx - 48
    const y = top + row * rowHeight
    ctx.fillStyle = palette.muted
    ctx.font = `400 32px ${palette.sans}`
    ctx.fillText(stat.label, x, y + 76)
    ctx.fillStyle = palette.text
    ctx.font = stat.measured ? `500 64px ${palette.mono}` : `500 64px ${palette.sans}`
    ctx.fillText(fit(ctx, stat.value, cellWidth), x, y + 164)
  })

  // La frase de cierre.
  ctx.fillStyle = palette.text
  ctx.font = `400 42px ${palette.sans}`
  wrap(ctx, rewind.closing, width, 2).forEach((line, index) => {
    ctx.fillText(line, left, 1736 + index * 56)
  })
}

export async function renderShareCard(rewind: WeekRewind): Promise<Blob> {
  const palette = readPalette()
  await loadFonts(palette)
  const canvas = document.createElement('canvas')
  drawShareCard(canvas, rewind, palette)
  return new Promise((resolve, reject) => {
    canvas.toBlob((blob) => (blob ? resolve(blob) : reject(new Error('No se pudo crear la imagen'))), 'image/png')
  })
}

export function shareFileName(rewind: WeekRewind): string {
  return `aora-mi-semana-${rewind.start}.png`
}

export type ShareOutcome = 'compartida' | 'descargada' | 'cancelada'

/** Web Share con la imagen cuando el navegador puede; si no, la descarga. */
export async function shareCard(rewind: WeekRewind, blob: Blob): Promise<ShareOutcome> {
  const file = new File([blob], shareFileName(rewind), { type: 'image/png' })
  const data: ShareData = { files: [file], title: 'Mi semana con AORA', text: shareText(rewind) }
  if (typeof navigator.canShare === 'function' && navigator.canShare(data)) {
    try {
      await navigator.share(data)
      return 'compartida'
    } catch (error) {
      if (error instanceof DOMException && error.name === 'AbortError') return 'cancelada'
    }
  }
  downloadCard(rewind, blob)
  return 'descargada'
}

export function downloadCard(rewind: WeekRewind, blob: Blob): void {
  const url = URL.createObjectURL(blob)
  const link = document.createElement('a')
  link.href = url
  link.download = shareFileName(rewind)
  document.body.appendChild(link)
  link.click()
  link.remove()
  window.setTimeout(() => URL.revokeObjectURL(url), 1000)
}


