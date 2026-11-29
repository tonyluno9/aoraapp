-- AORAA · 0700 · Tareas programadas (pg_cron + pg_net). Fuente: docs/03 §8.
--
-- Los jobs NO se activan con la migración: necesitan dos secretos en Vault que se crean
-- después de desplegar (docs/10 §15):
--   select vault.create_secret('https://<PROJECT_REF>.supabase.co', 'project_url');
--   select vault.create_secret('<CRON_SECRET>', 'cron_secret');
-- y luego:
--   select public.schedule_aoraa_jobs();
--
-- Nunca se escribe la llave en texto plano en la definición del job: cada ejecución la lee de
-- vault.decrypted_secrets dentro de public.invoke_edge_function().
-- pg_cron usa UTC. Ciudad de México = UTC−6 (sin horario de verano desde 2022).

-- Llama a una Edge Function con Bearer CRON_SECRET. Devuelve el id de la petición de pg_net
-- (o null si faltan los secretos de Vault, para que el job no truene).
create or replace function public.invoke_edge_function(p_function text, p_body jsonb default '{}'::jsonb)
returns bigint
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_url text;
  v_secret text;
  v_request_id bigint;
begin
  if p_function !~ '^[a-z][a-z0-9-]{1,40}$' then
    raise exception 'Nombre de función inválido: %', p_function;
  end if;
  select ds.decrypted_secret into v_url from vault.decrypted_secrets ds where ds.name = 'project_url';
  select ds.decrypted_secret into v_secret from vault.decrypted_secrets ds where ds.name = 'cron_secret';
  if v_url is null or v_secret is null then
    raise warning 'AORAA: faltan los secretos project_url / cron_secret en Vault; no se llamó a %', p_function;
    return null;
  end if;
  select net.http_post(
    url := rtrim(v_url, '/') || '/functions/v1/' || p_function,
    headers := jsonb_build_object(
      'Content-Type', 'application/json',
      'Authorization', 'Bearer ' || v_secret
    ),
    body := coalesce(p_body, '{}'::jsonb),
    timeout_milliseconds := 30000
  ) into v_request_id;
  return v_request_id;
end;
$$;

-- Despacha la cola de salida (sync_queue) solo a los proveedores que tienen cambios pendientes.
create or replace function public.dispatch_sync_queue()
returns integer
language plpgsql
security definer
set search_path = ''
as $$
declare
  r record;
  v_calls integer := 0;
begin
  for r in
    select distinct
      case i.provider
        when 'google_calendar' then 'sync-google'
        when 'microsoft' then 'sync-microsoft'
        when 'notion' then 'sync-notion'
        when 'todoist' then 'sync-todoist'
        when 'apple_caldav' then 'sync-apple'
      end as fn
      from public.sync_queue q
      join public.integrations i on i.id = q.integration_id and i.status = 'conectada'
     where i.provider in ('google_calendar', 'microsoft', 'notion', 'todoist', 'apple_caldav')
       and q.attempts < 8
  loop
    perform public.invoke_edge_function(r.fn, jsonb_build_object('mode', 'incremental', 'scope', 'outbox'));
    v_calls := v_calls + 1;
  end loop;
  return v_calls;
end;
$$;

-- Programa (o reprograma) todos los jobs de AORAA. Idempotente.
create or replace function public.schedule_aoraa_jobs()
returns setof text
language plpgsql
security definer
set search_path = ''
as $$
begin
  if not exists (select 1 from vault.decrypted_secrets where name = 'project_url')
     or not exists (select 1 from vault.decrypted_secrets where name = 'cron_secret') then
    raise exception 'Primero crea los secretos project_url y cron_secret en Vault (docs/10 §15)';
  end if;

  -- Avisos push programados.
  perform cron.schedule('aoraa-notify', '* * * * *',
    $job$ select public.invoke_edge_function('notify', '{}'::jsonb); $job$);

  -- Cola de salida AORAA → proveedores (solo llama si hay filas).
  perform cron.schedule('aoraa-sync-push', '* * * * *',
    $job$ select public.dispatch_sync_queue(); $job$);

  -- Respaldo por sondeo: solo integraciones sin webhook vivo (lo decide cada función).
  perform cron.schedule('aoraa-sync-poll', '*/15 * * * *', $job$
    select public.invoke_edge_function('sync-google', '{"mode":"incremental","scope":"poll"}'::jsonb);
    select public.invoke_edge_function('sync-microsoft', '{"mode":"incremental","scope":"poll"}'::jsonb);
    select public.invoke_edge_function('sync-notion', '{"mode":"incremental","scope":"poll"}'::jsonb);
    select public.invoke_edge_function('sync-todoist', '{"mode":"incremental","scope":"poll"}'::jsonb);
    select public.invoke_edge_function('sync-apple', '{"mode":"incremental","scope":"poll"}'::jsonb);
  $job$);

  perform cron.schedule('aoraa-classroom-poll', '0 */2 * * *',
    $job$ select public.invoke_edge_function('sync-classroom', '{"mode":"incremental","scope":"poll"}'::jsonb); $job$);

  -- 03:00 Ciudad de México.
  perform cron.schedule('aoraa-maintenance', '0 9 * * *',
    $job$ select public.invoke_edge_function('maintenance', '{}'::jsonb); $job$);

  -- Domingo 18:00 Ciudad de México = lunes 00:00 UTC.
  perform cron.schedule('aoraa-weekly-submit', '0 0 * * 1',
    $job$ select public.invoke_edge_function('weekly-review', '{"op":"submit"}'::jsonb); $job$);

  perform cron.schedule('aoraa-weekly-collect', '*/15 * * * *', $job$
    select public.invoke_edge_function('weekly-review', '{"op":"collect"}'::jsonb)
     where exists (select 1 from public.ai_batches b where b.collected_at is null);
  $job$);

  return query select j.jobname::text from cron.job j where j.jobname like 'aoraa-%' order by 1;
end;
$$;

-- Quita todos los jobs de AORAA (por ejemplo, antes de rotar CRON_SECRET).
create or replace function public.unschedule_aoraa_jobs()
returns integer
language plpgsql
security definer
set search_path = ''
as $$
declare
  r record;
  v_count integer := 0;
begin
  for r in select j.jobname from cron.job j where j.jobname like 'aoraa-%' loop
    perform cron.unschedule(r.jobname);
    v_count := v_count + 1;
  end loop;
  return v_count;
end;
$$;

revoke execute on function public.invoke_edge_function(text, jsonb) from public, anon, authenticated;
revoke execute on function public.dispatch_sync_queue() from public, anon, authenticated;
revoke execute on function public.schedule_aoraa_jobs() from public, anon, authenticated;
revoke execute on function public.unschedule_aoraa_jobs() from public, anon, authenticated;

-- Activar después de crear los secretos de Vault (docs/10 §15):
-- select public.schedule_aoraa_jobs();
