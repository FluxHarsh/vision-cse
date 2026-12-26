import { describe, expect, it } from "vitest";
import { evaluateMcqAttempt, seededShuffle, toStudentQuestion } from "./assessment.service.js";

describe("seededShuffle", () => {
  it("is deterministic for the same seed", () => {
    const items = [{ id: "a" }, { id: "b" }, { id: "c" }, { id: "d" }];
    const first = seededShuffle(items, "seed-123", (i) => i.id);
    const second = seededShuffle(items, "seed-123", (i) => i.id);
    expect(first).toEqual(second);
  });
});

describe("toStudentQuestion", () => {
  it("strips isCorrect from all options", () => {
    const student = toStudentQuestion({
      id: "q1",
      prompt: "2 + 2 = ?",
      type: "SINGLE_CHOICE",
      marks: 4,
      negativeMarks: 1,
      options: [
        { id: "o1", text: "3", isCorrect: false } as { id: string; text: string },
        { id: "o2", text: "4", isCorrect: true } as { id: string; text: string },
      ],
    });
    expect(JSON.stringify(student)).not.toContain("isCorrect");
    expect(student.options).toEqual([
      { id: "o1", text: "3" },
      { id: "o2", text: "4" },
    ]);
  });
});

describe("evaluateMcqAttempt", () => {
  const questions = [
    {
      id: "q1",
      marks: 4,
      negativeMarks: 1,
      options: [
        { id: "o1", isCorrect: false },
        { id: "o2", isCorrect: true },
      ],
    },
    {
      id: "q2",
      marks: 4,
      negativeMarks: 2,
      options: [
        { id: "o3", isCorrect: true },
        { id: "o4", isCorrect: true },
        { id: "o5", isCorrect: false },
      ],
    },
    {
      id: "q3",
      marks: 2,
      negativeMarks: 0.5,
      options: [
        { id: "o6", isCorrect: true },
        { id: "o7", isCorrect: false },
      ],
    },
  ];

  it("scores correct, wrong (with negative marks), and skipped questions accurately", () => {
    const res = evaluateMcqAttempt(questions, [
      { questionId: "q1", selectedOptionIds: ["o2"] }, // +4
      { questionId: "q2", selectedOptionIds: ["o3"] }, // incomplete multi-choice -> -2
      // q3 skipped -> 0
    ]);
    expect(res).toEqual({
      score: 2,
      maxScore: 10,
      correctCount: 1,
      wrongCount: 1,
      skippedCount: 1,
    });
  });
});
