import { z } from "zod";
import { boundedText, instant } from "../../lib/validate.js";

export const createAssessmentBody = z
  .object({
    title: boundedText(3, 150),
    description: boundedText(0, 10_000).default(""),
    startsAt: instant,
    endsAt: instant,
    durationMinutes: z.coerce.number().int().min(1).max(360),
    shuffleQuestions: z.boolean().default(true),
    shuffleOptions: z.boolean().default(true),
    showResultImmediately: z.boolean().default(false),
  })
  .refine((v) => v.endsAt > v.startsAt, { path: ["endsAt"], message: "must be after startsAt" });

export const updateAssessmentBody = z
  .object({
    title: boundedText(3, 150).optional(),
    description: boundedText(0, 10_000).optional(),
    startsAt: instant.optional(),
    endsAt: instant.optional(),
    durationMinutes: z.coerce.number().int().min(1).max(360).optional(),
    shuffleQuestions: z.boolean().optional(),
    shuffleOptions: z.boolean().optional(),
    showResultImmediately: z.boolean().optional(),
  })
  .refine((v) => Object.keys(v).length > 0, { message: "provide at least one field to update" });

export const optionInput = z.object({
  text: boundedText(1, 2000),
  isCorrect: z.boolean(),
});

export const createQuestionBody = z.object({
  prompt: boundedText(3, 10_000),
  type: z.enum(["SINGLE_CHOICE", "MULTIPLE_CHOICE"]).default("SINGLE_CHOICE"),
  marks: z.coerce.number().positive().max(1000).default(1),
  negativeMarks: z.coerce.number().min(0).max(1000).default(0),
  position: z.coerce.number().int().min(0).max(1000).optional(),
  options: z.array(optionInput).min(2).max(10),
});

export const updateQuestionBody = z
  .object({
    prompt: boundedText(3, 10_000).optional(),
    type: z.enum(["SINGLE_CHOICE", "MULTIPLE_CHOICE"]).optional(),
    marks: z.coerce.number().positive().max(1000).optional(),
    negativeMarks: z.coerce.number().min(0).max(1000).optional(),
    position: z.coerce.number().int().min(0).max(1000).optional(),
    options: z.array(optionInput).min(2).max(10).optional(),
  })
  .refine((v) => Object.keys(v).length > 0, { message: "provide at least one field to update" });

export const questionParams = z.object({
  id: z.uuid(),
  questionId: z.uuid(),
});

export const autosaveAnswerBody = z.object({
  questionId: z.uuid(),
  selectedOptionIds: z.array(z.uuid()).max(10),
});

export const listAssessmentsQuery = z.object({
  limit: z.coerce.number().int().min(1).max(100).default(20),
  offset: z.coerce.number().int().min(0).default(0),
});
