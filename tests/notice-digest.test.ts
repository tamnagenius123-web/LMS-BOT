import test from "node:test";
import assert from "node:assert/strict";
import { expectNotStatus, expectOk } from "./expect.js";
import type { Artifact, ArtifactRef } from "../packages/contracts/src/artifacts.js";
import type { RawItem } from "../packages/contracts/src/collection.js";
import type {
  DateCandidate, ExtractDateCandidatesInput, NoticeDateDigestData,
} from "../packages/contracts/src/digest.js";
import type { AuditRecord, AuthContext } from "../packages/contracts/src/gateway.js";
import type { TranscriptData } from "../packages/contracts/src/speech.js";
import { dispatchAction } from "../packages/core/src/action-gateway.js";
import { hashValue } from "../packages/core/src/collection.js";
import { MemoryObjectStore } from "../packages/vault/src/memory-object-store.js";
import { VaultStore } from "../packages/vault/src/vault-store.js";
import {
  extractDateCandidates, isExtractDateCandidatesInput, NoticeDigestStore,
  noticeDigestAction,
} from "../workers/digest/src/notice-digest.js";

// Synthetic fixtures only — no real course identifiers, notice text, or
// lecture text. Weekday expectations were checked against the calendar:
// 2026-11-23 is a Monday, 2026-11-25 a Wednesday, 2026-12-07 a Monday,
// 2026-12-08 a Tuesday.
const NOW = "2026-11-29T00:00:00Z";
const AUTH: AuthContext = { tenantId: "tenant-a", userId: "user-a", enabledCapabilities: ["read-source", "write-internal"] };
const COURSE = "2099-1/SYN-101/01";

function setup() {
  const vault = new VaultStore(new MemoryObjectStore());
  const records: AuditRecord[] = [];
  const audit = { record: async (r: AuditRecord) => { records.push(r); return null; }, complete: async () => {} };
  const store = new NoticeDigestStore({ vault, now: () => NOW, release: "test" });
  const action = noticeDigestAction(store);
  const run = (input: ExtractDateCandidatesInput, requestId: string, auth: AuthContext = AUTH) =>
    dispatchAction(auth, { tenantId: input.tenantId, pluginId: "notice-digest", actionId: action.id,
      requestId, resourceRefs: [input.source], input }, action, audit, () => NOW);
  const publish = async (artifact: Artifact<unknown>): Promise<ArtifactRef> => {
    const ref = await vault.putArtifact(artifact);
    await vault.commitHead(ref, null);
    return ref;
  };
  // A U30-shaped collected notice. The title deliberately carries a date
  // expression: extraction reads the body only, so it must never surface.
  const publishNotice = async (body: string): Promise<ArtifactRef> => {
    const data: RawItem = { tenantId: "tenant-a", sourceId: "syn-source", courseKey: COURSE,
      itemId: "item-1", modifiedAt: "2026-11-25T09:00:00+09:00", kind: "notice",
      body, title: "12월 25일 일정 안내", sourceLocator: "fixture://notice/item-1",
      bodyFetched: true, attachments: [] };
    const contentHash = await hashValue(data);
    const ref: ArtifactRef = { tenantId: "tenant-a", artifactId: "raw/syn-source/item-1", revisionId: contentHash };
    return publish({ schemaVersion: "1", ...ref, kind: "RawItem", courseKey: COURSE,
      observedAt: NOW, contentHash,
      provenance: { state: "original", sourceLocator: "fixture://notice/item-1" }, state: "complete",
      producer: { pluginId: "lms-watch", version: "0.1.0", runId: "fixture", release: "test" },
      inputRefs: [], evidenceRefs: [], data });
  };
  // A U39-shaped transcript of two segments, joined by a blank line.
  const publishTranscript = async (): Promise<{ ref: ArtifactRef; data: TranscriptData }> => {
    const dummy = (id: string): ArtifactRef => ({ tenantId: "tenant-a", artifactId: id, revisionId: `rev-${id}` });
    const segments: TranscriptData["segments"] = [
      { index: 0, chunk: dummy("audio-chunk/x/0"), result: dummy("chunk-transcript/x/0"),
        startSeconds: 0, endSeconds: 30,
        text: "강의는 여기까지 하겠습니다. 다음 주 월요일에 시험 범위를 공지하겠습니다.",
        words: [], accountedUSD: 0.1 },
      { index: 1, chunk: dummy("audio-chunk/x/1"), result: dummy("chunk-transcript/x/1"),
        startSeconds: 30, endSeconds: 60, text: "과제 제출은 12월 14일까지입니다.",
        words: [], accountedUSD: 0.1 },
    ];
    const data: TranscriptData = { itemId: "item-1", courseKey: COURSE, contentId: "SYNVID001",
      status: "complete", text: segments.map(s => s.text).join("\n\n"), segments, gaps: [],
      accountedUSD: 0.2,
      completeness: { expected: 2, present: [0, 1], missing: [] }, occurrence: null, wordTimeFlags: [] };
    const contentHash = await hashValue(data);
    const ref: ArtifactRef = { tenantId: "tenant-a",
      artifactId: `transcript/${COURSE}/item-1`, revisionId: contentHash };
    await publish({ schemaVersion: "1", ...ref, kind: "Transcript", courseKey: COURSE,
      observedAt: NOW, sourceOccurredAt: "2026-11-23T10:00:00+09:00", contentHash,
      provenance: { state: "derived", method: "transcript stitching and timestamp index (F3-R6)" },
      state: "complete",
      producer: { pluginId: "media-stitch", version: "0.1.0", runId: "fixture", release: "test" },
      inputRefs: [], evidenceRefs: [], data });
    return { ref, data };
  };
  return { vault, records, run, publish, publishNotice, publishTranscript };
}
const input = (source: ArtifactRef): ExtractDateCandidatesInput =>
  ({ tenantId: "tenant-a", userId: "user-a", runId: "run-1", source });

