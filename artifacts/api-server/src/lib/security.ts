import crypto from "crypto";

export function maskTextForLog(value: string | null | undefined): string | null {
  if (!value) return null;
  const normalized = value.trim();
  if (!normalized) return null;
  const hash = crypto.createHash("sha256").update(normalized).digest("hex").slice(0, 12);
  return `[masked len=${normalized.length} sha=${hash}]`;
}
