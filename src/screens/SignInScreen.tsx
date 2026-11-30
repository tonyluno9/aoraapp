import { useEffect, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { Button, Field, Input } from '@/components/ui'
import { Logo } from '@/components/brand/Logo'
import { MonogramGlyph } from '@/integrations/icons'
import { useAppStore } from '@/store/useAppStore'
import { CLOUD_ENABLED } from '@/lib/cloud/mode'
import { linkEmail, linkIdentity, signInWithApple, signInWithEmail, signInWithGoogle, type AuthResult } from '@/lib/cloud/auth'
import { useCloudSession } from '@/lib/cloud/useCloudSession'

export function SignInScreen() {
  return CLOUD_ENABLED ? <CloudSignIn /> : <DemoSignIn />
}

/**
 * Acceso real (modo nube): Google, Apple o enlace por correo. La cuenta es obligatoria: ya no hay
 * "Probar sin cuenta". Quien todavía tiene una sesión de prueba la vuelve cuenta aquí y conserva
 * lo que hizo (se vincula al mismo usuario).
 */
function CloudSignIn() {
  const navigate = useNavigate()
  const { anonymous } = useCloudSession()
  const authed = useAppStore((state) => state.authed)
  const scheduleConfigured = useAppStore((state) => state.scheduleConfigured)
  const [email, setEmail] = useState('')
  const [busy, setBusy] = useState<'correo' | 'google' | 'apple' | null>(null)
  const [message, setMessage] = useState<{ ok: boolean; text: string } | null>(() => {
    // Si Google o Apple regresaron con error (por ejemplo, cancelaste), se muestra aquí.
    const error = sessionStorage.getItem('aoraa-auth-error')
    return error ? { ok: false, text: `No se pudo entrar: ${error}` } : null
  })

  // Se borra después de mostrarlo (no en el inicializador: React lo puede llamar dos veces).
  useEffect(() => {
    sessionStorage.removeItem('aoraa-auth-error')
  }, [])

  // La sesión llega por el enlace o al volver de Google/Apple: la sincronización marca `authed`.
  useEffect(() => {
    if (authed) navigate(scheduleConfigured ? '/hoy' : '/configurar-horario', { replace: true })
  }, [authed, navigate, scheduleConfigured])

  const run = async (kind: NonNullable<typeof busy>, action: () => Promise<AuthResult>) => {
    setBusy(kind)
    setMessage(null)
    const result = await action()
    setBusy(null)
    if (result.message) setMessage({ ok: result.ok, text: result.message })
  }

  return (
    <div className="flex min-h-screen items-center justify-center px-6 py-10">
      <div className="flex w-full max-w-sm flex-col gap-8">
        <div className="flex flex-col items-center gap-6 text-center">
          <Logo />
          <div className="flex flex-col gap-2">
            <h1 className="text-title font-medium text-text">{anonymous ? 'Crea tu cuenta para seguir' : 'Entra a tu semana'}</h1>
            <p className="text-aux text-muted">
              {anonymous ? 'Lo que ya hiciste se queda contigo. Necesitas cuenta para usar AORA.' : 'Tú dilo, AORA lo acomoda.'}
            </p>
          </div>
        </div>

        <div className="flex flex-col gap-2">
          <Button size="lg" fullWidth loading={busy === 'google'} onClick={() => void run('google', anonymous ? () => linkIdentity('google') : signInWithGoogle)}>
            <MonogramGlyph letter="G" className="h-4 w-4" />
            Continuar con Google
          </Button>
          <Button size="lg" fullWidth loading={busy === 'apple'} onClick={() => void run('apple', anonymous ? () => linkIdentity('apple') : signInWithApple)}>
            <MonogramGlyph letter="A" className="h-4 w-4" />
            Continuar con Apple
          </Button>
        </div>

        <div className="flex items-center gap-3">
          <span className="h-px flex-1 bg-line" aria-hidden="true" />
          <span className="text-micro text-muted">o con tu correo</span>
          <span className="h-px flex-1 bg-line" aria-hidden="true" />
        </div>

        <form
          className="flex flex-col gap-4"
          onSubmit={(event) => {
            event.preventDefault()
            void run('correo', () => (anonymous ? linkEmail(email) : signInWithEmail(email)))
          }}
        >
          <Field label="Correo" hint="Te mando un enlace para entrar, sin contraseña.">
            {(props) => (
              <Input
                {...props}
                type="email"
                autoComplete="email"
                value={email}
                onChange={(event) => setEmail(event.target.value)}
              />
            )}
          </Field>
          <Button type="submit" variant="primary" size="lg" fullWidth loading={busy === 'correo'}>
            Mándame el enlace
          </Button>
        </form>

        {message && (
          <p role="status" className={message.ok ? 'text-aux text-text' : 'text-aux text-warn'}>
            {message.text}
          </p>
        )}

        <p className="text-center text-micro text-muted">
          Necesitas una cuenta para usar AORA: así tus tareas y lo que Aura sabe de ti se guardan y te siguen a cualquier teléfono.
        </p>
      </div>
    </div>
  )
}

/** Acceso simulado (modo local, como siempre). */
function DemoSignIn() {
  const navigate = useNavigate()
  const signIn = useAppStore((state) => state.signIn)
  const scheduleConfigured = useAppStore((state) => state.scheduleConfigured)
  const seedEmail = useAppStore((state) => state.user.email)

  const [email, setEmail] = useState(seedEmail)
  const [password, setPassword] = useState('')
  const [errors, setErrors] = useState<{ email?: string; password?: string }>({})

  const enter = (from: 'correo' | 'google' | 'apple') => {
    if (from === 'correo') {
      const next: typeof errors = {}
      if (email.trim().length === 0) next.email = 'Escribe tu correo.'
      if (password.trim().length === 0) next.password = 'Escribe tu contraseña.'
      setErrors(next)
      if (Object.keys(next).length > 0) return
    }

    signIn(from === 'correo' ? email : seedEmail)
    navigate(scheduleConfigured ? '/hoy' : '/configurar-horario')
  }

  return (
    <div className="flex min-h-screen items-center justify-center px-6 py-10">
      <div className="flex w-full max-w-sm flex-col gap-8">
        <div className="flex flex-col items-center gap-6 text-center">
          <Logo />
          <div className="flex flex-col gap-2">
            <h1 className="text-title font-medium text-text">Entra a tu semana</h1>
            <p className="text-aux text-muted">Tú dilo, AORA lo acomoda.</p>
          </div>
        </div>

        <form
          className="flex flex-col gap-4"
          onSubmit={(event) => {
            event.preventDefault()
            enter('correo')
          }}
        >
          <Field label="Correo" error={errors.email}>
            {(props) => (
              <Input
                {...props}
                type="email"
                autoComplete="email"
                placeholder="marcelo@correo.com"
                value={email}
                onChange={(event) => {
                  setEmail(event.target.value)
                  setErrors((current) => ({ ...current, email: undefined }))
                }}
              />
            )}
          </Field>

          <Field label="Contraseña" error={errors.password}>
            {(props) => (
              <Input
                {...props}
                type="password"
                autoComplete="current-password"
                placeholder="Cualquiera sirve en la demo"
                value={password}
                onChange={(event) => {
                  setPassword(event.target.value)
                  setErrors((current) => ({ ...current, password: undefined }))
                }}
              />
            )}
          </Field>

          <Button type="submit" variant="primary" size="lg" fullWidth>
            Entrar
          </Button>
        </form>

        <div className="flex items-center gap-3">
          <span className="h-px flex-1 bg-line" aria-hidden="true" />
          <span className="text-micro text-muted">o entra con</span>
          <span className="h-px flex-1 bg-line" aria-hidden="true" />
        </div>

        <div className="flex flex-col gap-2">
          <Button size="lg" fullWidth onClick={() => enter('google')}>
            <MonogramGlyph letter="G" className="h-4 w-4" />
            Continuar con Google
          </Button>
          <Button size="lg" fullWidth onClick={() => enter('apple')}>
            <MonogramGlyph letter="A" className="h-4 w-4" />
            Continuar con Apple
          </Button>
        </div>

        <p className="text-center text-micro text-muted">
          Prototipo de demostración: no se validan credenciales ni se envía nada.
        </p>
      </div>
    </div>
  )
}
