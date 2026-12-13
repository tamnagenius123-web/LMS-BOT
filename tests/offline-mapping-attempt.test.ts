import assert from "node:assert/strict";
import test from "node:test";

import { refKey, type ArtifactRef } from "../packages/contracts/src/artifacts.js";
import type { DocumentParseResult } from "../packages/contracts/src/document-parse.js";
import { cutMaterialAnchors } from "../packages/contracts/src/material-anchors.js";
import type { AttributedRecording, MappingAttemptData, MappingRunData } from "../packages/contracts/src/offline-mapping.js";
import type { TranscriptData } from "../packages/contracts/src/speech.js";
import { CourseMaterialLedger } from "../packages/vault/src/course-materials.js";
import { MaterialAnchorStore } from "../packages/vault/src/material-anchors.js";
import { MemoryObjectStore } from "../packages/vault/src/memory-object-store.js";
import { publishRevision } from "../packages/vault/src/publish-revision.js";
import { VaultStore } from "../packages/vault/src/vault-store.js";
import { composeStudyActions } from "../workers/study/src/composition.js";
import { mappingAttemptArtifactId, OfflineMappingStore, type MapRecordingInput, type MapRecordingOutput } from "../workers/study/src/offline-mapping.js";

// U48.1 S1: one mapping attempt per attributed recording revision against the
// course's current collected material anchors. Synthetic data only; no model.
const tenantId = "tenant-a", course = "2026-2/DS101/01", other = "2026-2/OS202/01";
const now = () => "2026-12-13T01:00:00Z";
const segments = ["스택은 후입선출 구조이다", "오늘 점심은 뭐 먹지"];
const transcriptData: TranscriptData = {
  itemId: "item-1", courseKey: course, contentId: "offline-1", status: "complete", text: segments.join(" "), gaps: [],
  accountedUSD: 0, occurrence: null, wordTimeFlags: [], completeness: { expected: 2, present: [0, 1], missing: [] },
  segments: segments.map((text, index) => ({ index, chunk: { tenantId, artifactId: "chunk", revisionId: String(index) },
    result: { tenantId, artifactId: "stt", revisionId: String(index) }, startSeconds: index * 30, endSeconds: index * 30 + 30,
    text, words: [], accountedUSD: 0 })),
};
const student = { tenantId, userId: "user-1" }, classmate = { tenantId, userId: "user-2" };
const rawItem = { tenantId, artifactId: "raw/synthetic/item-1", revisionId: "r1" };
const recording: AttributedRecording = { recording: { tenantId, artifactId: "recordings/owner/" + "a".repeat(64),
  revisionId: "a".repeat(64) }, courseKey: course, meetingId: "2026-12-10#1" };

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

async function world() {
  const objects = new MemoryObjectStore(), vault = new VaultStore(objects);
  // A collected material through the U46.1 ledger: stored bytes, a CourseMaterial revision, its anchors and the
  // anchored state record. The same name again is a new edition of the same material.
  const material = async (name: string, courseKey: string, body: string, blocks: readonly [number, string][], who = student) => {
    const ledger = new CourseMaterialLedger(vault, objects, who, now), sourceLocator = `https://lms.invalid/files/${name}`;
    const stored = await ledger.storeBytes(new TextEncoder().encode(body));
    const published = await ledger.publishMaterial({ courseKey, name, sourceLocator, ...stored, fileType: "pdf",
      edition: "sha256:" + stored.sha256.slice(0, 12) }, rawItem);
    const anchors = await cutMaterialAnchors({ edition: "collected", parse: parsed(published.ref, blocks) });
    await new MaterialAnchorStore(objects, tenantId).commit(anchors);
    await ledger.recordState({ courseKey, name, sourceLocator, rawItem, state: { status: "anchored", material: published.ref,
      parse: { ...published.ref, artifactId: "parses/" + published.ref.artifactId }, anchorCount: anchors.length } });
    return published.ref;
  };
  const transcript = (await publishRevision(vault, { schemaVersion: "1", tenantId, artifactId: "transcript-1", kind: "Transcript",
    courseKey: course, provenance: { state: "derived", method: "stitch" }, state: "complete",
    producer: { pluginId: "student-recording", version: "1", runId: "r", release: "test" },
    inputRefs: [recording.recording], evidenceRefs: [], data: transcriptData }, now)).ref;
  const store = new OfflineMappingStore({ objects, vault, now, release: "test" });
  const input: MapRecordingInput = { tenantId, userId: "user-1", runId: "run-1", transcript, recording };
  const heads = async (prefix: string) => (await vault.listHeads(tenantId)).filter(ref => ref.artifactId.startsWith(prefix));
  const attempts = () => heads("offline-mapping-attempt:");
  const mappings = () => heads("offline-mapping:");
  return { objects, vault, store, input, material, attempts, mappings };
}
type Recorded = Exclude<MapRecordingOutput, { status: "refused" }>;
const recorded = (out: MapRecordingOutput): Recorded => { assert.notEqual(out.status, "refused"); return out as Recorded; };
const attemptOf = async (vault: VaultStore, ref: ArtifactRef) => (await vault.readRevision(ref))!.data as MappingAttemptData;

