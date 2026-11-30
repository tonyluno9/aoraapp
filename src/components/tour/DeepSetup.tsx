import { useEffect, useState } from 'react'
import { Button, Field, Input, Modal, useToast } from '@/components/ui'
import { Segmented } from '@/components/ui/Segmented'
import { AddressField } from '@/screens/settings/PlacesSettings'
import { useAppStore } from '@/store/useAppStore'
import { useUIStore } from '@/store/useUIStore'
import type { Category, TimeWindow } from '@/lib/types'

/**
 * La personalización profunda (docs/09 §4.6), al final del tutorial o desde Ajustes →
 * Tutorial: edad, dónde vives, la dirección de tus lugares y tus horas de más energía. Todo es
 * opcional; lo que se deja en blanco se queda como estaba.
 */

type Energy = 'manana' | 'tarde' | 'noche' | 'nose'

/** Horas de más energía → ventana preferida para lo que pide concentración (escuela y trabajo). */
const ENERGY_WINDOWS: Record<Exclude<Energy, 'nose'>, TimeWindow> = {
  manana: { startMin: 8 * 60, endMin: 12 * 60 },
  tarde: { startMin: 13 * 60, endMin: 18 * 60 },
  // La noche termina temprano: lo pesado no va en las 2 horas antes de dormir.
  noche: { startMin: 18 * 60, endMin: 21 * 60 },
}

const FOCUS_CATEGORIES: Category[] = ['escuela', 'trabajo']

type Address = { address: string; lat?: number; lng?: number }

export function DeepSetup() {
  const open = useUIStore((state) => state.deepSetupOpen)
  const setDeepSetup = useUIStore((state) => state.setDeepSetup)
  const profile = useAppStore((state) => state.profile)
  const places = useAppStore((state) => state.places)
  const setProfile = useAppStore((state) => state.setProfile)
  const updatePlace = useAppStore((state) => state.updatePlace)
  const addPlace = useAppStore((state) => state.addPlace)
  const toast = useToast()

  const home = places.find((place) => place.kind === 'casa')
  const others = places.filter((place) => place.id !== home?.id)

  const [age, setAge] = useState('')
  const [homeAddress, setHomeAddress] = useState<Address>({ address: '' })
  const [addresses, setAddresses] = useState<Record<string, Address>>({})
  const [energy, setEnergy] = useState<Energy>('nose')

  // Al abrir, lo que ya se sabe.
  useEffect(() => {
    if (!open) return
    setAge(profile.age ? String(profile.age) : '')
    setHomeAddress({ address: home?.address ?? '', lat: home?.lat, lng: home?.lng })
    setAddresses(Object.fromEntries(others.map((place) => [place.id, { address: place.address ?? '', lat: place.lat, lng: place.lng }])))
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open])

  const close = () => setDeepSetup(false)

  const save = () => {
    const years = Number(age)
    const patch: Parameters<typeof setProfile>[0] = {}
    if (Number.isInteger(years) && years >= 13 && years <= 120) patch.age = years
    if (energy !== 'nose') {
      const windows = { ...profile.preferredWindows }
      for (const category of FOCUS_CATEGORIES) windows[category] = ENERGY_WINDOWS[energy]
      patch.preferredWindows = windows
    }
    if (Object.keys(patch).length) setProfile(patch)

    const homePatch = { address: homeAddress.address.trim() || undefined, lat: homeAddress.lat, lng: homeAddress.lng }
    if (homePatch.address) {
      if (home) updatePlace(home.id, homePatch)
      else addPlace({ name: 'Casa', kind: 'casa', radiusM: 150, ...homePatch })
    }
    for (const place of others) {
      const value = addresses[place.id]
      if (value && value.address.trim() && value.address !== place.address) {
        updatePlace(place.id, { address: value.address.trim(), lat: value.lat, lng: value.lng })
      }
    }
    toast({ message: 'Listo, ya te conozco mejor' })
    close()
  }

  return (
    <Modal
      open={open}
      onClose={close}
      title="Personalización profunda"
      size="md"
      footer={
        <div className="flex w-full flex-col-reverse gap-2 sm:flex-row sm:justify-end">
          <Button variant="ghost" onClick={close}>
            Después
          </Button>
          <Button variant="primary" onClick={save}>
            Guardar
          </Button>
        </div>
      }
    >
      <div className="flex flex-col gap-5">
        <Field label="¿Cuántos años tienes?">
          {(props) => (
            <Input
              {...props}
              type="number"
              inputMode="numeric"
              min={13}
              max={120}
              value={age}
              onChange={(event) => setAge(event.target.value)}
              placeholder="20"
              className="measured w-28"
            />
          )}
        </Field>

        <div className="flex flex-col gap-2">
          <span className="text-aux text-text">¿Dónde vives?</span>
          <AddressField
            value={homeAddress.address}
            onChange={(address) => setHomeAddress({ address })}
            onPick={(details) => setHomeAddress({ address: details.address, lat: details.lat, lng: details.lng })}
          />
        </div>

        {others.length > 0 && (
          <div className="flex flex-col gap-3">
            <span className="text-aux text-text">¿Dónde quedan tus lugares?</span>
            {others.map((place) => (
              <div key={place.id} className="flex flex-col gap-1">
                <span className="text-micro text-muted">{place.name}</span>
                <AddressField
                  value={addresses[place.id]?.address ?? ''}
                  onChange={(address) => setAddresses((current) => ({ ...current, [place.id]: { address } }))}
                  onPick={(details) =>
                    setAddresses((current) => ({ ...current, [place.id]: { address: details.address, lat: details.lat, lng: details.lng } }))
                  }
                />
              </div>
            ))}
          </div>
        )}

        <Segmented<Energy>
          label="¿Cuándo tienes más energía para concentrarte?"
          value={energy}
          onChange={setEnergy}
          options={[
            { value: 'manana', label: 'Mañana' },
            { value: 'tarde', label: 'Tarde' },
            { value: 'noche', label: 'Noche' },
            { value: 'nose', label: 'No sé' },
          ]}
        />
      </div>
    </Modal>
  )
}
