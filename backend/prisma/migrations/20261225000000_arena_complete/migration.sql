-- CreateEnum
CREATE TYPE "problem_type" AS ENUM ('STDIN_STDOUT', 'FUNCTION');

-- CreateEnum
CREATE TYPE "submission_status" AS ENUM ('QUEUED', 'RUNNING', 'JUDGED', 'INFRA_FAILURE');

-- CreateEnum
CREATE TYPE "verdict" AS ENUM ('ACCEPTED', 'WRONG_ANSWER', 'TIME_LIMIT_EXCEEDED', 'MEMORY_LIMIT_EXCEEDED', 'RUNTIME_ERROR', 'COMPILATION_ERROR');

-- CreateEnum
CREATE TYPE "assessment_status" AS ENUM ('DRAFT', 'PUBLISHED', 'ARCHIVED');

-- CreateEnum
CREATE TYPE "question_type" AS ENUM ('SINGLE_CHOICE', 'MULTIPLE_CHOICE');

-- CreateEnum
CREATE TYPE "attempt_status" AS ENUM ('IN_PROGRESS', 'SUBMITTED', 'AUTO_SUBMITTED');

-- CreateEnum
CREATE TYPE "integrity_event_type" AS ENUM ('TAB_SWITCH', 'WINDOW_BLUR', 'FULLSCREEN_EXIT', 'COPY_ATTEMPT', 'PASTE_ATTEMPT', 'RIGHT_CLICK', 'DEVTOOLS_OPEN', 'OTHER');

-- AlterTable: contests
ALTER TABLE "contests" ADD COLUMN "freeze_minutes_before_end" INTEGER NOT NULL DEFAULT 0;

-- AlterTable: problems
ALTER TABLE "problems"
  ADD COLUMN "problem_type" "problem_type" NOT NULL DEFAULT 'STDIN_STDOUT',
  ADD COLUMN "signature" JSONB;

-- CreateTable: virtual_sessions
CREATE TABLE "virtual_sessions" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "contest_id" UUID NOT NULL,
    "user_id" UUID NOT NULL,
    "started_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "ends_at" TIMESTAMPTZ(3) NOT NULL,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "virtual_sessions_pkey" PRIMARY KEY ("id")
);

-- CreateTable: submissions
CREATE TABLE "submissions" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "user_id" UUID NOT NULL,
    "contest_id" UUID NOT NULL,
    "problem_id" UUID NOT NULL,
    "virtual_session_id" UUID,
    "language" "language" NOT NULL,
    "source_code" TEXT NOT NULL,
    "status" "submission_status" NOT NULL DEFAULT 'QUEUED',
    "verdict" "verdict",
    "score" INTEGER NOT NULL DEFAULT 0,
    "max_score" INTEGER NOT NULL DEFAULT 0,
    "passed_tests" INTEGER NOT NULL DEFAULT 0,
    "total_tests" INTEGER NOT NULL DEFAULT 0,
    "execution_time_ms" INTEGER,
    "memory_used_kb" INTEGER,
    "compile_output" TEXT,
    "error_message" TEXT,
    "attempt_count" INTEGER NOT NULL DEFAULT 0,
    "submitted_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "dispatched_at" TIMESTAMPTZ(3),
    "judged_at" TIMESTAMPTZ(3),

    CONSTRAINT "submissions_pkey" PRIMARY KEY ("id")
);

-- CreateTable: submission_test_results
CREATE TABLE "submission_test_results" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "submission_id" UUID NOT NULL,
    "test_case_id" UUID NOT NULL,
    "position" INTEGER NOT NULL,
    "kind" "test_case_kind" NOT NULL,
    "weight" INTEGER NOT NULL DEFAULT 1,
    "judge0_token" TEXT,
    "verdict" "verdict",
    "time_ms" INTEGER,
    "memory_kb" INTEGER,
    "stderr" TEXT,
    "compile_output" TEXT,
    "judge0_status_id" INTEGER,
    "finished_at" TIMESTAMPTZ(3),

    CONSTRAINT "submission_test_results_pkey" PRIMARY KEY ("id")
);

-- CreateTable: contest_best_results
CREATE TABLE "contest_best_results" (
    "contest_id" UUID NOT NULL,
    "user_id" UUID NOT NULL,
    "problem_id" UUID NOT NULL,
    "best_score" INTEGER NOT NULL DEFAULT 0,
    "solved" BOOLEAN NOT NULL DEFAULT false,
    "wrong_attempts" INTEGER NOT NULL DEFAULT 0,
    "solve_time_minutes" INTEGER,
    "penalty_minutes" INTEGER NOT NULL DEFAULT 0,
    "first_accepted_at" TIMESTAMPTZ(3),
    "updated_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "contest_best_results_pkey" PRIMARY KEY ("contest_id","user_id","problem_id")
);

