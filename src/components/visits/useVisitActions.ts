import { useToast } from '@/components/ui'
import { useVisitStore } from '@/store/useVisitStore'
import type { Visit } from '@/lib/location/visits'

/** Confirmar con un toque; si el lugar no tiene nombre, primero se le pone. */
export function useVisitActions() {
  const toast = useToast()
  const confirm = (visit: Visit) => {
    const store = useVisitStore.getState()
    if (!visit.placeId) {
      store.setNaming(visit.id)
      return
    }
    const undo = store.confirm(visit.id)
    if (undo) toast({ message: 'Registré tu visita', actionLabel: 'Deshacer', onAction: undo })
  }
  const discard = (visit: Visit) => useVisitStore.getState().discard(visit.id)
  return { confirm, discard }
}
