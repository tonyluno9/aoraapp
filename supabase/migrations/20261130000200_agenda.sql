-- AORAA · 0200 · Agenda: lugares, transporte, traslados, recursos, restricciones, tareas,
-- tareas compartidas y sueño. Fuente: docs/03 §5, docs/06.
-- Los medios de transporte en la base usan los nombres de docs/03 §5.1:
--   coche | moto | transporte_publico | bici | a_pie
-- El contrato de las funciones (TravelModeId) usa coche | moto | transporte | bici | pie;
-- la función travel traduce entre ambos (_shared/logic/travelRules.ts).

-- ── Lugares ─────────────────────────────────────────────────────────────────

create table public.places (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users (id) on delete cascade,
  name text not null check (char_length(name) between 1 and 80),
  kind text not null default 'otro'
    check (kind in ('casa', 'escuela', 'trabajo', 'gimnasio', 'tienda', 'otro')),
  address text check (address is null or char_length(address) <= 300),
  lat double precision check (lat is null or lat between -90 and 90),
  lng double precision check (lng is null or lng between -180 and 180),
  radius_m integer not null default 150 check (radius_m between 50 and 1000),
  google_place_id text check (google_place_id is null or char_length(google_place_id) <= 300),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint places_coords_pair check ((lat is null) = (lng is null))
);

create index places_user_idx on public.places (user_id);
create unique index places_user_name_key on public.places (user_id, lower(name));

create trigger places_updated_at before update on public.places
  for each row execute function public.set_updated_at();
create trigger places_owner before update on public.places
  for each row execute function public.prevent_user_id_change();

alter table public.profiles
  add constraint profiles_home_place_fk
  foreign key (home_place_id) references public.places (id) on delete set null;

-- ── Bloques fijos (clases, turnos, sueño especial) ──────────────────────────

create table public.fixed_blocks (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users (id) on delete cascade,
  label text not null check (char_length(label) between 1 and 120),
  kind text not null default 'fijo' check (kind in ('fijo', 'dormir', 'turno')),
  days smallint[] not null default '{}' check (days <@ '{0,1,2,3,4,5,6}'::smallint[]),
  start_min smallint not null check (start_min between 0 and 1439),
  end_min smallint not null check (end_min between 1 and 1440),
  place_id uuid references public.places (id) on delete set null,
  valid_from date,
  valid_until date,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  -- end_min < start_min se permite: el bloque cruza la medianoche (turno de noche).
  constraint fixed_blocks_not_empty check (end_min <> start_min),
  constraint fixed_blocks_validity check (valid_until is null or valid_from is null or valid_until >= valid_from)
);

create index fixed_blocks_user_idx on public.fixed_blocks (user_id);

create trigger fixed_blocks_updated_at before update on public.fixed_blocks
  for each row execute function public.set_updated_at();
create trigger fixed_blocks_owner before update on public.fixed_blocks
  for each row execute function public.prevent_user_id_change();

-- ── Medios de transporte ────────────────────────────────────────────────────

create table public.transport_modes (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users (id) on delete cascade,
  mode text not null check (mode in ('coche', 'moto', 'transporte_publico', 'bici', 'a_pie')),
  enabled boolean not null default true,   -- la persona lo tiene
  available boolean not null default true, -- hoy se puede usar
  unavailable_until timestamptz,
  note text check (note is null or char_length(note) <= 200),
  rank smallint not null default 0,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (user_id, mode)
);

create trigger transport_modes_updated_at before update on public.transport_modes
  for each row execute function public.set_updated_at();
create trigger transport_modes_owner before update on public.transport_modes
  for each row execute function public.prevent_user_id_change();

-- ── Tiempos de traslado (los escribe la función travel) ─────────────────────

create table public.travel_times (
  from_place_id uuid not null references public.places (id) on delete cascade,
  to_place_id uuid not null references public.places (id) on delete cascade,
  mode text not null check (mode in ('coche', 'moto', 'transporte_publico', 'bici', 'a_pie')),
  user_id uuid not null references auth.users (id) on delete cascade,
  duration_min smallint not null check (duration_min between 0 and 600),
  distance_m integer check (distance_m is null or distance_m >= 0),
  source text not null check (source in ('google', 'regla', 'manual')),
  computed_at timestamptz not null default now(),
  -- null = no vence (correcciones manuales).
  expires_at timestamptz,
  primary key (from_place_id, to_place_id, mode),
  constraint travel_times_distinct check (from_place_id <> to_place_id)
);

