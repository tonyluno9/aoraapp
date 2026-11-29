import React from 'react'
import ReactDOM from 'react-dom/client'
import App from './App'
import { ErrorBoundary } from './components/layout/ErrorBoundary'
import { CLOUD_ENABLED } from './lib/cloud/mode'
import './index.css'

/**
 * Al volver de Google o Apple, Supabase regresa a la app con `?code=…`. Ese código hay que
 * canjearlo ANTES de mostrar pantallas: si no, la guardia de rutas manda a la bienvenida, el
 * código se pierde de la dirección y la persona nunca entra.
 */
async function finishOAuthReturn(): Promise<void> {
  if (!CLOUD_ENABLED) return
  const params = new URLSearchParams(window.location.search)
  const hash = new URLSearchParams(window.location.hash.replace(/^#/, ''))
  const error = params.get('error_description') ?? hash.get('error_description')
  if (error) {
    // Lo muestra la pantalla de entrar.
    sessionStorage.setItem('aoraa-auth-error', error)
  }
  if (!params.has('code') && !hash.has('access_token')) return
  try {
    const { getSupabase } = await import('./lib/cloud/supabase')
    const client = await getSupabase()
    // getSession espera a que el cliente termine de leer el código de la dirección.
    await client?.auth.getSession()
  } catch (problem) {
    console.error('No se pudo terminar el acceso', problem)
    sessionStorage.setItem('aoraa-auth-error', 'No pude terminar el acceso. Intenta otra vez.')
  }
}

void finishOAuthReturn().finally(() => {
  ReactDOM.createRoot(document.getElementById('root') as HTMLElement).render(
    <React.StrictMode>
      <ErrorBoundary>
        <App />
      </ErrorBoundary>
    </React.StrictMode>,
  )
})

// App instalable: el service worker solo en producción (en desarrollo estorba a Vite) y en la
// misma ruta base que la app (GitHub Pages usa /aoraapp/).
if (import.meta.env.PROD && 'serviceWorker' in navigator) {
  const base = import.meta.env.BASE_URL
  window.addEventListener('load', () => {
    navigator.serviceWorker.register(`${base}sw.js`, { scope: base }).catch((error: unknown) => {
      console.warn('No se pudo registrar el service worker', error)
    })
  })
}

// Modo nube: cuentas y sincronización. En modo local este código ni se descarga.
if (CLOUD_ENABLED) {
  void import('./lib/cloud/sync').then(({ startCloudSync }) => startCloudSync())
}
