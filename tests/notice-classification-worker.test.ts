import assert from "node:assert/strict";
import test, { type TestContext } from "node:test";
import type { ArtifactRef } from "../packages/contracts/src/artifacts.js";
import type { RawItem } from "../packages/contracts/src/collection.js";
import type { ClassifyNoticeInput } from "../packages/contracts/src/notice-classification.js";
import { hashValue } from "../packages/core/src/collection.js";
import { TerraTestAdapter, TERRA_MODEL } from "../packages/providers/src/terra.js";
import { r2ObjectStore } from "../workers/collector/src/r2-object-store.js";
import { fakeR2Bucket } from "./fake-r2-bucket.js";
import { nodeSqlitePort } from "../packages/vault/src/node-sqlite.js";
import { SqlitePaidCounter } from "../packages/vault/src/paid-counter.js";
import { SqliteAudit } from "../packages/vault/src/sql-audit.js";
import { VaultStore } from "../packages/vault/src/vault-store.js";
import { digestService as digest } from "../workers/digest/src/index.js";

const TENANT = "fixture-tenant", USER = "fixture-student";
const BODY = "합성 비공개 안내: 다음 시간에 시험 범위를 안내합니다.";
const TITLE = "합성 비공개 제목: 12월 25일 휴강";

async function setup(t: TestContext, capUSD = 5) {
  const bucket = fakeR2Bucket(), vault = new VaultStore(r2ObjectStore(bucket)), db = nodeSqlitePort();
  t.after(db.close);
  const data: RawItem = { tenantId: TENANT, sourceId: "fixture", courseKey: "2099-1/SYN-101/01", itemId: "notice-1",
    kind: "notice", modifiedAt: "2026-11-25T00:00:00Z", body: BODY, title: TITLE,
    sourceLocator: "fixture://notice-1", bodyFetched: true, attachments: [] };
  const hash = await hashValue(data);
  const source = await vault.putArtifact({ schemaVersion: "1", tenantId: TENANT, artifactId: "raw/fixture/notice-1",
    revisionId: hash, kind: "RawItem", contentHash: hash, courseKey: data.courseKey, observedAt: "2026-11-30T00:00:00Z",
    provenance: { state: "original", sourceLocator: data.sourceLocator }, state: "complete", inputRefs: [], evidenceRefs: [],
    producer: { pluginId: "fixture", version: "1", runId: "seed", release: "test" }, data });
  await vault.commitHead(source, null);
  const calls: { path: string; body: Record<string, unknown> }[] = [];
  const state = { response: "valid" as "valid" | "malformed-json" | "empty" | "refusal" | "transport-failure" };
  const http: typeof fetch = async (url, init) => {
    const path = String(url).replace("https://api.openai.com/v1/", ""), body = JSON.parse(String(init?.body));
    calls.push({ path, body });
    if (path === "responses/input_tokens") return Response.json({ input_tokens: 10 });
    assert.equal(path, "responses");
    assert.ok(db.sql.rows("SELECT * FROM action_audit WHERE outcome='allowed'").length > 0);
    assert.deepEqual(body.reasoning, { effort: "medium" });
    if (state.response === "malformed-json") return new Response("{broken provider JSON", { status: 200 });
    if (state.response === "transport-failure") throw new Error("synthetic transport interruption");
    const start = BODY.indexOf("시험 범위");
    const output = { categories: [{ kind: "exam", start, end: start + "시험 범위".length }],
      urgency: { level: "unspecified", spans: [] } };
    return Response.json({ id: `fixture-response-${calls.length}`, status: "completed", model: TERRA_MODEL,
      output: [{ type: "message", content: state.response === "refusal" ? [{ type: "refusal", refusal: "synthetic refusal" }]
        : [{ type: "output_text", text: state.response === "empty" ? "" : JSON.stringify(output) }] }],
      usage: { input_tokens: 10, output_tokens: 5 } });
  };
  const counter = new SqlitePaidCounter(db.sql, TENANT, () => "2026-11-30", { capUSD });
  const model = (meter = counter) => new TerraTestAdapter(TENANT, "fixture-key", {
    async resolve() { return "synthetic-test-key"; },
  }, meter, http, async () => {});
  const env = { VAULT: bucket, SQL: db.sql, MODEL: model(), MODEL_PROFILE_REVISION: "fixture-profile",
    NOTICE_POLICY_REVISION: "fixture-policy", RELEASE: "test" };
  const input: ClassifyNoticeInput = { tenantId: TENANT, userId: USER, runId: "run-1", source };
  const send = async (requestId: string, over: Partial<ClassifyNoticeInput> = {}, ports = env, actionId = "notice-digest.classify") => {
    const response = await digest.fetch(new Request("https://worker.fixture.invalid/actions", { method: "POST",
      headers: { "content-type": "application/json" }, body: JSON.stringify({ requestId, tenantId: TENANT, userId: USER,
        pluginId: "notice-digest", actionId, resourceRefs: [source], input: { ...input, ...over } }) }), ports);
    return { status: response.status, body: await response.json() };
  };
  const paid = () => calls.filter(call => call.path === "responses");
  return { vault, db, source, calls, state, counter, model, env, send, paid };
}

