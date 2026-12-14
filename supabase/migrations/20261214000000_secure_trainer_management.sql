create table if not exists public.trainer_applications (
  id text primary key,
  user_id uuid references auth.users(id) on delete set null,
  name text not null,
  phone text not null,
  email text not null,
  center text not null,
  note text,
  status text not null default 'pending',
  created_at timestamptz not null default now(),
  reviewed_at timestamptz,
  reviewed_by text
);

alter table public.trainer_applications
  add column if not exists user_id uuid references auth.users(id) on delete set null,
  add column if not exists email text;

create unique index if not exists trainer_applications_user_id_key
  on public.trainer_applications(user_id)
  where user_id is not null;

alter table public.trainer_applications enable row level security;

do $$
declare
  policy_name text;
begin
  for policy_name in
    select policyname
    from pg_policies
    where schemaname = 'public'
      and tablename = 'trainer_applications'
  loop
    execute format('drop policy %I on public.trainer_applications', policy_name);
  end loop;
end
$$;

revoke all on public.trainer_applications from public, anon, authenticated;
grant all on public.trainer_applications to service_role;

update auth.users as auth_user
set raw_app_meta_data = coalesce(auth_user.raw_app_meta_data, '{}'::jsonb)
  || jsonb_build_object('trainer_approved', true)
from public.profiles as profile
where profile.id = auth_user.id
  and profile.role = 'trainer'
  and profile.active = true;

create or replace function public.create_trainer_application_from_signup()
returns trigger
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  app_id_type text;
begin
  if new.raw_user_meta_data ->> 'trainer_application' is distinct from 'true' then
    return new;
  end if;

  if coalesce(new.raw_user_meta_data ->> 'trainer_name', '') = ''
     or coalesce(new.raw_user_meta_data ->> 'phone', '') = ''
     or coalesce(new.raw_user_meta_data ->> 'center', '') = ''
     or new.email is null then
    raise exception 'Trainer application fields are incomplete';
  end if;
  if length(new.raw_user_meta_data ->> 'trainer_name') > 30
     or length(new.raw_user_meta_data ->> 'phone') > 20
     or length(new.raw_user_meta_data ->> 'center') > 50
     or length(coalesce(new.raw_user_meta_data ->> 'note', '')) > 500 then
    raise exception 'Trainer application fields exceed their allowed lengths';
  end if;

  select data_type into app_id_type
  from information_schema.columns
  where table_schema = 'public'
    and table_name = 'trainer_applications'
    and column_name = 'id';

  if app_id_type = 'uuid' then
    insert into public.trainer_applications
      (id, user_id, name, phone, email, center, note, status, created_at)
    values
      (gen_random_uuid(), new.id, new.raw_user_meta_data ->> 'trainer_name',
       new.raw_user_meta_data ->> 'phone', new.email,
       new.raw_user_meta_data ->> 'center', new.raw_user_meta_data ->> 'note',
       'pending', now());
  else
    insert into public.trainer_applications
      (id, user_id, name, phone, email, center, note, status, created_at)
    values
      ('ta_' || gen_random_uuid()::text, new.id,
       new.raw_user_meta_data ->> 'trainer_name',
       new.raw_user_meta_data ->> 'phone', new.email,
       new.raw_user_meta_data ->> 'center', new.raw_user_meta_data ->> 'note',
       'pending', now());
  end if;

  update public.profiles
  set role = 'trainer',
      trainer_name = new.raw_user_meta_data ->> 'trainer_name',
      active = false
  where id = new.id;

  return new;
end;
$$;

revoke all on function public.create_trainer_application_from_signup() from public, anon, authenticated;

drop trigger if exists zz_trainer_application_signup on auth.users;
create trigger zz_trainer_application_signup
after insert on auth.users
for each row execute function public.create_trainer_application_from_signup();
