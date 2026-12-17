import test from "node:test";
import assert from "node:assert/strict";
import { expectOk, expectStatus } from "./expect.js";
import type { Artifact, ArtifactRef } from "../packages/contracts/src/artifacts.js";
import type { RawItem } from "../packages/contracts/src/collection.js";
import type { AuditRecord, AuthContext } from "../packages/contracts/src/gateway.js";
import { ModelFault } from "../packages/contracts/src/model.js";
import type { KeyVaultPort, ModelPort, ModelRequest } from "../packages/contracts/src/model.js";
import type { TranscriptData } from "../packages/contracts/src/speech.js";
import type { BuildStudyPageInput, ProfessorListData } from "../packages/contracts/src/study.js";
import { dispatchAction } from "../packages/core/src/action-gateway.js";
import { hashValue } from "../packages/core/src/collection.js";
import { TERRA_MODEL, TERRA_PRICING, TerraTestAdapter } from "../packages/providers/src/terra.js";
import { MemoryObjectStore } from "../packages/vault/src/memory-object-store.js";
import { nodeSqlitePort } from "../packages/vault/src/node-sqlite.js";
import { SqlitePaidCounter } from "../packages/vault/src/paid-counter.js";
import { VaultStore } from "../packages/vault/src/vault-store.js";
import {
  buildStudyPageAction, isBuildStudyPageInput, StudyPageBuildStore,
} from "../workers/study/src/build-page.js";

// Synthetic fixtures only — no real course identifiers, lecture text, or
// professor material. The pack members are published in the shapes the
// earlier chain units produce (a collected RawItem, a stitched
// Transcript) plus the professor's list as an original of its own.
const NOW = "2026-11-29T00:00:00Z";
const DAY = "2026-11-29";
const AUTH: AuthContext = { tenantId: "tenant-a", userId: "user-a", enabledCapabilities: ["read-source", "write-internal"] };
const COURSE = "2099-1/SYN-101/01";
const WEEK = "week-03";
const BODY = "Opening line. duration measures price sensitivity. Core sentence fixture alpha. Emphasis phrase fixture beta. Closing line.";
const QUOTE = "duration measures price sensitivity.";
const CORE = "Core sentence fixture alpha.";
const EMPHASIS = "Emphasis phrase fixture beta.";
const SEG0 = "Today we derive the bootstrap curve from par yields.";
const SEG1 = "The exam point fixture gamma appears in the second segment.";

interface Refs { raw: ArtifactRef; transcript: ArtifactRef; list: ArtifactRef }
const ev = (ref: ArtifactRef, anchor: unknown = { kind: "body" }) =>
  ({ artifactId: ref.artifactId, revisionId: ref.revisionId, anchor });

// The compliant generation: quotes slice verbatim from the sources,
// markers stay inside their caps, and the professor-list markers name
// list entries. Variants below mutate this output to break one rule.
function defaultResponse(task: string, input: { unitId?: string }, refs: Refs): unknown {
  if (task === "study-outline") return { units: [
    { unitId: "unit-1", header: "Fixture unit one", memberArtifactIds: [refs.raw.artifactId], expectedSelfTest: 1, expectedCheckpoints: 1 },
    { unitId: "unit-2", header: "Fixture unit two", memberArtifactIds: [refs.transcript.artifactId], expectedSelfTest: 1, expectedCheckpoints: 0 } ] };
  if (task === "study-final") return { title: "Fixture page", overview: "Generated overview of the fixture page." };
  if (input.unitId === "unit-1") return {
    cue: "cue one",
    blocks: [
      { kind: "quote", text: QUOTE, locator: "canvas:item-1 body", evidence: ev(refs.raw) },
      { kind: "generated-interpretation", text: "Generated reading of the fixture.", locator: "canvas:item-1 body", evidence: ev(refs.raw) },
    ],
    summary: "summary one", readCheck: "read check one",
    selfTest: [{ question: "q1", answer: "a1", evidence: ev(refs.raw) }],
    checkpoints: [{ text: "cp1", evidence: ev(refs.raw) }],
    markers: [
      { kind: "core-sentence", text: CORE, evidence: ev(refs.raw) },
      { kind: "emphasis", text: EMPHASIS, evidence: ev(refs.raw) },
      { kind: "keyword", text: "duration", evidence: ev(refs.raw) },
    ] };
  return {
    cue: "cue two",
    blocks: [
      { kind: "professor-interpretation", text: "we derive the bootstrap curve", locator: "lecture 00:00",
        evidence: ev(refs.transcript, { kind: "time", startSeconds: 0, endSeconds: 30 }) },
    ],
    summary: "summary two", readCheck: "read check two",
    selfTest: [{ question: "q2", answer: "a2", evidence: ev(refs.transcript) }],
    checkpoints: [],
    markers: [{ kind: "exam-point", text: "exam point fixture gamma", evidence: ev(refs.transcript) }] };
}

function scriptedModel(respond: (task: string, input: { unitId?: string }) => unknown) {
  const requests: ModelRequest[] = [];
  const model: ModelPort = { async generate(request) {
    requests.push(request);
    const out = respond(request.task, JSON.parse(request.input) as { unitId?: string });
    return { provider: "openai", model: "fixture-model", effort: request.effort,
      text: JSON.stringify(out),
      receipt: { providerRequestId: `fixture-${requests.length}`, inputTokens: 10, outputTokens: 5,
        accountedUSD: 0.001, accounting: "conservative-upper-bound" } };
  } };
  return { model, requests };
}

