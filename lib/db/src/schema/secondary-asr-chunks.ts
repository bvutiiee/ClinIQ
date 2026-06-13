import { pgTable, serial, integer, bigint, text, real, timestamp, index, uniqueIndex } from "drizzle-orm/pg-core";

export const secondaryAsrChunksTable = pgTable(
  "secondary_asr_chunks",
  {
    id: serial("id").primaryKey(),
    consultationId: integer("consultation_id").notNull(),
    chunkStartMs: bigint("chunk_start_ms", { mode: "number" }).notNull(),
    chunkEndMs: bigint("chunk_end_ms", { mode: "number" }).notNull(),
    chunkSequenceId: integer("chunk_sequence_id").notNull(),
    retryAttempt: integer("retry_attempt").notNull().default(0),
    state: text("state").notNull().default("RECEIVED"),
    stateVersion: integer("state_version").notNull().default(0),
    text: text("text").notNull(),
    confidence: real("confidence").notNull(),
    language: text("language").notNull(),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    stateUpdatedAt: timestamp("state_updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => ({
    consultationIdx: index("secondary_asr_chunks_consultation_idx").on(table.consultationId),
    consultationTimeIdx: index("secondary_asr_chunks_consultation_time_idx").on(
      table.consultationId,
      table.chunkStartMs,
      table.chunkEndMs,
    ),
    consultationSequenceIdx: index("secondary_asr_chunks_consultation_sequence_idx").on(
      table.consultationId,
      table.chunkSequenceId,
    ),
    consultationSequenceUniqueIdx: uniqueIndex("secondary_asr_chunks_consultation_sequence_unique_idx").on(
      table.consultationId,
      table.chunkSequenceId,
    ),
    consultationCreatedAtIdx: index("secondary_asr_chunks_consultation_created_at_idx").on(
      table.consultationId,
      table.createdAt,
    ),
  }),
);
