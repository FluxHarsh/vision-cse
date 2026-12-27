import { z } from "zod";
import { env } from "../../config/env.js";

export const languageEnum = z.enum(["CPP", "JAVA", "PYTHON", "JAVASCRIPT"]);

export const createSubmissionBody = z.object({
  language: languageEnum,
  sourceCode: z
    .string()
    .min(1, "sourceCode must not be empty")
    .refine((value) => !value.includes("\u0000"), { message: "must not contain NUL characters" })
    .refine((value) => Buffer.byteLength(value, "utf8") <= env.SUBMISSION_MAX_SOURCE_BYTES, {
      message: `sourceCode exceeds ${env.SUBMISSION_MAX_SOURCE_BYTES} bytes`,
    }),
  virtualSessionId: z.uuid().optional(),
});

export const runSamplesBody = z.object({
  language: languageEnum,
  sourceCode: z
    .string()
    .min(1, "sourceCode must not be empty")
    .refine((value) => !value.includes("\u0000"), { message: "must not contain NUL characters" })
    .refine((value) => Buffer.byteLength(value, "utf8") <= env.SUBMISSION_MAX_SOURCE_BYTES, {
      message: `sourceCode exceeds ${env.SUBMISSION_MAX_SOURCE_BYTES} bytes`,
    }),
  customStdin: z
    .string()
    .max(64 * 1024)
    .optional(),
});

export const submitParams = z.object({
  id: z.uuid(),
  label: z.string().regex(/^[A-Z]$/, { message: "label must be a single uppercase letter A-Z" }),
});

export const listSubmissionsQuery = z.object({
  contestId: z.uuid().optional(),
  problemId: z.uuid().optional(),
  virtualSessionId: z.uuid().optional(),
  limit: z.coerce.number().int().min(1).max(100).default(20),
  offset: z.coerce.number().int().min(0).default(0),
});

export const judge0CallbackParams = z.object({
  secret: z.string().min(1),
});
