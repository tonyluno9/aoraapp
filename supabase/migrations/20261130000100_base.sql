-- AORAA · 0100 · Base: extensiones, planes, perfiles, preferencias y disponibilidad.
-- Fuente: docs/03-arquitectura.md §5 y docs/04-ia.md §8.
-- Convenciones:
--   * Todo en el esquema public; user_id referencia auth.users con borrado en cascada.
--   * Tiempos en timestamptz (UTC); minutos del día en smallint (0–1439) en la zona del perfil.
--   * Las funciones security definer fijan search_path = '' y usan nombres calificados.

-- ── Extensiones ─────────────────────────────────────────────────────────────
create extension if not exists citext with schema extensions;
create extension if not exists pgcrypto with schema extensions;
-- pg_cron vive en pg_catalog en Supabase; pg_net en extensions.
create extension if not exists pg_cron with schema pg_catalog;
create extension if not exists pg_net with schema extensions;

-- ── Utilidades ──────────────────────────────────────────────────────────────

-- Actualiza updated_at en cada update.
create or replace function public.set_updated_at()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  new.updated_at := now();
  return new;
end;
$$;

-- Impide cambiar el dueño de una fila (user_id) una vez creada.
create or replace function public.prevent_user_id_change()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if new.user_id is distinct from old.user_id then
    raise exception 'No se puede cambiar el dueño de la fila' using errcode = '42501';
  end if;
  return new;
end;
$$;

-- ── Planes ──────────────────────────────────────────────────────────────────

create table public.plans (
  id text primary key check (id in ('anonimo', 'gratis', 'pro')),
  name text not null,
  price_mxn_month numeric(10, 2) not null default 0 check (price_mxn_month >= 0),
  active boolean not null default true,
  created_at timestamptz not null default now()
);

comment on table public.plans is 'Catálogo de planes (docs/07). Solo lo escribe el servicio o el SQL Editor.';

-- Filas mínimas para que el trigger de alta de usuarios funcione aunque no se haya
-- cargado seed.sql. El seed vuelve a escribirlas con sus precios.
insert into public.plans (id, name, price_mxn_month) values
  ('anonimo', 'Sin cuenta', 0),
  ('gratis', 'Gratis', 0),
  ('pro', 'Pro', 99)
on conflict (id) do nothing;

-- Cuotas por plan, bolsa y periodo (docs/04 §8). Sin fila para una bolsa = 0 (falla cerrado).
create table public.plan_quotas (
  plan_id text not null references public.plans (id) on delete cascade,
  action text not null check (action in (
    'frase', 'replan', 'analyze_day', 'escalation', 'weekly_review', 'travel', 'travel_traffic', 'all'
  )),
  period text not null check (period in ('minuto', 'dia', 'semana', 'mes')),
  -- null solo en la fila del tope de costo (action = 'all', period = 'mes').
  limit_count integer check (limit_count is null or limit_count >= 0),
  cost_cap_usd numeric(10, 4) check (cost_cap_usd is null or cost_cap_usd >= 0),
  primary key (plan_id, action, period),
  constraint plan_quotas_limit_required check (
    limit_count is not null or (action = 'all' and period = 'mes')
  ),
  constraint plan_quotas_cost_only_all_mes check (
    cost_cap_usd is null or (action = 'all' and period = 'mes')
  )
);

comment on table public.plan_quotas is 'Límites por plan. Se cambian con update sin desplegar código.';

-- ── Perfiles ────────────────────────────────────────────────────────────────

