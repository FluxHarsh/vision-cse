import { createHash, randomBytes } from "node:crypto";
import { AppError } from "../../lib/errors.js";
import { prisma } from "../../lib/prisma.js";

/**
 * Tasks 12 & 13: MCQ Assessments (admin authoring + student timed attempts).
 *
 * Security invariants:
 *  - Student serializers NEVER include `isCorrect` before results are released.
 *  - Attempt ordering is seeded deterministically from `shuffleSeed`, so refreshing
 *    the page always yields the exact same question & option order and server deadline.
 *  - Submitting is idempotent and handles expired attempts via lazy auto-submit.
 */

const NOT_FOUND = () => new AppError(404, "ASSESSMENT_NOT_FOUND", "Assessment not found.");

/** Deterministic seeded Fisher-Yates shuffle using SHA-256 hashes (stable across refreshes). */
export function seededShuffle<T>(items: T[], seed: string, keyOf: (item: T) => string): T[] {
  return [...items].sort((a, b) => {
    const ha = createHash("sha256").update(`${seed}:${keyOf(a)}`).digest("hex");
    const hb = createHash("sha256").update(`${seed}:${keyOf(b)}`).digest("hex");
    return ha.localeCompare(hb);
  });
}

// ---- Admin CRUD (Task 12) -----------------------------------------------------------------------

export async function createAssessment(
  input: {
    title: string;
    description: string;
    startsAt: Date;
    endsAt: Date;
    durationMinutes: number;
    shuffleQuestions: boolean;
    shuffleOptions: boolean;
    showResultImmediately: boolean;
  },
  createdById: string,
) {
  return prisma.assessment.create({
    data: { ...input, createdById },
  });
}

export async function listAdminAssessments(limit: number, offset: number) {
  const [items, total] = await Promise.all([
    prisma.assessment.findMany({
      orderBy: { createdAt: "desc" },
      take: limit,
      skip: offset,
      include: { _count: { select: { questions: true, attempts: true } } },
    }),
    prisma.assessment.count(),
  ]);
  return { items, total, limit, offset };
}

export async function getAdminAssessment(id: string) {
  const assessment = await prisma.assessment.findUnique({
    where: { id },
    include: {
      questions: {
        orderBy: { position: "asc" },
        include: { options: { orderBy: { position: "asc" } } },
      },
      _count: { select: { attempts: true } },
    },
  });
  if (!assessment) throw NOT_FOUND();
  return assessment;
}

export async function updateAssessment(
  id: string,
  patch: {
    title?: string | undefined;
    description?: string | undefined;
    startsAt?: Date | undefined;
    endsAt?: Date | undefined;
    durationMinutes?: number | undefined;
    shuffleQuestions?: boolean | undefined;
    shuffleOptions?: boolean | undefined;
    showResultImmediately?: boolean | undefined;
  },
) {
  const existing = await prisma.assessment.findUnique({ where: { id } });
  if (!existing) throw NOT_FOUND();
  if (existing.status === "ARCHIVED") {
    throw new AppError(409, "ASSESSMENT_ARCHIVED", "Archived assessments cannot be edited.");
  }

  const startsAt = patch.startsAt ?? existing.startsAt;
  const endsAt = patch.endsAt ?? existing.endsAt;
  if (endsAt <= startsAt) {
    throw new AppError(400, "VALIDATION_ERROR", "endsAt must be after startsAt.");
  }

  return prisma.assessment.update({
    where: { id },
    data: {
      ...(patch.title !== undefined ? { title: patch.title } : {}),
      ...(patch.description !== undefined ? { description: patch.description } : {}),
      ...(patch.startsAt !== undefined ? { startsAt: patch.startsAt } : {}),
      ...(patch.endsAt !== undefined ? { endsAt: patch.endsAt } : {}),
      ...(patch.durationMinutes !== undefined ? { durationMinutes: patch.durationMinutes } : {}),
      ...(patch.shuffleQuestions !== undefined ? { shuffleQuestions: patch.shuffleQuestions } : {}),
      ...(patch.shuffleOptions !== undefined ? { shuffleOptions: patch.shuffleOptions } : {}),
      ...(patch.showResultImmediately !== undefined ? { showResultImmediately: patch.showResultImmediately } : {}),
    },
  });
}

