import assert from "node:assert/strict";
import test from "node:test";
import { artifactRef, refKey, type Artifact, type EvidenceRef } from "../packages/contracts/src/artifacts.js";
import type { LearnerEntry } from "../packages/contracts/src/learner-memory.js";
import { admitRetrieval, assertRetrievalDisclosure, type EmbeddingProfile, type PublicationLookup, type RetrievalContext,
  type RetrievalCandidate, type RetrievalPublication } from "../packages/contracts/src/retrieval.js";

const ref = { tenantId: "fixture-tenant", artifactId: "notice", revisionId: "r2" };
const anchor = { kind: "span", start: 2, end: 9 } as const;
const source: Artifact<unknown> = {
  ...ref, schemaVersion: "1", kind: "notice", state: "complete", courseKey: "math", observedAt: "2026-01-01T00:00:00Z",
  contentHash: "source-hash", provenance: { state: "original", sourceLocator: "lms-notice" },
  producer: { pluginId: "fixture", version: "1", release: "1", runId: "one" }, inputRefs: [], evidenceRefs: [], data: {},
};
const wiki: LearnerEntry = {
  ...source, artifactId: "note", kind: "learner-entry", contentHash: "wiki-hash",
  data: { entryKind: "saved_note", scope: { kind: "course", courseKey: "math" }, statement: "Paraphrased notice",
    epistemicState: "self_report", lifecycle: "confirmed", confirmation: { userId: "reader", revisionId: "r2",
      contentHash: "wiki-hash", confirmedAt: source.observedAt }, validFrom: null, validUntil: null,
    evidenceWindow: null, alternatives: [], supersedes: [], contradictedBy: [], sourceStatus: "current" },
  provenance: { state: "user-confirmed", userId: "reader", confirmedAt: source.observedAt },
  evidenceRefs: [{ ...ref, anchor }],
};
const profile: EmbeddingProfile = { id: "fixture-profile", revision: "1", compatibilityGroup: "fixture-encoder",
  modelRevision: "fixture-model-v1", adapterRevision: "1", dimensions: 8, tokenizerRevision: "1",
  pooling: "mean", queryTemplate: "query-v1", documentTemplate: "doc-v1", normalization: "l2",
  encoding: "float32", truncationPolicy: "reject", priceSnapshot: "fixture", payerRef: "fixture-payer" };
const ctx: RetrievalContext = { tenantId: ref.tenantId, userId: "reader", scope: wiki.data.scope,
  snapshot: { snapshotId: "s1", tenantId: ref.tenantId, soulHash: "so", userProjectionHash: "u",
    memoryProjectionHash: "m", entryRevisions: [artifactRef(wiki)], notebookSourceSet: {notebookId:"book",revisionId:"ss1"},
    overlay: null, contextLimits:{maxEntries:5,maxRelations:2}, createdAt:source.observedAt },
  sourceSet: { tenantId:ref.tenantId, notebookId:"book", revisionId:"ss1", sources:[ref] },
  profile, indexRevision:"idx", chunkerRevision:"ch", analyzerRevision:"an", deletionGeneration:0,
  now: "2026-02-01T00:00:00Z", allowDerivedLearnerContext:false };
const courseHit: RetrievalCandidate = { corpus:"course", ref:{...ref,anchor}, contentHash: source.contentHash };
const wikiHit: RetrievalCandidate = { corpus:"wiki", ref:artifactRef(wiki), contentHash:wiki.contentHash };
const base = { tenantId:ctx.tenantId, userId:ctx.userId, visibility:"published" as const };
const grant: RetrievalPublication = { ...base, corpus:"course", source, anchors:[anchor] };
const note: RetrievalPublication = { ...base, corpus:"wiki", entry:wiki };

test("a confirmed paraphrase can supply learner context, while a course citation requires the exact published original span", () => {
  assert.ok(admitRetrieval(ctx,"learner-context",[wikiHit],()=>note).accepted.length);
  for (const [hit,record] of [[wikiHit,note],[{...courseHit,ref:{...artifactRef(wiki),anchor}},note],
      [courseHit,{...grant, source:{...source, provenance:{state:"derived",method:"synopsis"}}}]] as const) {
    assert.equal(admitRetrieval(ctx,"course-evidence",[hit],()=>record).accepted.length,0);
  }
  const receipt = admitRetrieval(ctx,"course-evidence",[courseHit],()=>grant);
  assert.equal(receipt.accepted.length,1);
  assert.doesNotThrow(()=>assertRetrievalDisclosure(ctx,receipt,()=>grant));
  for (const visibility of ["deleted","deleting","revoked"] as const) {
    assert.throws(()=>assertRetrievalDisclosure({...ctx,deletionGeneration:1},receipt,()=>({...grant,visibility})));
  }
  assert.doesNotThrow(()=>assertRetrievalDisclosure({...ctx,deletionGeneration:1},receipt,()=>grant));
});

