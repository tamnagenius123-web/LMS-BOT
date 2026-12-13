import assert from "node:assert/strict";
import test from "node:test";
import type { ModelPort } from "../packages/contracts/src/model.js";
import type { ProviderCredentialPayload } from "../packages/contracts/src/provider-credentials.js";
import type { StudentCollectionAuthority } from "../packages/contracts/src/student-collection.js";
import { ConnectionService, documentedValidationChecks } from "../packages/providers/src/connection-service.js";
import { masterKeyFromBase64 } from "../packages/vault/src/credentials.js";
import { nodeSqlitePort } from "../packages/vault/src/node-sqlite.js";
import { ProviderCredentialVault } from "../packages/vault/src/provider-credentials.js";
import { isAppTenant } from "../workers/gateway/src/durable/authority-scope.js";
import { studentCollectionAuthority } from "../workers/gateway/src/student-collection-authority.js";
import { LMS_VERIFICATION_BLOCKED_REASON } from "../workers/gateway/src/student-connection.js";
import { studyService } from "../workers/study/src/index.js";
import { kstCollectionWeek } from "../workers/study/src/round-evidence.js";
import { COLLECTION_NOTICE, studentCollectionFixture } from "./student-collection-fixture.js";

// BE05 — Scenario integration acceptance, Scenarios A and B (Astra Round 4 delta §5.2, §5.3, §8).
// The gateway, collector, digest and study workers run in process through their real fetch handlers.
// Bindings (docs/acceptance/BE05.md): the school (LMS verification, timetable capture, course pages), the
// generation model and the provider's model-list endpoint are deterministic fixtures. The live school account
// and the owner's BAZE key are not authorized for this lane, and no live result is claimed here.

const SYNTHETIC_OPENAI: ProviderCredentialPayload = { kind: "openai-api-key", apiKey: "synthetic-be05-provider-key" };

// Deterministic study model: outlines every member, cites the first source of each unit.
const studyModel: ModelPort = { async generate(request) {
  const payload = JSON.parse(request.input);
  let value: unknown = { title: "Study draft", overview: "Summary" };
  if (request.task === "study-outline") value = { units: [{ unitId: "one", header: "Evidence",
    memberArtifactIds: payload.members.map((m: { artifactId: string }) => m.artifactId), expectedSelfTest: 0, expectedCheckpoints: 0 }] };
  if (request.task === "study-unit") {
    const source = payload.sources[0];
    value = { cue: "Review", blocks: [{ kind: "body", text: "Review the reading", locator: source.locator,
      evidence: { artifactId: source.artifactId, revisionId: source.revisionId, anchor: { kind: "body" } } }],
      summary: "Summary", readCheck: "Ready?", selfTest: [], checkpoints: [], markers: [] };
  }
  return { provider: "openai", model: "be05-fixture", effort: request.effort, text: JSON.stringify(value),
    receipt: { providerRequestId: request.requestId, inputTokens: 1, outputTokens: 1, accountedUSD: 0, accounting: "conservative-upper-bound" } };
} };

