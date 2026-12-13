import assert from "node:assert/strict";
import test from "node:test";

import type { ArtifactRef } from "../packages/contracts/src/artifacts.js";
import type { DocumentParseResult, ParsedBlockKind } from "../packages/contracts/src/document-parse.js";
import { cutMaterialAnchors } from "../packages/contracts/src/material-anchors.js";
import { mappingRunSchema } from "../packages/contracts/src/offline-mapping-wire.js";
import type { AttributedRecording, MappingRunData } from "../packages/contracts/src/offline-mapping.js";
import type { TranscriptData } from "../packages/contracts/src/speech.js";
import { MaterialAnchorStore } from "../packages/vault/src/material-anchors.js";
import { MemoryObjectStore } from "../packages/vault/src/memory-object-store.js";
import { publishRevision } from "../packages/vault/src/publish-revision.js";
import { VaultStore } from "../packages/vault/src/vault-store.js";
import { OfflineMappingStore } from "../workers/study/src/offline-mapping.js";

// U46.2: a mapped span names the section (단원) its anchor sits under, taken from the material's own heading blocks,
// and the heading cites its own page. A material without headings yields no section, never an invented one.
// Synthetic lecture and textbook only.
const tenantId = "tenant-a";
const book: ArtifactRef = { tenantId, artifactId: "material-ds", revisionId: "rev-1" };
const handout: ArtifactRef = { tenantId, artifactId: "material-handout", revisionId: "rev-1" };

function parsed(ref: ArtifactRef, blocks: readonly [number, ParsedBlockKind, string][]): DocumentParseResult {
  return {
    markdown: blocks.map(([, , t]) => t).join("\n"),
    blocks: blocks.map(([page, kind, text], index) => ({ index, kind, text, level: kind === "heading" ? 1 : null,
      markdownSpan: { start: 0, end: 1 }, leaf: { kind: "source", ref: { ...ref, anchor: { kind: "page", page } } } })),
    receipt: { tenantId, source: ref, sourceSha256: "f".repeat(64), fileType: "pdf", parser: { id: "fixture", version: "1" },
      markdownSha256: "0".repeat(64), blockCount: blocks.length, pageCount: 9,
      fidelity: { tables: "none-present", ocrUsed: false, unsupportedConstructs: [], partial: false, pageBoundaries: "layout" },
      warnings: [], parsedAt: "2026-12-13T00:00:00Z" },
  };
}

const segmentTexts = [
  "머리말에서는 이 책의 목표를 설명한다",   // 0 → p.1, before any heading: no section
  "스택은 후입선출 구조이다",               // 1 → p.3, under 3장 스택 (p.2)
  "push 연산은 원소를 맨 위에 넣는다",       // 2 → p.4, still under 3장 스택 (p.2)
  "큐는 선입선출 구조이다",                 // 3 → p.6, under 4장 큐 (p.5)
  "실습 과제는 금요일까지 제출한다",         // 4 → the handout, which has no headings
];
const transcriptData: TranscriptData = {
  itemId: "item-1", courseKey: "course-ds", contentId: "offline-1", status: "complete",
  text: segmentTexts.join(" "), gaps: [], accountedUSD: 0, occurrence: null, wordTimeFlags: [],
  completeness: { expected: segmentTexts.length, present: segmentTexts.map((_, i) => i), missing: [] },
  segments: segmentTexts.map((text, index) => ({ index, chunk: { tenantId, artifactId: "chunk", revisionId: String(index) },
    result: { tenantId, artifactId: "stt", revisionId: String(index) }, startSeconds: index * 30, endSeconds: index * 30 + 30,
    text, words: [], accountedUSD: 0 })),
};
const recording: AttributedRecording = { recording: { tenantId, artifactId: "recording-1", revisionId: "r1" }, courseKey: "course-ds", meetingId: "2026-12-10#1" };

test("a mapped span names its section from the material's own headings, and the heading cites its page", async () => {
  const objects = new MemoryObjectStore(), vault = new VaultStore(objects), anchors = new MaterialAnchorStore(objects, tenantId);
  const bookAnchors = await cutMaterialAnchors({ edition: "3rd edition", parse: parsed(book, [
    [1, "paragraph", "머리말에서는 이 책의 목표를 설명한다."],
    [2, "heading", "3장 스택"], [3, "paragraph", "스택은 후입선출 구조이다."], [4, "paragraph", "push 연산은 원소를 맨 위에 넣는다."],
    [5, "heading", "4장 큐"], [6, "paragraph", "큐는 선입선출 구조이다."],
  ]) });
  await anchors.commit(bookAnchors);
  await anchors.commit(await cutMaterialAnchors({ edition: "2026 handout", parse: parsed(handout, [[1, "paragraph", "실습 과제는 금요일까지 제출한다."]]) }));
  const transcript = (await publishRevision(vault, {
    schemaVersion: "1", tenantId, artifactId: "transcript-1", kind: "Transcript", courseKey: "course-ds",
    provenance: { state: "derived", method: "stitch" }, state: "complete",
    producer: { pluginId: "transcribe", version: "1", runId: "run-0", release: "test" },
    inputRefs: [recording.recording], evidenceRefs: [], data: transcriptData,
  }, () => "2026-12-13T00:00:00Z")).ref;
  const store = new OfflineMappingStore({ objects, vault, now: () => "2026-12-13T01:00:00Z", release: "test" });
  const out = await store.map({ tenantId, userId: "user-1", runId: "run-1", transcript, recording, materials: [book, handout] });
  assert.equal(out.status, "mapped");
  if (out.status !== "mapped") return;
  const run = (await vault.readRevision(out.mapping))!.data as MappingRunData;
  const heading = (text: string) => bookAnchors.find(a => a.block.text === text)!.anchorId;
  assert.deepEqual(run.results.map(r => [r.state, r.primary?.page, r.primary?.section ?? null]), [
    ["mapped", 1, null],
    ["mapped", 3, { heading: "3장 스택", page: 2, anchorId: heading("3장 스택") }],
    ["mapped", 4, { heading: "3장 스택", page: 2, anchorId: heading("3장 스택") }],
    ["mapped", 6, { heading: "4장 큐", page: 5, anchorId: heading("4장 큐") }],
    ["mapped", 1, null],
  ]);
  assert.ok(mappingRunSchema.safeParse(run).success, "the wire schema accepts a run with sections");
});

test("a run stored before sections existed still reads, with no section", () => {
  const candidate = { anchorId: "a1", material: book, edition: "3rd edition", page: 3, blockIndex: 2, score: 0.9 };
  const legacy = { algorithm: "bigram-containment/v1", transcript: book, recording, materials: [book], results: [{
    span: { segmentIndex: 0, startSeconds: 0, endSeconds: 30 }, state: "mapped", primary: candidate, candidates: [candidate],
    unresolvedReason: null, repeatOfSegment: null, lecturerSpeech: "스택", materialText: "스택", sttCorrections: [], textbookTypos: [] }] };
  const parsedRun = mappingRunSchema.safeParse(legacy);
  assert.ok(parsedRun.success);
  assert.equal(parsedRun.data?.results[0]?.primary?.section ?? null, null);
});
