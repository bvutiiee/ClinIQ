import { Router, type IRouter } from "express";
import { HealthCheckResponse } from "@workspace/api-zod";
import { getMetricsSnapshot } from "../lib/metrics";
import { db, secondaryAsrChunksTable } from "@workspace/db";
import { eq, inArray, sql } from "drizzle-orm";

const router: IRouter = Router();

router.get("/healthz", (_req, res) => {
  const data = HealthCheckResponse.parse({ status: "ok" });
  res.json(data);
});

router.get("/metrics", async (_req, res) => {
  res.json(await getMetricsSnapshot());
});

router.get("/system-health", async (_req, res) => {
  const [pendingGlobal] = await db
    .select({ count: sql<number>`count(*)::int` })
    .from(secondaryAsrChunksTable)
    .where(inArray(secondaryAsrChunksTable.state, ["RECEIVED", "RETRIED", "MISSING", "PROCESSED"]));
  const [deadLetterCount] = await db
    .select({ count: sql<number>`count(*)::int` })
    .from(secondaryAsrChunksTable)
    .where(eq(secondaryAsrChunksTable.state, "DEAD"));

  const metrics = await getMetricsSnapshot();
  const pending = pendingGlobal?.count ?? 0;
  const highThreshold = Number(process.env.MAX_PENDING_CHUNKS_GLOBAL ?? "2000");
  const loadStatus = pending > highThreshold ? "high" : pending > Math.floor(highThreshold * 0.6) ? "moderate" : "normal";

  res.json({
    pendingChunkCount: pending,
    globalLoadStatus: loadStatus,
    recentErrorCounts: {
      missingChunkError: metrics.counters.missing_chunk_error_count,
      translationFailure: metrics.counters.translation_failure_count,
      asrConflictWarning: metrics.counters.asr_conflict_warning_count,
      deadLetterEvent: metrics.counters.dead_letter_event_count,
    },
    latencyAverages: Object.fromEntries(
      Object.entries(metrics.latency).map(([operation, v]) => [operation, Number(v.avg.toFixed(2))]),
    ),
    deadLetterCount: deadLetterCount?.count ?? 0,
  });
});

export default router;