test("maps against the attributed course's collected materials only, even when another course's material shares its name", async () => {
  const w = await world();
  const mine = await w.material("handout.pdf", course, "ds", [[3, "스택은 후입선출 구조이다."]]);
  await w.material("handout.pdf", other, "os", [[7, "스택은 후입선출 구조이다."]]);
  // A classmate in the same tenant has an anchored material for the same course: it is never this student's.
  await w.material("handout.pdf", course, "classmate", [[9, "스택은 후입선출 구조이다."]], classmate);
  const out = recorded(await w.store.mapRecording(w.input));
  assert.equal(out.status, "mapped");
  const attempt = await attemptOf(w.vault, out.attempt);
  assert.deepEqual(attempt.materials, [mine]);
  assert.equal(attempt.status, "mapped");
  const run = (await w.vault.readRevision(attempt.mapping!))!.data as MappingRunData;
  assert.deepEqual(run.results.map(r => [r.state, r.primary?.page ?? null]), [["mapped", 3], ["unresolved", null]]);
  assert.equal(out.attempt.artifactId, await mappingAttemptArtifactId(recording.recording));
});

test("a course with no collected material anchors records no-material, never an empty mapping", async () => {
  const w = await world();
  await w.material("handout.pdf", other, "os", [[7, "스택은 후입선출 구조이다."]]);
  await w.material("handout.pdf", course, "classmate", [[9, "스택은 후입선출 구조이다."]], classmate);
  const out = recorded(await w.store.mapRecording(w.input));
  assert.equal(out.status, "no-material");
  const attempt = await attemptOf(w.vault, out.attempt);
  assert.deepEqual([attempt.status, attempt.mapping, attempt.materials], ["no-material", null, []]);
  assert.deepEqual(await w.mappings(), []);
});

test("a repeated or concurrent trigger makes one attempt; a newer material revision re-runs without rewriting the earlier run", async () => {
  const w = await world();
  const first = await w.material("handout.pdf", course, "v1", [[3, "스택은 후입선출 구조이다."]]);
  const [a, b] = (await Promise.all([w.store.mapRecording(w.input), w.store.mapRecording(w.input)])).map(recorded) as [Recorded, Recorded];
  assert.equal(refKey(a.attempt), refKey(b.attempt));
  assert.equal(recorded(await w.store.mapRecording(w.input)).publication, "already-committed");
  assert.equal((await w.attempts()).length, 1);
  const earlier = (await attemptOf(w.vault, a.attempt)).mapping!, earlierBytes = JSON.stringify(await w.vault.readRevision(earlier));

  const second = await w.material("handout.pdf", course, "v2", [[5, "스택은 후입선출 구조이다."]]);
  const rerun = recorded(await w.store.mapRecording(w.input));
  const attempt = await attemptOf(w.vault, rerun.attempt);
  assert.deepEqual(attempt.materials, [second]);
  assert.notEqual(refKey(attempt.mapping!), refKey(earlier));
  assert.equal(JSON.stringify(await w.vault.readRevision(earlier)), earlierBytes);
  assert.deepEqual((await w.mappings()).length, 2);
  assert.ok(!attempt.materials.some(ref => refKey(ref) === refKey(first)));
});

test("a mapping the contract refuses is recorded as failed with its reason", async () => {
  const w = await world();
  await w.material("handout.pdf", other, "os", [[7, "스택은 후입선출 구조이다."]]);
  const out = recorded(await w.store.mapRecording({ ...w.input, recording: { ...recording, courseKey: other } }));
  assert.equal(out.status, "failed");
  const attempt = await attemptOf(w.vault, out.attempt);
  assert.equal(attempt.status, "failed");
  assert.match(attempt.reason!, /different courses/);
  const missing = await w.store.mapRecording({ ...w.input, transcript: { tenantId, artifactId: "nope", revisionId: "x" } });
  assert.equal(missing.status, "refused");
});

test("map-recording is registered over the vault alone: no model or paid port is needed", () => {
  const actions = composeStudyActions({ OBJECTS: new MemoryObjectStore() });
  assert.ok(actions?.has("offline-mapping.map-recording"));
});