const NOTICE_BODY =
  "과제 제출 마감은 12월 7일(월) 오후 11시 59분까지입니다. " +
  "보강 수업은 다음 주 수요일에 진행합니다. " +
  "자세한 일정은 다음 시간에 안내하겠습니다. " +
  "합숙 훈련은 2026년 12월 10일부터 12월 12일까지입니다.";

test("a notice body yields resolved, relative, unresolved, and range candidates — body spans only, never the title", async () => {
  const h = setup();
  const notice = await h.publishNotice(NOTICE_BODY);
  const result = await h.run(input(notice), "req-n1");
  expectOk(result); expectNotStatus(result.value, "refused");
  const detail: NoticeDateDigestData = result.value.detail;
  assert.equal(detail.sourceKind, "notice");
  assert.deepEqual(detail.source, notice);
  // The reference is the item's own modified time (a Wednesday).
  assert.equal(detail.referenceBasis, "item-modified-at");
  assert.equal(detail.referenceInstant, "2026-11-25T09:00:00+09:00");
  assert.equal(detail.candidates.length, 4);
  const [deadline, makeup, nextTime, range] = detail.candidates as [DateCandidate, DateCandidate, DateCandidate, DateCandidate];
  // Absolute month/day with stated weekday and attached time; the year is
  // filled in from the reference (basis "inferred").
  assert.equal(deadline.text, "12월 7일(월) 오후 11시 59분");
  assert.equal(deadline.status, "resolved");
  assert.equal(deadline.date, "2026-12-07");
  assert.equal(deadline.time, "23:59");
  assert.equal(deadline.weekday, "월");
  assert.equal(deadline.basis, "inferred");
  // Week-anchored relative weekday: next week's Wednesday from Wed Nov 25.
  assert.equal(makeup.text, "다음 주 수요일");
  assert.equal(makeup.date, "2026-12-02");
  assert.equal(makeup.weekday, "수");
  assert.equal(makeup.basis, "relative");
  // "다음 시간" has no calendar anchor: a candidate, never an appointment.
  assert.equal(nextTime.text, "다음 시간");
  assert.equal(nextTime.status, "unresolved");
  assert.equal(nextTime.date, null);
  assert.match(nextTime.reason ?? "", /no calendar anchor/);
  // A stated period resolves both ends.
  assert.equal(range.text, "2026년 12월 10일부터 12월 12일까지");
  assert.equal(range.date, "2026-12-10");
  assert.equal(range.endDate, "2026-12-12");
  assert.equal(range.basis, "absolute");
  // Every span slices back to the candidate's own text in the body, and
  // the title's date (12월 25일) produced no candidate.
  for (const c of detail.candidates) {
    assert.equal(NOTICE_BODY.slice(c.span.start, c.span.end), c.text);
    assert.equal(c.segmentIndex, null);
  }
  assert.ok(!detail.candidates.some(c => c.date === "2026-12-25"));
  // Readback: the stored digest references the exact source revision and
  // carries one span evidence anchor per candidate.
  const stored = await h.vault.readRevision(result.value.digest);
  assert.ok(stored);
  assert.equal(stored.kind, "NoticeDigest");
  assert.equal(stored.state, "complete");
  assert.deepEqual(stored.data, detail);
  assert.deepEqual(stored.inputRefs, [notice]);
  const spans = stored.evidenceRefs.filter(r => r.anchor.kind === "span");
  assert.equal(spans.length, detail.candidates.length);
  for (const [i, c] of detail.candidates.entries()) {
    assert.deepEqual(spans[i], { ...notice, anchor: { kind: "span", start: c.span.start, end: c.span.end } });
  }
});

