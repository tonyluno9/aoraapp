import { defineConfig, mergeConfig } from 'vitest/config'
import viteConfig from './vite.config'

/** Medición de Aura con frases reales (evals/aura.eval.ts): aparte de las pruebas normales. */
export default mergeConfig(
  viteConfig,
  defineConfig({
    test: {
      include: ['evals/**/*.eval.ts'],
      environment: 'node',
      setupFiles: ['src/test/setup.ts'],
      env: { TZ: 'America/Mexico_City' },
      testTimeout: 10 * 60 * 1000,
    },
  }),
)
