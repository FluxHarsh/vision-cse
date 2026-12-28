import { createServer, type IncomingMessage, type Server, type ServerResponse } from "node:http";
import type { AddressInfo } from "node:net";
import { allCases } from "../scripts/judge0-poc/cases.js";
import type { JudgeResult } from "../scripts/judge0-poc/client.js";

/**
 * A tiny pretend Judge0 for testing the proof-of-concept HARNESS (not Judge0 itself). It cannot run
 * programs: it recognises each test program by the `case:<id>` comment on its first line and answers with
 * what a correct, safe Judge0 would answer. The options switch on misbehaviour, so tests can check that the
 * harness notices an insecure or misconfigured server.
 */
export interface FakeJudge0Options {
  authToken?: string;
  maxQueue?: number; // submissions allowed to wait at once; more are answered 503 (like MAX_QUEUE_SIZE)
  maxBatch?: number;
  processingMs?: number;
  maxMemoryKb?: number; // MAX_MEMORY_LIMIT
  leakSecrets?: boolean; // submissions can read Judge0's config / environment
  allowNetwork?: boolean; // submissions can reach the network
  allowNetworkFlag?: boolean; // clients may send enable_network=true
  slowWhenBusy?: boolean; // CPU contention: wall time grows with the number of running submissions
}

interface Stored {
  result: Partial<JudgeResult>;
  finishAt: number;
}

const b64 = (text: string | null | undefined) => (text === null || text === undefined ? null : Buffer.from(text, "utf8").toString("base64"));
const LANGUAGES = [
  // Deliberately listed OLDEST first (and Python 2 before Python 3): choosing "the first match" must give the wrong answer.
  { id: 50, name: "C (GCC 9.2.0)" },
  { id: 52, name: "C++ (GCC 7.4.0)" },
  { id: 54, name: "C++ (GCC 9.2.0)" },
  { id: 62, name: "Java (OpenJDK 13.0.1)" },
  { id: 70, name: "Python (2.7.17)" },
  { id: 71, name: "Python (3.8.1)" },
  { id: 63, name: "JavaScript (Node.js 12.14.0)" },
];

