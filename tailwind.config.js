/** @type {import('tailwindcss').Config} */

/**
 * Los colores salen de variables CSS (src/index.css) con los canales RGB, para que sigan
 * funcionando las opacidades (`bg-accent/90`, `border-muted/40`) en los dos temas.
 */
const token = (name) => `rgb(var(--${name}) / <alpha-value>)`

export default {
  content: ['./index.html', './src/**/*.{ts,tsx}'],
  theme: {
    extend: {
      screens: {
        nav: '900px',
      },
      colors: {
        ink: token('ink'),
        surface: token('surface'),
        elevated: token('elevated'),
        line: token('line'),
        lineStrong: token('line-strong'),
        text: token('text'),
        muted: token('muted'),
        accent: token('accent'),
        accent2: token('accent-2'),
        accentDim: token('accent-dim'),
        warn: token('warn'),
        warnDim: token('warn-dim'),
        danger: token('danger'),
        // Fondo detrás de modales y hojas: lleva su propia opacidad por tema.
        scrim: 'rgb(var(--scrim) / var(--scrim-alpha))',
      },
      fontFamily: {
        sans: ['"Host Grotesk"', 'system-ui', '-apple-system', 'Segoe UI', 'sans-serif'],
        // Lo que la app midió: porcentajes, horas y duraciones. Nunca en títulos, etiquetas ni botones.
        mono: ['"Atkinson Hyperlegible Mono"', 'ui-monospace', 'monospace'],
      },
      fontSize: {
        title: ['28px', { lineHeight: '34px', letterSpacing: '-0.02em' }],
        subtitle: ['20px', { lineHeight: '28px', letterSpacing: '-0.01em' }],
        body: ['16px', { lineHeight: '24px' }],
        aux: ['13px', { lineHeight: '18px' }],
        micro: ['11px', { lineHeight: '16px' }],
      },
      fontWeight: {
        normal: '400',
        medium: '500',
      },
      borderRadius: {
        card: '12px',
        button: '14px',
        modal: '16px',
      },
      boxShadow: {
        modal: 'var(--shadow-modal)',
        card: 'var(--shadow-card)',
      },
      transitionTimingFunction: {
        out: 'cubic-bezier(0.16, 1, 0.3, 1)',
      },
      keyframes: {
        'fade-in': {
          from: { opacity: '0', transform: 'translateY(8px)' },
          to: { opacity: '1', transform: 'translateY(0)' },
        },
        breathe: {
          '0%, 100%': { transform: 'scale(1)', opacity: '0.55' },
          '50%': { transform: 'scale(1.08)', opacity: '1' },
        },
      },
      animation: {
        'fade-in': 'fade-in 250ms cubic-bezier(0.16, 1, 0.3, 1) both',
        breathe: 'breathe 1.8s cubic-bezier(0.45, 0, 0.55, 1) infinite',
      },
    },
  },
  plugins: [],
}