test("a stated weekday that contradicts the resolved date leaves the candidate unresolved", async () => {
  const h = setup();
  // 2026-12-08 is a Tuesday, not the stated Monday.
  const notice = await h.publishNotice("기말 검사는 12월 8일(월)에 실시합니다.");
  const result = await h.run(input(notice), "req-n1");
  expectOk(result); expectNotStatus(result.value, "refused");
  assert.equal(result.value.detail.candidates.length, 1);
  const c = result.value.detail.candidates[0]!;
  assert.equal(c.status, "unresolved");
  assert.equal(c.date, null);
  assert.equal(c.weekday, "월");
  assert.match(c.reason ?? "", /weekday/);
});

test("a notice without date expressions extracts zero candidates and still stores the digest", async () => {
  const h = setup();
  const notice = await h.publishNotice("강의 자료를 업로드했습니다. 질문은 게시판에 남겨 주세요.");
  const result = await h.run(input(notice), "req-n1");
  expectOk(result); expectNotStatus(result.value, "refused");
  assert.deepEqual(result.value.detail.candidates, []);
  const stored = await h.vault.readRevision(result.value.digest);
  assert.equal(stored?.kind, "NoticeDigest");
});

test("transcript candidates anchor to their segment's span and playback range", async () => {
  const h = setup();
  const { ref, data } = await h.publishTranscript();
  const result = await h.run(input(ref), "req-t1");
  expectOk(result); expectNotStatus(result.value, "refused");
  const detail = result.value.detail;
  assert.equal(detail.sourceKind, "transcript");
  assert.equal(detail.referenceBasis, "source-occurred-at");
  assert.equal(detail.candidates.length, 2);
  const [utterance, deadline] = detail.candidates as [DateCandidate, DateCandidate];
  // The lecture was Monday Nov 23: next week's Monday is Nov 30.
  assert.equal(utterance.text, "다음 주 월요일");
  assert.equal(utterance.date, "2026-11-30");
  assert.equal(utterance.segmentIndex, 0);
  assert.equal(deadline.text, "12월 14일");
  assert.equal(deadline.date, "2026-12-14");
  assert.equal(deadline.segmentIndex, 1);
  for (const c of detail.candidates)
    assert.equal(data.text.slice(c.span.start, c.span.end), c.text);
  // Each transcript candidate also carries the segment's time anchor.
  const times = (await h.vault.readRevision(result.value.digest))!.evidenceRefs
    .filter(r => r.anchor.kind === "time");
  assert.deepEqual(times.map(r => r.anchor), [
    { kind: "time", startSeconds: 0, endSeconds: 30 },
    { kind: "time", startSeconds: 30, endSeconds: 60 },
  ]);
});

