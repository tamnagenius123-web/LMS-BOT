import assert from "node:assert/strict";
import { DatabaseSync } from "node:sqlite";
import { readFileSync } from "node:fs";
import test from "node:test";
import { BAZE_IMAGE_MODEL, type ProviderConnection } from "../packages/contracts/src/provider-connection.js";
import type { ImageBillingProfile } from "../packages/contracts/src/image-billing.js";
import type { Decision, DecisionPort, DecisionRequest, ModelRequest, ModelResult } from "../packages/contracts/src/model.js";
import type { StudyCandidate, StudyDeadline } from "../packages/contracts/src/study-plan.js";
import type { TaskEnvelope, TaskStage } from "../packages/contracts/src/task-envelope.js";
import { verifyArtifacts, type ArtifactEntry } from "../packages/core/src/artifact-verify.js";
import { hashValue } from "../packages/core/src/collection.js";
import { addRefinement, applyGates, deliveryStatus, MANDATORY_GATES, openDelivery } from "../packages/core/src/progressive-delivery.js";
import { exportSlides } from "../packages/core/src/slide-export.js";
import type { SlideTheme } from "../packages/core/src/slide-html.js";
import { planStudy } from "../packages/core/src/study-plan.js";
import { generateImage } from "../packages/providers/src/image-generation.js";
import { MemoryObjectStore } from "../packages/vault/src/memory-object-store.js";
import { nodeSqlitePort } from "../packages/vault/src/node-sqlite.js";
import { SqlitePaidCounter } from "../packages/vault/src/paid-counter.js";
import { courseKeyOf, TimetableStore } from "../workers/collector/src/timetable.js";
import { timetableOverviewPort } from "../workers/collector/src/student-timetable-overview.js";
import { authorityName } from "../workers/gateway/src/durable/authority-scope.js";
import type { DoStorageLike } from "../workers/gateway/src/durable/do-sql.js";
import { UserRuntimeDO } from "../workers/gateway/src/durable/user-runtime-do.js";
import { bindStudy } from "./fixtures/be05/harness.js";
import { studentCollectionFixture } from "./student-collection-fixture.js";
import { DETAIL_BODY, sourceDetailFixture } from "./student-source-detail-fixture.js";
import { asRpc } from "./secret-rpc.js";

// BE05 — Scenario integration acceptance, Scenarios C, D and E (Astra Round 4 delta §5.4–§5.6, §8).
// Real code: gateway/collector/digest/study fetch handlers, UserRuntimeDO (OR02), AR04 verification, PD01 delivery,
// slide export and the BAZE image broker. Fixtures: the school, the Decider, the generation model and the image
// port. No live school account or BAZE key is used, and no live result is claimed (docs/acceptance/BE05.md).

const sha = async (bytes: Uint8Array<ArrayBuffer>) =>
  [...new Uint8Array(await crypto.subtle.digest("SHA-256", bytes))].map(b => b.toString(16).padStart(2, "0")).join("");

