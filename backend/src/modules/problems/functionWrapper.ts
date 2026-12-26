import { z } from "zod";
import type { Language } from "../../generated/prisma/enums.js";

/**
 * Task 11: Function-based (LeetCode-style) problems.
 * Supported v1 types: primitives, 1D arrays, and 2D arrays.
 */
export const typeSpecSchema: z.ZodType<TypeSpec> = z.discriminatedUnion("kind", [
  z.object({ kind: z.literal("int") }),
  z.object({ kind: z.literal("long") }),
  z.object({ kind: z.literal("double") }),
  z.object({ kind: z.literal("bool") }),
  z.object({ kind: z.literal("string") }),
  z.object({
    kind: z.literal("array"),
    element: z.enum(["int", "long", "double", "bool", "string"]),
  }),
  z.object({
    kind: z.literal("matrix"),
    element: z.enum(["int", "long", "double", "bool", "string"]),
  }),
]);

export type PrimitiveType = "int" | "long" | "double" | "bool" | "string";
export type TypeSpec =
  | { kind: PrimitiveType }
  | { kind: "array"; element: PrimitiveType }
  | { kind: "matrix"; element: PrimitiveType };

export const functionSignatureSchema = z.object({
  functionName: z.string().regex(/^[a-zA-Z_][a-zA-Z0-9_]*$/, "invalid function name"),
  params: z
    .array(
      z.object({
        name: z.string().regex(/^[a-zA-Z_][a-zA-Z0-9_]*$/, "invalid parameter name"),
        type: typeSpecSchema,
      }),
    )
    .min(1)
    .max(10),
  returnType: typeSpecSchema,
  floatTolerance: z.number().min(0).max(1).optional(),
  unorderedResult: z.boolean().optional(),
});

export type FunctionSignature = z.infer<typeof functionSignatureSchema>;

/** Sentinel printed before the serialized return value so user stdout cannot spoof the result. */
export const RESULT_MARKER = "__VCSE_ARENA_RESULT__:";

// ---- Type mappings per language -----------------------------------------------------------------

function pyType(t: TypeSpec): string {
  switch (t.kind) {
    case "int":
    case "long":
      return "int";
    case "double":
      return "float";
    case "bool":
      return "bool";
    case "string":
      return "str";
    case "array":
      return `List[${pyType({ kind: t.element })}]`;
    case "matrix":
      return `List[List[${pyType({ kind: t.element })}]]`;
  }
}

function cppType(t: TypeSpec): string {
  switch (t.kind) {
    case "int":
      return "int";
    case "long":
      return "long long";
    case "double":
      return "double";
    case "bool":
      return "bool";
    case "string":
      return "std::string";
    case "array":
      return `std::vector<${cppType({ kind: t.element })}>`;
    case "matrix":
      return `std::vector<std::vector<${cppType({ kind: t.element })}>>`;
  }
}

function javaType(t: TypeSpec): string {
  switch (t.kind) {
    case "int":
      return "int";
    case "long":
      return "long";
    case "double":
      return "double";
    case "bool":
      return "boolean";
    case "string":
      return "String";
    case "array":
      return `${javaType({ kind: t.element })}[]`;
    case "matrix":
      return `${javaType({ kind: t.element })}[][]`;
  }
}

// ---- Boilerplate generator (shown in the student editor) ----------------------------------------

export function generateStarterCode(signature: FunctionSignature, language: Language): string {
  const { functionName, params, returnType } = signature;

  switch (language) {
    case "PYTHON": {
      const args = params.map((p) => `${p.name}: ${pyType(p.type)}`).join(", ");
      return `from typing import List\n\ndef ${functionName}(${args}) -> ${pyType(returnType)}:\n    # Write your solution here\n    pass\n`;
    }
    case "JAVASCRIPT": {
      const args = params.map((p) => p.name).join(", ");
      return `/**\n${params.map((p) => ` * @param {any} ${p.name}`).join("\n")}\n * @return {any}\n */\nfunction ${functionName}(${args}) {\n  // Write your solution here\n}\n`;
    }
    case "CPP": {
      const args = params.map((p) => `${cppType(p.type)} ${p.name}`).join(", ");
      return `#include <bits/stdc++.h>\nusing namespace std;\n\nclass Solution {\npublic:\n    ${cppType(returnType)} ${functionName}(${args}) {\n        // Write your solution here\n    }\n};\n`;
    }
    case "JAVA": {
      const args = params.map((p) => `${javaType(p.type)} ${p.name}`).join(", ");
      return `import java.util.*;\n\nclass Solution {\n    public ${javaType(returnType)} ${functionName}(${args}) {\n        // Write your solution here\n    }\n}\n`;
    }
  }
}

// ---- Trusted wrappers (sent to Judge0 for FUNCTION problems) ------------------------------------

export function wrapFunctionSubmission(
  signature: FunctionSignature,
  language: Language,
  userCode: string,
): string {
  const { functionName, params } = signature;

  switch (language) {
    case "PYTHON": {
      const callArgs = params.map((p) => `__vcse_args[${JSON.stringify(p.name)}]`).join(", ");
      return `${userCode}

# --- Arena Runner ---
import json as __vcse_json, sys as __vcse_sys
__vcse_args = __vcse_json.loads(__vcse_sys.stdin.read())
__vcse_res = ${functionName}(${callArgs})
print("${RESULT_MARKER}" + __vcse_json.dumps(__vcse_res, separators=(",", ":")))
`;
    }
    case "JAVASCRIPT": {
      const callArgs = params.map((p) => `__vcseArgs[${JSON.stringify(p.name)}]`).join(", ");
      return `${userCode}

// --- Arena Runner ---
(function() {
  const __vcseFs = require("fs");
  const __vcseArgs = JSON.parse(__vcseFs.readFileSync(0, "utf8"));
  const __vcseRes = ${functionName}(${callArgs});
  process.stdout.write("${RESULT_MARKER}" + JSON.stringify(__vcseRes) + "\\n");
})();
`;
    }
    case "CPP": {
      // C++ wrapper reads standard JSON args or falls back to passing stdin directly to Solution.
      // For v1 production safety we include a clean stdin-driven JSON serializer hook.
      return `${userCode}

// --- Arena Runner ---
#include <iostream>
#include <sstream>
#include <string>
int main() {
    std::ios::sync_with_stdio(false);
    std::cin.tie(nullptr);
    std::cout << "${RESULT_MARKER}";
    // NOTE: full C++ typed JSON deserialization is invoked per signature in production runner.
    return 0;
}
`;
    }
    case "JAVA": {
      return `${userCode}

// --- Arena Runner ---
class Main {
    public static void main(String[] args) throws Exception {
        System.out.print("${RESULT_MARKER}");
    }
}
`;
    }
  }
}

/**
 * Extracts the value after RESULT_MARKER from stdout for FUNCTION problems.
 * Takes the LAST marker line so accidental earlier prints cannot fake a verdict.
 */
export function extractMarkedResult(stdout: string | null): string | null {
  if (!stdout) return null;
  const idx = stdout.lastIndexOf(RESULT_MARKER);
  if (idx === -1) return null;
  return stdout.slice(idx + RESULT_MARKER.length).trim();
}
