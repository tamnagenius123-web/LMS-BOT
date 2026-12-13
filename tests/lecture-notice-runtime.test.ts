import assert from "node:assert/strict";
import test from "node:test";
import { artifactRef, refKey, type Artifact, type ArtifactRef } from "../packages/contracts/src/artifacts.js";
import type { CollectionSnapshot, RawItem } from "../packages/contracts/src/collection.js";
import type { AuditCompletion, AuditRecord } from "../packages/contracts/src/gateway.js";
import type { CompareLectureNoticesInput } from "../packages/contracts/src/lecture-notice-action.js";
import type { MediaBundleData } from "../packages/contracts/src/media.js";
import { dispatchAction } from "../packages/core/src/action-gateway.js";
import { collectRound, hashValue } from "../packages/core/src/collection.js";
import { collectionNamespace, PersistentCollectionStore } from "../packages/vault/src/collection-store.js";
import { ObservedNotebookOriginals } from "../packages/vault/src/learner-memory/notebook-originals.js";
import { MemoryObjectStore } from "../packages/vault/src/memory-object-store.js";
import { publishRevision } from "../packages/vault/src/publish-revision.js";
import { VaultStore } from "../packages/vault/src/vault-store.js";
import { LectureNoticeStore, lectureNoticeCompareAction, readStoredLectureComparison, readStoredLectureComparisonWithFence }
  from "../workers/digest/src/lecture-notice.js";
import { MediaStitchStore } from "../workers/media/src/stitch.js";
import { boundedLectureObjects } from "../workers/gateway/src/lecture-object-store.js";
import type { R2BucketLike } from "../packages/vault/src/r2-object-store.js";

