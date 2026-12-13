import assert from "node:assert/strict";
import test from "node:test";
import { ObjectAudit } from "../packages/vault/src/object-audit.js";
import { digestService } from "../workers/digest/src/index.js";
import { CollectionNoticeClassification } from "../workers/gateway/src/collection-notice-classification.js";
import { collectorOverviewPort, requestCollectorAuthority } from "../workers/gateway/src/collector-overview.js";
import { authorityBrowserEnv, authorityStudentConnectionEnv } from "../workers/gateway/src/durable/authority-env.js";
import { domainPaidGateway } from "../workers/gateway/src/domain-paid.js";
import { readStoredNoticeClassification } from "../workers/digest/src/notice-classification.js";
import { studentCollectionFixture } from "./student-collection-fixture.js";
import type { StudentCollectionResult } from "../packages/contracts/src/student-collection.js";
import type { ArtifactRef } from "../packages/contracts/src/artifacts.js";
import type { DomainModelBinding } from "../packages/contracts/src/domain-paid.js";

function attachFundedDigest(f: ReturnType<typeof studentCollectionFixture>, ready = () => true) {
  const keys: string[] = [];
  const generate: DomainModelBinding["generate"] = async (authority, action, request) => {
    assert.equal(action, "notice-digest.classify");
    assert.equal(request.tenantId, authority.tenantId);
    keys.push(request.requestId);
    return { ok: true, value: { provider: "openai", model: "fixture", effort: request.effort,
      text: JSON.stringify({ categories: [{ kind: "general", start: 0, end: 2 }], urgency: { level: "unspecified", spans: [] } }),
      receipt: { providerRequestId: "fixture", inputTokens: 1, outputTokens: 1, accountedUSD: 0, accounting: "conservative-upper-bound" } } };
  };
  const secrets = f.env.USER_SECRET!;
  f.env.USER_SECRET = { ...secrets, get(id) {
    const original = secrets.get(id);
    return new Proxy(original, { get(target, prop) {
      if (prop === "domainPaidReady") return async () => ready();
      if (prop === "domainGenerate") return generate;
      const value = Reflect.get(target, prop);
      return typeof value === "function" ? value.bind(target) : value;
    } });
  } };
  f.env.DIGEST = { fetch: request => digestService.fetch(request, { OBJECTS: f.objects, AUDIT: new ObjectAudit(f.objects),
    DOMAIN_MODEL: domainPaidGateway(f.env), MODEL_PROFILE_REVISION: "test-only" }) };
  return keys;
}

test("student collect dispatches newly observed bodies through the digest and the session-bound model", async t => {
  const f = studentCollectionFixture(); t.after(f.close);
  const keys = attachFundedDigest(f);
  const cookie = await f.connect(), owner = await f.owner(cookie);
  const first = await (await f.request("/api/student/collect", cookie, {})).json();
  assert.equal(first.collection.result.status, "collected");
  assert.equal(keys.length, 2);
  assert.equal(new Set(keys).size, 2);
  assert.equal((await f.vault.listHeads(owner.tenantId)).filter(ref => ref.artifactId.startsWith("notice-classification-pointer/")).length, 2);
  f.reopen();
  assert.equal((await f.request("/api/student/collect", cookie, {})).status, 200);
  assert.equal(keys.length, 2);
});

test("the verified inbox resumes classification when funding becomes available and returns exact evidence", async t => {
  const f = studentCollectionFixture(); t.after(f.close);
  let funded = false;
  const keys = attachFundedDigest(f, () => funded);
  const cookie = await f.connect();
  const inbox = async (token: string) => {
    const response = await f.request("/api/student/inbox", token, { requestId: crypto.randomUUID() });
    assert.equal(response.status, 200);
    return (await response.json()).courses.flatMap((course: { items: unknown[] }) => course.items);
  };
  assert.equal((await f.request("/api/student/collect", cookie, {})).status, 200);
  const initial = await inbox(cookie);
  assert.equal(initial.length, 2);
  assert.ok(initial.every((item: { classification: unknown }) => item.classification === null));
  assert.equal(keys.length, 0);
  funded = true;
  assert.equal((await f.request("/api/student/inbox", undefined, { requestId: crypto.randomUUID() })).status, 401);
  assert.equal(keys.length, 0);
  await inbox(cookie);
  f.reopen();
  const resumed = await inbox(cookie);
  assert.equal(keys.length, 2);
  for (const row of resumed)
    assert.deepEqual(row.classification.categories, [{ kind: "general", evidence: { start: 0, end: 2, text: "합성" } }]);
  await inbox(cookie);
  assert.equal(keys.length, 2);
});

