import assert from "node:assert/strict";
import test from "node:test";
import type { Artifact, ArtifactRef } from "../packages/contracts/src/artifacts.js";
import type { RawItem } from "../packages/contracts/src/collection.js";
import type { ClassifyNoticeInput } from "../packages/contracts/src/notice-classification.js";
import { ModelFault, type ModelPort, type ModelRequest } from "../packages/contracts/src/model.js";
import { hashValue } from "../packages/core/src/collection.js";
import { MemoryObjectStore } from "../packages/vault/src/memory-object-store.js";
import { VaultStore } from "../packages/vault/src/vault-store.js";
import { NoticeClassificationStore, readStoredNoticeClassification, type NoticeClassificationDeps } from "../workers/digest/src/notice-classification.js";
import { NoticeDigestStore } from "../workers/digest/src/notice-digest.js";

const NOW = "2026-11-30T00:00:00Z";
const TITLE = "12월 25일 휴강 안내 — 합성 제목";
const BODY = "📌 긴급 안내입니다. 과제는 2026년 12월 7일 오후 11시 59분까지 제출하세요. 시험 범위는 다음 시간에 안내합니다.";
const span = (text: string) => ({ start: BODY.indexOf(text), end: BODY.indexOf(text) + text.length });
const ANSWER = { categories: [
  { kind: "deadline", ...span("2026년 12월 7일 오후 11시 59분") },
  { kind: "submission", ...span("제출하세요") }, { kind: "exam", ...span("시험 범위") } ],
  urgency: { level: "explicit_urgent", spans: [span("긴급 안내")] } };
const input = (source: ArtifactRef): ClassifyNoticeInput =>
  ({ tenantId: source.tenantId, userId: "student-a", runId: "run-1", source });

function setup() {
  const vault = new VaultStore(new MemoryObjectStore());
  const calls: ModelRequest[] = [];
  const state = { text: JSON.stringify(ANSWER), onGenerate: async (): Promise<void> => {} };
  const model: ModelPort = { async generate(request) {
    calls.push(request); await state.onGenerate();
    return { provider: "openai", model: "fixture-model", effort: request.effort, text: state.text,
      receipt: { providerRequestId: `fixture-${calls.length}`, inputTokens: 10, outputTokens: 5,
        accountedUSD: 0.001, accounting: "conservative-upper-bound" } };
  } };
  const deps: NoticeClassificationDeps = { vault, model, now: () => NOW, release: "test",
    modelProfileRevision: "profile-a", policyRevision: "policy-a" };
  const open = (over: Partial<NoticeClassificationDeps> = {}) => new NoticeClassificationStore({ ...deps, ...over });
  const publish = async (body = BODY, over: Partial<Omit<RawItem, "bodyFetched">> & { bodyFetched?: boolean } = {}, tenantId = "tenant-a", state: Artifact<unknown>["state"] = "complete") => {
    const data = { tenantId, sourceId: "fixture", courseKey: "2099-1/SYN-101/01", itemId: "notice-1",
      kind: "notice" as const, modifiedAt: "2026-11-25T09:00:00+09:00", body, title: TITLE,
      sourceLocator: "fixture://notice-1", bodyFetched: true, attachments: [], ...over };
    const contentHash = await hashValue(data);
    const artifactId = "raw/fixture/notice-1", parent = await vault.headRevision(tenantId, artifactId);
    const ref = await vault.putArtifact({ schemaVersion: "1", tenantId, artifactId, revisionId: contentHash,
      kind: "RawItem", courseKey: data.courseKey, observedAt: NOW, contentHash, state,
      provenance: { state: "original", sourceLocator: data.sourceLocator }, inputRefs: [], evidenceRefs: [],
      producer: { pluginId: "fixture", version: "1", runId: "seed", release: "test" }, data });
    await vault.commitHead(ref, parent); return ref;
  };
  return { vault, calls, state, deps, open, publish };
}

test("a fetched assignment can be classified and reopened against its exact original body", async () => {
  const h = setup();
  const source = await h.publish(BODY, { kind: "assignment" });
  const owner = input(source);
  const result = await h.open().classify(owner);
  assert.ok(result.status === "classified" && result.detail.outcome.status === "classified");
  assert.deepEqual(await readStoredNoticeClassification(h.vault, owner, source, BODY), result.detail.outcome.value);
  assert.equal(h.calls.length, 1);
});

