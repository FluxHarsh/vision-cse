-- A mark may be corrected, but an assigned mark cannot be cleared.
create or replace function public.preserve_recruitment_round_marks()
returns trigger language plpgsql as $$
begin
  if old.round_2_marks is not null and new.round_2_marks is null then
    raise exception 'Round 2 marks cannot be cleared';
  end if;
  if old.round_3_marks is not null and new.round_3_marks is null then
    raise exception 'Round 3 marks cannot be cleared';
  end if;
  return new;
end;
$$;

drop trigger if exists preserve_recruitment_round_marks on public.recruitment_applications;
create trigger preserve_recruitment_round_marks
before update of round_2_marks, round_3_marks on public.recruitment_applications
for each row execute function public.preserve_recruitment_round_marks();
