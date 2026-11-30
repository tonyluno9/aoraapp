import { Card, Toggle } from '@/components/ui'
import { ListeningRing } from '@/components/brand/ListeningRing'
import { useAppStore } from '@/store/useAppStore'
import { useVoiceStore } from '@/store/useVoiceStore'
import { speechSupported } from '@/lib/speech'
import { canSpeak } from '@/lib/voice/speak'
import { VOICE_COPY, isLive } from './Assistant'

/** "Escuchar siempre" (docs/09 §4.4 y docs/08): qué hace, dónde va el audio y cómo apagarlo. */
export function VoiceSettingsCard() {
  const enabled = useAppStore((state) => state.voiceAlways)
  const setEnabled = useAppStore((state) => state.setVoiceAlways)
  const replies = useAppStore((state) => state.voiceReplies)
  const setReplies = useAppStore((state) => state.setVoiceReplies)
  const status = useVoiceStore((state) => state.status)
  const local = useVoiceStore((state) => state.local)
  const supported = speechSupported()

  return (
    <Card className="flex flex-col gap-4">
      <div className="flex items-start gap-4">
        <ListeningRing size={40} live={isLive(status)} awake={status === 'atento'} />
        <div className="flex min-w-0 flex-1 flex-col gap-1">
          <p className="text-body text-text">Aura: escuchar siempre</p>
          <p className="text-aux text-muted">
            Con la app abierta, te escucho y espero mi nombre: «Aura, muéstrame mi calendario», «Aura, cambia a modo
            día», «Aura, el viernes entrego el reporte». Si cierras o escondes la app, dejo de escuchar.
          </p>
        </div>
        <Toggle
          checked={enabled}
          onChange={setEnabled}
          label="Escuchar siempre con la app abierta"
          disabled={!supported}
        />
      </div>
      <div className="flex items-center justify-between gap-4 border-t border-line pt-3">
        <span className="flex flex-col">
          <span className="text-aux text-text">Contestar en voz alta</span>
          <span className="text-micro text-muted">«Aquí está tu semana», con la voz de tu navegador</span>
        </span>
        <Toggle checked={replies} onChange={setReplies} label="Aura contesta en voz alta" disabled={!canSpeak()} />
      </div>
      <p className="border-t border-line pt-3 text-aux text-muted">
        {!supported
          ? 'Este navegador no reconoce voz. Prueba con Chrome, Edge o Safari.'
          : enabled && local
            ? 'Tu navegador reconoce la voz en este equipo: el audio no sale de aquí y AORA no lo guarda.'
            : 'El reconocimiento lo hace tu navegador; en Chrome y Edge pasa por el servicio de voz de Google mientras escucha. AORA no guarda ni recibe el audio, solo el texto del pedido.'}
      </p>
      {enabled && status === 'bloqueado' && <p className="text-aux text-warn">{VOICE_COPY.bloqueado.hint}</p>}
    </Card>
  )
}
