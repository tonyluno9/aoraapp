-- AORAA · 0500 · Notificaciones push, avisos programados, recordatorios por lugar y repaso semanal.
-- Fuente: docs/03 §5, §7.6; docs/05 §9; docs/06 §6 y §8.

create table public.push_subscriptions (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users (id) on delete cascade,
  endpoint text not null unique check (endpoint ~ '^https://' and char_length(endpoint) <= 2048),
  p256dh text not null check (char_length(p256dh) <= 200),
  auth text not null check (char_length(auth) <= 100),
  user_agent text check (user_agent is null or char_length(user_agent) <= 300),
  failures smallint not null default 0,
  last_used_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index push_subscriptions_user_idx on public.push_subscriptions (user_id);

create trigger push_subscriptions_updated_at before update on public.push_subscriptions
  for each row execute function public.set_updated_at();
create trigger push_subscriptions_owner before update on public.push_subscriptions
  for each row execute function public.prevent_user_id_change();

-- Avisos programados. El cliente los crea/cancela; notify (servicio) los envía y marca sent_at.
-- dedupe_key es único por persona ('<task_id>:sal_ahora'); upsert con on conflict (user_id, dedupe_key).
create table public.notifications (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users (id) on delete cascade,
  task_id uuid references public.tasks (id) on delete cascade,
  kind text not null check (kind in (
    'recordatorio', 'sal_pronto', 'sal_ahora', 'llegada', 'cercania', 'sobrecarga_manana',
    'resumen', 'repaso', 'compartida', 'conflicto'
  )),
  send_at timestamptz not null,
  sent_at timestamptz,
  canceled_at timestamptz,
  -- { title, body, url, tag?, mode?, destination_place_id?, travel_min? }
  payload jsonb not null check (
    jsonb_typeof(payload) = 'object'
    and payload ? 'title'
    and char_length(payload::text) <= 4000
  ),
  dedupe_key text not null check (char_length(dedupe_key) <= 200),
  attempts smallint not null default 0,
  -- notify reserva el aviso 2 min para que dos ejecuciones no lo manden dos veces.
  claimed_until timestamptz,
  traffic_checked_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (user_id, dedupe_key)
);

create index notifications_due_idx on public.notifications (send_at)
  where sent_at is null and canceled_at is null;
create index notifications_task_idx on public.notifications (task_id) where task_id is not null;

create trigger notifications_updated_at before update on public.notifications
  for each row execute function public.set_updated_at();
create trigger notifications_owner before update on public.notifications
  for each row execute function public.prevent_user_id_change();

create table public.location_reminders (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users (id) on delete cascade,
  task_id uuid references public.tasks (id) on delete cascade,
  place_id uuid references public.places (id) on delete cascade,
  trigger text not null check (trigger in ('cerca', 'al_llegar', 'al_salir', 'en_ruta')),
  radius_m integer not null default 300 check (radius_m between 50 and 2000),
  message text not null check (char_length(message) between 1 and 200),
  active boolean not null default true,
  cooldown_min smallint not null default 240 check (cooldown_min between 0 and 10080),
  last_fired_at timestamptz,
  valid_until timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index location_reminders_user_active_idx on public.location_reminders (user_id) where active;

create trigger location_reminders_updated_at before update on public.location_reminders
  for each row execute function public.set_updated_at();
create trigger location_reminders_owner before update on public.location_reminders
  for each row execute function public.prevent_user_id_change();

create table public.weekly_reviews (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users (id) on delete cascade,
  week_start date not null,
  stats jsonb not null default '{}'::jsonb,
  -- Texto final mostrado (plantilla o IA).
  summary text check (summary is null or char_length(summary) <= 2000),
  -- Salida estructurada de la IA: { headline, wins, watch, next_week_tip }.
  content jsonb,
  ai_batch_id text references public.ai_batches (id) on delete set null,
  status text not null default 'calculado' check (status in ('calculado', 'en_batch', 'listo', 'sin_ia')),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (user_id, week_start)
);

create index weekly_reviews_batch_idx on public.weekly_reviews (ai_batch_id) where ai_batch_id is not null;

create trigger weekly_reviews_updated_at before update on public.weekly_reviews
  for each row execute function public.set_updated_at();

-- Al completar o borrar una tarea, se cancelan sus avisos pendientes (respaldo del cliente).
create or replace function public.cancel_task_notifications()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if (new.completed_at is not null and old.completed_at is null)
     or (new.deleted_at is not null and old.deleted_at is null) then
    update public.notifications n
       set canceled_at = now()
     where n.task_id = new.id and n.sent_at is null and n.canceled_at is null;
    update public.location_reminders r
       set active = false
     where r.task_id = new.id and r.active;
  end if;
  return null;
end;
$$;

create trigger tasks_cancel_notifications
  after update of completed_at, deleted_at on public.tasks
  for each row execute function public.cancel_task_notifications();

revoke execute on function public.cancel_task_notifications() from public, anon, authenticated;

-- Reserva los avisos que toca mandar (send_at ≤ ahora + 1 min) con for update skip locked, para
-- que dos ejecuciones de notify no tomen los mismos. Solo service_role.
create or replace function public.claim_due_notifications(p_limit integer default 500)
returns setof public.notifications
language sql
security definer
set search_path = ''
as $$
  update public.notifications n
     set attempts = n.attempts + 1,
         claimed_until = now() + interval '2 minutes'
   where n.id in (
     select d.id
       from public.notifications d
      where d.send_at <= now() + interval '1 minute'
        and d.sent_at is null
        and d.canceled_at is null
        and d.attempts < 5
        and (d.claimed_until is null or d.claimed_until < now())
      order by d.send_at
      limit greatest(1, least(coalesce(p_limit, 500), 1000))
      for update skip locked
   )
  returning n.*;
$$;

revoke execute on function public.claim_due_notifications(integer) from public, anon, authenticated;
grant execute on function public.claim_due_notifications(integer) to service_role;
