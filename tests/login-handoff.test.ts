import assert from "node:assert/strict";
import test from "node:test";
import { HANDOFF_LEASE_MS, type LoginHandoff } from "../packages/contracts/src/login-handoff.js";
import { cancelHandoff, handoffState, openHandoff, resumeHandoff } from "../packages/core/src/login-handoff.js";

const T0 = Date.parse("2026-12-13T00:00:00Z");
const owner = { kind: "session" as const, tenantId: "app:t1", userId: "app:t1" };
const open = (nowMs = T0, existing: LoginHandoff | null = null, reason: "needs_user_action" | "reauth_required" = "needs_user_action") =>
  openHandoff(existing, { handoffId: "h-" + nowMs, owner, reason, detail: "school asks for MFA", nowMs });

test("a needs_user_action outcome opens a lease with a deadline and no browser attached", () => {
  const h = open();
  assert.deepEqual(h, {
    handoffId: "h-" + T0, owner, reason: "needs_user_action", detail: "school asks for MFA",
    openedAt: "2026-12-13T00:00:00.000Z", deadline: new Date(T0 + HANDOFF_LEASE_MS).toISOString(),
    state: "open", closedAt: null, attachment: null,
  });
  assert.equal(handoffState(h, T0), "open");
});

test("a repeated needs_user_action inside an open lease reuses it", () => {
  const first = open();
  assert.equal(open(T0 + 60_000, first), first);
  assert.equal(open(T0 + 60_000, first, "reauth_required"), first);
});

test("a lease past its deadline is expired and a new outcome opens a fresh one", () => {
  const first = open();
  const late = T0 + HANDOFF_LEASE_MS;
  assert.equal(handoffState(first, late - 1), "open");
  assert.equal(handoffState(first, late), "expired");
  const next = open(late, first);
  assert.notEqual(next.handoffId, first.handoffId);
  assert.equal(next.state, "open");
});

test("resume closes the lease only when verification succeeded", () => {
  const h = open();
  const blocked = resumeHandoff(h, { verified: false }, T0 + 1000);
  assert.deepEqual(blocked, { ok: true, handoff: h });
  const done = resumeHandoff(h, { verified: true }, T0 + 2000);
  assert.ok(done.ok);
  assert.equal(done.handoff.state, "resumed");
  assert.equal(done.handoff.closedAt, new Date(T0 + 2000).toISOString());
  assert.deepEqual(resumeHandoff(done.handoff, { verified: true }, T0 + 3000), { ok: false, reason: "not_open" });
  assert.deepEqual(resumeHandoff(h, { verified: true }, T0 + HANDOFF_LEASE_MS), { ok: false, reason: "expired" });
});

test("cancel closes an open lease once; a closed or expired lease cannot be cancelled", () => {
  const h = open();
  const cancelled = cancelHandoff(h, T0 + 5);
  assert.ok(cancelled.ok);
  assert.equal(cancelled.handoff.state, "cancelled");
  assert.deepEqual(cancelHandoff(cancelled.handoff, T0 + 6), { ok: false, reason: "not_open" });
  assert.deepEqual(cancelHandoff(h, T0 + HANDOFF_LEASE_MS), { ok: false, reason: "expired" });
  assert.equal(open(T0 + 10, cancelled.handoff).state, "open");
  assert.notEqual(open(T0 + 10, cancelled.handoff).handoffId, h.handoffId);
});

test("the detail never carries more than a bounded reason", () => {
  const h = openHandoff(null, { handoffId: "h", owner, reason: "needs_user_action", detail: "x".repeat(900), nowMs: T0 });
  assert.equal(h.detail.length, 500);
  assert.throws(() => openHandoff(null, { handoffId: "", owner, reason: "needs_user_action", detail: "", nowMs: T0 }), /handoff id/);
});
