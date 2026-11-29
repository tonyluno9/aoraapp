-- AORAA · 0600 · Seguridad por filas (RLS), políticas y grants de columnas.
-- Fuente: docs/03 §5.4 y docs/08 §2. "Propio" = user_id = auth.uid().
-- Reglas:
--   * RLS activada en TODAS las tablas.
--   * Tablas de servicio: sin políticas y sin grants para anon/authenticated (solo service_role).
--   * El rol anon (sin sesión) no toca ninguna tabla; los anónimos de Supabase Auth usan
--     el rol authenticated con is_anonymous = true.
--   * Se usa (select auth.uid()) para que Postgres lo evalúe una sola vez por consulta.

-- ── Activar RLS en todas las tablas ─────────────────────────────────────────
alter table public.plans enable row level security;
alter table public.plan_quotas enable row level security;
alter table public.profiles enable row level security;
alter table public.preferences enable row level security;
alter table public.availability enable row level security;
alter table public.places enable row level security;
alter table public.fixed_blocks enable row level security;
alter table public.transport_modes enable row level security;
alter table public.travel_times enable row level security;
alter table public.resources enable row level security;
alter table public.constraints enable row level security;
alter table public.tasks enable row level security;
alter table public.task_shares enable row level security;
alter table public.sleep_logs enable row level security;
alter table public.integrations enable row level security;
alter table public.integration_tokens enable row level security;
alter table public.external_links enable row level security;
alter table public.oauth_states enable row level security;
alter table public.sync_queue enable row level security;
alter table public.webhook_events enable row level security;
alter table public.ai_usage enable row level security;
alter table public.ai_cache enable row level security;
alter table public.ai_blocks enable row level security;
alter table public.ai_strikes enable row level security;
alter table public.ai_block_events enable row level security;
alter table public.usage_counters enable row level security;
alter table public.usage_global enable row level security;
alter table public.ai_batches enable row level security;
alter table public.push_subscriptions enable row level security;
alter table public.notifications enable row level security;
alter table public.location_reminders enable row level security;
alter table public.weekly_reviews enable row level security;

-- ── Grants base ─────────────────────────────────────────────────────────────
-- Supabase da todos los privilegios a anon y authenticated por defecto; aquí se recortan.
revoke all on all tables in schema public from anon;
revoke all on all sequences in schema public from anon;
revoke all on all tables in schema public from authenticated;

-- Catálogo: solo lectura.
grant select on public.plans, public.plan_quotas to authenticated;

-- Tablas propias con CRUD completo.
grant select, insert, update, delete on
  public.places, public.fixed_blocks, public.transport_modes, public.resources,
  public.constraints, public.sleep_logs, public.location_reminders,
  public.push_subscriptions, public.notifications, public.tasks, public.task_shares
to authenticated;

-- Perfil: lectura y update solo de columnas permitidas (plan y facturación son del servicio).
grant select on public.profiles to authenticated;
grant update (
  display_name, age, timezone, occupation,
  sleep_target_min, sleep_start_min, wake_min, sleep_overrides,
  auto_complete_on_arrival, location_enabled, home_place_id,
  onboarded_at, guardian_consent_at
) on public.profiles to authenticated;

grant select, update on public.preferences, public.availability to authenticated;

-- Solo lectura (las escribe el servicio).
grant select on public.travel_times, public.external_links, public.ai_usage,
  public.ai_blocks, public.usage_counters to authenticated;
grant delete on public.travel_times to authenticated;

-- Integraciones: leer, cambiar solo settings y desconectar.
grant select, delete on public.integrations to authenticated;
grant update (settings) on public.integrations to authenticated;

-- Repaso semanal: leer y borrar.
grant select, delete on public.weekly_reviews to authenticated;

-- Vista de costos: nadie salvo el servicio.
revoke all on public.admin_ai_costs from anon, authenticated;

-- ── Catálogo ────────────────────────────────────────────────────────────────
create policy plans_select on public.plans
  for select to authenticated using (true);
create policy plan_quotas_select on public.plan_quotas
  for select to authenticated using (true);

-- ── Perfil, preferencias, disponibilidad ────────────────────────────────────
create policy profiles_select_own on public.profiles
  for select to authenticated using (id = (select auth.uid()));
create policy profiles_update_own on public.profiles
  for update to authenticated
  using (id = (select auth.uid()))
  with check (id = (select auth.uid()));

create policy preferences_select_own on public.preferences
  for select to authenticated using (user_id = (select auth.uid()));
create policy preferences_update_own on public.preferences
  for update to authenticated
  using (user_id = (select auth.uid()))
  with check (user_id = (select auth.uid()));

