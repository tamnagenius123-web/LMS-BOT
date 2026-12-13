import assert from "node:assert/strict";
import test from "node:test";

import { refKey, type ArtifactRef } from "../packages/contracts/src/artifacts.js";
import type { DocumentParseResult } from "../packages/contracts/src/document-parse.js";
import { cutMaterialAnchors } from "../packages/contracts/src/material-anchors.js";
import type { MappingAttemptData, MappingRunData } from "../packages/contracts/src/offline-mapping.js";
import { hashValue } from "../packages/core/src/collection.js";
import { CourseMaterialLedger } from "../packages/vault/src/course-materials.js";
import { MaterialAnchorStore } from "../packages/vault/src/material-anchors.js";
import { MemoryObjectStore } from "../packages/vault/src/memory-object-store.js";
import { ObjectAudit } from "../packages/vault/src/object-audit.js";
import { publishRevision } from "../packages/vault/src/publish-revision.js";
import { VaultStore } from "../packages/vault/src/vault-store.js";
import { commitRecordingTranscript, mapAttributedRecording } from "../workers/gateway/src/recording-offline-mapping.js";
import { attributedArtifactId } from "../workers/media/src/offline-upload.js";
import type { RollingStitch } from "../workers/media/src/stitch.js";
import { studyService } from "../workers/study/src/index.js";

// U48.1 S2: the gateway trigger. The stitched transcript is committed as the
// response returns it; the mapping runs through the study worker's real
// /actions entrypoint once the recording is both transcribed and attributed,
// in either order, and a double trigger makes one attempt. Synthetic only.
const tenant = "app-tenant", now = () => "2026-12-13T01:00:00Z", course = "2099-1/SYN-101/01";
const sha = "b".repeat(64);

async function world() {
  const objects = new MemoryObjectStore(), vault = new VaultStore(objects);
  const owner = await hashValue(["student-recording-owner", tenant, tenant]);
  const recording: ArtifactRef = { tenantId: tenant, artifactId: `recordings/${owner}/${sha}`, revisionId: sha };
  const stitch: RollingStitch = { status: "complete", text: "스택은 후입선출 구조이다 오늘 점심은 뭐 먹지",
    segments: [
      { index: 0, transcript: { ...recording, artifactId: recording.artifactId + "#transcript-0", revisionId: "w0" },
        startSeconds: 0, endSeconds: 30, text: "스택은 후입선출 구조이다", words: [] },
      { index: 1, transcript: { ...recording, artifactId: recording.artifactId + "#transcript-1", revisionId: "w1" },
        startSeconds: 30, endSeconds: 33, text: "오늘 점심은 뭐 먹지", words: [] },
    ],
    gaps: [], completeness: { expected: 2, present: [0, 1], missing: [] }, untrimmedSeams: [], wordTimeFlags: [], accountedUSD: 0.01 };
  const attribute = async (courseKey = course) => publishRevision(vault, { schemaVersion: "1", tenantId: tenant,
    artifactId: attributedArtifactId(owner, sha), kind: "AttributedRecording", courseKey,
    provenance: { state: "derived", method: "U40 selection" }, state: "complete",
    producer: { pluginId: "student-recording", version: "1", runId: "a", release: "test" }, inputRefs: [recording], evidenceRefs: [],
    data: { recording, timetable: { tenantId: tenant, artifactId: "timetable", revisionId: "t1" },
      occurrence: { courseKey, date: "2099-01-05", dayOfWeek: "mon", meetings: [{ periodText: "1교시", room: "합성 강의실" }] } } }, now);
  const material = async (courseKey: string, text: string) => {
    const ledger = new CourseMaterialLedger(vault, objects, { tenantId: tenant, userId: tenant }, now);
    const rawItem = { tenantId: tenant, artifactId: "raw/synthetic/item-1", revisionId: "r1" }, sourceLocator = "https://lms.invalid/files/1";
    const stored = await ledger.storeBytes(new TextEncoder().encode(text));
    const ref = (await ledger.publishMaterial({ courseKey, name: "handout.pdf", sourceLocator, ...stored, fileType: "pdf",
      edition: "sha256:" + stored.sha256.slice(0, 12) }, rawItem)).ref;
    const parse: DocumentParseResult = { markdown: text, blocks: [{ index: 0, kind: "paragraph", text, level: null,
      markdownSpan: { start: 0, end: 1 }, leaf: { kind: "source", ref: { ...ref, anchor: { kind: "page", page: 4 } } } }],
      receipt: { tenantId: tenant, source: ref, sourceSha256: "f".repeat(64), fileType: "pdf", parser: { id: "fixture", version: "1" },
        markdownSha256: "0".repeat(64), blockCount: 1, pageCount: 9, fidelity: { tables: "none-present", ocrUsed: false,
          unsupportedConstructs: [], partial: false, pageBoundaries: "layout" }, warnings: [], parsedAt: now() } };
    const anchors = await cutMaterialAnchors({ edition: "collected", parse });
    await new MaterialAnchorStore(objects, tenant).commit(anchors);
    await ledger.recordState({ courseKey, name: "handout.pdf", sourceLocator, rawItem, state: { status: "anchored", material: ref,
      parse: { ...ref, artifactId: "parses/" + ref.artifactId }, anchorCount: anchors.length } });
  };
  const calls: string[] = [];
  const study = { fetch: async (request: Request) => {
    calls.push(((await request.clone().json()) as { actionId: string }).actionId);
    return studyService.fetch(request, { OBJECTS: objects, AUDIT: new ObjectAudit(objects) });
  } };
  const map = () => mapAttributedRecording({ vault, study, owner: { tenantId: tenant, userId: tenant }, recording, now });
  const attempts = async () => (await vault.listHeads(tenant)).filter(ref => ref.artifactId.startsWith("offline-mapping-attempt:"));
  return { vault, recording, stitch, attribute, material, map, calls, attempts };
}