test("a repeated extraction reuses the digest before parsing its source body", async t => {
  const h = setup();
  const notice = await h.publishNotice(NOTICE_BODY);
  const first = await h.run(input(notice), "req-n1");
  expectOk(first); expectNotStatus(first.value, "refused");
  const read = h.vault.readRevision.bind(h.vault);
  t.mock.method(h.vault, "readRevision", async (ref: ArtifactRef) => {
    const stored = await read(ref);
    if (stored?.kind === "RawItem") Object.defineProperty(stored, "data", {
      get() { throw new Error("warm extraction read the source body"); },
    });
    return stored;
  });
  const second = await h.run(input(notice), "req-n2");
  expectOk(second); expectNotStatus(second.value, "refused");
  assert.deepEqual(second.value.digest, first.value.digest);
  const head = await h.vault.readHeadEntry("tenant-a", first.value.digest.artifactId);
  assert.equal(head?.sequence, 0);
  await h.vault.deleteHead(notice.tenantId, notice.artifactId);
  const withdrawn = await h.run(input(notice), "req-withdrawn");
  assert.equal(withdrawn.ok, false);
});

test("a late extraction can read its old digest without replacing the new digest head", async () => {
  const h = setup();
  const old = await h.publishNotice(NOTICE_BODY);
  const first = await h.run(input(old), "old");
  expectOk(first); expectNotStatus(first.value, "refused");
  const source = await h.vault.readRevision(old) as Artifact<RawItem>;
  const data = { ...source.data, body: "새 일정은 12월 15일입니다." };
  const revisionId = await hashValue(data);
  const current = await h.vault.putArtifact({ ...source, revisionId, contentHash: revisionId, data });
  await h.vault.commitHead(current, old.revisionId);
  const second = await h.run(input(current), "current");
  expectOk(second); expectNotStatus(second.value, "refused");
  assert.equal(second.value.detail.candidates[0]?.date, "2026-12-15");
  const late = await h.run(input(old), "late");
  expectOk(late); expectNotStatus(late.value, "refused");
  assert.deepEqual(late.value, first.value);
  const head = await h.vault.readHead(current.tenantId, second.value.digest.artifactId);
  assert.equal(head?.revisionId, second.value.digest.revisionId);
});

for (const oldKey of [undefined, "previous-extraction-profile"]) {
  test(`a digest with ${oldKey ?? "no cache key"} is refreshed before reuse`, async () => {
    const h = setup();
    const notice = await h.publishNotice("과제 제출은 12월 7일까지입니다.");
    const data: NoticeDateDigestData = {
      source: notice, sourceKind: "notice", sourceStatus: "complete", itemId: "item-1", courseKey: COURSE,
      referenceInstant: "2026-11-25T09:00:00+09:00", referenceBasis: "item-modified-at", candidates: [],
      ...(oldKey ? { cacheKey: oldKey } : {}),
    };
    const hash = await hashValue(data);
    const previous = await h.publish({ schemaVersion: "1", tenantId: notice.tenantId,
      artifactId: `date-candidates/${notice.artifactId}`, revisionId: hash, kind: "NoticeDigest",
      courseKey: COURSE, observedAt: NOW, contentHash: hash, provenance: { state: "derived", method: "fixture" },
      state: "complete", producer: { pluginId: "notice-digest", version: "0.1.0", runId: "older", release: "test" },
      inputRefs: [notice], evidenceRefs: [], data });
    const refreshed = await h.run(input(notice), "refresh");
    expectOk(refreshed); expectNotStatus(refreshed.value, "refused");
    assert.equal(refreshed.value.detail.candidates[0]?.date, "2026-12-07");
    assert.ok(refreshed.value.detail.cacheKey);
    assert.notEqual(refreshed.value.detail.cacheKey, oldKey);
    assert.deepEqual((await h.vault.readRevision(previous))?.data, data);
  });
}

