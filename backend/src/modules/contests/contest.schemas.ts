import { z } from "zod";
import { boundedText, instant } from "../../lib/validate.js";

const penalty = z.number().int().min(0).max(120);

// z.strictObject rejects unknown keys. That blocks "mass assignment": a client cannot sneak in
// fields like `status` or `createdById` that this endpoint never meant to accept.
export const createContestBody = z.strictObject({
  title: boundedText(3, 120),
  description: boundedText(0, 20_000).default(""),
  startsAt: instant,
  endsAt: instant,
  registrationOpensAt: instant.nullable().default(null),
  registrationClosesAt: instant.nullable().default(null),
  penaltyPerWrongMinutes: penalty.default(10),
  partialScoring: z.boolean().default(false),
  virtualEnabled: z.boolean().default(false),
});

export const updateContestBody = z
  .strictObject({
    title: boundedText(3, 120),
    description: boundedText(0, 20_000),
    startsAt: instant,
    endsAt: instant,
    registrationOpensAt: instant.nullable(),
    registrationClosesAt: instant.nullable(),
    penaltyPerWrongMinutes: penalty,
    partialScoring: z.boolean(),
    virtualEnabled: z.boolean(),
  })
  .partial()
  .refine((patch) => Object.keys(patch).length > 0, { message: "at least one field is required" });

export const listContestsQuery = z.object({
  phase: z.enum(["draft", "upcoming", "running", "ended", "archived"]).optional(),
  limit: z.coerce.number().int().min(1).max(100).default(20),
  offset: z.coerce.number().int().min(0).default(0),
});

export const setContestProblemsBody = z.strictObject({
  problems: z
    .array(z.strictObject({ problemId: z.uuid(), points: z.number().int().min(1).max(10_000).default(100) }))
    .max(26)
    .refine((list) => new Set(list.map((item) => item.problemId)).size === list.length, {
      message: "a problem can appear only once",
    }),
});

export type CreateContestInput = z.output<typeof createContestBody>;
export type UpdateContestInput = z.output<typeof updateContestBody>;
export type ListContestsQuery = z.output<typeof listContestsQuery>;
