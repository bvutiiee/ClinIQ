import { logger } from "../lib/logger";
import { flushMetricsToDb } from "../lib/metrics";

export function startMetricsFlushJob(): void {
  if (process.env.METRICS_FLUSH_ENABLED === "false") return;
  const intervalMs = Number(process.env.METRICS_FLUSH_INTERVAL_MS ?? "2000");
  setInterval(() => {
    void flushMetricsToDb().catch((err) => {
      logger.error({ err }, "Metrics flush job failed");
    });
  }, intervalMs);
}
