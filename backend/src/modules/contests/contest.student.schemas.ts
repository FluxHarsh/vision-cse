import { z } from "zod";

export const studentListQuery = z.object({
  phase: z.enum(["upcoming", "running", "ended"]).optional(),
  limit: z.coerce.number().int().min(1).max(100).default(20),
  offset: z.coerce.number().int().min(0).default(0),
});

export const problemLabelParams = z.object({
  id: z.uuid(),
  label: z.string().regex(/^[A-Z]$/, { message: "must be a single capital letter such as A" }),
});

export const registrationsQuery = z.object({
  limit: z.coerce.number().int().min(1).max(200).default(50),
  offset: z.coerce.number().int().min(0).default(0),
});

export type StudentListQuery = z.output<typeof studentListQuery>;
