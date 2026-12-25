import { afterEach, describe, expect, it } from "vitest";
import { startFakeJudge0, type FakeJudge0Options } from "../../test/fakeJudge0.js";
import { createJudge0Client, Judge0Error, STATUS } from "./client.js";
import { allCases, LANGUAGE_KEYS } from "./cases.js";
import { pickLanguages } from "./experiments.js";
import { DEFAULT_OPTIONS, runPoc, type PocOptions } from "./poc.js";
import { countVerdicts, findings } from "./report.js";

const TOKEN = "test-token";
let closers: (() => Promise<void>)[] = [];
afterEach(async () => {
  await Promise.all(closers.map((close) => close()));
  closers = [];
});

async function setup(options: FakeJudge0Options = {}, clientToken: string | undefined = options.authToken) {
  const fake = await startFakeJudge0(options);
  closers.push(fake.close);
  const client = createJudge0Client({ baseUrl: fake.url, authHeader: "X-Auth-Token", authToken: clientToken });
  return { fake, client };
}

const FAST: PocOptions = { ...DEFAULT_OPTIONS, latencyRuns: 2, burst: 30, inputSizesMb: [0.01, 0.05], outputSizesMb: [0.01], parallel: 4 };

describe("the proof-of-concept harness against a well-behaved server", () => {
  it("every case passes, and the report contains every section", async () => {
    const { client } = await setup({ authToken: TOKEN, processingMs: 10 });
    const { data, markdown } = await runPoc(client, FAST);

    const failed = [...data.cases.filter((c) => c.verdict.verdict === "FAIL"), ...data.api.filter((c) => c.verdict.verdict === "FAIL")];
    expect(failed).toEqual([]);
    expect(data.cases).toHaveLength(allCases().length);
    expect(countVerdicts(data).fail).toBe(0);
    expect(data.healthyAfterStress).toBe(true);

    for (const heading of ["# Judge0 proof-of-concept report", "## Summary", "## Configuration checks", "## Correctness per language", "## Limits", "## Sandbox safety", "## Latency", "## Batch endpoint", "## Burst", "## Large stdin", "## Large stdout", "## CPU contention", "## Languages installed"]) {
      expect(markdown, heading).toContain(heading);
    }
    expect(data.batch?.maxAccepted).toBe(20);
    expect(data.batch?.overLimitOutcome).toContain("422");
    expect(data.largeInput?.every((row) => row.outcome === "OK")).toBe(true);
    expect(data.largeOutput?.[0]?.outcome).toBe("OK");
    expect(data.burst).toMatchObject({ accepted: 30, rejected: 0, finished: 30 });
  }, 90_000);

  it("chooses the newest installed version of each language", async () => {
    const { client } = await setup();
    const { chosen } = await pickLanguages(client);
    expect(chosen.CPP?.name).toBe("C++ (GCC 9.2.0)"); // not GCC 7.4.0
    expect(chosen.PYTHON?.name).toBe("Python (3.8.1)"); // never Python 2
    expect(LANGUAGE_KEYS.every((key) => chosen[key])).toBe(true);
  });

  it("the stress cases can be skipped", async () => {
    const { client } = await setup();
    const { data } = await runPoc(client, { ...FAST, quick: true, skipStress: true, latencyRuns: 1 });
    expect(data.cases.find((c) => c.caseId === "fork-bomb")?.verdict.note).toContain("skipped");
    expect(data.burst).toBeUndefined();
  }, 60_000);
});