const DAY = "2099-12-01", NOW = DAY + "T00:00:00Z", QUOTE = "2099년 12월 4일";
function remote(objects: MemoryObjectStore) {
  let calls = 0, bytes = 0;
  const bucket: R2BucketLike = {
    async head(key) { calls++; const value = await objects.get(key); return value ? { etag: value.etag, size: value.body.length } : null; },
    async get(key) {
      calls++; const value = await objects.get(key); bytes += value?.body.byteLength ?? 0;
      return value ? { etag: value.etag, size: value.body.length,
        body: new ReadableStream<Uint8Array>({ start(controller) { controller.enqueue(value.body); controller.close(); } }),
        arrayBuffer: async () => { throw Error("unbounded response buffering"); } } : null;
    },
    async put(key, body, options) {
      calls++; bytes += body.byteLength; const value = await objects.get(key);
      if (options?.onlyIf?.etagDoesNotMatch === "*" && value) return null;
      if (options?.onlyIf?.etagMatches && value?.etag !== options.onlyIf.etagMatches) return null;
      return objects.put(key, body);
    },
    async delete(key) { calls++; await objects.delete(key); },
    async list() { throw Error("comparison must not list storage"); },
  };
  return { objects: boundedLectureObjects(bucket), calls: () => calls, bytes: () => bytes };
}
async function fixture(options: { text?: string; notices?: readonly string[]; partial?: boolean; failNotice?: number } = {}) {
  const owner = { tenantId: "app:" + "a".repeat(32), userId: "synthetic-student" };
  const courseKey = "2099-1/SYN101/01", target = { tenantId: owner.tenantId, courseKey, sourceId: "synthetic-source", service: "canvas" as const };
  const objects = new MemoryObjectStore(), vault = new VaultStore(objects), originals = new ObservedNotebookOriginals(objects, vault);
  const namespace = await collectionNamespace(owner), runsKey = `student-collection-runs/${encodeURIComponent(owner.tenantId)}/${namespace}`;
  const collection = new PersistentCollectionStore(objects, owner, [target], { requestLimit: 1000, current: async () => true });
  let notices = options.notices ?? [], sequence = 0, now = NOW;
  const setReceipt = async (snapshot: Artifact<CollectionSnapshot>, nextSequence = ++sequence, generation = 1) => {
    await objects.put(runsKey, new TextEncoder().encode(JSON.stringify({ owner, sequence: nextSequence,
      last: { roundId: snapshot.data.roundId, sequence: nextSequence, generation, targets: [target] }, active: null })));
  };
  const collect = async (nextNotices: readonly string[] = notices, previousRoundId?: string, failNotice?: number) => {
    notices = nextNotices;
    const snapshot = await collectRound({ tenantId: owner.tenantId, roundId: "round-" + (sequence + 1), day: DAY,
      targetCourses: [target], ...(previousRoundId ? { previousRoundId } : {}) }, {
      store: collection, release: "synthetic", now: () => now, artifactNamespace: namespace,
      limits: { concurrency: 1, perService: { canvas: 1, learningx: 1 }, maxPages: 4 },
      observedOriginal: original => originals.observe(owner, original, async () => true),
      source: { list: async () => ({ nextCursor: null, items: [
        { itemId: "video", modifiedAt: NOW, kind: "video" as const },
        ...notices.map((_, i) => ({ itemId: "notice-" + i, modifiedAt: NOW, kind: "notice" as const })),
      ] }), body: async (_target, item) => {
        if (item.itemId === "notice-" + failNotice) throw new Error("synthetic body unavailable");
        return { ...item, tenantId: owner.tenantId, courseKey, sourceId: target.sourceId,
        title: "Synthetic source", body: item.kind === "video" ? "synthetic video body" : notices[Number(item.itemId.slice(7))]!,
        bodyFetched: true, sourceLocator: "fixture:synthetic", attachments: [] };
      } },
    });
    await setReceipt(snapshot); return snapshot;
  };
  const snapshot = await collect(notices, undefined, options.failNotice);
  const raw = async (id: string) => (await vault.readHead(owner.tenantId, `${namespace}/raw/${target.sourceId}/${id}`)) as Artifact<RawItem>;
  const source = await raw("video");
  const publish = async (kind: string, artifactId: string, data: unknown, inputRefs: readonly ArtifactRef[] = [], state: Artifact<unknown>["state"] = "complete") =>
    (await publishRevision(vault, { schemaVersion: "1", tenantId: owner.tenantId, courseKey, artifactId, kind,
      provenance: { state: "derived", method: "synthetic fixture" }, state,
      producer: { pluginId: "synthetic", version: "1", runId: "fixture", release: "synthetic" }, inputRefs, evidenceRefs: [], data }, () => now)).ref;
  const base: MediaBundleData = { itemId: "video", courseKey, contentId: "synthetic-video", failure: null, audio: null,
    original: { objectKey: "synthetic-original", sha256: "a".repeat(64), byteSize: 10, durationSeconds: options.partial ? 60 : 30,
      formatName: "mp4", probe: "ok" } };
  const initial = await publish("MediaBundle", `media-bundle/${courseKey}/video`, base, [artifactRef(source)], "partial");
  const chunks = [];
  for (let index = 0; index < (options.partial ? 2 : 1); index++) {
    const data = { itemId: "video", courseKey, contentId: "synthetic-video", index, startSeconds: index * 30,
      endSeconds: (index + 1) * 30, objectKey: "synthetic-chunk", sha256: "b".repeat(64), byteSize: 8 };
    const chunk = await publish("AudioChunk", `audio-chunk/${courseKey}/video/${index}`, data, [initial]);
    chunks.push({ ...data, chunk });
  }
  const bundle = await publish("MediaBundle", initial.artifactId, { ...base, audio: { objectKey: "synthetic-audio", sha256: "c".repeat(64),
    byteSize: 8, durationSeconds: options.partial ? 60 : 30, formatName: "mp3", probe: "ok",
    settings: { channels: 1, sampleRateHz: 16000, bitrateKbps: 64, format: "mp3" }, chunks } }, [initial], "partial");
  await publish("ChunkTranscript", `chunk-transcript/${courseKey}/video/0`, { chunk: chunks[0]!.chunk, index: 0,
    offsetSeconds: 0, durationSeconds: 30, text: options.text ?? QUOTE + " 시험입니다.", words: [], profileId: "synthetic",
    providerRequestId: "synthetic-request", accountedUSD: 0 }, [chunks[0]!.chunk, bundle]);
  const stitched = await new MediaStitchStore({ vault, now: () => now, release: "synthetic" }).stitch({ ...owner, runId: "fixture", bundle });
  assert.notEqual(stitched.status, "refused"); if (stitched.status === "refused") throw Error("fixture stitch refused");
  const transcript = stitched.transcript;
  const input = (snap: Artifact<CollectionSnapshot> = snapshot): CompareLectureNoticesInput =>
    ({ ...owner, runId: "synthetic-comparison", courseKey, snapshot: artifactRef(snap), transcript });
  const store = new LectureNoticeStore({ objects, vault, now: () => now, release: "synthetic" });
  const changedSnapshot = async (change: (data: CollectionSnapshot) => void) => {
    const data = structuredClone(snapshot.data); data.roundId = "round-" + (sequence + 1); change(data);
    const hash = await hashValue(data);
    const artifact: Artifact<CollectionSnapshot> = { ...snapshot, artifactId: `${namespace}/collection/${data.roundId}`,
      revisionId: hash, contentHash: hash, data, producer: { ...snapshot.producer, runId: data.roundId }, observedAt: now };
    await collection.saveSnapshot(artifact); await setReceipt(artifact); return artifact;
  };
  return { owner, target, courseKey, objects, vault, originals, source, snapshot, input, store, collect, raw, publish,
    setReceipt, changedSnapshot, runsKey, transcript, setNow: (value: string) => { now = value; } };
}

