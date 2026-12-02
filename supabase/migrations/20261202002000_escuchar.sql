-- AORA · Escuchar mejor (docs/15-voz.md §8): la función `escuchar` transcribe lo que dices con
-- Whisper en la nube (Groq u OpenAI, según STT_PROVIDER) cuando el reconocimiento del navegador
-- no basta. Cada transcripción cuenta una en la bolsa 'escuchar'. No es IA de texto: no entra al
-- límite por minuto de la IA ni a sus topes de costo (~US$0.0001 por frase con Groq).
-- El audio no se guarda en ningún lado: va al proveedor y se descarta.

alter table public.plan_quotas drop constraint if exists plan_quotas_action_check;
alter table public.plan_quotas add constraint plan_quotas_action_check check (action in (
  'frase', 'replan', 'analyze_day', 'escalation', 'weekly_review', 'travel', 'travel_traffic', 'voz', 'horario', 'aura', 'escuchar', 'all'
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
    when p_action = 'escuchar' then 'escuchar'
    else null
  end;
$$;

insert into public.plan_quotas (plan_id, action, period, limit_count, cost_cap_usd) values
  ('anonimo', 'escuchar', 'dia',    0,    null),
  ('anonimo', 'escuchar', 'minuto', 0,    null),
  ('gratis',  'escuchar', 'dia',    300,  null),
  ('gratis',  'escuchar', 'minuto', 20,   null),
  ('pro',     'escuchar', 'dia',    1000, null),
  ('pro',     'escuchar', 'minuto', 30,   null)
on conflict (plan_id, action, period) do update
  set limit_count = excluded.limit_count, cost_cap_usd = excluded.cost_cap_usd;
