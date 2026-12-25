import type { ApiCheck, BatchResult, BurstResult, CaseOutcome, ContentionResult, LatencyRow, SizeRow } from "./experiments.js";

export interface PocData {
  startedAt: string;
  baseUrl: string;
  about: unknown;
  config: unknown;
  languages: { chosen: Record<string, string | undefined>; all: { id: number; name: string }[] };
  api: ApiCheck[];
  cases: CaseOutcome[];
  latency?: LatencyRow[] | undefined;
  batch?: BatchResult | undefined;
  burst?: BurstResult | undefined;
  largeInput?: SizeRow[] | undefined;
  largeOutput?: SizeRow[] | undefined;
  contention?: ContentionResult | undefined;
  healthyAfterStress?: boolean | undefined;
}

const cell = (text: string | number | undefined) => String(text ?? "").replace(/\|/g, "\\|").replace(/\n/g, " ");
const table = (headers: string[], rows: (string | number | undefined)[][]) =>
  [`| ${headers.join(" | ")} |`, `| ${headers.map(() => "---").join(" | ")} |`, ...rows.map((row) => `| ${row.map(cell).join(" | ")} |`)].join("\n");
const icon = (v: "PASS" | "FAIL" | "INFO") => (v === "PASS" ? "PASS" : v === "FAIL" ? "**FAIL**" : "info");

export function countVerdicts(data: PocData) {
  const all = [...data.cases.map((c) => c.verdict.verdict), ...data.api.map((c) => c.verdict.verdict)];
  return { pass: all.filter((v) => v === "PASS").length, fail: all.filter((v) => v === "FAIL").length, info: all.filter((v) => v === "INFO").length };
}

/** The short list the project owner needs to bring back to the design discussion. */
export function findings(data: PocData): string[] {
  const lines: string[] = [];
  lines.push(`Languages chosen: ${Object.entries(data.languages.chosen).map(([k, v]) => `${k} = ${v ?? "NOT INSTALLED"}`).join("; ")}`);
  const failures = [...data.cases.filter((c) => c.verdict.verdict === "FAIL").map((c) => `case ${c.caseId}`), ...data.api.filter((c) => c.verdict.verdict === "FAIL").map((c) => `check "${c.name}"`)];
  lines.push(failures.length === 0 ? "No test failed." : `FAILED: ${failures.join("; ")}`);
  if (data.healthyAfterStress === false) lines.push("**Judge0 did NOT answer after the stress cases (fork bomb / output flood). It may need a restart.**");
  const compileMem = data.cases.filter((c) => c.caseId.startsWith("mle-")).map((c) => `${c.language}: ${c.verdict.note.replace(/^NOT accepted, reported as: /, "").slice(0, 70)}`);
  if (compileMem.length > 0) lines.push(`How memory overuse is reported (there is no MLE status): ${compileMem.join(" | ")}`);
  if (data.batch) lines.push(`Batch: ${data.batch.maxAccepted} accepted in one request; over the limit: ${data.batch.overLimitOutcome}`);
  if (data.burst) lines.push(`Burst of ${data.burst.sent}: ${data.burst.accepted} accepted, ${data.burst.rejected} rejected (${JSON.stringify(data.burst.rejectedStatuses)}); ${data.burst.finished} finished in ${data.burst.seconds}s = ${data.burst.throughputPerSecond} runs/s`);
  if (data.largeInput) lines.push(`Largest stdin that worked: ${[...data.largeInput].filter((r) => r.outcome === "OK").map((r) => r.sizeMb).pop() ?? "none"} MB`);
  if (data.largeOutput) lines.push(`Largest stdout that worked: ${[...data.largeOutput].filter((r) => r.outcome === "OK").map((r) => r.sizeMb).pop() ?? "none"} MB`);
  if (data.contention) lines.push(`Parallel-load timing inflation x${data.contention.wallInflation}: ${data.contention.advice}`);
  return lines;
}

export function renderReport(data: PocData): string {
  const counts = countVerdicts(data);
  const out: string[] = [];
  out.push(`# Judge0 proof-of-concept report`, "", `- Date: ${data.startedAt}`, `- Judge0 URL: ${data.baseUrl}`, `- Result: **${counts.pass} passed, ${counts.fail} failed**, ${counts.info} informational`, "");
  out.push(`## Summary (paste this part back)`, "", ...findings(data).map((line) => `- ${line}`), "");

  out.push(`## Configuration checks`, "", table(["Check", "Result", "Detail"], data.api.map((c) => [c.name, icon(c.verdict.verdict), c.verdict.note])), "");

  for (const [group, title] of [["functional", "Correctness per language"], ["limits", "Limits"], ["sandbox", "Sandbox safety"]] as const) {
    const rows = data.cases.filter((c) => c.group === group);
    if (rows.length === 0) continue;
    out.push(`## ${title}`, "", table(["Case", "Language", "Result", "Detail"], rows.map((c) => [c.title, c.language, icon(c.verdict.verdict), c.verdict.note])), "");
  }

  if (data.latency) out.push(`## Latency of a trivial program (one at a time)`, "", table(["Language", "Runs", "Median ms", "p95 ms", "Min ms", "Judge0 CPU time (s)", "Failures"], data.latency.map((r) => [r.language, r.runs, r.medianMs, r.p95Ms, r.minMs, r.medianJudgeTimeS, r.failures])), "", "The gap between C++/Java and Python is mostly compile time. Judge0 compiles again for EVERY submission, so judging one test case per submission pays it every time.", "");
  if (data.batch) out.push(`## Batch endpoint`, "", `- Created in one request: ${data.batch.maxAccepted}`, `- Over the limit (21): ${data.batch.overLimitOutcome}`, "");
  if (data.burst) {
    const b = data.burst;
    out.push(`## Burst (everything sent at the same moment)`, "", table(["Sent", "Accepted", "Rejected", "Rejection codes", "Finished", "Failed or stuck", "Seconds", "Runs per second"], [[b.sent, b.accepted, b.rejected, JSON.stringify(b.rejectedStatuses), b.finished, b.stuckOrFailed, b.seconds, b.throughputPerSecond]]), "", b.sampleRejection ? `Sample rejection: ${b.sampleRejection}` : "No submission was rejected.", "");
  }
  if (data.largeInput) out.push(`## Large stdin (the bytes are sent to Judge0 on EVERY run)`, "", table(["MB", "Outcome", "Request ms", "Total ms", "Detail"], data.largeInput.map((r) => [r.sizeMb, r.outcome, r.httpMs, r.totalMs, r.detail])), "");
  if (data.largeOutput) out.push(`## Large stdout`, "", table(["MB", "Outcome", "Total ms", "Detail"], data.largeOutput.map((r) => [r.sizeMb, r.outcome, r.totalMs, r.detail])), "");
  if (data.contention) {
    const c = data.contention;
    out.push(`## CPU contention (${c.parallel} copies of a 0.4 s program at once)`, "", table(["Alone: wall s", "Alone: CPU s", "Parallel: median wall s", "Parallel: p95 wall s", "Parallel: median CPU s", "Wall inflation"], [[c.baselineWallS, c.baselineCpuS, c.burstWallMedianS, c.burstWallP95S, c.burstCpuMedianS, `x${c.wallInflation}`]]), "", c.advice, "");
  }

  out.push(`## Languages installed`, "", table(["Id", "Name"], data.languages.all.map((l) => [l.id, l.name])), "");
  out.push(`## Raw Judge0 info`, "", "```json", JSON.stringify({ about: data.about, config: data.config }, null, 2), "```", "");
  return out.join("\n");
}