test("three stored outcomes preserve exact utterance evidence and later written dates update one stable entry", async () => {
  const f = await fixture(), first = await f.store.compare(f.input());
  assert.equal(first.status, "compared"); if (first.status !== "compared") return;
  assert.equal(first.detail.entries[0]!.comparison.status, "video_only_as_of");
  assert.equal(first.detail.asOf, NOW); assert.equal(first.detail.entries[0]!.quote, QUOTE);
  assert.equal(first.detail.entries[0]!.playback?.anchor.kind, "time");
  assert.deepEqual((await f.vault.readRevision(first.artifact))?.data, first.detail);
  assert.deepEqual((await readStoredLectureComparison(f.objects, f.vault, f.owner, f.transcript))?.data, first.detail);
  const secondSnapshot = await f.collect([QUOTE + " 시험 공지입니다."]), second = await f.store.compare(f.input(secondSnapshot));
  assert.equal(second.status, "compared"); if (second.status !== "compared") return;
  assert.equal(second.detail.entries[0]!.comparison.status, "matched");
  assert.equal(second.detail.entries[0]!.id, first.detail.entries[0]!.id);
  assert.notDeepEqual(second.artifact, first.artifact);
  const partial = await f.changedSnapshot(data => { data.results[0]!.snapshot.completeScanIds = null; });
  const third = await f.store.compare(f.input(partial)); assert.equal(third.status, "compared");
  if (third.status === "compared") assert.equal(third.detail.entries[0]!.comparison.status, "comparison_pending");
});

test("mixed spoken dates remain separate matched and video-only results", async () => {
  const f = await fixture({ notices: [QUOTE + " 공지"], text: QUOTE + " 시험, 2099년 12월 5일 제출." });
  const result = await f.store.compare(f.input()); assert.equal(result.status, "compared"); if (result.status !== "compared") return;
  assert.deepEqual(result.detail.entries.map(entry => entry.comparison.status), ["matched", "video_only_as_of"]);
});

