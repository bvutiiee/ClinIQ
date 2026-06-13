import { eq } from "drizzle-orm";
import { db, secondaryAsrChunksTable } from "@workspace/db";
import { logger } from "../lib/logger";

export function startDeadLetterMonitorJob(): void {
  if (process.env.DEAD_LETTER_MONITOR_ENABLED === "false") return;
  const intervalMs = Number(process.env.DEAD_LETTER_MONITOR_INTERVAL_MS ?? "15000");
  let lastSeenCount = 0;

  setInterval(() => {
    void (async () => {
      const deadRows = await db
        .select({ id: secondaryAsrChunksTable.id })
        .from(secondaryAsrChunksTable)
        .where(eq(secondaryAsrChunksTable.state, "DEAD"));
      if (deadRows.length > lastSeenCount) {
        const delta = deadRows.length - lastSeenCount;
        logger.error({ deadLetterDelta: delta, totalDeadLetters: deadRows.length }, "Dead-letter chunk count increased");
      }
      lastSeenCount = deadRows.length;
    })().catch((err) => logger.error({ err }, "Dead-letter monitor job failed"));
  }, intervalMs);
}
