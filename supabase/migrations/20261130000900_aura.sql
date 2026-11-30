-- AORA · Cuota propia de Aura, la asistente de voz (docs/04 §5.6b y §8).
-- Lo que Aura no entiende con sus reglas se lo pregunta a Haiku (acción `aura` de la función `ai`).
-- Antes contaba como una frase ('frase': 3 al día en Gratis) y se acababa enseguida; ahora tiene
-- su bolsa 'aura'. Es IA de texto: entra al límite por minuto ('all') y a los topes de costo.
-- Costo aproximado: US$0.0004 por respuesta (Haiku, ~2,000 tokens de entrada y ~80 de salida).

alter table public.plan_quotas drop constraint if exists plan_quotas_action_check;
alter table public.plan_quotas add constraint plan_quotas_action_check check (action in (
  'frase', 'replan', 'analyze_day', 'escalation', 'weekly_review', 'travel', 'travel_traffic', 'voz', 'horario', 'aura', 'all'
));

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
    when p_action = 'voz' then 'voz'
    when p_action = 'horario' then 'horario'
    when p_action = 'aura' then 'aura'
    else null
  end;
$$;

-- Igual que en 0400, con 'aura' entre las bolsas de IA (límite por minuto y topes de costo).
-- `create or replace` conserva los permisos (solo service_role puede ejecutarla).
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
  v_is_ai := v_bucket in ('frase', 'replan', 'analyze_day', 'escalation', 'weekly_review', 'aura');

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

-- Límites por día (docs/04 §8): alcanzan para hablarle todo el día sin pensar en la cuota.
insert into public.plan_quotas (plan_id, action, period, limit_count, cost_cap_usd) values
  ('anonimo', 'aura', 'dia', 10,  null),
  ('gratis',  'aura', 'dia', 30,  null),
  ('pro',     'aura', 'dia', 200, null)
on conflict (plan_id, action, period) do update
  set limit_count = excluded.limit_count, cost_cap_usd = excluded.cost_cap_usd;