test("periods, unknown notice dates, missing transcript dates and partial transcription stay pending", async () => {
  for (const [options, expected] of [
    [{ notices: ["다음 시간 제출입니다."] }, "notice_dates_unresolved"],
    [{ text: "2099년 12월 4일부터 6일까지 제출." }, "transcript_date_unresolved"],
    [{ text: "평범한 설명입니다." }, "no_transcript_dates"],
    [{ partial: true }, "transcript_incomplete"],
  ] as const) {
    const f = await fixture(options), result = await f.store.compare(f.input());
    assert.equal(result.status, "compared"); if (result.status !== "compared") continue;
    assert.equal(result.detail.pendingReason, expected);
    assert.ok(result.detail.entries.every(entry => entry.comparison.status === "comparison_pending"));
  }
});

test("carried complete scans retain the original observation time and unverifiable origins stay pending", async () => {
  const f = await fixture(); f.setNow("2099-12-02T00:00:00Z");
  const retry = await f.collect([], f.snapshot.data.roundId), result = await f.store.compare(f.input(retry));
  assert.equal(result.status, "compared"); if (result.status !== "compared") return;
  assert.equal(result.detail.asOf, NOW); assert.deepEqual(result.detail.originSnapshot, artifactRef(f.snapshot));
  const unknown = await f.changedSnapshot(data => { data.previousRoundId = "unknown-round"; });
  const pending = await f.store.compare(f.input(unknown)); assert.equal(pending.status, "compared");
  if (pending.status === "compared") assert.equal(pending.detail.pendingReason, "scan_unverifiable");
});

test("missing listed items and deleted or revoked originals cannot create an absence claim", async () => {
  for (const mode of ["missing", "deleted", "revoked"] as const) {
    const f = await fixture({ notices: [QUOTE] });
    if (mode === "missing") {
      const snapshot = await f.changedSnapshot(data => { data.results[0]!.snapshot.completeScanIds = ["video", "notice-0", "unknown"]; });
      const result = await f.store.compare(f.input(snapshot));
      assert.equal(result.status, "compared"); if (result.status === "compared") assert.equal(result.detail.pendingReason, "scan_unverifiable");
    } else {
      if (mode === "deleted") await f.vault.deleteHead(f.owner.tenantId, f.source.artifactId);
      else for (const key of await f.objects.list("memory/")) await f.objects.delete(key);
      assert.equal((await f.store.compare(f.input())).status, "refused");
    }
  }
});

test("another student, section, source revision or obsolete receipt is refused", async () => {
  const f = await fixture();
  for (const patch of [{ userId: "another-student" }, { courseKey: "2099-1/SYN101/02" },
    { transcript: { ...f.transcript, revisionId: "missing" } }, { snapshot: { ...artifactRef(f.snapshot), tenantId: "foreign" } }])
    assert.equal((await f.store.compare({ ...f.input(), ...patch })).status, "refused");
  await f.collect([QUOTE]); assert.equal((await f.store.compare(f.input())).status, "refused");
});

test("retries reuse immutable evaluation and a rolled-back receipt cannot regress the latest pointer", async () => {
  const f = await fixture(), first = await f.store.compare(f.input());
  assert.deepEqual(await f.store.compare({ ...f.input(), runId: "retry" }), first);
  const snapshot = await f.collect([QUOTE]), second = await f.store.compare(f.input(snapshot));
  assert.equal(second.status, "compared");
  await f.setReceipt(f.snapshot, 1);
  assert.equal((await f.store.compare(f.input())).status, "refused");
  assert.equal(await readStoredLectureComparison(f.objects, f.vault, f.owner, f.transcript), null);
  await f.setReceipt(snapshot, 2);
  const read = await readStoredLectureComparison(f.objects, f.vault, f.owner, f.transcript);
  assert.equal(read?.revisionId, second.status === "compared" ? second.artifact.revisionId : null);
});