function validateQuestionOptions(type: "SINGLE_CHOICE" | "MULTIPLE_CHOICE", options: { isCorrect: boolean }[]) {
  const correctCount = options.filter((o) => o.isCorrect).length;
  if (correctCount === 0) {
    throw new AppError(400, "NO_CORRECT_OPTION", "Each question must have at least one correct option.");
  }
  if (type === "SINGLE_CHOICE" && correctCount > 1) {
    throw new AppError(400, "MULTIPLE_CORRECT_OPTIONS", "A SINGLE_CHOICE question must have exactly one correct option.");
  }
}

export async function addQuestion(
  assessmentId: string,
  input: {
    prompt: string;
    type: "SINGLE_CHOICE" | "MULTIPLE_CHOICE";
    marks: number;
    negativeMarks: number;
    position?: number | undefined;
    options: { text: string; isCorrect: boolean }[];
  },
) {
  const assessment = await prisma.assessment.findUnique({ where: { id: assessmentId } });
  if (!assessment) throw NOT_FOUND();
  if (assessment.status !== "DRAFT") {
    throw new AppError(409, "ASSESSMENT_NOT_DRAFT", "Questions can only be added while the assessment is a DRAFT.");
  }
  validateQuestionOptions(input.type, input.options);

  const count = await prisma.assessmentQuestion.count({ where: { assessmentId } });
  return prisma.assessmentQuestion.create({
    data: {
      assessmentId,
      prompt: input.prompt,
      type: input.type,
      marks: input.marks,
      negativeMarks: input.negativeMarks,
      position: input.position ?? count,
      options: {
        create: input.options.map((opt, idx) => ({
          text: opt.text,
          isCorrect: opt.isCorrect,
          position: idx,
        })),
      },
    },
    include: { options: { orderBy: { position: "asc" } } },
  });
}

export async function updateQuestion(
  assessmentId: string,
  questionId: string,
  patch: {
    prompt?: string | undefined;
    type?: "SINGLE_CHOICE" | "MULTIPLE_CHOICE" | undefined;
    marks?: number | undefined;
    negativeMarks?: number | undefined;
    position?: number | undefined;
    options?: { text: string; isCorrect: boolean }[] | undefined;
  },
) {
  const assessment = await prisma.assessment.findUnique({ where: { id: assessmentId } });
  if (!assessment) throw NOT_FOUND();
  if (assessment.status !== "DRAFT") {
    throw new AppError(409, "ASSESSMENT_NOT_DRAFT", "Questions can only be edited while the assessment is a DRAFT.");
  }
  const existing = await prisma.assessmentQuestion.findUnique({
    where: { id: questionId },
    include: { options: true },
  });
  if (!existing || existing.assessmentId !== assessmentId) {
    throw new AppError(404, "QUESTION_NOT_FOUND", "Question not found in this assessment.");
  }

  const nextType = patch.type ?? existing.type;
  const nextOptions = patch.options ?? existing.options;
  validateQuestionOptions(nextType, nextOptions);

  return prisma.$transaction(async (tx) => {
    if (patch.options) {
      await tx.assessmentOption.deleteMany({ where: { questionId } });
      await tx.assessmentOption.createMany({
        data: patch.options.map((opt, idx) => ({
          questionId,
          text: opt.text,
          isCorrect: opt.isCorrect,
          position: idx,
        })),
      });
    }
    return tx.assessmentQuestion.update({
      where: { id: questionId },
      data: {
        ...(patch.prompt !== undefined ? { prompt: patch.prompt } : {}),
        ...(patch.type !== undefined ? { type: patch.type } : {}),
        ...(patch.marks !== undefined ? { marks: patch.marks } : {}),
        ...(patch.negativeMarks !== undefined ? { negativeMarks: patch.negativeMarks } : {}),
        ...(patch.position !== undefined ? { position: patch.position } : {}),
      },
      include: { options: { orderBy: { position: "asc" } } },
    });
  });
}