// §5.2 "Web app → Gateway → UserIdentityDO → UserSecretDO → provider connection validation → LMS authentication →
// course inventory → workspace assembly"; §8 T5 onboarding: "Tenant identity and provider/LMS connection readback".
test("BE05 Scenario A: first-run onboarding reads back the tenant identity, LMS and provider connections, and the course workspace", async t => {
  const f = studentCollectionFixture(); t.after(f.close);
  // Before connecting there is no tenant context: the workspace refuses and the status read is unconnected.
  assert.equal((await f.request("/api/student/overview")).status, 401);
  assert.equal((await (await f.request("/api/student/connection")).json()).state, "unconnected");

  const cookie = await f.connect(), owner = await f.owner(cookie);
  assert.ok(isAppTenant(owner.tenantId), "a new login gets its own application tenant");
  const status = await (await f.request("/api/student/connection", cookie)).json();
  assert.equal(status.state, "connected");
  assert.equal(status.credential, "sealed");
  assert.equal(status.verification.status, "verified");
  assert.equal(status.loginId, "synthetic-student");
  assert.equal(JSON.stringify(status).includes("synthetic-password"), false, "the sealed credential never reads back");
  // Authentication itself assembles nothing: the workspace is built from the first collection only.
  assert.deepEqual(await f.vault.listHeads(owner.tenantId), []);

  // Provider connection validation for the same tenant identity (BE04 connection service; model-list fixture).
  const { sql, close } = nodeSqlitePort(); t.after(close);
  const calls: string[] = [];
  const providers = new ConnectionService(sql, {
    credentials: new ProviderCredentialVault(sql, masterKeyFromBase64(Buffer.alloc(32, 5).toString("base64"), "be05-v1")),
    checks: documentedValidationChecks((async (input: unknown) => {
      calls.push(String(input));
      return new Response(JSON.stringify({ data: [] }), { status: 200 });
    }) as unknown as typeof fetch),
  });
  assert.ok(providers.statusReadback(owner.tenantId, owner.userId).gaps.some(g => g.capability === "generation" && g.code === "no_connection"));
  const ref = { ...owner, connectionId: "be05-openai" };
  new ProviderCredentialVault(sql, masterKeyFromBase64(Buffer.alloc(32, 5).toString("base64"), "be05-v1")).store(ref, SYNTHETIC_OPENAI);
  providers.registerConnection({ connectionId: ref.connectionId, tenantId: owner.tenantId, userId: owner.userId,
    provider: "openai", credentialKind: "api-key", secretRef: ref.connectionId, credentialVersion: 1, status: "active",
    capabilityObservations: {}, pricingRevision: null, routeRevision: 0 });
  assert.equal((await providers.validateConnection(owner.tenantId, owner.userId, ref.connectionId)).outcome, "verified");
  assert.deepEqual(calls, ["https://api.openai.com/v1/models"], "validation reads the model list and buys no generation");
  const generation = providers.statusReadback(owner.tenantId, owner.userId).connections[0]!.capabilities
    .find(c => c.capability === "generation")!;
  assert.equal(generation.effective, "ready");
  assert.deepEqual(providers.listConnections("app:" + "f".repeat(32), "app:" + "f".repeat(32)), [], "another tenant sees no connection");

  // Course inventory → workspace assembly, read back through the same session.
  const collected = await (await f.request("/api/student/collect", cookie, {})).json();
  assert.equal(collected.collection.result.status, "collected");
  const overview = await (await f.request("/api/student/overview", cookie)).json();
  assert.equal(overview.status, "ready");
  assert.equal(overview.courses.length, 2);
  assert.ok((await f.vault.listHeads(owner.tenantId)).length > 0);
});

// §5.2 "If the school login is unavailable, manual source/recording upload remains a degraded path."
// The production binding today is the blocked verifier (BA12.1 waits on BA11), exercised here unmodified.
test("BE05 Scenario A: with school login unavailable no identity, secret or session is written", async t => {
  const f = studentCollectionFixture(); t.after(f.close);
  delete f.env.LMS_VERIFY;
  const response = await f.request("/api/student/connect", undefined, { loginId: "synthetic-student", password: "synthetic-password" });
  assert.equal(response.status, 200);
  assert.equal(response.headers.get("set-cookie"), null);
  const view = await response.json();
  assert.equal(view.state, "unconnected");
  assert.equal(view.credential, "absent");
  assert.equal(view.verification.status, "unavailable");
  assert.equal(view.verification.reason, LMS_VERIFICATION_BLOCKED_REASON);
});

test("BE05 Scenario A: with school login unavailable a manual recording upload still has a tenant to land in",
  { todo: "red: no LMS-independent app session exists, so the §5.2 degraded manual-upload path is unreachable (issue #964)" },
  async t => {
    const f = studentCollectionFixture(); t.after(f.close);
    delete f.env.LMS_VERIFY;
    const response = await f.request("/api/student/connect", undefined, { loginId: "synthetic-student", password: "synthetic-password" });
    const cookie = response.headers.get("set-cookie")?.split(";")[0];
    const upload = await f.request("/api/student/recordings", cookie, {});
    assert.notEqual(upload.status, 401, "the degraded path must reach an authenticated tenant");
  });