-- CreateTable: assessments
CREATE TABLE "assessments" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "title" TEXT NOT NULL,
    "description" TEXT NOT NULL DEFAULT '',
    "status" "assessment_status" NOT NULL DEFAULT 'DRAFT',
    "starts_at" TIMESTAMPTZ(3) NOT NULL,
    "ends_at" TIMESTAMPTZ(3) NOT NULL,
    "duration_minutes" INTEGER NOT NULL,
    "shuffle_questions" BOOLEAN NOT NULL DEFAULT true,
    "shuffle_options" BOOLEAN NOT NULL DEFAULT true,
    "show_result_immediately" BOOLEAN NOT NULL DEFAULT false,
    "created_by_id" UUID NOT NULL,
    "published_at" TIMESTAMPTZ(3),
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "assessments_pkey" PRIMARY KEY ("id")
);

-- CreateTable: assessment_questions
CREATE TABLE "assessment_questions" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "assessment_id" UUID NOT NULL,
    "position" INTEGER NOT NULL,
    "prompt" TEXT NOT NULL,
    "type" "question_type" NOT NULL DEFAULT 'SINGLE_CHOICE',
    "marks" DOUBLE PRECISION NOT NULL DEFAULT 1,
    "negative_marks" DOUBLE PRECISION NOT NULL DEFAULT 0,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "assessment_questions_pkey" PRIMARY KEY ("id")
);

-- CreateTable: assessment_options
CREATE TABLE "assessment_options" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "question_id" UUID NOT NULL,
    "position" INTEGER NOT NULL,
    "text" TEXT NOT NULL,
    "is_correct" BOOLEAN NOT NULL DEFAULT false,

    CONSTRAINT "assessment_options_pkey" PRIMARY KEY ("id")
);

-- CreateTable: assessment_attempts
CREATE TABLE "assessment_attempts" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "assessment_id" UUID NOT NULL,
    "user_id" UUID NOT NULL,
    "status" "attempt_status" NOT NULL DEFAULT 'IN_PROGRESS',
    "shuffle_seed" TEXT NOT NULL,
    "started_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "deadline_at" TIMESTAMPTZ(3) NOT NULL,
    "submitted_at" TIMESTAMPTZ(3),
    "score" DOUBLE PRECISION,
    "max_score" DOUBLE PRECISION,
    "correct_count" INTEGER,
    "wrong_count" INTEGER,
    "skipped_count" INTEGER,

    CONSTRAINT "assessment_attempts_pkey" PRIMARY KEY ("id")
);

-- CreateTable: assessment_answers
CREATE TABLE "assessment_answers" (
    "attempt_id" UUID NOT NULL,
    "question_id" UUID NOT NULL,
    "selected_option_ids" UUID[],
    "updated_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "assessment_answers_pkey" PRIMARY KEY ("attempt_id","question_id")
);

-- CreateTable: integrity_events
CREATE TABLE "integrity_events" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "user_id" UUID NOT NULL,
    "contest_id" UUID,
    "assessment_id" UUID,
    "attempt_id" UUID,
    "type" "integrity_event_type" NOT NULL,
    "metadata" JSONB,
    "recorded_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "integrity_events_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "virtual_sessions_contest_id_user_id_idx" ON "virtual_sessions"("contest_id", "user_id");

-- CreateIndex
CREATE INDEX "submissions_contest_id_user_id_submitted_at_idx" ON "submissions"("contest_id", "user_id", "submitted_at");
CREATE INDEX "submissions_contest_id_problem_id_idx" ON "submissions"("contest_id", "problem_id");
CREATE INDEX "submissions_status_dispatched_at_idx" ON "submissions"("status", "dispatched_at");
CREATE INDEX "submissions_virtual_session_id_idx" ON "submissions"("virtual_session_id");

-- CreateIndex
CREATE UNIQUE INDEX "submission_test_results_judge0_token_key" ON "submission_test_results"("judge0_token");
CREATE UNIQUE INDEX "submission_test_results_submission_id_test_case_id_key" ON "submission_test_results"("submission_id", "test_case_id");
CREATE INDEX "submission_test_results_submission_id_idx" ON "submission_test_results"("submission_id");

-- CreateIndex
CREATE INDEX "contest_best_results_contest_id_user_id_idx" ON "contest_best_results"("contest_id", "user_id");

