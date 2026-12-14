create table if not exists public.branch_evaluations (
  id text primary key,
  member_id text not null,
  evaluation jsonb not null
);

alter table public.branch_evaluations enable row level security;
revoke all on public.branch_evaluations from public, anon, authenticated;
grant select, insert, update, delete on public.branch_evaluations to authenticated;

create or replace function public.is_branch_evaluation_admin()
returns boolean
language sql
stable
security definer
set search_path = public, pg_temp
as $$
  select lower(coalesce(auth.jwt() ->> 'email', '')) = 'eic000123@gmail.com'
    or exists (
      select 1
      from public.profiles
      where id = auth.uid()
        and role = 'admin'
        and active = true
    );
$$;

revoke all on function public.is_branch_evaluation_admin() from public, anon;
grant execute on function public.is_branch_evaluation_admin() to authenticated;

drop policy if exists "Admins manage branch evaluations" on public.branch_evaluations;
create policy "Admins manage branch evaluations"
  on public.branch_evaluations
  for all
  to authenticated
  using (public.is_branch_evaluation_admin())
  with check (public.is_branch_evaluation_admin());

insert into public.branch_evaluations (id, member_id, evaluation)
select evaluation ->> 'id', evaluation ->> 'memberId', evaluation
from public.app_state as state
cross join lateral jsonb_array_elements(
  case
    when jsonb_typeof(state.value -> 'evaluations') = 'array'
      then state.value -> 'evaluations'
    else '[]'::jsonb
  end
) as evaluations(evaluation)
where coalesce(evaluation ->> 'id', '') <> ''
  and coalesce(evaluation ->> 'memberId', '') <> ''
on conflict (id) do update
set member_id = excluded.member_id,
    evaluation = excluded.evaluation;

update public.app_state
set value = value - 'evaluations',
    updated_at = now()
where jsonb_typeof(value) = 'object'
  and value ? 'evaluations';

create or replace function public.strip_branch_evaluations_from_app_state()
returns trigger
language plpgsql
set search_path = public, pg_temp
as $$
begin
  if jsonb_typeof(new.value) = 'object' then
    new.value := new.value - 'evaluations';
  end if;
  return new;
end;
$$;

drop trigger if exists strip_branch_evaluations_from_app_state on public.app_state;
create trigger strip_branch_evaluations_from_app_state
before insert or update on public.app_state
for each row
execute function public.strip_branch_evaluations_from_app_state();

create or replace function public.replace_branch_evaluations(p_evaluations jsonb)
returns void
language plpgsql
security definer
set search_path = public, pg_temp
as $$
begin
  if not public.is_branch_evaluation_admin() then
    raise exception '관리자 권한이 필요합니다.' using errcode = '42501';
  end if;

  if jsonb_typeof(p_evaluations) is distinct from 'array' then
    raise exception '운영평가 데이터 형식이 올바르지 않습니다.';
  end if;

  if exists (
    select 1
    from jsonb_array_elements(p_evaluations) as items(item)
    where jsonb_typeof(item) <> 'object'
      or coalesce(item ->> 'id', '') = ''
      or coalesce(item ->> 'memberId', '') = ''
  ) then
    raise exception '운영평가 항목의 필수 정보가 누락되었습니다.';
  end if;

  delete from public.branch_evaluations;
  insert into public.branch_evaluations (id, member_id, evaluation)
  select item ->> 'id', item ->> 'memberId', item
  from jsonb_array_elements(p_evaluations) as items(item);
end;
$$;

revoke all on function public.replace_branch_evaluations(jsonb) from public, anon;
grant execute on function public.replace_branch_evaluations(jsonb) to authenticated;
