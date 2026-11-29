-- Pruebas de cuotas y strikes. Correr con: npx supabase test db  (requiere `supabase start` y seed).
begin;
create extension if not exists pgtap with schema extensions;
select plan(8);

insert into auth.users (id, email, is_anonymous, aud, role)
values ('33333333-3333-3333-3333-333333333333', 'cuota@prueba.mx', false, 'authenticated', 'authenticated'),
       ('44444444-4444-4444-4444-444444444444', null, true, 'authenticated', 'authenticated');

select ok((public.consume_quota('33333333-3333-3333-3333-333333333333', 'interpret') ->> 'ok')::boolean, 'frase 1');
select ok((public.consume_quota('33333333-3333-3333-3333-333333333333', 'ask') ->> 'ok')::boolean, 'frase 2 (ask comparte bolsa)');
select is((public.consume_quota('33333333-3333-3333-3333-333333333333', 'estimate') ->> 'remaining')::int, 0, 'frase 3, quedan 0');
select is(public.consume_quota('33333333-3333-3333-3333-333333333333', 'interpret') ->> 'reason', 'quota_exceeded',
  'la 4.ª frase del día se rechaza');
select public.refund_quota('33333333-3333-3333-3333-333333333333', 'interpret');
select ok((public.consume_quota('33333333-3333-3333-3333-333333333333', 'interpret') ->> 'ok')::boolean,
  'refund_quota devuelve la unidad');
select is(public.consume_quota('44444444-4444-4444-4444-444444444444', 'replan') ->> 'reason', 'quota_exceeded',
  'anónimo no tiene replan con IA');

select public.register_strike('33333333-3333-3333-3333-333333333333', 'off_topic');
select public.register_strike('33333333-3333-3333-3333-333333333333', 'off_topic');
select ok(public.register_strike('33333333-3333-3333-3333-333333333333', 'off_topic') > now(),
  '3 strikes en 10 min bloquean');
select ok((select blocked_until from public.ai_blocks where user_id = '33333333-3333-3333-3333-333333333333')
  <= now() + interval '15 minutes', 'el primer bloqueo dura 15 min');

select * from finish();
rollback;
