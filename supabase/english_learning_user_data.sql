-- Reference schema for the hosted Supabase project.
-- The deployed version is managed through the connected idea account.

create table if not exists public.english_learning_user_data (
  user_id uuid primary key references auth.users (id) on delete cascade,
  payload jsonb not null default '{}'::jsonb,
  updated_at timestamptz not null default now()
);

alter table public.english_learning_user_data enable row level security;

revoke all on table public.english_learning_user_data from anon, authenticated;
grant select, insert, update on table public.english_learning_user_data to authenticated;

drop policy if exists "Users can manage their own English learning data"
  on public.english_learning_user_data;

create policy "Users can manage their own English learning data"
  on public.english_learning_user_data
  for all
  to authenticated
  using ((select auth.uid()) = user_id)
  with check ((select auth.uid()) = user_id);
