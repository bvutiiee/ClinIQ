import type { Logger } from "pino";
import { observeLatency } from "./metrics";

export async function measureWithBudget<T>(
  logger: Logger,
  operation: string,
  budgetMs: number,
  fn: () => Promise<T>,
): Promise<T> {
  const start = Date.now();
  try {
    return await fn();
  } finally {
    const elapsedMs = Date.now() - start;
    observeLatency(operation, elapsedMs);
    if (elapsedMs > budgetMs) {
      logger.warn({ operation, elapsedMs, budgetMs }, "Latency budget exceeded");
    } else {
      logger.debug({ operation, elapsedMs, budgetMs }, "Latency measured");
    }
  }
}