test("the committed transcript is the response's stitch, byte for byte, once per recording revision", async () => {
  const w = await world();
  const first = await commitRecordingTranscript(w.vault, w.recording, w.stitch, now);
  const again = await commitRecordingTranscript(w.vault, w.recording, JSON.parse(JSON.stringify(w.stitch)), now);
  assert.equal(refKey(first), refKey(again));
  const stored = await w.vault.readRevision(first);
  assert.equal(stored?.kind, "RecordingTranscript");
  assert.equal(JSON.stringify(stored!.data), JSON.stringify(w.stitch));
  assert.deepEqual(stored!.inputRefs, [w.recording]);
});

test("transcribed then attributed, or attributed then transcribed, maps once against the course's material", async () => {
  for (const order of ["transcript-first", "attribution-first"] as const) {
    const w = await world();
    await w.material(course, "스택은 후입선출 구조이다.");
    if (order === "transcript-first") {
      await commitRecordingTranscript(w.vault, w.recording, w.stitch, now);
      assert.equal((await w.map()).status, "not-attributed");
      await w.attribute();
    } else {
      await w.attribute();
      assert.equal((await w.map()).status, "no-transcript");
      await commitRecordingTranscript(w.vault, w.recording, w.stitch, now);
    }
    const [one, two] = await Promise.all([w.map(), w.map()]);
    assert.deepEqual([one.status, two.status], ["mapped", "mapped"], order);
    assert.equal((await w.attempts()).length, 1);
    const attempt = (await w.vault.readHead(tenant, (await w.attempts())[0]!.artifactId))!.data as MappingAttemptData;
    assert.deepEqual([attempt.recording.courseKey, attempt.recording.meetingId], [course, "2099-01-05"]);
    const run = (await w.vault.readRevision(attempt.mapping!))!.data as MappingRunData;
    assert.deepEqual(run.results.map(r => [r.state, r.primary?.page ?? null]), [["mapped", 4], ["unresolved", null]]);
    assert.ok(w.calls.every(id => id === "offline-mapping.map-recording"));
  }
});

test("an attributed course without collected material records no-material; an unbound study binding sends nothing", async () => {
  const w = await world();
  await w.material("2099-1/SYN-202/01", "스택은 후입선출 구조이다.");
  await commitRecordingTranscript(w.vault, w.recording, w.stitch, now);
  await w.attribute();
  assert.equal((await w.map()).status, "no-material");
  const unbound = await mapAttributedRecording({ vault: w.vault, owner: { tenantId: tenant, userId: tenant }, recording: w.recording, now });
  assert.equal(unbound.status, "unbound");
});
