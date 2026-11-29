import { defineConfig, mergeConfig } from 'vitest/config'
import viteConfig from './vite.config'

export default mergeConfig(
  viteConfig,
  defineConfig({
    test: {
      include: ['src/**/*.test.ts', 'supabase/functions/**/*.test.ts'],
      environment: 'node',
      setupFiles: ['src/test/setup.ts'],
      // Fechas y horas se prueban siempre en la zona de la app, sin importar la máquina.
      env: { TZ: 'America/Mexico_City' },
    },
  }),
)
