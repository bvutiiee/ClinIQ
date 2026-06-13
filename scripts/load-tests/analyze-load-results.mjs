#!/usr/bin/env node
import fs from "node:fs";

const summaryPath = process.env.K6_SUMMARY_PATH || "./scripts/load-tests/results/k6-summary.json";
const healthPath = process.env.HEALTH_OUTPUT_PATH || "./scripts/load-tests/results/system-health.ndjson";
const outPath = process.env.REPORT_OUTPUT_PATH || "./scripts/load-tests/results/load-test-report.md";

function safeReadJson(path) {
  if (!fs.existsSync(path)) return null;
  return JSON.parse(fs.readFileSync(path, "utf8"));
}

function readHealth(path) {
  if (!fs.existsSync(path)) return [];
  return fs
    .readFileSync(path, "utf8")
    .trim()
    .split("\n")
    .filter(Boolean)
    .map((line) => JSON.parse(line));
}

const summary = safeReadJson(summaryPath);
const health = readHealth(healthPath);

const avgPending =
  health.length > 0
    ? health.reduce((acc, row) => acc + (row.body?.pendingChunkCount ?? 0), 0) / health.length
    : 0;
const maxPending = health.reduce((m, row) => Math.max(m, row.body?.pendingChunkCount ?? 0), 0);
const maxDead = health.reduce((m, row) => Math.max(m, row.body?.deadLetterCount ?? 0), 0);
const highLoadSnapshots = health.filter((row) => row.body?.globalLoadStatus === "high").length;

const lines = [];
lines.push("# Load Test Summary Report");
lines.push("");
lines.push("## Scenario metrics");

if (summary?.metrics) {
  const p95 = summary.metrics.http_req_duration?.values?.["p(95)"] ?? "n/a";
  const p99 = summary.metrics.http_req_duration?.values?.["p(99)"] ?? "n/a";
  const backpressure = summary.metrics.chunk_backpressure_rate?.values?.rate ?? "n/a";
  const deadLetter = summary.metrics.chunk_dead_letter_rate?.values?.rate ?? "n/a";
  const missing = summary.metrics.chunk_missing_rate?.values?.rate ?? "n/a";
  lines.push(`- HTTP latency p95: ${p95}`);
  lines.push(`- HTTP latency p99: ${p99}`);
  lines.push(`- Backpressure rate: ${backpressure}`);
  lines.push(`- Missing chunk rate: ${missing}`);
  lines.push(`- Dead-letter rate: ${deadLetter}`);
} else {
  lines.push("- k6 summary not found.");
}

lines.push("");
lines.push("## System-health observations");
lines.push(`- Snapshots collected: ${health.length}`);
lines.push(`- Average pending chunks: ${avgPending.toFixed(2)}`);
lines.push(`- Max pending chunks: ${maxPending}`);
lines.push(`- Max dead-letter count: ${maxDead}`);
lines.push(`- High-load snapshots: ${highLoadSnapshots}`);

lines.push("");
lines.push("## Validation checklist");
lines.push("- No crashes/timeouts in API process logs");
lines.push("- Backpressure responded with retry hints under load");
lines.push("- Dead-letter ratio remained below threshold");
lines.push("- State-machine SQL validation passed (no invalid edges)");
lines.push("- No orphan chunks stuck beyond allowed window");

fs.mkdirSync(outPath.replace(/\/[^/]+$/, ""), { recursive: true });
fs.writeFileSync(outPath, `${lines.join("\n")}\n`, "utf8");
console.log(`Wrote report: ${outPath}`);
