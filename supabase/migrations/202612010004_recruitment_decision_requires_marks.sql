-- Existing decisions without marks remain readable. New and updated rows must comply.
alter table public.recruitment_applications
  add constraint recruitment_round_2_decision_requires_marks
    check (round_2_status = 'pending' or round_2_marks is not null) not valid,
  add constraint recruitment_round_3_decision_requires_marks
    check (round_3_status = 'pending' or round_3_marks is not null) not valid;
