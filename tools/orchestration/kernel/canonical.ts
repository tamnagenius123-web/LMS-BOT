import { createHash } from "node:crypto";

// Deterministic primitives shared by every kernel module (Astra §2.3.13,
// blank B25: one versioned canonical serialization profile). Everything
// here is pure: no clock, no randomness, no IO.

export const CANONICAL_PROFILE = "dao-canonical-json-v1";

/** JSON with recursively sorted object keys; `undefined` members are
 * dropped, non-finite numbers are rejected (they have no canonical form). */
export function canonicalJson(value: unknown): string {
  if (value === null) return "null";
  switch (typeof value) {
    case "string":
    case "boolean":
      return JSON.stringify(value);
    case "number":
      if (!Number.isFinite(value)) throw new RangeError("non-finite number has no canonical form");
      return JSON.stringify(value);
    case "object":
      break;
    default:
      throw new TypeError(`unsupported canonical value: ${typeof value}`);
  }
  if (Array.isArray(value)) return "[" + value.map(canonicalJson).join(",") + "]";
  const entries = Object.entries(value as Record<string, unknown>)
    .filter(([, v]) => v !== undefined)
    .sort(([a], [b]) => compareIds(a, b));
  return "{" + entries.map(([k, v]) => JSON.stringify(k) + ":" + canonicalJson(v)).join(",") + "}";
}

export function sha256Hex(text: string): string {
  return createHash("sha256").update(text, "utf8").digest("hex");
}

/** Content digest of any canonical value. */
export function digest(value: unknown): string {
  return sha256Hex(canonicalJson(value));
}

/** Stable logical idempotency key (Astra §2.3.13):
 * K = H(project, item, algorithm, version, snapshot, actionType).
 * Callers pass the parts in that order; the key is the digest of the
 * canonical array, so reordering or re-typing a part changes the key. */
export function idempotencyKey(...parts: readonly (string | number)[]): string {
  return digest(parts);
}

/** Deterministic code-unit string order (no locale). */
export function compareIds(a: string, b: string): number {
  return a < b ? -1 : a > b ? 1 : 0;
}

/** Discriminated result used across the kernel: failures carry a typed
 * code, never a silent default. */
export type Result<T, C extends string = string> =
  | { readonly ok: true; readonly value: T }
  | { readonly ok: false; readonly code: C; readonly detail?: string };

export function ok<T>(value: T): { readonly ok: true; readonly value: T } {
  return { ok: true, value };
}

export function fail<C extends string>(code: C, detail?: string): { readonly ok: false; readonly code: C; readonly detail?: string } {
  return detail === undefined ? { ok: false, code } : { ok: false, code, detail };
}
