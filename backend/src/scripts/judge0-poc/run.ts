/**
 * Judge0 proof of concept. Run this from your laptop against the Judge0 VM:
 *
 *   JUDGE0_URL=http://10.0.0.5:2358 JUDGE0_AUTH_TOKEN=... npm run judge0:poc
 *
 * Options:  --quick           short run: skip the burst, large-file and contention experiments
 *           --skip-stress     skip the fork bomb
 *           --burst N         submissions sent at once (default 200)
 *           --sizes 1,5,10    stdin sizes in MB (default 1,5,10,25)
 *           --out FILE        report path (default judge0-poc-report.md)
 *           --only a,b        run only test cases whose id contains one of these words
 *
 * WARNING: this runs hostile programs (fork bomb, memory hog, output flood) and floods the
 * queue. Run it ONLY against the dedicated Judge0 VM, never against anything you care about.
 */
import { writeFileSync } from "node:fs";
import { createJudge0Client } from "./client.js";
import { countVerdicts } from "./report.js";
import { DEFAULT_OPTIONS, runPoc } from "./poc.js";

function arg(name: string): string | undefined {
  const index = process.argv.indexOf(name);
  return index >= 0 ? process.argv[index + 1] : undefined;
}
const flag = (name: string) => process.argv.includes(name);

async function main(): Promise<void> {
  const baseUrl = process.env["JUDGE0_URL"];
  if (!baseUrl) {
    console.error("Set JUDGE0_URL (for example http://10.0.0.5:2358) and JUDGE0_AUTH_TOKEN. See backend/infra/judge0/README.md");
    process.exitCode = 1;
    return;
  }
  const authToken = process.env["JUDGE0_AUTH_TOKEN"];
  const client = createJudge0Client({ baseUrl, authHeader: process.env["JUDGE0_AUTH_HEADER"] ?? "X-Auth-Token", authToken });
  const sizes = arg("--sizes")?.split(",").map(Number).filter((n) => n > 0);
  const only = arg("--only")?.split(",").filter(Boolean);

  const { data, markdown } = await runPoc(client, {
    ...DEFAULT_OPTIONS,
    expectsAuth: Boolean(authToken),
    quick: flag("--quick"),
    skipStress: flag("--skip-stress"),
    burst: Number(arg("--burst") ?? DEFAULT_OPTIONS.burst),
    ...(sizes && sizes.length > 0 ? { inputSizesMb: sizes } : {}),
    ...(only ? { only } : {}),
    onProgress: (line) => console.error(`  ${line}`),
  });

  const out = arg("--out") ?? "judge0-poc-report.md";
  writeFileSync(out, markdown);
  const counts = countVerdicts(data);
  console.log(`\nReport written to ${out}: ${counts.pass} passed, ${counts.fail} failed, ${counts.info} informational.`);
  if (counts.fail > 0) process.exitCode = 2;
}

main().catch((error: unknown) => {
  console.error(error instanceof Error ? error.message : error);
  process.exitCode = 1;
});