describe("the harness notices a server that is misconfigured or insecure", () => {
  const only = ["read-secrets", "print-environment", "network-access", "hello-PYTHON"];

  it("flags secrets that programs can read", async () => {
    const { client } = await setup({ authToken: TOKEN, leakSecrets: true });
    const { data } = await runPoc(client, { ...FAST, only });
    const verdict = (id: string) => data.cases.find((c) => c.caseId === id)?.verdict;
    expect(verdict("read-secrets")?.verdict).toBe("FAIL");
    expect(verdict("read-secrets")?.note).toContain("REDIS_PASSWORD");
    expect(verdict("print-environment")?.verdict).toBe("FAIL");
    expect(verdict("network-access")?.verdict).toBe("PASS");
    expect(verdict("hello-PYTHON")?.verdict).toBe("PASS");
  });

  it("flags programs that can reach the network, and clients that may switch the network on", async () => {
    const { client } = await setup({ authToken: TOKEN, allowNetwork: true, allowNetworkFlag: true });
    const { data } = await runPoc(client, { ...FAST, only });
    expect(data.cases.find((c) => c.caseId === "network-access")?.verdict.verdict).toBe("FAIL");
    const flagged = data.api.filter((c) => c.verdict.verdict === "FAIL").map((c) => c.name);
    expect(flagged.some((name) => name.includes("cannot enable network"))).toBe(true);
  });

  it("flags a memory ceiling lower than the limits our problem editor allows", async () => {
    const { client } = await setup({ authToken: TOKEN, maxMemoryKb: 512_000 });
    const { data } = await runPoc(client, { ...FAST, only: ["hello-PYTHON"] });
    const check = data.api.find((c) => c.name.includes("maximum problem limits"));
    expect(check?.verdict.verdict).toBe("FAIL");
    expect(check?.verdict.note).toContain("MAX_MEMORY_LIMIT");
  });

  it("flags an API that answers anonymous callers, and a missing token on the harness side", async () => {
    const open = await setup({}, TOKEN); // server has no auth, but we claim to expect it
    const { data } = await runPoc(open.client, { ...FAST, only: ["hello-PYTHON"] });
    expect(data.api.find((c) => c.name.includes("without the auth token"))?.verdict.verdict).toBe("FAIL");

    const noToken = await setup({ authToken: TOKEN }, undefined);
    const second = await runPoc(noToken.client, { ...FAST, expectsAuth: false, only: ["hello-PYTHON"] });
    expect(second.data.api.find((c) => c.name.includes("without the auth token"))?.verdict.note).toContain("no JUDGE0_AUTH_TOKEN");
  });

  it("a protected server refuses anonymous requests and the harness confirms it", async () => {
    const { client } = await setup({ authToken: TOKEN });
    const { data } = await runPoc(client, { ...FAST, only: ["hello-PYTHON"] });
    expect(data.api.find((c) => c.name.includes("without the auth token"))?.verdict.verdict).toBe("PASS");
  });
});

describe("measurements", () => {
  it("detects the queue limit under a burst (503 once the queue is full)", async () => {
    const { client, fake } = await setup({ authToken: TOKEN, maxQueue: 10, processingMs: 120 });
    const { data } = await runPoc(client, { ...FAST, burst: 40, quick: false, inputSizesMb: [0.01], outputSizesMb: [0.01] });
    expect(data.burst?.rejected).toBeGreaterThan(0);
    expect(data.burst?.rejectedStatuses["503"]).toBe(data.burst?.rejected);
    expect(data.burst?.accepted).toBeGreaterThanOrEqual(10);
    expect(data.burst?.finished).toBe(data.burst?.accepted);
    expect(fake.stats.rejectedQueueFull).toBeGreaterThan(0);
    expect(findings(data).join("\n")).toContain("rejected");
  }, 90_000);

  it("reports CPU contention when parallel runs are much slower than a run alone", async () => {
    const { client } = await setup({ authToken: TOKEN, slowWhenBusy: true, processingMs: 100 });
    const { data } = await runPoc(client, { ...FAST, parallel: 8, inputSizesMb: [0.01], outputSizesMb: [0.01] });
    expect(data.contention?.baselineWallS).toBeGreaterThan(0);
    expect(Number.isFinite(data.contention?.wallInflation)).toBe(true);
    expect(data.contention?.wallInflation).toBeGreaterThan(1.3);
    expect(data.contention?.advice).toContain("Lower COUNT");
  }, 90_000);

  it("reports a stable machine when timings do not inflate", async () => {
    const { client } = await setup({ authToken: TOKEN });
    const { data } = await runPoc(client, { ...FAST, inputSizesMb: [0.01], outputSizesMb: [0.01] });
    expect(data.contention?.wallInflation).toBeCloseTo(1, 1);
    expect(data.contention?.advice).toContain("stable");
  }, 90_000);
});

describe("the client", () => {
  it("decodes results, including base64 with line breaks, and maps API errors", async () => {
    const { client } = await setup({ authToken: TOKEN });
    const languages = await client.languages();
    const python = languages.find((l) => l.name.startsWith("Python (3"));
    const result = await client.run({ sourceCode: "# case:hello-PYTHON\nprint(1)", languageId: python?.id ?? 0, stdin: "40 2\n" });
    expect(result.statusId).toBe(STATUS.ACCEPTED);
    expect(result.stdout?.trim()).toBe("42");
    expect(result.timeSeconds).toBeCloseTo(0.01);
    expect(result.memoryKb).toBe(3200);

    const rejected = await client.tryCreate({ sourceCode: "print(1)", languageId: python?.id ?? 0, enableNetwork: true });
    expect(rejected.httpStatus).toBe(422);
    await expect(client.get("does-not-exist")).rejects.toBeInstanceOf(Judge0Error);
  });
});