test("returning to an earlier extractor profile publishes on the latest digest parent", async () => {
  const h = setup();
  const notice = await h.publishNotice(NOTICE_BODY);
  const first = await h.run(input(notice), "first-profile");
  expectOk(first); expectNotStatus(first.value, "refused");
  const stored = await h.vault.readRevision(first.value.digest) as Artifact<NoticeDateDigestData>;
  const data = { ...stored.data, cacheKey: "another-profile" };
  const hash = await hashValue(data);
  const alternate = await h.vault.putArtifact({ ...stored, contentHash: hash, revisionId: hash, data });
  await h.vault.commitHead(alternate, stored.revisionId);
  const restored = await h.run(input(notice), "restored-profile");
  expectOk(restored); expectNotStatus(restored.value, "refused");
  assert.deepEqual(restored.value.detail, first.value.detail);
  assert.notEqual(restored.value.digest.revisionId, stored.revisionId);
  assert.equal((await h.vault.readHeadEntry(stored.tenantId, stored.artifactId))?.sequence, 2);
});

test("a delayed cold extraction cannot advance the digest after another source revision wins", async t => {
  const h = setup();
  const old = await h.publishNotice(NOTICE_BODY);
  const source = await h.vault.readRevision(old) as Artifact<RawItem>;
  const put = h.vault.putArtifact.bind(h.vault);
  let newerDigest: ArtifactRef | undefined;
  t.mock.method(h.vault, "putArtifact", async (artifact: Artifact<unknown>) => {
    if (artifact.kind === "NoticeDigest" && artifact.inputRefs[0]?.revisionId === old.revisionId) {
      const data = { ...source.data, body: "새 공지입니다." };
      const revisionId = await hashValue(data);
      const updated = await put({ ...source, revisionId, contentHash: revisionId, data });
      await h.vault.commitHead(updated, old.revisionId);
      const next = await h.run(input(updated), "newer");
      expectOk(next); expectNotStatus(next.value, "refused");
      newerDigest = next.value.digest;
    }
    return put(artifact);
  });
  const delayed = await h.run(input(old), "delayed");
  expectOk(delayed);
  assert.equal(delayed.value.status, "refused");
  assert.ok(newerDigest);
  const head = await h.vault.readHead(old.tenantId, newerDigest.artifactId);
  assert.equal(head?.revisionId, newerDigest.revisionId);
});

for (const change of ["advance", "withdraw"]) {
  test(`extraction refuses source ${change} during digest commit`, async t => {
    const h = setup();
    const old = await h.publishNotice(NOTICE_BODY);
    const source = await h.vault.readRevision(old) as Artifact<RawItem>;
    const commit = h.vault.commitHead.bind(h.vault);
    t.mock.method(h.vault, "commitHead", async (ref: ArtifactRef, parent: string | null) => {
      if (ref.artifactId.startsWith("date-candidates/")) {
        if (change === "withdraw") await h.vault.deleteHead(old.tenantId, old.artifactId);
        else {
          const data = { ...source.data, body: "새 공지입니다." };
          const revisionId = await hashValue(data);
          const next = await h.vault.putArtifact({ ...source, data, contentHash: revisionId, revisionId });
          await commit(next, old.revisionId);
        }
      }
      return commit(ref, parent);
    });
    const delayed = await h.run(input(old), "delayed");
    expectOk(delayed);
    assert.equal(delayed.value.status, "refused");
  });
}

