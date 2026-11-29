-- AORAA · 0300 · Integraciones: conexiones, tokens cifrados, vínculos externos, estados de OAuth,
-- cola de salida hacia los proveedores e idempotencia de webhooks. Fuente: docs/05.

create table public.integrations (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users (id) on delete cascade,
  -- Mismos ids que IntegrationProvider en supabase/functions/_shared/contracts.ts.
  provider text not null check (provider in (
    'google_calendar', 'google_classroom', 'google_tasks', 'microsoft',
    'notion', 'todoist', 'apple_caldav', 'apple_ics'
  )),
  status text not null default 'conectando' check (status in ('conectando', 'conectada', 'error', 'revocada')),
  account_label text check (account_label is null or char_length(account_label) <= 200),
  scopes text[] not null default '{}',
  -- Calendarios elegidos, base de Notion y mapeo de propiedades, proyecto de Todoist, etc.
  settings jsonb not null default '{}'::jsonb check (jsonb_typeof(settings) = 'object'),
  last_synced_at timestamptz,
  last_error text check (last_error is null or char_length(last_error) <= 500),
  error_count smallint not null default 0,
  next_retry_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (user_id, provider)
);

create index integrations_poll_idx on public.integrations (provider, status);

create trigger integrations_updated_at before update on public.integrations
  for each row execute function public.set_updated_at();
create trigger integrations_owner before update on public.integrations
  for each row execute function public.prevent_user_id_change();

-- Secretos y estado de sincronización. Sin políticas RLS: solo service_role.
create table public.integration_tokens (
  integration_id uuid primary key references public.integrations (id) on delete cascade,
  user_id uuid not null references auth.users (id) on delete cascade,
  -- Formato: key_version(1) | iv(12) | ciphertext | tag(16). AAD = integration_id (docs/08 §4).
  access_token_enc bytea,
  refresh_token_enc bytea,
  token_expires_at timestamptz,
  key_version smallint not null default 1,
  -- syncToken (Google), deltaLink (Graph), sync_token (Todoist), last_edited_time (Notion),
  -- sync-token (CalDAV), calendario AORAA creado, etc.
  sync_state jsonb not null default '{}'::jsonb,
  -- Canal de webhook vivo: { id, resource_id, expires_at }.
  watch jsonb,
  -- sha256 del token del feed ICS (solo apple_ics).
  feed_token_hash text unique,
  updated_at timestamptz not null default now()
);

create index integration_tokens_user_idx on public.integration_tokens (user_id);
create index integration_tokens_watch_channel_idx on public.integration_tokens ((watch ->> 'id'))
  where watch is not null;

create trigger integration_tokens_updated_at before update on public.integration_tokens
  for each row execute function public.set_updated_at();

-- Vínculo tarea AORAA ↔ elemento externo.
create table public.external_links (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users (id) on delete cascade,
  integration_id uuid not null references public.integrations (id) on delete cascade,
  task_id uuid references public.tasks (id) on delete set null,
  external_id text not null check (char_length(external_id) <= 1024),
  external_parent_id text check (external_parent_id is null or char_length(external_parent_id) <= 1024),
  etag text,
  external_updated_at timestamptz,
  last_synced_hash text,
  direction text not null default 'entrada' check (direction in ('entrada', 'salida', 'ambos')),
  -- Conflicto pendiente de decidir: { reason, local, remote, detected_at }.
  conflict jsonb,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (integration_id, external_id)
);

create index external_links_task_idx on public.external_links (task_id) where task_id is not null;
create index external_links_user_idx on public.external_links (user_id);
create index external_links_conflict_idx on public.external_links (user_id) where conflict is not null;

create trigger external_links_updated_at before update on public.external_links
  for each row execute function public.set_updated_at();

-- Estados de OAuth (10 min, un solo uso). Sin políticas RLS.
create table public.oauth_states (
  state text primary key,
  user_id uuid not null references auth.users (id) on delete cascade,
  provider text not null,
  code_verifier text,
  redirect_to text,
  expires_at timestamptz not null default (now() + interval '10 minutes'),
  created_at timestamptz not null default now()
);

create index oauth_states_expires_idx on public.oauth_states (expires_at);

-- Cola de salida AORAA → proveedor, una fila por tarea y por integración de dos sentidos. La
-- llena un trigger de tasks; la vacían las funciones sync-* (cron aoraa-sync-push cada minuto,
-- solo si hay filas). Sin FK a tasks: un borrado definitivo también debe llegar al proveedor
-- (external_id se copia del vínculo antes de borrar). Sin políticas RLS.
create table public.sync_queue (
  task_id uuid not null,
  integration_id uuid not null references public.integrations (id) on delete cascade,
  user_id uuid not null references auth.users (id) on delete cascade,
  op text not null check (op in ('upsert', 'delete')),
  external_id text,
  enqueued_at timestamptz not null default now(),
  attempts smallint not null default 0,
  last_error text,
  primary key (task_id, integration_id)
);

create index sync_queue_integration_idx on public.sync_queue (integration_id, enqueued_at);

-- Idempotencia de webhooks (docs/08 §5). Sin políticas RLS.
create table public.webhook_events (
  provider text not null,
  event_id text not null,
  received_at timestamptz not null default now(),
  primary key (provider, event_id)
);

create index webhook_events_received_idx on public.webhook_events (received_at);

-- Encola cambios de tareas AORAA (no bloqueadas) hacia cada integración de dos sentidos.
-- No encola lo que escribe el propio servicio (las funciones sync-*), para no hacer eco.
-- Insert/update: AFTER (op 'delete' si se borró lógicamente). Delete: BEFORE, para copiar el
-- external_id del vínculo antes de que la FK lo suelte.
create or replace function public.enqueue_task_sync()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_claims jsonb := nullif(current_setting('request.jwt.claims', true), '')::jsonb;
  v_row public.tasks;
  v_op text;
begin
  if tg_op = 'DELETE' then
    v_row := old;
    v_op := 'delete';
  else
    v_row := new;
    v_op := case when new.deleted_at is not null then 'delete' else 'upsert' end;
  end if;

  if coalesce(v_claims ->> 'role', '') = 'service_role' or v_row.locked then
    return case when tg_op = 'DELETE' then old else null end;
  end if;

  insert into public.sync_queue (task_id, integration_id, user_id, op, external_id)
  select v_row.id, i.id, v_row.user_id, v_op,
         (select l.external_id from public.external_links l
           where l.integration_id = i.id and l.task_id = v_row.id limit 1)
    from public.integrations i
   where i.user_id = v_row.user_id
     and i.status = 'conectada'
     and i.provider in ('google_calendar', 'microsoft', 'notion', 'todoist', 'apple_caldav')
  on conflict (task_id, integration_id) do update
    set op = excluded.op,
        external_id = coalesce(excluded.external_id, public.sync_queue.external_id),
        enqueued_at = now(),
        attempts = 0,
        last_error = null;

  return case when tg_op = 'DELETE' then old else null end;
end;
$$;

create trigger tasks_enqueue_sync
  after insert or update on public.tasks
  for each row execute function public.enqueue_task_sync();

create trigger tasks_enqueue_sync_delete
  before delete on public.tasks
  for each row execute function public.enqueue_task_sync();

revoke execute on function public.enqueue_task_sync() from public, anon, authenticated;
