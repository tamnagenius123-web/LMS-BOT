import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import type { TestContext } from "node:test";
import type { DomainPaidAction } from "../packages/contracts/src/domain-paid.js";
import { MAI_TRANSCRIBE_PRICING, MAI_TRANSCRIBE_PROFILE, MAI_TRANSCRIBE_UPPER_USD_PER_SECOND } from "../packages/providers/src/openrouter-speech.js";
import { ConnectionService } from "../packages/providers/src/connection-service.js";
import { TERRA_MODEL, TERRA_PRICING } from "../packages/providers/src/terra.js";
import { masterKeyFromEnv } from "../packages/vault/src/credentials.js";
import { nodeSqlitePort } from "../packages/vault/src/node-sqlite.js";
import { ProviderCredentialVault } from "../packages/vault/src/provider-credentials.js";
import { MemoryObjectStore } from "../packages/vault/src/memory-object-store.js";
import { VaultStore } from "../packages/vault/src/vault-store.js";
import { digestService } from "../workers/digest/src/index.js";
import { studyService } from "../workers/study/src/index.js";
import { mediaService } from "../workers/media/src/index.js";
import { UserSecretAuthority } from "../workers/gateway/src/durable/user-secret.js";
import { registerDomainPaidPolicy } from "../workers/gateway/src/durable/domain-paid-funding.js";
import { domainSpeechAudio } from "../workers/gateway/src/durable/domain-speech-audio.js";
import type { StudentCollectionAuthorityEnv } from "../workers/gateway/src/student-collection-authority.js";
import test from "node:test";
import { BAZE_CATALOG_REVISION } from "../packages/contracts/src/model-routing.js";
import { domainPaidReady, domainPaidGateway } from "../workers/gateway/src/domain-paid.js";
import type { StudentCollectionAuthority } from "../packages/contracts/src/student-collection.js";

const owner = "app:" + "9".repeat(32);
const profileDate = Date.parse("2026-12-02T00:00:00Z");
const authority: StudentCollectionAuthority = { tenantId: owner, userId: owner, generation: 1, sessionDigest: "1".repeat(64) };
const actionId = "notice-digest.classify";
// The BK11 grant pin: the deployment SSU connection under the owner's models.
const BAZE_PIN = { subBudgetUSD: 0.2, connectionId: "deployment-ssu-baze", credentialVersion: 1, routeRevision: 1,
  priceRevision: BAZE_CATALOG_REVISION, provider: "ssu-baze", reasoningEffort: "high",
  lowModel: "glm-5.3-flash", mediumModel: "deepseek-v4.1-flash", highModel: "deepseek-v4.1-flash",
  creditsPerUsd: 1000, maskingCreditsPerCall: 5 } as const;
test("an unbound broker cannot admit or dispatch paid work", async () => {
  assert.equal(await domainPaidReady({}, authority, actionId), false);
  const response = await domainPaidGateway({}).generate(authority, actionId, {
    tenantId: owner, requestId: "synthetic", task: "notice-extract", input: "sample", instructions: "classify",
    effort: "medium", maxOutputTokens: 200,
  });
  assert.deepEqual(response, { ok: false, code: "budget_wait" });
});

