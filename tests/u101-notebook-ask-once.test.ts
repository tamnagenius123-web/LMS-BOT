import assert from "node:assert/strict";
import test from "node:test";
import type { ModelPort, ModelRequest } from "../packages/contracts/src/model.js";
import { ObservedNotebookOriginals } from "../packages/vault/src/learner-memory/notebook-originals.js";
import { nodeSqlitePort } from "../packages/vault/src/node-sqlite.js";
import { SqliteAudit } from "../packages/vault/src/sql-audit.js";
import { VaultStore } from "../packages/vault/src/vault-store.js";
import { r2ObjectStore } from "../workers/collector/src/r2-object-store.js";
import gateway from "../workers/gateway/src/index.js";
import { handleStudentNotebooks } from "../workers/gateway/src/student-notebooks.js";
import { fakeR2Bucket } from "./fake-r2-bucket.js";
import { seedNotebookOriginal } from "./student-notebook-fixture.js";

// U101: one notebook question is paid once. The browser keeps one request id per question across retries (a timeout
// or a lost reply), and the gateway answers a repeated id from its record: the stored answer, 202 while the first
// call is still in flight, 409 for another question on the same id or a call that never finished. Never a 2nd call.
const BODY = "기말고사 안내. 기말고사는 12월 18일 오후 2시입니다. 범위는 5장부터 9장까지입니다.";
const QUOTE = "기말고사는 12월 18일 오후 2시입니다.";
const origin = "https://fixture.invalid";
const ANSWER = JSON.stringify({ sentences: [{ text: "기말고사는 12월 18일 오후 2시예요.", citations: [{ passage: "P1", quote: QUOTE }] }] });

async function fixture(t: test.TestContext) {
  const { sql, close } = nodeSqlitePort(); t.after(close);
  const bucket = fakeR2Bucket(), objects = r2ObjectStore(bucket), vault = new VaultStore(objects);
  const originals = new ObservedNotebookOriginals(objects, vault);
  const owner = { tenantId: "ssu", userId: "first" };
  const audit = new SqliteAudit(sql);
  const sessions = { async readSession() { return { ...owner, studentMemoryVerified: true,
    enabledCapabilities: ["read-source"], revokedAt: null, expiresAt: "2099-01-01T00:00:00Z" }; } };
  const source = await seedNotebookOriginal(vault, originals, owner, "notice", true, "기말 안내", "notice", BODY);
  const calls: ModelRequest[] = [];
  let gate: Promise<void> | null = null;
  const model: ModelPort = { async generate(request) {
    calls.push(request);
    if (gate) await gate;
    return { provider: "ssu-baze", model: "fake/model", effort: request.effort, text: ANSWER, receipt: { providerRequestId: "fake",
      inputTokens: 1, outputTokens: 1, accountedUSD: 0.001, accounting: "conservative-upper-bound" } };
  } };
  const send = async (intent: object) => {
    const request = new Request(origin + "/api/student/notebooks", { method: "POST",
      headers: { origin, cookie: "__Host-lms-session=" + "q".repeat(43) }, body: JSON.stringify(intent) });
    const response = (intent as { action: string }).action === "ask"
      ? await handleStudentNotebooks(request, bucket, sessions, audit, async () => model)
      : await gateway.fetch(request, { VAULT: bucket, AUDIT: audit, APP_SESSIONS: sessions });
    return { status: response.status, data: await response.json() };
  };
  const selected = await send({ requestId: "select-1", action: "select", notebookId: "exam", sources: [source], expectedRevisionId: null });
  const ask = (requestId: string, question = "기말고사 언제야?") => ({ requestId, action: "ask", notebookId: "exam",
    sourceSetRevisionId: selected.data.sourceSet.revisionId, question, passages: [{ ...source, anchor: { kind: "span", start: 0, end: BODY.length } }] });
  return { send, ask, calls, hold: () => { let open!: () => void; gate = new Promise(r => { open = r; }); return () => { gate = null; open(); }; } };
}

test("the same question re-sent with its request id is answered from the record, not paid again", async t => {
  const f = await fixture(t);
  const first = await f.send(f.ask("q-1"));
  assert.equal(first.status, 200);
  assert.equal(first.data.status, "generated");
  const again = await f.send(f.ask("q-1"));
  assert.deepEqual(again, first, "the re-read is the same answer");
  assert.equal(f.calls.length, 1, "one question, one paid call");
  assert.equal((await f.send(f.ask("q-2"))).status, 200);
  assert.equal(f.calls.length, 2, "a new question is a new request");
});

test("while the first call is still running, the same request id is 202 pending and sends nothing", async t => {
  const f = await fixture(t);
  const release = f.hold();
  const first = f.send(f.ask("q-slow"));
  await new Promise(r => setTimeout(r, 50));
  const pending = await f.send(f.ask("q-slow"));
  assert.deepEqual(pending, { status: 202, data: { status: "pending" } });
  assert.equal(f.calls.length, 1);
  release();
  assert.equal((await first).data.status, "generated");
  assert.equal((await f.send(f.ask("q-slow"))).data.status, "generated", "the answer that arrived late is still read back");
  assert.equal(f.calls.length, 1);
});

test("another question on a used request id, or a call that never finished, is 409 and never a second call", async t => {
  const f = await fixture(t);
  await f.send(f.ask("q-used"));
  assert.equal((await f.send(f.ask("q-used", "다른 질문이에요?"))).status, 409);
  assert.equal(f.calls.length, 1);
  t.mock.timers.enable({ apis: ["Date"], now: Date.now() });
  f.hold(); // the worker dies mid-call: the record stays pending
  void f.send(f.ask("q-lost"));
  for (let i = 0; i < 200 && f.calls.length < 2; i++) await new Promise(r => setTimeout(r, 10));
  assert.equal(f.calls.length, 2);
  t.mock.timers.tick(151_000);
  assert.equal((await f.send(f.ask("q-lost"))).status, 409, "past the provider deadline the request is closed");
  assert.equal(f.calls.length, 2);
});
