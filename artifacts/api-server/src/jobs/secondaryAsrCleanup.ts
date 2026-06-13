import { eq, lt, or } from "drizzle-orm";
import { db, consultationsTable, secondaryAsrChunksTable } from "@workspace/db";
import { logger } from "../lib/logger";
import { transitionChunkState } from "../clinical/transcript-aligner.js";

const TTL_HOURS = Number(process.env.SECONDARY_ASR_CHUNK_TTL_HOURS ?? "6");
const INTERVAL_MS = Number(process.env.SECONDARY_ASR_CLEANUP_INTERVAL_MS ?? "300000");

export function startSecondaryAsrCleanupJob(): void {
  if (process.env.SECONDARY_ASR_CLEANUP_ENABLED === "false") return;

  setInterval(async () => {
    try {
      const cutoff = new Date(Date.now() - TTL_HOURS * 60 * 60 * 1000);
      const expirable = await db
        .select({
          consultationId: secondaryAsrChunksTable.consultationId,
          chunkSequenceId: secondaryAsrChunksTable.chunkSequenceId,
        })
        .from(secondaryAsrChunksTable)
        .where(lt(secondaryAsrChunksTable.createdAt, cutoff));
      for (const chunk of expirable) {
        await transitionChunkState(chunk.consultationId, chunk.chunkSequenceId, "EXPIRED", "ttl_cleanup");
      }
      const hardDeleteCutoff = new Date(Date.now() - (TTL_HOURS + 2) * 60 * 60 * 1000);
      const deleted = await db
        .delete(secondaryAsrChunksTable)
        .where(lt(secondaryAsrChunksTable.createdAt, hardDeleteCutoff))
        .returning({ id: secondaryAsrChunksTable.id });

      // Also remove chunks for consultations already completed/archived as a fast cleanup path.
      const closedConsultations = await db
        .select({ id: consultationsTable.id })
        .from(consultationsTable)
        .where(
          or(
            eq(consultationsTable.status, "completed"),
            eq(consultationsTable.status, "archived"),
          ),
        );
      for (const c of closedConsultations) {
        const rows = await db
          .select({ chunkSequenceId: secondaryAsrChunksTable.chunkSequenceId })
          .from(secondaryAsrChunksTable)
          .where(eq(secondaryAsrChunksTable.consultationId, c.id));
        for (const row of rows) {
          await transitionChunkState(c.id, row.chunkSequenceId, "EXPIRED", "consultation_closed");
        }
      }

      if (expirable.length > 0 || deleted.length > 0) {
        logger.info(
          { expiredChunks: expirable.length, deletedChunks: deleted.length, ttlHours: TTL_HOURS },
          "Secondary ASR chunks cleanup executed",
        );
      }
    } catch (err) {
      logger.error({ err }, "Secondary ASR cleanup job failed");
    }
  }, INTERVAL_MS);
}
