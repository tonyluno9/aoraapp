-- AORA · Voz natural para las frases que cambian (docs/15-voz.md §4, capa 2) y lectura de horarios.
-- Agrega la bolsa 'voz' a las cuotas: cada frase generada por la función `voz` cuenta una.
-- Agrega la bolsa 'horario': cada foto o PDF que lee la función `horario` cuenta una.
-- No es IA de texto: no entra al límite por minuto ni al tope de costo de la IA.
-- No se guarda audio en el servidor: la caché vive en el dispositivo (privacidad).

alter table public.plan_quotas drop constraint if exists plan_quotas_action_check;
alter table public.plan_quotas add constraint plan_quotas_action_check check (action in (
  'frase', 'replan', 'analyze_day', 'escalation', 'weekly_review', 'travel', 'travel_traffic', 'voz', 'horario', 'all'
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
    else null
  end;
$$;

-- Límites (docs/15 §7): la voz generada es de Pro (uso justo); Gratis y sin cuenta usan las
-- frases y piezas grabadas (sin costo) y la voz del teléfono. El de minuto frena el abuso
-- (usar AORA como generador de voz gratis).
insert into public.plan_quotas (plan_id, action, period, limit_count, cost_cap_usd) values
  ('anonimo', 'voz', 'dia',    0,   null),
  ('anonimo', 'voz', 'minuto', 4,   null),
  ('gratis',  'voz', 'dia',    0,   null),
  ('gratis',  'voz', 'minuto', 6,   null),
  ('pro',     'voz', 'dia',    150, null),
  ('pro',     'voz', 'minuto', 12,  null),
  -- Leer el horario (Haiku con visión, ~US$0.001 por foto): unas cuantas al día bastan.
  ('anonimo', 'horario', 'dia',    3,   null),
  ('anonimo', 'horario', 'minuto', 2,   null),
  ('gratis',  'horario', 'dia',    3,   null),
  ('gratis',  'horario', 'minuto', 2,   null),
  ('pro',     'horario', 'dia',    10,  null),
  ('pro',     'horario', 'minuto', 3,   null)
on conflict (plan_id, action, period) do update
  set limit_count = excluded.limit_count, cost_cap_usd = excluded.cost_cap_usd;
