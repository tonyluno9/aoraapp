-- Motor tipo Muse, fase A (docs/17 §3): el resumen de la plática con Aura (viaja entre
-- dispositivos) y la marca del repaso nocturno, que corre de 2:00 a 5:40 en Ciudad de México.

alter table public.preferences
  add column if not exists aura_summary jsonb
    check (aura_summary is null or (jsonb_typeof(aura_summary) = 'object' and char_length(coalesce(aura_summary ->> 'text', '')) <= 800)),
  add column if not exists aura_reviewed_at timestamptz;

-- Cada 20 min de 08:00 a 11:40 UTC (2:00 a 5:40 CDMX); la función revisa a cada persona una vez
-- por noche. Si faltan los secretos de Vault, invoke_edge_function solo avisa (no truena).
do $$
begin
  if exists (select 1 from pg_extension where extname = 'pg_cron') then
    perform cron.schedule('aoraa-aura-repaso', '*/20 8-11 * * *',
      $job$ select public.invoke_edge_function('aura-repaso', '{}'::jsonb); $job$);
  end if;
end;
$$;
