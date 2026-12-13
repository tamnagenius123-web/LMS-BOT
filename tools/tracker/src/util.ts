import { createHash } from "node:crypto";

// Deterministic helpers shared by the tracker algorithms. Everything
// here is pure: same input, same output, no clock or IO access.

/** JSON with recursively sorted object keys — the canonical form the
 * snapshot hash and the regenerated views are computed over. */
export function canonicalJson(value: unknown): string {
  if (value === null || typeof value !== "object") return JSON.stringify(value) ?? "null";
  if (Array.isArray(value)) return "[" + value.map(canonicalJson).join(",") + "]";
  const entries = Object.entries(value as Record<string, unknown>)
    .filter(([, v]) => v !== undefined)
    .sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0));
  return "{" + entries.map(([k, v]) => JSON.stringify(k) + ":" + canonicalJson(v)).join(",") + "}";
}

export function sha256Hex(text: string): string {
  return createHash("sha256").update(text, "utf8").digest("hex");
}

/** Parse an ISO 8601 timestamp to epoch milliseconds; NaN if invalid. */
export function parseTime(iso: string): number {
  return Date.parse(iso);
}

export function minutesBetween(fromMs: number, toMs: number): number {
  return (toMs - fromMs) / 60_000;
}

/** Nearest-rank percentile (the governance form the answer specifies):
 * rank = ceil(p/100 * n), 1-based into the ascending sort. */
export function percentileNearestRank(values: readonly number[], p: number): number | null {
  if (values.length === 0) return null;
  const sorted = [...values].sort((a, b) => a - b);
  const rank = Math.min(sorted.length, Math.max(1, Math.ceil((p / 100) * sorted.length)));
  return sorted[rank - 1] ?? null;
}

export function mean(values: readonly number[]): number | null {
  if (values.length === 0) return null;
  return values.reduce((a, b) => a + b, 0) / values.length;
}

/** Deterministic string order (code-unit order, no locale). */
export function compareIds(a: string, b: string): number {
  return a < b ? -1 : a > b ? 1 : 0;
}

/** Idempotency key form used by every algorithm action (answer section
 * 1 passim): the parts joined so a replay produces the identical key. */
export function idempotencyKey(...parts: readonly (string | number)[]): string {
  return parts.join(":");
}
