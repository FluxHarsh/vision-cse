/**
 * Lightweight in-process Prometheus-format metrics registry (Task 16).
 * No extra dependency required; scraped from GET /api/v1/arena/metrics (protected by METRICS_TOKEN or DEVELOPER role).
 */
const counters = new Map<string, number>();

export function incCounter(name: string, by = 1): void {
  counters.set(name, (counters.get(name) ?? 0) + by);
}

export function getCounter(name: string): number {
  return counters.get(name) ?? 0;
}

export function renderPrometheusMetrics(gauges: Record<string, number>): string {
  const lines: string[] = [];
  for (const [name, value] of counters) {
    lines.push(`# TYPE ${name} counter`);
    lines.push(`${name} ${value}`);
  }
  for (const [name, value] of Object.entries(gauges)) {
    lines.push(`# TYPE ${name} gauge`);
    lines.push(`${name} ${value}`);
  }
  return `${lines.join("\n")}\n`;
}
