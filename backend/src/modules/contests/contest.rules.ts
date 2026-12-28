/**
 * Pure rules about contests: no database, no clock of its own (the caller passes `now`).
 * Because they are pure, every rule here can be tested at exact boundaries.
 */
import type { ContestStatus } from "../../generated/prisma/enums.js";

export const MIN_DURATION_MS = 5 * 60 * 1000; // 5 minutes
export const MAX_DURATION_MS = 7 * 24 * 60 * 60 * 1000; // 7 days

export type ContestPhase = "draft" | "upcoming" | "running" | "ended" | "archived";
export type RegistrationState = "not_open" | "open" | "closed";

export interface ContestTimeFields {
  startsAt: Date;
  endsAt: Date;
  registrationOpensAt: Date | null;
  registrationClosesAt: Date | null;
}

/**
 * Where a contest is in its life. Time windows are half-open: [startsAt, endsAt).
 * At exactly startsAt it is already running; at exactly endsAt it is already ended.
 */
export function contestPhase(
  contest: { status: ContestStatus; startsAt: Date; endsAt: Date },
  now: Date,
): ContestPhase {
  if (contest.status === "DRAFT") return "draft";
  if (contest.status === "ARCHIVED") return "archived";
  if (now < contest.startsAt) return "upcoming";
  if (now < contest.endsAt) return "running";
  return "ended";
}

/** Registration closes at the contest start unless an admin set a later time (decision D24). */
export function effectiveRegistrationCloses(contest: ContestTimeFields): Date {
  return contest.registrationClosesAt ?? contest.startsAt;
}

export function registrationState(
  contest: ContestTimeFields & { status: ContestStatus; publishedAt: Date | null },
  now: Date,
): RegistrationState {
  if (contest.status !== "PUBLISHED" || contest.publishedAt === null) return "not_open";
  const opensAt = contest.registrationOpensAt ?? contest.publishedAt;
  if (now < opensAt) return "not_open";
  if (now < effectiveRegistrationCloses(contest)) return "open";
  return "closed";
}

// ---- What may still be edited (decision D25) -------------------------------------------------

export const EDITABLE_FIELDS = [
  "title",
  "description",
  "startsAt",
  "endsAt",
  "registrationOpensAt",
  "registrationClosesAt",
  "penaltyPerWrongMinutes",
  "partialScoring",
  "virtualEnabled",
] as const;
export type EditableField = (typeof EDITABLE_FIELDS)[number];

export function editableFields(phase: ContestPhase): readonly EditableField[] {
  switch (phase) {
    case "draft":
    case "upcoming":
      return EDITABLE_FIELDS; // nobody has started yet: everything is safe to change
    case "running":
      // Extend only (the service enforces "extend"): title, text, end time, registration close.
      // virtualEnabled can be switched on already, so a replay is ready the moment the contest ends.
      return ["title", "description", "endsAt", "registrationClosesAt", "virtualEnabled"];
    case "ended":
      return ["title", "description", "virtualEnabled"];
    case "archived":
      return []; // archived contests are frozen
  }
}

// ---- Timeline validation ---------------------------------------------------------------------

export interface TimelineIssue {
  path: string;
  message: string;
}

/** Cross-field checks on the COMPLETE set of times (after merging an edit into the current values). */
export function validateTimeline(times: ContestTimeFields): TimelineIssue[] {
  const issues: TimelineIssue[] = [];
  const duration = times.endsAt.getTime() - times.startsAt.getTime();

  if (duration <= 0) {
    issues.push({ path: "endsAt", message: "must be after startsAt" });
  } else if (duration < MIN_DURATION_MS) {
    issues.push({ path: "endsAt", message: "contest must last at least 5 minutes" });
  } else if (duration > MAX_DURATION_MS) {
    issues.push({ path: "endsAt", message: "contest must not last longer than 7 days" });
  }

  const closes = effectiveRegistrationCloses(times);
  if (times.registrationOpensAt && times.registrationOpensAt >= closes) {
    issues.push({ path: "registrationOpensAt", message: "must be before registration closes" });
  }
  if (times.registrationClosesAt && times.registrationClosesAt > times.endsAt) {
    issues.push({ path: "registrationClosesAt", message: "must not be after the contest ends" });
  }
  return issues;
}
