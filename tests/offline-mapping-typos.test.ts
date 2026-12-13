import assert from "node:assert/strict";
import test from "node:test";

import type { ArtifactRef } from "../packages/contracts/src/artifacts.js";
import type { DocumentParseResult } from "../packages/contracts/src/document-parse.js";
import { cutMaterialAnchors } from "../packages/contracts/src/material-anchors.js";
import type { AttributedRecording, MappingRunData, TextbookTypoPort, TextbookTypoRequest } from "../packages/contracts/src/offline-mapping.js";
import type { TranscriptData } from "../packages/contracts/src/speech.js";
import { MaterialAnchorStore } from "../packages/vault/src/material-anchors.js";
import { MemoryObjectStore } from "../packages/vault/src/memory-object-store.js";
import { publishRevision } from "../packages/vault/src/publish-revision.js";
import { VaultStore } from "../packages/vault/src/vault-store.js";
import { ModelFault, PaidCallActive, PaidOutcomeUnknown } from "../packages/contracts/src/model.js";
import { OfflineMappingStore } from "../workers/study/src/offline-mapping.js";

// U48.2: suspected textbook typos come from a reasoning stage behind TextbookTypoPort. Only a quote found verbatim in
// the span's own anchored material block is kept, citing that block and page; the material is never rewritten. No
// port (production until U48.3 binds one) reads as not enabled; a student without a key reads as no key. Fake port only.
const tenantId = "tenant-a";
const book: ArtifactRef = { tenantId, artifactId: "material-ds", revisionId: "rev-1" };
const parse = (blocks: readonly [number, string][]): DocumentParseResult => ({
  markdown: blocks.map(([, t]) => t).join("\n"),
  blocks: blocks.map(([page, text], index) => ({ index, kind: "paragraph", text, level: null, markdownSpan: { start: 0, end: 1 },
    leaf: { kind: "source", ref: { ...book, anchor: { kind: "page", page } } } })),
  receipt: { tenantId, source: book, sourceSha256: "f".repeat(64), fileType: "pdf", parser: { id: "fixture", version: "1" },
    markdownSha256: "0".repeat(64), blockCount: blocks.length, pageCount: 9,
    fidelity: { tables: "none-present", ocrUsed: false, unsupportedConstructs: [], partial: false, pageBoundaries: "layout" },
    warnings: [], parsedAt: "2026-12-13T00:00:00Z" },
});
const speech = ["스택은 후입선출 구조이다", "push 연산은 원소를 맨 위에 넣는다", "오늘 점심은 뭐 먹지"];
const transcriptData: TranscriptData = {
  itemId: "item-1", courseKey: "course-ds", contentId: "offline-1", status: "complete", text: speech.join(" "), gaps: [],
  accountedUSD: 0, occurrence: null, wordTimeFlags: [], completeness: { expected: 3, present: [0, 1, 2], missing: [] },
  segments: speech.map((text, index) => ({ index, chunk: { tenantId, artifactId: "chunk", revisionId: String(index) },
    result: { tenantId, artifactId: "stt", revisionId: String(index) }, startSeconds: index * 30, endSeconds: index * 30 + 30,
    text, words: [], accountedUSD: 0 })),
};
const recording: AttributedRecording = { recording: { tenantId, artifactId: "recording-1", revisionId: "r1" }, courseKey: "course-ds", meetingId: "2026-12-10#1" };

async function run(typos?: TextbookTypoPort, shared?: { objects: MemoryObjectStore; vault: VaultStore }) {
  const objects = shared?.objects ?? new MemoryObjectStore(), vault = shared?.vault ?? new VaultStore(objects);
  const anchors = await cutMaterialAnchors({ edition: "3판", parse: parse([[141, "스택은 후입선출 구조이다."], [142, "push 연산은 원소를 맨 위에 넣는다."]]) });
  await new MaterialAnchorStore(objects, tenantId).commit(anchors);
  const transcript = (await publishRevision(vault, { schemaVersion: "1", tenantId, artifactId: "transcript-1", kind: "Transcript",
    courseKey: "course-ds", provenance: { state: "derived", method: "stitch" }, state: "complete",
    producer: { pluginId: "transcribe", version: "1", runId: "run-0", release: "test" }, inputRefs: [recording.recording],
    evidenceRefs: [], data: transcriptData }, () => "2026-12-13T00:00:00Z")).ref;
  const store = new OfflineMappingStore({ objects, vault, now: () => "2026-12-13T01:00:00Z", release: "test", ...(typos ? { typos } : {}) });
  const out = await store.map({ tenantId, userId: "user-1", runId: "run-1", transcript, recording, materials: [book] });
  assert.equal(out.status, "mapped");
  const mapped = out as Extract<typeof out, { status: "mapped" }>;
  const data = (await vault.readRevision(mapped.mapping))!.data as MappingRunData;
  return { data, anchors, publication: mapped.publication, objects, vault };
}

