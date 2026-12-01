-- Lugares que se relacionan solos y traslados que se calculan una vez (docs/06 §1b):
-- · aliases: otros nombres con los que hablas del lugar ("la facu", "Facultad de Ingeniería").
-- · travel_mode: en qué vas a ese lugar (Aura lo pregunta la primera vez).
-- · travel_min: lo que te toma llegar desde casa con ese medio. Maps lo calcula una vez y tú lo
--   confirmas; es tu dato (no se guarda la respuesta de Google, que se queda 24 h en travel_times).
alter table public.places
  add column if not exists aliases text[] not null default '{}'
    check (cardinality(aliases) <= 12),
  add column if not exists travel_mode text
    check (travel_mode is null or travel_mode in ('coche', 'moto', 'transporte_publico', 'bici', 'a_pie')),
  add column if not exists travel_min integer
    check (travel_min is null or travel_min between 1 and 600);