test("the real digest action persists classification through a shared paid model and a fresh composition reads it warm", async t => {
  const h = await setup(t);
  const first = await h.send("first");
  assert.equal(first.status, 200); assert.equal(first.body.ok, true); assert.equal(first.body.value.status, "classified");
  assert.equal(first.body.value.detail.generation.model, TERRA_MODEL);
  assert.equal(first.body.value.detail.generation.effort, "medium");
  assert.equal(first.body.value.dates.detail.candidates[0].status, "unresolved");
  assert.equal(first.body.value.dates.detail.candidates[0].date, null);
  assert.equal(h.paid().length, 1); assert.equal(h.counter.receipts().length, 1);
  assert.equal(h.counter.receipts()[0]?.status, "settled");
  assert.equal(h.counter.receipts()[0]?.accountedUSD, 0.00005);
  const warm = await h.send("warm", { runId: "new-run" }, { ...h.env, MODEL: h.model() });
  assert.deepEqual(warm.body, first.body); assert.equal(h.paid().length, 1); assert.equal(h.counter.receipts().length, 1);
  const rows = h.db.sql.rows("SELECT * FROM action_audit"); assert.equal(rows.length, 2);
  const audit = JSON.stringify(rows);
  for (const privateText of [BODY, TITLE, "시험 범위", "다음 시간", TERRA_MODEL])
    assert.equal(audit.includes(privateText), false, `audit contains private classification content: ${privateText}`);
  const stored = await h.vault.readRevision(first.body.value.classification as ArtifactRef);
  assert.deepEqual(stored?.data, first.body.value.detail);
});

test("real budget admission waits without a paid call, then a new store completes and persists the only model receipt", async t => {
  const h = await setup(t, 0.00001);
  const paused = await h.send("paused");
  assert.equal(paused.status, 200); assert.equal(paused.body.value.status, "waiting_budget");
  assert.equal(h.paid().length, 0); assert.equal(h.counter.receipts().length, 0);
  const dates = await h.vault.readHead(TENANT, `date-candidates/${h.source.artifactId}`); assert.ok(dates);
  assert.equal((await h.vault.listHeads(TENANT)).length, 2);
  const available = new SqlitePaidCounter(h.db.sql, TENANT, () => "2026-11-30");
  const env = { ...h.env, MODEL: h.model(available) };
  const resumed = await h.send("resumed", { runId: "resume" }, env);
  assert.equal(resumed.body.value.status, "classified");
  assert.equal(resumed.body.value.dates.digest.revisionId, dates.revisionId);
  assert.equal(available.receipts().length, 1); assert.equal(h.paid().length, 1);
  await h.send("warm", { runId: "warm" }, { ...env, MODEL: h.model(available) });
  assert.equal(available.receipts().length, 1); assert.equal(h.paid().length, 1);
});

for (const response of ["malformed-json", "empty", "refusal"] as const) {
  test(`a paid provider ${response} is persisted unresolved without inventing a receipt or purchasing again`, async t => {
    const h = await setup(t); h.state.response = response;
    const first = await h.send("provider-invalid");
    assert.equal(first.status, 200); assert.equal(first.body.value.status, "unresolved");
    assert.deepEqual(first.body.value.detail.outcome, { status: "unresolved", reason: "provider_invalid_output" });
    assert.equal(first.body.value.detail.generation, null);
    const stored = await h.vault.readRevision(first.body.value.classification as ArtifactRef);
    assert.deepEqual(stored?.data, first.body.value.detail);
    assert.equal(stored?.state, "partial");
    const receipts = h.counter.receipts(); assert.equal(receipts.length, 1);
    assert.equal(receipts[0]?.status, "unknown"); assert.equal(receipts[0]?.accountedUSD, null);
    assert.ok(receipts[0]!.boundUSD > 0);
    const calls = h.calls.length;
    const warm = await h.send("provider-invalid-warm", { runId: "new-run" }, { ...h.env, MODEL: h.model() });
    assert.deepEqual(warm.body, first.body);
    assert.equal(h.calls.length, calls); assert.equal(h.paid().length, 1);
    assert.deepEqual(h.counter.receipts(), receipts);
  });
}