// §5.3 "Weekly trigger / user request → Collector fan-out across courses → Digest notice processing → … →
// Study-page generation → delivery"; §8 T5 weekly study: "Seven-course partial-failure recovery and study-page
// production". Human gate: "final publication approval" — drafts stay drafts until the student confirms.
test("BE05 Scenario B: a seven-course week recovers from partial failure and produces one study draft per course", async t => {
  const f = studentCollectionFixture({ courses: 7 }); t.after(f.close);
  const cookie = await f.connect(), owner = await f.owner(cookie);
  const secrets = f.env.USER_SECRET!;
  // The payer is a fixture: the generation grant is available. The gateway still checks the session authority.
  f.env.USER_SECRET = { ...secrets, get(id) {
    const secret = secrets.get(id);
    return new Proxy(secret, { get(target, key) {
      if (key === "domainPaidReady") return async (a: StudentCollectionAuthority, action: string) =>
        action === "study-page-builder.build" && await studentCollectionAuthority(f.env).current(a);
      const value = Reflect.get(target, key, target);
      return typeof value === "function" ? value.bind(target) : value;
    } });
  } };
  let built = 0;
  f.env.STUDY = { async fetch(request) { built++; return studyService.fetch(request, { VAULT: f.env.VAULT, MODEL: studyModel }); } };
  const collect = async () => (await (await f.request("/api/student/collect", cookie, {})).json()).collection;

  // Round 1: two of seven courses fail. Successes are kept; no study page is published from a partial week.
  f.faults.set("synthetic-source-103", "unavailable");
  f.faults.set("synthetic-source-106", "unavailable");
  const first = await collect();
  assert.equal(first.status, "blocked");
  assert.equal(first.result.status, "partial");
  assert.deepEqual(first.result.courses.map((c: { status: string }) => c.status),
    ["collected", "collected", "failed", "collected", "collected", "failed", "collected"]);
  assert.equal((await f.originals.listRefs(owner)).refs.length, 5);
  assert.equal(built, 0);

  // Round 2: recovery re-reads only the two failed courses and the week commits.
  f.faults.clear(); f.calls.length = 0;
  const second = await collect();
  assert.equal(second.status, "committed");
  assert.equal(second.result.status, "collected");
  assert.deepEqual([...new Set(f.calls.map(c => c.target.sourceId))].sort(), ["synthetic-source-103", "synthetic-source-106"]);
  assert.equal((await f.originals.listRefs(owner)).refs.length, 7);

  // Notice processing reads the collected body (the original stays traceable to its source locator).
  const refs = (await f.originals.listRefs(owner)).refs;
  const bodies = await Promise.all(refs.map(async ref => (await f.originals.readObserved(owner, ref))!.data));
  const lab = bodies.find(b => b.sourceLocator.endsWith("/synthetic-source-101"));
  assert.equal(lab?.body, COLLECTION_NOTICE);

  // Study-page production: one draft per course, each citing exactly the collected original it came from.
  const drafts = (await (await f.request("/api/student/study-drafts", cookie, { action: "list", requestId: "be05-b" })).json()).drafts;
  assert.equal(drafts.length, 7);
  assert.equal(built, 7);
  for (const draft of drafts) {
    assert.equal(draft.state, "draft", "publication waits for the student's approval");
    assert.equal(draft.weekKey, kstCollectionWeek(second.result.finishedAt));
    assert.equal(draft.sourceMap.length, 1);
    assert.ok(await f.originals.readObserved(owner, { tenantId: owner.tenantId, ...draft.sourceMap[0] }));
  }
  // The student approves one draft; the rest stay drafts. A repeated weekly trigger does not rebuild the semester.
  assert.equal((await f.request("/api/student/study-drafts", cookie,
    { action: "confirm", requestId: crypto.randomUUID(), draft: drafts[0].draft })).status, 200);
  assert.equal((await collect()).status, "committed");
  assert.equal(built, 7);
});
