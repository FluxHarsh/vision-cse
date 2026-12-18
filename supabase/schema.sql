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
revoke all on public.recruitment_applications from anon, authenticated;
revoke all on public.recruitment_admins from anon, authenticated;
grant insert on public.recruitment_applications to anon, authenticated;
grant select on public.recruitment_applications to authenticated;
grant update, delete on public.recruitment_applications to authenticated;
grant select on public.recruitment_admins to authenticated;

drop policy if exists "public can submit applications" on public.recruitment_applications;
create policy "public can submit applications"
on public.recruitment_applications for insert to anon, authenticated
with check (true);

create policy "authenticated admins can view applications"
on public.recruitment_applications for select to authenticated
using (exists (select 1 from public.recruitment_admins a where a.user_id = auth.uid()));

drop policy if exists "admins can update applications" on public.recruitment_applications;
create policy "admins can update applications"
on public.recruitment_applications for update to authenticated
using (exists (select 1 from public.recruitment_admins a where a.user_id = auth.uid()))
with check (exists (select 1 from public.recruitment_admins a where a.user_id = auth.uid()));

drop policy if exists "admins can delete applications" on public.recruitment_applications;
create policy "admins can delete applications"
on public.recruitment_applications for delete to authenticated
using (exists (select 1 from public.recruitment_admins a where a.user_id = auth.uid()));

create policy "admins can read own admin record"
on public.recruitment_admins for select to authenticated
using (user_id = auth.uid());