test("a concurrent newer collection wins the pointer and no older completion rolls it back", async () => {
  const f = await fixture(), write = f.objects.putIfMatch.bind(f.objects);
  let entered!: () => void, release!: () => void;
  const atPointer = new Promise<void>(resolve => { entered = resolve; }), gate = new Promise<void>(resolve => { release = resolve; });
  let intercepted = false;
  f.objects.putIfMatch = async (key, bytes, expected) => {
    if (key.startsWith("lecture-notice-latest/") && !intercepted) { intercepted = true; entered(); await gate; }
    return write(key, bytes, expected);
  };
  const old = f.store.compare(f.input()); await atPointer;
  const snapshot = await f.collect([QUOTE]), newer = await f.store.compare(f.input(snapshot)); release();
  assert.equal(newer.status, "compared"); assert.equal((await old).status, "refused");
  assert.equal((await readStoredLectureComparison(f.objects, f.vault, f.owner, f.transcript))?.data.collectionSequence, 2);
});

test("bounded coverage refuses oversized scans and raw quotation does not enter audit", async () => {
  const f = await fixture();
  const oversized = await f.changedSnapshot(data => { data.results[0]!.snapshot.completeScanIds = Array.from({ length: 10000 }, (_, i) => "item-" + i); });
  const pending = await f.store.compare(f.input(oversized)); assert.equal(pending.status, "refused");
  const g = await fixture(), action = lectureNoticeCompareAction(g.store), rows: (AuditRecord | AuditCompletion)[] = [];
  const result = await dispatchAction({ ...g.owner, enabledCapabilities: ["read-source", "write-internal"] }, {
    tenantId: g.owner.tenantId, pluginId: action.manifest.id, actionId: action.id, requestId: "synthetic-audit",
    resourceRefs: [g.transcript, artifactRef(g.snapshot)], input: g.input(),
  }, action, { record: async row => { rows.push(row); return null; }, complete: async (_t, _r, row) => { rows.push(row); } }, () => NOW);
  assert.equal(result.ok, true); assert.ok(!JSON.stringify(rows).includes(QUOTE)); assert.ok(JSON.stringify(result).includes(QUOTE));
});

test("real failed-scan retry uses the latest notice revision and excludes removed accumulated sources", async () => {
  const f = await fixture({ notices: [QUOTE, QUOTE, "synthetic failed body"], failNotice: 2 });
  assert.equal(f.snapshot.data.results[0]!.status, "failed");
  const old = artifactRef(await f.raw("notice-0")), removed = artifactRef(await f.raw("notice-1"));
  f.setNow("2099-12-02T00:00:00Z");
  const retry = await f.collect(["2099년 12월 5일 변경 공지"], f.snapshot.data.roundId);
  const latest = artifactRef(await f.raw("notice-0")), course = retry.data.results[0]!;
  assert.ok(course.snapshot.artifactRefs.some(ref => refKey(ref) === refKey(old)));
  assert.ok(course.snapshot.artifactRefs.some(ref => refKey(ref) === refKey(removed)));
  assert.ok(course.snapshot.artifactRefs.some(ref => refKey(ref) === refKey(latest)));
  const result = await f.store.compare(f.input(retry));
  assert.equal(result.status, "compared"); if (result.status !== "compared") return;
  assert.equal(result.detail.entries[0]!.comparison.status, "video_only_as_of");
  assert.equal(result.detail.asOf, "2099-12-02T00:00:00Z");
  assert.deepEqual(result.detail.noticeSources, [latest]);
});

test("external authority is checked before work, publication and pointer release with static refusal", async () => {
  for (const stopAt of [1, 2, 3, 4]) {
    const f = await fixture(), before = await f.objects.list(""); let calls = 0;
    const store = new LectureNoticeStore({ objects: f.objects, vault: f.vault, now: () => NOW, release: "synthetic",
      authorize: async () => { if (++calls === stopAt) throw new Error("SYNTHETIC_AUTHORITY_CANARY"); } });
    const result = await store.compare(f.input());
    assert.equal(result.status, "refused");
    assert.ok(!JSON.stringify(result).includes("SYNTHETIC_AUTHORITY_CANARY"));
    assert.equal("detail" in result, false);
    if (stopAt < 4) assert.deepEqual(await f.objects.list("lecture-notice-latest/"), []);
    if (stopAt === 1) assert.deepEqual(await f.objects.list(""), before);
  }
});

