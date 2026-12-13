import assert from "node:assert/strict";
import test from "node:test";
import { AUTH_STATE_FORMAT, type AuthStateSlot } from "../packages/contracts/src/browser-auth-state.js";
import type { LoginHandoff } from "../packages/contracts/src/login-handoff.js";
import { BrowserAuthStateStore } from "../packages/vault/src/browser-auth-state.js";
import { nodeSqlitePort } from "../packages/vault/src/node-sqlite.js";
import {
  TAKEOVER_LEASE_MS, beginTakeover, restoreBeforeTakeover, returnControl, type TakeoverControlPort,
} from "../workers/gateway/src/browser-takeover.js";

// BA09 — human takeover over the #833 handoff lease (design §8). Synthetic control port; no browser, no school site.
const T0 = Date.parse("2026-12-13T15:00:00.000Z");
const scope = { tenantId: "tenant-a", userId: "alice", taskId: "task-1", service: "canvas" as const };
const handoff: LoginHandoff = { handoffId: "h-1", owner: { kind: "session", tenantId: "tenant-a", userId: "alice" },
  reason: "reauth_required", detail: "school login expired", openedAt: new Date(T0).toISOString(),
  deadline: new Date(T0 + 30 * 60_000).toISOString(), state: "open", closedAt: null, attachment: null };
const alice = { tenantId: "tenant-a", userId: "alice" };

function port(o: Partial<{ drain: "quiescent" | "unknown"; revoke: "drained" | "unknown"; observe: boolean; probe: "passed" | "failed";
  capture: "committed" | "unsupported" | "failed" }> = {}) {
  const calls: string[] = [];
  const p: TakeoverControlPort = {
    closeAdmission: async epoch => { calls.push(`close:${epoch}`); },
    drainDriver: async () => { calls.push("drain"); return o.drain ?? "quiescent"; },
    grantHumanInput: async lease => { calls.push(`grant:${lease.controlEpoch}`); },
    revokeHumanInput: async () => { calls.push("revoke"); return o.revoke ?? "drained"; },
    observe: async () => { calls.push("observe"); return (o.observe ?? true) ? { observationId: `obs-${calls.length}` } : null; },
    probeService: async () => { calls.push("probe"); return o.probe ?? "passed"; },
    captureAuthState: async () => { calls.push("capture"); return o.capture ?? "committed"; },
  };
  return { p, calls };
}
const begin = (p: TakeoverControlPort, auth = alice, h = handoff) =>
  beginTakeover({ auth, handoff: h, scope, browserInstanceId: "browser-1", botEpoch: 4, requestId: "req-1", leaseId: "lease-1", nowMs: T0 }, p);

test("the driver is drained before human control is granted; an unknown drain transfers nothing", async () => {
  const ok = port();
  const granted = await begin(ok.p);
  assert.equal(granted.phase, "human_control");
  assert.deepEqual(ok.calls, ["close:5", "drain", "grant:5"], "admission closed and epoch invalidated, then drained, then granted");
  if (granted.phase !== "human_control") return;
  assert.deepEqual(granted.handoff.attachment, { kind: "headed-browser", browserInstanceId: "browser-1", controlEpoch: 5 });
  assert.equal(Date.parse(granted.lease.expiresAt), T0 + TAKEOVER_LEASE_MS);

  const stuck = port({ drain: "unknown" });
  const recovering = await begin(stuck.p);
  assert.deepEqual(recovering, { phase: "recovering", reason: "driver effects did not drain: outcome unknown" });
  assert.ok(!stuck.calls.some(c => c.startsWith("grant")), "no human input while an effect may still land");
});

test("takeover is refused for another student or tenant, and for a lease that is not open", async () => {
  for (const auth of [{ tenantId: "tenant-a", userId: "bob" }, { tenantId: "tenant-b", userId: "alice" }]) {
    const { p, calls } = port();
    assert.deepEqual(await begin(p, auth), { phase: "refused", reason: "not_owner" });
    assert.deepEqual(calls, [], "nothing touches the browser before ownership is checked");
  }
  const { p } = port();
  assert.deepEqual(await begin(p, alice, { ...handoff, state: "resumed" }), { phase: "refused", reason: "handoff_not_open" });
  assert.deepEqual(await begin(p, alice, { ...handoff, deadline: new Date(T0).toISOString() }), { phase: "refused", reason: "handoff_not_open" });
  const other = { ...handoff, attachment: { kind: "headed-browser" as const, browserInstanceId: "browser-9", controlEpoch: 2 } };
  assert.deepEqual(await begin(p, alice, other), { phase: "refused", reason: "handoff_not_open" }, "a lease already holding another browser");
});