test("an unsupported source kind is refused", async () => {
  const h = setup();
  const data = { itemId: "item-1", courseKey: COURSE, contentId: "SYNVID001",
    original: null, audio: null, failure: "fixture" };
  const contentHash = await hashValue(data);
  const ref: ArtifactRef = { tenantId: "tenant-a",
    artifactId: `media-bundle/${COURSE}/item-1`, revisionId: contentHash };
  await h.publish({ schemaVersion: "1", ...ref, kind: "MediaBundle", courseKey: COURSE,
    observedAt: NOW, contentHash,
    provenance: { state: "derived", method: "fixture" }, state: "failed",
    producer: { pluginId: "media-download", version: "0.1.0", runId: "fixture", release: "test" },
    inputRefs: [], evidenceRefs: [], data });
  const result = await h.run(input(ref), "req-n1");
  expectOk(result);
  assert.equal(result.value.status, "refused");
});

test("cross-tenant dispatch is denied and malformed inputs fail exact-shape validation", async () => {
  const h = setup();
  const notice = await h.publishNotice(NOTICE_BODY);
  const foreign: ExtractDateCandidatesInput = { ...input(notice), tenantId: "tenant-b",
    source: { ...notice, tenantId: "tenant-b" } };
  const denied = await h.run(foreign, "req-x");
  assert.equal(denied.ok, false);
  assert.equal(h.records.at(-1)!.outcome, "denied");
  const good = input(notice);
  assert.equal(isExtractDateCandidatesInput(good), true);
  assert.equal(isExtractDateCandidatesInput({ ...good, source: { ...notice, tenantId: "tenant-b" } }), false);
  assert.equal(isExtractDateCandidatesInput({ ...good, extra: 1 }), false);
  const { runId: _dropped, ...missingRun } = good;
  assert.equal(isExtractDateCandidatesInput(missingRun), false);
});

test("pure extraction: relative forms, invalid dates, and year roll-over at range ends", () => {
  const REF = "2026-11-25T09:00:00+09:00"; // a Wednesday
  // Without a reference instant a relative expression cannot resolve.
  const noRef = extractDateCandidates("내일까지 제출하세요.", null);
  assert.equal(noRef.length, 1);
  assert.equal(noRef[0]!.status, "unresolved");
  assert.match(noRef[0]!.reason ?? "", /reference/);
  // N일 후 counts forward from the reference date.
  const after = extractDateCandidates("3일 후에 시작합니다.", REF);
  assert.equal(after[0]!.date, "2026-11-28");
  assert.equal(after[0]!.basis, "relative");
  // A relative day word takes an attached time.
  const withTime = extractDateCandidates("모레 오후 2시까지 제출하세요.", REF);
  assert.equal(withTime[0]!.text, "모레 오후 2시");
  assert.equal(withTime[0]!.date, "2026-11-27");
  assert.equal(withTime[0]!.time, "14:00");
  // An impossible calendar date is a candidate but never resolved.
  const invalid = extractDateCandidates("13월 40일에 봅니다.", REF);
  assert.equal(invalid[0]!.status, "unresolved");
  assert.match(invalid[0]!.reason ?? "", /not a valid calendar date/);
  // A bare weekday has no anchor.
  const bare = extractDateCandidates("월요일에 모입니다.", REF);
  assert.equal(bare[0]!.status, "unresolved");
  assert.match(bare[0]!.reason ?? "", /weekday/);
  // A range crossing the year boundary infers the end's year forward.
  const range = extractDateCandidates("12월 30일부터 1월 2일까지 쉽니다.", "2026-12-20T09:00:00+09:00");
  assert.equal(range.length, 1);
  assert.equal(range[0]!.date, "2026-12-30");
  assert.equal(range[0]!.endDate, "2027-01-02");
  // Numeric dates with an attached colon time.
  const numeric = extractDateCandidates("2026-12-07 14:00에 시작합니다.", REF);
  assert.equal(numeric[0]!.text, "2026-12-07 14:00");
  assert.equal(numeric[0]!.date, "2026-12-07");
  assert.equal(numeric[0]!.time, "14:00");
  assert.equal(numeric[0]!.basis, "absolute");
});
