-- CreateEnum
CREATE TYPE "language" AS ENUM ('CPP', 'JAVA', 'PYTHON', 'JAVASCRIPT');

-- CreateEnum
CREATE TYPE "difficulty" AS ENUM ('EASY', 'MEDIUM', 'HARD');

-- CreateEnum
CREATE TYPE "problem_status" AS ENUM ('DRAFT', 'PUBLISHED');

-- CreateEnum
CREATE TYPE "test_case_kind" AS ENUM ('SAMPLE', 'HIDDEN');

-- CreateEnum
CREATE TYPE "test_case_status" AS ENUM ('PENDING', 'READY');

-- CreateTable
CREATE TABLE "problems" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "title" TEXT NOT NULL,
    "statement" TEXT NOT NULL DEFAULT '',
    "input_format" TEXT NOT NULL DEFAULT '',
    "output_format" TEXT NOT NULL DEFAULT '',
    "constraints" TEXT NOT NULL DEFAULT '',
    "difficulty" "difficulty" NOT NULL DEFAULT 'MEDIUM',
    "time_limit_ms" INTEGER NOT NULL DEFAULT 1000,
    "memory_limit_mb" INTEGER NOT NULL DEFAULT 256,
    "allowed_languages" "language"[],
    "status" "problem_status" NOT NULL DEFAULT 'DRAFT',
    "published_at" TIMESTAMPTZ(3),
    "created_by_id" UUID NOT NULL,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "problems_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "problem_test_cases" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "problem_id" UUID NOT NULL,
    "position" INTEGER NOT NULL,
    "kind" "test_case_kind" NOT NULL,
    "weight" INTEGER NOT NULL DEFAULT 1,
    "input_key" TEXT NOT NULL,
    "output_key" TEXT NOT NULL,
    "input_size_bytes" INTEGER NOT NULL,
    "output_size_bytes" INTEGER NOT NULL,
    "status" "test_case_status" NOT NULL DEFAULT 'PENDING',
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "problem_test_cases_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "contest_problems" (
    "contest_id" UUID NOT NULL,
    "problem_id" UUID NOT NULL,
    "label" TEXT NOT NULL,
    "position" INTEGER NOT NULL,
    "points" INTEGER NOT NULL DEFAULT 100,

    CONSTRAINT "contest_problems_pkey" PRIMARY KEY ("contest_id","problem_id")
);

-- CreateIndex
CREATE INDEX "problems_status_created_at_idx" ON "problems"("status", "created_at");

-- CreateIndex
CREATE INDEX "problem_test_cases_problem_id_position_idx" ON "problem_test_cases"("problem_id", "position");

-- CreateIndex
CREATE INDEX "contest_problems_problem_id_idx" ON "contest_problems"("problem_id");

-- CreateIndex
CREATE UNIQUE INDEX "contest_problems_contest_id_label_key" ON "contest_problems"("contest_id", "label");

-- AddForeignKey
ALTER TABLE "problems" ADD CONSTRAINT "problems_created_by_id_fkey" FOREIGN KEY ("created_by_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "problem_test_cases" ADD CONSTRAINT "problem_test_cases_problem_id_fkey" FOREIGN KEY ("problem_id") REFERENCES "problems"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "contest_problems" ADD CONSTRAINT "contest_problems_contest_id_fkey" FOREIGN KEY ("contest_id") REFERENCES "contests"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "contest_problems" ADD CONSTRAINT "contest_problems_problem_id_fkey" FOREIGN KEY ("problem_id") REFERENCES "problems"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- Hand-written (Prisma cannot express CHECK constraints): last line of defence behind the API validation.
ALTER TABLE "problems" ADD CONSTRAINT "problems_time_limit_check" CHECK ("time_limit_ms" BETWEEN 100 AND 15000);
ALTER TABLE "problems" ADD CONSTRAINT "problems_memory_limit_check" CHECK ("memory_limit_mb" BETWEEN 16 AND 1024);
ALTER TABLE "problem_test_cases" ADD CONSTRAINT "problem_test_cases_weight_check" CHECK ("weight" BETWEEN 1 AND 1000);
ALTER TABLE "problem_test_cases" ADD CONSTRAINT "problem_test_cases_sizes_check" CHECK ("input_size_bytes" >= 0 AND "output_size_bytes" >= 0);
ALTER TABLE "contest_problems" ADD CONSTRAINT "contest_problems_points_check" CHECK ("points" BETWEEN 1 AND 10000);