// §5.4 "Exam-week request → seven-course inventory → deadline extraction → study material retrieval → prioritized
// revision plan → study material generation → delivery"; §8 T5 exam week: "Multi-course fan-out and verified
// revision output". Human gate: "User chooses priorities and approves the final plan".
test("BE05 Scenario C: exam week fans out over courses, plans by body-extracted deadlines and verifies the revision output", async t => {
  const f = studentCollectionFixture({ courses: 3, bodies: {
    "101": "기말고사는 2099년 6월 15일 오전 10시에 실시합니다.",
    "102": "기말 프로젝트 발표는 2099년 6월 10일입니다.",
    "103": "기말고사는 2099년 6월 20일에 봅니다.",
  } }); t.after(f.close);
  const cookie = await f.connect(), owner = await f.owner(cookie);
  // The SYN-103 study build fails once: the output must then fail verification, not be reported as complete.
  let failOnce = true;
  const study = bindStudy(f, body => {
    if (failOnce && body.includes("SYN-103")) { failOnce = false; return true; }
    return false;
  });
  const first = (await (await f.request("/api/student/collect", cookie, {})).json()).collection;
  assert.equal(first.result.status, "collected");
  assert.equal(first.result.courses.length, 3);

  // Deadline extraction reads the notice bodies through the real digest (the calendar route).
  let page = await (await f.request("/api/student/calendar", cookie, { action: "list", requestId: crypto.randomUUID() })).json();
  if (page.pending) page = await (await f.request("/api/student/calendar", cookie, { action: "list", requestId: crypto.randomUUID() })).json();
  const deadlines: StudyDeadline[] = page.events.map((e: StudyDeadline) => ({ courseKey: e.courseKey, eventKey: e.eventKey, status: e.status, date: e.date }));
  assert.deepEqual(deadlines.map(d => [d.courseKey, d.date, d.status]).sort(), [
    ["2099-1/SYN-101/01", "2099-06-15", "confirmed"], ["2099-1/SYN-102/01", "2099-06-10", "confirmed"],
    ["2099-1/SYN-103/01", "2099-06-20", "confirmed"]]);
  for (const event of page.events) assert.equal(event.source.tenantId, owner.tenantId, "each deadline traces to its own notice");

  // Prioritized plan. Without a Decider the plan falls closed to the student's choice (the human gate).
  const candidates: StudyCandidate[] = deadlines.map((d, i) => ({ id: d.courseKey, topic: "final " + i, courseKey: d.courseKey, syllabusOrder: 1 }));
  const input = { tenantId: owner.tenantId, runId: "be05-c", today: "2099-06-01", candidates, logs: [], items: [], deadlines, memory: [] };
  assert.equal((await planStudy(input, { port: null })).status, "user_choice_required");
  const decider: DecisionPort = { async choose(request: DecisionRequest): Promise<Decision> {
    const state = request.state as { candidates: { id: string; nextDeadline: { date: string } | null }[] };
    const open = state.candidates.filter(c => request.choices.some(choice => choice.id === c.id));
    open.sort((a, b) => (a.nextDeadline?.date ?? "9").localeCompare(b.nextDeadline?.date ?? "9"));
    return { choiceId: open[0]!.id, rationale: "earliest confirmed deadline",
      receipt: { providerRequestId: request.requestId, inputTokens: 1, outputTokens: 1, accountedUSD: 0, accounting: "conservative-upper-bound" } };
  } };
  const plan = await planStudy(input, { port: decider });
  assert.equal(plan.status, "decided");
  assert.deepEqual(plan.order.map(s => s.candidateId), ["2099-1/SYN-102/01", "2099-1/SYN-101/01", "2099-1/SYN-103/01"]);

  // Verified revision output (AR04): the drafts the student sees are the claim; the vault heads are the readback;
  // every planned course is a source that must be covered.
  const verify = async () => {
    const drafts = (await (await f.request("/api/student/study-drafts", cookie, { action: "list", requestId: crypto.randomUUID() })).json()).drafts;
    const manifest: ArtifactEntry[] = drafts.map((d: { draft: { artifactId: string; revisionId: string } }) =>
      ({ path: d.draft.artifactId, sha256: d.draft.revisionId }));
    const week = drafts[0].weekKey;
    const sources = plan.order.map(s => `study-page/${s.candidateId}/${week}`);
    const tree: ArtifactEntry[] = [];
    for (const path of sources) {
      const head = await f.vault.headRevision(owner.tenantId, path);
      if (!head) continue;
      const artifact = await f.vault.readRevision({ tenantId: owner.tenantId, artifactId: path, revisionId: head });
      assert.ok(artifact, "a head always reads back");
      assert.equal(artifact.contentHash, await hashValue(artifact.data), "the stored body matches its content hash");
      tree.push({ path, sha256: head });
    }
    return verifyArtifacts(manifest, tree, sources);
  };
  const partial = await verify();
  assert.equal(partial.ok, false);
  assert.deepEqual(partial.uncoveredSources.map(p => p.split("/")[2]), ["SYN-103"]);
  assert.equal(study.refused, 1);

  // The next round resumes the missed course only; the output then verifies.
  const builtBefore = study.built;
  assert.equal((await (await f.request("/api/student/collect", cookie, {})).json()).collection.status, "committed");
  assert.equal(study.built, builtBefore + 1);
  const complete = await verify();
  assert.deepEqual([complete.ok, complete.missing, complete.hashMismatch], [true, [], []]);
});

// §5.5 "Assignment prompt → … → first usable draft → verification → refined artifact"; §8 T5 deadline crunch:
// "First draft plus asynchronous quality revision"; "The agent never submits the result."
async function assignmentFixture() {
  const term = "2099-1", courseCode = "SYN", section = "01", courseId = courseKeyOf(term, courseCode, section);
  const f = await sourceDetailFixture(courseId, "assignment");
  const timetable = new TimetableStore(f.vault, { now: () => "2099-01-01T00:00:00Z", release: "fixture" });
  await timetable.sync({ ...f.owner, term, syncId: crypto.randomUUID(),
    capture: { sourceLocator: "fixture:course", records: [{ courseCode, section, title: "Synthetic", meetings: [] }] },
    mappings: [{ term, courseCode, section, service: "canvas", sourceId: "canvas/course" }] });
  f.env.STUDENT_OVERVIEW = timetableOverviewPort(timetable, term);
  const secret = f.env.USER_SECRET!.get(f.env.USER_SECRET!.idFromName(await authorityName("secret", f.owner.tenantId)));
  return { ...f, secret, intent: { courseId, assignment: { artifactId: f.source.artifactId, revisionId: f.source.revisionId } } };
}

