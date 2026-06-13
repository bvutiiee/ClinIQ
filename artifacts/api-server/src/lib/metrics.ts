import { db, systemMetricsCountersTable } from "@workspace/db";
import { sql } from "drizzle-orm";

type CounterName =
  | "missing_chunk_count"
  | "retry_count"
  | "translation_fallback_count"
  | "asr_conflict_count"
  | "total_chunk_count"
  | "missing_chunk_error_count"
  | "translation_failure_count"
  | "asr_conflict_warning_count"
  | "dead_letter_event_count";

const counters: Record<CounterName, number> = {
  missing_chunk_count: 0,
  retry_count: 0,
  translation_fallback_count: 0,
  asr_conflict_count: 0,
  total_chunk_count: 0,
  missing_chunk_error_count: 0,
  translation_failure_count: 0,
  asr_conflict_warning_count: 0,
  dead_letter_event_count: 0,
};

const latencyByOperation: Record<string, number[]> = {};
const MAX_LATENCY_SAMPLES = 2000;
const pendingDeltas: Partial<Record<CounterName, number>> = {};

export function incrementMetric(name: CounterName, value = 1): void {
  counters[name] += value;
  pendingDeltas[name] = (pendingDeltas[name] ?? 0) + value;
}

export function observeLatency(operation: string, elapsedMs: number): void {
  if (!latencyByOperation[operation]) latencyByOperation[operation] = [];
  latencyByOperation[operation].push(elapsedMs);
  if (latencyByOperation[operation].length > MAX_LATENCY_SAMPLES) {
    latencyByOperation[operation].splice(0, latencyByOperation[operation].length - MAX_LATENCY_SAMPLES);
  }
}

function percentile(values: number[], p: number): number {
  if (values.length === 0) return 0;
  const sorted = [...values].sort((a, b) => a - b);
  const idx = Math.min(sorted.length - 1, Math.max(0, Math.ceil((p / 100) * sorted.length) - 1));
  return sorted[idx];
}

export async function flushMetricsToDb(): Promise<void> {
  const keys = Object.keys(pendingDeltas) as CounterName[];
  if (keys.length === 0) return;
  for (const key of keys) {
    const delta = pendingDeltas[key] ?? 0;
    if (delta === 0) continue;
    pendingDeltas[key] = 0;
    await db
      .insert(systemMetricsCountersTable)
      .values({
        metricKey: key,
        metricValue: delta,
        updatedAt: new Date(),
      })
      .onConflictDoUpdate({
        target: [systemMetricsCountersTable.metricKey],
        set: {
          metricValue: sql`${systemMetricsCountersTable.metricValue} + ${delta}`,
          updatedAt: new Date(),
        },
      });
  }
}

export async function getMetricsSnapshot() {
  await flushMetricsToDb();
  const persisted = await db.select().from(systemMetricsCountersTable);
  const persistedCounters = {
    missing_chunk_count: 0,
    retry_count: 0,
    translation_fallback_count: 0,
    asr_conflict_count: 0,
    total_chunk_count: 0,
    missing_chunk_error_count: 0,
    translation_failure_count: 0,
    asr_conflict_warning_count: 0,
    dead_letter_event_count: 0,
  };
  for (const row of persisted) {
    const key = row.metricKey as CounterName;
    if (key in persistedCounters) persistedCounters[key] = row.metricValue;
  }

  const missingRate =
    persistedCounters.total_chunk_count > 0
      ? persistedCounters.missing_chunk_count / persistedCounters.total_chunk_count
      : 0;
  const retryRate =
    persistedCounters.total_chunk_count > 0 ? persistedCounters.retry_count / persistedCounters.total_chunk_count : 0;

  const latency = Object.entries(latencyByOperation).reduce<Record<string, { p95: number; p99: number; count: number; avg: number }>>(
    (acc, [operation, values]) => {
      const total = values.reduce((sum, v) => sum + v, 0);
      acc[operation] = {
        p95: percentile(values, 95),
        p99: percentile(values, 99),
        count: values.length,
        avg: values.length > 0 ? total / values.length : 0,
      };
      return acc;
    },
    {},
  );

  return {
    counters: persistedCounters,
    rates: {
      missing_chunk_rate: missingRate,
      retry_rate: retryRate,
      translation_fallback_rate:
        persistedCounters.total_chunk_count > 0
          ? persistedCounters.translation_fallback_count / persistedCounters.total_chunk_count
          : 0,
      asr_conflict_rate:
        persistedCounters.total_chunk_count > 0
          ? persistedCounters.asr_conflict_count / persistedCounters.total_chunk_count
          : 0,
    },
    latency,
  };
}
