import assert from "node:assert/strict";
import { mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import type { TakeoverLease } from "../packages/contracts/src/browser.js";
import { AUTH_STATE_FORMAT } from "../packages/contracts/src/browser-auth-state.js";
import { BrowserDriver, type AgentBrowserRunner } from "../packages/runtime/src/browser-driver.js";
import { RuntimeTakeoverControl } from "../packages/runtime/src/browser-takeover-control.js";
import { BrowserAuthStateStore } from "../packages/vault/src/browser-auth-state.js";
import { nodeSqlitePort } from "../packages/vault/src/node-sqlite.js";

// BA09 runtime control port over the BA05 driver with an injected runner. Synthetic state; no school site.
const ORIGIN = "http://127.0.0.1:8080";
const T0 = Date.parse("2026-12-13T15:00:00.000Z");
const lease = (o: Partial<TakeoverLease> = {}): TakeoverLease => ({ tenantId: "tenant-a", userId: "alice", taskId: "task-1", service: "canvas",
  browserInstanceId: "browser-1", controlEpoch: 5, requestId: "req-1", leaseId: "lease-1", expiresAt: new Date(T0 + 600_000).toISOString(), ...o });

function setup(slowMs = 0) {
  let release: () => void = () => {};
  const runner: AgentBrowserRunner = async args => {
    if (args[0] === "click" && slowMs) await new Promise<void>(r => { release = r; setTimeout(r, slowMs); });
    if (args[0] === "snapshot") return { success: true, data: { snapshot: "- heading \"signed in\"", refs: { e1: { role: "button", name: "x" } }, origin: ORIGIN }, error: null };
    if (args[0] === "state" && args[1] === "save") { writeFileSync(args[3]!, JSON.stringify({ cookies: [{ name: "s", value: "SYNTHETIC", domain: "127.0.0.1",
      path: "/", expires: -1, size: 10, httpOnly: true, secure: false, session: true }], origins: [] })); return { success: true, data: {}, error: null }; }
    return { success: true, data: {}, error: null };
  };
  const scratch = mkdtempSync(join(tmpdir(), "ba09-ctl-"));
  const driver = new BrowserDriver(runner, [ORIGIN], scratch);
  const store = new BrowserAuthStateStore(nodeSqlitePort().sql, { keyVersion: "t", masterKey: () => new Uint8Array(32).fill(9) },
    { fingerprint: () => "fp-1" }, () => new Date(T0).toISOString());
  let now = T0;
  const control = new RuntimeTakeoverControl({ driver, epoch: 4, scratchRoot: scratch, allowedOrigins: [ORIGIN], drainTimeoutMs: 200, now: () => now,
    probe: async () => "passed", auth: { store, slot: { tenantId: "tenant-a", userId: "alice", service: "canvas", credentialId: "cred-a" },
      expectedFingerprint: "fp-1", format: AUTH_STATE_FORMAT, driverRevision: "agent-browser@0.45.0", ttlMs: 3_600_000 } });
  return { control, store, release: () => release(), setNow: (t: number) => { now = t; } };
}

test("closing admission refuses bot operations stamped with the old epoch, and drain waits for the in-flight effect", async () => {
  const { control } = setup(50);
  const seen = await control.botPerform(4, { op: "observe" });
  assert.ok(seen.ok && seen.op === "observe");
  const inFlight = control.botPerform(4, { op: "activate", observationId: seen.observation.observationId, ref: "e1" });
  await control.closeAdmission(5);
  assert.deepEqual(await control.botPerform(4, { op: "observe" }), { ok: false, code: "operation_not_allowed", reason: "bot admission is closed for takeover" });
  assert.equal(await control.drainDriver(), "quiescent", "drain resolves only after the click returned");
  assert.ok((await inFlight).ok);
});

test("an effect that outlives the drain bound is reported unknown, never quiescent", async () => {
  const { control } = setup(5_000);
  const seen = await control.botPerform(4, { op: "observe" });
  assert.ok(seen.ok && seen.op === "observe");
  void control.botPerform(4, { op: "activate", observationId: seen.observation.observationId, ref: "e1" });
  await control.closeAdmission(5);
  assert.equal(await control.drainDriver(), "unknown");
});

test("human input is accepted only under the granted, unexpired lease and stops when revoked", async () => {
  const { control, setNow } = setup();
  assert.equal(control.acceptHumanInput("lease-1"), false, "nothing before a grant");
  await assert.rejects(control.grantHumanInput(lease()), /admission must be closed/, "no human input while the bot may act");
  await control.closeAdmission(5);
  await control.grantHumanInput(lease());
  assert.equal(control.acceptHumanInput("lease-1"), true);
  assert.equal(control.acceptHumanInput("lease-2"), false, "another lease id is refused");
  setNow(T0 + 600_000);
  assert.equal(control.acceptHumanInput("lease-1"), false, "an expired lease relays nothing");
  setNow(T0);
  assert.equal(await control.revokeHumanInput(), "drained");
  assert.equal(control.acceptHumanInput("lease-1"), false);
});

test("bot operations stay refused during human control, and capture commits BA06 state through the bridge", async () => {
  const { control, store } = setup();
  await control.closeAdmission(5);
  await control.grantHumanInput(lease());
  assert.equal((await control.botPerform(5, { op: "observe" })).ok, false, "even the new epoch waits until reopened");
  assert.ok(await control.observe());
  assert.equal(await control.probeService(), "passed");
  assert.equal(await control.captureAuthState(), "committed");
  const restored = store.restore({ tenantId: "tenant-a", userId: "alice", service: "canvas", credentialId: "cred-a" },
    { format: AUTH_STATE_FORMAT, driverRevision: "agent-browser@0.45.0" });
  assert.equal(restored.status, "restored");
  assert.throws(() => control.reopenAdmission(6), /human control is still granted/);
  assert.equal(await control.revokeHumanInput(), "drained");
  control.reopenAdmission(6);
  assert.equal((await control.botPerform(5, { op: "observe" })).ok, false, "the epoch from before takeover is dead");
  assert.equal((await control.botPerform(6, { op: "observe" })).ok, true);
});