test("funded collection visits each published revision once across restart, parallel delivery and a lost response", async t => {
  const f = studentCollectionFixture(); t.after(f.close);
  const cookie = await f.connect();
  const owner = await f.owner(cookie);
  const receipt: StudentCollectionResult = (await (await f.request("/api/student/collect", cookie, {})).json()).collection.result;
  const current = requestCollectorAuthority(new Request("https://student-collection.invalid", { headers: { cookie } }), {
    ...authorityBrowserEnv(f.env), STUDENT_CONNECTION: authorityStudentConnectionEnv(f.env),
  });
  const overview = collectorOverviewPort(f.env.COLLECTOR!, current);
  const calls: { source: ArtifactRef; body: string }[] = [];
  let funded = false, dispatched = 0;
  const authority = await current(owner.tenantId, owner.userId);
  const open = () => new CollectionNoticeClassification(f.env.VAULT!, { async fetch(request) {
    const envelope = await request.clone().json();
    assert.deepEqual(envelope.authority, authority);
    dispatched++;
    const result = await digestService.fetch(request, { OBJECTS: f.objects, AUDIT: new ObjectAudit(f.objects),
      MODEL_PROFILE_REVISION: "test-profile", MODEL: { async generate(req) {
        const { body } = JSON.parse(req.input) as { body: string };
        calls.push({ source: envelope.input.source, body });
        return { provider: "openai", model: "fixture", effort: req.effort, text: JSON.stringify({
          categories: [{ kind: "general", start: 0, end: 2 }], urgency: { level: "unspecified", spans: [] },
        }), receipt: { providerRequestId: "synthetic", inputTokens: 1, outputTokens: 1, accountedUSD: 0, accounting: "conservative-upper-bound" } };
      } } });
    if (dispatched === 1) throw new Error("response lost");
    return result;
  } }, overview, async () => funded, async () => receipt);
  const authorize = async () => {};
  await open().run(authority, authorize, receipt);
  assert.equal(dispatched, 0);
  funded = true;
  await assert.rejects(open().run(authority, authorize, receipt), /response lost/);
  f.reopen();
  await Promise.all([open().run(authority, authorize), open().run(authority, authorize)]);
  await open().run(authority, authorize, receipt);
  assert.equal(dispatched, 2);
  assert.equal(calls.length, 2);
  for (const { source, body } of calls) {
    const stored = await readStoredNoticeClassification(f.vault, owner, source, body);
    assert.equal(stored?.categories[0]?.evidence.text, body.slice(0, 2));
  }
});

test("a partial round retries an unbound worker but never repeats an ambiguously billed budget wait", async t => {
  const f = studentCollectionFixture(); t.after(f.close);
  f.faults.set("synthetic-source-102", "unavailable");
  const cookie = await f.connect(), owner = await f.owner(cookie);
  const receipt: StudentCollectionResult = (await (await f.request("/api/student/collect", cookie, {})).json()).collection.result;
  assert.equal(receipt.status, "partial");
  const current = requestCollectorAuthority(new Request("https://student-collection.invalid", { headers: { cookie } }), {
    ...authorityBrowserEnv(f.env), STUDENT_CONNECTION: authorityStudentConnectionEnv(f.env),
  });
  const authority = await current(owner.tenantId, owner.userId), ids: string[] = [];
  const open = () => new CollectionNoticeClassification(f.env.VAULT!, { async fetch(request) {
    ids.push((await request.json()).requestId);
    return ids.length === 1 ? Response.json({ ok: false, code: "worker_unavailable" }, { status: 503 })
      : Response.json({ ok: true, value: { status: "waiting_budget", reason: "synthetic" } });
  } }, collectorOverviewPort(f.env.COLLECTOR!, current), async () => true, async () => receipt);
  const authorize = async () => { await current(owner.tenantId, owner.userId); };
  await assert.rejects(open().run(authority, authorize, receipt), /not admitted/);
  await open().run(authority, authorize);
  await open().run(authority, authorize);
  assert.equal(ids.length, 2);
  assert.equal(ids[0], ids[1]);
});
