-- Aura funciona con Haiku (docs/04 §2b): todo lo que hay que entender (anotar, recordar, mover,
-- borrar, metas, preguntas) pasa por `aura`, y cada tarea nueva además por `interpret`. Con lo
-- medido (~$0.0003 por orden y ~$0.0005 por frase), alguien que le habla 30 veces al día gasta
-- ~$0.45 al mes: el tope del plan Gratis sube a $0.75. Si se acaba, la app sigue con las reglas.
insert into public.plan_quotas (plan_id, action, period, limit_count, cost_cap_usd) values
  ('gratis', 'frase', 'dia',    80,   null),
  ('gratis', 'aura',  'dia',    150,  null),
  ('gratis', 'all',   'minuto', 20,   null),
  ('gratis', 'all',   'mes',    null, 0.75),
  ('pro',    'frase', 'dia',    300,  null),
  ('pro',    'aura',  'dia',    400,  null),
  ('pro',    'all',   'minuto', 30,   null)
on conflict (plan_id, action, period) do update
  set limit_count = excluded.limit_count, cost_cap_usd = excluded.cost_cap_usd;
