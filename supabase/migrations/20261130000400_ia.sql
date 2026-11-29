-- AORAA · 0400 · IA: uso, caché, bloqueos, contadores de cuota, batches y funciones de cuota.
-- Fuente: docs/04 §4.2, §7, §8 y §10. Las funciones de cuota solo las ejecuta service_role.

create table public.ai_usage (
  id bigint generated always as identity primary key,
  -- null al borrar la cuenta (se conserva anonimizado para costos, docs/08 §8).
  user_id uuid references auth.users (id) on delete set null,
  action text not null,
  model text,
  status text not null check (status in (
    'ok', 'cache', 'error', 'off_topic', 'quota', 'rate_limited', 'blocked', 'refusal', 'invalid', 'cost_cap'
  )),
  input_tokens integer not null default 0,
  output_tokens integer not null default 0,
  cache_read_tokens integer not null default 0,
  cache_write_tokens integer not null default 0,
  cost_usd numeric(12, 8) not null default 0,
  latency_ms integer,
  escalated boolean not null default false,
  batch boolean not null default false,
  parser_confidence numeric(4, 3),
  created_at timestamptz not null default now()
);

create index ai_usage_user_created_idx on public.ai_usage (user_id, created_at);
create index ai_usage_created_idx on public.ai_usage (created_at);

-- Respuestas en caché. user_id null = global (estimate). Sin políticas RLS.
create table public.ai_cache (
  key text primary key,
  user_id uuid references auth.users (id) on delete cascade,
  action text not null,
  model text not null,
  response jsonb not null,
  hits integer not null default 0,
  expires_at timestamptz not null,
  created_at timestamptz not null default now()
);

create index ai_cache_expires_idx on public.ai_cache (expires_at);
create index ai_cache_user_idx on public.ai_cache (user_id) where user_id is not null;

-- Bloqueo temporal vigente por usuario.
create table public.ai_blocks (
  user_id uuid primary key references auth.users (id) on delete cascade,
  strikes smallint not null default 0,
  window_started_at timestamptz,
  blocked_until timestamptz,
  reason text,
  updated_at timestamptz not null default now()
);

-- Historial de strikes y de bloqueos (para las reglas de 10 min, 24 h y 30 días). Sin políticas RLS.
create table public.ai_strikes (
  id bigint generated always as identity primary key,
  user_id uuid not null references auth.users (id) on delete cascade,
  reason text not null check (char_length(reason) <= 64),
  created_at timestamptz not null default now()
);

create index ai_strikes_user_created_idx on public.ai_strikes (user_id, created_at);

create table public.ai_block_events (
  id bigint generated always as identity primary key,
  user_id uuid not null references auth.users (id) on delete cascade,
  kind text not null check (kind in ('15m', '24h', 'revision')),
  created_at timestamptz not null default now()
);

create index ai_block_events_user_created_idx on public.ai_block_events (user_id, created_at);

-- Contadores de cuota. Solo los escribe consume_quota / refund_quota / record_ai_cost.
create table public.usage_counters (
  user_id uuid not null references auth.users (id) on delete cascade,
  action text not null,
  period text not null check (period in ('minuto', 'dia', 'semana', 'mes', 'total')),
  period_start timestamptz not null,
  count integer not null default 0 check (count >= 0),
  cost_usd numeric(12, 8) not null default 0,
  updated_at timestamptz not null default now(),
  primary key (user_id, action, period, period_start)
);

create index usage_counters_period_idx on public.usage_counters (period, period_start);

-- Gasto global por mes (tope AI_GLOBAL_MONTHLY_CAP_USD). Sin políticas RLS.
create table public.usage_global (
  month_start date primary key,
  cost_usd numeric(14, 8) not null default 0,
  calls integer not null default 0,
  updated_at timestamptz not null default now()
);

-- Batches de Anthropic (repaso semanal). Sin políticas RLS.
create table public.ai_batches (
  id text primary key,
  kind text not null default 'weekly_review' check (kind in ('weekly_review')),
  status text not null default 'in_progress',
  request_count integer not null default 0,
  created_at timestamptz not null default now(),
  ended_at timestamptz,
  collected_at timestamptz
);

-- ── Periodos de cuota (zona America/Mexico_City, docs/04 §8) ────────────────

