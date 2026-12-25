import { z } from "zod";
import { env } from "../../config/env.js";
import { boundedText } from "../../lib/validate.js";
import { ALL_LANGUAGES } from "./problem.rules.js";

const language = z.enum(["CPP", "JAVA", "PYTHON", "JAVASCRIPT"]);
const languages = z
  .array(language)
  .min(1)
  .max(4)
  .refine((list) => new Set(list).size === list.length, { message: "must not contain duplicates" });

const timeLimitMs = z.number().int().min(100).max(15_000);
const memoryLimitMb = z.number().int().min(16).max(1024);

export const createProblemBody = z.strictObject({
  title: boundedText(3, 120),
  statement: boundedText(0, 100_000).default(""),
  inputFormat: boundedText(0, 20_000).default(""),
  outputFormat: boundedText(0, 20_000).default(""),
  constraints: boundedText(0, 20_000).default(""),
  difficulty: z.enum(["EASY", "MEDIUM", "HARD"]).default("MEDIUM"),
  timeLimitMs: timeLimitMs.default(1000),
  memoryLimitMb: memoryLimitMb.default(256),
  allowedLanguages: languages.default([...ALL_LANGUAGES]),
});

export const updateProblemBody = z
  .strictObject({
    title: boundedText(3, 120),
    statement: boundedText(0, 100_000),
    inputFormat: boundedText(0, 20_000),
    outputFormat: boundedText(0, 20_000),
    constraints: boundedText(0, 20_000),
    difficulty: z.enum(["EASY", "MEDIUM", "HARD"]),
    timeLimitMs,
    memoryLimitMb,
    allowedLanguages: languages,
  })
  .partial()
  .refine((patch) => Object.keys(patch).length > 0, { message: "at least one field is required" });

export const listProblemsQuery = z.object({
  status: z.enum(["DRAFT", "PUBLISHED"]).optional(),
  q: boundedText(1, 100).optional(),
  limit: z.coerce.number().int().min(1).max(100).default(20),
  offset: z.coerce.number().int().min(0).default(0),
});

const fileSize = z.number().int().min(0).max(env.TESTCASE_MAX_FILE_BYTES);

export const uploadUrlsBody = z.strictObject({
  cases: z
    .array(
      z.strictObject({
        kind: z.enum(["SAMPLE", "HIDDEN"]),
        weight: z.number().int().min(1).max(1000).default(1),
        inputSizeBytes: fileSize,
        outputSizeBytes: fileSize,
      }),
    )
    .min(1)
    .max(100),
});

export const confirmBody = z.strictObject({
  testCaseIds: z.array(z.uuid()).min(1).max(100),
});

export const updateTestCaseBody = z
  .strictObject({
    kind: z.enum(["SAMPLE", "HIDDEN"]),
    weight: z.number().int().min(1).max(1000),
    position: z.number().int().min(0).max(100_000),
  })
  .partial()
  .refine((patch) => Object.keys(patch).length > 0, { message: "at least one field is required" });

export const testCaseParams = z.object({ id: z.uuid(), caseId: z.uuid() });
export const listTestCasesQuery = z.object({ includeUrls: z.enum(["true", "false"]).default("false") });

export type CreateProblemInput = z.output<typeof createProblemBody>;
export type UpdateProblemInput = z.output<typeof updateProblemBody>;
export type ListProblemsQuery = z.output<typeof listProblemsQuery>;
export type UploadUrlsInput = z.output<typeof uploadUrlsBody>;
export type UpdateTestCaseInput = z.output<typeof updateTestCaseBody>;
