// U101: one notebook question is paid once. The browser keeps one request id per question across retries (a timeout or
// a lost reply re-sends it), and the ask route claims that id before it calls the model, as U73 does for drafts:
// - first time: the claim is written (pending) and the caller runs the ask, then stores its answer under the claim;
// - the same id with the same question: the stored answer is read back (no model call), or 202 while the first call
//   is still within ASK_PENDING_LIMIT_MS;
// - another question on the same id, a call that failed, or a pending claim past the limit (the worker died): 409, a
//   closed request. The next ask is a new request; this one is never sent to the provider again.
// Retention: records are not deleted. Each is one small owner-scoped object (the answer body the student was served);
// a sweep is a named gap, as U102's records are.
import { z } from "zod";
import type { ObjectStorePort } from "../../../packages/vault/src/object-store.js";
import { hashValue } from "../../../packages/core/src/collection.js";

// The ask's provider call times out at 120 s (packages/providers/src/baze.ts:179, AbortSignal.timeout(120_000)); the
// grounding reads before and after it and the settlement take seconds. 150 s is that deadline plus 30 s of margin, so a
// claim still pending after it belongs to a call that can no longer answer. U73 waits 10 min because a draft also covers
// Terra and the rate limiter's waits; the notebook answer runs on the student's own BAZE key only.
export const ASK_PENDING_LIMIT_MS = 150_000;

const record = z.discriminatedUnion("phase", [
  z.strictObject({ phase: z.literal("pending"), digest: z.string(), at: z.string() }),
  z.strictObject({ phase: z.literal("failed"), digest: z.string(), at: z.string() }),
  z.strictObject({ phase: z.literal("answered"), digest: z.string(), at: z.string(), status: z.int(), body: z.unknown() }),
]);
const encode = (v: unknown) => new TextEncoder().encode(JSON.stringify(v));

export type AskClaim =
  | { kind: "run"; settle(status: number, body: unknown): Promise<void>; fail(): Promise<void> }
  | { kind: "answered"; status: number; body: unknown }
  | { kind: "pending" }
  | { kind: "closed" };

export async function claimAsk(objects: ObjectStorePort, owner: { tenantId: string; userId: string }, requestId: string,
  question: unknown, now: () => number = Date.now): Promise<AskClaim> {
  const key = "student-notebooks/ask/" + await hashValue([owner.tenantId, owner.userId, requestId]);
  const digest = await hashValue(question);
  const at = () => new Date(now()).toISOString();
  const claimed = await objects.putIfMatch(key, encode({ phase: "pending", digest, at: at() }), null);
  if (claimed) {
    const write = async (value: object) => { await objects.putIfMatch(key, encode({ ...value, digest, at: at() }), claimed.etag).catch(() => null); };
    return { kind: "run", settle: (status, body) => write({ phase: "answered", status, body }), fail: () => write({ phase: "failed" }) };
  }
  const row = await objects.get(key);
  const parsed = row ? record.safeParse(JSON.parse(new TextDecoder().decode(row.body))) : null;
  if (!parsed?.success || parsed.data.digest !== digest || parsed.data.phase === "failed") return { kind: "closed" };
  if (parsed.data.phase === "answered") return { kind: "answered", status: parsed.data.status, body: parsed.data.body };
  const since = Date.parse(parsed.data.at);
  return Number.isFinite(since) && now() - since <= ASK_PENDING_LIMIT_MS ? { kind: "pending" } : { kind: "closed" };
}