test("BE05 Scenario D: a first usable assignment draft is delivered from the body, refinement never removes it, and nothing is submitted", async t => {
  const f = await assignmentFixture(); t.after(f.close);
  const route = "/api/student/assignment-drafts";
  t.mock.method(f.secret, "assignmentDraftReady", async () => true);
  const quote = "기말고사 안내", start = DETAIL_BODY.indexOf(quote);
  const generate = t.mock.method(f.secret, "generateAssignmentDraft", asRpc(async (_t: string, _u: string, req: ModelRequest): Promise<ModelResult> => ({
    provider: "openai", model: "be05-fixture", effort: req.effort,
    text: JSON.stringify({ body: "Synthetic first draft.", evidence: [{ start, end: start + quote.length, text: quote }] }),
    receipt: { providerRequestId: "be05-d", inputTokens: 4, outputTokens: 4, accountedUSD: 0.01, accounting: "conservative-upper-bound" } })));
  const response = await f.request(route, { ...f.intent, requestId: "be05-d-1" });
  assert.equal(response.status, 200);
  const draft = await response.json();
  assert.equal(draft.body, "Synthetic first draft.");
  assert.equal(draft.evidence[0].text, DETAIL_BODY.slice(draft.evidence[0].start, draft.evidence[0].end), "the draft cites the assignment body");

  // PD01 over the delivered draft: a refinement is added while the first draft stays the readable baseline,
  // and acceptance waits for every mandatory gate including the student's own approval.
  let delivery = openDelivery({ revisionId: draft.draftHash, kind: "first-usable-draft", bodyHash: draft.draftHash });
  const refinedHash = await hashValue({ body: "Synthetic refined draft." });
  delivery = addRefinement(delivery, { revisionId: "refine-1", kind: "refinement", bodyHash: refinedHash });
  delivery = applyGates(delivery, MANDATORY_GATES.filter(g => g !== "human-approval").map(gate => ({ gate, passed: true })));
  const pending = deliveryStatus(delivery);
  assert.equal(pending.firstDraft.bodyHash, draft.draftHash);
  assert.equal(pending.latest.revisionId, "refine-1");
  assert.deepEqual([pending.accepted, pending.failedGates], [false, ["human-approval"]]);
  assert.deepEqual(await (await f.request(route + "/read", { ...f.intent, requestId: "be05-d-2", draftHash: draft.draftHash })).json(), draft,
    "the first usable draft stays readable while refinement is pending");

  // Draft-only: there is no submission route; the student's confirm saves a private course note, nothing more.
  assert.equal((await f.request(route + "/submit", { ...f.intent, requestId: "be05-d-3" })).status, 404);
  const saved = await (await f.request(route + "/confirm", { ...f.intent, requestId: "be05-d-4", draftHash: draft.draftHash })).json();
  assert.equal(saved.note.body, draft.body);
  assert.equal(generate.mock.callCount(), 1, "the confirmed draft was generated once");
});