test("authority is current, principal-scoped, and exact across source-set, hash, anchor and profile revisions", () => {
  const receipt=admitRetrieval(ctx,"course-evidence",[courseHit],()=>grant);
  const invalidAnchor: EvidenceRef = {...ref,anchor:{kind:"span",start:2,end:12}};
  assert.equal(admitRetrieval(ctx,"course-evidence",[{...courseHit,ref:invalidAnchor}],()=>grant).accepted.length,0);
  assert.equal(admitRetrieval(ctx,"course-evidence",[{...courseHit,contentHash:"different"}],()=>grant).accepted.length,0);
  let reads=0;
  assert.equal(admitRetrieval(ctx,"course-evidence",[{...courseHit,ref:{...ref,tenantId:"other",anchor}}],()=>{reads++;return grant;}).accepted.length,0);
  assert.equal(reads,0);
  assert.throws(()=>assertRetrievalDisclosure(ctx,receipt,()=>({...grant,userId:"other"})));
  assert.throws(()=>assertRetrievalDisclosure({...ctx,profile:{...profile,revision:"2"}},receipt,()=>grant));
  assert.throws(()=>assertRetrievalDisclosure({...ctx,sourceSet:{...ctx.sourceSet,revisionId:"new"}},receipt,()=>grant));
});

test("a retained turn is history for its exact owner, scope and turn revision until its retention boundary", () => {
  const episode = { tenantId: ctx.tenantId, sessionId: "session", turnRevision: "v3" };
  const hit = { corpus: "episode", ref: episode, contentHash: "turn-hash" } as const;
  const record = { ...base, ...hit, scope: ctx.scope, retainedUntil: "2026-02-02T00:00:00Z" } as const;
  const receipt = admitRetrieval(ctx, "episode-history", [hit, hit], () => record);
  assert.deepEqual(receipt.accepted, [hit]);
  assert.equal(admitRetrieval(ctx, "learner-context", [hit], () => record).accepted.length, 0);
  assert.equal(admitRetrieval(ctx, "course-evidence", [hit], () => record).accepted.length, 0);
  for (const changed of [{ userId: "other" }, { scope: { kind: "user" } as const },
    { ref: { ...episode, turnRevision: "v4" } }, { visibility: "deleting" as const }]) {
    assert.throws(() => assertRetrievalDisclosure(ctx, receipt, () => ({ ...record, ...changed })));
  }
  assert.throws(() => assertRetrievalDisclosure({ ...ctx, now: record.retainedUntil }, receipt, () => record));
});

test("a compatible profile name still binds model, templates, normalization, dimensions and payer", () => {
  const receipt = admitRetrieval(ctx, "course-evidence", [courseHit], () => grant);
  for (const field of Object.keys(profile) as (keyof EmbeddingProfile)[]) {
    const changed = { ...profile, [field]: field === "dimensions" ? 9 : "changed" };
    assert.throws(() => assertRetrievalDisclosure({ ...ctx, profile: changed }, receipt, () => grant), field);
  }
  const newer = admitRetrieval({ ...ctx, deletionGeneration: 2 }, "course-evidence", [courseHit], () => grant);
  assert.throws(() => assertRetrievalDisclosure(ctx, newer, () => grant));
});

test("a derived note needs explicit permission and can only personalize its exact scope", () => {
  const derived: LearnerEntry = { ...wiki, provenance: { state: "derived", method: "student-saved summary" },
    data: { ...wiki.data, lifecycle: "active_derived", epistemicState: "inferred", confirmation: null } };
  const row = { ...note, entry: derived };
  const enabled = { ...ctx, allowDerivedLearnerContext: true };
  const receipt = admitRetrieval(enabled, "learner-context", [wikiHit], () => row);
  assert.deepEqual(receipt.accepted, [wikiHit]);
  assert.throws(() => assertRetrievalDisclosure(ctx, receipt, () => row));
  assert.throws(() => assertRetrievalDisclosure(enabled, receipt, () => ({ ...row,
    entry: { ...derived, data: { ...derived.data, entryKind: "preference" } } })));
  assert.equal(admitRetrieval({ ...enabled, scope: { kind: "user" } }, "learner-context", [wikiHit], () => row).accepted.length, 0);
});