export async function deleteQuestion(assessmentId: string, questionId: string) {
  const assessment = await prisma.assessment.findUnique({ where: { id: assessmentId } });
  if (!assessment) throw NOT_FOUND();
  if (assessment.status !== "DRAFT") {
    throw new AppError(409, "ASSESSMENT_NOT_DRAFT", "Questions can only be deleted while the assessment is a DRAFT.");
  }
  const deleted = await prisma.assessmentQuestion.deleteMany({ where: { id: questionId, assessmentId } });
  if (deleted.count === 0) throw new AppError(404, "QUESTION_NOT_FOUND", "Question not found.");
}

export async function publishAssessment(id: string, now: Date) {
  const assessment = await prisma.assessment.findUnique({
    where: { id },
    include: { questions: { include: { options: true } } },
  });
  if (!assessment) throw NOT_FOUND();
  if (assessment.questions.length === 0) {
    throw new AppError(400, "NO_QUESTIONS", "Add at least one question before publishing.");
  }
  for (const q of assessment.questions) {
    if (q.options.length < 2) {
      throw new AppError(400, "INVALID_QUESTION", `Question "${q.prompt.slice(0, 40)}" must have at least 2 options.`);
    }
    validateQuestionOptions(q.type, q.options);
  }
  return prisma.assessment.update({
    where: { id },
    data: { status: "PUBLISHED", publishedAt: now },
  });
}

export async function archiveAssessment(id: string) {
  const assessment = await prisma.assessment.findUnique({ where: { id } });
  if (!assessment) throw NOT_FOUND();
  return prisma.assessment.update({
    where: { id },
    data: { status: "ARCHIVED" },
  });
}

// ---- Student Attempt Flow (Task 13) -------------------------------------------------------------

/** Allow-list serializer for student view — NEVER exposes `isCorrect`. */
export function toStudentQuestion(q: {
  id: string;
  prompt: string;
  type: "SINGLE_CHOICE" | "MULTIPLE_CHOICE";
  marks: number;
  negativeMarks: number;
  options: { id: string; text: string }[];
}) {
  return {
    id: q.id,
    prompt: q.prompt,
    type: q.type,
    marks: q.marks,
    negativeMarks: q.negativeMarks,
    options: q.options.map((o) => ({ id: o.id, text: o.text })),
  };
}

export function evaluateMcqAttempt(
  questions: {
    id: string;
    marks: number;
    negativeMarks: number;
    options: { id: string; isCorrect: boolean }[];
  }[],
  answers: { questionId: string; selectedOptionIds: string[] }[],
) {
  const answerMap = new Map(answers.map((a) => [a.questionId, new Set(a.selectedOptionIds)]));
  let score = 0;
  let maxScore = 0;
  let correctCount = 0;
  let wrongCount = 0;
  let skippedCount = 0;

  for (const q of questions) {
    maxScore += q.marks;
    const selected = answerMap.get(q.id);
    if (!selected || selected.size === 0) {
      skippedCount += 1;
      continue;
    }
    const correctIds = new Set(q.options.filter((o) => o.isCorrect).map((o) => o.id));
    const exactMatch = selected.size === correctIds.size && [...selected].every((id) => correctIds.has(id));
    if (exactMatch) {
      score += q.marks;
      correctCount += 1;
    } else {
      score -= q.negativeMarks;
      wrongCount += 1;
    }
  }

  return {
    score: Math.round(score * 100) / 100,
    maxScore: Math.round(maxScore * 100) / 100,
    correctCount,
    wrongCount,
    skippedCount,
  };
}

