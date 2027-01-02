create extension if not exists pgcrypto;

create table if not exists public.recruitment_applications (
  id uuid primary key default gen_random_uuid(),
  application_code text not null unique default ('VCS-' || upper(substr(encode(gen_random_bytes(6), 'hex'), 1, 8))),
  full_name text not null check (char_length(full_name) < 100),
  contact text not null check (contact ~ '^[0-9]{10}$'),
  email text not null,
  scholar_number text not null,
  branch text not null,
  section text not null,
  vertical text not null,
  resume text,
  codeforces text,
  codechef text,
  leetcode text,
  created_at timestamptz not null default now()
);

alter table public.recruitment_applications enable row level security;
create table if not exists public.recruitment_admins (user_id uuid primary key references auth.users(id) on delete cascade);
alter table public.recruitment_admins enable row level security;
create table if not exists public.recruitment_superadmin (user_id uuid primary key references auth.users(id) on delete cascade);
alter table public.recruitment_superadmin enable row level security;
create table if not exists public.moderators (user_id uuid primary key references auth.users(id) on delete cascade);
alter table public.moderators enable row level security;
revoke all on public.recruitment_applications from anon, authenticated;
revoke all on public.recruitment_admins from anon, authenticated;
revoke all on public.recruitment_superadmin, public.moderators from anon, authenticated;
grant insert on public.recruitment_applications to anon, authenticated;
grant select on public.recruitment_applications to authenticated;
grant update, delete on public.recruitment_applications to authenticated;
grant select on public.recruitment_admins, public.recruitment_superadmin, public.moderators to authenticated;

drop policy if exists "public can submit applications" on public.recruitment_applications;
create policy "public can submit applications"
on public.recruitment_applications for insert to anon, authenticated
with check (
  auth.uid() is null
  or exists (select 1 from public.recruitment_admins a where a.user_id = auth.uid())
  or exists (select 1 from public.recruitment_superadmin s where s.user_id = auth.uid())
  or not exists (select 1 from public.moderators m where m.user_id = auth.uid())
);

drop policy if exists "authorized recruitment staff can view applications" on public.recruitment_applications;
create policy "authorized recruitment staff can view applications"
on public.recruitment_applications for select to authenticated
using (
  exists (select 1 from public.recruitment_admins a where a.user_id = auth.uid())
  or exists (select 1 from public.recruitment_superadmin s where s.user_id = auth.uid())
  or exists (select 1 from public.moderators m where m.user_id = auth.uid())
);

drop policy if exists "admins can update applications" on public.recruitment_applications;
create policy "authorized recruitment staff can update applications"
on public.recruitment_applications for update to authenticated
using (
  exists (select 1 from public.recruitment_admins a where a.user_id = auth.uid())
  or exists (select 1 from public.recruitment_superadmin s where s.user_id = auth.uid())
  or exists (select 1 from public.moderators m where m.user_id = auth.uid())
)
with check (
  exists (select 1 from public.recruitment_admins a where a.user_id = auth.uid())
  or exists (select 1 from public.recruitment_superadmin s where s.user_id = auth.uid())
  or exists (select 1 from public.moderators m where m.user_id = auth.uid())
);

drop policy if exists "admins can delete applications" on public.recruitment_applications;
create policy "admins can delete applications"
on public.recruitment_applications for delete to authenticated
using (
  exists (select 1 from public.recruitment_admins a where a.user_id = auth.uid())
  or exists (select 1 from public.recruitment_superadmin s where s.user_id = auth.uid())
);

drop policy if exists "admins can read own admin record" on public.recruitment_admins;
create policy "admins can read own admin record"
on public.recruitment_admins for select to authenticated
using (user_id = auth.uid());

drop policy if exists "superadmins can read own role" on public.recruitment_superadmin;
create policy "superadmins can read own role"
on public.recruitment_superadmin for select to authenticated
using (user_id = auth.uid());

drop policy if exists "moderators can read own role" on public.moderators;
create policy "moderators can read own role"
on public.moderators for select to authenticated
using (user_id = auth.uid());

create or replace function public.restrict_recruitment_moderator_updates()
returns trigger
language plpgsql
as $$
begin
  if auth.role() = 'service_role' then
    return new;
  end if;

  if exists (select 1 from public.recruitment_admins a where a.user_id = auth.uid())
     or exists (select 1 from public.recruitment_superadmin s where s.user_id = auth.uid()) then
    return new;
  end if;

  if not exists (select 1 from public.moderators m where m.user_id = auth.uid()) then
    raise exception 'Recruitment role required';
  end if;

  if (to_jsonb(new) - array[
        'round_2_marks', 'round_2_admin_email', 'round_2_status'
      ]) is distinct from
     (to_jsonb(old) - array[
        'round_2_marks', 'round_2_admin_email', 'round_2_status'
      ]) then
    raise exception 'Moderators may only update Round 2 marks and decisions';
  end if;

  if new.round_2_marks is not distinct from old.round_2_marks
     and new.round_2_admin_email is distinct from old.round_2_admin_email then
    raise exception 'Moderator attribution can only change with Round 2 marks';
  end if;

  if new.round_2_marks is distinct from old.round_2_marks
     and new.round_2_admin_email is distinct from (auth.jwt() ->> 'email') then
    raise exception 'Round 2 mark attribution must match the signed-in user';
  end if;

  return new;
