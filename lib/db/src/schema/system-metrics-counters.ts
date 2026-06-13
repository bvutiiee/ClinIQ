import { pgTable, text, bigint, timestamp } from "drizzle-orm/pg-core";

export const systemMetricsCountersTable = pgTable("system_metrics_counters", {
  metricKey: text("metric_key").primaryKey(),
  metricValue: bigint("metric_value", { mode: "number" }).notNull().default(0),
  updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
});