create table public.profiles (
  id uuid primary key references auth.users (id) on delete cascade,
  display_name text check (display_name is null or char_length(display_name) <= 80),
  age smallint check (age is null or age between 13 and 120),
  timezone text not null default 'America/Mexico_City' check (char_length(timezone) <= 64),
  occupation text check (occupation is null or char_length(occupation) <= 80),
  -- Columnas solo de servicio (sin grant de update al cliente, ver 0600).
  plan_id text not null default 'gratis' references public.plans (id),
  plan_renews_at timestamptz,
  billing_provider text,
  billing_customer_id text,
  billing_subscription_id text,
  trial_started_at timestamptz,
  -- Sueño.
  sleep_target_min smallint not null default 480 check (sleep_target_min between 180 and 900),
  sleep_start_min smallint not null default 1380 check (sleep_start_min between 0 and 1439),
  wake_min smallint not null default 420 check (wake_min between 0 and 1439),
  sleep_overrides jsonb not null default '{}'::jsonb check (jsonb_typeof(sleep_overrides) = 'object'),
  -- Ubicación.
  auto_complete_on_arrival text not null default 'preguntar'
    check (auto_complete_on_arrival in ('preguntar', 'automatico')),
  location_enabled boolean not null default false,
  home_place_id uuid, -- FK a places en 0200
  guardian_consent_at timestamptz,
  onboarded_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index profiles_plan_idx on public.profiles (plan_id) where plan_id <> 'gratis';

create trigger profiles_updated_at before update on public.profiles
  for each row execute function public.set_updated_at();

-- ── Preferencias ────────────────────────────────────────────────────────────

create table public.preferences (
  user_id uuid primary key references auth.users (id) on delete cascade,
  theme text not null default 'sistema' check (theme in ('sistema', 'claro', 'oscuro')),
  gap_min smallint not null default 10 check (gap_min between 0 and 120),
  focus_block_min smallint not null default 90 check (focus_block_min between 15 and 480),
  break_every_min smallint not null default 120 check (break_every_min between 15 and 720),
  break_min smallint not null default 15 check (break_min between 0 and 120),
  default_travel_min smallint not null default 15 check (default_travel_min between 5 and 60),
  arrival_buffer_min smallint not null default 5 check (arrival_buffer_min between 0 and 60),
  peak_multiplier numeric(3, 2) not null default 1.40 check (peak_multiplier between 1 and 3),
  preferred_windows jsonb not null default '{}'::jsonb check (jsonb_typeof(preferred_windows) = 'object'),
  learned_durations jsonb not null default '{}'::jsonb check (jsonb_typeof(learned_durations) = 'object'),
  notification_settings jsonb not null default '{}'::jsonb check (jsonb_typeof(notification_settings) = 'object'),
  ai_enabled boolean not null default true, -- "No usar IA" (docs/08 §8)
  ai_weekly_review boolean not null default true,
  updated_at timestamptz not null default now()
);

create trigger preferences_updated_at before update on public.preferences
  for each row execute function public.set_updated_at();

-- ── Disponibilidad ──────────────────────────────────────────────────────────

create table public.availability (
  user_id uuid primary key references auth.users (id) on delete cascade,
  days smallint[] not null default '{1,2,3,4,5}' check (days <@ '{0,1,2,3,4,5,6}'::smallint[]),
  start_min smallint not null default 420 check (start_min between 0 and 1439),
  end_min smallint not null default 1320 check (end_min between 1 and 1440),
  updated_at timestamptz not null default now(),
  constraint availability_range check (end_min > start_min)
);

create trigger availability_updated_at before update on public.availability
  for each row execute function public.set_updated_at();

-- ── Alta de usuarios ────────────────────────────────────────────────────────

-- Crea perfil, preferencias y disponibilidad al registrarse (incluidos anónimos).
create or replace function public.handle_new_user()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  insert into public.profiles (id, plan_id, display_name)
  values (
    new.id,
    case when coalesce(new.is_anonymous, false) then 'anonimo' else 'gratis' end,
    nullif(left(coalesce(new.raw_user_meta_data ->> 'full_name', new.raw_user_meta_data ->> 'name', ''), 80), '')
  )
  on conflict (id) do nothing;

  insert into public.preferences (user_id) values (new.id) on conflict (user_id) do nothing;
  insert into public.availability (user_id) values (new.id) on conflict (user_id) do nothing;
  return new;
end;
$$;

create trigger on_auth_user_created
  after insert on auth.users
  for each row execute function public.handle_new_user();

-- Una cuenta anónima que se vuelve permanente pasa de 'anonimo' a 'gratis'.
create or replace function public.handle_user_converted()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if coalesce(old.is_anonymous, false) and not coalesce(new.is_anonymous, false) then
    update public.profiles set plan_id = 'gratis' where id = new.id and plan_id = 'anonimo';
  end if;
  return new;
end;
$$;

create trigger on_auth_user_converted
  after update of is_anonymous on auth.users
  for each row execute function public.handle_user_converted();

revoke execute on function public.handle_new_user() from public, anon, authenticated;
revoke execute on function public.handle_user_converted() from public, anon, authenticated;
