-- Lo que Aura sabe de la persona (docs/09 §4.4b): notas cortas que la persona ve, corrige y
-- borra en Ajustes, y el permiso para que Aura aprenda. Viven en sus preferencias (RLS: solo ella).
-- Los tiempos reales aprendidos usan la columna que ya existía: preferences.learned_durations.

alter table public.preferences
  add column if not exists aura_memory jsonb not null default '[]'::jsonb
    check (jsonb_typeof(aura_memory) = 'array' and jsonb_array_length(aura_memory) <= 60),
  add column if not exists memory_enabled boolean not null default true;