test("a stitched citation resolves an exact present segment through its stored chunk to a committed recording", () => {
  const artifact = (kind: string, data: unknown, inputRefs: Artifact<unknown>["inputRefs"] = []): Artifact<unknown> =>
    ({ ...source, kind, artifactId: kind, data, inputRefs, provenance: { state: "derived", method: "media pipeline" } });
  const segmentRange = { index: 0, startSeconds: 1, endSeconds: 7 };
  const storedChunk = { ...segmentRange, itemId: "video", contentId: "vid1", courseKey: "math", objectKey: "chunk-object",
    sha256: "b".repeat(64), byteSize: 20 };
  const chunk = artifact("AudioChunk", storedChunk);
  const bundle = artifact("MediaBundle", { itemId: "video", courseKey: "math", contentId: "vid1",
    original: { sha256: "a".repeat(64), objectKey: "original-video", byteSize: 80, durationSeconds: 30 },
    audio: { chunks: [{ ...storedChunk, chunk: artifactRef(chunk) }] } });
  bundle.state = "partial";
  const speech = { index: 0, offsetSeconds: 1, durationSeconds: 6, chunk: artifactRef(chunk), text: "abc" };
  const result = artifact("ChunkTranscript", speech,
    [artifactRef(chunk), artifactRef(bundle)]);
  const transcript = artifact("Transcript", { itemId: "video", contentId: "vid1", segments: [
    { ...segmentRange, result: artifactRef(result), chunk: artifactRef(chunk), text: "abc" }] },
    [artifactRef(bundle), artifactRef(result)]);
  transcript.state = "partial";
  const time = { kind: "time", startSeconds: 3, endSeconds: 5 } as const;
  const hit = { corpus: "course", ref: { ...artifactRef(transcript), anchor: time }, contentHash: transcript.contentHash } as const;
  const scoped = { ...ctx, sourceSet: { ...ctx.sourceSet, sources: [artifactRef(transcript)] } };
  const artifacts = [transcript, chunk, result, bundle];
  const lookup = (_owner: unknown, r: Parameters<PublicationLookup>[1]) => {
    const current = "artifactId" in r && artifacts.find(a => refKey(a) === refKey(r));
    return current ? { ...base, corpus: "course" as const, source: current, anchors: [time] } : null;
  };
  const receipt = admitRetrieval(scoped, "course-evidence", [hit], lookup);
  assert.deepEqual(receipt.accepted, [hit]);
  for (const withdrawn of [bundle, chunk, result]) {
    assert.throws(() => assertRetrievalDisclosure(scoped, receipt, (owner, r) =>
      "artifactId" in r && refKey(r) === refKey(withdrawn) ? null : lookup(owner, r)));
  }
  assert.equal(admitRetrieval(scoped, "course-evidence", [{ ...hit,
    ref: { ...hit.ref, anchor: { ...time, endSeconds: 12 } } }], (owner, r) => {
    const row = lookup(owner, r);
    return row && { ...row, anchors: [{ ...time, endSeconds: 12 }] };
  }).accepted.length, 0);
  chunk.data = { ...storedChunk, sha256: "c".repeat(64) };
  assert.throws(() => assertRetrievalDisclosure(scoped, receipt, lookup));
  chunk.data = storedChunk;
  for (const broken of [{ offsetSeconds: 50 }, { durationSeconds: 7 }]) {
    result.data = { ...speech, ...broken };
    assert.throws(() => assertRetrievalDisclosure(scoped, receipt, lookup));
  }
  result.data = speech;
  result.inputRefs = [artifactRef(chunk)];
  assert.throws(() => assertRetrievalDisclosure(scoped, receipt, lookup));
});

test("even over-wide input objects produce a receipt containing only the declared pointer and scope fields", () => {
  const scope = { ...ctx.scope, importedText: "unrelated-client-content" };
  const hit = { ...courseHit, debug: "unrelated-client-content" };
  const receipt = admitRetrieval({ ...ctx, scope }, "course-evidence", [hit], () => grant);
  assert.deepEqual(receipt.accepted, [courseHit]);
  assert.ok(!JSON.stringify(receipt).includes("unrelated-client-content"));
});