create policy availability_select_own on public.availability
  for select to authenticated using (user_id = (select auth.uid()));
create policy availability_update_own on public.availability
  for update to authenticated
  using (user_id = (select auth.uid()))
  with check (user_id = (select auth.uid()));

-- ── Tablas propias con CRUD (mismo patrón) ──────────────────────────────────
-- places, fixed_blocks, transport_modes, resources, constraints, sleep_logs,
-- location_reminders, push_subscriptions, notifications.

create policy places_select_own on public.places
  for select to authenticated using (user_id = (select auth.uid()));
create policy places_insert_own on public.places
  for insert to authenticated with check (user_id = (select auth.uid()));
create policy places_update_own on public.places
  for update to authenticated using (user_id = (select auth.uid())) with check (user_id = (select auth.uid()));
create policy places_delete_own on public.places
  for delete to authenticated using (user_id = (select auth.uid()));

create policy fixed_blocks_select_own on public.fixed_blocks
  for select to authenticated using (user_id = (select auth.uid()));
create policy fixed_blocks_insert_own on public.fixed_blocks
  for insert to authenticated with check (user_id = (select auth.uid()));
create policy fixed_blocks_update_own on public.fixed_blocks
  for update to authenticated using (user_id = (select auth.uid())) with check (user_id = (select auth.uid()));
create policy fixed_blocks_delete_own on public.fixed_blocks
  for delete to authenticated using (user_id = (select auth.uid()));

create policy transport_modes_select_own on public.transport_modes
  for select to authenticated using (user_id = (select auth.uid()));
create policy transport_modes_insert_own on public.transport_modes
  for insert to authenticated with check (user_id = (select auth.uid()));
create policy transport_modes_update_own on public.transport_modes
  for update to authenticated using (user_id = (select auth.uid())) with check (user_id = (select auth.uid()));
create policy transport_modes_delete_own on public.transport_modes
  for delete to authenticated using (user_id = (select auth.uid()));

create policy resources_select_own on public.resources
  for select to authenticated using (user_id = (select auth.uid()));
create policy resources_insert_own on public.resources
  for insert to authenticated with check (user_id = (select auth.uid()));
create policy resources_update_own on public.resources
  for update to authenticated using (user_id = (select auth.uid())) with check (user_id = (select auth.uid()));
create policy resources_delete_own on public.resources
  for delete to authenticated using (user_id = (select auth.uid()));

create policy constraints_select_own on public.constraints
  for select to authenticated using (user_id = (select auth.uid()));
create policy constraints_insert_own on public.constraints
  for insert to authenticated with check (user_id = (select auth.uid()));
create policy constraints_update_own on public.constraints
  for update to authenticated using (user_id = (select auth.uid())) with check (user_id = (select auth.uid()));
create policy constraints_delete_own on public.constraints
  for delete to authenticated using (user_id = (select auth.uid()));

create policy sleep_logs_select_own on public.sleep_logs
  for select to authenticated using (user_id = (select auth.uid()));
create policy sleep_logs_insert_own on public.sleep_logs
  for insert to authenticated with check (user_id = (select auth.uid()));
create policy sleep_logs_update_own on public.sleep_logs
  for update to authenticated using (user_id = (select auth.uid())) with check (user_id = (select auth.uid()));
create policy sleep_logs_delete_own on public.sleep_logs
  for delete to authenticated using (user_id = (select auth.uid()));

create policy location_reminders_select_own on public.location_reminders
  for select to authenticated using (user_id = (select auth.uid()));
create policy location_reminders_insert_own on public.location_reminders
  for insert to authenticated with check (user_id = (select auth.uid()));
create policy location_reminders_update_own on public.location_reminders
  for update to authenticated using (user_id = (select auth.uid())) with check (user_id = (select auth.uid()));
create policy location_reminders_delete_own on public.location_reminders
  for delete to authenticated using (user_id = (select auth.uid()));

create policy push_subscriptions_select_own on public.push_subscriptions
  for select to authenticated using (user_id = (select auth.uid()));
create policy push_subscriptions_insert_own on public.push_subscriptions
  for insert to authenticated with check (user_id = (select auth.uid()));
create policy push_subscriptions_update_own on public.push_subscriptions
  for update to authenticated using (user_id = (select auth.uid())) with check (user_id = (select auth.uid()));
create policy push_subscriptions_delete_own on public.push_subscriptions
  for delete to authenticated using (user_id = (select auth.uid()));

create policy notifications_select_own on public.notifications
  for select to authenticated using (user_id = (select auth.uid()));
