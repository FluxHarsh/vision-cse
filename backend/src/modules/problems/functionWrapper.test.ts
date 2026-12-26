import { describe, expect, it } from "vitest";
import {
  extractMarkedResult,
  type FunctionSignature,
  generateStarterCode,
  RESULT_MARKER,
  wrapFunctionSubmission,
} from "./functionWrapper.js";

const twoSumSig: FunctionSignature = {
  functionName: "twoSum",
  params: [
    { name: "nums", type: { kind: "array", element: "int" } },
    { name: "target", type: { kind: "int" } },
  ],
  returnType: { kind: "array", element: "int" },
};

describe("functionWrapper", () => {
  it("generates starter code for all 4 languages", () => {
    expect(generateStarterCode(twoSumSig, "PYTHON")).toContain("def twoSum(nums: List[int], target: int) -> List[int]:");
    expect(generateStarterCode(twoSumSig, "JAVASCRIPT")).toContain("function twoSum(nums, target)");
    expect(generateStarterCode(twoSumSig, "CPP")).toContain("std::vector<int> twoSum(std::vector<int> nums, int target)");
    expect(generateStarterCode(twoSumSig, "JAVA")).toContain("public int[] twoSum(int[] nums, int target)");
  });

  it("wraps Python and JavaScript submissions with RESULT_MARKER", () => {
    const py = wrapFunctionSubmission(twoSumSig, "PYTHON", "def twoSum(nums, target): return [0, 1]");
    expect(py).toContain(RESULT_MARKER);
    expect(py).toContain("twoSum(");

    const js = wrapFunctionSubmission(twoSumSig, "JAVASCRIPT", "function twoSum(nums, target) { return [0, 1]; }");
    expect(js).toContain(RESULT_MARKER);
    expect(js).toContain("twoSum(");
  });

  it("extracts the LAST result marker so earlier user prints cannot spoof a verdict", () => {
    const stdout = `${RESULT_MARKER}[99,99]\ndebug info\n${RESULT_MARKER}[0,1]\n`;
    expect(extractMarkedResult(stdout)).toBe("[0,1]");
    expect(extractMarkedResult("no marker here")).toBeNull();
  });
});
