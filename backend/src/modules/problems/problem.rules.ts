/** Pure rules about problems and their test cases. No database, no storage, no clock. */
import type { Language, ProblemStatus, TestCaseKind, TestCaseStatus } from "../../generated/prisma/enums.js";

/** Sample files are shown on the problem page, so they must stay small. */
export const SAMPLE_MAX_BYTES = 64 * 1024;

export const ALL_LANGUAGES: readonly Language[] = ["CPP", "JAVA", "PYTHON", "JAVASCRIPT"];

export const TEXT_FIELDS = ["title", "statement", "inputFormat", "outputFormat", "constraints", "difficulty"] as const;
export const STRUCTURAL_FIELDS = ["timeLimitMs", "memoryLimitMb", "allowedLanguages"] as const;
export type ProblemField = (typeof TEXT_FIELDS)[number] | (typeof STRUCTURAL_FIELDS)[number];

/**
 * A DRAFT problem can change completely. A PUBLISHED problem may only get wording fixes: changing
 * limits or languages would silently change what an already-published problem means.
 * (Test data also needs DRAFT. To change a published problem's tests: unpublish it first, or clone it.)
 */
export function editableProblemFields(status: ProblemStatus): readonly ProblemField[] {
  return status === "DRAFT" ? [...TEXT_FIELDS, ...STRUCTURAL_FIELDS] : TEXT_FIELDS;
}

export interface PublishIssue {
  path: string;
  message: string;
}

export function validateForPublish(
  problem: { statement: string; allowedLanguages: Language[] },
  testCases: { kind: TestCaseKind; status: TestCaseStatus }[],
): PublishIssue[] {
  const issues: PublishIssue[] = [];
  if (problem.statement.trim().length < 10) {
    issues.push({ path: "statement", message: "write the problem statement (at least 10 characters)" });
  }
  if (problem.allowedLanguages.length === 0) {
    issues.push({ path: "allowedLanguages", message: "allow at least one language" });
  }
  const pending = testCases.filter((testCase) => testCase.status === "PENDING").length;
  if (pending > 0) {
    issues.push({ path: "testCases", message: `${pending} test case(s) are not confirmed yet (finish uploading, or delete them)` });
  }
  const ready = testCases.filter((testCase) => testCase.status === "READY");
  if (!ready.some((testCase) => testCase.kind === "SAMPLE")) {
    issues.push({ path: "testCases", message: "add at least one sample test case" });
  }
  if (!ready.some((testCase) => testCase.kind === "HIDDEN")) {
    issues.push({ path: "testCases", message: "add at least one hidden test case" });
  }
  return issues;
}
