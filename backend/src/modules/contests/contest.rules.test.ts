import { describe, expect, it } from "vitest";
import {
  contestPhase,
  editableFields,
  effectiveRegistrationCloses,
  registrationState,
  validateTimeline,
} from "./contest.rules.js";

const at = (iso: string) => new Date(iso);
const START = at("2026-12-28T12:00:00Z");
const END = at("2026-12-28T14:00:00Z");
const contest = { status: "PUBLISHED" as const, startsAt: START, endsAt: END };

describe("contestPhase (half-open window [start, end))", () => {
  it("is draft / archived regardless of the clock", () => {
    expect(contestPhase({ ...contest, status: "DRAFT" }, at("2027-01-01T00:00:00Z"))).toBe("draft");
    expect(contestPhase({ ...contest, status: "ARCHIVED" }, START)).toBe("archived");
  });

  it.each([
    ["1ms before start", "2026-12-28T11:59:59.999Z", "upcoming"],
    ["exactly at start", "2026-12-28T12:00:00.000Z", "running"],
    ["1ms before end", "2026-12-28T13:59:59.999Z", "running"],
    ["exactly at end", "2026-12-28T14:00:00.000Z", "ended"],
    ["long after", "2027-06-01T00:00:00.000Z", "ended"],
  ])("%s -> %s", (_label, now, expected) => {
    expect(contestPhase(contest, at(now))).toBe(expected);
  });
});

describe("registrationState", () => {
  const base = {
    ...contest,
    registrationOpensAt: null,
    registrationClosesAt: null,
    publishedAt: at("2026-12-20T00:00:00Z"),
  };

  it("is not_open unless the contest is published", () => {
    expect(registrationState({ ...base, status: "DRAFT", publishedAt: null }, at("2026-12-25T00:00:00Z"))).toBe("not_open");
    expect(registrationState({ ...base, status: "ARCHIVED" }, at("2026-12-25T00:00:00Z"))).toBe("not_open");
  });

  it("opens at publish time and closes at the contest start by default", () => {
    expect(registrationState(base, at("2026-12-19T23:59:59Z"))).toBe("not_open");
    expect(registrationState(base, at("2026-12-20T00:00:00Z"))).toBe("open");
    expect(registrationState(base, at("2026-12-28T11:59:59.999Z"))).toBe("open");
    expect(registrationState(base, START)).toBe("closed");
  });

  it("honours an explicit window and an extended close", () => {
    const explicit = { ...base, registrationOpensAt: at("2026-12-22T00:00:00Z"), registrationClosesAt: at("2026-12-28T13:00:00Z") };
    expect(registrationState(explicit, at("2026-12-21T00:00:00Z"))).toBe("not_open");
    expect(registrationState(explicit, at("2026-12-28T12:30:00Z"))).toBe("open"); // contest already running, still open
    expect(registrationState(explicit, at("2026-12-28T13:00:00Z"))).toBe("closed");
    expect(effectiveRegistrationCloses(explicit)).toEqual(at("2026-12-28T13:00:00Z"));
  });
});

describe("editableFields (decision D25)", () => {
  it("allows everything before the contest starts", () => {
    expect(editableFields("draft")).toContain("startsAt");
    expect(editableFields("upcoming")).toContain("partialScoring");
  });

  it("while running allows only text, end time, registration close and the virtual flag", () => {
    const fields = editableFields("running");
    expect([...fields].sort()).toEqual(["description", "endsAt", "registrationClosesAt", "title", "virtualEnabled"]);
    expect(fields).not.toContain("startsAt");
    expect(fields).not.toContain("penaltyPerWrongMinutes");
  });

  it("after the end allows only text and the virtual flag; archived is frozen", () => {
    expect([...editableFields("ended")].sort()).toEqual(["description", "title", "virtualEnabled"]);
    expect(editableFields("archived")).toEqual([]);
  });
});

describe("validateTimeline", () => {
  const valid = { startsAt: START, endsAt: END, registrationOpensAt: null, registrationClosesAt: null };
  const paths = (t: Parameters<typeof validateTimeline>[0]) => validateTimeline(t).map((i) => i.path);

  it("accepts a normal contest", () => {
    expect(validateTimeline(valid)).toEqual([]);
  });

  it("rejects end <= start, too short (<5 min) and too long (>7 days)", () => {
    expect(paths({ ...valid, endsAt: START })).toEqual(["endsAt"]);
    expect(paths({ ...valid, endsAt: at("2026-12-28T11:00:00Z") })).toEqual(["endsAt"]);
    expect(paths({ ...valid, endsAt: at("2026-12-28T12:04:59Z") })).toEqual(["endsAt"]);
    expect(validateTimeline({ ...valid, endsAt: at("2026-12-28T12:05:00Z") })).toEqual([]);
    expect(paths({ ...valid, endsAt: at("2027-01-04T12:00:01Z") })).toEqual(["endsAt"]);
    expect(validateTimeline({ ...valid, endsAt: at("2027-01-04T12:00:00Z") })).toEqual([]);
  });

  it("rejects registration that opens after it closes (explicit or default close)", () => {
    expect(paths({ ...valid, registrationOpensAt: at("2026-12-28T12:00:00Z") })).toEqual(["registrationOpensAt"]); // == default close
    expect(
      paths({ ...valid, registrationOpensAt: at("2026-12-27T00:00:00Z"), registrationClosesAt: at("2026-12-26T00:00:00Z") }),
    ).toEqual(["registrationOpensAt"]);
  });

  it("rejects registration that closes after the contest ends, but allows closing exactly at the end", () => {
    expect(paths({ ...valid, registrationClosesAt: at("2026-12-28T14:00:01Z") })).toEqual(["registrationClosesAt"]);
    expect(validateTimeline({ ...valid, registrationClosesAt: END })).toEqual([]);
  });
});