test("an owner reads only current classification spans for the exact observed body without generating", async () => {
  const h = setup(), source = await h.publish(), owner = input(source);
  const read = () => readStoredNoticeClassification(h.vault, owner, source, BODY);
  assert.equal(await read(), null);
  const first = await h.open().classify(owner);
  assert.ok(first.status === "classified" && first.detail.outcome.status === "classified");
  assert.deepEqual(await read(), first.detail.outcome.value);
  assert.equal(await readStoredNoticeClassification(h.vault, { ...owner, userId: "student-b" }, source, BODY), null);
  assert.equal(await readStoredNoticeClassification(h.vault, owner, source, BODY + " edited"), null);
  assert.equal(h.calls.length, 1);
  h.state.text = "{}";
  assert.equal((await h.open({ modelProfileRevision: "profile-b" }).classify(owner)).status, "unresolved");
  assert.equal(await read(), null);
  assert.equal(h.calls.length, 2);
});

for (const dependency of ["source", "dates", "classification"] as const) {
  test(`withdrawing the ${dependency} head hides the stored notice classification`, async () => {
    const h = setup(), source = await h.publish(), owner = input(source);
    const result = await h.open().classify(owner);
    assert.ok(result.status === "classified");
    const ref = dependency === "source" ? source : dependency === "dates" ? result.dates.digest : result.classification;
    await h.vault.deleteHead(ref.tenantId, ref.artifactId);
    assert.equal(await readStoredNoticeClassification(h.vault, owner, source, BODY), null);
    assert.equal(h.calls.length, 1);
  });
}

test("a missing index can be rebuilt on a warm writer hit; readers refuse a pointer withdrawn during lookup", async t => {
  const h = setup(), source = await h.publish(), owner = input(source);
  const result = await h.open().classify(owner);
  assert.ok(result.status === "classified");
  const pointer = (await h.vault.listHeads(owner.tenantId)).find(ref => ref.artifactId.startsWith("notice-classification-pointer/"))!;
  await h.vault.deleteHead(owner.tenantId, pointer.artifactId);
  const read = () => readStoredNoticeClassification(h.vault, owner, source, BODY);
  assert.equal(await read(), null);
  assert.deepEqual(await h.open().classify(owner), result);
  assert.ok(await read());
  const get = h.vault.readHead.bind(h.vault);
  t.mock.method(h.vault, "readHead", async (tenant: string, id: string) => {
    if (id === result.dates.digest.artifactId) await h.vault.deleteHead(tenant, pointer.artifactId);
    return get(tenant, id);
  });
  assert.equal(await read(), null);
  assert.equal(h.calls.length, 1);
});

test("body classification preserves exact evidence and the existing unresolved date digest across warm new stores", async () => {
  const h = setup(), source = await h.publish();
  const dates = await new NoticeDigestStore(h.deps).extract(input(source)); assert.ok("detail" in dates);
  const result = await h.open().classify(input(source)); assert.ok("detail" in result);
  assert.equal(result.status, "classified"); assert.equal(result.detail.outcome.status, "classified");
  assert.ok(result.detail.outcome.status === "classified");
  assert.deepEqual(result.detail.outcome.value.categories.map(c => [c.kind, c.evidence.text]), [
    ["deadline", "2026년 12월 7일 오후 11시 59분"], ["submission", "제출하세요"], ["exam", "시험 범위"] ]);
  for (const category of result.detail.outcome.value.categories)
    assert.equal(BODY.slice(category.evidence.start, category.evidence.end), category.evidence.text);
  assert.deepEqual(result.detail.outcome.value.urgency, { level: "explicit_urgent", evidence: [{ ...span("긴급 안내"), text: "긴급 안내" }] });
  assert.deepEqual(result.dates, { digest: dates.digest, detail: dates.detail });
  assert.ok(result.dates.detail.candidates.some(c => c.text === "다음 시간" && c.status === "unresolved" && c.date === null));
  assert.equal(JSON.stringify(h.calls).includes(TITLE), false);
  assert.deepEqual(h.calls.map(c => [c.task, c.effort]), [["notice-extract", "medium"]]);
  assert.equal(result.detail.sourceHash, (await h.vault.readRevision(source))?.contentHash);
  assert.deepEqual((await h.vault.readRevision(result.classification))?.data, result.detail);
  const warm = await h.open().classify({ ...input(source), runId: "next-run" });
  assert.deepEqual(warm, result); assert.equal(h.calls.length, 1);
});