function setup(model: ModelPort, modelProfileRevision?: string) {
  const objects = new MemoryObjectStore();
  const vault = new VaultStore(objects);
  const records: AuditRecord[] = [];
  const audit = { record: async (r: AuditRecord) => { records.push(r); return null; }, complete: async () => {} };
  const store = new StudyPageBuildStore({ vault, model, modelProfileRevision, now: () => NOW, release: "test" });
  const action = buildStudyPageAction(store);
  const run = (input: BuildStudyPageInput, requestId: string, auth: AuthContext = AUTH) =>
    dispatchAction(auth, { tenantId: input.tenantId, pluginId: "study-page-builder", actionId: action.id,
      requestId, resourceRefs: input.members, input }, action, audit, () => NOW);
  const publish = async (artifact: Artifact<unknown>): Promise<ArtifactRef> => {
    const ref = await vault.putArtifact(artifact);
    await vault.commitHead(ref, null);
    return ref;
  };
  const publishPack = async (withList = true): Promise<Refs> => {
    const rawData: RawItem = { itemId: "item-1", modifiedAt: NOW, kind: "material",
      tenantId: "tenant-a", sourceId: "canvas", courseKey: COURSE, title: "Fixture material",
      body: BODY, sourceLocator: "canvas:item-1", bodyFetched: true, weekKey: WEEK, attachments: [] };
    const rawHash = await hashValue(rawData);
    const raw: ArtifactRef = { tenantId: "tenant-a", artifactId: `raw-item/${COURSE}/item-1`, revisionId: rawHash };
    await publish({ schemaVersion: "1", ...raw, kind: "RawItem", courseKey: COURSE, weekKey: WEEK,
      observedAt: NOW, contentHash: rawHash,
      provenance: { state: "original", sourceLocator: "canvas:item-1" }, state: "complete",
      producer: { pluginId: "lms-watch", version: "0.1.0", runId: "fixture", release: "test" },
      inputRefs: [], evidenceRefs: [], data: rawData });
    const chunkRef = (i: number): ArtifactRef => ({ tenantId: "tenant-a",
      artifactId: `audio-chunk/${COURSE}/item-1/${i}`, revisionId: `fixture-chunk-${i}` });
    const resultRef = (i: number): ArtifactRef => ({ tenantId: "tenant-a",
      artifactId: `chunk-transcript/${COURSE}/item-1/${i}`, revisionId: `fixture-result-${i}` });
    const transcriptData: TranscriptData = { itemId: "item-1", courseKey: COURSE, contentId: "SYNVID001",
      status: "complete", text: `${SEG0}\n\n${SEG1}`,
      segments: [
        { index: 0, chunk: chunkRef(0), result: resultRef(0), startSeconds: 0, endSeconds: 30, text: SEG0, words: [], accountedUSD: 0.1 },
        { index: 1, chunk: chunkRef(1), result: resultRef(1), startSeconds: 30, endSeconds: 60, text: SEG1, words: [], accountedUSD: 0.1 } ],
      gaps: [], accountedUSD: 0.2,
      completeness: { expected: 2, present: [0, 1], missing: [] }, occurrence: null, wordTimeFlags: [] };
    const trHash = await hashValue(transcriptData);
    const transcript: ArtifactRef = { tenantId: "tenant-a", artifactId: `transcript/${COURSE}/item-1`, revisionId: trHash };
    await publish({ schemaVersion: "1", ...transcript, kind: "Transcript", courseKey: COURSE, weekKey: WEEK,
      observedAt: NOW, contentHash: trHash,
      provenance: { state: "derived", method: "transcript stitching and timestamp index (F3-R6)" }, state: "complete",
      producer: { pluginId: "media-stitch", version: "0.1.0", runId: "fixture", release: "test" },
      inputRefs: [{ tenantId: "tenant-a", artifactId: `media-bundle/${COURSE}/item-1`, revisionId: "fixture-bundle" }],
      evidenceRefs: [], data: transcriptData });
    const listData: ProfessorListData = { coreSentences: [CORE], emphasizedPhrases: [EMPHASIS] };
    const listHash = await hashValue(listData);
    const list: ArtifactRef = { tenantId: "tenant-a", artifactId: `professor-list/${COURSE}/${WEEK}`, revisionId: listHash };
    await publish({ schemaVersion: "1", ...list, kind: "ProfessorList", courseKey: COURSE, weekKey: WEEK,
      observedAt: NOW, contentHash: listHash,
      provenance: { state: "original", sourceLocator: "course:professor-list" }, state: "complete",
      producer: { pluginId: "fixture", version: "0.1.0", runId: "fixture", release: "test" },
      inputRefs: [], evidenceRefs: [], data: listData });
    void withList;
    return { raw, transcript, list };
  };
  return { vault, objects, records, run, publishPack };
}
const input = (members: readonly ArtifactRef[]): BuildStudyPageInput =>
  ({ tenantId: "tenant-a", userId: "user-a", runId: "run-1", courseKey: COURSE, weekKey: WEEK, members });

async function replaceBody(vault: VaultStore, ref: ArtifactRef, body: string): Promise<ArtifactRef> {
  const original = (await vault.readRevision(ref))!;
  const data = { ...original.data as RawItem, body };
  const hash = await hashValue(data);
  const next = await vault.putArtifact({ ...original, revisionId: hash, contentHash: hash, data });
  await vault.commitHead(next, ref.revisionId);
  return next;
}

test("U146: outline and units read visible HTML text while original refs and quote coordinates survive", async () => {
  let refs!: Refs;
  const body = `<section data-hidden="${"x".repeat(600)}"><style>hidden fixture</style><p>${BODY.replace("measures", "<b>measures</b>")}</p></section>`;
  const scripted = scriptedModel((task, inp) => defaultResponse(task, inp, refs));
  const h = setup(scripted.model);
  refs = await h.publishPack();
  refs.raw = await replaceBody(h.vault, refs.raw, body);
  const result = await h.run(input([refs.raw, refs.transcript, refs.list]), "html");
  expectOk(result); expectStatus(result.value, "draft");
  assert.equal(JSON.parse(scripted.requests[0]!.input).members[0].excerpt, BODY);
  assert.equal(JSON.parse(scripted.requests[1]!.input).sources[0].text, BODY);
  assert.deepEqual(result.value.detail.sourceMap, [refs.raw, refs.transcript, refs.list]);
  assert.equal(((await h.vault.readRevision(refs.raw))!.data as RawItem).body, body);
});

for (const body of ["가".repeat(32_000), "\\\"".repeat(24_000)]) {
  test("U146: an oversized member is named before buying even an outline (UTF-8 and JSON escaping)", async () => {
    let refs!: Refs;
    const scripted = scriptedModel((task, inp) => defaultResponse(task, inp, refs));
    const h = setup(scripted.model);
    refs = await h.publishPack();
    refs.raw = await replaceBody(h.vault, refs.raw, body);
    const result = await h.run(input([refs.raw, refs.transcript, refs.list]), "oversize");
    expectOk(result); expectStatus(result.value, "failed");
    assert.match(result.value.detail.integrity.violations.join(" "), /study-unit.*96000/);
    assert.equal(scripted.requests.length, 0);
    assert.equal(result.value.detail.generation.accountedUSD, 0);
  });
}

test("U146: final input refusal keeps paid stages and retry does not buy them twice", async () => {
  let refs!: Refs;
  const scripted = scriptedModel((task, inp) => {
    const response = defaultResponse(task, inp, refs);
    return task === "study-unit" ? { ...response as object, summary: "가".repeat(20_000) } : response;
  });
  const h = setup(scripted.model);
  refs = await h.publishPack();
  const pack = input([refs.raw, refs.transcript, refs.list]);
  const deps = { vault: h.vault, model: scripted.model, now: () => NOW, release: "test", modelProfileRevision: "profile-a" };
  const result = await new StudyPageBuildStore(deps).build(pack);
  expectStatus(result, "failed");
  assert.match(result.detail.integrity.violations.join(" "), /study-final.*96000/);
  assert.deepEqual(scripted.requests.map(r => r.task), ["study-outline", "study-unit", "study-unit"]);
  assert.equal(result.detail.generation.accountedUSD, 0.003);
  const resumed = await new StudyPageBuildStore(deps).build({ ...pack, runId: "next-run" });
  expectStatus(resumed, "failed");
  assert.equal(scripted.requests.length, 3);
  assert.deepEqual(resumed, result, "retry preserves the failed revision and every recorded paid receipt");
});

test("U146: a combined unit is checked with its full planned payload and keeps the outline receipt", async () => {
  let refs!: Refs;
  const scripted = scriptedModel(task => task === "study-outline" ? { units: [
    { unitId: "combined", header: "Combined", memberArtifactIds: [refs.raw.artifactId, refs.transcript.artifactId],
      expectedSelfTest: 0, expectedCheckpoints: 0 }] } : assert.fail("oversized unit must not dispatch"));
  const h = setup(scripted.model);
  refs = await h.publishPack();
  refs.raw = await replaceBody(h.vault, refs.raw, "a".repeat(49_000));
  const raw = (await h.vault.readRevision(refs.raw))!;
  const data = { ...raw.data as RawItem, itemId: "second-material" };
  const hash = await hashValue(data);
  refs.transcript = await h.vault.putArtifact({ ...raw, artifactId: "second-material", revisionId: hash, contentHash: hash, data });
  await h.vault.commitHead(refs.transcript, null);
  const result = await new StudyPageBuildStore({ vault: h.vault, model: scripted.model, now: () => NOW, release: "test" })
    .build(input([refs.raw, refs.transcript]));
  expectStatus(result, "failed");
  assert.match(result.detail.integrity.violations.join(" "), /study-unit.*96000/);
  assert.deepEqual(scripted.requests.map(r => r.task), ["study-outline"]);
  assert.equal(result.detail.generation.accountedUSD, 0.001);
  const outline = await h.vault.readHead("tenant-a", `study-outline/${COURSE}/${WEEK}`);
  assert.equal((outline!.data as { excerptLimits: unknown[] }).excerptLimits.length, 2);
  assert.equal(JSON.parse(scripted.requests[0]!.input).members[0].excerptTruncated, true);
});