async function fixture(t: TestContext, opts: { baze?: boolean } = {}) {
  const db = nodeSqlitePort(); t.after(db.close);
  const objects = new MemoryObjectStore(), vault = new VaultStore(objects);
  let session = true, invalidateOnCount = false, bazeStatus = 200;
  const calls: string[] = [], bazePayloads: Record<string, unknown>[] = [];
  const http: typeof fetch = async (url, init) => {
    const path = new URL(String(url)).pathname; calls.push(path);
    if (path.endsWith("/input_tokens")) {
      if (invalidateOnCount) session = false;
      return Response.json({ input_tokens: 10 });
    }
    if (path.endsWith("/transcriptions")) return Response.json({ id: "fixture-audio", text: "sound",
      words: [{ word: "sound", start: 0, end: 0.5 }], usage: { cost: 0.0001 } });
    const bazeCall = path === "/v1/gateway/chat/completions";
    if (!bazeCall) assert.equal(path, "/v1/responses");
    const body = JSON.parse(String(init?.body));
    if (bazeCall) bazePayloads.push(body);
    if (bazeCall && bazeStatus !== 200) return Response.json({ error: { message: "fixture" } }, { status: bazeStatus });
    const input = JSON.parse(bazeCall ? body.messages[1].content : body.input);
    const output = input.stage === "outline" ? { units: [{ unitId: "unit1", header: "Unit", memberArtifactIds: ["member"], expectedSelfTest: 0, expectedCheckpoints: 0 }] }
      : input.stage === "unit" ? { cue: "cue", summary: "summary", readCheck: "review",
        blocks: [{ kind: "generated-interpretation", text: "summary", locator: "fixture://item",
          evidence: { tenantId: owner, artifactId: "member", revisionId: "r1", anchor: { kind: "body" } } }],
        selfTest: [], checkpoints: [], markers: [] }
      : input.stage === "final" ? { title: "Generated", overview: "Overview" }
      : { categories: [{ kind: "general", start: 0, end: 5 }], urgency: { level: "unspecified", spans: [] } };
    const text = JSON.stringify(output);
    // The real BAZE shape: no billing block; usage includes reasoning tokens.
    if (bazeCall) return Response.json({ id: "fixture-chatcmpl", object: "chat.completion", model: body.model,
      choices: [{ index: 0, finish_reason: "stop", message: { role: "assistant", content: text } }], metadata: null, moderation: null,
      usage: { prompt_tokens: 55, completion_tokens: 573, completion_tokens_details: { reasoning_tokens: 89 } } });
    return Response.json({ id: "synthetic-generation", status: "completed", model: TERRA_MODEL,
      output: [{ type: "message", content: [{ type: "output_text", text }] }], usage: { input_tokens: 10, output_tokens: 10 } });
  };
  const strings = { LMS_BOT_MASTER_KEY: Buffer.alloc(32, 1).toString("base64") };
  const keys = new ProviderCredentialVault(db.sql, masterKeyFromEnv(strings, "LMS_BOT_MASTER_KEY", "v1"));
  const routes = new ConnectionService(db.sql, { credentials: keys, checks: { async check() { return null; } } });
  for (const provider of ["openai", "openrouter"] as const) {
    const ref = { tenantId: owner, userId: owner, connectionId: provider };
    keys.store(ref, { kind: provider === "openai" ? "openai-api-key" : "openrouter-api-key", apiKey: "fixture-only" });
    routes.registerConnection({ ...ref, credentialKind: "api-key", provider, secretRef: provider,
      credentialVersion: 1, status: "active", routeRevision: 0, pricingRevision: provider === "openai" ? "test-rates" : MAI_TRANSCRIBE_PRICING.verifiedAt, capabilityObservations: {} });
    assert.equal(routes.switchRoute(owner, owner, provider === "openai" ? "generation" : "lecture-stt", provider).status, "switched");
  }
  if (opts.baze) { // The deployment SSU connection (SSU_API_KEY), as the operator registers it.
    const ref = { tenantId: owner, userId: owner, connectionId: "deployment-ssu-baze" };
    keys.store(ref, { kind: "ssu-baze-api-key", apiKey: "fixture-only" });
    routes.registerConnection({ ...ref, credentialKind: "api-key", provider: "ssu-baze", secretRef: "vault-ref:ssu-baze",
      credentialVersion: 1, status: "active", routeRevision: 0, pricingRevision: BAZE_CATALOG_REVISION, capabilityObservations: {} });
    assert.equal(routes.switchRoute(owner, owner, "generation", "deployment-ssu-baze").status, "switched");
  }
  const secret = new UserSecretAuthority(db.sql, strings, async id => id === owner, http, {
    sessionCurrent: async a => session && a.sessionDigest === authority.sessionDigest, audio: domainSpeechAudio(objects), now: () => profileDate,
  });
  await secret.studentBeginConnection(owner, owner, 1);
  await secret.studentSealCredential(owner, owner, { loginId: "synthetic-student", password: "fixture-only" }, 1);
  await secret.studentRecordVerification(owner, owner, "verified", null, 1);
  const env: StudentCollectionAuthorityEnv = {
    USER_SECRET: { idFromName: () => ({ toString: () => "secret" }), get: () => secret },
    STUDENT_CONNECTION: { connectionStatus: () => secret.studentConnectionStatus(owner, owner) },
    APP_SESSIONS: { readSession: async digest => session && digest === authority.sessionDigest ? {
      tenantId: owner, userId: owner, enabledCapabilities: ["read-source"], studentMemoryVerified: true,
      expiresAt: new Date(Date.now() + 60_000).toISOString(), revokedAt: null,
    } : null },
  };
  const grant = (actions: DomainPaidAction[]) => registerDomainPaidPolicy(db.sql, owner, {
    capUSD: 0.5, startsAtMs: profileDate - 1000, endsAtMs: profileDate + 60_000, actions,
    generation: opts.baze ? BAZE_PIN : { subBudgetUSD: 0.2, connectionId: "openai", credentialVersion: 1, routeRevision: 1,
      priceRevision: "test-rates", model: TERRA_MODEL, inputUpperPerMillion: TERRA_PRICING.inputUpperPerMillion,
      outputPerMillion: TERRA_PRICING.outputPerMillion },
    speech: { subBudgetUSD: 0.2, connectionId: "openrouter", credentialVersion: 1, routeRevision: 1,
      priceRevision: MAI_TRANSCRIBE_PRICING.verifiedAt, model: MAI_TRANSCRIBE_PROFILE.model, upperUSDPerSecond: MAI_TRANSCRIBE_UPPER_USD_PER_SECOND },
  });
  async function original(kind: string, id: string, data: unknown) {
    const ref = await vault.putArtifact({ tenantId: owner, artifactId: id, revisionId: "r1", kind, data,
      schemaVersion: "1", courseKey: "course", weekKey: "week", contentHash: "fixture-hash", observedAt: "2026-11-30T00:00:00Z", state: "complete",
      producer: { pluginId: "fixture", version: "1", runId: "seed", release: "test" },
      inputRefs: [], evidenceRefs: [], provenance: { state: "original", sourceLocator: "fixture://item" } });
    await vault.commitHead(ref, null); return ref;
  }
  const gateway = domainPaidGateway(env);
  const ports = { OBJECTS: objects, SQL: db.sql, DOMAIN_MODEL: gateway, DOMAIN_SPEECH: gateway, MODEL_PROFILE_REVISION: "test-model" };
  const send = (actionId: DomainPaidAction, input: unknown, requestId: string, a = authority) => {
    const service = actionId === "media-transcribe.transcribe" ? mediaService : actionId === "study-page-builder.build" ? studyService : digestService;
    return service.fetch(new Request("https://fixture.invalid/actions", { method: "POST", body: JSON.stringify({
      actionId, tenantId: owner, userId: owner, requestId, authority: a, input,
    }) }), ports);
  };
  return { env, calls, bazePayloads, setBazeStatus(status: number) { bazeStatus = status; }, grant, send, original, secret, objects, db, gateway, revokeOnCount() { invalidateOnCount = true; } };
}