for (const [name, answer] of [
  ["invalid JSON", "{broken"],
  ["empty categories", { ...ANSWER, categories: [] }],
  ["unsupported category", { ...ANSWER, categories: [{ kind: "assignment", ...span("제출하세요") }] }],
  ["duplicate category", { ...ANSWER, categories: [ANSWER.categories[0], ANSWER.categories[0]] }],
  ["mixed fallback", { ...ANSWER, categories: [{ kind: "general", ...span("긴급 안내") }, ANSWER.categories[0]] }],
  ["fractional span", { ...ANSWER, categories: [{ kind: "exam", start: 0.5, end: 4 }] }],
  ["negative span", { ...ANSWER, categories: [{ kind: "exam", start: -1, end: 4 }] }],
  ["empty span", { ...ANSWER, categories: [{ kind: "exam", start: 4, end: 4 }] }],
  ["out of bounds", { ...ANSWER, categories: [{ kind: "exam", start: 0, end: BODY.length + 1 }] }],
  ["split UTF-16 surrogate", { ...ANSWER, categories: [{ kind: "unknown", start: 0, end: 1 }] }],
  ["invented prose", { ...ANSWER, categories: [{ ...ANSWER.categories[0], text: "invented private prose" }] }],
  ["model date override", { ...ANSWER, dates: [{ date: "2099-01-01" }] }],
  ["foreign reference", { ...ANSWER, source: { tenantId: "other", artifactId: "foreign", revisionId: "x" } }],
  ["urgency without evidence", { ...ANSWER, urgency: { level: "explicit_urgent", spans: [] } }],
  ["unspecified with evidence", { ...ANSWER, urgency: { level: "unspecified", spans: [span("긴급 안내")] } }],
  ["duplicate urgency spans", { ...ANSWER, urgency: { level: "explicit_urgent", spans: [span("긴급 안내"), span("긴급 안내")] } }],
  ["too many urgency spans", { ...ANSWER, urgency: { level: "explicit_urgent", spans: [span("긴급"), span("안내"), span("제출"), span("시험")] } }],
] as const) {
  test(`${name} is saved as unresolved and a fixed-profile new run does not purchase a correction`, async () => {
    const h = setup(), source = await h.publish();
    h.state.text = typeof answer === "string" ? answer : JSON.stringify(answer);
    const first = await h.open().classify(input(source)); assert.ok("detail" in first);
    assert.equal(first.status, "unresolved");
    assert.deepEqual(first.detail.outcome, { status: "unresolved", reason: "invalid_model_output" });
    assert.equal(JSON.stringify(first.detail).includes("invented private prose"), false);
    const warm = await h.open().classify({ ...input(source), runId: "new-run" });
    assert.deepEqual(warm, first); assert.equal(h.calls.length, 1);
  });
}

for (const kind of ["general", "unknown"] as const) {
  test(`${kind} is a supported standalone classification with unspecified urgency`, async () => {
    const h = setup(), source = await h.publish();
    const end = kind === "unknown" ? 2 : BODY.length;
    h.state.text = JSON.stringify({ categories: [{ kind, start: 0, end }], urgency: { level: "unspecified", spans: [] } });
    const result = await h.open().classify(input(source)); assert.ok("detail" in result);
    assert.ok(result.detail.outcome.status === "classified");
    assert.deepEqual(result.detail.outcome.value, { categories: [{ kind, evidence: { start: 0, end, text: kind === "unknown" ? "📌" : BODY } }],
      urgency: { level: "unspecified", evidence: [] } });
  });
}

test("missing or blank trusted model profiles refuse before any model call", async () => {
  const h = setup(), source = await h.publish();
  for (const modelProfileRevision of [undefined, "", "  "])
    assert.equal((await h.open({ modelProfileRevision }).classify(input(source))).status, "refused");
  assert.equal(h.calls.length, 0);
});

for (const change of ["source", "profile", "policy", "release", "date-digest"] as const) {
  test(`changing the ${change} prevents classification cache reuse`, async () => {
    const h = setup(); let source = await h.publish();
    const first = await h.open().classify(input(source)); assert.ok("detail" in first);
    const over: Partial<NoticeClassificationDeps> = {};
    if (change === "source") {
      const old = source; source = await h.publish(BODY + " 추가 본문입니다.");
      assert.equal((await h.open().classify(input(old))).status, "refused");
    }
    if (change === "profile") over.modelProfileRevision = "profile-b";
    if (change === "policy") over.policyRevision = "policy-b";
    if (change === "release") over.release = "next-release";
    if (change === "date-digest") {
      const artifact = (await h.vault.readRevision(first.dates.digest))!;
      const data = { ...artifact.data as Record<string, unknown>, cacheKey: "old-date-parser-profile" };
      const hash = await hashValue(data);
      const ref = await h.vault.putArtifact({ ...artifact, data, contentHash: hash, revisionId: hash });
      await h.vault.commitHead(ref, artifact.revisionId);
    }
    const next = await h.open(over).classify({ ...input(source), runId: "next-run" }); assert.ok("detail" in next);
    assert.equal(next.status, "classified"); assert.equal(h.calls.length, 2);
    assert.notEqual(next.detail.cacheKey, first.detail.cacheKey);
    assert.notEqual(next.classification.artifactId, first.classification.artifactId);
  });
}