// Issue #969: the refinement route is PD01's product consumer. The first draft is delivered first; the refinement
// is a later, separate request and revision, and mandatory gates (including the student's approval) stay enforced.
test("BE05 Scenario D: the assignment route serves an asynchronous refinement beside the first draft", async t => {
  const f = await assignmentFixture(); t.after(f.close);
  const route = "/api/student/assignment-drafts";
  t.mock.method(f.secret, "assignmentDraftReady", async () => true);
  const quote = "기말고사 안내", start = DETAIL_BODY.indexOf(quote);
  const bodies = ["Synthetic first draft.", "Synthetic refined draft."];
  const generate = t.mock.method(f.secret, "generateAssignmentDraft", asRpc(async (_t: string, _u: string, req: ModelRequest): Promise<ModelResult> => ({
    provider: "openai", model: "be05-fixture", effort: req.effort,
    text: JSON.stringify({ body: bodies[generate.mock.callCount()]!, evidence: [{ start, end: start + quote.length, text: quote }] }),
    receipt: { providerRequestId: "be05-d", inputTokens: 4, outputTokens: 4, accountedUSD: 0.01, accounting: "conservative-upper-bound" } })));
  const first = await (await f.request(route, { ...f.intent, requestId: "be05-d-first" })).json();
  assert.equal(first.body, bodies[0]);

  // Unknown first drafts are refused; the refinement itself is generated once per request.
  assert.equal((await f.request(route + "/refine", { ...f.intent, requestId: "be05-d-bad", draftHash: "a".repeat(64) })).status, 404);
  const response = await f.request(route + "/refine", { ...f.intent, requestId: "be05-d-refine", draftHash: first.draftHash });
  assert.equal(response.status, 200);
  const { first: baseline, refined, delivery } = await response.json();
  assert.deepEqual(baseline, first, "the first usable draft is unchanged by refinement");
  assert.equal(refined.body, bodies[1]);
  assert.notEqual(refined.draftHash, first.draftHash);
  assert.equal(refined.evidence[0].text, DETAIL_BODY.slice(refined.evidence[0].start, refined.evidence[0].end), "the refinement cites the body");
  assert.equal(generate.mock.callCount(), 2);
  assert.equal(delivery.firstDraft.bodyHash, first.draftHash);
  assert.equal(delivery.latest.bodyHash, refined.draftHash);
  assert.equal(delivery.accepted, false);
  assert.ok(delivery.failedGates.includes("human-approval"), "acceptance waits for the student");
  assert.equal(delivery.failedGates.includes("draft-only"), false);

  // Both revisions stay readable; the student may approve either. Nothing is submitted.
  assert.deepEqual(await (await f.request(route + "/read", { ...f.intent, requestId: "be05-d-r1", draftHash: first.draftHash })).json(), first);
  assert.deepEqual(await (await f.request(route + "/read",
    { ...f.intent, requestId: "be05-d-r2", draftHash: refined.draftHash, refines: first.draftHash })).json(), refined);
  assert.equal((await f.request(route + "/read", { ...f.intent, requestId: "be05-d-r3", draftHash: refined.draftHash })).status, 404,
    "a refinement is only readable as the refinement of its first draft");
  const saved = await (await f.request(route + "/confirm",
    { ...f.intent, requestId: "be05-d-c", draftHash: refined.draftHash, refines: first.draftHash })).json();
  assert.equal(saved.note.body, refined.body);
  assert.equal((await f.request(route + "/submit", { ...f.intent, requestId: "be05-d-s" })).status, 404);
});

// §5.6 "Brief → Research, Application build, Slide narrative, Reflection draft → assembled and verified → delivery";
// "If image generation is unavailable, use the planned text/diagram fallback. If the app build fails, the slide draft
// remains available and vice versa."; §8 T5 presentation: "App, slides and reflection assembled and independently verified".
function runtimeStorage(): DoStorageLike {
  const db = new DatabaseSync(":memory:");
  return {
    sql: { exec(query: string, ...params: (string | number | null)[]) {
      const stmt = db.prepare(query);
      if (stmt.columns().length > 0) { const rows = (stmt.all(...params) as Record<string, unknown>[]).map(r => ({ ...r })); return { toArray: () => rows }; }
      stmt.run(...params); return { toArray: () => [] };
    } },
    transactionSync<T>(operation: () => T): T {
      db.exec("BEGIN IMMEDIATE");
      try { const value = operation(); db.exec("COMMIT"); return value; } catch (error) { db.exec("ROLLBACK"); throw error; }
    },
  };
}
const stage = (id: string, dependsOn: readonly string[] = []): TaskStage =>
  ({ stageId: id, dependsOn, state: "ready", artifacts: [], deadlines: [], verification: [], humanGates: [] });
const presentation = (taskId: string): TaskEnvelope => ({ tenantId: "tenant-e", taskId, state: "ready", stages: [
  stage("brief"), stage("research", ["brief"]), stage("app-build", ["research"]), stage("slides", ["research"]),
  stage("reflection", ["research"]), stage("assemble", ["app-build", "slides", "reflection"])] });