test("a service-bound paid classification requires its own grant and debits the selected student's ledger", async t => {
  const f = await fixture(t);
  const source = await f.original("RawItem", "notice", { tenantId: owner, sourceId: "fixture", itemId: "notice", courseKey: "course",
    kind: "notice", modifiedAt: "2026-11-30T00:00:00Z", body: "hello students", title: "hello", bodyFetched: true, attachments: [], sourceLocator: "fixture://notice" });
  const input = { tenantId: owner, userId: owner, runId: "run1", source };
  f.grant(["study-page-builder.build"]);
  assert.equal(await domainPaidReady(f.env, authority, actionId), false);
  assert.equal((await (await f.send(actionId, input, "no-grant")).json()).value.status, "waiting_budget");
  assert.deepEqual(f.calls, []);
  f.grant([actionId]);
  assert.equal(await domainPaidReady(f.env, authority, actionId), true);
  assert.equal(await domainPaidReady(f.env, { ...authority, generation: 2 }, actionId), false);
  const mismatch = await f.send(actionId, input, "other", { ...authority, userId: "another" });
  assert.equal(mismatch.status, 404);
  assert.equal((await (await f.send(actionId, input, "funded")).json()).value.status, "classified");
  assert.equal((await (await f.send(actionId, input, "warm")).json()).value.status, "classified");
  assert.deepEqual(f.calls, ["/v1/responses/input_tokens", "/v1/responses"]);
  const usage = await f.secret.usage(owner, owner, "2026-12-02");
  assert.ok(usage.byRoute.generation! > 0);
});

test("study builds through the same binding with each approved generation stage accounted", async t => {
  const f = await fixture(t), action = "study-page-builder.build";
  f.grant([action]);
  const member = await f.original("RawItem", "member", { body: "synthetic material" });
  const input = { tenantId: owner, userId: owner, courseKey: "course", weekKey: "week", runId: "study-run", members: [member] };
  const built = await (await f.send(action, input, "study-build")).json();
  assert.equal(built.value.status, "draft");
  assert.deepEqual(built.value.detail.generation.calls.map((c: {task: string}) => c.task), ["study-outline", "study-unit", "study-final"]);
  assert.equal(f.db.sql.rows("SELECT * FROM paid_receipts WHERE route='generation' AND status='settled'").length, 3);
});

test("revoking the student session after the count prevents the billed generation", async t => {
  const f = await fixture(t); f.grant(["study-page-builder.build"]); f.revokeOnCount();
  const r = await f.gateway.generate(authority, "study-page-builder.build", { tenantId: owner,
    requestId: "synthetic/outline", task: "study-outline", effort: "high", maxOutputTokens: 100, instructions: "outline", input: "text" });
  assert.equal(r.ok, false); assert.deepEqual(f.calls, ["/v1/responses/input_tokens"]);
});