test("U146: oversized outline metadata is refused before dispatch", async () => {
  const scripted = scriptedModel(() => assert.fail("oversized outline must not dispatch"));
  const h = setup(scripted.model);
  const refs = await h.publishPack();
  const raw = (await h.vault.readRevision(refs.raw))!;
  const members: ArtifactRef[] = [];
  for (let i = 0; i < 50; i++) {
    const data = { ...raw.data as RawItem, itemId: `material-${i}` };
    const hash = await hashValue(data);
    const ref = await h.vault.putArtifact({ ...raw, artifactId: `material-${i}`, revisionId: hash, contentHash: hash, data,
      provenance: { state: "original", sourceLocator: "x".repeat(2_000) } });
    await h.vault.commitHead(ref, null);
    members.push(ref);
  }
  const result = await new StudyPageBuildStore({ vault: h.vault, model: scripted.model, now: () => NOW, release: "test" })
    .build(input(members));
  expectStatus(result, "failed");
  assert.match(result.detail.integrity.violations.join(" "), /study-outline.*96000/);
  assert.equal(scripted.requests.length, 0);
});

test("U146: a raw HTML span still uses the stored source offsets", async () => {
  let refs!: Refs;
  const body = `<div data-padding="${"x".repeat(600)}">${BODY}</div>`;
  const start = body.indexOf(QUOTE);
  const scripted = scriptedModel((task, inp) => {
    const response = defaultResponse(task, inp, refs);
    if (task === "study-unit" && inp.unitId === "unit-1")
      (response as { blocks: { evidence: unknown }[] }).blocks[0]!.evidence = ev(refs.raw, { kind: "span", start, end: start + QUOTE.length });
    return response;
  });
  const h = setup(scripted.model);
  refs = await h.publishPack();
  refs.raw = await replaceBody(h.vault, refs.raw, body);
  const result = await h.run(input([refs.raw, refs.transcript, refs.list]), "span");
  expectOk(result); expectStatus(result.value, "draft");
  assert.deepEqual(result.value.detail.units[0]!.body[0]!.evidence.anchor, { kind: "span", start, end: start + QUOTE.length });
});

for (const extra of [0, 1]) test(`U146: exact serialized unit ceiling plus ${extra} byte`, async () => {
  let refs!: Refs;
  const scripted = scriptedModel((task, inp) => defaultResponse(task, inp, refs));
  const h = setup(scripted.model);
  refs = await h.publishPack();
  const first = await h.run(input([refs.raw, refs.transcript, refs.list]), "measure");
  expectOk(first); expectStatus(first.value, "draft");
  const request = scripted.requests.find(r => r.task === "study-unit")!;
  const padding = 96_000 - new TextEncoder().encode(request.input + request.instructions).byteLength;
  refs.raw = await replaceBody(h.vault, refs.raw, BODY + "x".repeat(padding + extra));
  const count = scripted.requests.length;
  const result = await h.run(input([refs.raw, refs.transcript, refs.list]), "boundary");
  expectOk(result);
  if (extra === 0) {
    expectStatus(result.value, "draft");
    const dispatched = scripted.requests.slice(count).find(r => r.task === "study-unit")!;
    assert.equal(new TextEncoder().encode(dispatched.input + dispatched.instructions).byteLength, 96_000);
  } else {
    expectStatus(result.value, "failed");
    assert.match(result.value.detail.integrity.violations.join(" "), /study-unit.*96001/);
    assert.deepEqual(scripted.requests.slice(count).map(r => r.task), ["study-outline"]);
  }
});

test("a fixture pack yields a draft: unit order and IDs, verbatim quotes, reconciled counts, recorded generation", async () => {
  let refs!: Refs;
  const scripted = scriptedModel((task, inp) => defaultResponse(task, inp, refs));
  const h = setup(scripted.model);
  refs = await h.publishPack();
  const result = await h.run(input([refs.raw, refs.transcript, refs.list]), "req-1");
  expectOk(result); expectStatus(result.value, "draft");
  const detail = result.value.detail;
  assert.equal(detail.title, "Fixture page");
  // Units follow the outline order and the F5-R2 field order.
  assert.deepEqual(detail.units.map(u => u.unitId), ["unit-1", "unit-2"]);
  assert.deepEqual(Object.keys(detail.units[0]!),
    ["unitId", "header", "cue", "body", "summary", "readCheck", "selfTest", "checkpoints", "markers", "sourceRefs"]);
  // The quote survived the builder's own verbatim re-check against the source.
  assert.equal(detail.units[0]!.body[0]!.kind, "quote");
  assert.equal(detail.units[0]!.body[0]!.text, QUOTE);
  // Integrity reconciled: 2 content chunks cited (the list is not a chunk),
  // self-test and checkpoints as the outline declared.
  assert.deepEqual(detail.integrity.chunks, { expected: 2, actual: 2 });
  assert.deepEqual(detail.integrity.selfTest, { expected: 2, actual: 2 });
  assert.deepEqual(detail.integrity.checkpoints, { expected: 1, actual: 1 });
  assert.deepEqual(detail.integrity.violations, []);
  assert.equal(detail.integrity.rendering.status, "not-verified");
  // Generation went through the broker surface at the routed efforts:
  // outline high, two unit writers medium, final high — receipts recorded.
  assert.deepEqual(scripted.requests.map(r => [r.task, r.effort]),
    [["study-outline", "high"], ["study-unit", "medium"], ["study-unit", "medium"], ["study-final", "high"]]);
  assert.deepEqual(detail.generation.calls.map(c => c.task),
    ["study-outline", "study-unit", "study-unit", "study-final"]);
  assert.ok(Math.abs(detail.generation.accountedUSD - 0.004) < 1e-9);
  // Readback: the stored artifact is a draft — and only a draft. There is
  // no publish state or confirmation anywhere on it (U51 owns that).
  const stored = await h.vault.readRevision(result.value.draft);
  assert.ok(stored);
  assert.equal(stored.kind, "StudyPageDraft");
  assert.equal(stored.state, "draft");
  assert.deepEqual(stored.data, detail);
  assert.deepEqual(stored.inputRefs, [refs.raw, refs.transcript, refs.list]);
  assert.ok(stored.evidenceRefs.length > 0);
  assert.deepEqual(Object.keys(detail).sort(),
    ["buildCacheKey", "courseKey", "generation", "houseFormatRevision", "integrity", "overview", "sourceMap", "title", "units", "weekKey"]);
});

test("an empty evidence pack is refused with zero model calls and no draft", async () => {
  const scripted = scriptedModel(() => { throw new Error("must not be called"); });
  const h = setup(scripted.model);
  const result = await h.run(input([]), "req-1");
  expectOk(result);
  assert.equal(result.value.status, "refused");
  assert.equal(scripted.requests.length, 0);
  assert.equal(await h.vault.readHead("tenant-a", `study-page/${COURSE}/${WEEK}`), null);
});

