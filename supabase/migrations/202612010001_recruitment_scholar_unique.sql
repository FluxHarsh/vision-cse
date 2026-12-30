-- Enforce case-insensitive scholar-number uniqueness for recruitment records.
-- Resolve any existing duplicate scholar numbers before applying this migration.
create unique index if not exists recruitment_applications_scholar_unique
  on public.recruitment_applications (lower(btrim(scholar_number)));
