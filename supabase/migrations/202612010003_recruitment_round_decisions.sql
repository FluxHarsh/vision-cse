-- Keep each round's decision independently. Round 3 is the final outcome.
alter table public.recruitment_applications
  add column if not exists round_2_status text not null default 'pending'
    check (round_2_status in ('pending', 'selected', 'rejected')),
  add column if not exists round_3_status text not null default 'pending'
    check (round_3_status in ('pending', 'selected', 'rejected'));

-- Preserve decisions made before per-round decisions were introduced.
update public.recruitment_applications
set round_3_status = selection_status
where round_3_status = 'pending' and selection_status in ('selected', 'rejected');
