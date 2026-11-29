/**
 * Dependencias externas de las Edge Functions, con versiones fijas (docs/08 §5 "Dependencias").
 * Todo import de npm:/jsr: pasa por aquí para actualizarlas en un solo lugar.
 */
export { createClient } from 'npm:@supabase/supabase-js@2.119.2'
export type { SupabaseClient, User } from 'npm:@supabase/supabase-js@2.119.2'

export { default as Anthropic } from 'npm:@anthropic-ai/sdk@1.14.0'
export { zodOutputFormat } from 'npm:@anthropic-ai/sdk@1.14.0/helpers/zod'
export { betaZodOutputFormat } from 'npm:@anthropic-ai/sdk@1.14.0/helpers/beta/zod'

// El SDK usa 'zod/v4'; se importa la misma entrada para compartir la instancia.
export { z } from 'npm:zod@4.6.7/v4'

// Web Push (RFC 8291 + VAPID RFC 8292) solo con WebCrypto: funciona en Supabase Edge Runtime.
export * as webpush from 'jsr:@negrel/webpush@0.5.0'
