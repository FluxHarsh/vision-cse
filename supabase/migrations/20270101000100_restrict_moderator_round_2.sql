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

drop policy if exists "public can submit applications" on public.recruitment_applications;
create policy "public can submit applications"
on public.recruitment_applications for insert to anon, authenticated
with check (
  auth.uid() is null
  or exists (select 1 from public.recruitment_admins a where a.user_id = auth.uid())
  or exists (select 1 from public.recruitment_superadmin s where s.user_id = auth.uid())
  or not exists (select 1 from public.moderators m where m.user_id = auth.uid())
);