test("classification artifacts and receipts cannot be reused by another user or tenant", async () => {
  const h = setup(), source = await h.publish();
  const first = await h.open().classify(input(source)); assert.ok("detail" in first);
  const user = await h.open().classify({ ...input(source), userId: "student-b" }); assert.ok("detail" in user);
  const foreign = await h.publish(BODY, {}, "tenant-b");
  const tenant = await h.open().classify(input(foreign)); assert.ok("detail" in tenant);
  assert.equal(h.calls.length, 3);
  assert.equal(new Set([first, user, tenant].map(result => result.detail.cacheKey)).size, 3);
  assert.equal(user.detail.userId, "student-b"); assert.equal(tenant.classification.tenantId, "tenant-b");
});

test("budget_wait preserves the date digest and a new store resumes without caching an invalid outcome", async () => {
  const h = setup(), source = await h.publish();
  h.state.onGenerate = async () => { throw new ModelFault("budget_wait", "synthetic cap"); };
  assert.equal((await h.open().classify(input(source))).status, "waiting_budget");
  const dates = await h.vault.readHead(source.tenantId, `date-candidates/${source.artifactId}`); assert.ok(dates);
  assert.deepEqual((await h.vault.listHeads(source.tenantId)).map(ref => ref.artifactId).sort(), [source.artifactId, dates.artifactId].sort());
  h.state.onGenerate = async () => {};
  const resumed = await h.open().classify({ ...input(source), runId: "resumed" }); assert.ok("detail" in resumed);
  assert.equal(resumed.status, "classified"); assert.equal(resumed.dates.digest.revisionId, dates.revisionId);
  await h.open().classify({ ...input(source), runId: "warm" }); assert.equal(h.calls.length, 2);
});

for (const reason of ["not-notice", "not-fetched", "partial", "missing"] as const) {
  test(`a ${reason} source refuses before paid classification`, async () => {
    const h = setup(), source = await h.publish(BODY, reason === "not-notice" ? { kind: "material" }
      : reason === "not-fetched" ? { bodyFetched: false } : {}, "tenant-a", reason === "partial" ? "partial" : "complete");
    if (reason === "missing") await h.vault.deleteHead(source.tenantId, source.artifactId);
    assert.equal((await h.open().classify(input(source))).status, "refused"); assert.equal(h.calls.length, 0);
  });
}

test("withdrawn evidence blocks an otherwise warm classification", async () => {
  const h = setup(), source = await h.publish();
  assert.ok("detail" in await h.open().classify(input(source)));
  await h.vault.deleteHead(source.tenantId, source.artifactId);
  assert.equal((await h.open().classify(input(source))).status, "refused"); assert.equal(h.calls.length, 1);
});

for (const boundary of ["model", "publication"] as const) {
  test(`a source revision changed during ${boundary} cannot return the old classification`, async () => {
    const h = setup(), source = await h.publish();
    if (boundary === "model") h.state.onGenerate = async () => { await h.publish(BODY + " revised source"); };
    else {
      const commit = h.vault.commitHead.bind(h.vault);
      h.vault.commitHead = async (ref, parent) => {
        if (!ref.artifactId.startsWith("date-candidates/") && ref.artifactId !== source.artifactId)
          await h.publish(BODY + " revised source");
        return commit(ref, parent);
      };
    }
    assert.equal((await h.open().classify(input(source))).status, "refused");
  });
}

test("a malformed committed classification is rebuilt rather than returned as trusted evidence", async () => {
  const h = setup(), source = await h.publish();
  const first = await h.open().classify(input(source)); assert.ok("detail" in first);
  const artifact = (await h.vault.readRevision(first.classification))!;
  const data = { ...first.detail, outcome: { status: "classified", value: { categories: [
    { kind: "deadline", evidence: { start: 0, end: 1, text: "invented" } } ], urgency: { level: "unspecified", evidence: [] } } } };
  const hash = await hashValue(data);
  const ref = await h.vault.putArtifact({ ...artifact, data, contentHash: hash, revisionId: hash });
  await h.vault.commitHead(ref, artifact.revisionId);
  const rebuilt = await h.open().classify({ ...input(source), runId: "rebuild" }); assert.ok("detail" in rebuilt);
  assert.equal(rebuilt.status, "classified"); assert.equal(h.calls.length, 2);
  assert.deepEqual(rebuilt.detail.outcome, first.detail.outcome);
});