end;
$$;

drop trigger if exists restrict_recruitment_moderator_updates on public.recruitment_applications;
create trigger restrict_recruitment_moderator_updates
before update on public.recruitment_applications
for each row execute function public.restrict_recruitment_moderator_updates();

create or replace function public.get_recruitment_team_directory()
returns table (
  user_id uuid,
  display_name text,
  email text,
  role text
)
language plpgsql
stable
security definer
set search_path = ''
as $function$
begin
  if auth.uid() is null or not (
    exists (select 1 from public.recruitment_admins a where a.user_id = auth.uid())
    or exists (select 1 from public.recruitment_superadmin s where s.user_id = auth.uid())
    or exists (select 1 from public.moderators m where m.user_id = auth.uid())
  ) then
    raise exception 'Recruitment staff access required' using errcode = '42501';
  end if;

  return query
  with role_assignments as (
    select a.user_id, 'admin'::text as role_name, 2 as priority
    from public.recruitment_admins a
    union all
    select s.user_id, 'superadmin'::text as role_name, 1 as priority
    from public.recruitment_superadmin s
    union all
    select m.user_id, 'moderator'::text as role_name, 3 as priority
    from public.moderators m
  ),
  primary_roles as (
    select distinct on (ra.user_id) ra.user_id, ra.role_name, ra.priority
    from role_assignments ra
    order by ra.user_id, ra.priority
  )
  select
    r.user_id::uuid,
    coalesce(
      nullif(pg_catalog.btrim(u.raw_user_meta_data ->> 'full_name'), ''),
      nullif(pg_catalog.btrim(u.raw_user_meta_data ->> 'name'), ''),
      nullif(pg_catalog.split_part(coalesce(u.email, ''), '@', 1), ''),
      'Recruitment account'
    )::text,
    coalesce(u.email::text, '')::text,
    case r.role_name
      when 'superadmin' then 'Superadmins'
      when 'admin' then 'Admins'
      else 'Moderators'
    end::text
  from primary_roles r
  join auth.users u on u.id = r.user_id
  order by r.priority, pg_catalog.lower(coalesce(u.email, ''));
end;
$function$;

revoke all on function public.get_recruitment_team_directory() from public, anon;
grant execute on function public.get_recruitment_team_directory() to authenticated;

create or replace function public.manage_recruitment_staff(
  p_action text,
  p_email text,
  p_role text default null
)
returns void
language plpgsql
security definer
set search_path = ''
as $function$
declare
  target_user_id uuid;
begin
  if auth.uid() is null or not exists (
    select 1 from public.recruitment_superadmin s where s.user_id = auth.uid()
  ) then
    raise exception 'Only a recruitment superadmin can manage staff' using errcode = '42501';
  end if;

  if p_action is null or p_action not in ('change_role', 'remove') then
    raise exception 'Unsupported staff action' using errcode = '22023';
  end if;

  if p_action = 'change_role' and (p_role is null or p_role not in ('admin', 'moderator')) then
    raise exception 'Role must be admin or moderator' using errcode = '22023';
  end if;

  if p_email is null or pg_catalog.btrim(p_email) = '' then
    raise exception 'Account email is required' using errcode = '22023';
  end if;

  select u.id into target_user_id
  from auth.users u
  where pg_catalog.lower(u.email) = pg_catalog.lower(pg_catalog.btrim(p_email))
  for update;

  if target_user_id is null then
    raise exception 'No Supabase Auth account found for that email' using errcode = 'P0002';
  end if;

  if exists (
    select 1 from public.recruitment_superadmin s where s.user_id = target_user_id
  ) then
    raise exception 'Superadmin accounts cannot be changed here' using errcode = '42501';
  end if;

  if not exists (select 1 from public.recruitment_admins a where a.user_id = target_user_id)
     and not exists (select 1 from public.moderators m where m.user_id = target_user_id) then
    raise exception 'This account is not an admin or moderator' using errcode = 'P0002';
  end if;

  delete from public.recruitment_admins where user_id = target_user_id;
  delete from public.moderators where user_id = target_user_id;

  if p_action = 'change_role' then
    if p_role = 'admin' then
      insert into public.recruitment_admins (user_id) values (target_user_id);
    else
      insert into public.moderators (user_id) values (target_user_id);
    end if;
  end if;
end;
$function$;

revoke all on function public.manage_recruitment_staff(text, text, text) from public, anon;
grant execute on function public.manage_recruitment_staff(text, text, text) to authenticated;

notify pgrst, 'reload schema';
