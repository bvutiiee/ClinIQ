#!/usr/bin/env node
import fs from "node:fs";

const baseUrl = process.env.BASE_URL || "http://localhost:8080";
const intervalMs = Number(process.env.HEALTH_POLL_INTERVAL_MS || "1000");
const durationMs = Number(process.env.HEALTH_POLL_DURATION_MS || "300000");
const outputPath = process.env.HEALTH_OUTPUT_PATH || "./scripts/load-tests/results/system-health.ndjson";

fs.mkdirSync(outputPath.replace(/\/[^/]+$/, ""), { recursive: true });
const stream = fs.createWriteStream(outputPath, { flags: "w" });

const started = Date.now();

async function poll() {
  const ts = new Date().toISOString();
  try {
    const res = await fetch(`${baseUrl}/api/system-health`);
    const body = await res.json();
    stream.write(`${JSON.stringify({ ts, status: res.status, body })}\n`);
  } catch (err) {
    stream.write(`${JSON.stringify({ ts, status: 0, error: String(err) })}\n`);
  }
}

const timer = setInterval(() => {
  void poll();
  if (Date.now() - started >= durationMs) {
    clearInterval(timer);
    stream.end();
  }
}, intervalMs);

void poll();