test("red: a paraphrased quotation fails the draft — the builder re-reads the source, not the model's claim", async () => {
  let refs!: Refs;
  const scripted = scriptedModel((task, inp) => {
    const out = defaultResponse(task, inp, refs) as { blocks?: { text: string }[] };
    if (task === "study-unit" && inp.unitId === "unit-1")
      out.blocks![0]!.text = "duration roughly measures price sensitivity.";
    return out;
  });
  const h = setup(scripted.model);
  refs = await h.publishPack();
  const result = await h.run(input([refs.raw, refs.transcript, refs.list]), "req-1");
  expectOk(result); expectStatus(result.value, "failed");
  assert.ok(result.value.detail.integrity.violations.some(v => v.includes("verbatim")));
  const stored = await h.vault.readRevision(result.value.draft);
  assert.equal(stored?.state, "failed");
});

test("red: professor-list markers with no list in the pack fail the draft (F5-R5)", async () => {
  let refs!: Refs;
  const scripted = scriptedModel((task, inp) => defaultResponse(task, inp, refs));
  const h = setup(scripted.model);
  refs = await h.publishPack();
  const result = await h.run(input([refs.raw, refs.transcript]), "req-1");
  expectOk(result); expectStatus(result.value, "failed");
  const violations = result.value.detail.integrity.violations;
  assert.ok(violations.some(v => v.includes("core-sentence marker is not on the professor's core-sentence list")));
  assert.ok(violations.some(v => v.includes("emphasis marker is not on the professor's emphasis list")));
});

test("a pack without a professor list yields a clean draft when the model emits no list markers", async () => {
  let refs!: Refs;
  const scripted = scriptedModel((task, inp) => {
    const out = defaultResponse(task, inp, refs) as { markers?: { kind: string }[] };
    if (task === "study-unit" && inp.unitId === "unit-1")
      out.markers = out.markers!.filter(m => m.kind !== "core-sentence" && m.kind !== "emphasis");
    return out;
  });
  const h = setup(scripted.model);
  refs = await h.publishPack();
  const result = await h.run(input([refs.raw, refs.transcript]), "req-1");
  expectOk(result); expectStatus(result.value, "draft");
  assert.ok(result.value.detail.units.every(u =>
    u.markers.every(m => m.kind !== "core-sentence" && m.kind !== "emphasis")));
});

test("red: exceeding a marker cap fails the draft (F5-R4)", async () => {
  let refs!: Refs;
  const scripted = scriptedModel((task, inp) => {
    const out = defaultResponse(task, inp, refs) as { markers?: unknown[] };
    if (task === "study-unit" && inp.unitId === "unit-1")
      out.markers = ["duration", "price", "sensitivity", "Opening"].map(text =>
        ({ kind: "evidence", text, evidence: ev(refs.raw) }));
    return out;
  });
  const h = setup(scripted.model);
  refs = await h.publishPack();
  const result = await h.run(input([refs.raw, refs.transcript, refs.list]), "req-1");
  expectOk(result); expectStatus(result.value, "failed");
  assert.ok(result.value.detail.integrity.violations.some(v => v.includes("evidence markers exceed the per-unit cap of 3")));
});

test("red: highlighter coverage above 15% of the body text fails the draft (F5-R4)", async () => {
  let refs!: Refs;
  const scripted = scriptedModel((task, inp) => {
    const out = defaultResponse(task, inp, refs) as { markers?: unknown[] };
    // QUOTE is a whole body block: marked, it alone is more than 15% of the page's body text
    if (task === "study-unit" && inp.unitId === "unit-1")
      out.markers = [{ kind: "evidence", text: QUOTE, evidence: ev(refs.raw) }];
    return out;
  });
  const h = setup(scripted.model);
  refs = await h.publishPack();
  const result = await h.run(input([refs.raw, refs.transcript, refs.list]), "req-1");
  expectOk(result); expectStatus(result.value, "failed");
  assert.ok(result.value.detail.integrity.violations.some(v => /highlighter coverage \d+% exceeds 15% of the body text \(F5-R4\)/.test(v)),
    result.value.detail.integrity.violations.join(" | "));
});

test("a missing pack member leaves a failed draft naming it, with zero model calls", async () => {
  const scripted = scriptedModel(() => { throw new Error("must not be called"); });
  const h = setup(scripted.model);
  const refs = await h.publishPack();
  const ghost: ArtifactRef = { tenantId: "tenant-a", artifactId: `raw-item/${COURSE}/ghost`, revisionId: "no-such-revision" };
  const result = await h.run(input([refs.raw, ghost]), "req-1");
  expectOk(result); expectStatus(result.value, "failed");
  assert.ok(result.value.detail.integrity.violations.some(v => v.includes("evidence member not found")));
  assert.equal(scripted.requests.length, 0);
  const stored = await h.vault.readRevision(result.value.draft);
  assert.equal(stored?.state, "failed");
});

test("rebuilding the same pack returns the stored draft and spends no further model calls", async () => {
  let refs!: Refs;
  const scripted = scriptedModel((task, inp) => defaultResponse(task, inp, refs));
  const h = setup(scripted.model);
  refs = await h.publishPack();
  const pack = input([refs.raw, refs.transcript, refs.list]);
  const first = await h.run(pack, "req-1");
  expectOk(first); expectStatus(first.value, "draft");
  const callsAfterFirst = scripted.requests.length;
  const second = await h.run(pack, "req-2");
  expectOk(second); expectStatus(second.value, "draft");
  assert.deepEqual(second.value.draft, first.value.draft);
  assert.deepEqual(second.value.detail, first.value.detail);
  assert.equal(scripted.requests.length, callsAfterFirst);
  const head = await h.vault.readHeadEntry("tenant-a", first.value.draft.artifactId);
  assert.equal(head?.sequence, 0);
});

test("a cached draft cannot outlive readable evidence", async () => {
  let refs!: Refs;
  const scripted = scriptedModel((task, inp) => defaultResponse(task, inp, refs));
  const h = setup(scripted.model);
  refs = await h.publishPack();
  const pack = input([refs.raw, refs.transcript, refs.list]);
  const first = await h.run(pack, "req-1");
  expectOk(first); expectStatus(first.value, "draft");
  const calls = scripted.requests.length;
  await h.objects.delete("head/tenant-a/" + encodeURIComponent(refs.raw.artifactId));
  const second = await h.run(pack, "req-2");
  expectOk(second); expectStatus(second.value, "failed");
  assert.match(second.value.detail.integrity.violations.join(" "), /not found/);
  assert.equal(scripted.requests.length, calls);
});

