import test from "node:test";
import assert from "node:assert/strict";
import { artifactRef, type Artifact, type EvidenceRef } from "../packages/contracts/src/artifacts.js";
import { hashValue } from "../packages/core/src/collection.js";
import { NotebookSourceSetRepository } from "../packages/vault/src/learner-memory/notebooks.js";
import { MemoryObjectStore } from "../packages/vault/src/memory-object-store.js";
import { nodeSqlitePort } from "../packages/vault/src/node-sqlite.js";
import { ArtifactProjection } from "../packages/vault/src/sqlite-projection.js";
import { VaultStore } from "../packages/vault/src/vault-store.js";
import { groundNotebookAnswer, prepareNotebookNote, NotebookNoteStore } from "../workers/study/src/notebook-chat.js";

const owner = { tenantId: "synthetic-tenant", userId: "synthetic-user" };
const notebookId = "synthetic-notebook";
async function fixture(body = "첫 번째 강의. 핵심 설명.", transcript = false) {
  const objects = new MemoryObjectStore(), vault = new VaultStore(objects);
  const index = new ArtifactProjection(nodeSqlitePort().sql);
  let granted = true;
  const access = { async canRead() { return granted; } };
  const repo = new NotebookSourceSetRepository(objects, vault, index, owner, access);
  async function add(revisionId: string, body: string, parent: string | null = null) {
    const data = transcript ? { text: body, segments: [{ text: body, startSeconds: 10, endSeconds: 20 }] } : { body };
    const a: Artifact<typeof data> = {
      tenantId: owner.tenantId, artifactId: "lecture", revisionId, schemaVersion: "1",
      kind: transcript ? "Transcript" : "RawItem", data, contentHash: await hashValue(data), state: "complete",
      observedAt: "2026-11-30T00:00:00.000Z",
      producer: { pluginId: "synthetic", version: "1", release: "test", runId: "one" },
      provenance: { state: "original", sourceLocator: "fixture://lecture" }, inputRefs: [], evidenceRefs: [],
    };
    const ref = artifactRef(a);
    await vault.putArtifact(a);
    assert.equal((await vault.commitHead(ref, parent)).status, "committed");
    await index.projectHead(vault, ref.tenantId, ref.artifactId);
    return ref;
  }
  const ref = await add("r1", body);
  const { sourceSet } = await repo.publishSourceSet({ notebookId, tenantId: owner.tenantId, sources: [ref] });
  const evidence: EvidenceRef = { ...ref, anchor: { kind: "span", start: 9, end: 14 } };
  const input = { tenantId: owner.tenantId, notebookId, sourceSetRevisionId: sourceSet.revisionId,
    citations: [{ evidence, quote: "핵심 설명" }] };
  return { repo, objects, vault, index, access, evidence, input, add, revoke: () => { granted = false; } };
}

test("reads the exact citation and keeps a stale but readable source visible", async () => {
  const f = await fixture();
  const first = await groundNotebookAnswer(f.repo, f.input);
  assert.equal(first.status, "grounded");
  if (first.status !== "grounded") return;
  assert.deepEqual(first.citations, [{ evidence: f.evidence, quote: "핵심 설명", stale: false }]);
  await f.add("r2", "최신 강의는 다른 설명.", "r1");
  const stale = await groundNotebookAnswer(f.repo, f.input);
  assert.equal(stale.status, "grounded");
  if (stale.status !== "grounded") return;
  assert.deepEqual(stale.citations, [{ evidence: f.evidence, quote: "핵심 설명", stale: true }]);
});

test("does not substitute foreign, different revision, out-of-range or unsupported anchors", async () => {
  const f = await fixture();
  for (const evidence of [
    { ...f.evidence, tenantId: "other" }, { ...f.evidence, revisionId: "r2" },
    { ...f.evidence, anchor: { kind: "span", start: 9, end: 999 } as const },
    { ...f.evidence, anchor: { kind: "page", page: 1 } as const },
  ]) {
    const res = await groundNotebookAnswer(f.repo, { ...f.input, citations: [{ evidence, quote: "핵심 설명" }] });
    assert.equal(res.status, "unavailable");
    assert.ok(!("citations" in res));
  }
  assert.equal((await groundNotebookAnswer(f.repo, { ...f.input, citations: [] })).status, "unavailable");
  assert.equal((await groundNotebookAnswer(f.repo, { ...f.input, citations: [{ evidence: f.evidence, quote: "다른 설명" }] })).status, "unavailable");
});

test("note preparation retains exact citations as derived and refuses a removed source", async () => {
  const f = await fixture();
  const note = await prepareNotebookNote(f.repo, f.input);
  assert.equal(note.status, "prepared");
  if (note.status !== "prepared") return;
  assert.deepEqual(note.note.provenance, { state: "derived", method: "notebook-chat" });
  assert.equal(note.note.sourceSetRevisionId, f.input.sourceSetRevisionId);
  assert.equal(note.note.citations[0]?.quote, "핵심 설명");
  await f.repo.publishSourceSet({ tenantId: owner.tenantId, notebookId, sources: [] });
  assert.deepEqual(await prepareNotebookNote(f.repo, f.input), { status: "unavailable" });
});

test("another user in the same tenant cannot resolve the notebook", async () => {
  const f = await fixture();
  const other = new NotebookSourceSetRepository(f.objects, f.vault, f.index, { ...owner, userId: "different-user" }, f.access);
  assert.deepEqual(await groundNotebookAnswer(other, f.input), { status: "unavailable" });
});

