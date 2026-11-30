-- Motor tipo Muse, fase B (docs/17 §3.3): metas que avanzan solas. La meta vive en las
-- preferencias de la persona (RLS: solo ella) y cada sesión agendada lleva su meta.

alter table public.preferences
  add column if not exists goals jsonb not null default '[]'::jsonb
    check (jsonb_typeof(goals) = 'array' and jsonb_array_length(goals) <= 30);

alter table public.tasks
  add column if not exists goal_id text check (goal_id is null or char_length(goal_id) <= 80);

create index if not exists tasks_goal_idx on public.tasks (user_id, goal_id) where goal_id is not null;