test("a professor list revision reuses the verified outline and charges only the unit calls it changes", async () => {
  let refs!: Refs;
  const scripted = scriptedModel((task, inp) => defaultResponse(task, inp, refs));
  const h = setup(scripted.model, "declared-profile");
  refs = await h.publishPack();
  const first = await h.run(input([refs.raw, refs.transcript, refs.list]), "first");
  expectOk(first); expectStatus(first.value, "draft");
  const original = (await h.vault.readRevision(refs.list))!;
  const data: ProfessorListData = { coreSentences: [], emphasizedPhrases: [] };
  const hash = await hashValue(data);
  const next = await h.vault.putArtifact({ ...original, revisionId: hash, contentHash: hash, data });
  await h.vault.commitHead(next, refs.list.revisionId);
  const revised = await h.run({ ...input([refs.raw, refs.transcript, next]), runId: "updated-list" }, "second");
  expectOk(revised); expectStatus(revised.value, "failed");
  const charged = scripted.requests.slice(4);
  // U121: the final's input (unit headers and summaries) is unchanged, so its saved output is reused, not paid again
  assert.deepEqual(charged.map(r => r.task), ["study-unit", "study-unit"]);
  const writers = charged.filter(r => r.task === "study-unit").map(r => JSON.parse(r.input));
  assert.deepEqual(writers.map(w => [w.expectedSelfTest, w.expectedCheckpoints]), [[1, 1], [1, 0]]);
  assert.deepEqual(writers[0].professorList, data);
  assert.match(revised.value.detail.integrity.violations.join(" "), /professor's core-sentence list/);
  assert.deepEqual(revised.value.detail.generation.calls.map(c => c.task), ["study-unit", "study-unit", "study-final"]);
  assert.equal(revised.value.detail.generation.accountedUSD, 0.003);
});

for (const stage of ["study-unit", "study-final"]) {
  test(`a saved outline and finished units survive a new store after budget_wait at ${stage}`, async () => {
    let refs!: Refs;
    let pause = true;
    const scripted = scriptedModel((task, inp) => {
      if (pause && task === stage) {
        pause = false;
        throw new ModelFault("budget_wait", "fixture pause");
      }
      return defaultResponse(task, inp, refs);
    });
    const h = setup(scripted.model);
    refs = await h.publishPack();
    const pack = input([refs.raw, refs.transcript, refs.list]);
    const deps = { vault: h.vault, model: scripted.model, now: () => NOW, release: "test", modelProfileRevision: "profile-a" };
    expectStatus(await new StudyPageBuildStore(deps).build(pack), "waiting_budget");
    assert.equal(await h.vault.readHead("tenant-a", `study-page/${COURSE}/${WEEK}`), null);
    const calls = scripted.requests.length;
    const resumed = await new StudyPageBuildStore(deps).build({ ...pack, runId: "next-run" });
    expectStatus(resumed, "draft");
    // U121: a unit that finished before the pause is read back, never paid again
    assert.deepEqual(scripted.requests.slice(calls).map(r => r.task),
      stage === "study-final" ? ["study-final"] : ["study-unit", "study-unit", "study-final"]);
    assert.deepEqual(resumed.detail.generation.calls.map(c => c.task), ["study-unit", "study-unit", "study-final"]);
    assert.equal(resumed.detail.generation.accountedUSD, 0.003);
    assert.equal(resumed.detail.generation.model, "fixture-model");
  });
}

test("a failed draft cannot replace the saved outline's original counts and source mapping", async () => {
  let refs!: Refs;
  const scripted = scriptedModel((task, inp) => {
    if (task === "study-outline") return { units: [
      { unitId: "unit-1", header: "Original first", memberArtifactIds: [refs.raw.artifactId], expectedSelfTest: 2, expectedCheckpoints: 2 },
      { unitId: "unit-2", header: "Original second", memberArtifactIds: [refs.transcript.artifactId], expectedSelfTest: 1, expectedCheckpoints: 0 } ] };
    return defaultResponse(task, inp, refs);
  });
  const h = setup(scripted.model, "profile-a");
  refs = await h.publishPack();
  const first = await h.run(input([refs.raw, refs.transcript, refs.list]), "first");
  expectOk(first); expectStatus(first.value, "failed");
  const original = (await h.vault.readRevision(refs.list))!;
  const data: ProfessorListData = { coreSentences: [CORE, "Extra fixture sentence."], emphasizedPhrases: [EMPHASIS] };
  const hash = await hashValue(data);
  const next = await h.vault.putArtifact({ ...original, revisionId: hash, contentHash: hash, data });
  await h.vault.commitHead(next, refs.list.revisionId);
  const resumed = await new StudyPageBuildStore({ vault: h.vault, model: scripted.model,
    modelProfileRevision: "profile-a", now: () => NOW, release: "test" })
    .build({ ...input([refs.raw, refs.transcript, next]), runId: "next-run" });
  expectStatus(resumed, "failed");
  // U121: unchanged unit headers and summaries reuse the saved final
  assert.deepEqual(scripted.requests.slice(4).map(r => r.task), ["study-unit", "study-unit"]);
  const writers = scripted.requests.slice(4).filter(r => r.task === "study-unit").map(r => JSON.parse(r.input));
  assert.deepEqual(writers.map(w => [w.unitId, w.header, w.expectedSelfTest, w.expectedCheckpoints,
    w.sources.map((s: ArtifactRef) => [s.artifactId, s.revisionId])]), [
    ["unit-1", "Original first", 2, 2, [[refs.raw.artifactId, refs.raw.revisionId]]],
    ["unit-2", "Original second", 1, 0, [[refs.transcript.artifactId, refs.transcript.revisionId]]] ]);
  assert.deepEqual(resumed.detail.integrity.selfTest, { expected: 3, actual: 2 });
  assert.deepEqual(resumed.detail.integrity.checkpoints, { expected: 2, actual: 1 });
});

for (const change of ["content", "profile", "release", "user", "tenant", "saved-policy-key",
  "saved-malformed-mapping", "saved-incomplete-mapping",
  "undeclared-same-run", "undeclared-new-run"] as const) {
  test(`saved outline reuse honors the ${change} boundary`, async () => {
    let refs!: Refs;
    let pause = true;
    const scripted = scriptedModel((task, inp) => {
      if (pause && task === "study-unit") {
        pause = false;
        throw new ModelFault("budget_wait", "fixture pause");
      }
      return defaultResponse(task, inp, refs);
    });
    const h = setup(scripted.model);
    refs = await h.publishPack();
    let pack = input([refs.raw, refs.transcript, refs.list]);
    const deps = { vault: h.vault, model: scripted.model, now: () => NOW, release: "test",
      modelProfileRevision: change.startsWith("undeclared-") ? undefined : "profile-a" };
    expectStatus(await new StudyPageBuildStore(deps).build(pack), "waiting_budget");
    const calls = scripted.requests.length;
    if (change !== "undeclared-same-run") pack = { ...pack, runId: "next-run" };
    if (change === "content") {
      const original = (await h.vault.readRevision(refs.raw))!;
      const data = { ...original.data as RawItem, body: `${BODY} Revised source fixture.` };
      const hash = await hashValue(data);
      const next = await h.vault.putArtifact({ ...original, revisionId: hash, contentHash: hash, data });
      await h.vault.commitHead(next, refs.raw.revisionId);
      refs = { ...refs, raw: next };
      pack = { ...pack, members: [refs.raw, refs.transcript, refs.list] };
    }
    if (change === "profile") deps.modelProfileRevision = "profile-b";
    if (change === "release") deps.release = "test-next";
    if (change === "user") pack = { ...pack, userId: "user-b" };
    if (change === "tenant") {
      const members = await Promise.all(pack.members.map(async ref => {
        const original = (await h.vault.readRevision(ref))!;
        const next = await h.vault.putArtifact({ ...original, tenantId: "tenant-b" });
        await h.vault.commitHead(next, null);
        return next;
      }));
      refs = { raw: members[0]!, transcript: members[1]!, list: members[2]! };
      pack = { ...pack, tenantId: "tenant-b", members };
    }
    if (change.startsWith("saved-")) {
      const original = await h.vault.readHead("tenant-a", `study-outline/${COURSE}/${WEEK}`);
      assert.ok(original);
      const data = { ...original.data as Record<string, unknown> };
      if (change === "saved-policy-key") data.cacheKey = "earlier-policy-key";
      else data.outline = { units: [{ unitId: "unit-1", header: "Fixture unit one",
        memberArtifactIds: change === "saved-malformed-mapping" ? [refs.raw.artifactId, refs.raw.artifactId] : [refs.raw.artifactId],
        expectedSelfTest: 1, expectedCheckpoints: 1 }] };
      const hash = await hashValue(data);
      const next = await h.vault.putArtifact({ ...original, revisionId: hash, contentHash: hash, data });
      await h.vault.commitHead(next, original.revisionId);
    }
    const resumed = await new StudyPageBuildStore(deps).build(pack);
    expectStatus(resumed, "draft");
    const expected = change === "undeclared-same-run"
      ? ["study-unit", "study-unit", "study-final"] : ["study-outline", "study-unit", "study-unit", "study-final"];
    assert.deepEqual(scripted.requests.slice(calls).map(r => r.task), expected);
    assert.deepEqual(resumed.detail.generation.calls.map(c => c.task), expected);
    assert.deepEqual(resumed.detail.units.flatMap(u => u.sourceRefs), [refs.raw, refs.transcript]);
  });
}

test("an incomplete fresh outline leaves a failed draft but is not cached for the next build", async () => {
  let refs!: Refs;
  let incomplete = true;
  const scripted = scriptedModel((task, inp) => {
    if (task === "study-outline" && incomplete) {
      incomplete = false;
      return { units: [{ unitId: "unit-1", header: "Fixture unit one",
        memberArtifactIds: [refs.raw.artifactId], expectedSelfTest: 1, expectedCheckpoints: 1 }] };
    }
    return defaultResponse(task, inp, refs);
  });
  const h = setup(scripted.model, "profile-a");
  refs = await h.publishPack();
  const first = await h.run(input([refs.raw, refs.transcript, refs.list]), "first");
  expectOk(first); expectStatus(first.value, "failed");
  assert.deepEqual(first.value.detail.integrity.chunks, { expected: 2, actual: 1 });
  assert.match(first.value.detail.integrity.violations.join(" "), /chunk count mismatch/);
  assert.equal((await h.vault.readRevision(first.value.draft))?.state, "failed");
  assert.equal(await h.vault.readHead("tenant-a", `study-outline/${COURSE}/${WEEK}`), null);
  const original = (await h.vault.readRevision(refs.list))!;
  const data: ProfessorListData = { coreSentences: [CORE, "Extra fixture sentence."], emphasizedPhrases: [EMPHASIS] };
  const hash = await hashValue(data);
  const next = await h.vault.putArtifact({ ...original, revisionId: hash, contentHash: hash, data });
  await h.vault.commitHead(next, refs.list.revisionId);
  const calls = scripted.requests.length;
  const resumed = await h.run({ ...input([refs.raw, refs.transcript, next]), runId: "next-run" }, "second");
  expectOk(resumed); expectStatus(resumed.value, "draft");
  assert.deepEqual(scripted.requests.slice(calls).map(r => r.task), ["study-outline", "study-unit", "study-unit", "study-final"]);
  assert.deepEqual(resumed.value.detail.integrity.chunks, { expected: 2, actual: 2 });
});

test("unreadable evidence blocks a saved outline after budget_wait without another model call", async () => {
  let refs!: Refs;
  const scripted = scriptedModel((task, inp) => {
    if (task === "study-unit") throw new ModelFault("budget_wait", "fixture pause");
    return defaultResponse(task, inp, refs);
  });
  const h = setup(scripted.model, "profile-a");
  refs = await h.publishPack();
  const pack = input([refs.raw, refs.transcript, refs.list]);
  const first = await h.run(pack, "first");
  expectOk(first); expectStatus(first.value, "waiting_budget");
  const calls = scripted.requests.length;
  await h.objects.delete("head/tenant-a/" + encodeURIComponent(refs.raw.artifactId));
  const resumed = await new StudyPageBuildStore({ vault: h.vault, model: scripted.model,
    modelProfileRevision: "profile-a", now: () => NOW, release: "test" }).build(pack);
  expectStatus(resumed, "failed");
  assert.match(resumed.detail.integrity.violations.join(" "), /evidence member not found/);
  assert.deepEqual(resumed.detail.units, []);
  assert.equal(scripted.requests.length, calls);
});

test("a previous house format is rebuilt once from the same evidence", async () => {
  let refs!: Refs;
  const scripted = scriptedModel((task, inp) => defaultResponse(task, inp, refs));
  const h = setup(scripted.model);
  refs = await h.publishPack();
  const pack = input([refs.raw, refs.transcript, refs.list]);
  const first = await h.run(pack, "req-1");
  expectOk(first); expectStatus(first.value, "draft");
  const original = (await h.vault.readRevision(first.value.draft))!;
  const data = { ...first.value.detail, houseFormatRevision: "earlier-template" };
  const contentHash = await hashValue(data);
  const old = await h.vault.putArtifact({ ...original, data, contentHash, revisionId: contentHash });
  await h.vault.commitHead(old, original.revisionId);
  const calls = scripted.requests.length;
  const second = await h.run(pack, "req-2");
  expectOk(second); expectStatus(second.value, "draft");
  // U121: only the stored draft's label is old here; the stages were built under the current template, so the rebuild
  // reuses their saved outputs (a real template change alters HOUSE_FORMAT.revision, which every stage key includes)
  assert.deepEqual(scripted.requests.slice(calls).map(r => r.task), []);
  assert.notEqual(second.value.draft.revisionId, old.revisionId);
  const third = await h.run(pack, "req-3");
  expectOk(third); expectStatus(third.value, "draft");
  assert.deepEqual(third.value.draft, second.value.draft);
  assert.equal(scripted.requests.length, calls);
});

test("profile changes and reordered source revisions invalidate a generated draft", async () => {
  let refs!: Refs;
  const scripted = scriptedModel((task, inp) => defaultResponse(task, inp, refs));
  const h = setup(scripted.model);
  refs = await h.publishPack();
  const pack = input([refs.raw, refs.transcript, refs.list]);
  const deps = { vault: h.vault, model: scripted.model, now: () => NOW, release: "test" };
  const first = new StudyPageBuildStore({ ...deps, modelProfileRevision: "profile-a" });
  const second = new StudyPageBuildStore({ ...deps, modelProfileRevision: "profile-b" });
  expectStatus(await first.build(pack), "draft");
  const calls = scripted.requests.length;
  expectStatus(await second.build(pack), "draft");
  assert.equal(scripted.requests.length, 2 * calls);
  expectStatus(await second.build({ ...pack, runId: "next-run" }), "draft");
  assert.equal(scripted.requests.length, 2 * calls);
  expectStatus(await second.build(input([refs.transcript, refs.raw, refs.list])), "draft");
  // U121: the reordered pack rebuilds the draft and its outline; units and the final with unchanged inputs are reused
  assert.equal(scripted.requests.length, 2 * calls + 1);
});

test("unconfigured model profiles resume within a run and rebuild on the next run", async () => {
  let refs!: Refs;
  const scripted = scriptedModel((task, inp) => defaultResponse(task, inp, refs));
  const h = setup(scripted.model);
  refs = await h.publishPack();
  const pack = input([refs.raw, refs.transcript, refs.list]);
  for (const runId of ["first", "first", "second"]) {
    const result = await h.run({ ...pack, runId }, runId);
    expectOk(result); expectStatus(result.value, "draft");
    assert.equal(scripted.requests.length, runId === "first" ? 4 : 8);
  }
});

test("a keyed test adapter sees stable stage IDs on a retry and distinct IDs for a changed profile", async () => {
  let refs!: Refs;
  const scripted = scriptedModel((task, inp) => defaultResponse(task, inp, refs));
  const attempts = new Map<string, Awaited<ReturnType<ModelPort["generate"]>>>();
  let pause = true;
  const model: ModelPort = { async generate(request) {
    const prior = attempts.get(request.requestId);
    if (prior) return prior;
    if (request.task === "study-final" && pause) {
      pause = false;
      throw new ModelFault("budget_wait", "fixture");
    }
    const result = await scripted.model.generate(request);
    attempts.set(request.requestId, result);
    return result;
  } };
  const h = setup(model);
  refs = await h.publishPack();
  const pack = input([refs.raw, refs.transcript, refs.list]);
  const deps = { model, vault: h.vault, release: "test", now: () => NOW };
  const first = new StudyPageBuildStore({ ...deps, modelProfileRevision: "profile-a" });
  const next = new StudyPageBuildStore({ ...deps, modelProfileRevision: "profile-b" });
  expectStatus(await first.build(pack), "waiting_budget");
  assert.equal(attempts.size, 3);
  expectStatus(await first.build(pack), "draft");
  assert.equal(attempts.size, 4);
  expectStatus(await next.build(pack), "draft");
  assert.equal(attempts.size, 8);
});

// Metering through the real broker: the B02.6 Terra adapter over a real
// SqlitePaidCounter, with a fake transport that answers per stage. The
// generation calls are admitted by the shared counter before dispatch.
const keyVault: KeyVaultPort = { async resolve() { return "synthetic-test-key"; } };
function terraTransport(refs: Refs) {
  const calls: { path: string; body: Record<string, unknown> }[] = [];
  const http: typeof fetch = async (fetchInput, init) => {
    const path = String(fetchInput).replace("https://api.openai.com/v1/", "");
    const body = JSON.parse(String(init?.body ?? "{}")) as Record<string, unknown>;
    calls.push({ path, body });
    if (path === "responses/input_tokens")
      return new Response(JSON.stringify({ input_tokens: 10 }), { status: 200 });
    if (path === "responses") {
      const payload = JSON.parse(String(body.input)) as { stage?: string; unitId?: string };
      const task = payload.stage === "outline" ? "study-outline"
        : payload.stage === "unit" ? "study-unit" : "study-final";
      const out = defaultResponse(task, payload, refs);
      return new Response(JSON.stringify({ id: "resp-fixture-1", status: "completed", model: TERRA_MODEL,
        output: [{ type: "message", content: [{ type: "output_text", text: JSON.stringify(out) }] }],
        usage: { input_tokens: 10, output_tokens: 5 } }), { status: 200 });
    }
    throw new Error(`unexpected path ${path}`);
  };
  return { http, calls, paidCalls: () => calls.filter(c => c.path === "responses") };
}

function dispatchWith(vault: VaultStore, model: ModelPort, pack: BuildStudyPageInput, requestId: string) {
  const store = new StudyPageBuildStore({ vault, model, now: () => NOW, release: "test" });
  const action = buildStudyPageAction(store);
  const audit = { record: async () => null, complete: async () => {} };
  return dispatchAction(AUTH, { tenantId: pack.tenantId, pluginId: "study-page-builder",
    actionId: action.id, requestId, resourceRefs: pack.members, input: pack }, action, audit, () => NOW);
}

test("generation traverses the shared paid counter at the routed efforts (real broker adapter)", async () => {
  const seed = setup(scriptedModel(() => { throw new Error("unused"); }).model);
  const refs = await seed.publishPack();
  const live = terraTransport(refs);
  const { sql } = nodeSqlitePort();
  const counter = new SqlitePaidCounter(sql, "tenant-a", () => DAY);
  const adapter = new TerraTestAdapter("tenant-a", "owner-openai", keyVault, counter, live.http, async () => {});
  const result = await dispatchWith(seed.vault, adapter, input([refs.raw, refs.transcript, refs.list]), "req-1");
  expectOk(result); expectStatus(result.value, "draft");
  // Four paid calls — outline, two unit writers, final — each admitted by
  // the counter and sent at the effort ROUTES assigns its task.
  const paid = live.calls.filter(c => c.path === "responses");
  assert.equal(paid.length, 4);
  assert.deepEqual(paid.map(c => (c.body.reasoning as { effort: string }).effort),
    ["high", "medium", "medium", "high"]);
  // Settled usage is the counter's own accounting: 4 × charge(10 in, 5 out).
  assert.ok(Math.abs(result.value.detail.generation.accountedUSD - 0.0002) < 1e-9);
  // The debit is real in the shared counter: 0.0002 of the 5.00 day is
  // gone, so a bound that only fits without the debit now waits.
  await assert.rejects(counter.run(4.9999, async () => ({ value: "x", accountedUSD: 0 })),
    (error: unknown) => error instanceof ModelFault && error.code === "budget_wait");
});

test("at the daily cap the broker refuses before dispatch: waiting_budget and zero paid calls", async () => {
  const seed = setup(scriptedModel(() => { throw new Error("unused"); }).model);
  const refs = await seed.publishPack();
  const live = terraTransport(refs);
  const { sql } = nodeSqlitePort();
  const counter = new SqlitePaidCounter(sql, "tenant-a", () => DAY, { capUSD: 0.0001 });
  const adapter = new TerraTestAdapter("tenant-a", "owner-openai", keyVault, counter, live.http, async () => {});
  const result = await dispatchWith(seed.vault, adapter, input([refs.raw, refs.transcript, refs.list]), "req-cap");
  expectOk(result);
  assert.equal(result.value.status, "waiting_budget");
  assert.equal(live.paidCalls().length, 0);
  assert.equal(await seed.vault.readHead("tenant-a", `study-page/${COURSE}/${WEEK}`), null);
});

test("cross-tenant dispatch is denied and malformed inputs fail exact-shape validation", async () => {
  let refs!: Refs;
  const scripted = scriptedModel((task, inp) => defaultResponse(task, inp, refs));
  const h = setup(scripted.model);
  refs = await h.publishPack();
  const foreign: BuildStudyPageInput = { ...input([refs.raw]), tenantId: "tenant-b",
    members: [{ ...refs.raw, tenantId: "tenant-b" }] };
  const denied = await h.run(foreign, "req-x");
  assert.equal(denied.ok, false);
  assert.equal(h.records.at(-1)!.outcome, "denied");
  const good = input([refs.raw, refs.transcript, refs.list]);
  assert.equal(isBuildStudyPageInput(good), true);
  assert.equal(isBuildStudyPageInput({ ...good, members: [{ ...refs.raw, tenantId: "tenant-b" }] }), false);
  assert.equal(isBuildStudyPageInput({ ...good, extra: 1 }), false);
  const { weekKey: _dropped, ...missingWeek } = good;
  assert.equal(isBuildStudyPageInput(missingWeek), false);
  assert.equal(isBuildStudyPageInput({ ...good, members: "not-an-array" }), false);
});

// U78: a Transcript source carries its segment times to the unit writer, which is told to cite one segment's time for
// the professor's words; a unit without a transcript is sent exactly what it was before (same instructions, same payload).
const sha = async (value: string) => [...new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(value)))]
  .map(v => v.toString(16).padStart(2, "0")).join("");
