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

notify pgrst, 'reload schema';
