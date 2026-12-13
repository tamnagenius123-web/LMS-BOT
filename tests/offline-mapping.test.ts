import assert from "node:assert/strict";
import test from "node:test";

import type { ArtifactRef } from "../packages/contracts/src/artifacts.js";
import type { DocumentParseResult } from "../packages/contracts/src/document-parse.js";
import { cutMaterialAnchors } from "../packages/contracts/src/material-anchors.js";
import { mapTranscriptToAnchors, type AttributedRecording, type MappingRunData } from "../packages/contracts/src/offline-mapping.js";
import type { TranscriptData } from "../packages/contracts/src/speech.js";
import { MaterialAnchorStore } from "../packages/vault/src/material-anchors.js";
import { MemoryObjectStore } from "../packages/vault/src/memory-object-store.js";
import { publishRevision } from "../packages/vault/src/publish-revision.js";
import { VaultStore } from "../packages/vault/src/vault-store.js";
import { composeStudyActions, type StudyPorts } from "../workers/study/src/composition.js";
import { OfflineMappingStore, offlineMappingAction, type OfflineMapInput } from "../workers/study/src/offline-mapping.js";

// Synthetic lecture and textbook; no real course data, no provider call.
const tenantId = "tenant-a";
const bookA: ArtifactRef = { tenantId, artifactId: "material-ds", revisionId: "rev-1" };
const bookB: ArtifactRef = { tenantId, artifactId: "material-ds-handout", revisionId: "rev-1" };

function parsed(ref: ArtifactRef, blocks: readonly [number, string][]): DocumentParseResult {
  return {
    markdown: blocks.map(([, t]) => t).join("\n"),
    blocks: blocks.map(([page, t], index) => ({ index, kind: "paragraph", text: t, level: null, markdownSpan: { start: 0, end: 1 },
      leaf: { kind: "source", ref: { ...ref, anchor: { kind: "page", page } } } })),
    receipt: { tenantId, source: ref, sourceSha256: "f".repeat(64), fileType: "pdf", parser: { id: "fixture", version: "1" },
      markdownSha256: "0".repeat(64), blockCount: blocks.length, pageCount: 9,
      fidelity: { tables: "none-present", ocrUsed: false, unsupportedConstructs: [], partial: false, pageBoundaries: "layout" },
      warnings: [], parsedAt: "2026-12-13T00:00:00Z" },
  };
}

const segmentTexts = [
  "스택은 후입선출 구조이다",                 // 0 → mapped (p.1)
  "push 연산음 원소를 맨 위에 넣는다",          // 1 → mapped (p.2), STT near-miss 연산음 → 연산은
  "오늘 점심은 뭐 먹지",                      // 2 → unresolved, no defensible anchor
  "다시 말하지만 스택은 후입선출 구조이다",      // 3 → mapped, repeat of 0
  "큐는 선입선출 구조이다",                   // 4 → unresolved, ambiguous between two materials
];

const transcriptData: TranscriptData = {
  itemId: "item-1", courseKey: "course-ds", contentId: "offline-1", status: "complete",
  text: segmentTexts.join(" "), gaps: [], accountedUSD: 0, occurrence: null, wordTimeFlags: [],
  completeness: { expected: 5, present: [0, 1, 2, 3, 4], missing: [] },
  segments: segmentTexts.map((text, index) => ({ index, chunk: { tenantId, artifactId: "chunk", revisionId: String(index) },
    result: { tenantId, artifactId: "stt", revisionId: String(index) }, startSeconds: index * 30, endSeconds: index * 30 + 30,
    text, words: [], accountedUSD: 0 })),
};

const recording: AttributedRecording = { recording: { tenantId, artifactId: "recording-1", revisionId: "r1" }, courseKey: "course-ds", meetingId: "2026-12-10#1" };

async function fixture() {
  const objects = new MemoryObjectStore();
  const vault = new VaultStore(objects);
  const anchors = new MaterialAnchorStore(objects, tenantId);
  await anchors.commit(await cutMaterialAnchors({ edition: "3rd edition", parse: parsed(bookA, [
    [1, "스택은 후입선출 구조이다."], [2, "push 연산은 원소를 맨 위에 넣는다."], [4, "큐는 선입선출 구조이다."],
  ]) }));
  await anchors.commit(await cutMaterialAnchors({ edition: "2026 handout", parse: parsed(bookB, [[1, "큐는 선입선출 구조이다!"]]) }));
  const published = await publishRevision(vault, {
    schemaVersion: "1", tenantId, artifactId: "transcript-1", kind: "Transcript", courseKey: "course-ds",
    provenance: { state: "derived", method: "stitch" }, state: "complete",
    producer: { pluginId: "transcribe", version: "1", runId: "run-0", release: "test" },
    inputRefs: [recording.recording], evidenceRefs: [], data: transcriptData,
  }, () => "2026-12-13T00:00:00Z");
  const store = new OfflineMappingStore({ objects, vault, now: () => "2026-12-13T01:00:00Z", release: "test" });
  const input: OfflineMapInput = { tenantId, userId: "user-1", runId: "run-1", transcript: published.ref, recording, materials: [bookA, bookB] };
  return { objects, vault, store, input, transcript: published.ref };
}

