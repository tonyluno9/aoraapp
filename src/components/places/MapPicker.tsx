import { useEffect, useRef } from 'react'
import L from 'leaflet'
import 'leaflet/dist/leaflet.css'
import { cn } from '@/lib/cn'

/**
 * Un mapa pequeño para elegir el lugar (docs/06 §1c): muestra el punto que encontró el buscador
 * y lo puedes mover arrastrando el pin o tocando el mapa. Mapa de OpenStreetMap (gratis, con su
 * atribución); la búsqueda y la dirección siguen siendo de Google (función `places`).
 */
export function MapPicker({
  lat,
  lng,
  onMove,
  className,
}: {
  lat: number
  lng: number
  /** Cuando mueves el pin. */
  onMove?: (point: { lat: number; lng: number }) => void
  className?: string
}) {
  const box = useRef<HTMLDivElement | null>(null)
  const map = useRef<L.Map | null>(null)
  const pin = useRef<L.CircleMarker | null>(null)
  const moveRef = useRef(onMove)
  moveRef.current = onMove

  useEffect(() => {
    if (!box.current || map.current) return
    const instance = L.map(box.current, { zoomControl: true, attributionControl: true }).setView([lat, lng], 16)
    L.tileLayer('https://tile.openstreetmap.org/{z}/{x}/{y}.png', {
      maxZoom: 19,
      attribution: '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a>',
    }).addTo(instance)
    // Un círculo del color de la app (sin las imágenes del pin de Leaflet, que fallan con Vite).
    const marker = L.circleMarker([lat, lng], { radius: 11, weight: 3, color: '#ffffff', fillColor: '#5b8cff', fillOpacity: 1 }).addTo(instance)
    instance.on('click', (event: L.LeafletMouseEvent) => {
      marker.setLatLng(event.latlng)
      moveRef.current?.({ lat: event.latlng.lat, lng: event.latlng.lng })
    })
    // Arrastrar el mapa con el pin al centro también lo mueve (cómodo con el dedo).
    instance.on('dragend', () => {
      const center = instance.getCenter()
      marker.setLatLng(center)
      moveRef.current?.({ lat: center.lat, lng: center.lng })
    })
    map.current = instance
    pin.current = marker
    // La hoja anima su tamaño: se recalcula cuando ya quedó.
    window.setTimeout(() => instance.invalidateSize(), 300)
    return () => {
      instance.remove()
      map.current = null
      pin.current = null
    }
    // Solo al montar: los cambios de punto se aplican abajo.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  useEffect(() => {
    if (!map.current || !pin.current) return
    pin.current.setLatLng([lat, lng])
    map.current.setView([lat, lng], Math.max(map.current.getZoom(), 15))
  }, [lat, lng])

  return (
    <div
      ref={box}
      role="application"
      aria-label="Mapa: arrastra o toca para mover el punto"
      className={cn('h-56 w-full overflow-hidden rounded-card border border-line', className)}
    />
  )
}