test("BE05 Scenario E: a presentation package keeps its slides through a failed app build and is independently verified once assembled", async () => {
  const tokens = JSON.parse(readFileSync(new URL("../docs/design/sk03-design/tokens.json", import.meta.url), "utf8"));
  const theme: SlideTheme = { name: "paper", colors: tokens.themes.paper.color };
  const runtime = new UserRuntimeDO({ storage: runtimeStorage() });
  const objects = new MemoryObjectStore();
  const write = async (path: string, text: string) => {
    const bytes = new TextEncoder().encode(text);
    await objects.put("tenant-e/" + path, bytes);
    return { path, sha256: await sha(bytes) };
  };

  // Image generation is unavailable: the tenant has no BAZE connection. The broker refuses before any spend and the
  // slides use the text fallback (the slide export carries text and static frames only).
  const meter = new SqlitePaidCounter(nodeSqlitePort().sql, "tenant-e", () => "2099-06-01", { capUSD: 1, now: () => 1, subBudgetsUSD: { image: 1 } });
  const noBaze: ProviderConnection = { connectionId: "c-openai", tenantId: "tenant-e", userId: "student-e", provider: "openai",
    credentialKind: "api-key", secretRef: "vault-ref:fixture", credentialVersion: 1, status: "active", capabilityObservations: {},
    pricingRevision: null, routeRevision: 1 };
  const profile: ImageBillingProfile = { modelId: BAZE_IMAGE_MODEL, providerRoute: "ssu-baze", catalogRevision: "fixture",
    billingUnit: "image", qualityDimension: null, resolutionDimension: { maxWidth: 2048, maxHeight: 2048 },
    referenceImageBilling: { kind: "not-billed" }, unitPrice: 0.1, currency: "USD", pricingSource: { kind: "measured", ref: "fixture" },
    maximumRequestExposure: 0.5, settlementField: "usage.images", observedAt: "2099-06-01T00:00:00Z", profileRevision: "fixture-1", status: "priced" };
  let imageCalls = 0;
  await assert.rejects(generateImage({ tenantId: "tenant-e", taskId: "deck", promptRevision: "p1", sourceHashes: [], width: 1024,
    height: 1024, outputCount: 1, modelId: BAZE_IMAGE_MODEL, route: "ssu-baze", artifactUse: "slide-illustration",
    authorizedByUserId: "student-e" }, noBaze, { async generate() { imageCalls++; throw new Error("unreachable"); } }, meter, profile), /BAZE image route/);
  assert.deepEqual([imageCalls, meter.receipts().length], [0, 0]);

  // Run 1: the application build fails. Slides and reflection still complete; assembly waits.
  const first = presentation("deck-1");
  assert.deepEqual(runtime.schedule("tenant-e", first).ready, ["brief"]);
  for (const id of ["brief", "research", "slides", "reflection"]) runtime.recordStage("tenant-e", first, id, "succeeded");
  const view = runtime.recordStage("tenant-e", first, "app-build", "failed");
  assert.deepEqual([view.isolatedFailures, view.blocked, view.ready], [["app-build"], ["assemble"], []]);
  const deck = exportSlides([
    { id: "cover", title: "합성 발표", body: "합성 프로젝트 개요", motionRequired: false },
    { id: "diagram", title: "구조", body: "입력 → 처리 → 출력 (텍스트 도식)", motionRequired: false },
  ], theme);
  const slides = await write("slides/deck.json", JSON.stringify(deck.pptx));
  assert.equal(deck.pptx.length, 2, "the slide draft is available without the app");

  // Run 2: the build succeeds; the package is assembled and read back independently.
  const second = presentation("deck-2");
  runtime.schedule("tenant-e", second);
  for (const id of ["brief", "research", "app-build", "slides", "reflection"]) runtime.recordStage("tenant-e", second, id, "succeeded");
  assert.deepEqual(runtime.schedule("tenant-e", second).ready, ["assemble"]);
  const app = await write("app/index.html", "<!doctype html><title>합성 앱</title>");
  const reflection = await write("reflection.md", "합성 성찰 초안");
  const branches = ["app/index.html", "slides/deck.json", "reflection.md"];
  const readback = async () => Promise.all((await objects.list("tenant-e/")).map(async key =>
    ({ path: key.slice("tenant-e/".length), sha256: await sha(new Uint8Array((await objects.get(key))!.body)) })));
  assert.equal(verifyArtifacts([app, slides, reflection], await readback(), branches).ok, true);
  runtime.recordStage("tenant-e", second, "assemble", "succeeded");

  // A branch that claims an artifact it never wrote is detected after readback.
  await objects.delete("tenant-e/reflection.md");
  const dropped = verifyArtifacts([app, slides, reflection], await readback(), branches);
  assert.deepEqual([dropped.ok, dropped.missing], [false, ["reflection.md"]]);
  assert.throws(() => runtime.schedule("tenant-f", second), /crosses tenants/);
});