test("a transcript source carries its segment times; a unit without one is sent byte-identical instructions and payload", async () => {
  let refs!: Refs;
  const scripted = scriptedModel((task, inp) => defaultResponse(task, inp, refs));
  const h = setup(scripted.model);
  refs = await h.publishPack();
  const result = await h.run(input([refs.raw, refs.transcript, refs.list]), "req-u78");
  expectOk(result); expectStatus(result.value, "draft");
  const [rawUnit, talkUnit] = scripted.requests.filter(r => r.task === "study-unit");
  const talk = JSON.parse(talkUnit!.input).sources[0];
  assert.deepEqual(talk.segments, [{ startSeconds: 0, endSeconds: 30, text: SEG0 }, { startSeconds: 30, endSeconds: 60, text: SEG1 }]);
  assert.match(talkUnit!.instructions, /"kind":"time","startSeconds"/);
  assert.deepEqual(Object.keys(JSON.parse(rawUnit!.input).sources[0]), ["artifactId", "revisionId", "locator", "text"]);
  assert.doesNotMatch(rawUnit!.instructions, /"kind":"time"/);
  // Pinned on main 319c2476 (before U78): the non-transcript unit request is unchanged.
  assert.equal(await sha(rawUnit!.instructions), "dc54d5dce06de040f0049e2772a73fef1130793493c08ebef5b6a4f2f6ea4d61");
  assert.equal(await sha(rawUnit!.input), "aa8ad6f709c5e26934375b8e03cf2e7f339c535aad186c810b35cb2cfc07e887");
  // The page's cache key is unchanged too (HOUSE_FORMAT.revision is not bumped): a stored draft is never rebuilt by U78.
  assert.equal(result.value.detail.houseFormatRevision, "study-page/F5-v1");
});

