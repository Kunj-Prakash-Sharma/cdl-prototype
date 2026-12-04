// Prints where the e2e time went, from e2e-results/results.json (written by the Playwright JSON reporter):
// total time, the slowest tests, and every test that needed a retry (a flaky test). In CI it also goes to the job summary.
import { appendFileSync, readFileSync } from "node:fs";

const file = process.argv[2] ?? "e2e-results/results.json";
const report = JSON.parse(readFileSync(file, "utf8"));
const rows = [];
const walk = (suite, titles = []) => {
  const path = suite.title && !suite.file ? [...titles, suite.title] : titles;
  for (const spec of suite.specs ?? []) {
    for (const t of spec.tests) {
      const ms = t.results.reduce((sum, r) => sum + r.duration, 0);
      rows.push({
        name: `${suite.file ?? ""} › ${[...path, spec.title].join(" › ")} [${t.projectName}]`,
        ms,
        attempts: t.results.length,
        status: t.status,
      });
    }
  }
  for (const child of suite.suites ?? []) walk(child, path);
};
for (const s of report.suites) walk(s);

const sec = (ms) => `${(ms / 1000).toFixed(1)}s`;
const sumMs = rows.reduce((a, r) => a + r.ms, 0);
const lines = [
  `## E2E timing`,
  `Wall clock: ${sec(report.stats.duration)} · tests: ${rows.length} · summed test time: ${sec(sumMs)} · ` +
    `flaky: ${report.stats.flaky} · failed: ${report.stats.unexpected} · skipped: ${report.stats.skipped}`,
  ``,
  `### Slowest 15`,
  ...[...rows]
    .sort((a, b) => b.ms - a.ms)
    .slice(0, 15)
    .map((r) => `- ${sec(r.ms)} ${r.name}`),
  ``,
  `### Retried (flaky or failed)`,
  ...(rows.filter((r) => r.attempts > 1).map((r) => `- ${r.attempts} attempts, ${r.status}: ${r.name}`) || []),
];
if (!rows.some((r) => r.attempts > 1)) lines.push("- none");
const text = lines.join("\n");
console.log(text);
if (process.env.GITHUB_STEP_SUMMARY) appendFileSync(process.env.GITHUB_STEP_SUMMARY, text + "\n");