for (const invalidPair of ["classified/null", "invalid_model_output/null", "provider_invalid_output/receipt"] as const) {
  test(`cached ${invalidPair} cannot satisfy the generation evidence invariant`, async () => {
    const h = setup(), source = await h.publish();
    const first = await h.open().classify(input(source)); assert.ok("detail" in first);
    assert.ok(first.detail.generation);
    const artifact = (await h.vault.readRevision(first.classification))!;
    const outcome = invalidPair === "classified/null" ? first.detail.outcome
      : { status: "unresolved", reason: invalidPair === "invalid_model_output/null" ? "invalid_model_output" : "provider_invalid_output" };
    const data = { ...first.detail, outcome, generation: invalidPair === "provider_invalid_output/receipt" ? first.detail.generation : null };
    const hash = await hashValue(data);
    const ref = await h.vault.putArtifact({ ...artifact, state: invalidPair === "classified/null" ? "complete" : "partial",
      data, contentHash: hash, revisionId: hash });
    await h.vault.commitHead(ref, artifact.revisionId);
    const rebuilt = await h.open().classify({ ...input(source), runId: "rebuild" }); assert.ok("detail" in rebuilt);
    assert.equal(rebuilt.status, "classified"); assert.ok(rebuilt.detail.generation);
    assert.equal(h.calls.length, 2);
  });
}

test("a date digest withdrawn during the warm source-head check prevents cached disclosure", async () => {
  const h = setup(), source = await h.publish();
  const first = await h.open().classify(input(source)); assert.ok("detail" in first);
  const readHead = h.vault.readHead.bind(h.vault), headRevision = h.vault.headRevision.bind(h.vault);
  let armed = false, dateChecked = false, mutated = false;
  h.vault.readHead = async (...args) => {
    const artifact = await readHead(...args);
    if (args[1] === first.classification.artifactId) armed = true;
    return artifact;
  };
  h.vault.headRevision = async (...args) => {
    const revision = await headRevision(...args);
    if (armed && args[1] === first.dates.digest.artifactId) dateChecked = true;
    if (dateChecked && args[1] === source.artifactId && !mutated) {
      mutated = true;
      await h.vault.deleteHead(source.tenantId, first.dates.digest.artifactId);
    }
    return revision;
  };
  const warm = await h.open().classify({ ...input(source), runId: "late-warm" });
  assert.equal(mutated, true); assert.equal(warm.status, "refused");
  assert.equal(h.calls.length, 1);
});

// U125: an assignment whose own body cancels it is labelled assignment-cancellation, quoted from text the student sees.
// A span inside markup (a tag or an attribute such as alt text) is not shown, so that label is not accepted from it.
test("assignment-cancellation is accepted from shown body text only, never from markup", async () => {
  const body = '<p>이번 과제는 <b>취소되었습니다</b>.</p><img alt="과제 취소" src="x.png">';
  const answer = (text: string) => JSON.stringify({ categories: [{ kind: "assignment-cancellation",
    start: body.indexOf(text), end: body.indexOf(text) + text.length }], urgency: { level: "unspecified", spans: [] } });
  const shown = setup(), source = await shown.publish(body, { kind: "assignment" });
  shown.state.text = answer("취소되었습니다");
  const result = await shown.open().classify(input(source));
  assert.ok(result.status === "classified" && result.detail.outcome.status === "classified");
  assert.deepEqual(result.detail.outcome.value.categories, [{ kind: "assignment-cancellation",
    evidence: { start: body.indexOf("취소되었습니다"), end: body.indexOf("취소되었습니다") + 7, text: "취소되었습니다" } }]);
  assert.match(shown.calls[0]!.instructions, /assignment-cancellation/);
  const hidden = setup(), hiddenSource = await hidden.publish(body, { kind: "assignment" });
  hidden.state.text = answer("과제 취소");
  const refused = await hidden.open().classify(input(hiddenSource));
  assert.equal(refused.status, "unresolved");
  assert.equal(await readStoredNoticeClassification(hidden.vault, input(hiddenSource), hiddenSource, body), null);
});
