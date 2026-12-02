import { useEffect, useState } from 'react'
import { create } from 'zustand'
import { MapPin, Search } from 'lucide-react'
import { Button, Input, Sheet, useToast } from '@/components/ui'
import { cn } from '@/lib/cn'
import { newSessionToken, placeDetails, searchPlaces, type PlaceDetails, type PlaceSuggestion } from '@/lib/cloud/places'
import { saveTripMode } from '@/lib/trips'
import { useAppStore } from '@/store/useAppStore'
import { MapPicker } from './MapPicker'

/**
 * "¿Es este lugar?" (docs/06 §1c): cuando le dices a Aura dónde queda un lugar ("mi gimnasio es
 * el Smart Fit de Insurgentes"), se abre esta hoja con lo que encontró el buscador y un mapa
 * pequeño. Eliges, ajustas el punto si hace falta y se guarda la dirección.
 */
interface PickerState {
  request: { placeId: string; query: string; at: number } | null
  open: (placeId: string, query: string) => void
  close: () => void
}

export const usePlacePicker = create<PickerState>((set) => ({
  request: null,
  open: (placeId, query) => set({ request: { placeId, query, at: Date.now() } }),
  close: () => set({ request: null }),
}))

export function PlacePickerSheet() {
  const request = usePlacePicker((state) => state.request)
  const close = usePlacePicker((state) => state.close)
  const toast = useToast()
  const place = useAppStore((state) => state.places.find((item) => item.id === request?.placeId))
  const home = useAppStore((state) => state.places.find((item) => item.kind === 'casa' && item.lat !== undefined))
  const [query, setQuery] = useState('')
  const [token, setToken] = useState(newSessionToken)
  const [suggestions, setSuggestions] = useState<PlaceSuggestion[]>([])
  const [chosen, setChosen] = useState<number>(0)
  const [details, setDetails] = useState<PlaceDetails | null>(null)
  const [point, setPoint] = useState<{ lat: number; lng: number } | null>(null)
  const [status, setStatus] = useState<'buscando' | 'listo' | 'nada' | 'error'>('buscando')
  const [message, setMessage] = useState('')

  const search = async (text: string) => {
    setStatus('buscando')
    setDetails(null)
    setPoint(null)
    const fresh = newSessionToken()
    setToken(fresh)
    const bias = home ? { lat: home.lat as number, lng: home.lng as number } : undefined
    const result = await searchPlaces(text, fresh, bias)
    if (!result.ok) {
      setStatus('error')
      setMessage(result.message)
      return
    }
    setSuggestions(result.suggestions.slice(0, 5))
    if (!result.suggestions.length) {
      setStatus('nada')
      return
    }
    void choose(0, result.suggestions, fresh)
  }

  const choose = async (index: number, list = suggestions, session = token) => {
    setChosen(index)
    setStatus('buscando')
    const found = await placeDetails(list[index].placeId, session)
    if (!found) {
      setStatus('error')
      setMessage('No pude abrir ese lugar. Prueba con otro.')
      return
    }
    setDetails(found)
    setPoint({ lat: found.lat, lng: found.lng })
    setStatus('listo')
  }

  useEffect(() => {
    if (!request) return
    setQuery(request.query)
    void search(request.query)
    // Una búsqueda por pedido.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [request?.at])

  const save = () => {
    if (!place || !details || !point) return
    const store = useAppStore.getState()
    const before = { address: place.address, lat: place.lat, lng: place.lng }
    store.updatePlace(place.id, { address: details.address, lat: point.lat, lng: point.lng })
    if (place.mode) void saveTripMode(place.id, place.mode)
    close()
    toast({
      message: `Guardé la dirección de «${place.name}».`,
      actionLabel: 'Deshacer',
      onAction: () => useAppStore.getState().updatePlace(place.id, before),
    })
  }

  return (
    <Sheet
      open={Boolean(request)}
      onClose={close}
      title={place ? `¿Dónde queda «${place.name}»?` : '¿Es este lugar?'}
      footer={
        <div className="flex gap-2">
          <Button variant="secondary" onClick={close}>
            Cancelar
          </Button>
          <Button variant="primary" fullWidth onClick={save} disabled={status !== 'listo'}>
            <MapPin size={16} aria-hidden="true" />
            Guardar aquí
          </Button>
        </div>
      }
    >
      <div className="flex flex-col gap-4">
        <form
          className="flex gap-2"
          onSubmit={(event) => {
            event.preventDefault()
            if (query.trim()) void search(query.trim())
          }}
        >
          <Input value={query} onChange={(event) => setQuery(event.target.value)} aria-label="Buscar el lugar" placeholder="Nombre o dirección" />
          <Button type="submit" iconOnly aria-label="Buscar">
            <Search size={16} aria-hidden="true" />
          </Button>
        </form>

        {status === 'error' && <p className="text-aux text-warn">{message}</p>}
        {status === 'nada' && <p className="text-aux text-warn">No encontré ese lugar. Escríbelo de otra forma (por ejemplo, con la colonia).</p>}

        {suggestions.length > 1 && (
          <div className="flex flex-col gap-1.5" role="radiogroup" aria-label="Lugares encontrados">
            {suggestions.map((suggestion, index) => (
              <button
                key={suggestion.placeId}
                type="button"
                role="radio"
                aria-checked={index === chosen}
                onClick={() => void choose(index)}
                className={cn(
                  'rounded-button border px-3 py-2 text-left text-aux transition-colors duration-150 ease-out',
                  index === chosen ? 'border-accent bg-accentDim text-text' : 'border-line text-muted hover:text-text',
                )}
              >
                {suggestion.text}
              </button>
            ))}
          </div>
        )}

        {point ? (
          <>
            <MapPicker lat={point.lat} lng={point.lng} onMove={setPoint} />
            <p className="text-aux text-text">{details?.address}</p>
            <p className="text-micro text-muted">Si el punto no está justo en la entrada, mueve el mapa o tócalo donde es.</p>
          </>
        ) : (
          status === 'buscando' && <div className="h-56 animate-pulse rounded-card border border-line bg-surface" aria-label="Buscando…" />
        )}
      </div>
    </Sheet>
  )
}
