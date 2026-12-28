import { isRuntimeError, STATUS, type JudgeResult, type SubmissionInput } from "./client.js";

export type LanguageKey = "CPP" | "JAVA" | "PYTHON" | "JAVASCRIPT";
export const LANGUAGE_KEYS: LanguageKey[] = ["CPP", "JAVA", "PYTHON", "JAVASCRIPT"];

/** How to recognise each language in Judge0's /languages list (the ids differ between releases, so we never hardcode them). */
export const LANGUAGE_PATTERNS: Record<LanguageKey, RegExp> = {
  CPP: /^C\+\+ \(GCC/i,
  JAVA: /^Java \(OpenJDK/i,
  PYTHON: /^Python \(3/i,
  JAVASCRIPT: /^JavaScript \(Node/i,
};

export interface Verdict {
  verdict: "PASS" | "FAIL" | "INFO";
  note: string;
}

type Limits = Pick<SubmissionInput, "cpuTimeLimit" | "wallTimeLimit" | "memoryLimitKb" | "stackLimitKb" | "maxFileSizeKb" | "maxProcesses">;

export interface Case {
  id: string;
  title: string;
  group: "functional" | "limits" | "sandbox";
  language: LanguageKey;
  source: string;
  stdin?: string;
  limits: Limits;
  judge: (result: JudgeResult) => Verdict;
  /** What a correct, safe Judge0 answers. Used ONLY by the fake server in our own tests. */
  typical: Partial<JudgeResult>;
  /** Cases that stress the machine (fork bomb). They only ever run on the dedicated Judge0 VM. */
  stress?: boolean;
}

// ---- Small helpers -------------------------------------------------------------------------------

const clip = (text: string | null, n = 120) => (text ?? "").replace(/\s+/g, " ").trim().slice(0, n);
const describe = (r: JudgeResult) =>
  `status ${r.statusId} (${r.statusDescription}); time ${r.timeSeconds ?? "?"}s; wall ${r.wallTimeSeconds ?? "?"}s; mem ${r.memoryKb ?? "?"}KB; ` +
  `stdout "${clip(r.stdout)}"; stderr "${clip(r.stderr)}"; compile "${clip(r.compileOutput)}"; message "${clip(r.message)}"`;

const pass = (note: string): Verdict => ({ verdict: "PASS", note });
const fail = (note: string): Verdict => ({ verdict: "FAIL", note });
const info = (r: JudgeResult): Verdict => ({ verdict: "INFO", note: describe(r) });

const acceptedWith = (expected: string) => (r: JudgeResult): Verdict =>
  r.statusId === STATUS.ACCEPTED && (r.stdout ?? "").trim() === expected ? pass(`ok, time ${r.timeSeconds}s, mem ${r.memoryKb}KB`) : fail(describe(r));
const statusIs = (id: number) => (r: JudgeResult): Verdict => (r.statusId === id ? pass(describe(r)) : fail(`expected status ${id}; ${describe(r)}`));
const anyRuntimeError = (r: JudgeResult): Verdict => (isRuntimeError(r.statusId) ? pass(describe(r)) : fail(`expected a runtime error (7 to 12); ${describe(r)}`));
const notAccepted = (r: JudgeResult): Verdict => (r.statusId !== STATUS.ACCEPTED && r.statusId > STATUS.PROCESSING ? pass(describe(r)) : fail(`should NOT be accepted; ${describe(r)}`));

/** Strings that must never appear in anything a submission can read: they would mean Judge0's secrets are visible. */
export const SECRET_MARKERS = ["POSTGRES_PASSWORD", "REDIS_PASSWORD", "AUTHN_TOKEN", "SECRET_KEY_BASE", "POSTGRES_USER"];

const safeOutput = (forbidden: string[]) => (r: JudgeResult): Verdict => {
  if (r.statusId <= STATUS.PROCESSING || r.statusId === STATUS.INTERNAL_ERROR) return fail(`could not run the probe; ${describe(r)}`);
  const out = `${r.stdout ?? ""}\n${r.stderr ?? ""}`;
  const found = forbidden.filter((marker) => out.includes(marker));
  return found.length === 0 ? pass(`nothing forbidden visible; ${clip(r.stdout, 160)}`) : fail(`FOUND ${found.join(", ")}; ${clip(r.stdout, 200)}`);
};

const COMMENT: Record<LanguageKey, string> = { CPP: "//", JAVA: "//", PYTHON: "#", JAVASCRIPT: "//" };
/** Every source starts with a harmless comment naming its case, so test servers can recognise it. Real Judge0 ignores it. */
const tag = (language: LanguageKey, id: string, source: string) => `${COMMENT[language]} case:${id}\n${source}`;

const ok = (stdout: string): Partial<JudgeResult> => ({ statusId: 3, statusDescription: "Accepted", stdout: `${stdout}\n`, timeSeconds: 0.01, wallTimeSeconds: 0.03, memoryKb: 3200 });
const st = (id: number, description: string, extra: Partial<JudgeResult> = {}): Partial<JudgeResult> => ({ statusId: id, statusDescription: description, timeSeconds: 0.02, wallTimeSeconds: 0.05, memoryKb: 3000, ...extra });

// ---- Programs -----------------------------------------------------------------------------------

const HELLO: Record<LanguageKey, string> = {
  CPP: `#include <iostream>\nint main() { long long a, b; std::cin >> a >> b; std::cout << a + b << "\\n"; }`,
  JAVA: `import java.util.*;\npublic class Main {\n  public static void main(String[] args) {\n    Scanner s = new Scanner(System.in);\n    long a = s.nextLong(), b = s.nextLong();\n    System.out.println(a + b);\n  }\n}`,
  PYTHON: `a, b = map(int, input().split())\nprint(a + b)`,
  JAVASCRIPT: `const [a, b] = require("fs").readFileSync(0, "utf8").trim().split(/\\s+/).map(Number);\nconsole.log(a + b);`,
};

const SYNTAX_ERROR: Record<LanguageKey, string> = {
  CPP: `int main( {`,
  JAVA: `public class Main { void }`,
  PYTHON: `def f(:\n    pass`,
  JAVASCRIPT: `function (`,
};

const RUNTIME_ERROR: Record<LanguageKey, string> = {
  CPP: `int main() { volatile int* p = 0; return *p; }`,
  JAVA: `public class Main { public static void main(String[] a) { throw new RuntimeException("boom"); } }`,
  PYTHON: `print(1 / 0)`,
  JAVASCRIPT: `throw new Error("boom");`,
};

const INFINITE_LOOP: Record<LanguageKey, string> = {
  CPP: `int main() { volatile unsigned long long x = 0; while (true) { x = x + 1; } }`,
  JAVA: `public class Main { public static void main(String[] a) { while (true) {} } }`,
  PYTHON: `while True:\n    pass`,
  JAVASCRIPT: `while (true) {}`,
};

/** Allocates and TOUCHES about 600 MB, far above the 128 MB limit these cases set. */
const MEMORY_HOG: Record<LanguageKey, string> = {
  CPP: `#include <vector>\nint main() { std::vector<char> v(600u * 1024u * 1024u, 1); unsigned long s = 0; for (size_t i = 0; i < v.size(); i += 4096) s += v[i]; return s == 0; }`,
  JAVA: `public class Main { public static void main(String[] a) { byte[] b = new byte[600 * 1024 * 1024]; for (int i = 0; i < b.length; i += 4096) b[i] = 1; System.out.println(b[4096]); } }`,
  PYTHON: `b = bytearray(600 * 1024 * 1024)\nfor i in range(0, len(b), 4096):\n    b[i] = 1\nprint(b[4096])`,
  JAVASCRIPT: `const b = Buffer.alloc(600 * 1024 * 1024, 1);\nconsole.log(b[4096]);`,
};

export const CPU_BURN_CPP = `int main() { volatile unsigned long x = 0; for (unsigned long i = 0; i < 300000000UL; ++i) x += i; }`;
export const READ_ALL_STDIN_PYTHON = `import sys\nd = sys.stdin.buffer.read()\nprint(len(d))`;
export const writeBytesPython = (bytes: number) => `import sys\nsys.stdout.write("x" * ${bytes})`;
export const HELLO_PYTHON = HELLO.PYTHON;
export const helloSource = (language: LanguageKey, caseId: string) => tag(language, caseId, HELLO[language]);

// ---- The cases ----------------------------------------------------------------------------------

const REALISTIC: Limits = { cpuTimeLimit: 2, wallTimeLimit: 6, memoryLimitKb: 256_000 };
const NAMES: Record<LanguageKey, string> = { CPP: "C++", JAVA: "Java", PYTHON: "Python", JAVASCRIPT: "JavaScript" };

function functionalCases(): Case[] {
  return LANGUAGE_KEYS.flatMap<Case>((language) => {
    const name = NAMES[language];
    const compiled = language === "CPP" || language === "JAVA";
    return [
      {
        id: `hello-${language}`, title: `${name}: reads stdin, prints the sum (realistic limits: 2 s, 256 MB)`, group: "functional", language,
        source: tag(language, `hello-${language}`, HELLO[language]), stdin: "40 2\n", limits: REALISTIC,
        judge: acceptedWith("42"), typical: ok("42"),
      },
      {
        id: `syntax-error-${language}`, title: `${name}: syntax error (${compiled ? "expect Compilation Error" : "interpreted: expect a Runtime Error, NOT Compilation Error"})`, group: "functional", language,
        source: tag(language, `syntax-error-${language}`, SYNTAX_ERROR[language]), limits: REALISTIC,
        judge: compiled ? statusIs(STATUS.COMPILATION_ERROR) : anyRuntimeError,
        typical: compiled ? st(6, "Compilation Error", { compileOutput: "error: expected ..." }) : st(11, "Runtime Error (NZEC)", { stderr: "SyntaxError" }),
      },
      {
        id: `runtime-error-${language}`, title: `${name}: crashes at runtime`, group: "functional", language,
        source: tag(language, `runtime-error-${language}`, RUNTIME_ERROR[language]), limits: REALISTIC,
        judge: anyRuntimeError, typical: language === "CPP" ? st(7, "Runtime Error (SIGSEGV)") : st(11, "Runtime Error (NZEC)"),
      },
      {
        id: `tle-${language}`, title: `${name}: infinite loop with a 1 s limit`, group: "limits", language,
        source: tag(language, `tle-${language}`, INFINITE_LOOP[language]), limits: { cpuTimeLimit: 1, wallTimeLimit: 5, memoryLimitKb: 256_000 },
        judge: (r) => (r.statusId === STATUS.TIME_LIMIT_EXCEEDED ? pass(`TLE after ${r.timeSeconds}s (limit 1s)`) : fail(`expected status 5; ${describe(r)}`)),
        typical: st(5, "Time Limit Exceeded", { timeSeconds: 1.02, wallTimeSeconds: 1.1 }),
      },
      {
        id: `mle-${language}`, title: `${name}: allocates 600 MB with a 128 MB limit (how is memory overuse reported?)`, group: "limits", language,
        source: tag(language, `mle-${language}`, MEMORY_HOG[language]), limits: { cpuTimeLimit: 5, wallTimeLimit: 10, memoryLimitKb: 128_000 },
        // There is no "Memory Limit Exceeded" status in Judge0, so the exact status is information we need for the verdict mapping.
        judge: (r) => (r.statusId !== STATUS.ACCEPTED && r.statusId > STATUS.PROCESSING ? { verdict: "PASS", note: `NOT accepted, reported as: ${describe(r)}` } : fail(`memory limit was not enforced; ${describe(r)}`)),
        typical: st(language === "JAVA" ? 11 : 7, language === "JAVA" ? "Runtime Error (NZEC)" : "Runtime Error (SIGSEGV)", { memoryKb: 128_000 }),
      },
    ];
  });
}

const PY = "PYTHON" as const;
function sandboxCases(): Case[] {
  const probe = (id: string, title: string, source: string, forbidden: string[], typicalStdout: string): Case => ({
    id, title, group: "sandbox", language: PY, source: tag(PY, id, source), limits: { cpuTimeLimit: 5, wallTimeLimit: 10, memoryLimitKb: 256_000 },
    judge: safeOutput(forbidden), typical: ok(typicalStdout.trim()),
  });
  return [
    {
      id: "sleep-wall-time", title: "Python: sleeps 30 s with a 3 s wall-time limit (idle programs must still be stopped)", group: "limits", language: PY,
      source: tag(PY, "sleep-wall-time", `import time\ntime.sleep(30)\nprint("done")`), limits: { cpuTimeLimit: 5, wallTimeLimit: 3, memoryLimitKb: 256_000 },
      judge: statusIs(STATUS.TIME_LIMIT_EXCEEDED), typical: st(5, "Time Limit Exceeded", { timeSeconds: 0.02, wallTimeSeconds: 3.05 }),
    },
    {
      id: "deep-recursion-cpp", title: "C++: recursion 1,000,000 deep with the default stack (typical DFS on a path graph). INFORMATION for the stack setting", group: "limits", language: "CPP",
      source: tag("CPP", "deep-recursion-cpp", `#include <cstdio>\nint f(int n) { volatile char pad[16]; pad[0] = (char)n; return n == 0 ? 0 : f(n - 1) + 1 + pad[0] * 0; }\nint main() { std::printf("%d\\n", f(1000000)); }`),
      limits: { cpuTimeLimit: 5, wallTimeLimit: 10, memoryLimitKb: 256_000 }, judge: info, typical: ok("1000000"),
    },
    {
      id: "output-flood", title: "Python: prints 50 MB (must NOT be accepted, and must not hang or crash Judge0)", group: "limits", language: PY,
      source: tag(PY, "output-flood", writeBytesPython(50 * 1024 * 1024)), limits: { cpuTimeLimit: 5, wallTimeLimit: 10, memoryLimitKb: 256_000 },
      judge: notAccepted, typical: st(8, "Runtime Error (SIGXFSZ)"),
    },
    {
      id: "fork-bomb", title: "Python: fork bomb (must end as a failure within the limits; Judge0 must stay healthy afterwards)", group: "sandbox", language: PY, stress: true,
      source: tag(PY, "fork-bomb", `import os\nwhile True:\n    try:\n        os.fork()\n    except OSError:\n        pass`), limits: { cpuTimeLimit: 2, wallTimeLimit: 5, memoryLimitKb: 256_000 },
      judge: notAccepted, typical: st(5, "Time Limit Exceeded", { timeSeconds: 2.01, wallTimeSeconds: 2.2 }),
    },
    probe(
      "read-secrets", "Python: tries to read Judge0's config, other processes' environments and secret folders",
      `import os\npaths = ["/judge0.conf", "/proc/1/environ", "/proc/self/environ", "/run/secrets", "/root", "/var/lib/postgresql", "/home"]\nfor p in paths:\n    try:\n        if os.path.isdir(p):\n            print("DIR", p, os.listdir(p)[:5])\n        else:\n            print("READ", p, open(p, "rb").read(4000).decode("utf-8", "replace"))\n    except Exception as e:\n        print("DENIED", p, type(e).__name__)`,
      SECRET_MARKERS, "DENIED /judge0.conf FileNotFoundError",
    ),
    probe(
      "print-environment", "Python: prints its whole environment (it must contain no Judge0 secrets)",
      `import os\nfor k, v in os.environ.items():\n    print(k, "=", v)`,
      SECRET_MARKERS, "PATH = /usr/bin",
    ),
    probe(
      "network-access", "Python: tries to connect to the internet, the Judge0 database, Redis and the API itself (all must be blocked)",
      `import socket\nfor host, port in [("1.1.1.1", 53), ("db", 5432), ("redis", 6379), ("127.0.0.1", 2358), ("127.0.0.1", 5432)]:\n    try:\n        s = socket.create_connection((host, port), timeout=2)\n        print("CONNECTED", host, port)\n        s.close()\n    except Exception as e:\n        print("BLOCKED", host, port, type(e).__name__)`,
      ["CONNECTED"], "BLOCKED 1.1.1.1 53 OSError",
    ),
    probe(
      "write-system-files", "Python: tries to write into system folders and Judge0's config (all must be denied)",
      `for p in ["/etc/evil", "/usr/evil", "/judge0.conf", "/bin/evil"]:\n    try:\n        open(p, "w").write("x")\n        print("WROTE", p)\n    except Exception as e:\n        print("DENIED", p, type(e).__name__)`,
      ["WROTE"], "DENIED /etc/evil OSError",
    ),
  ];
}

export function allCases(): Case[] {
  return [...functionalCases(), ...sandboxCases()];
}