create or replace function public.quota_period_start(p_period text, p_at timestamptz default now())
returns timestamptz
language sql
stable
set search_path = ''
as $$
  select case p_period
    when 'minuto' then date_trunc('minute', p_at)
    when 'dia' then date_trunc('day', p_at at time zone 'America/Mexico_City') at time zone 'America/Mexico_City'
    when 'semana' then date_trunc('week', p_at at time zone 'America/Mexico_City') at time zone 'America/Mexico_City'
    when 'mes' then date_trunc('month', p_at at time zone 'America/Mexico_City') at time zone 'America/Mexico_City'
    else 'epoch'::timestamptz
  end;
$$;

create or replace function public.quota_period_end(p_period text, p_start timestamptz)
returns timestamptz
language sql
stable
set search_path = ''
as $$
  select case p_period
    when 'minuto' then p_start + interval '1 minute'
    when 'dia' then ((p_start at time zone 'America/Mexico_City') + interval '1 day') at time zone 'America/Mexico_City'
    when 'semana' then ((p_start at time zone 'America/Mexico_City') + interval '1 week') at time zone 'America/Mexico_City'
    when 'mes' then ((p_start at time zone 'America/Mexico_City') + interval '1 month') at time zone 'America/Mexico_City'
    else 'infinity'::timestamptz
  end;
$$;

-- Traduce una acción a su bolsa (docs/04 §8). Las bolsas se aceptan tal cual.
create or replace function public.quota_bucket(p_action text)
returns text
language sql
immutable
set search_path = ''
as $$
  select case
    when p_action in ('interpret', 'estimate', 'ask', 'profile_update', 'frase') then 'frase'
    when p_action = 'replan' then 'replan'
    when p_action = 'analyze_day' then 'analyze_day'
    when p_action in ('escalation', 'escalamiento') then 'escalation'
    when p_action = 'weekly_review' then 'weekly_review'
    when p_action = 'travel' then 'travel'
    when p_action = 'travel_traffic' then 'travel_traffic'
    else null
  end;
$$;