export async function listStudentAssessments(userId: string, limit: number, offset: number, now: Date) {
  const [rows, total] = await Promise.all([
    prisma.assessment.findMany({
      where: { status: "PUBLISHED" },
      orderBy: { startsAt: "desc" },
      take: limit,
      skip: offset,
      include: { _count: { select: { questions: true } } },
    }),
    prisma.assessment.count({ where: { status: "PUBLISHED" } }),
  ]);

  const attempts = await prisma.assessmentAttempt.findMany({
    where: { userId, assessmentId: { in: rows.map((r) => r.id) } },
    select: { id: true, assessmentId: true, status: true, deadlineAt: true, submittedAt: true },
  });
  const attemptByAssessment = new Map(attempts.map((a) => [a.assessmentId, a]));

  return {
    total,
    limit,
    offset,
    serverTime: now.toISOString(),
    items: rows.map((a) => {
      const attempt = attemptByAssessment.get(a.id) ?? null;
      const phase = now < a.startsAt ? "upcoming" : now < a.endsAt ? "running" : "ended";
      return {
        id: a.id,
        title: a.title,
        description: a.description,
        phase,
        startsAt: a.startsAt,
        endsAt: a.endsAt,
        durationMinutes: a.durationMinutes,
        questionCount: a._count.questions,
        attempt: attempt
          ? {
              id: attempt.id,
              status: attempt.status,
              deadlineAt: attempt.deadlineAt,
              submittedAt: attempt.submittedAt,
            }
          : null,
      };
    }),
  };
}

async function finalizeAttempt(attemptId: string, status: "SUBMITTED" | "AUTO_SUBMITTED", now: Date) {
  return prisma.$transaction(async (tx) => {
    const attempt = await tx.assessmentAttempt.findUnique({
      where: { id: attemptId },
      include: {
        answers: true,
        assessment: {
          include: {
            questions: { include: { options: true } },
          },
        },
      },
    });
    if (!attempt) throw new AppError(404, "ATTEMPT_NOT_FOUND", "Attempt not found.");
    if (attempt.status !== "IN_PROGRESS") return attempt; // idempotent

    const evaluated = evaluateMcqAttempt(attempt.assessment.questions, attempt.answers);
    return tx.assessmentAttempt.update({
      where: { id: attemptId },
      data: {
        status,
        submittedAt: now,
        ...evaluated,
      },
    });
  });
}

export async function startOrResumeAttempt(userId: string, assessmentId: string, now: Date) {
  const assessment = await prisma.assessment.findUnique({
    where: { id: assessmentId },
    include: {
      questions: {
        orderBy: { position: "asc" },
        include: { options: { orderBy: { position: "asc" } } },
      },
    },
  });
  if (!assessment || assessment.status !== "PUBLISHED") throw NOT_FOUND();

  let attempt = await prisma.assessmentAttempt.findUnique({
    where: { assessmentId_userId: { assessmentId, userId } },
    include: { answers: true },
  });

  if (!attempt) {
    if (now < assessment.startsAt) {
      throw new AppError(403, "ASSESSMENT_NOT_STARTED", "This assessment has not started yet.");
    }
    if (now >= assessment.endsAt) {
      throw new AppError(403, "ASSESSMENT_ENDED", "This assessment has ended.");
    }
    const personalDeadline = new Date(now.getTime() + assessment.durationMinutes * 60_000);
    const deadlineAt = personalDeadline < assessment.endsAt ? personalDeadline : assessment.endsAt;

    attempt = await prisma.assessmentAttempt.create({
      data: {
        assessmentId,
        userId,
        shuffleSeed: randomBytes(16).toString("hex"),
        startedAt: now,
        deadlineAt,
      },
      include: { answers: true },
    });
  }

  // Lazy auto-submit when deadline passed.
  if (attempt.status === "IN_PROGRESS" && now >= attempt.deadlineAt) {
    await finalizeAttempt(attempt.id, "AUTO_SUBMITTED", now);
    attempt = await prisma.assessmentAttempt.findUniqueOrThrow({
      where: { id: attempt.id },
      include: { answers: true },
    });
  }

  const orderedQuestions = assessment.shuffleQuestions
    ? seededShuffle(assessment.questions, attempt.shuffleSeed, (q) => q.id)
    : assessment.questions;

  const formattedQuestions = orderedQuestions.map((q) => {
    const orderedOptions = assessment.shuffleOptions
      ? seededShuffle(q.options, `${attempt.shuffleSeed}:${q.id}`, (o) => o.id)
      : q.options;
    return toStudentQuestion({ ...q, options: orderedOptions });
  });

  return {
    attempt: {
      id: attempt.id,
      assessmentId: attempt.assessmentId,
      status: attempt.status,
      startedAt: attempt.startedAt,
      deadlineAt: attempt.deadlineAt,
      submittedAt: attempt.submittedAt,
      remainingSeconds: Math.max(0, Math.ceil((attempt.deadlineAt.getTime() - now.getTime()) / 1000)),
    },
    questions: formattedQuestions,
    answers: attempt.answers.map((a) => ({
      questionId: a.questionId,
      selectedOptionIds: a.selectedOptionIds,
    })),
    serverTime: now.toISOString(),
  };
}