test("with no typo stage bound the review says the check is not enabled, and no typo is proposed", async () => {
  const { data } = await run();
  assert.equal(data.typoReview, "not-enabled");
  assert.ok(data.results.every(r => r.textbookTypos.length === 0));
});

test("a student without their own key gets no typos and the no-key reason, never the not-enabled one", async () => {
  const { data } = await run({ async propose() { return { status: "no-student-key" }; } });
  assert.equal(data.typoReview, "no-student-key");
  assert.ok(data.results.every(r => r.textbookTypos.length === 0));
});

test("only a quote found verbatim in the span's own block is kept, citing block and page; the material is untouched", async () => {
  const seen: TextbookTypoRequest[] = [];
  const { data, anchors } = await run({ async propose(request) {
    seen.push(request);
    const stack = request.spans.find(s => s.segmentIndex === 0)!, push = request.spans.find(s => s.segmentIndex === 1)!;
    return { status: "proposed", typos: [
      { segmentIndex: 0, anchorId: stack.anchorId, quote: "후입선출", suggested: "후입 선출" },        // verbatim: kept
      { segmentIndex: 0, anchorId: stack.anchorId, quote: "후입 선출 구조", suggested: "x" },        // not in the block: dropped
      { segmentIndex: 1, anchorId: stack.anchorId, quote: "스택은", suggested: "스택이" },           // another span's block: dropped
      { segmentIndex: 1, anchorId: push.anchorId, quote: "", suggested: "x" },                      // empty quote: dropped
      { segmentIndex: 1, anchorId: push.anchorId, quote: "원소를", suggested: "원소를" },             // no change proposed: dropped
    ] };
  } });
  assert.equal(data.typoReview, "checked");
  // The stage reads each mapped span's verbatim speech and its anchored block, and nothing for an unresolved span.
  assert.deepEqual(seen[0]!.spans.map(s => [s.segmentIndex, s.lecturerSpeech, s.materialText, s.page]),
    [[0, speech[0], "스택은 후입선출 구조이다.", 141], [1, speech[1], "push 연산은 원소를 맨 위에 넣는다.", 142]]);
  const stack = anchors.find(a => a.page === 141)!;
  assert.deepEqual(data.results[0]!.textbookTypos, [{ quote: "후입선출", suggested: "후입 선출", anchorId: stack.anchorId, blockIndex: 0, page: 141 }]);
  assert.deepEqual(data.results[1]!.textbookTypos, []);
  assert.equal(data.results[0]!.materialText, "스택은 후입선출 구조이다.", "the material text is never rewritten");
});

test("a typo stage that fails leaves the mapping published with no typos and says the check did not run", async () => {
  const { data } = await run({ async propose() { throw new Error("synthetic provider fault"); } });
  assert.equal(data.typoReview, "failed");
  assert.ok(data.results.some(r => r.state === "mapped") && data.results.every(r => r.textbookTypos.length === 0));
});

test("U48.4: a cap refusal before dispatch records budget-wait, but an outcome that may have been sent stays failed", async () => {
  const refuse = (error: Error): TextbookTypoPort => ({ async propose() { throw error; } });
  assert.equal((await run(refuse(new ModelFault("budget_wait", "daily cap")))).data.typoReview, "budget-wait");
  assert.equal((await run(refuse(new PaidCallActive()))).data.typoReview, "budget-wait");
  assert.equal((await run(refuse(new PaidOutcomeUnknown()))).data.typoReview, "failed", "a call that may have reached the provider is not retried as a wait");
  assert.equal((await run(refuse(new ModelFault("provider_failed", "x")))).data.typoReview, "failed");
});

test("U48.4: the typo stage is asked once per mapping revision; a rerun reads the stored answer instead of asking again", async () => {
  let asked = 0;
  const port: TextbookTypoPort = { async propose(request) {
    asked++;
    const span = request.spans[0]!;
    return { status: "proposed", typos: [{ segmentIndex: span.segmentIndex, anchorId: span.anchorId, quote: "후입선출", suggested: "후입 선출" }] };
  } };
  const first = await run(port);
  const again = await run(port, first);
  assert.equal(asked, 1, "the same mapping revision never pays for the typo stage twice");
  assert.equal(again.publication, "already-committed");
  assert.deepEqual(again.data, first.data);
});

test("U48.4: a run that did not get an answer (budget wait, no key) asks again on the next run", async () => {
  let asked = 0, answer: "wait" | "no-key" | "ok" = "wait";
  const port: TextbookTypoPort = { async propose() {
    asked++;
    if (answer === "wait") throw new ModelFault("budget_wait", "daily cap");
    return answer === "no-key" ? { status: "no-student-key" } : { status: "proposed", typos: [] };
  } };
  const first = await run(port);
  answer = "no-key";
  const second = await run(port, first);
  answer = "ok";
  const third = await run(port, first);
  assert.deepEqual([first.data.typoReview, second.data.typoReview, third.data.typoReview, asked], ["budget-wait", "no-student-key", "checked", 3]);
});
