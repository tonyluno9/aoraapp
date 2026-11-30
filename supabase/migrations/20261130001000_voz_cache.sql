-- AORA · Caché compartida de la voz generada (docs/15-voz.md §4.3).
-- Cada frase que la función `voz` genera se guarda una vez y se reutiliza para quien pida la misma
-- frase con el mismo tono y la misma voz: no se vuelve a generar ni gasta la cuota 'voz'.
-- Decisión del dueño (30-nov-2026): se guarda cualquier frase, aunque traiga el título de una
-- tarea ("Tienes dentista a las 5"): son frases comunes y el audio no dice de quién es. Sin
-- usuario: ni la fila ni el archivo guardan quién la pidió.
-- Solo la función (service role) lee y escribe: sin políticas para nadie más.

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('voz-cache', 'voz-cache', false, 2097152, array['audio/mpeg'])
on conflict (id) do nothing;

create table if not exists public.voz_cache (
  -- sha256 de "voz|modelo|tono|texto" en hex; el archivo es voz-cache/<key>.mp3.
  key text primary key check (key ~ '^[0-9a-f]{64}$'),
  text text not null check (char_length(text) <= 480),
  tono text not null,
  voice text not null,
  model text not null,
  bytes integer not null default 0,
  -- Cuántas veces se reutilizó: las más usadas pasan al catálogo grabado (scripts/generar-voz.mjs).
  hits integer not null default 0,
  created_at timestamptz not null default now(),
  last_used_at timestamptz not null default now()
);

create index if not exists voz_cache_hits_idx on public.voz_cache (hits desc);

alter table public.voz_cache enable row level security;
revoke all on public.voz_cache from anon, authenticated;

-- Suma un uso sin leer y escribir por separado.
create or replace function public.voz_cache_touch(p_key text)
returns void
language sql
security definer
set search_path = ''
as $$
  update public.voz_cache set hits = hits + 1, last_used_at = now() where key = p_key;
$$;

revoke all on function public.voz_cache_touch(text) from public, anon, authenticated;
grant execute on function public.voz_cache_touch(text) to service_role;
