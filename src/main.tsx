import React from 'react'
import ReactDOM from 'react-dom/client'
import App from './App'
import { ErrorBoundary } from './components/layout/ErrorBoundary'
import { CLOUD_ENABLED } from './lib/cloud/mode'
import './index.css'

ReactDOM.createRoot(document.getElementById('root') as HTMLElement).render(
  <React.StrictMode>
    <ErrorBoundary>
      <App />
    </ErrorBoundary>
  </React.StrictMode>,
)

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
