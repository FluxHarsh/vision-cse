import { describe, expect, it } from "vitest";
import { editableProblemFields, validateForPublish } from "./problem.rules.js";

const goodProblem = { statement: "Read two numbers and print their sum.", allowedLanguages: ["CPP" as const] };
const ready = (kind: "SAMPLE" | "HIDDEN") => ({ kind, status: "READY" as const });

describe("editableProblemFields", () => {
  it("a draft is fully editable", () => {
    expect(editableProblemFields("DRAFT")).toEqual(
      expect.arrayContaining(["title", "statement", "timeLimitMs", "memoryLimitMb", "allowedLanguages"]),
    );
  });

  it("a published problem only gets wording fixes, never limits or languages", () => {
    const fields = editableProblemFields("PUBLISHED");
    expect(fields).toEqual(expect.arrayContaining(["title", "statement", "difficulty"]));
    expect(fields).not.toContain("timeLimitMs");
    expect(fields).not.toContain("memoryLimitMb");
    expect(fields).not.toContain("allowedLanguages");
  });
});

describe("validateForPublish", () => {
  it("accepts a problem with a statement, a language, one sample and one hidden test", () => {
    expect(validateForPublish(goodProblem, [ready("SAMPLE"), ready("HIDDEN")])).toEqual([]);
  });

  it("lists every problem at once", () => {
    const issues = validateForPublish({ statement: "  short ", allowedLanguages: [] }, []);
    expect(issues.map((issue) => issue.path)).toEqual(["statement", "allowedLanguages", "testCases", "testCases"]);
  });

  it("requires BOTH kinds of test case", () => {
    expect(validateForPublish(goodProblem, [ready("SAMPLE")]).map((i) => i.message)).toEqual(["add at least one hidden test case"]);
    expect(validateForPublish(goodProblem, [ready("HIDDEN")]).map((i) => i.message)).toEqual(["add at least one sample test case"]);
  });

  it("refuses while any test case is still PENDING (not confirmed)", () => {
    const issues = validateForPublish(goodProblem, [ready("SAMPLE"), ready("HIDDEN"), { kind: "HIDDEN", status: "PENDING" }]);
    expect(issues).toHaveLength(1);
    expect(issues[0]?.message).toMatch(/1 test case\(s\) are not confirmed/);
  });

  it("does not count a PENDING test case towards the minimum", () => {
    const issues = validateForPublish(goodProblem, [ready("SAMPLE"), { kind: "HIDDEN", status: "PENDING" }]);
    expect(issues.map((i) => i.message).some((m) => m.includes("hidden test case"))).toBe(true);
  });
});