test("media's bound speech port reads a pinned chunk and charges once across identical passes", async t => {
  const f = await fixture(t), speech = "media-transcribe.transcribe";
  f.grant([speech]);
  const bytes = new Uint8Array([1, 2, 3]), sha256 = createHash("sha256").update(bytes).digest("hex");
  const detail = { courseKey: "course", itemId: "item", contentId: "content", index: 0, startSeconds: 0, endSeconds: 30,
    objectKey: "media-bytes/" + encodeURIComponent(owner) + "/" + sha256, sha256, byteSize: bytes.length };
  await f.objects.put(detail.objectKey, bytes);
  const chunk = await f.original("AudioChunk", "chunk", detail);
  const bundle = await f.original("MediaBundle", "bundle", { ...detail, audio: { chunks: [{ ...detail, chunk }] } });
  const input = { tenantId: owner, userId: owner, runId: "synthetic", bundle, profile: MAI_TRANSCRIBE_PROFILE };
  assert.equal(await domainPaidReady(f.env, authority, speech), true);
  assert.equal((await (await f.send(speech, input, "one")).json()).value.status, "completed");
  assert.equal((await (await f.send(speech, input, "two")).json()).value.chunks[0].status, "skipped");
  assert.deepEqual(f.calls, ["/api/v1/audio/transcriptions"]);
  const receipts = f.db.sql.rows("SELECT route,status,accounted_usd FROM paid_receipts");
  assert.deepEqual(receipts.map(r => ({ ...r })), [{ route: "lecture-stt", status: "settled", accounted_usd: 0.0001 }]);
});

const noticeInput = async (f: Awaited<ReturnType<typeof fixture>>) => ({ tenantId: owner, userId: owner, runId: "run1",
  source: await f.original("RawItem", "notice", { tenantId: owner, sourceId: "fixture", itemId: "notice", courseKey: "course",
    kind: "notice", modifiedAt: "2026-11-30T00:00:00Z", body: "hello students", title: "hello", bodyFetched: true, attachments: [], sourceLocator: "fixture://notice" }) });

test("a BAZE-pinned grant classifies through the deployment SSU connection and settles native credits", async t => {
  const f = await fixture(t, { baze: true });
  f.grant([actionId]);
  assert.equal(await domainPaidReady(f.env, authority, actionId), true);
  assert.equal((await (await f.send(actionId, await noticeInput(f), "baze-funded")).json()).value.status, "classified");
  assert.deepEqual(f.calls, ["/v1/gateway/chat/completions"]); // no Terra call, no token-count preflight
  assert.equal(f.bazePayloads[0]!.model, "deepseek-v4.1-flash"); // notice-extract is a medium-tier task
  assert.equal(f.bazePayloads[0]!.reasoning_effort, "high");
  const receipts = f.db.sql.rows("SELECT route,status,connection_id,native_amount,native_unit FROM paid_receipts");
  assert.deepEqual(receipts.map(r => ({ ...r })), [{ route: "generation", status: "settled",
    connection_id: "deployment-ssu-baze", native_amount: 5.7041, native_unit: "credits" }]);
});

test("exhausted BAZE credits refuse as budget_wait with no substitute route", async t => {
  const f = await fixture(t, { baze: true });
  f.grant([actionId]); f.setBazeStatus(402);
  const r = await f.gateway.generate(authority, actionId, { tenantId: owner, requestId: "synthetic/credits",
    task: "notice-extract", effort: "medium", maxOutputTokens: 100, instructions: "classify", input: "{}" });
  assert.deepEqual(r, { ok: false, code: "budget_wait" });
  assert.deepEqual(f.calls, ["/v1/gateway/chat/completions"]);
});

test("the grant's BAZE pin accepts only the owner models, the deployment connection and the measured rule", async t => {
  const f = await fixture(t, { baze: true });
  const bad = (over: Record<string, unknown>) => () => registerDomainPaidPolicy(f.db.sql, owner, {
    capUSD: 0.5, startsAtMs: 0, endsAtMs: 1, actions: [actionId], generation: { ...BAZE_PIN, ...over } as never });
  assert.throws(bad({ highModel: "claude-opus-5-5" }));
  assert.throws(bad({ lowModel: "deepseek-v4.1-flash" }));
  assert.throws(bad({ reasoningEffort: "medium" }));
  assert.throws(bad({ connectionId: "openai" }));
  assert.throws(bad({ maskingCreditsPerCall: 0 }));
  assert.throws(bad({ model: TERRA_MODEL })); // never both pins in one route
});
