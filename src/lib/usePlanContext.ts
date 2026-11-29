import { useMemo } from 'react'
import { useAppStore } from '@/store/useAppStore'
import { getTravelLookup } from '@/lib/travel/cache'
import type { CapacityOptions } from '@/lib/capacity'
import type { DayPlanContext } from '@/lib/dayPlan'

/**
 * Lo que necesitan las vistas para dibujar días y medir carga con traslados: lugares,
 * transporte, recursos, sueño y restricciones del día. Un solo lugar para no armarlo a mano
 * en cada pantalla.
 */
export function usePlanContext(): { plan: DayPlanContext; capacity: CapacityOptions } {
  const availability = useAppStore((state) => state.availability)
  const profile = useAppStore((state) => state.profile)
  const places = useAppStore((state) => state.places)
  const transport = useAppStore((state) => state.transport)
  const resources = useAppStore((state) => state.resources)
  const dayConstraints = useAppStore((state) => state.dayConstraints)

  return useMemo(() => {
    const lookup = getTravelLookup()
    const usable = lookup.size > 0 ? lookup : undefined
    return {
      plan: { availability, profile, places, transport, resources, dayConstraints, lookup: usable },
      capacity: { places, transport, resources, lookup: usable, bufferMin: profile.travelBufferMin },
    }
  }, [availability, profile, places, transport, resources, dayConstraints])
}