test("refuses a time anchor on a non-transcript and never returns a partial answer", async () => {
  const f = await fixture();
  const evidence: EvidenceRef = { ...f.evidence, anchor: { kind: "time", startSeconds: 1, endSeconds: 2 } };
  assert.deepEqual(await groundNotebookAnswer(f.repo, { ...f.input, citations: [
    ...f.input.citations, { evidence, quote: "핵심 설명" },
  ] }), { status: "unavailable" });
});

test("saved notes reopen from references only, refresh the stale flag, and disappear on source withdrawal", async () => {
  const f = await fixture();
  const notes = new NotebookNoteStore(f.objects, f.repo, owner);
  const result = await notes.save(f.input);
  assert.equal(result.status, "saved");
  if (result.status !== "saved") return;
  assert.deepEqual(await notes.save(f.input), result);
  const keys = await f.objects.list("notebook-notes/");
  assert.equal(keys.length, 1);
  const object = await f.objects.get(keys[0]!);
  assert.ok(object);
  assert.ok(!new TextDecoder().decode(object.body).includes("핵심 설명"));

  const reopened = new NotebookNoteStore(f.objects, f.repo, owner);
  await f.add("r2", "최신 강의는 다른 설명.", "r1");
  const note = await reopened.read(notebookId, result.noteId);
  assert.equal(note.status, "prepared");
  if (note.status !== "prepared") return;
  assert.deepEqual(note.note.citations, [{ evidence: f.evidence, quote: "핵심 설명", stale: true }]);

  const outsiderOwner = { ...owner, userId: "different-user" };
  const outsiderRepo = new NotebookSourceSetRepository(f.objects, f.vault, f.index, outsiderOwner, f.access);
  const outsider = new NotebookNoteStore(f.objects, outsiderRepo, outsiderOwner);
  assert.deepEqual(await outsider.read(notebookId, result.noteId), { status: "unavailable" });
  await f.repo.publishSourceSet({ tenantId: owner.tenantId, notebookId, sources: [] });
  assert.deepEqual(await reopened.read(notebookId, result.noteId), { status: "unavailable" });
});

test("saved notes refuse missing or unreadable stored receipts without returning excerpts", async () => {
  const f = await fixture();
  const notes = new NotebookNoteStore(f.objects, f.repo, owner);
  const result = await notes.save(f.input);
  assert.equal(result.status, "saved");
  if (result.status !== "saved") return;
  assert.deepEqual(await notes.read("other-notebook", result.noteId), { status: "unavailable" });
  const key = (await f.objects.list("notebook-notes/"))[0]!;
  await f.objects.put(key, new TextEncoder().encode("{"));
  assert.deepEqual(await notes.read(notebookId, result.noteId), { status: "unavailable" });
});

test("grounding requires a proposed quote; only the saved-reference reader reconstructs it", async () => {
  const f = await fixture();
  const untrusted = { ...f.input, citations: [{ evidence: f.evidence, quote: undefined }] };
  assert.deepEqual(await groundNotebookAnswer(f.repo, untrusted as unknown as typeof f.input), { status: "unavailable" });
});

test("answer to note round-trip preserves UTF-16 offsets across CRLF and a surrogate pair", async () => {
  const original = "1주차\r\n🧪기말 안내";
  const f = await fixture(original);
  const evidence: EvidenceRef = { ...f.evidence, anchor: { kind: "span", start: 7, end: 9 } };
  const wrong: EvidenceRef = { ...evidence, anchor: { kind: "span", start: 6, end: 8 } };
  const request = { ...f.input, citations: [{ evidence, quote: "기말" }] };
  assert.equal(original.slice(7, 9), "기말");
  assert.deepEqual(await groundNotebookAnswer(f.repo, request),
    { status: "grounded", citations: [{ evidence, quote: "기말", stale: false }] });
  assert.deepEqual(await groundNotebookAnswer(f.repo, { ...request, citations: [{ evidence: wrong, quote: "기말" }] }),
    { status: "unavailable" });

  const saved = await new NotebookNoteStore(f.objects, f.repo, owner).save(request);
  assert.equal(saved.status, "saved");
  if (saved.status !== "saved") return;
  const reopened = new NotebookNoteStore(f.objects, f.repo, owner);
  const note = await reopened.read(notebookId, saved.noteId);
  assert.equal(note.status, "prepared");
  if (note.status !== "prepared") return;
  assert.equal(note.note.provenance.state, "derived");
  assert.deepEqual(note.note.citations, [{ evidence, quote: original.slice(7, 9), stale: false }]);
  f.revoke();
  assert.deepEqual(await reopened.read(notebookId, saved.noteId), { status: "unavailable" });
});


test("transcript citations use the indexed segment bounds, not narrower unaligned times", async () => {
  const f = await fixture("기말 시험을 설명합니다.", true);
  const at = (startSeconds: number, endSeconds: number) => groundNotebookAnswer(f.repo, {
    ...f.input, citations: [{
      evidence: { ...f.evidence, anchor: { kind: "time", startSeconds, endSeconds } }, quote: "기말",
    }],
  });
  assert.equal((await at(10, 20)).status, "grounded");
  assert.deepEqual(await at(18, 19), { status: "unavailable" });
});
