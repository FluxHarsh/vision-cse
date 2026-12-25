import type { Problem } from "../../generated/prisma/client.js";

export interface StudentSample {
  input: string;
  output: string;
}

/**
 * The ONLY shape of a problem that students ever receive.
 *
 * It is built field by field (an allow-list), never by copying the database row, so a column or
 * relation added to Problem later cannot leak by accident. Hidden test cases, object-storage keys,
 * test-case ids, sizes and weights are not here and cannot get here. `samples` is passed in
 * already loaded (Task 6 reads sample files from storage); this function never touches test cases.
 */
export function toStudentProblem(problem: Problem, samples: StudentSample[]) {
  return {
    id: problem.id,
    title: problem.title,
    statement: problem.statement,
    inputFormat: problem.inputFormat,
    outputFormat: problem.outputFormat,
    constraints: problem.constraints,
    difficulty: problem.difficulty,
    timeLimitMs: problem.timeLimitMs,
    memoryLimitMb: problem.memoryLimitMb,
    allowedLanguages: problem.allowedLanguages,
    samples: samples.map((sample) => ({ input: sample.input, output: sample.output })),
  };
}