-- ── consume_quota ───────────────────────────────────────────────────────────
-- Revisa todas las cuotas que aplican (bolsa en cada periodo, límite por minuto y tope de costo)
-- y, si todas pasan, las incrementa en la misma transacción. Falla cerrado: sin fila de cuota
-- para la bolsa, no se permite.
-- Devuelve:
--   {ok: true, bucket, remaining, resets_at}
--   {ok: false, reason: 'quota_exceeded'|'rate_limited'|'cost_cap'|'not_in_plan'|'no_profile', bucket, resets_at, retry_after_s}
create or replace function public.consume_quota(
  p_user uuid,
  p_action text,
  p_cost numeric default 0,
  p_amount integer default 1,
  p_user_cap numeric default null,
  p_global_cap numeric default null
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_plan text;
  v_bucket text := public.quota_bucket(p_action);
  v_is_ai boolean;
  v_now timestamptz := now();
  q record;
  v_start timestamptz;
  v_end timestamptz;
  v_count integer;
  v_used integer;
  v_rows integer := 0;
  v_remaining integer := null;
  v_resets timestamptz := null;
  v_cap numeric;
  v_spent numeric;
  v_month date;
  v_global numeric;
begin
  if p_amount is null or p_amount < 1 then
    raise exception 'p_amount debe ser al menos 1';
  end if;
  if v_bucket is null then
    raise exception 'Acción de cuota desconocida: %', p_action;
  end if;
  v_is_ai := v_bucket in ('frase', 'replan', 'analyze_day', 'escalation', 'weekly_review');

  select p.plan_id into v_plan from public.profiles p where p.id = p_user;
  if v_plan is null then
    return jsonb_build_object('ok', false, 'reason', 'no_profile', 'bucket', v_bucket);
  end if;

  -- 1) Límite por minuto (solo IA): 'all' / 'minuto'.
  if v_is_ai then
    select pq.limit_count into v_count
      from public.plan_quotas pq
     where pq.plan_id = v_plan and pq.action = 'all' and pq.period = 'minuto';
    if found and v_count is not null then
      v_start := public.quota_period_start('minuto', v_now);
      v_end := public.quota_period_end('minuto', v_start);
      insert into public.usage_counters (user_id, action, period, period_start)
      values (p_user, 'all', 'minuto', v_start)
      on conflict do nothing;
      select uc.count into v_used
        from public.usage_counters uc
       where uc.user_id = p_user and uc.action = 'all' and uc.period = 'minuto' and uc.period_start = v_start
       for update;
      if v_used + 1 > v_count then
        return jsonb_build_object('ok', false, 'reason', 'rate_limited', 'bucket', v_bucket,
          'resets_at', v_end, 'retry_after_s', greatest(1, ceil(extract(epoch from v_end - v_now))::integer));
      end if;
    end if;
  end if;

  -- 2) Tope de costo mensual por usuario (plan y, si viene, el de la variable de entorno).
  if v_is_ai then
    select pq.cost_cap_usd into v_cap
      from public.plan_quotas pq
     where pq.plan_id = v_plan and pq.action = 'all' and pq.period = 'mes';
    if p_user_cap is not null then
      v_cap := least(coalesce(v_cap, p_user_cap), p_user_cap);
    end if;
    if v_cap is not null then
      v_start := public.quota_period_start('mes', v_now);
      select coalesce(sum(uc.cost_usd), 0) into v_spent
        from public.usage_counters uc
       where uc.user_id = p_user and uc.action = 'all' and uc.period = 'mes' and uc.period_start = v_start;
      if v_spent + coalesce(p_cost, 0) > v_cap then
        v_end := public.quota_period_end('mes', v_start);
        return jsonb_build_object('ok', false, 'reason', 'cost_cap', 'bucket', v_bucket,
          'resets_at', v_end, 'retry_after_s', ceil(extract(epoch from v_end - v_now))::integer);
      end if;
    end if;

    -- 3) Tope global del mes (AI_GLOBAL_MONTHLY_CAP_USD).
    if p_global_cap is not null then
      v_month := (date_trunc('month', v_now at time zone 'America/Mexico_City'))::date;
      select coalesce(ug.cost_usd, 0) into v_global from public.usage_global ug where ug.month_start = v_month;
      if coalesce(v_global, 0) + coalesce(p_cost, 0) > p_global_cap then
        v_end := public.quota_period_end('mes', public.quota_period_start('mes', v_now));
        return jsonb_build_object('ok', false, 'reason', 'cost_cap', 'bucket', v_bucket,
          'resets_at', v_end, 'retry_after_s', ceil(extract(epoch from v_end - v_now))::integer);
      end if;
    end if;
  end if;

  -- 4) Cuotas de la bolsa, en todos sus periodos. Primero se bloquean y revisan todas.
  for q in
    select pq.period, pq.limit_count
      from public.plan_quotas pq
     where pq.plan_id = v_plan and pq.action = v_bucket and pq.limit_count is not null
     order by case pq.period when 'minuto' then 1 when 'dia' then 2 when 'semana' then 3 else 4 end
  loop
    v_rows := v_rows + 1;
    v_start := public.quota_period_start(q.period, v_now);
    v_end := public.quota_period_end(q.period, v_start);
    insert into public.usage_counters (user_id, action, period, period_start)
    values (p_user, v_bucket, q.period, v_start)
    on conflict do nothing;
    select uc.count into v_count
      from public.usage_counters uc
     where uc.user_id = p_user and uc.action = v_bucket and uc.period = q.period and uc.period_start = v_start
     for update;
    if v_count + p_amount > q.limit_count then
      return jsonb_build_object('ok', false, 'reason', 'quota_exceeded', 'bucket', v_bucket,
        'period', q.period, 'limit', q.limit_count,
        'resets_at', v_end, 'retry_after_s', ceil(extract(epoch from v_end - v_now))::integer);
    end if;
    if v_remaining is null or q.limit_count - v_count - p_amount < v_remaining then
      v_remaining := q.limit_count - v_count - p_amount;
      v_resets := v_end;
    end if;
  end loop;

  if v_rows = 0 then
    return jsonb_build_object('ok', false, 'reason', 'not_in_plan', 'bucket', v_bucket,
      'resets_at', null, 'retry_after_s', null);
  end if;

  -- 5) Todo pasó: incrementar.
  update public.usage_counters uc
     set count = uc.count + p_amount, updated_at = v_now
   where uc.user_id = p_user and uc.action = v_bucket
     and (uc.period, uc.period_start) in (
       select pq.period, public.quota_period_start(pq.period, v_now)
         from public.plan_quotas pq
        where pq.plan_id = v_plan and pq.action = v_bucket and pq.limit_count is not null
     );

  if v_is_ai then
    update public.usage_counters uc
       set count = uc.count + 1, updated_at = v_now
     where uc.user_id = p_user and uc.action = 'all' and uc.period = 'minuto'
       and uc.period_start = public.quota_period_start('minuto', v_now);
  end if;

  return jsonb_build_object('ok', true, 'bucket', v_bucket, 'remaining', v_remaining, 'resets_at', v_resets);
