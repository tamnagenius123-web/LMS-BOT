import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { mkdtempSync, rmdirSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { artifactRef, refKey } from "../packages/contracts/src/artifacts.js";
import type { Artifact, ArtifactRef } from "../packages/contracts/src/artifacts.js";
import type {
  CollectionSnapshot, CollectionStore, CourseTarget, RawItem, SourceSyncState,
} from "../packages/contracts/src/collection.js";
import type { CredentialRef } from "../packages/contracts/src/credentials.js";
import type { DemoReadback } from "../packages/contracts/src/demo-readback.js";
import type { CalendarEventData } from "../packages/contracts/src/digest.js";
import type { ActionRegistration, AuthContext } from "../packages/contracts/src/gateway.js";
import type { MediaBundleData } from "../packages/contracts/src/media.js";
import type { ModelPort, ModelRequest } from "../packages/contracts/src/model.js";
import type {
  ChunkTranscriptData, SpeechPort, SpeechProfile, VerifiedSpeechProfile,
} from "../packages/contracts/src/speech.js";
import type { BuildStudyPageInput, ProfessorListData } from "../packages/contracts/src/study.js";
import type { TimetableSyncInput } from "../packages/contracts/src/timetable.js";
import { dispatchAction } from "../packages/core/src/action-gateway.js";
import { hashValue } from "../packages/core/src/collection.js";
import { lmsWatchAction } from "../packages/core/src/plugins/lms-watch.js";
import { guardedSpeechPort } from "../packages/providers/src/speech-gate.js";
import {
  CredentialVault, credentialGetAction, credentialStoreAction, masterKeyFromBase64,
} from "../packages/vault/src/credentials.js";
import { MemoryObjectStore } from "../packages/vault/src/memory-object-store.js";
import { nodeSqlitePort } from "../packages/vault/src/node-sqlite.js";
import { SqlitePaidCounter } from "../packages/vault/src/paid-counter.js";
import { PageProgressStore } from "../packages/vault/src/progress.js";
import { SqliteAudit } from "../packages/vault/src/sql-audit.js";
import { VaultStore } from "../packages/vault/src/vault-store.js";
import { createCanvasSource, type CanvasFetchPort, type CanvasRawResponse } from "../workers/collector/src/canvas-source.js";
import { RULES, rawOf } from "./canvas-raw.js";
import { fanoutAction } from "../workers/collector/src/fanout.js";
import {
  SessionStore, sessionIssueAction, sessionValidateAction, vaultCredentialBinding,
} from "../workers/collector/src/session.js";
import { TimetableStore, timetableReadAction, timetableSyncAction } from "../workers/collector/src/timetable.js";
import { CalendarStore, calendarApplyAction, calendarReadAction } from "../workers/digest/src/calendar.js";
import { NoticeDigestStore, noticeDigestAction } from "../workers/digest/src/notice-digest.js";
import {
  completeDownloadAction, MediaDownloadStore, prepareDownloadAction,
} from "../workers/media/src/download.js";
import { extractAudioAction, MediaAudioStore } from "../workers/media/src/extract-audio.js";
import {
  commonsVideoResolver, resolveVideoAction, vaultItemSource, VideoResolutionStore,
} from "../workers/media/src/resolve-video.js";
import { MediaStitchStore, stitchTranscriptAction } from "../workers/media/src/stitch.js";
import { MediaTranscribeStore, transcribeChunksAction } from "../workers/media/src/transcribe.js";
import { buildStudyPageAction, StudyPageBuildStore } from "../workers/study/src/build-page.js";
import {
  markStudyUnitReadAction, publishStudyPageAction, readStudyProgressAction, StudyPublishStore,
} from "../workers/study/src/publish.js";

// U61 — bounded demo-path synthetic readback (the demo milestone).
//
// ONE synthetic trace through the whole demo path, in dependency order,
// driven through the real modules' real gateway/store surfaces — nothing
// in the chain is reimplemented here. After the drive, every stage is
// READ BACK from the stores themselves (never from return values alone)
// and cross-stage consistency is asserted: the calendar event's source
// chain reaches the collected notice, the published page's evidence pack
// is exactly the artifacts the earlier stages stored, the progress
// fraction recomputes from the stored marks.
//
// Honesty (this unit exists to keep the demo claim honest):
// - Zero real paid calls, zero live SSU contact. Every tenant, course,
//   notice, and transcript is synthetic; the only model is U49's fixture
//   adapter pattern and the only speech port is U38's fixture pattern.
// - Per-stage evidence classes are recorded in the stage table at the
//   bottom and asserted: "exercised" (real module, synthetic data),
//   "fixture-only" (a fixture adapter stands where a live provider
//   decision is still open), "gate-refused" (the live form that exists
//   today: U38's guard refusing because no STT provider has been
//   evaluated — that owner decision is open). Nothing in this file
//   presents the chain as live-verified: synthetic evidence is not live
//   evidence (dots' acceptance boundary).
// - The scenario follows BUILD_DRAFT's U61 shape: two synthetic courses
//   with one collection failure retained visibly, one cross-tenant
//   rejection, and one idempotent rerun (the calendar re-apply).
// - tests/demo-readback.test.ts and the public JSON exporter use this same trace.

const NOW = "2026-11-29T00:00:00Z";
const DAY = "2026-11-29";
const TENANT = "tenant-a";
const USER = "user-a";
const TERM = "2026-2";
const COURSE = `${TERM}/SYN-101/01`;
const COURSE2 = `${TERM}/SYN-102/01`;
const WEEK = "week-13";
const AUTH: AuthContext = { tenantId: TENANT, userId: USER,
  enabledCapabilities: ["read-source", "write-internal", "publish-study-page"] };
const KEY = Buffer.alloc(32, 7).toString("base64");
const MATERIAL = { loginId: "20229999", password: "synthetic-pw-9f3" };
const CRED: CredentialRef = { tenantId: TENANT, userId: USER, credentialId: "ssu-login" };
const MODIFIED = "2026-11-25T09:00:00+09:00"; // a Wednesday
const DEADLINE_SENTENCE = "과제 제출 마감은 12월 7일(월) 오후 11시 59분까지입니다.";
const CORE = "너비 우선 탐색에서는 정점을 큐에 넣을 때 방문 표시를 합니다.";
const EMPHASIS = "각 단계의 큐 상태";
const NOTICE_BODY = [
  "무방향 그래프의 간선은 A–B, A–C, B–D입니다. A에서 시작해 이웃을 알파벳순으로 확인하세요.",
  CORE, "정점 방문 순서와 각 단계의 큐 상태를 한 표에 적어 제출하세요.", DEADLINE_SENTENCE,
].join("\n");
const LECTURE = [
  "오늘은 그래프에서 길을 찾는 방법을 살펴봅니다. A를 B와 C에 연결하고, B를 D에 연결해 보세요. A에서 출발할 때 큐에는 A 하나만 들어갑니다.",
  "A를 꺼내 B와 C를 차례로 넣습니다. 다음으로 B를 꺼내 D를 발견해도, 큐에 먼저 들어온 C를 먼저 꺼냅니다.",
  "순서는 A, B, C, D입니다.",
] as const;
const VIDEO_BODY = `<div class="viewer">
  <iframe src="https://commons.ssu.ac.kr/em/SYNVID001" allowfullscreen></iframe>
  <img class="thumb" src="https://commons.ssu.ac.kr/contents99/ssu9999999/SYNVID001/contents/media_files/thumbnail.jpg">
</div>`;
const FIXTURE_BYTES = new TextEncoder().encode("synthetic lecture bytes — not a real video");
const FIXTURE_SHA = createHash("sha256").update(FIXTURE_BYTES).digest("hex");
const PROFILE: SpeechProfile = {
  id: "synthetic-profile", provider: "openai", model: "synthetic-profile-model",
  evaluated: true, diarization: true, wordTimestamps: true, cleanedText: true,
  pricingRevision: "synthetic-2026-11-29",
};
const VERIFIED: readonly VerifiedSpeechProfile[] = [{ profile: PROFILE, upperUSDPerSecond: 0.01 }];

type EvidenceClass = "exercised" | "fixture-only" | "gate-refused";
interface StageRecord { unit: string; evidence: EvidenceClass; note: string }

// The CollectionStore test double, same semantics as tests/fanout.test.ts:
// the collection chain's store port has no vault-backed implementation in
// the demo subset, so the readback drives the engine over this store and
// then publishes the collected RawItem artifacts into the vault under
// their collected refs — the handoff a single-backend deployment gets
// for free — before the vault-side units consume them.
class FixtureStore implements CollectionStore {
  states = new Map<string, SourceSyncState>(); raw = new Map<string, Artifact<RawItem>>();
  snapshots: Artifact<CollectionSnapshot>[] = [];
  async load(t: CourseTarget, date: string): Promise<SourceSyncState> {
    let state = this.states.get(t.sourceId);
    if (!state) {
      state = { tenantId: t.tenantId, sourceId: t.sourceId, cursor: null, seenIds: [],
        dailyBudget: { day: date, requestLimit: 200, requestsUsed: 0 } };
      this.states.set(t.sourceId, state);
    }
    return structuredClone(state);
  }
  async consumeRequest(t: CourseTarget, date: string) {
    const state = await this.load(t, date), budget = state.dailyBudget;
    if (budget.requestsUsed >= budget.requestLimit) return null;
    state.dailyBudget = { ...budget, requestsUsed: budget.requestsUsed + 1 };
    this.states.set(t.sourceId, state); return structuredClone(state.dailyBudget);
  }
  async commitRaw(t: CourseTarget, artifact: Artifact<RawItem>): Promise<boolean> {
    const key = refKey(artifact); if (this.raw.has(key)) return false;
    this.raw.set(key, structuredClone(artifact));
    const state = this.states.get(t.sourceId)!;
    state.seenIds = [...state.seenIds, { itemId: artifact.data.itemId, revisionId: artifact.revisionId }];
    return true;
  }
  async checkpointCursor(t: CourseTarget, cursor: string | null): Promise<void> {
    this.states.get(t.sourceId)!.cursor = cursor;
  }
  async saveSnapshot(snapshot: Artifact<CollectionSnapshot>): Promise<void> {
    this.snapshots.push(structuredClone(snapshot));
  }
  async loadSnapshot(tenantId: string, roundId: string): Promise<Artifact<CollectionSnapshot> | null> {
    const found = [...this.snapshots].reverse().find(s => s.tenantId === tenantId && s.data.roundId === roundId);
    return found ? structuredClone(found) : null;
  }
}

// The synthetic Canvas world behind U30's fetch port (the live Canvas
// route matrix is blank in ORIGINALS_FIELDS §3 and is never invented):
// SYN-101 lists a notice and a video; SYN-102 lists a material whose body
// never arrives — the one collection failure this trace retains visibly.
class FixtureFetch implements CanvasFetchPort {
  async fetchPage(t: CourseTarget, cursor: string | null): Promise<CanvasRawResponse> {
    if (cursor !== null) throw new Error("single-page fixture world");
    if (t.sourceId === "canvas-syn-101") return rawOf({ status: "ok", nextCursor: null, items: [
      { itemId: "n1", modifiedAt: MODIFIED, kind: "notice" },
      { itemId: "v1", modifiedAt: MODIFIED, kind: "video" } ] });
    if (t.sourceId === "canvas-syn-102") return rawOf({ status: "ok", nextCursor: null, items: [
      { itemId: "m1", modifiedAt: MODIFIED, kind: "material" } ] });
    throw new Error(`unscripted course ${t.sourceId}`);
  }
  async fetchBody(t: CourseTarget, h: { itemId: string }): Promise<CanvasRawResponse> {
    if (h.itemId === "m1") return rawOf({ status: "missing-body" });
    const body = h.itemId === "n1" ? NOTICE_BODY : VIDEO_BODY;
    return rawOf({ status: "ok", item: { itemId: h.itemId, modifiedAt: MODIFIED,
      kind: h.itemId === "n1" ? "notice" : "video",
      title: h.itemId === "n1" ? "그래프 탐색 실습 과제" : "너비 우선 탐색과 큐", body,
      sourceLocator: `fixture://${t.sourceId}/${h.itemId}`, weekKey: WEEK, attachments: [] } });
  }
}

// U38's fixture inner speech port (the pattern of tests/media-transcribe):
// a local stub behind the real gate and the real shared paid counter.
function fixtureSpeech(): { port: SpeechPort; calls: number[] } {
  const calls: number[] = [];
  return { calls, port: { async transcribe(chunk) {
    calls.push(chunk.index);
    const text = LECTURE[chunk.index];
    assert.ok(text);
    return { chunk, text,
      words: [{ text: text.split(" ")[0]!, start: 0, end: 0.5 }],
      accountedUSD: chunk.durationSeconds * 0.005, providerRequestId: `fixture-req-${chunk.index}` };
  } } };
}

// U49's fixture decision adapter (the pattern of tests/study-page): a
// scripted ModelPort whose generation cites the pack's real artifacts —
// the notice verbatim for unit-1, the stitched transcript for unit-2.
function fixtureModel(refs: { raw: ArtifactRef; transcript: ArtifactRef }) {
  const requests: ModelRequest[] = [];
  const ev = (ref: ArtifactRef, anchor: unknown = { kind: "body" }) =>
    ({ artifactId: ref.artifactId, revisionId: ref.revisionId, anchor });
  const model: ModelPort = { async generate(request) {
    requests.push(request);
    const payload = JSON.parse(request.input) as { unitId?: string };
    let out: unknown;
    if (request.task === "study-outline") out = { units: [
      { unitId: "unit-1", header: "실습 제출물 준비", memberArtifactIds: [refs.raw.artifactId],
        expectedSelfTest: 1, expectedCheckpoints: 1 },
      { unitId: "unit-2", header: "큐에서 C가 D보다 앞서는 이유", memberArtifactIds: [refs.transcript.artifactId],
        expectedSelfTest: 1, expectedCheckpoints: 0 } ] };
    else if (request.task === "study-final")
      out = { title: "너비 우선 탐색 복습", overview: "과제의 제출 조건을 확인하고 강의 예제로 큐의 변화를 따라갑니다." };
    else if (payload.unitId === "unit-1") out = {
      cue: "공지에서 제출물의 형식과 마감 시각을 찾아보세요.",
      blocks: [
        { kind: "quote", text: DEADLINE_SENTENCE, locator: "과제 공지 마지막 줄", evidence: ev(refs.raw) },
        { kind: "generated-interpretation", text: "표에 ‘방문한 정점’과 ‘큐에 남은 정점’ 열을 두면 두 기록을 함께 확인할 수 있습니다.",
          locator: "과제 공지 제출 형식", evidence: ev(refs.raw) } ],
      summary: "탐색 순서와 큐의 상태를 정리한 표를 제출합니다.", readCheck: "제출할 표에 필요한 두 기록을 찾았나요?",
      selfTest: [{ question: "방문 순서 외에 무엇을 기록하나요?", answer: EMPHASIS, evidence: ev(refs.raw) }],
      checkpoints: [{ text: "이웃을 알파벳순으로 확인했는지 점검하세요.", evidence: ev(refs.raw) }],
      markers: [
        { kind: "core-sentence", text: CORE, evidence: ev(refs.raw) },
        { kind: "emphasis", text: EMPHASIS, evidence: ev(refs.raw) },
        { kind: "keyword", text: "너비 우선 탐색", evidence: ev(refs.raw) } ] };
    else out = {
      cue: "B에서 D를 발견한 직후 큐의 맨 앞을 확인해 보세요.",
      blocks: [{ kind: "professor-interpretation", text: LECTURE[1], locator: "강의 00:30–01:00",
        evidence: ev(refs.transcript, { kind: "time", startSeconds: 30, endSeconds: 60 }) }],
      summary: "큐에서 먼저 들어간 정점을 먼저 꺼냅니다.", readCheck: "D보다 C를 먼저 꺼내는 이유를 설명할 수 있나요?",
      selfTest: [{ question: "B를 꺼내 D를 넣은 직후 큐의 순서는?", answer: "앞에서부터 C, D입니다.", evidence: ev(refs.transcript) }],
      checkpoints: [],
      markers: [{ kind: "exam-point", text: LECTURE[2], evidence: ev(refs.transcript) }] };
    return { provider: "openai", model: "fixture-model", effort: request.effort,
      text: JSON.stringify(out),
      receipt: { providerRequestId: `fixture-${requests.length}`, inputTokens: 10, outputTokens: 5,
        accountedUSD: 0.001, accounting: "conservative-upper-bound" } };
  } };
  return { model, requests };
}

export async function runDemoReadback(): Promise<DemoReadback> {
  const stages: StageRecord[] = [];
  // One deployment shape for the whole trace: one SQLite behind the
  // audit, the credential vault, the session store, the paid counter,
  // and the progress store; one vault behind every artifact unit.
  const { sql, close } = nodeSqlitePort();
  const audit = new SqliteAudit(sql);
  const dispatch = <I, O>(auth: AuthContext, pluginId: string, action: ActionRegistration<I, O>,
    requestId: string, input: I, resourceRefs: readonly ArtifactRef[] = []) =>
    dispatchAction(auth, { actionId: action.id, pluginId, tenantId: auth.tenantId,
      requestId, resourceRefs, input }, action, audit, () => NOW);
  const objects = new MemoryObjectStore();
  const vault = new VaultStore(objects);
  const workdir = mkdtempSync(join(tmpdir(), "lms-u61-"));
  try {
    // ---- U18: credentials vault -------------------------------------
    const credVault = new CredentialVault(sql, masterKeyFromBase64(KEY, "test-v1"));
    const stored = await dispatch(AUTH, "credentials", credentialStoreAction(credVault),
      "u61-cred-store", { ...CRED, material: MATERIAL });
    assert.deepEqual(stored, { ok: true, value: { ref: CRED } });
    // Readback: at rest there is an envelope of ciphertext fields only.
    const credRow = JSON.stringify(sql.rows("SELECT * FROM credential_secrets")[0]);
    assert.ok(!credRow.includes(MATERIAL.password) && !credRow.includes(MATERIAL.loginId),
      "stored credential row must not contain plaintext");
    stages.push({ unit: "U18", evidence: "exercised",
      note: "real envelope vault over the shared SQLite; synthetic material; no plaintext at rest" });

    // ---- U19: session handles ----------------------------------------
    const nowMs = Date.parse(NOW);
    const sessions = new SessionStore(sql, { ttlMs: 60_000 },
      vaultCredentialBinding(credVault), () => nowMs);
    const SREF = { tenantId: TENANT, userId: USER, service: "canvas" as const };
    const issue = await dispatch(AUTH, "sessions", sessionIssueAction(sessions),
      "u61-sess-issue", { ...SREF, credentialId: CRED.credentialId });
    if (!issue.ok || issue.value.status !== "issued") assert.fail("expected an issued handle");
    const valid = await dispatch(AUTH, "sessions", sessionValidateAction(sessions),
      "u61-sess-validate", { ...SREF, handle: issue.value.handle });
    assert.deepEqual(valid, { ok: true, value: { status: "valid", expiresAt: issue.value.expiresAt } });
    // Readback: the stored record binds the U18 credential and holds
    // only the handle's hash.
    const sessRecord = sessions.storedRecord(SREF)!;
    assert.equal(sessRecord.credentialId, CRED.credentialId);
    const sessRow = JSON.stringify(sql.rows("SELECT * FROM service_sessions")[0]);
    assert.ok(!sessRow.includes(issue.value.handle), "stored row must not contain the handle");
    stages.push({ unit: "U19", evidence: "exercised",
      note: "real session store bound to the U18 credential fingerprint; test-only TTL (the real lifetime is blank in ORIGINALS_FIELDS §9)" });

    // ---- U29: timetable + course binding ------------------------------
    const timetableStore = new TimetableStore(vault, { now: () => NOW, release: "test" });
    const syncInput: TimetableSyncInput = { tenantId: TENANT, userId: USER, syncId: "u61-sync", term: TERM,
      capture: { sourceLocator: "usaint:timetable:synthetic-fixture", records: [
        { courseCode: "SYN-101", title: "자료구조", section: "01", meetings: [
          { dayOfWeek: "mon", periodText: "3-4", room: "R-101" },
          { dayOfWeek: "wed", periodText: "3-4", room: "R-101" } ] },
        { courseCode: "SYN-102", title: "이산수학", section: "01", meetings: [
          { dayOfWeek: "tue", periodText: "1-2", room: "R-202" } ] } ] },
      mappings: [
        { term: TERM, courseCode: "SYN-101", section: "01", service: "canvas", sourceId: "canvas-syn-101" },
        { term: TERM, courseCode: "SYN-102", section: "01", service: "canvas", sourceId: "canvas-syn-102" } ] };
    const sync = await dispatch(AUTH, "timetable-sync", timetableSyncAction(timetableStore),
      "u61-tt-sync", syncInput);
    if (!sync.ok) assert.fail("timetable sync failed");
    assert.deepEqual(sync.value.targets.map(t => t.courseKey), [COURSE, COURSE2]);
    assert.deepEqual(sync.value.unresolved, []);
    const timetableRef = sync.value.timetable;
    const targets = sync.value.targets;
    // Readback through the read action: the stored timetable still opens
    // its original capture verbatim.
    const ttRead = await dispatch(AUTH, "timetable-sync", timetableReadAction(timetableStore),
      "u61-tt-read", { tenantId: TENANT, userId: USER, term: TERM });
    if (!ttRead.ok || ttRead.value.status !== "found") assert.fail("timetable readback missing");
    assert.deepEqual(ttRead.value.timetable.capture.records, syncInput.capture.records);
    stages.push({ unit: "U29", evidence: "exercised",
      note: "real binding rules; both synthetic courses bound by section-exact mappings; fixture source IDs (real Canvas IDs are blank in ORIGINALS_FIELDS §6)" });

    // ---- U30: Canvas inventory over the fetch port --------------------
    const fetch = new FixtureFetch();
    const canvasSource = createCanvasSource(fetch, RULES);
    const collectionStore = new FixtureStore();
    const watch = lmsWatchAction({ source: canvasSource, store: collectionStore,
      now: () => NOW, release: "test",
      limits: { concurrency: 1, perService: { canvas: 1, learningx: 1 }, maxPages: 4 } });
    const target101 = targets.find(t => t.courseKey === COURSE)!;
    const inv = await dispatch(AUTH, "lms-watch", watch, "u61-inv",
      { tenantId: TENANT, roundId: "u61-inv", day: DAY, targetCourses: [target101] });
    if (!inv.ok) assert.fail("inventory round failed");
    assert.equal(inv.value.data.status, "collected");
    assert.equal(inv.value.data.results[0]!.snapshot.paginationComplete, true);
    // Readback from the collection store itself: both items are stored
    // and the stored notice opens its fetched body.
    assert.equal(collectionStore.raw.size, 2);
    const rawByItem = new Map([...collectionStore.raw.values()].map(a => [a.data.itemId, a]));
    const noticeArtifact = rawByItem.get("n1")!;
    const videoArtifact = rawByItem.get("v1")!;
    assert.equal(noticeArtifact.data.body, NOTICE_BODY);
    assert.equal(noticeArtifact.provenance.state, "original");
    const noticeRef = artifactRef(noticeArtifact);
    const videoRef = artifactRef(videoArtifact);
    stages.push({ unit: "U30", evidence: "exercised",
      note: "real Canvas source + real collection engine over a fixture fetch port (live Canvas routes are blank in ORIGINALS_FIELDS §3)" });

    // ---- U31: fan-out + revision diff ----------------------------------
    const fanout = fanoutAction({ source: canvasSource, store: collectionStore,
      now: () => NOW, release: "test",
      policy: { concurrency: 3, perService: { canvas: 3, learningx: 3 }, maxPages: 10 } });
    const fan = await dispatch(AUTH, "lms-watch", fanout, "u61-fanout",
      { tenantId: TENANT, userId: USER, roundId: "u61-r1", day: DAY,
        targetCourses: targets, diffBaselineRoundId: "u61-inv" });
    if (!fan.ok) assert.fail("fan-out round failed");
    const snap = fan.value.snapshot.data;
    // The one collection failure is retained visibly: the round is
    // partial, SYN-102 failed, and it is not smoothed into a success.
    assert.equal(snap.status, "partial");
    const byCourse = new Map(snap.results.map(r => [r.target.courseKey, r]));
    assert.equal(byCourse.get(COURSE)!.status, "collected");
    assert.equal(byCourse.get(COURSE2)!.status, "failed");
    assert.equal(byCourse.get(COURSE2)!.fault, "invalid_output");
    // Diff against the U30 baseline: SYN-101 is an exact no-op re-scan.
    const diff101 = fan.value.diff.courses.find(c => c.courseKey === COURSE)!;
    assert.deepEqual(diff101.added, []);
    assert.deepEqual(diff101.changed, []);
    assert.deepEqual(diff101.removed, []);
    // Readback: the round's snapshot is itself stored, and the failed
    // course committed nothing — the raw store still holds exactly the
    // two SYN-101 items.
    const snapshot = await collectionStore.loadSnapshot(TENANT, "u61-r1");
    assert.ok(snapshot);
    assert.equal(collectionStore.raw.size, 2);
    stages.push({ unit: "U31", evidence: "exercised",
      note: "real bounded fan-out + body-first diff; SYN-102's missing-body failure retained as a failed course in a partial round" });

    // Handoff: the collected RawItem artifacts enter the vault under
    // their collected refs, where the vault-side units read them.
    for (const artifact of [noticeArtifact, videoArtifact]) {
      const ref = artifactRef(artifact);
      await vault.putArtifact(artifact);
      await vault.commitHead(ref, null);
    }

    // ---- U35: video resolution ----------------------------------------
    const resolutionStore = new VideoResolutionStore({ vault, items: vaultItemSource(vault),
      resolver: commonsVideoResolver, now: () => NOW, release: "test" });
    const resolved = await dispatch(AUTH, "media-resolve", resolveVideoAction(resolutionStore),
      "u61-resolve", { tenantId: TENANT, userId: USER, runId: "u61-run", item: videoRef });
    if (!resolved.ok || resolved.value.status === "skipped") assert.fail("video resolution failed");
    assert.equal(resolved.value.detail.status, "resolved");
    assert.equal(resolved.value.detail.contentId, "SYNVID001");
    const resolutionRef = resolved.value.resolution;
    // Readback: the stored resolution is derived from the exact item
    // revision the collection stages stored.
    const storedResolution = await vault.readHead(TENANT, resolutionRef.artifactId);
    assert.deepEqual(storedResolution?.inputRefs, [videoRef]);
    stages.push({ unit: "U35", evidence: "exercised",
      note: "real Commons resolver over the collected item's embed + thumbnail evidence; fixture content ID and tenant path" });

    // ---- U36: download prepare + complete ------------------------------
    const downloads = new MediaDownloadStore({ vault, objects,
      download: { download: async (_url, dest) => { writeFileSync(dest, FIXTURE_BYTES); } },
      probe: { probeFile: async () => ({ status: "ok", durationSeconds: 61.5, formatName: "mov,mp4" }) },
      workdir, now: () => NOW, release: "test" });
    const prepared = await dispatch(AUTH, "media-download", prepareDownloadAction(downloads),
      "u61-prepare", { tenantId: TENANT, userId: USER, runId: "u61-run", resolution: resolutionRef });
    if (!prepared.ok || prepared.value.status !== "prepared") assert.fail("download prepare failed");
    assert.equal(prepared.value.detail.sha256, FIXTURE_SHA);
    // The staged object is exactly the fixture bytes, content-addressed.
    const staged = await objects.get(prepared.value.detail.objectKey);
    assert.deepEqual(staged?.body, FIXTURE_BYTES);
    const completedDl = await dispatch(AUTH, "media-download", completeDownloadAction(downloads),
      "u61-complete", { tenantId: TENANT, userId: USER, runId: "u61-run", prepare: prepared.value.prepare });
    if (!completedDl.ok || completedDl.value.status !== "completed") assert.fail("download complete failed");
    const bundleRef0 = completedDl.value.bundle;
    // Readback: the bundle's input chain names the exact prepare
    // revision, whose own input is the U35 resolution.
    const storedBundle0 = await vault.readRevision(bundleRef0);
    assert.deepEqual(storedBundle0?.inputRefs, [prepared.value.prepare]);
    const storedPrepare = await vault.readRevision(prepared.value.prepare);
    assert.deepEqual(storedPrepare?.inputRefs, [resolutionRef]);
    stages.push({ unit: "U36", evidence: "exercised",
      note: "real two-phase download store over stub download/probe ports (the real curl + ffprobe round-trip runs in U36's own suite)" });

    // ---- U37: audio extraction ------------------------------------------
    const audioStore = new MediaAudioStore({ vault, objects,
      commands: {
        extract: async (_i, out) => { writeFileSync(out, new Uint8Array([1, 2, 3])); return { status: "ok" as const }; },
        extractChunk: async (_i, out) => { writeFileSync(out, new Uint8Array([4, 5])); return { status: "ok" as const }; } },
      probe: { probeAudio: async () =>
        ({ status: "ok" as const, durationSeconds: 61.5, channels: 1, sampleRateHz: 16000, formatName: "mp3" }) },
      workdir, now: () => NOW, release: "test", chunkSeconds: 30 });
    const extracted = await dispatch(AUTH, "media-audio", extractAudioAction(audioStore),
      "u61-extract", { tenantId: TENANT, userId: USER, runId: "u61-run", bundle: bundleRef0 });
    if (!extracted.ok || extracted.value.status !== "extracted") assert.fail("audio extraction failed");
    const bundleRef = extracted.value.bundle;
    // Readback: the advanced bundle head carries three chunks at the
    // policy offsets, each a stored AudioChunk artifact.
    const bundleData = (await vault.readRevision(bundleRef))!.data as MediaBundleData;
    assert.deepEqual(bundleData.audio!.chunks.map(c => [c.startSeconds, c.endSeconds]),
      [[0, 30], [30, 60], [60, 61.5]]);
    for (const chunk of bundleData.audio!.chunks) {
      const storedChunk = await vault.readRevision(chunk.chunk);
      assert.equal(storedChunk?.kind, "AudioChunk");
    }
    stages.push({ unit: "U37", evidence: "exercised",
      note: "real extraction store and chunk policy over stub command/probe ports (the real ffmpeg round-trip runs in U37's own suite)" });

    // ---- U38: STT dispatch — the gate first, the fixture second ---------
    const counter = new SqlitePaidCounter(sql, TENANT, () => DAY, { capUSD: 5 });
    const speech = fixtureSpeech();
    const transcribeInput = { tenantId: TENANT, userId: USER, runId: "u61-run",
      bundle: bundleRef, profile: PROFILE };
    // The form that exists today: no STT provider has been evaluated
    // (that owner decision is open), so with an empty verified set the
    // guarded dispatch must refuse — zero dispatches, zero counter rows.
    const gateStore = new MediaTranscribeStore({ vault,
      speech: guardedSpeechPort(speech.port, counter, []),
      now: () => NOW, release: "test", sleep: async () => {} });
    const refused = await dispatch(AUTH, "media-transcribe", transcribeChunksAction(gateStore),
      "u61-stt-refused", transcribeInput);
    if (!refused.ok) assert.fail("transcribe dispatch failed at the gateway");
    assert.equal(refused.value.status, "speech_provider_required");
    assert.deepEqual(speech.calls, []);
    assert.equal(sql.rows("SELECT * FROM paid_counter WHERE tenant=?", TENANT).length, 0);
    assert.equal(await vault.readHead(TENANT, `chunk-transcript/${COURSE}/v1/0`), null);
    stages.push({ unit: "U38", evidence: "gate-refused",
      note: "live form: no verified STT profile exists, so the guard refused with speech_provider_required — zero dispatches, zero counter rows, no chunk results" });
    // The machinery, fixture form: a fixture profile behind the same
    // real gate and the same real shared counter.
    const fixtureStore = new MediaTranscribeStore({ vault,
      speech: guardedSpeechPort(speech.port, counter, VERIFIED),
      now: () => NOW, release: "test", sleep: async () => {} });
    const transcribed = await dispatch(AUTH, "media-transcribe", transcribeChunksAction(fixtureStore),
      "u61-stt-fixture", transcribeInput);
    if (!transcribed.ok || transcribed.value.status !== "completed")
      assert.fail("fixture transcribe pass did not complete");
    assert.deepEqual(speech.calls, [0, 1, 2]);
    assert.deepEqual(transcribed.value.chunks.map(c => c.status), ["completed", "completed", "completed"]);
    // Readback: the shared counter settled exactly the fixture actuals,
    // and each stored result is revision-linked to its chunk.
    const counterRow = sql.rows("SELECT * FROM paid_counter WHERE tenant=?", TENANT)[0]!;
    assert.ok(Math.abs(Number(counterRow.used) - 61.5 * 0.005) < 1e-9,
      `counter settled ${String(counterRow.used)}`);
    for (const [i, chunk] of bundleData.audio!.chunks.entries()) {
      const resultRef = transcribed.value.chunks[i]!.result!;
      const storedResult = await vault.readRevision(resultRef);
      assert.equal(storedResult?.kind, "ChunkTranscript");
      assert.deepEqual((storedResult!.data as ChunkTranscriptData).chunk, chunk.chunk);
    }
    stages.push({ unit: "U38", evidence: "fixture-only",
      note: "dispatch machinery over a fixture inner port behind the real gate + real shared counter; fixture accounting only — no STT provider evaluated, no real paid call" });

    // ---- U39: transcript stitch ------------------------------------------
    const stitchStore = new MediaStitchStore({ vault, now: () => NOW, release: "test" });
    const stitched = await dispatch(AUTH, "media-stitch", stitchTranscriptAction(stitchStore),
      "u61-stitch", { tenantId: TENANT, userId: USER, runId: "u61-run", bundle: bundleRef });
    if (!stitched.ok || stitched.value.status === "refused") assert.fail("stitch refused");
    assert.equal(stitched.value.status, "complete");
    const transcriptRef = stitched.value.transcript;
    // Verbatim join in chunk order, no gaps, usage summed (F3-R6).
    assert.equal(stitched.value.detail.text, LECTURE.join("\n\n"));
    assert.deepEqual(stitched.value.detail.gaps, []);
    // Readback: the stored transcript consumes the exact bundle revision
    // and the three chunk-result revisions U38 stored, and the week
    // scope survived the whole media chain (the U49 pack depends on it).
    const storedTranscript = await vault.readRevision(transcriptRef);
    assert.deepEqual(storedTranscript?.inputRefs,
      [bundleRef, ...transcribed.value.chunks.map(c => c.result!)]);
    assert.equal(storedTranscript?.weekKey, WEEK);
    stages.push({ unit: "U39", evidence: "exercised",
      note: "real stitch over the chunk results U38's fixture pass stored; verbatim join, no fabricated text" });

    // ---- U43: notice/date candidate extraction ----------------------------
    const digestStore = new NoticeDigestStore({ vault, now: () => NOW, release: "test" });
    const digested = await dispatch(AUTH, "notice-digest", noticeDigestAction(digestStore),
      "u61-digest", { tenantId: TENANT, userId: USER, runId: "u61-run", source: noticeRef });
    if (!digested.ok || digested.value.status === "refused") assert.fail("digest refused");
    assert.equal(digested.value.detail.candidates.length, 1);
    const candidate = digested.value.detail.candidates[0]!;
    assert.equal(candidate.status, "resolved");
    assert.equal(candidate.date, "2026-12-07");
    assert.equal(candidate.time, "23:59");
    // The candidate's span slices back to its own text in the body the
    // collection stages actually stored.
    assert.equal(NOTICE_BODY.slice(candidate.span.start, candidate.span.end), candidate.text);
    const digestRef = digested.value.digest;
    const storedDigest = await vault.readRevision(digestRef);
    assert.deepEqual(storedDigest?.inputRefs, [noticeRef]);
    stages.push({ unit: "U43", evidence: "exercised",
      note: "real deterministic extraction over the collected notice body (titles never scanned); the transcript-source form is covered by U43's own suite" });

    // ---- U44: calendar apply ----------------------------------------------
    const calendarStore = new CalendarStore({ vault, now: () => NOW, release: "test" });
    const applyInput = { tenantId: TENANT, userId: USER, runId: "u61-run",
      digest: digestRef, timetable: timetableRef };
    const applied = await dispatch(AUTH, "calendar-apply", calendarApplyAction(calendarStore),
      "u61-apply", applyInput);
    if (!applied.ok || applied.value.status === "refused") assert.fail("calendar apply refused");
    assert.equal(applied.value.changes.length, 1);
    assert.equal(applied.value.changes[0]!.change, "created");
    const eventRef = applied.value.changes[0]!.event;
    // Readback through the read action: the event's source chain reaches
    // the collected notice, and its occurrence is the exact Monday
    // meeting of the U29 timetable.
    const readEvent = await dispatch(AUTH, "calendar-apply", calendarReadAction(calendarStore),
      "u61-event-read", { tenantId: TENANT, userId: USER, event: eventRef });
    if (!readEvent.ok || readEvent.value.status === "absent") assert.fail("event readback missing");
    const event: CalendarEventData = readEvent.value.detail;
    assert.equal(event.status, "confirmed");
    assert.deepEqual(event.source, noticeRef);
    assert.deepEqual(event.digest, digestRef);
    assert.deepEqual(event.occurrence, { courseKey: COURSE, date: "2026-12-07", dayOfWeek: "mon",
      meetings: [{ periodText: "3-4", room: "R-101" }] });
    // Idempotent rerun: re-applying the same digest changes nothing and
    // the tenant still holds exactly one event.
    const reapplied = await dispatch(AUTH, "calendar-apply", calendarApplyAction(calendarStore),
      "u61-apply-rerun", applyInput);
    if (!reapplied.ok || reapplied.value.status === "refused") assert.fail("calendar re-apply refused");
    assert.deepEqual(reapplied.value.changes.map(c => c.change), ["unchanged"]);
    const eventHeads = (await vault.listHeads(TENANT))
      .filter(r => r.artifactId.startsWith("calendar-events/"));
    assert.equal(eventHeads.length, 1);
    // The timetable was evidence only: its head never advanced.
    assert.equal((await vault.readHeadEntry(TENANT, timetableRef.artifactId))?.sequence, 0);
    stages.push({ unit: "U44", evidence: "exercised",
      note: "real calendar store; event source chain reaches the collected notice; re-apply is an unchanged no-op; timetable untouched" });

    // ---- U49: study-page draft over the stored pack ------------------------
    const listData: ProfessorListData = { coreSentences: [CORE], emphasizedPhrases: [EMPHASIS] };
    const listHash = await hashValue(listData);
    const listRef: ArtifactRef = { tenantId: TENANT,
      artifactId: `professor-list/${COURSE}/${WEEK}`, revisionId: listHash };
    await vault.putArtifact({ schemaVersion: "1", ...listRef, kind: "ProfessorList",
      courseKey: COURSE, weekKey: WEEK, observedAt: NOW, contentHash: listHash,
      provenance: { state: "original", sourceLocator: "course:professor-list" }, state: "complete",
      producer: { pluginId: "fixture", version: "0.1.0", runId: "u61-run", release: "test" },
      inputRefs: [], evidenceRefs: [], data: listData });
    await vault.commitHead(listRef, null);
    const pack: BuildStudyPageInput = { tenantId: TENANT, userId: USER, runId: "u61-run",
      courseKey: COURSE, weekKey: WEEK, members: [noticeRef, transcriptRef, listRef] };
    const scripted = fixtureModel({ raw: noticeRef, transcript: transcriptRef });
    const buildStore = new StudyPageBuildStore({ vault, model: scripted.model,
      now: () => NOW, release: "test" });
    const built = await dispatch(AUTH, "study-page-builder", buildStudyPageAction(buildStore),
      "u61-build", pack, pack.members);
    if (!built.ok || built.value.status !== "draft") assert.fail("study draft did not build clean");
    const draftRef = built.value.draft;
    assert.deepEqual(built.value.detail.integrity.violations, []);
    assert.deepEqual(built.value.detail.integrity.chunks, { expected: 2, actual: 2 });
    // Readback: the stored draft's pack is exactly the artifacts the
    // earlier stages stored — the collected notice revision, the
    // stitched transcript revision, the professor list — nothing else.
    const storedDraft = await vault.readRevision(draftRef);
    assert.equal(storedDraft?.state, "draft");
    assert.deepEqual(storedDraft?.inputRefs, pack.members);
    assert.deepEqual((storedDraft!.data as { sourceMap: readonly ArtifactRef[] }).sourceMap, pack.members);
    stages.push({ unit: "U49", evidence: "fixture-only",
      note: "real builder + deterministic integrity over the real stored pack; generation is the fixture ModelPort of U49's own tests — zero real paid calls" });

    // ---- U51: approved publication + read progress --------------------------
    const progress = new PageProgressStore(sql);
    const publishStore = new StudyPublishStore({ vault, progress, now: () => NOW, release: "test" });
    const published = await dispatch(AUTH, "study-page-publish", publishStudyPageAction(publishStore),
      "u61-publish", { tenantId: TENANT, userId: USER, runId: "u61-run", draft: draftRef, approver: USER });
    if (!published.ok || published.value.status !== "published") assert.fail("publication failed");
    const publicationRef = published.value.publication;
    assert.equal(published.value.detail.rendering.status, "verified");
    assert.deepEqual(published.value.detail.units, [{ unitId: "unit-1" }, { unitId: "unit-2" }]);
    // Readback: the publication stands on the approver's confirmation
    // and on the exact U49 draft revision.
    const storedPub = await vault.readRevision(publicationRef);
    assert.deepEqual(storedPub?.inputRefs, [draftRef]);
    assert.deepEqual(storedPub?.provenance, { state: "user-confirmed", userId: USER, confirmedAt: NOW });
    const marked = await dispatch(AUTH, "study-page-publish", markStudyUnitReadAction(publishStore),
      "u61-mark", { tenantId: TENANT, userId: USER, runId: "u61-run",
        publication: publicationRef, unitId: "unit-1" });
    if (!marked.ok || marked.value.status !== "marked") assert.fail("read mark failed");
    assert.equal(marked.value.progress.fraction, 0.5);
    // Reload readback: a fresh read through the action, and the fraction
    // recomputed straight from the stored mark rows over the stored
    // publication's unit list — the two must agree.
    const prog = await dispatch(AUTH, "study-page-publish", readStudyProgressAction(publishStore),
      "u61-progress", { tenantId: TENANT, userId: USER, publication: publicationRef });
    if (!prog.ok || prog.value.status !== "found") assert.fail("progress readback missing");
    const markRows = sql.rows(
      "SELECT unit_id FROM page_progress WHERE tenant=? AND user_id=? AND publication_artifact=? AND publication_revision=?",
      TENANT, USER, publicationRef.artifactId, publicationRef.revisionId);
    assert.equal(markRows.length, 1);
    const totalUnits = (storedPub!.data as { units: readonly unknown[] }).units.length;
    assert.equal(prog.value.progress.fraction, markRows.length / totalUnits);
    assert.deepEqual(prog.value.progress, marked.value.progress);
    stages.push({ unit: "U51", evidence: "exercised",
      note: "real publish gate + server progress store; fraction recomputed from the stored mark rows agrees with the read action" });

    // ---- One cross-tenant rejection, recorded ------------------------------
    const intruder: AuthContext = { tenantId: "tenant-b", userId: "user-b",
      enabledCapabilities: ["read-source", "write-internal"] };
    const denied = await dispatch(intruder, "credentials", credentialGetAction(credVault),
      "u61-x-tenant", { ...CRED });
    assert.equal(denied.ok, false);
    const deniedRows = sql.rows("SELECT outcome FROM action_audit WHERE request_id = 'u61-x-tenant'");
    assert.equal(deniedRows[0]?.outcome, "denied");
    // Audit hygiene across the whole trace: no secret material anywhere.
    const auditJson = JSON.stringify(sql.rows("SELECT result_json FROM action_audit"));
    assert.ok(!auditJson.includes(MATERIAL.password), "audit must not contain credential material");

    // ---- The stage table is the record --------------------------------------
    // No report-artifact form is specified for U61 in the design
    // documents, so this table — asserted complete, in demo-path order —
    // is the readback record. No stage claims live evidence.
    assert.deepEqual(stages.map(s => `${s.unit}:${s.evidence}`), [
      "U18:exercised", "U19:exercised", "U29:exercised", "U30:exercised", "U31:exercised",
      "U35:exercised", "U36:exercised", "U37:exercised", "U38:gate-refused", "U38:fixture-only",
      "U39:exercised", "U43:exercised", "U44:exercised", "U49:fixture-only", "U51:exercised",
    ]);
    assert.ok(stages.every(s => !/live/i.test(s.evidence)),
      "no stage may claim live evidence from a synthetic trace");
    const courses = ttRead.value.timetable.courses;
    const transcript = stitched.value.detail;
    const draft = built.value.detail;
    assert.deepEqual(storedTranscript?.data, transcript);
    assert.deepEqual(storedDraft?.data, draft);
    assert.deepEqual(published.value.detail.units.map(u => u.unitId), draft.units.map(u => u.unitId));
    const { units, totalUnits: publishedUnits, fraction } = prog.value.progress;
    return {
      schemaVersion: 1,
      source: "u61-synthetic",
      access: {
        credentialStored: stored.ok && stored.value.ref.credentialId === CRED.credentialId,
        sessionValid: valid.ok && valid.value.status === "valid",
      },
      collection: {
        status: snapshot.data.status,
        courses: snapshot.data.results.map(result => {
          const course = courses.find(course => course.courseKey === result.target.courseKey);
          assert.ok(course);
          return {
            code: course.courseCode, title: course.title, status: result.status, fault: result.fault ?? null,
            meetings: course.meetings.map(({ dayOfWeek, periodText, room }) => ({ dayOfWeek, periodText, room })),
          };
        }),
      },
      notice: { title: noticeArtifact.data.title, body: noticeArtifact.data.body },
      transcript: {
        status: transcript.status, text: transcript.text,
        segments: transcript.segments.map(({ startSeconds, endSeconds, text }) => ({ startSeconds, endSeconds, text })),
      },
      event: { status: event.status, date: event.date, time: event.time, quote: event.candidate.text },
      study: {
        status: published.value.status, title: draft.title,
        units: draft.units.map(unit => ({
          id: unit.unitId, title: unit.header, blocks: unit.body.map(({ kind, text }) => ({ kind, text })),
        })),
      },
      progress: { readUnitIds: units.filter(unit => unit.read).map(unit => unit.unitId), totalUnits: publishedUnits, fraction },
    };
  } finally {
    close();
    rmdirSync(workdir);
  }
}