-- CreateIndex
CREATE INDEX "assessments_status_starts_at_idx" ON "assessments"("status", "starts_at");
CREATE INDEX "assessment_questions_assessment_id_position_idx" ON "assessment_questions"("assessment_id", "position");
CREATE INDEX "assessment_options_question_id_position_idx" ON "assessment_options"("question_id", "position");
CREATE UNIQUE INDEX "assessment_attempts_assessment_id_user_id_key" ON "assessment_attempts"("assessment_id", "user_id");
CREATE INDEX "assessment_attempts_user_id_idx" ON "assessment_attempts"("user_id");

-- CreateIndex
CREATE INDEX "integrity_events_contest_id_user_id_recorded_at_idx" ON "integrity_events"("contest_id", "user_id", "recorded_at");
CREATE INDEX "integrity_events_assessment_id_user_id_recorded_at_idx" ON "integrity_events"("assessment_id", "user_id", "recorded_at");
CREATE INDEX "integrity_events_attempt_id_recorded_at_idx" ON "integrity_events"("attempt_id", "recorded_at");

-- AddForeignKey
ALTER TABLE "virtual_sessions" ADD CONSTRAINT "virtual_sessions_contest_id_fkey" FOREIGN KEY ("contest_id") REFERENCES "contests"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "virtual_sessions" ADD CONSTRAINT "virtual_sessions_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE "submissions" ADD CONSTRAINT "submissions_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "submissions" ADD CONSTRAINT "submissions_contest_id_fkey" FOREIGN KEY ("contest_id") REFERENCES "contests"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "submissions" ADD CONSTRAINT "submissions_problem_id_fkey" FOREIGN KEY ("problem_id") REFERENCES "problems"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "submissions" ADD CONSTRAINT "submissions_virtual_session_id_fkey" FOREIGN KEY ("virtual_session_id") REFERENCES "virtual_sessions"("id") ON DELETE SET NULL ON UPDATE CASCADE;

ALTER TABLE "submission_test_results" ADD CONSTRAINT "submission_test_results_submission_id_fkey" FOREIGN KEY ("submission_id") REFERENCES "submissions"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "submission_test_results" ADD CONSTRAINT "submission_test_results_test_case_id_fkey" FOREIGN KEY ("test_case_id") REFERENCES "problem_test_cases"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE "contest_best_results" ADD CONSTRAINT "contest_best_results_contest_id_fkey" FOREIGN KEY ("contest_id") REFERENCES "contests"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "contest_best_results" ADD CONSTRAINT "contest_best_results_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "contest_best_results" ADD CONSTRAINT "contest_best_results_problem_id_fkey" FOREIGN KEY ("problem_id") REFERENCES "problems"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE "assessments" ADD CONSTRAINT "assessments_created_by_id_fkey" FOREIGN KEY ("created_by_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "assessment_questions" ADD CONSTRAINT "assessment_questions_assessment_id_fkey" FOREIGN KEY ("assessment_id") REFERENCES "assessments"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "assessment_options" ADD CONSTRAINT "assessment_options_question_id_fkey" FOREIGN KEY ("question_id") REFERENCES "assessment_questions"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "assessment_attempts" ADD CONSTRAINT "assessment_attempts_assessment_id_fkey" FOREIGN KEY ("assessment_id") REFERENCES "assessments"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "assessment_attempts" ADD CONSTRAINT "assessment_attempts_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "assessment_answers" ADD CONSTRAINT "assessment_answers_attempt_id_fkey" FOREIGN KEY ("attempt_id") REFERENCES "assessment_attempts"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "assessment_answers" ADD CONSTRAINT "assessment_answers_question_id_fkey" FOREIGN KEY ("question_id") REFERENCES "assessment_questions"("id") ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE "integrity_events" ADD CONSTRAINT "integrity_events_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "integrity_events" ADD CONSTRAINT "integrity_events_contest_id_fkey" FOREIGN KEY ("contest_id") REFERENCES "contests"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "integrity_events" ADD CONSTRAINT "integrity_events_assessment_id_fkey" FOREIGN KEY ("assessment_id") REFERENCES "assessments"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "integrity_events" ADD CONSTRAINT "integrity_events_attempt_id_fkey" FOREIGN KEY ("attempt_id") REFERENCES "assessment_attempts"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- Check constraints for data integrity
ALTER TABLE "submissions" ADD CONSTRAINT "submissions_score_non_negative" CHECK ("score" >= 0);
ALTER TABLE "assessment_questions" ADD CONSTRAINT "assessment_questions_marks_positive" CHECK ("marks" > 0);
ALTER TABLE "assessment_questions" ADD CONSTRAINT "assessment_questions_negative_non_negative" CHECK ("negative_marks" >= 0);
