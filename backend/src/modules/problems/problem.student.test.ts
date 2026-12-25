import { describe, expect, it } from "vitest";
import { prisma } from "../../lib/prisma.js";
import { newTestFileKeys } from "../../lib/storage.js";
import { resetDatabase } from "../../test/db.js";
import { createUser, makePublishedProblem } from "../../test/factories.js";
import { toStudentProblem } from "./problem.student.js";

describe("student-facing problem (hidden data must never leak)", () => {
  it("contains exactly the allow-listed fields and nothing from hidden test cases", async () => {
    await resetDatabase();
    const admin = await createUser("ADMIN");
    const problem = await makePublishedProblem(admin.id);
    const keys = newTestFileKeys(problem.id, "case-1");
    const hidden = await prisma.problemTestCase.create({
      data: {
        problemId: problem.id,
        position: 0,
        kind: "HIDDEN",
        weight: 7,
        inputKey: keys.inputKey,
        outputKey: keys.outputKey,
        inputSizeBytes: 123456,
        outputSizeBytes: 654321,
        status: "READY",
      },
    });

    // Worst case: a careless caller hands over the row WITH its test cases attached.
    const careless = { ...problem, testCases: [hidden], hiddenAnswer: "SECRET-EXPECTED-OUTPUT" } as typeof problem;
    const result = toStudentProblem(careless, [{ input: "1 2", output: "3" }]);

    expect(Object.keys(result).sort()).toEqual(
      ["allowedLanguages", "constraints", "difficulty", "id", "inputFormat", "memoryLimitMb", "outputFormat", "samples", "statement", "timeLimitMs", "title"].sort(),
    );

    const json = JSON.stringify(result);
    for (const secret of [keys.inputKey, keys.outputKey, hidden.id, "SECRET-EXPECTED-OUTPUT", "123456", "654321", "testCases", "inputKey", "createdById", "status"]) {
      expect(json, secret).not.toContain(secret);
    }
    expect(result.samples).toEqual([{ input: "1 2", output: "3" }]);
  });

  it("only copies input/output from a sample, even if extra properties are passed", () => {
    const problem = { id: "p", title: "t", statement: "s", inputFormat: "", outputFormat: "", constraints: "", difficulty: "EASY", timeLimitMs: 1000, memoryLimitMb: 256, allowedLanguages: ["CPP"] } as never;
    const result = toStudentProblem(problem, [{ input: "a", output: "b", objectKey: "problems/x" } as never]);
    expect(result.samples[0]).toEqual({ input: "a", output: "b" });
  });
});
