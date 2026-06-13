import { pgTable, serial, integer, text, timestamp, index } from "drizzle-orm/pg-core";

export const chunkStateTransitionsTable = pgTable(
  "chunk_state_transitions",
  {
    id: serial("id").primaryKey(),
    consultationId: integer("consultation_id").notNull(),
    chunkSequenceId: integer("chunk_sequence_id").notNull(),
    oldState: text("old_state").notNull(),
    newState: text("new_state").notNull(),
    reason: text("reason"),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => ({
    consultationChunkIdx: index("chunk_state_transitions_consultation_chunk_idx").on(
      table.consultationId,
      table.chunkSequenceId,
      table.createdAt,
    ),
  }),
);
