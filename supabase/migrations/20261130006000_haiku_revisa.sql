-- Haiku revisa todo lo que crea o cambia tareas (como Muse, docs/04 §2): cada tarea nueva pasa
-- por `interpret` (bolsa 'frase') y cada orden que cambia tareas por `aura`. Con 3 frases al día
-- y $0.10 al mes, el plan Gratis se quedaba sin revisión enseguida. Con el uso real medido
-- (~$0.0005 por frase y ~$0.0003 por orden con Haiku 5.5), 20 comandos al día son ~$0.30 al mes.
-- Si se acaba, la app sigue con las reglas sin avisos (la revisión es silenciosa).
insert into public.plan_quotas (plan_id, action, period, limit_count, cost_cap_usd) values
  ('gratis', 'frase', 'dia',    40,   null),
  ('gratis', 'aura',  'dia',    60,   null),
  ('gratis', 'all',   'minuto', 10,   null),
  ('gratis', 'all',   'mes',    null, 0.40),
  ('pro',    'frase', 'dia',    150,  null),
  ('pro',    'all',   'minuto', 20,   null)
on conflict (plan_id, action, period) do update
  set limit_count = excluded.limit_count, cost_cap_usd = excluded.cost_cap_usd;
