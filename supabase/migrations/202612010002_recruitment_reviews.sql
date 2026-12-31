-- Round scores and selection outcome for each recruitment application.
alter table public.recruitment_applications
  add column if not exists round_2_marks numeric check (round_2_marks >= 0),
  add column if not exists round_3_marks numeric check (round_3_marks >= 0),
  add column if not exists round_2_admin_email text,
  add column if not exists round_3_admin_email text,
  add column if not exists selection_status text not null default 'pending'
    check (selection_status in ('pending', 'selected', 'rejected'));