test("a transport provider_failed keeps its debit but is not cached as an invalid classification", async t => {
  const h = await setup(t); h.state.response = "transport-failure";
  const failed = await h.send("transport-failed");
  assert.equal(failed.body.code, "execution_failed");
  assert.equal(h.counter.receipts()[0]?.status, "unknown");
  assert.equal((await h.vault.listHeads(TENANT)).length, 2);
  h.state.response = "valid";
  const retry = await h.send("transport-retry", { runId: "retry-run" }, { ...h.env, MODEL: h.model() });
  assert.equal(retry.body.value.status, "classified");
  assert.equal(h.paid().length, 2); assert.equal(h.counter.receipts().length, 2);
  assert.deepEqual(h.counter.receipts().map(receipt => receipt.status).sort(), ["settled", "unknown"]);
});

for (const withdrawn of ["source", "date", "classification"] as const) {
  test(`withdrawing the ${withdrawn} head after audit completion prevents worker disclosure`, async t => {
    const h = await setup(t), audit = new SqliteAudit(h.db.sql), complete = audit.complete.bind(audit);
    audit.complete = async (...args) => {
      await complete(...args);
      const target = withdrawn === "source" ? h.source.artifactId : withdrawn === "date"
        ? `date-candidates/${h.source.artifactId}`
        : (await h.vault.listHeads(TENANT)).find(ref => ref.artifactId.startsWith("notice-classification/"))?.artifactId;
      assert.ok(target);
      assert.equal(await h.vault.deleteHead(TENANT, target), true);
    };
    const env = { ...h.env, AUDIT: audit };
    const response = await h.send("withdraw-after-audit", {}, env);
    assert.equal(response.status, 403); assert.equal(response.body.ok, false);
    assert.equal(response.body.value, undefined);
    for (const privateText of [BODY, TITLE, "시험 범위", "다음 시간"])
      assert.equal(JSON.stringify(response.body).includes(privateText), false);
    assert.equal(h.paid().length, 1); assert.equal(h.counter.receipts().length, 1);
    assert.equal(h.db.sql.rows("SELECT execution FROM action_audit")[0]?.execution, "succeeded");
  });
}

test("worker identity tampering is denied before model dispatch and dates remain usable without MODEL", async t => {
  const h = await setup(t);
  for (const over of [{ userId: "other-student" }, { tenantId: "other-tenant" },
    { source: { ...h.source, tenantId: "other-tenant" } }]) {
    const denied = await h.send(JSON.stringify(over), over);
    assert.equal(denied.status, 403); assert.equal(denied.body.code, "permission_denied");
  }
  assert.equal(h.calls.length, 0); assert.equal(h.counter.receipts().length, 0);
  const { MODEL: _model, ...noModel } = h.env;
  const classify = await digest.fetch(new Request("https://worker.fixture.invalid/actions", { method: "POST",
    body: JSON.stringify({ requestId: "no-classifier", tenantId: TENANT, userId: USER, actionId: "notice-digest.classify",
      input: { tenantId: TENANT, userId: USER, runId: "test", source: h.source } }) }), noModel);
  assert.equal(classify.status, 404);
  assert.equal((await classify.json()).code, "unknown_action");
  const dates = await digest.fetch(new Request("https://worker.fixture.invalid/actions", { method: "POST",
    body: JSON.stringify({ requestId: "dates-only", tenantId: TENANT, userId: USER, pluginId: "notice-digest",
      actionId: "notice-digest.extract", resourceRefs: [h.source], input: { tenantId: TENANT, userId: USER, runId: "dates", source: h.source } }) }), noModel);
  assert.equal(dates.status, 200);
  assert.equal((await dates.json()).value.status, "extracted");
  assert.equal(h.calls.length, 0);
});
