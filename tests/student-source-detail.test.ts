import assert from "node:assert/strict";
import test, { type TestContext } from "node:test";
import gateway, { type GatewayEnv } from "../workers/gateway/src/index.js";
import { artifactRef, type Artifact } from "../packages/contracts/src/artifacts.js";
import type { RawItem } from "../packages/contracts/src/collection.js";
import { studentSourceDetailSchema, type StudentSourceDetailIntent } from "../packages/contracts/src/student-source-detail.js";
import { hashValue } from "../packages/core/src/collection.js";
import { NotebookSourceSetRepository } from "../packages/vault/src/learner-memory/notebooks.js";
import { ObservedNotebookOriginals } from "../packages/vault/src/learner-memory/notebook-originals.js";
import { nodeSqlitePort } from "../packages/vault/src/node-sqlite.js";
import { SqliteAudit } from "../packages/vault/src/sql-audit.js";
import { VaultStore } from "../packages/vault/src/vault-store.js";
import { r2ObjectStore } from "../workers/collector/src/r2-object-store.js";
import { readAppSession } from "../workers/gateway/src/browser-auth.js";
import { authorityBrowserEnv } from "../workers/gateway/src/durable/authority-env.js";
import { fakeR2Bucket } from "./fake-r2-bucket.js";
import { authorityFixture } from "./gateway-authority-fixture.js";

const origin = "https://fixture.invalid";
async function fixture(t: TestContext) {
  const authorities = authorityFixture(), { sql, close } = nodeSqlitePort();
  t.after(() => { authorities.close(); close(); });
  const bucket = fakeR2Bucket(), objects = r2ObjectStore(bucket), vault = new VaultStore(objects);
  const originals = new ObservedNotebookOriginals(objects, vault), audit = new SqliteAudit(sql);
  const env: GatewayEnv = { ...authorities.env, VAULT: bucket, AUDIT: audit,
    LMS_VERIFY: { verify: async () => ({ status: "verified" }) } };
  const connect = await gateway.fetch(new Request(origin + "/api/student/connect", { method: "POST",
    headers: { origin }, body: JSON.stringify({ loginId: "synthetic-detail-student", password: "synthetic-fixture" }) }), env);
  assert.equal(connect.status, 200);
  const cookie = connect.headers.get("set-cookie")!.split(";")[0]!;
  const sessions = authorityBrowserEnv(env).APP_SESSIONS!;
  const session = await readAppSession(cookie.split("=")[1]!, sessions);
  assert.ok(session?.studentMemoryVerified);
  const owner = { tenantId: session.tenantId, userId: session.userId };
  assert.match(owner.tenantId, /^app:[0-9a-f]{32}$/);
  const notebooks = new NotebookSourceSetRepository(objects, vault, null, owner, originals);
  const seed = async (id: string, changes: Partial<RawItem> = {}, occurredAt?: string, previous?: Artifact<RawItem>) => {
    const source: Artifact<RawItem> = { ...owner, artifactId: previous?.artifactId ?? "raw/course/" + id,
      revisionId: await hashValue([id, changes, occurredAt ?? null]), schemaVersion: "1", kind: "RawItem", state: "complete",
      courseKey: "course", observedAt: "2026-11-30T00:00:00Z", ...(occurredAt && { sourceOccurredAt: occurredAt }),
      contentHash: await hashValue([id, changes]), provenance: { state: "original", sourceLocator: "https://lms.fixture.invalid/notices/" + id },
      producer: { pluginId: "lms-watch", version: "1", release: "fixture", runId: "fixture-run" }, inputRefs: [], evidenceRefs: [],
      data: { tenantId: owner.tenantId, courseKey: "course", sourceId: "course", itemId: id,
        modifiedAt: "2026-11-20T00:00:00Z", kind: "notice", title: "Title only 12월 25일",
        sourceLocator: "https://lms.fixture.invalid/notices/" + id, body: "내일 제출.\n12월 1일 자정 마감. 다음 수업에 안내.",
        bodyFetched: true, attachments: [], ...changes } };
    await vault.putArtifact(source); await vault.commitHead(source, previous?.revisionId ?? null);
    await originals.observe(owner, source, async () => true);
    return source;
  };
  const source = await seed("one", {}, "2026-11-10T00:00:00Z");
  const saved = await notebooks.publishSourceSet({ tenantId: owner.tenantId, notebookId: "course-notebook", sources: [artifactRef(source)] });
  const intent: StudentSourceDetailIntent = { requestId: "detail-1", notebookId: saved.sourceSet.notebookId,
    sourceSetRevisionId: saved.sourceSet.revisionId, source: { artifactId: source.artifactId, revisionId: source.revisionId } };
  const send = async (override: object = {}, options: { cookie?: string; origin?: string; raw?: string; env?: GatewayEnv } = {}) => {
    const response = await gateway.fetch(new Request(origin + "/api/student/source-detail", { method: "POST",
      headers: { origin: options.origin ?? origin, cookie: options.cookie ?? cookie },
      body: options.raw ?? JSON.stringify({ ...intent, ...override }) }), options.env ?? env);
    return { status: response.status, body: await response.json(), headers: response.headers };
  };
  return { env, bucket, objects, vault, originals, notebooks, audit, sql, owner, cookie, sessions, seed, source, intent, send };
}

