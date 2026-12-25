import type { Judge0Client } from "./client.js";
import { apiChecks, batchLimitExperiment, contentionExperiment, largeInputExperiment, largeOutputExperiment, latencyExperiment, pickLanguages, queueBurstExperiment, runCases } from "./experiments.js";
import { renderReport, type PocData } from "./report.js";

export interface PocOptions {
  expectsAuth: boolean;
  quick: boolean;
  skipStress: boolean;
  only?: string[];
  latencyRuns: number;
  burst: number;
  inputSizesMb: number[];
  outputSizesMb: number[];
  parallel: number;
  onProgress?: (line: string) => void;
}

export const DEFAULT_OPTIONS: PocOptions = {
  expectsAuth: true,
  quick: false,
  skipStress: false,
  latencyRuns: 10,
  burst: 200,
  inputSizesMb: [1, 5, 10, 25],
  outputSizesMb: [1, 4, 16],
  parallel: 16,
};

/** Runs every experiment against one Judge0 and returns the data plus the finished markdown report. */
export async function runPoc(client: Judge0Client, options: PocOptions): Promise<{ data: PocData; markdown: string }> {
  const log = options.onProgress ?? (() => undefined);
  log(`checking ${client.baseUrl}`);
  const { chosen, all } = await pickLanguages(client);
  const languages = { chosen: Object.fromEntries(Object.entries(chosen).map(([key, value]) => [key, value?.name])), all };

  log("configuration checks");
  const { checks, config, about } = await apiChecks(client, chosen, options.expectsAuth);

  log("test cases (correctness, limits, sandbox)");
  const cases = await runCases(client, chosen, { skipStress: options.skipStress, ...(options.only ? { only: options.only } : {}), onProgress: log });

  const healthyAfterStress = await client.about().then(() => true, () => false);

  const data: PocData = { startedAt: new Date().toISOString(), baseUrl: client.baseUrl, about, config, languages, api: checks, cases, healthyAfterStress };
  if (options.only) return { data, markdown: renderReport(data) };

  log("latency");
  data.latency = await latencyExperiment(client, chosen, options.quick ? 3 : options.latencyRuns);
  log("batch limit");
  data.batch = await batchLimitExperiment(client, chosen);
  if (!options.quick) {
    log(`burst of ${options.burst}`);
    data.burst = await queueBurstExperiment(client, chosen, options.burst);
    log("large input");
    data.largeInput = await largeInputExperiment(client, chosen, options.inputSizesMb);
    log("large output");
    data.largeOutput = await largeOutputExperiment(client, chosen, options.outputSizesMb);
    log("CPU contention");
    data.contention = await contentionExperiment(client, chosen, options.parallel);
  }
  return { data, markdown: renderReport(data) };
}
