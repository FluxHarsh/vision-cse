-- CreateEnum
CREATE TYPE "contest_status" AS ENUM ('DRAFT', 'PUBLISHED', 'ARCHIVED');

-- CreateTable
CREATE TABLE "contests" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "title" TEXT NOT NULL,
    "description" TEXT NOT NULL DEFAULT '',
    "status" "contest_status" NOT NULL DEFAULT 'DRAFT',
    "starts_at" TIMESTAMPTZ(3) NOT NULL,
    "ends_at" TIMESTAMPTZ(3) NOT NULL,
    "registration_opens_at" TIMESTAMPTZ(3),
    "registration_closes_at" TIMESTAMPTZ(3),
    "penalty_per_wrong_minutes" INTEGER NOT NULL DEFAULT 10,
    "partial_scoring" BOOLEAN NOT NULL DEFAULT false,
    "virtual_enabled" BOOLEAN NOT NULL DEFAULT false,
    "created_by_id" UUID NOT NULL,
    "published_at" TIMESTAMPTZ(3),
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "contests_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "contests_status_starts_at_idx" ON "contests"("status", "starts_at");

-- AddForeignKey
ALTER TABLE "contests" ADD CONSTRAINT "contests_created_by_id_fkey" FOREIGN KEY ("created_by_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- Hand-written (Prisma cannot express CHECK constraints). The API validates all of this too;
-- these are the last line of defence if a future code path forgets to.
ALTER TABLE "contests" ADD CONSTRAINT "contests_time_order_check" CHECK ("ends_at" > "starts_at");
ALTER TABLE "contests" ADD CONSTRAINT "contests_registration_order_check"
  CHECK ("registration_opens_at" IS NULL OR "registration_closes_at" IS NULL OR "registration_opens_at" < "registration_closes_at");
ALTER TABLE "contests" ADD CONSTRAINT "contests_registration_close_before_end_check"
  CHECK ("registration_closes_at" IS NULL OR "registration_closes_at" <= "ends_at");
ALTER TABLE "contests" ADD CONSTRAINT "contests_penalty_range_check" CHECK ("penalty_per_wrong_minutes" BETWEEN 0 AND 120);