test("an app-issued verified student opens the exact complete original with body-only deterministic dates", async t => {
  const f = await fixture(t), response = await f.send();
  assert.equal(response.status, 200);
  assert.equal(response.headers.get("cache-control"), "private, no-store");
  const detail = studentSourceDetailSchema.parse(response.body);
  assert.equal(detail.body, f.source.data.body);
  assert.equal(detail.title, f.source.data.title);
  assert.deepEqual(detail.source, f.intent.source);
  assert.equal(detail.sourceUrl, f.source.data.sourceLocator);
  assert.equal(detail.observedAt, f.source.observedAt);
  assert.ok(detail.dates.some(date => date.date === "2026-11-11"));
  assert.ok(detail.dates.some(date => date.flags.includes("midnight-day-ambiguous")));
  assert.ok(detail.dates.some(date => date.status === "unresolved"));
  assert.ok(!detail.dates.some(date => date.date === "2026-12-25"), "title is not date evidence");
  for (const date of detail.dates) assert.equal(detail.body.slice(date.span.start, date.span.end), date.text);
  const auditText = JSON.stringify(f.sql.rows("SELECT * FROM action_audit"));
  for (const secret of [detail.body, detail.title, detail.source.artifactId, detail.sourceUrl!]) assert.ok(!auditText.includes(secret));
});

test("opening and reopening a selected historical original changes no artifacts or external services", async t => {
  const f = await fixture(t);
  await f.seed("later", { body: "A newer body is not the selected source." }, undefined, f.source);
  let writes = 0, calls = 0;
  const put = f.bucket.put.bind(f.bucket);
  f.bucket.put = async (...args) => { writes++; return put(...args); };
  t.mock.method(globalThis, "fetch", async () => { calls++; throw new Error("external call forbidden"); });
  for (let i = 0; i < 2; i++) {
    const response = await f.send();
    assert.equal(response.status, 200);
    assert.equal(response.body.body, f.source.data.body);
    assert.deepEqual(response.body.source, f.intent.source);
  }
  assert.equal(writes, 0); assert.equal(calls, 0);
});

test("assignments keep long HTML-looking text intact and use only source occurrence metadata for relative dates", async t => {
  const f = await fixture(t);
  for (const modifiedAt of ["2026-11-20T00:00:00Z", ""]) {
    const body = "<img src=x onerror=alert(1)>\n" + "원문 줄\n".repeat(2000) + "내일 제출. 12월 3일 오후 2시.";
    const source = await f.seed("assignment" + modifiedAt, { kind: "assignment", title: "<script>title</script>", body, modifiedAt });
    const saved = await f.notebooks.publishSourceSet({ tenantId: f.owner.tenantId, notebookId: f.intent.notebookId, sources: [artifactRef(source)] });
    const response = await f.send({ requestId: crypto.randomUUID(), sourceSetRevisionId: saved.sourceSet.revisionId,
      source: { artifactId: source.artifactId, revisionId: source.revisionId } });
    assert.equal(response.status, 200);
    const detail = studentSourceDetailSchema.parse(response.body);
    assert.equal(detail.body, body); assert.equal(detail.title, source.data.title); assert.equal(detail.kind, "assignment");
    const relative = detail.dates.find(date => date.text === "내일");
    assert.ok(relative);
    assert.equal(relative.status, modifiedAt ? "resolved" : "unresolved");
    assert.equal(relative.date, modifiedAt ? "2026-11-21" : null);
  }
});

test("source links omit unsafe schemes and credential-bearing locators", async t => {
  const f = await fixture(t);
  const safe = "https://lms.fixture.invalid/notices/one?page=1";
  for (const sourceLocator of [safe, "http://lms.fixture.invalid/", "javascript:alert(1)",
    "https://user:secret@lms.fixture.invalid/", "https://lms.fixture.invalid/?access_token=hidden",
    "https://lms.fixture.invalid/?%73ession=hidden", "https://lms.fixture.invalid/?access_key=hidden",
    "https://lms.fixture.invalid/?ticket=hidden", "https://lms.fixture.invalid/?code=hidden", "https://lms.fixture.invalid/#hidden"]) {
    const source = await f.seed("url" + sourceLocator, { sourceLocator });
    const saved = await f.notebooks.publishSourceSet({ tenantId: f.owner.tenantId, notebookId: f.intent.notebookId, sources: [artifactRef(source)] });
    const response = await f.send({ requestId: crypto.randomUUID(), sourceSetRevisionId: saved.sourceSet.revisionId,
      source: { artifactId: source.artifactId, revisionId: source.revisionId } });
    assert.equal(response.status, 200);
    assert.equal(response.body.sourceUrl, sourceLocator === safe ? safe : null);
  }
});