test("stored projection never writes or extracts missing digests and rechecks current original grants", async () => {
  for (const missing of ["digest", "grant"]) {
    const f = await fixture({ notices: [QUOTE] });
    assert.equal((await f.store.compare(f.input())).status, "compared");
    let writes = 0;
    const noWrite = async () => { writes++; throw new Error("read projection attempted a write"); };
    const readOnly = { get: f.objects.get.bind(f.objects), list: f.objects.list.bind(f.objects), put: noWrite, putIfMatch: noWrite, delete: noWrite };
    assert.ok(await readStoredLectureComparison(readOnly, new VaultStore(readOnly), f.owner, f.transcript));
    if (missing === "digest") await f.vault.deleteHead(f.owner.tenantId, "date-candidates/" + f.transcript.artifactId);
    else for (const key of await f.objects.list("memory/")) await f.objects.delete(key);
    assert.equal(await readStoredLectureComparison(readOnly, new VaultStore(readOnly), f.owner, f.transcript), null);
    assert.equal(writes, 0);
    if (missing === "grant") assert.equal((await f.store.compare(f.input())).status, "refused");
  }
});

test("sixteen notices fit the real remote budget with room for surrounding gateway reads", async () => {
  const f = await fixture({ notices: Array.from({ length: 16 }, () => QUOTE + " 시험 공지") });
  for (const mode of ["publish", "retry", "read"] as const) {
    const port = remote(f.objects), vault = new VaultStore(port.objects);
    // The route shares the port with enrollment/session evidence, so a bare-store-only pass is insufficient.
    for (let i = 0; i < 32; i++) await port.objects.get(f.runsKey);
    if (mode === "read") assert.ok(await readStoredLectureComparison(port.objects, vault, f.owner, f.transcript));
    else {
      const result = await new LectureNoticeStore({ objects: port.objects, vault, now: () => NOW, release: "synthetic" }).compare(f.input());
      assert.equal(result.status, "compared", mode);
      if (result.status === "compared") assert.ok(result.detail.entries.every(entry => entry.comparison.status === "matched"));
    }
    for (let i = 0; i < 32; i++) await port.objects.get(f.runsKey);
    assert.ok(port.calls() <= 768);
    assert.ok(port.bytes() <= 8_000_000);
  }
});

test("a prepared comparison keeps its evidence private until a final source, grant, receipt and pointer fence", async () => {
  for (const change of ["none", "source", "grant", "receipt", "pointer", "comparison"] as const) {
    const f = await fixture({ notices: [QUOTE] });
    assert.equal((await f.store.compare(f.input())).status, "compared");
    const prepared = await readStoredLectureComparisonWithFence(f.objects, f.vault, f.owner, f.transcript);
    assert.ok(prepared);
    if (change === "source") await f.vault.deleteHead(f.owner.tenantId, f.source.artifactId);
    if (change === "grant") for (const key of await f.objects.list("memory/")) await f.objects.delete(key);
    if (change === "receipt") await f.objects.put(f.runsKey, new TextEncoder().encode("{}"));
    if (change === "pointer") for (const key of await f.objects.list("lecture-notice-latest/")) await f.objects.delete(key);
    if (change === "comparison") await f.vault.deleteHead(f.owner.tenantId, prepared.artifact.artifactId);
    assert.equal(await prepared.fence(), change === "none", change);
  }
});

