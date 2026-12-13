import assert from "node:assert/strict";
import test from "node:test";
import type { LoginHandoff } from "../packages/contracts/src/login-handoff.js";
import { attachBrowser, resumeWithBrowserProof } from "../packages/core/src/login-handoff.js";
import { LoginHandoffStore } from "../workers/gateway/src/durable/login-handoff-store.js";
import { handleLoginHandoffResume, handoffView } from "../workers/gateway/src/login-handoff.js";
import { nodeSqlitePort } from "../packages/vault/src/node-sqlite.js";

// BA09 on the #833 lease: browser attachment, browser-session resume, and the boundaries agreed with the #833 lane.
const T0 = Date.parse("2026-12-13T15:00:00.000Z");
const open: LoginHandoff = { handoffId: "h-1", owner: { kind: "session", tenantId: "tenant-a", userId: "alice" },
  reason: "reauth_required", detail: "school login expired", openedAt: new Date(T0).toISOString(),
  deadline: new Date(T0 + 30 * 60_000).toISOString(), state: "open", closedAt: null, attachment: null };
const browser = (controlEpoch: number, browserInstanceId = "browser-1") => ({ kind: "headed-browser" as const, browserInstanceId, controlEpoch });

test("only an open, unexpired lease takes a browser; a different browser is refused; a retried grant is idempotent", () => {
  const first = attachBrowser(open, browser(5), T0);
  assert.ok(first.ok);
  if (!first.ok) return;
  assert.deepEqual(first.handoff.attachment, browser(5));
  assert.deepEqual(attachBrowser(first.handoff, browser(5), T0), first, "same grant again changes nothing");
  const retried = attachBrowser(first.handoff, browser(6), T0);
  assert.ok(retried.ok && retried.handoff.attachment?.controlEpoch === 6, "same browser, higher epoch");
  assert.deepEqual(attachBrowser(first.handoff, browser(4), T0), { ok: false, reason: "stale_epoch" });
  assert.deepEqual(attachBrowser(first.handoff, browser(7, "browser-2"), T0), { ok: false, reason: "other_browser" });
  assert.deepEqual(attachBrowser({ ...open, state: "cancelled" }, browser(5), T0), { ok: false, reason: "not_open" });
  assert.deepEqual(attachBrowser(open, browser(5), T0 + 30 * 60_000), { ok: false, reason: "expired" });
});

test("a browser-session proof resumes only the attached browser at the attached epoch", () => {
  const attached = attachBrowser(open, browser(5), T0);
  assert.ok(attached.ok);
  if (!attached.ok) return;
  const proof = { kind: "browser-session" as const, browserInstanceId: "browser-1", controlEpoch: 5, probe: "passed" as const };
  const resumed = resumeWithBrowserProof(attached.handoff, proof, T0 + 60_000);
  assert.ok(resumed.ok && resumed.handoff.state === "resumed" && resumed.handoff.closedAt === new Date(T0 + 60_000).toISOString());
  assert.deepEqual(resumeWithBrowserProof(attached.handoff, { ...proof, controlEpoch: 4 }, T0), { ok: false, reason: "proof_mismatch" });
  assert.deepEqual(resumeWithBrowserProof(attached.handoff, { ...proof, browserInstanceId: "browser-2" }, T0), { ok: false, reason: "proof_mismatch" });
  assert.deepEqual(resumeWithBrowserProof(open, proof, T0), { ok: false, reason: "proof_mismatch" }, "no attachment, no browser resume");
  assert.deepEqual(resumeWithBrowserProof(attached.handoff, proof, T0 + 30 * 60_000), { ok: false, reason: "expired" });
});

test("the client view says a browser is attached without ever exposing its id", () => {
  const attached = attachBrowser(open, browser(5), T0);
  assert.ok(attached.ok);
  if (!attached.ok) return;
  const view = handoffView(attached.handoff, T0);
  assert.equal(view.browserAttached, true);
  assert.equal(JSON.stringify(view).includes("browser-1"), false);
  assert.equal(handoffView(open, T0).browserAttached, false);
});

test("the store refuses a malformed attachment on write", () => {
  const store = new LoginHandoffStore(nodeSqlitePort().sql);
  store.write("session:tenant-a:alice", { ...open, attachment: browser(5) });
  assert.deepEqual(store.read("session:tenant-a:alice")?.attachment, browser(5));
  for (const attachment of [{ ...browser(5), kind: "vnc" }, browser(-1), browser(1.5), browser(5, "")])
    assert.throws(() => store.write("session:tenant-a:alice", { ...open, attachment } as LoginHandoff), /malformed handoff lease/);
});

test("a client can never submit a browser-session proof to the public resume route", async () => {
  const request = new Request("https://gateway.example/api/student/login-handoff/resume", { method: "POST",
    headers: { origin: "https://gateway.example", "content-type": "application/json", cookie: "__Host-lms-handoff=" + "a".repeat(64) },
    body: JSON.stringify({ kind: "browser-session", browserInstanceId: "browser-1", controlEpoch: 5, probe: "passed" }) });
  const writes: unknown[] = [];
  const env = { LOGIN_HANDOFFS: { read: async () => open, write: async (_k: string, h: unknown) => void writes.push(h) } };
  const r = await handleLoginHandoffResume(request, env as never);
  assert.equal(r.status, 400);
  assert.deepEqual(writes, []);
});