test("source detail refuses foreign origin, unverified authority and client-supplied identity or content", async t => {
  const f = await fixture(t);
  assert.equal((await f.send({}, { cookie: "" })).status, 401);
  assert.equal((await f.send({}, { origin: "https://other.invalid" })).status, 403);
  assert.equal((await f.send({}, { raw: "{" })).status, 400);
  for (const override of [{ userId: "other" }, { tenantId: "ssu" }, { body: "injected" }, { sourceUrl: "https://other.invalid" }])
    assert.equal((await f.send(override)).status, 400);
  const current = await readAppSession(f.cookie.split("=")[1]!, f.sessions);
  assert.ok(current);
  for (const override of [{ studentMemoryVerified: undefined }, { enabledCapabilities: [] }]) {
    const response = await f.send({}, { env: { ...f.env, APP_SESSIONS: { readSession: async () => ({ ...current, ...override }) } } });
    assert.equal(response.status, 403); assert.deepEqual(response.body, {});
  }
  const foreign = await f.send({}, { env: { ...f.env, APP_SESSIONS: { readSession: async () => ({ ...current, userId: "another-owner" }) } } });
  assert.equal(foreign.status, 404); assert.deepEqual(foreign.body, {});
});

test("detail requires the current notebook revision and the exact selected original", async t => {
  const f = await fixture(t);
  assert.equal((await f.send({ sourceSetRevisionId: "obsolete" })).status, 409);
  assert.equal((await f.send({ requestId: "wrong-source", source: { ...f.intent.source, revisionId: "another-revision" } })).status, 404);
  const unselected = await f.seed("unselected");
  assert.equal((await f.send({ requestId: "unselected", source: { artifactId: unselected.artifactId, revisionId: unselected.revisionId } })).status, 404);
  const material = await f.seed("material", { kind: "material" });
  const saved = await f.notebooks.publishSourceSet({ tenantId: f.owner.tenantId, notebookId: f.intent.notebookId, sources: [artifactRef(material)] });
  assert.equal((await f.send({ requestId: "material", sourceSetRevisionId: saved.sourceSet.revisionId,
    source: { artifactId: material.artifactId, revisionId: material.revisionId } })).status, 404);
});

for (const withdrawn of ["source", "grant", "selection", "session"] as const) {
  test(`withdrawn ${withdrawn} after audit completion discloses no original`, async t => {
    const f = await fixture(t), complete = f.audit.complete.bind(f.audit);
    let revoked = false;
    if (withdrawn === "session") f.env.APP_SESSIONS = { readSession: async (...args) => revoked ? null : f.sessions.readSession(...args) };
    f.audit.complete = async (...args) => {
      await complete(...args);
      if (withdrawn === "source") await f.vault.deleteHead(f.owner.tenantId, f.source.artifactId);
      if (withdrawn === "grant") for (const key of await f.objects.list("memory/" + encodeURIComponent(f.owner.tenantId) + "/observed-originals/")) await f.objects.delete(key);
      if (withdrawn === "selection") await f.notebooks.publishSourceSet({ tenantId: f.owner.tenantId, notebookId: f.intent.notebookId, sources: [] });
      revoked = true;
    };
    const response = await f.send();
    assert.ok(revoked);
    assert.equal(response.status, withdrawn === "session" ? 403 : withdrawn === "selection" ? 409 : 404);
    assert.deepEqual(response.body, {});
  });
}

test("a session withdrawn at the final original read cannot disclose the hydrated body", async t => {
  const f = await fixture(t);
  let revoked = false, auditDone = false;
  f.env.APP_SESSIONS = { readSession: async (...args) => revoked ? null : f.sessions.readSession(...args) };
  const complete = f.audit.complete.bind(f.audit), get = f.bucket.get.bind(f.bucket);
  f.audit.complete = async (...args) => { await complete(...args); auditDone = true; };
  f.bucket.get = async key => {
    const result = await get(key);
    if (auditDone && key.startsWith("obj/")) revoked = true;
    return result;
  };
  const response = await f.send();
  assert.ok(revoked); assert.equal(response.status, 403); assert.deepEqual(response.body, {});
});

test("a selection replaced during the last original body read cannot disclose the old selection", async t => {
  const baseline = await fixture(t), probeComplete = baseline.audit.complete.bind(baseline.audit);
  const probeGet = baseline.bucket.get.bind(baseline.bucket);
  let completed = false, reads = 0;
  baseline.audit.complete = async (...args) => { await probeComplete(...args); completed = true; };
  baseline.bucket.get = async key => { if (completed && key.startsWith("obj/")) reads++; return probeGet(key); };
  assert.equal((await baseline.send()).status, 200);
  assert.ok(reads > 0);
  const f = await fixture(t), complete = f.audit.complete.bind(f.audit), get = f.bucket.get.bind(f.bucket);
  let auditDone = false, observed = 0, replaced = false;
  f.audit.complete = async (...args) => { await complete(...args); auditDone = true; };
  f.bucket.get = async key => {
    const result = await get(key);
    if (auditDone && key.startsWith("obj/") && ++observed === reads) {
      replaced = true;
      await f.notebooks.publishSourceSet({ tenantId: f.owner.tenantId, notebookId: f.intent.notebookId, sources: [] });
    }
    return result;
  };
  const response = await f.send();
  assert.ok(replaced); assert.equal(response.status, 409); assert.deepEqual(response.body, {});
});