create index travel_times_user_idx on public.travel_times (user_id);
create index travel_times_expires_idx on public.travel_times (expires_at) where expires_at is not null;

-- ── Recursos (máquinas, servicios con horario) ──────────────────────────────

create table public.resources (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users (id) on delete cascade,
  name text not null check (char_length(name) between 1 and 80),
  kind text not null default 'maquina' check (kind in ('maquina', 'herramienta', 'servicio', 'espacio')),
  place_id uuid references public.places (id) on delete set null,
  concurrency smallint not null default 1 check (concurrency between 1 and 20),
  runs_overnight boolean not null default false,
  available_windows jsonb check (available_windows is null or jsonb_typeof(available_windows) in ('object', 'array')),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index resources_user_idx on public.resources (user_id);

create trigger resources_updated_at before update on public.resources
  for each row execute function public.set_updated_at();
create trigger resources_owner before update on public.resources
  for each row execute function public.prevent_user_id_change();

-- ── Restricciones ───────────────────────────────────────────────────────────

create table public.constraints (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users (id) on delete cascade,
  kind text not null check (kind in (
    'no_antes_de', 'no_despues_de', 'bloqueo', 'recurso_ventana', 'ventana_categoria'
  )),
  resource_id uuid references public.resources (id) on delete cascade,
  category text check (category is null or category in ('escuela', 'trabajo', 'salud', 'personal', 'deporte')),
  start_min smallint check (start_min is null or start_min between 0 and 1439),
  end_min smallint check (end_min is null or end_min between 0 and 1440),
  days smallint[] not null default '{}' check (days <@ '{0,1,2,3,4,5,6}'::smallint[]),
  valid_from timestamptz,
  valid_until timestamptz,
  source text not null default 'manual' check (source in ('regla', 'ia', 'manual')),
  source_text text check (source_text is null or char_length(source_text) <= 200),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index constraints_user_idx on public.constraints (user_id);
create index constraints_valid_until_idx on public.constraints (valid_until) where valid_until is not null;

create trigger constraints_updated_at before update on public.constraints
  for each row execute function public.set_updated_at();
create trigger constraints_owner before update on public.constraints
  for each row execute function public.prevent_user_id_change();

-- ── Tareas ──────────────────────────────────────────────────────────────────

create table public.tasks (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users (id) on delete cascade,
  title text not null check (char_length(title) between 1 and 200),
  notes text check (notes is null or char_length(notes) <= 4000),
  category text not null default 'personal'
    check (category in ('escuela', 'trabajo', 'salud', 'personal', 'deporte')),
  priority text not null default 'media' check (priority in ('alta', 'media', 'baja')),
  duration_min smallint not null default 30 check (duration_min between 5 and 1440),
  duration_estimated boolean not null default false,
  scheduled_at timestamptz,
  deadline timestamptz,
  preferred_day date,
  locked boolean not null default false,
  source text not null default 'manual'
    check (source in ('voz', 'texto', 'manual', 'calendario', 'integracion', 'ia')),
  place_id uuid references public.places (id) on delete set null,
  attendance text not null default 'presente' check (attendance in ('presente', 'desatendida')),
  resource_id uuid references public.resources (id) on delete set null,
  setup_min smallint check (setup_min is null or setup_min between 0 and 240),
  teardown_min smallint check (teardown_min is null or teardown_min between 0 and 240),
  parent_id uuid references public.tasks (id) on delete cascade,
  series_id uuid references public.tasks (id) on delete cascade,
  recurrence jsonb check (recurrence is null or jsonb_typeof(recurrence) = 'object'),
  occurrence_date date,
  is_exception boolean not null default false,
  completion_rule text not null default 'manual' check (completion_rule in ('manual', 'al_llegar')),
  reminder_min smallint check (reminder_min is null or reminder_min between 0 and 10080),
  completed_at timestamptz,
  deleted_at timestamptz,
  version integer not null default 1,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  -- Una desatendida exige recurso (docs/03 §5.2). Si el recurso se borra, la tarea pasa a presente
  -- por el trigger tasks_resource_cleanup.
  constraint tasks_unattended_resource check (attendance = 'presente' or resource_id is not null),
  -- Una serie no es instancia de otra serie.
  constraint tasks_series_shape check (recurrence is null or (series_id is null and occurrence_date is null)),
  constraint tasks_instance_shape check (series_id is null or occurrence_date is not null),
  constraint tasks_not_own_parent check (parent_id is null or parent_id <> id)
);

create index tasks_user_scheduled_idx on public.tasks (user_id, scheduled_at);
create index tasks_user_deadline_open_idx on public.tasks (user_id, deadline)
  where completed_at is null and deleted_at is null;
-- Sin predicado para que sirva a "on conflict (series_id, occurrence_date)" (los null no chocan).
create unique index tasks_series_occurrence_key on public.tasks (series_id, occurrence_date);
create index tasks_parent_idx on public.tasks (parent_id) where parent_id is not null;
create index tasks_series_root_idx on public.tasks (user_id) where recurrence is not null and deleted_at is null;
create index tasks_deleted_idx on public.tasks (deleted_at) where deleted_at is not null;
create index tasks_updated_idx on public.tasks (user_id, updated_at);

-- version sube en cada update (control optimista de la outbox, docs/03 §4.1).
create or replace function public.tasks_before_update()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if new.user_id is distinct from old.user_id then
    raise exception 'No se puede cambiar el dueño de la tarea' using errcode = '42501';
  end if;
  new.version := old.version + 1;
  new.updated_at := now();
  return new;
end;
$$;

create trigger tasks_before_update before update on public.tasks
  for each row execute function public.tasks_before_update();

-- Si se borra el recurso de una desatendida, se vuelve presente (para no romper el check).
create or replace function public.tasks_resource_cleanup()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if new.resource_id is null and new.attendance = 'desatendida' then
    new.attendance := 'presente';
  end if;
  return new;
end;
$$;

create trigger tasks_resource_cleanup before insert or update of resource_id on public.tasks
  for each row execute function public.tasks_resource_cleanup();

-- ── Tareas compartidas ──────────────────────────────────────────────────────

create table public.task_shares (
  id uuid primary key default gen_random_uuid(),
  task_id uuid not null references public.tasks (id) on delete cascade,
  owner_id uuid not null references auth.users (id) on delete cascade,
  shared_with_user_id uuid references auth.users (id) on delete cascade,
  shared_with_email extensions.citext check (shared_with_email is null or char_length(shared_with_email::text) <= 254),
  role text not null default 'ver' check (role in ('ver', 'editar')),
  status text not null default 'pendiente' check (status in ('pendiente', 'aceptada', 'rechazada')),
  shared_completion text not null default 'individual' check (shared_completion in ('individual', 'conjunta')),
  recipient_completed_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint task_shares_target check (shared_with_user_id is not null or shared_with_email is not null),
  constraint task_shares_not_self check (shared_with_user_id is null or shared_with_user_id <> owner_id)
);

create index task_shares_task_idx on public.task_shares (task_id);
create index task_shares_owner_idx on public.task_shares (owner_id);
create index task_shares_recipient_idx on public.task_shares (shared_with_user_id);
create index task_shares_email_pending_idx on public.task_shares (shared_with_email)
  where shared_with_user_id is null;
create unique index task_shares_task_user_key on public.task_shares (task_id, shared_with_user_id)
  where shared_with_user_id is not null;
create unique index task_shares_task_email_key on public.task_shares (task_id, shared_with_email)
  where shared_with_email is not null;

-- El receptor solo puede cambiar status y recipient_completed_at; nadie cambia task_id ni owner_id.
create or replace function public.task_shares_guard()
returns trigger
language plpgsql
set search_path = ''
as $$
declare
  v_uid uuid := auth.uid();
begin
  if new.task_id is distinct from old.task_id or new.owner_id is distinct from old.owner_id then
    raise exception 'No se puede mover una invitación a otra tarea' using errcode = '42501';
  end if;
  -- El servicio (sin uid) puede todo.
  if v_uid is null or v_uid = old.owner_id then
    new.updated_at := now();
    return new;
  end if;
  -- accept_share liga una invitación por correo (null → yo); por RLS el receptor no puede
  -- tocar directamente una fila con shared_with_user_id null.
  if new.role is distinct from old.role
     or (new.shared_with_user_id is distinct from old.shared_with_user_id
         and not (old.shared_with_user_id is null and new.shared_with_user_id = v_uid))
     or new.shared_with_email is distinct from old.shared_with_email
     or new.shared_completion is distinct from old.shared_completion then
    raise exception 'Solo puedes aceptar, rechazar o marcar tu avance' using errcode = '42501';
  end if;
  new.updated_at := now();
  return new;
end;
$$;

create trigger task_shares_guard before update on public.task_shares
  for each row execute function public.task_shares_guard();

-- ── Registros de sueño ──────────────────────────────────────────────────────

create table public.sleep_logs (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users (id) on delete cascade,
  night_of date not null,
  slept_at timestamptz,
  woke_at timestamptz,
  duration_min smallint not null check (duration_min between 0 and 1440),
  quality smallint check (quality is null or quality between 1 and 5),
  source text not null default 'manual' check (source in ('manual', 'pregunta', 'frase')),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (user_id, night_of)
);

create trigger sleep_logs_updated_at before update on public.sleep_logs
  for each row execute function public.set_updated_at();
create trigger sleep_logs_owner before update on public.sleep_logs
  for each row execute function public.prevent_user_id_change();

-- ── Funciones de dominio ────────────────────────────────────────────────────

-- ¿La persona actual puede ver la tarea? Dueña o invitación aceptada. Se usa en RLS;
-- es security definer para no recursar en las políticas de tasks / task_shares.
create or replace function public.is_task_visible(p_task uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1 from public.tasks t where t.id = p_task and t.user_id = auth.uid()
  ) or exists (
    select 1 from public.task_shares s
    where s.task_id = p_task and s.shared_with_user_id = auth.uid() and s.status = 'aceptada'
  );
$$;

-- ¿La persona actual puede editar la tarea? Dueña o invitación aceptada con rol 'editar'.
create or replace function public.can_edit_task(p_task uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1 from public.tasks t where t.id = p_task and t.user_id = auth.uid()
  ) or exists (
    select 1 from public.task_shares s
    where s.task_id = p_task and s.shared_with_user_id = auth.uid()
      and s.status = 'aceptada' and s.role = 'editar'
  );
$$;

-- ¿Soy la dueña de la tarea? (para políticas de task_shares sin recursión).
create or replace function public.owns_task(p_task uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (select 1 from public.tasks t where t.id = p_task and t.user_id = auth.uid());
$$;

-- Liga una invitación por correo a la cuenta actual y la acepta.
create or replace function public.accept_share(p_share uuid)
returns boolean
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := auth.uid();
  v_email text := lower(coalesce(auth.jwt() ->> 'email', ''));
  v_rows integer;
begin
  if v_uid is null then
    raise exception 'Necesitas iniciar sesión' using errcode = '42501';
  end if;
  update public.task_shares s
     set shared_with_user_id = v_uid,
         status = 'aceptada',
         updated_at = now()
   where s.id = p_share
     and s.status in ('pendiente', 'aceptada')
     and s.owner_id <> v_uid
     and (
       s.shared_with_user_id = v_uid
       or (s.shared_with_user_id is null and v_email <> '' and lower(s.shared_with_email::text) = v_email)
     );
  get diagnostics v_rows = row_count;
  return v_rows > 0;
end;
$$;

-- Estado derivado de una tarea (docs/03 §6). Mismas reglas que src/lib/status.ts.
create or replace function public.task_status(
  t public.tasks,
  p_now timestamptz default now(),
  p_tz text default 'America/Mexico_City'
)
returns text
language sql
stable
set search_path = ''
as $$
  select case
    when t.completed_at is not null then 'completada'
    when t.deadline is not null and t.deadline < p_now then 'vencida'
    when not t.locked and t.scheduled_at is not null
         and t.scheduled_at < (date_trunc('day', p_now at time zone p_tz) at time zone p_tz) then 'vencida'
    when t.scheduled_at is not null then 'programada'
    else 'pendiente'
  end;
$$;

revoke execute on function public.is_task_visible(uuid) from public, anon;
revoke execute on function public.can_edit_task(uuid) from public, anon;
revoke execute on function public.owns_task(uuid) from public, anon;
revoke execute on function public.accept_share(uuid) from public, anon;
grant execute on function public.is_task_visible(uuid) to authenticated;
grant execute on function public.can_edit_task(uuid) to authenticated;
grant execute on function public.owns_task(uuid) to authenticated;
grant execute on function public.accept_share(uuid) to authenticated;
