import http from "k6/http";
import { check, sleep } from "k6";
import { Counter, Rate, Trend } from "k6/metrics";

const BASE_URL = __ENV.BASE_URL || "http://localhost:8080";
const SCENARIO = __ENV.SCENARIO || "normal";
const CHUNK_INTERVAL_SEC = Number(__ENV.CHUNK_INTERVAL_SEC || "5");

const chunkRetryAfterRate = new Rate("chunk_retry_after_rate");
const chunkMissingRate = new Rate("chunk_missing_rate");
const deadLetterRate = new Rate("chunk_dead_letter_rate");
const backpressureRate = new Rate("chunk_backpressure_rate");
const requestLatency = new Trend("chunk_request_latency_ms");
const systemHealthLatency = new Trend("system_health_latency_ms");
const scenarioErrors = new Counter("scenario_errors_total");

const fakeAudio = "ZmFrZV9hdWRpb19jaHVuaw==";

const scenarios = {
  normal: {
    executor: "constant-vus",
    vus: 8,
    duration: "4m",
  },
  high: {
    executor: "ramping-vus",
    startVUs: 20,
    stages: [
      { duration: "2m", target: 50 },
      { duration: "3m", target: 100 },
      { duration: "1m", target: 20 },
    ],
  },
  burst: {
    executor: "ramping-arrival-rate",
    startRate: 10,
    timeUnit: "1s",
    preAllocatedVUs: 80,
    maxVUs: 180,
    stages: [
      { duration: "1m", target: 15 },
      { duration: "45s", target: 120 },
      { duration: "2m", target: 25 },
    ],
  },
  failure: {
    executor: "constant-vus",
    vus: 30,
    duration: "4m",
  },
};

if (!scenarios[SCENARIO]) {
  throw new Error(`Unknown SCENARIO=${SCENARIO}. Use one of: ${Object.keys(scenarios).join(", ")}`);
}

export const options = {
  scenarios: {
    [SCENARIO]: scenarios[SCENARIO],
  },
  thresholds: {
    http_req_duration: ["p(95)<2500", "p(99)<4500"],
    chunk_backpressure_rate: ["rate<0.25"],
    chunk_dead_letter_rate: ["rate<0.02"],
    scenario_errors_total: ["count<500"],
  },
};

function createConsultation() {
  const payload = JSON.stringify({
    patientName: `LoadTest-${__VU}-${Date.now()}`,
    patientId: `LT-${__VU}-${Date.now()}`,
  });
  const res = http.post(`${BASE_URL}/api/consultations`, payload, {
    headers: { "Content-Type": "application/json" },
    tags: { endpoint: "create_consultation" },
  });
  check(res, { "created consultation": (r) => r.status === 201 });
  if (res.status !== 201) {
    scenarioErrors.add(1);
    return null;
  }
  return res.json("id");
}

function sendChunk(consultationId, chunkSequenceId, retryAttempt, startMs, endMs) {
  const body = JSON.stringify({
    audioBase64: fakeAudio,
    chunkStartMs: startMs,
    chunkEndMs: endMs,
    recordingStartMs: startMs - 5000,
    chunkSequenceId,
    retryAttempt,
  });
  const res = http.post(`${BASE_URL}/api/consultations/${consultationId}/audio-chunk`, body, {
    headers: { "Content-Type": "application/json" },
    tags: { endpoint: "audio_chunk", scenario: SCENARIO },
  });

  requestLatency.add(res.timings.duration);
  const parsed = res.status === 200 ? res.json() : {};
  const overloaded = parsed?.overloaded === true;
  const missingChunks = parsed?.missingChunks === true;
  const deadLettered = parsed?.deadLettered === true;
  const retryAfterMs = Number(parsed?.retryAfterMs || 0);
  const retryAfterHeader = Number(res.headers["Retry-After"] || 0);

  backpressureRate.add(overloaded);
  chunkMissingRate.add(missingChunks);
  deadLetterRate.add(deadLettered);
  chunkRetryAfterRate.add(retryAfterMs > 0);
  chunkRetryAfterRate.add(retryAfterHeader > 0);

  if (res.status !== 200) scenarioErrors.add(1);
  return { res, parsed };
}

function emitTranscript(consultationId, seq, nowMs) {
  const body = JSON.stringify({
    speaker: seq % 2 === 0 ? "Doctor" : "Patient",
    text: `load-test transcript ${seq}`,
    timestamp: new Date(nowMs).toISOString(),
    deepgramStartSec: seq * 5,
    deepgramEndSec: seq * 5 + 4.9,
    deepgramConfidence: 0.8,
    recordingStartMs: nowMs - seq * 5000,
  });
  const res = http.post(`${BASE_URL}/api/consultations/${consultationId}/transcript`, body, {
    headers: { "Content-Type": "application/json" },
    tags: { endpoint: "transcript", scenario: SCENARIO },
  });
  if (res.status >= 400) scenarioErrors.add(1);
}

function sampleSystemHealth() {
  const res = http.get(`${BASE_URL}/api/system-health`, { tags: { endpoint: "system_health" } });
  systemHealthLatency.add(res.timings.duration);
  if (res.status !== 200) scenarioErrors.add(1);
}

export default function () {
  const consultationId = createConsultation();
  if (!consultationId) return;

  const loops = SCENARIO === "high" ? 12 : 8;
  let seq = 0;

  for (let i = 0; i < loops; i++) {
    const now = Date.now();
    const startMs = now;
    const endMs = now + 5000;

    if (SCENARIO === "failure") {
      // Out-of-order and duplicate sequence IDs + dropped sequence windows.
      if (i % 4 === 0) {
        sendChunk(consultationId, seq + 1, 0, startMs, endMs); // out-of-order
        sendChunk(consultationId, seq + 1, 1, startMs, endMs); // duplicate retry
        seq += 2; // skip one to force missing chunk range
      } else {
        sendChunk(consultationId, seq, i % 3, startMs, endMs);
        seq += 1;
      }
      if (i % 3 === 0) sleep(1.5); // delayed chunks
    } else if (SCENARIO === "burst") {
      // Simulate jitter recovery burst.
      for (let b = 0; b < 3; b++) {
        sendChunk(consultationId, seq, b === 0 ? 0 : 1, startMs + b * 50, endMs + b * 50);
        seq += 1;
      }
    } else {
      sendChunk(consultationId, seq, 0, startMs, endMs);
      seq += 1;
    }

    if (i % 2 === 0) emitTranscript(consultationId, i, now);
    if (i % 3 === 0) sampleSystemHealth();
    sleep(CHUNK_INTERVAL_SEC / 5);
  }
}