test("red: a time anchor whose text is in another segment fails the draft (F5-R6)", async () => {
  let refs!: Refs;
  const scripted = scriptedModel((task, inp) => {
    const out = defaultResponse(task, inp, refs) as { blocks?: { text: string }[] };
    // SEG1's words, cited at segment 0's time
    if (inp.unitId === "unit-2") out.blocks![0]!.text = "exam point fixture gamma appears";
    return out;
  });
  const h = setup(scripted.model);
  refs = await h.publishPack();
  const result = await h.run(input([refs.raw, refs.transcript, refs.list]), "req-u78-red");
  expectOk(result);
  assert.equal(result.value.status, "failed");
});

// U121: a build the daily cap stops partway is finished by a later build, which pays only for the stages that never
// finished. Real TerraTestAdapter and SqlitePaidCounter (the paid-attempt replay rule), fake OpenAI transport, stable runId
// as the collection round uses: the outline and unit 1 settle on day 1, unit 2 hits the cap; on day 2 the same pack is built.
test("a cap mid-build is finished later with no stage paid twice (keyed adapter, stable runId)", async () => {
  const vault = new VaultStore(new MemoryObjectStore());
  const course = "2099-1/SYN-121/01", week = "week-07", now = "2026-12-13T00:00:00Z";
  const pub = async (itemId: string, body: string): Promise<ArtifactRef> => {
    const data: RawItem = { itemId, modifiedAt: now, kind: "material", tenantId: "tenant-a", sourceId: "canvas", courseKey: course,
      title: "Fixture " + itemId, body, sourceLocator: "canvas:" + itemId, bodyFetched: true, weekKey: week, attachments: [] };
    const revisionId = await hashValue(data);
    const ref: ArtifactRef = { tenantId: "tenant-a", artifactId: `raw-item/${course}/${itemId}`, revisionId };
    await vault.commitHead(await vault.putArtifact({ schemaVersion: "1", ...ref, kind: "RawItem", courseKey: course, weekKey: week,
      observedAt: now, contentHash: revisionId, provenance: { state: "original", sourceLocator: "canvas:" + itemId }, state: "complete",
      producer: { pluginId: "lms-watch", version: "0.1.0", runId: "fixture", release: "test" }, inputRefs: [], evidenceRefs: [], data }), null);
    return ref;
  };
  const A = await pub("a", "과제는 매주 금요일 자정까지 제출합니다."), B = await pub("b", "실습 보고서는 조별로 작성합니다.");
  const ev = (r: ArtifactRef) => ({ artifactId: r.artifactId, revisionId: r.revisionId, anchor: { kind: "body" } });
  const unit = (r: ArtifactRef, text: string) => ({ cue: "c", summary: "s", readCheck: "r", selfTest: [], checkpoints: [], markers: [],
    blocks: [{ kind: "quote", text, locator: "canvas:x", evidence: ev(r) }] });
  const dispatched: string[] = [];
  const http: typeof fetch = async (url, init) => {
    if (String(url).endsWith("responses/input_tokens")) return new Response(JSON.stringify({ input_tokens: 10 }), { status: 200 });
    const p = JSON.parse((JSON.parse(String(init?.body)) as { input: string }).input) as { stage: string; unitId?: string };
    dispatched.push(p.stage + (p.unitId ? ":" + p.unitId : ""));
    const out = p.stage === "outline" ? { units: [
        { unitId: "u1", header: "h1", memberArtifactIds: [A.artifactId], expectedSelfTest: 0, expectedCheckpoints: 0 },
        { unitId: "u2", header: "h2", memberArtifactIds: [B.artifactId], expectedSelfTest: 0, expectedCheckpoints: 0 }] }
      : p.stage === "final" ? { title: "t", overview: "o" }
      : p.unitId === "u1" ? unit(A, "과제는 매주 금요일 자정까지 제출합니다.") : unit(B, "실습 보고서는 조별로 작성합니다.");
    return new Response(JSON.stringify({ id: "resp-" + dispatched.length, status: "completed", model: TERRA_MODEL,
      output: [{ type: "message", content: [{ type: "output_text", text: JSON.stringify(out) }] }],
      usage: { input_tokens: 10, output_tokens: 1000 } }), { status: 200 });
  };
  const { sql } = nodeSqlitePort();
  let day = "2026-12-13";
  const keys: KeyVaultPort = { async resolve() { return "synthetic-test-key"; } };
  const charge = (i: number, o: number) => Math.ceil(i * TERRA_PRICING.inputUpperPerMillion + o * TERRA_PRICING.outputPerMillion) / 1_000_000;
  const build = (capUSD: number) => {
    const meter = new SqlitePaidCounter(sql, "tenant-a", () => day, { capUSD });
    const model = new TerraTestAdapter("tenant-a", "owner-openai", keys, meter, http, async () => {});
    return { meter, run: () => new StudyPageBuildStore({ vault, model, now: () => now, release: "test" }).build({
      tenantId: "tenant-a", userId: "user-a", runId: "study-round:stable", courseKey: course, weekKey: week, members: [A, B] }) };
  };
  // the outline and unit 1 settle; unit 2's reservation is over the cap
  const first = build(charge(10, 1000) + charge(10, 4096) + charge(10, 1000) / 2);
  expectStatus(await first.run(), "waiting_budget");
  assert.deepEqual(dispatched, ["outline", "unit:u1"]);
  day = "2026-12-14";
  const second = build(100);
  const done = await second.run();
  expectStatus(done, "draft");
  assert.deepEqual(dispatched, ["outline", "unit:u1", "unit:u2", "final"], "only the stages that never finished are dispatched");
  assert.deepEqual(second.meter.receipts(day).map(r => r.status), ["settled", "settled"], "day 2 pays for unit 2 and the final only");
  // the saved outline is not re-listed (as before U121); unit 1 comes from its saved record, never paid again
  assert.deepEqual(done.detail.generation.calls.map(c => c.task), ["study-unit", "study-unit", "study-final"],
    "each unit and the final are listed once");
});