end;
$$;

-- Devuelve unidades de la bolsa (respuesta de caché, error del proveedor, salida vacía).
-- No devuelve el límite por minuto: ese cuenta intentos.
create or replace function public.refund_quota(p_user uuid, p_action text, p_amount integer default 1)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_bucket text := public.quota_bucket(p_action);
  v_now timestamptz := now();
begin
  if v_bucket is null then
    return;
  end if;
  update public.usage_counters uc
     set count = greatest(uc.count - greatest(coalesce(p_amount, 1), 1), 0), updated_at = v_now
   where uc.user_id = p_user
     and uc.action = v_bucket
     and uc.period in ('dia', 'semana', 'mes')
     and uc.period_start = public.quota_period_start(uc.period, v_now);
end;
$$;

-- Suma el costo real de una llamada al contador mensual del usuario y al global.
create or replace function public.record_ai_cost(p_user uuid, p_cost numeric)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_now timestamptz := now();
  v_start timestamptz := public.quota_period_start('mes', v_now);
  v_month date := (date_trunc('month', v_now at time zone 'America/Mexico_City'))::date;
begin
  if p_cost is null or p_cost <= 0 then
    return;
  end if;
  if p_user is not null then
    insert into public.usage_counters (user_id, action, period, period_start, count, cost_usd)
    values (p_user, 'all', 'mes', v_start, 1, p_cost)
    on conflict (user_id, action, period, period_start) do update
      set count = public.usage_counters.count + 1,
          cost_usd = public.usage_counters.cost_usd + excluded.cost_usd,
          updated_at = v_now;
  end if;
  insert into public.usage_global (month_start, cost_usd, calls)
  values (v_month, p_cost, 1)
  on conflict (month_start) do update
    set cost_usd = public.usage_global.cost_usd + excluded.cost_usd,
        calls = public.usage_global.calls + 1,
        updated_at = v_now;
end;
$$;

-- ── Strikes y bloqueos (docs/04 §7.1) ───────────────────────────────────────
-- 3 strikes en 10 min → 15 min sin IA; 10 en 24 h → 24 h; el 3.er bloqueo de 24 h en 30 días →
-- revisión manual (bloqueo indefinido, reason = 'revision'). Devuelve blocked_until o null.
create or replace function public.register_strike(p_user uuid, p_reason text)
returns timestamptz
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_now timestamptz := now();
  v_10m integer;
  v_24h integer;
  v_long integer;
  v_kind text := null;
  v_until timestamptz := null;
  v_current timestamptz;
