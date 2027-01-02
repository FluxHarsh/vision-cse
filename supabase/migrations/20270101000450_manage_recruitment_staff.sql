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