test("return revokes and drains human input, re-observes, probes, captures auth state, re-observes and issues a new epoch", async () => {
  const { p, calls } = port();
  const granted = await begin(p);
  assert.equal(granted.phase, "human_control");
  if (granted.phase !== "human_control") return;
  calls.length = 0;
  const back = await returnControl({ auth: alice, session: granted, nowMs: T0 + 60_000 }, p);
  assert.equal(back.phase, "resumed");
  assert.deepEqual(calls, ["revoke", "observe", "probe", "capture", "observe"]);
  if (back.phase !== "resumed") return;
  assert.equal(back.botEpoch, 6);
  assert.deepEqual(back.proof, { kind: "browser-session", browserInstanceId: "browser-1", controlEpoch: 5, probe: "passed" });
  assert.equal(back.authState, "committed");
  assert.equal(back.handoff.state, "resumed", "the #833 lease closes through the browser-session proof");
});

test("expiry, another student, undrained input, a lost browser or a failed probe never resume work", async () => {
  const at = async (o: Parameters<typeof port>[0], nowMs = T0 + 60_000, auth = alice) => {
    const { p } = port(o);
    const granted = await begin(p);
    if (granted.phase !== "human_control") throw new Error("setup");
    return returnControl({ auth, session: granted, nowMs }, p);
  };
  assert.deepEqual(await at({}, T0 + TAKEOVER_LEASE_MS), { phase: "awaiting_auth", reason: "takeover lease expired: a new takeover is required" });
  assert.deepEqual(await at({}, T0 + 60_000, { tenantId: "tenant-a", userId: "bob" }), { phase: "refused", reason: "not_owner" });
  assert.deepEqual(await at({ revoke: "unknown" }), { phase: "recovering", reason: "human input did not drain" });
  assert.deepEqual(await at({ observe: false }), { phase: "recovering", reason: "browser lost: no fresh observation" });
  assert.deepEqual(await at({ probe: "failed" }), { phase: "awaiting_auth", reason: "service probe failed: the school login is not established" });
});

test("restore before takeover uses BA06 state only while it is bound to the current credential fingerprint", async () => {
  const fingerprints = new Map([["alice", "fp-1"]]);
  const store = new BrowserAuthStateStore(nodeSqlitePort().sql, { keyVersion: "t", masterKey: () => new Uint8Array(32).fill(5) },
    { fingerprint: ref => fingerprints.get(ref.userId) ?? null }, () => new Date(T0).toISOString());
  const slot: AuthStateSlot = { tenantId: "tenant-a", userId: "alice", service: "canvas", credentialId: "cred-a" };
  const state = { cookies: [{ name: "synthetic", value: "SYNTHETIC", domain: "127.0.0.1", path: "/", expires: -1, size: 18,
    httpOnly: true, secure: false, session: true }], origins: [] };
  assert.equal(store.commit(slot, { expectedFingerprint: "fp-1", previousAuthRevision: null, state, format: AUTH_STATE_FORMAT,
    driverRevision: "d", expiresAt: new Date(T0 + 3_600_000).toISOString() }).status, "committed");
  const imported: unknown[] = [];
  const run = (probe: "passed" | "failed") => restoreBeforeTakeover({ store, slot, format: AUTH_STATE_FORMAT, driverRevision: "d",
    importState: async s => { imported.push(s); return true; }, probeService: async () => probe });

  assert.deepEqual(await run("passed"), { outcome: "restored" }, "restored and independently probed: no takeover needed");
  assert.deepEqual(await run("failed"), { outcome: "takeover_required", reason: "restored state did not pass the service probe" });
  assert.equal(imported.length, 2);
  fingerprints.set("alice", "fp-2"); // the school password changed
  assert.deepEqual(await run("passed"), { outcome: "takeover_required", reason: "no usable auth state: credential_changed" });
  assert.equal(imported.length, 2, "state bound to the old credential is never imported");
});
