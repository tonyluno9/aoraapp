-- Pruebas de seguridad por filas. Correr con: npx supabase test db  (requiere `supabase start`).
begin;
create extension if not exists pgtap with schema extensions;
select plan(12);

insert into auth.users (id, email, is_anonymous, aud, role)
values
  ('11111111-1111-1111-1111-111111111111', 'ana@prueba.mx', false, 'authenticated', 'authenticated'),
  ('22222222-2222-2222-2222-222222222222', 'beto@prueba.mx', false, 'authenticated', 'authenticated');

select is((select plan_id from public.profiles where id = '11111111-1111-1111-1111-111111111111'), 'gratis',
  'el trigger crea el perfil en plan gratis');

insert into public.tasks (id, user_id, title)
values ('aaaaaaaa-0000-0000-0000-000000000001', '11111111-1111-1111-1111-111111111111', 'Tarea de Ana');

-- Como Beto.
set local role authenticated;
select set_config('request.jwt.claims', '{"sub":"22222222-2222-2222-2222-222222222222","role":"authenticated","email":"beto@prueba.mx"}', true);

select is((select count(*)::int from public.tasks), 0, 'Beto no ve tareas de Ana');
select throws_ok(
  $$ insert into public.tasks (user_id, title) values ('11111111-1111-1111-1111-111111111111', 'x') $$,
  '42501', null, 'Beto no inserta tareas a nombre de Ana');
select is((select count(*)::int from public.profiles), 1, 'Beto solo ve su perfil');
select throws_ok($$ update public.profiles set plan_id = 'pro' $$, '42501', null, 'nadie se pone Pro solo');
select lives_ok($$ update public.profiles set display_name = 'Beto' $$, 'puede editar su nombre');
select throws_ok($$ select * from public.integration_tokens $$, '42501', null, 'integration_tokens es solo del servicio');
select throws_ok($$ select * from public.ai_cache $$, '42501', null, 'ai_cache es solo del servicio');
select throws_ok($$ select public.consume_quota('22222222-2222-2222-2222-222222222222', 'interpret') $$,
  '42501', null, 'el cliente no ejecuta consume_quota');
select ok((select count(*) from public.plan_quotas) > 0, 'el catálogo de cuotas es legible');

-- Como Ana: comparte con Beto (ver).
select set_config('request.jwt.claims', '{"sub":"11111111-1111-1111-1111-111111111111","role":"authenticated","email":"ana@prueba.mx"}', true);
insert into public.task_shares (id, task_id, owner_id, shared_with_email, role)
values ('bbbbbbbb-0000-0000-0000-000000000001', 'aaaaaaaa-0000-0000-0000-000000000001',
        '11111111-1111-1111-1111-111111111111', 'beto@prueba.mx', 'ver');

select set_config('request.jwt.claims', '{"sub":"22222222-2222-2222-2222-222222222222","role":"authenticated","email":"beto@prueba.mx"}', true);
select ok(public.accept_share('bbbbbbbb-0000-0000-0000-000000000001'), 'Beto acepta la invitación por correo');
select is_empty(
  $$ update public.tasks set title = 'cambio' where id = 'aaaaaaaa-0000-0000-0000-000000000001' returning id $$,
  'con rol ver no puede editar');

select * from finish();
rollback;