test("cached preparation cannot survive source, grant or receipt changes before publication or readback", async () => {
  for (const changed of ["source", "grant", "receipt"] as const) {
    for (const operation of ["publish", "read"] as const) {
      const f = await fixture({ notices: [QUOTE] });
      const revoke = async () => {
        if (changed === "source") await f.vault.deleteHead(f.owner.tenantId, f.source.artifactId);
        else if (changed === "receipt") await f.objects.put(f.runsKey, new TextEncoder().encode("{}"));
        else for (const key of await f.objects.list("memory/")) await f.objects.delete(key);
      };
      if (operation === "publish") {
        let authorization = 0;
        const store = new LectureNoticeStore({ objects: f.objects, vault: f.vault, now: () => NOW, release: "synthetic",
          authorize: async () => { if (++authorization === 2) await revoke(); } });
        assert.equal((await store.compare(f.input())).status, "refused", changed);
      } else {
        assert.equal((await f.store.compare(f.input())).status, "compared");
        const get = f.objects.get.bind(f.objects); let pointerReads = 0;
        f.objects.get = async key => {
          const value = await get(key);
          if (key.startsWith("lecture-notice-latest/") && ++pointerReads === 2) await revoke();
          return value;
        };
        assert.equal(await readStoredLectureComparison(f.objects, f.vault, f.owner, f.transcript), null, changed);
      }
    }
  }
});

test("#1060: an unresolved notice phrase does not block a resolved same-date match", async () => {
  const body = "합성 공지 본문입니다. 이번 주 수업은 정상 진행합니다.\n" + QUOTE + " 실습은 합성 실습실에서 합니다.";
  const f = await fixture({ notices: [body], text: QUOTE + " 실습은 합성 실습실에서 합니다." });
  const result = await f.store.compare(f.input()); assert.equal(result.status, "compared"); if (result.status !== "compared") return;
  assert.deepEqual(result.detail.entries.map(entry => [entry.comparison.status, entry.pendingReason]), [["matched", null]]);
  assert.equal(result.detail.pendingReason, null);
  const [unresolved, ...rest] = result.detail.unresolvedNotices;
  assert.equal(rest.length, 0); assert.equal(unresolved!.quote, "이번 주");
  assert.equal(unresolved!.noticeSpan.anchor.kind, "span");
  if (unresolved!.noticeSpan.anchor.kind === "span")
    assert.equal(body.slice(unresolved!.noticeSpan.anchor.start, unresolved!.noticeSpan.anchor.end), "이번 주");
  assert.ok(result.detail.noticeSources.some(ref => ref.artifactId === unresolved!.noticeSpan.artifactId));
  assert.deepEqual((await readStoredLectureComparison(f.objects, f.vault, f.owner, f.transcript))?.data, result.detail);
});

test("#1060: a date absent from resolved notices stays pending while an unresolved phrase could cover it", async () => {
  const f = await fixture({ notices: ["이번 주 수업은 정상 진행합니다."], text: "2099년 12월 5일 실습입니다." });
  const result = await f.store.compare(f.input()); assert.equal(result.status, "compared"); if (result.status !== "compared") return;
  assert.deepEqual(result.detail.entries.map(entry => [entry.comparison.status, entry.pendingReason]),
    [["comparison_pending", "notice_dates_unresolved"]]);
  assert.equal(result.detail.pendingReason, "notice_dates_unresolved");
  assert.deepEqual(result.detail.unresolvedNotices.map(item => item.quote), ["이번 주"]);
});

test("#1060: with no unresolved notice phrase the video-only judgement stands", async () => {
  const f = await fixture({ notices: [QUOTE + " 공지"], text: "2099년 12월 5일 실습입니다." });
  const result = await f.store.compare(f.input()); assert.equal(result.status, "compared"); if (result.status !== "compared") return;
  assert.deepEqual(result.detail.entries.map(entry => entry.comparison.status), ["video_only_as_of"]);
  assert.deepEqual(result.detail.unresolvedNotices, []);
});