export async function startFakeJudge0(options: FakeJudge0Options = {}) {
  const maxQueue = options.maxQueue ?? 100;
  const maxBatch = options.maxBatch ?? 20;
  const processingMs = options.processingMs ?? 15;
  const store = new Map<string, Stored>();
  let counter = 0;
  const stats = { created: 0, rejectedQueueFull: 0 };

  const pending = () => [...store.values()].filter((s) => Date.now() < s.finishAt).length;

  function resolveResult(body: Record<string, unknown>): Partial<JudgeResult> {
    const source = Buffer.from(String(body["source_code"] ?? ""), "base64").toString("utf8");
    const stdin = Buffer.from(String(body["stdin"] ?? ""), "base64").toString("utf8");
    const caseId = /case:([\w-]+)/.exec(source)?.[1] ?? "";
    const known = allCases().find((c) => c.id === caseId);
    if (known) {
      const result = { ...known.typical };
      if (options.leakSecrets && (caseId === "read-secrets" || caseId === "print-environment")) result.stdout = "READ /judge0.conf REDIS_PASSWORD=abc123\nPOSTGRES_PASSWORD=hunter2\n";
      if (options.allowNetwork && caseId === "network-access") result.stdout = "CONNECTED 1.1.1.1 53\nBLOCKED db 5432 OSError\n";
      return result;
    }
    if (caseId === "burn") {
      const running = options.slowWhenBusy ? Math.max(1, Math.min(pending() + 1, 8)) : 1; // this run plus the ones already waiting
      return { statusId: 3, statusDescription: "Accepted", stdout: "", timeSeconds: 0.4, wallTimeSeconds: 0.42 * running, memoryKb: 1500 };
    }
    if (source.includes("sys.stdin.buffer.read()")) return { statusId: 3, statusDescription: "Accepted", stdout: `${Buffer.byteLength(stdin)}\n`, timeSeconds: 0.05, wallTimeSeconds: 0.08, memoryKb: 20_000 };
    const flood = /"x" \* (\d+)/.exec(source);
    if (flood) {
      const bytes = Number(flood[1]);
      const maxFileKb = Number(body["max_file_size"] ?? 1024);
      return bytes > maxFileKb * 1024
        ? { statusId: 8, statusDescription: "Runtime Error (SIGXFSZ)", stdout: null, timeSeconds: 0.1, wallTimeSeconds: 0.1, memoryKb: 3000 }
        : { statusId: 3, statusDescription: "Accepted", stdout: "x".repeat(bytes), timeSeconds: 0.1, wallTimeSeconds: 0.1, memoryKb: 3000 };
    }
    return { statusId: 3, statusDescription: "Accepted", stdout: "42\n", timeSeconds: 0.01, wallTimeSeconds: 0.03, memoryKb: 3200 }; // hello-style programs
  }

  /** Returns [httpStatus, body]. */
  function createSubmission(body: Record<string, unknown>): [number, unknown] {
    if (body["enable_network"] === true && !options.allowNetworkFlag) return [422, { enable_network: ["network calls are not allowed"] }];
    const memory = Number(body["memory_limit"] ?? 0);
    if (memory > (options.maxMemoryKb ?? 2_000_000)) return [422, { memory_limit: [`should be less than or equal to ${options.maxMemoryKb}`] }];
    if (pending() >= maxQueue) {
      stats.rejectedQueueFull++;
      return [503, { error: "queue is full" }];
    }
    const token = `fake-${(++counter).toString(16).padStart(8, "0")}`;
    store.set(token, { result: resolveResult(body), finishAt: Date.now() + processingMs });
    stats.created++;
    return [201, { token }];
  }

  const view = (token: string) => {
    const entry = store.get(token);
    if (!entry) return null;
    const done = Date.now() >= entry.finishAt;
    const r = done ? entry.result : { statusId: 1, statusDescription: "In Queue" };
    return {
      token,
      status: { id: r.statusId, description: r.statusDescription },
      stdout: b64(r.stdout),
      stderr: b64(r.stderr),
      compile_output: b64(r.compileOutput),
      message: b64(r.message),
      time: r.timeSeconds === undefined ? null : String(r.timeSeconds),
      wall_time: r.wallTimeSeconds === undefined ? null : String(r.wallTimeSeconds),
      memory: r.memoryKb ?? null,
      exit_code: null,
      exit_signal: null,
    };
  };

  async function readJson(req: IncomingMessage): Promise<Record<string, unknown>> {
    const chunks: Buffer[] = [];
    for await (const chunk of req) chunks.push(chunk as Buffer);
    const text = Buffer.concat(chunks).toString("utf8");
    return text ? (JSON.parse(text) as Record<string, unknown>) : {};
  }

  const send = (res: ServerResponse, status: number, body: unknown) => {
    res.writeHead(status, { "content-type": "application/json" });
    res.end(JSON.stringify(body));
  };

  const server: Server = createServer((req, res) => {
    void (async () => {
      const url = new URL(req.url ?? "/", "http://localhost");
      if (options.authToken && req.headers["x-auth-token"] !== options.authToken) return send(res, 401, { error: "Authentication failed" });

      if (req.method === "GET" && url.pathname === "/about") return send(res, 200, { version: "1.13.1-fake" });
      if (req.method === "GET" && url.pathname === "/config_info")
        return send(res, 200, { allow_enable_network: options.allowNetworkFlag ?? false, enable_network: false, judge0_telemetry_enable: false, max_queue_size: maxQueue, max_submission_batch_size: maxBatch });
      if (req.method === "GET" && url.pathname === "/languages") return send(res, 200, LANGUAGES);

      if (req.method === "POST" && url.pathname === "/submissions") {
        const [status, body] = createSubmission(await readJson(req));
        return send(res, status, body);
      }
      if (req.method === "POST" && url.pathname === "/submissions/batch") {
        const list = ((await readJson(req))["submissions"] ?? []) as Record<string, unknown>[];
        if (list.length > maxBatch) return send(res, 422, { error: `number of submissions in a batch should be less than or equal to ${maxBatch}` });
        return send(res, 201, list.map((item) => { const [s, b] = createSubmission(item); return s === 201 ? b : { error: b }; }));
      }
      if (req.method === "GET" && url.pathname === "/submissions/batch") {
        const tokens = (url.searchParams.get("tokens") ?? "").split(",").filter(Boolean);
        return send(res, 200, { submissions: tokens.map(view) });
      }
      const single = /^\/submissions\/([\w-]+)$/.exec(url.pathname);
      if (req.method === "GET" && single?.[1]) {
        const found = view(single[1]);
        return found ? send(res, 200, found) : send(res, 404, { error: "not found" });
      }
      return send(res, 404, { error: "unknown route" });
    })().catch((error: unknown) => send(res, 500, { error: String(error) }));
  });

  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  const { port } = server.address() as AddressInfo;
  return {
    url: `http://127.0.0.1:${port}`,
    stats,
    close: () => new Promise<void>((resolve) => { server.closeAllConnections(); server.close(() => resolve()); }),
  };
}