test("each span maps to one primary anchor or stays unresolved, keeping candidates and repeats", async () => {
  const { store, input, vault } = await fixture();
  const out = await store.map(input);
  assert.equal(out.status, "mapped");
  if (out.status !== "mapped") return;
  assert.deepEqual([out.mapped, out.unresolved], [3, 2]);
  const run = (await vault.readRevision(out.mapping))!.data as MappingRunData;
  const [s0, s1, s2, s3, s4] = run.results;
  assert.deepEqual([s0!.state, s0!.primary?.page, s0!.primary?.edition], ["mapped", 1, "3rd edition"]);
  assert.deepEqual([s1!.state, s1!.primary?.page], ["mapped", 2]);
  assert.deepEqual([s2!.state, s2!.unresolvedReason, s2!.primary], ["unresolved", "no-defensible-anchor", null]);
  assert.deepEqual([s3!.state, s3!.repeatOfSegment, s3!.primary?.anchorId], ["mapped", 0, s0!.primary?.anchorId]);
  // Ambiguity is never broken arbitrarily: both near-equal candidates are retained.
  assert.deepEqual([s4!.state, s4!.unresolvedReason], ["unresolved", "ambiguous"]);
  assert.deepEqual(new Set(s4!.candidates.map(c => c.material.artifactId)), new Set(["material-ds", "material-ds-handout"]));
});

test("speech, material text, STT corrections and textbook typos stay separate; the transcript is untouched", async () => {
  const { store, input, vault, transcript } = await fixture();
  const out = await store.map(input);
  assert.equal(out.status, "mapped");
  const artifact = (await vault.readRevision((out as Extract<typeof out, { status: "mapped" }>).mapping))!;
  const s1 = (artifact.data as MappingRunData).results[1]!;
  assert.equal(s1.lecturerSpeech, segmentTexts[1]);
  assert.equal(s1.materialText, "push 연산은 원소를 맨 위에 넣는다.");
  assert.deepEqual(s1.sttCorrections.map(c => [c.heard, c.suggested]), [["연산음", "연산은"]]);
  assert.deepEqual(s1.textbookTypos, []);
  assert.deepEqual((await vault.readRevision(transcript))!.data, transcriptData);
  // Traceable: the mapping cites the exact transcript and material revisions it read.
  assert.deepEqual(artifact.inputRefs, [transcript, bookA, bookB]);
  assert.equal(artifact.kind, "MappingResult");
  assert.ok(artifact.evidenceRefs.some(ref => ref.artifactId === "material-ds" && ref.anchor.kind === "page" && ref.anchor.page === 2));
});

test("a rerun over the same inputs commits nothing new", async () => {
  const { store, input } = await fixture();
  const first = await store.map(input);
  const again = await store.map({ ...input, runId: "run-2", materials: [bookB, bookA] });
  assert.equal(first.status === "mapped" && first.publication, "committed");
  assert.equal(again.status === "mapped" && again.publication, "already-committed");
  assert.deepEqual(again.status === "mapped" && again.mapping, first.status === "mapped" && first.mapping);
});

test("an unattributed recording, a course mismatch or a material without anchors is refused", async () => {
  const { store, input } = await fixture();
  assert.match(JSON.stringify(await store.map({ ...input, recording: { ...recording, meetingId: "" } })), /course and meeting/);
  assert.match(JSON.stringify(await store.map({ ...input, recording: { ...recording, courseKey: "other" } })), /different courses/);
  assert.match(JSON.stringify(await store.map({ ...input, materials: [{ tenantId, artifactId: "unparsed", revisionId: "x" }] })), /no anchors/);
  assert.throws(() => mapTranscriptToAnchors(input.transcript, transcriptData, { ...recording, courseKey: " " }, []), /course and meeting/);
});

test("the study worker registers offline-mapping.map and validates its input", () => {
  const actions = composeStudyActions({ OBJECTS: new MemoryObjectStore() } as unknown as StudyPorts);
  const action = actions?.get("offline-mapping.map");
  assert.ok(action);
  const valid = { tenantId, userId: "u", runId: "r", transcript: { tenantId, artifactId: "t", revisionId: "1" }, recording, materials: [bookA] };
  assert.equal(action.validateInput(valid), true);
  assert.equal(action.validateInput({ ...valid, materials: [] }), false);
  assert.equal(action.validateInput({ ...valid, materials: [{ ...bookA, tenantId: "tenant-b" }] }), false);
  assert.equal(offlineMappingAction({} as OfflineMappingStore).inputUser!(valid as OfflineMapInput), "u");
});