create policy notifications_insert_own on public.notifications
  for insert to authenticated with check (
    user_id = (select auth.uid())
    and (task_id is null or public.owns_task(task_id))
  );
create policy notifications_update_own on public.notifications
  for update to authenticated using (user_id = (select auth.uid())) with check (user_id = (select auth.uid()));
create policy notifications_delete_own on public.notifications
  for delete to authenticated using (user_id = (select auth.uid()));

-- ── Traslados: el cliente lee y borra; escribe la función travel ────────────
create policy travel_times_select_own on public.travel_times
  for select to authenticated using (user_id = (select auth.uid()));
create policy travel_times_delete_own on public.travel_times
  for delete to authenticated using (user_id = (select auth.uid()));

-- ── Tareas ──────────────────────────────────────────────────────────────────
create policy tasks_select_visible on public.tasks
  for select to authenticated
  using (user_id = (select auth.uid()) or public.is_task_visible(id));
create policy tasks_insert_own on public.tasks
  for insert to authenticated
  with check (
    user_id = (select auth.uid())
    and (place_id is null or exists (select 1 from public.places p where p.id = place_id and p.user_id = (select auth.uid())))
    and (resource_id is null or exists (select 1 from public.resources r where r.id = resource_id and r.user_id = (select auth.uid())))
  );
-- La dueña o una invitada con rol 'editar'. user_id no cambia (trigger tasks_before_update).
create policy tasks_update_editable on public.tasks
  for update to authenticated
  using (user_id = (select auth.uid()) or public.can_edit_task(id))
  with check (user_id = (select auth.uid()) or public.can_edit_task(id));
create policy tasks_delete_own on public.tasks
  for delete to authenticated using (user_id = (select auth.uid()));

-- ── Tareas compartidas ──────────────────────────────────────────────────────
create policy task_shares_select_party on public.task_shares
  for select to authenticated
  using (owner_id = (select auth.uid()) or shared_with_user_id = (select auth.uid()));
create policy task_shares_insert_owner on public.task_shares
  for insert to authenticated
  with check (owner_id = (select auth.uid()) and public.owns_task(task_id) and status = 'pendiente');
-- Dueña: rol y revocar. Receptor: status y recipient_completed_at (lo impone task_shares_guard).
create policy task_shares_update_party on public.task_shares
  for update to authenticated
  using (owner_id = (select auth.uid()) or shared_with_user_id = (select auth.uid()))
  with check (owner_id = (select auth.uid()) or shared_with_user_id = (select auth.uid()));
create policy task_shares_delete_owner on public.task_shares
  for delete to authenticated using (owner_id = (select auth.uid()));

-- ── Integraciones ───────────────────────────────────────────────────────────
create policy integrations_select_own on public.integrations
  for select to authenticated using (user_id = (select auth.uid()));
create policy integrations_update_own on public.integrations
  for update to authenticated using (user_id = (select auth.uid())) with check (user_id = (select auth.uid()));
create policy integrations_delete_own on public.integrations
  for delete to authenticated using (user_id = (select auth.uid()));

create policy external_links_select_own on public.external_links
  for select to authenticated using (user_id = (select auth.uid()));

-- integration_tokens, oauth_states, sync_queue, webhook_events: sin políticas (solo servicio).

-- ── IA ──────────────────────────────────────────────────────────────────────
create policy ai_usage_select_own on public.ai_usage
  for select to authenticated using (user_id = (select auth.uid()));
create policy ai_blocks_select_own on public.ai_blocks
  for select to authenticated using (user_id = (select auth.uid()));
create policy usage_counters_select_own on public.usage_counters
  for select to authenticated using (user_id = (select auth.uid()));

-- ai_cache, ai_strikes, ai_block_events, usage_global, ai_batches: sin políticas (solo servicio).

-- ── Repaso semanal ──────────────────────────────────────────────────────────
create policy weekly_reviews_select_own on public.weekly_reviews
  for select to authenticated using (user_id = (select auth.uid()));
create policy weekly_reviews_delete_own on public.weekly_reviews
  for delete to authenticated using (user_id = (select auth.uid()));

-- ── Realtime ────────────────────────────────────────────────────────────────
-- Cambios en vivo de las tablas que la app sincroniza (filtrados por RLS).
do $$
begin
  if exists (select 1 from pg_publication where pubname = 'supabase_realtime') then
    alter publication supabase_realtime add table
      public.tasks, public.places, public.fixed_blocks, public.transport_modes,
      public.resources, public.constraints, public.preferences, public.availability,
      public.profiles, public.task_shares, public.integrations, public.external_links;
  end if;
end;
$$;
