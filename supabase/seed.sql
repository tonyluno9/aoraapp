-- AORAA · Planes y cuotas por defecto.
-- Fuente: docs/04-ia.md §8 (tabla de bolsas) y docs/07-modelo-de-negocio.md §1, §3 y §12.2.
-- Es idempotente: se puede volver a ejecutar para restaurar los valores.
-- Para cambiar un límite sin desplegar:
--   update public.plan_quotas set limit_count = 5 where plan_id = 'gratis' and action = 'frase' and period = 'dia';

insert into public.plans (id, name, price_mxn_month, active) values
  ('anonimo', 'Sin cuenta', 0, true),
  ('gratis', 'Gratis', 0, true),
  ('pro', 'Pro', 99, true)
on conflict (id) do update
  set name = excluded.name, price_mxn_month = excluded.price_mxn_month, active = excluded.active;

insert into public.plan_quotas (plan_id, action, period, limit_count, cost_cap_usd) values
  -- Anónimo (propuesta de docs/04 §8).
  ('anonimo', 'frase',          'dia',    2,    null),
  ('anonimo', 'replan',         'semana', 0,    null),
  ('anonimo', 'analyze_day',    'dia',    0,    null),
  ('anonimo', 'escalation',     'mes',    0,    null),
  ('anonimo', 'weekly_review',  'semana', 0,    null),
  ('anonimo', 'travel',         'mes',    5,    null),
  ('anonimo', 'travel_traffic', 'dia',    0,    null),
  ('anonimo', 'voz',            'dia',    0, null),
  ('anonimo', 'voz',            'minuto', 4, null),
  ('anonimo', 'horario',        'dia',    3, null),
  ('anonimo', 'horario',        'minuto', 2, null),
  ('anonimo', 'all',            'minuto', 4,    null),
  ('anonimo', 'all',            'mes',    null, 0.03),

  -- Gratis (docs/07 §1 y §12.2).
  ('gratis', 'frase',          'dia',    80,   null),
  ('gratis', 'aura',           'dia',    150,  null),
  ('gratis', 'replan',         'semana', 2,    null),
  ('gratis', 'analyze_day',    'dia',    0,    null),
  ('gratis', 'escalation',     'mes',    2,    null),
  ('gratis', 'weekly_review',  'semana', 0,    null),
  ('gratis', 'travel',         'mes',    10,   null),
  ('gratis', 'travel_traffic', 'dia',    0,    null),
  ('gratis', 'voz',            'dia',    0, null),
  ('gratis', 'voz',            'minuto', 6, null),
  ('gratis', 'horario',        'dia',    3, null),
  ('gratis', 'horario',        'minuto', 2, null),
  ('gratis', 'all',            'minuto', 20,   null),
  ('gratis', 'all',            'mes',    null, 0.75),

  -- Pro (uso justo). Donde 04 y 07 dan límites distintos se aplican los dos:
  -- replan 10 al día y 70 a la semana; escalamiento 3 al día y 30 al mes.
  ('pro', 'frase',          'dia',    300,  null),
  ('pro', 'aura',           'dia',    400,  null),
  ('pro', 'replan',         'dia',    10,   null),
  ('pro', 'replan',         'semana', 70,   null),
  ('pro', 'analyze_day',    'dia',    5,    null),
  ('pro', 'escalation',     'dia',    3,    null),
  ('pro', 'escalation',     'mes',    30,   null),
  ('pro', 'weekly_review',  'semana', 1,    null),
  ('pro', 'travel',         'mes',    150,  null),
  ('pro', 'travel_traffic', 'dia',    1,    null),
  ('pro', 'voz',            'dia',    150, null),
  ('pro', 'voz',            'minuto', 12, null),
  ('pro', 'horario',        'dia',    10, null),
  ('pro', 'horario',        'minuto', 3, null),
  ('pro', 'all',            'minuto', 30,   null),
  ('pro', 'all',            'mes',    null, 2.50)
on conflict (plan_id, action, period) do update
  set limit_count = excluded.limit_count, cost_cap_usd = excluded.cost_cap_usd;