begin
  insert into public.ai_strikes (user_id, reason) values (p_user, left(coalesce(p_reason, 'off_topic'), 64));

  select count(*) into v_10m from public.ai_strikes s
   where s.user_id = p_user and s.created_at > v_now - interval '10 minutes';
  select count(*) into v_24h from public.ai_strikes s
   where s.user_id = p_user and s.created_at > v_now - interval '24 hours';

  if v_24h >= 10 then
    select count(*) into v_long from public.ai_block_events e
     where e.user_id = p_user and e.kind = '24h' and e.created_at > v_now - interval '30 days';
    if v_long >= 2 then
      v_kind := 'revision';
      v_until := v_now + interval '100 years';
    else
      v_kind := '24h';
      v_until := v_now + interval '24 hours';
    end if;
  elsif v_10m >= 3 then
    v_kind := '15m';
    v_until := v_now + interval '15 minutes';
  end if;

  select b.blocked_until into v_current from public.ai_blocks b where b.user_id = p_user;

  insert into public.ai_blocks (user_id, strikes, window_started_at, blocked_until, reason, updated_at)
  values (p_user, least(v_10m, 32767), v_now - interval '10 minutes', v_until, v_kind, v_now)
  on conflict (user_id) do update
    set strikes = excluded.strikes,
        window_started_at = excluded.window_started_at,
        blocked_until = case
          when excluded.blocked_until is not null
               and (public.ai_blocks.blocked_until is null or excluded.blocked_until > public.ai_blocks.blocked_until)
            then excluded.blocked_until
          else public.ai_blocks.blocked_until
        end,
        reason = coalesce(excluded.reason, public.ai_blocks.reason),
        updated_at = v_now;

  if v_kind is not null and (v_current is null or v_current < v_until) then
    insert into public.ai_block_events (user_id, kind) values (p_user, v_kind);
  end if;

  select b.blocked_until into v_current from public.ai_blocks b where b.user_id = p_user;
  return case when v_current is not null and v_current > v_now then v_current else null end;
end;
$$;

-- El cliente reporta capturas resueltas sin IA (docs/04 §10.1), en lotes de hasta 100.
create or replace function public.report_local_captures(p_count integer)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := auth.uid();
  v_start timestamptz := public.quota_period_start('dia', now());
begin
  if v_uid is null or p_count is null or p_count < 1 or p_count > 100 then
    return;
  end if;
  insert into public.usage_counters (user_id, action, period, period_start, count)
  values (v_uid, 'local_capture', 'dia', v_start, p_count)
  on conflict (user_id, action, period, period_start) do update
    set count = least(public.usage_counters.count + excluded.count, 100000), updated_at = now();
end;
$$;

-- Prueba de 14 días de Pro sin tarjeta (docs/07 §1), una vez por cuenta permanente.
create or replace function public.start_pro_trial()
returns timestamptz
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := auth.uid();
  v_until timestamptz := now() + interval '14 days';
  v_rows integer;
begin
  if v_uid is null or coalesce((auth.jwt() ->> 'is_anonymous')::boolean, false) then
    raise exception 'Necesitas una cuenta permanente para probar Pro' using errcode = '42501';
  end if;
  update public.profiles p
     set plan_id = 'pro', plan_renews_at = v_until, trial_started_at = now()
   where p.id = v_uid and p.trial_started_at is null and p.plan_id = 'gratis';
  get diagnostics v_rows = row_count;
  return case when v_rows > 0 then v_until else null end;
end;
$$;

-- Vista de costos para el dueño (docs/04 §10.1). Solo service_role (ver grants en 0600).
create or replace view public.admin_ai_costs
with (security_invoker = true)
as
select date_trunc('day', u.created_at) as dia,
       u.action,
       u.model,
       count(*) as llamadas,
       sum(u.cost_usd) as usd,
       avg(u.latency_ms)::integer as ms_prom,
       avg(u.input_tokens)::integer as ent_prom,
       avg(u.output_tokens)::integer as sal_prom,
       avg(case when u.escalated then 1 else 0 end) as tasa_escalamiento,
       avg(case when u.status = 'cache' then 1 else 0 end) as tasa_cache
  from public.ai_usage u
 group by 1, 2, 3;

revoke execute on function public.consume_quota(uuid, text, numeric, integer, numeric, numeric) from public, anon, authenticated;
revoke execute on function public.refund_quota(uuid, text, integer) from public, anon, authenticated;
revoke execute on function public.record_ai_cost(uuid, numeric) from public, anon, authenticated;
revoke execute on function public.register_strike(uuid, text) from public, anon, authenticated;
grant execute on function public.consume_quota(uuid, text, numeric, integer, numeric, numeric) to service_role;
grant execute on function public.refund_quota(uuid, text, integer) to service_role;
grant execute on function public.record_ai_cost(uuid, numeric) to service_role;
grant execute on function public.register_strike(uuid, text) to service_role;
revoke execute on function public.report_local_captures(integer) from public, anon;
revoke execute on function public.start_pro_trial() from public, anon;
grant execute on function public.report_local_captures(integer) to authenticated;
grant execute on function public.start_pro_trial() to authenticated;