export async function autosaveAnswer(
  userId: string,
  assessmentId: string,
  questionId: string,
  selectedOptionIds: string[],
  now: Date,
) {
  const attempt = await prisma.assessmentAttempt.findUnique({
    where: { assessmentId_userId: { assessmentId, userId } },
  });
  if (!attempt) throw new AppError(404, "ATTEMPT_NOT_FOUND", "Start the assessment first.");
  if (attempt.status !== "IN_PROGRESS") {
    throw new AppError(409, "ATTEMPT_ALREADY_SUBMITTED", "This attempt has already been submitted.");
  }
  if (now >= attempt.deadlineAt) {
    await finalizeAttempt(attempt.id, "AUTO_SUBMITTED", now);
    throw new AppError(409, "ATTEMPT_EXPIRED", "Time is up; your attempt has been auto-submitted.");
  }

  const question = await prisma.assessmentQuestion.findUnique({
    where: { id: questionId },
    include: { options: { select: { id: true } } },
  });
  if (!question || question.assessmentId !== assessmentId) {
    throw new AppError(404, "QUESTION_NOT_FOUND", "Question not found in this assessment.");
  }
  const validOptionIds = new Set(question.options.map((o) => o.id));
  if (selectedOptionIds.some((id) => !validOptionIds.has(id))) {
    throw new AppError(400, "INVALID_OPTION", "One or more selected options do not belong to this question.");
  }

  const uniqueIds = [...new Set(selectedOptionIds)];
  return prisma.assessmentAnswer.upsert({
    where: { attemptId_questionId: { attemptId: attempt.id, questionId } },
    create: { attemptId: attempt.id, questionId, selectedOptionIds: uniqueIds },
    update: { selectedOptionIds: uniqueIds },
  });
}

export async function submitAttempt(userId: string, assessmentId: string, now: Date) {
  const attempt = await prisma.assessmentAttempt.findUnique({
    where: { assessmentId_userId: { assessmentId, userId } },
  });
  if (!attempt) throw new AppError(404, "ATTEMPT_NOT_FOUND", "Start the assessment first.");

  const status = now >= attempt.deadlineAt ? "AUTO_SUBMITTED" : "SUBMITTED";
  const finalized = await finalizeAttempt(attempt.id, status, now);
  return getAttemptResult(userId, assessmentId, now, finalized.id);
}

export async function getAttemptResult(userId: string, assessmentId: string, now: Date, knownAttemptId?: string) {
  const assessment = await prisma.assessment.findUnique({ where: { id: assessmentId } });
  if (!assessment || assessment.status !== "PUBLISHED") throw NOT_FOUND();

  const attempt = knownAttemptId
    ? await prisma.assessmentAttempt.findUnique({ where: { id: knownAttemptId } })
    : await prisma.assessmentAttempt.findUnique({ where: { assessmentId_userId: { assessmentId, userId } } });

  if (!attempt || attempt.userId !== userId) {
    throw new AppError(404, "ATTEMPT_NOT_FOUND", "Attempt not found.");
  }

  let current = attempt;
  if (current.status === "IN_PROGRESS" && now >= current.deadlineAt) {
    current = await finalizeAttempt(current.id, "AUTO_SUBMITTED", now);
  }

  if (current.status === "IN_PROGRESS") {
    throw new AppError(409, "ATTEMPT_IN_PROGRESS", "Submit your attempt to see results.");
  }

  const released = assessment.showResultImmediately || now >= assessment.endsAt;
  return {
    id: current.id,
    status: current.status,
    submittedAt: current.submittedAt,
    resultsReleased: released,
    ...(released
      ? {
          score: current.score,
          maxScore: current.maxScore,
          correctCount: current.correctCount,
          wrongCount: current.wrongCount,
          skippedCount: current.skippedCount,
        }
      : {}),
  };
}
