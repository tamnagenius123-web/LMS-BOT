import assert from "node:assert/strict";
import test from "node:test";
import { createLiveSource } from "../apps/web/src/live/source.js";
import type { StudentConnectionView } from "../apps/web/src/core/types.js";
import type { DraftPage } from "../apps/web/src/live/study-drafts.js";

const connection: StudentConnectionView = { state: "connected", loginId: "synthetic", credential: "sealed",
  verification: { status: "verified", reason: null }, collection: { status: "not_started", reason: null }, updatedAt: null };
const pin = { artifactId: "study-page/test/1", revisionId: "r1" };
const row: DraftPage["drafts"][number] = { draft: pin, title: "Synthetic", overview: "", courseKey: "test", weekKey: "1",
  state: "draft", observedAt: "2026-09-01T00:00:00Z", publication: null, units: [], violations: [] };
const page = (drafts: DraftPage["drafts"]) => Response.json({ drafts, cursor: null });
const controller = (fetcher: typeof fetch) => createLiveSource({} as HTMLElement, async () => ({ kind: "view", view: connection }), undefined, undefined, fetcher);

test("an account change discards a pending list and prevents a stale confirm", async () => {
  let reply!: (response: Response) => void;
  const source = controller(() => new Promise(resolve => { reply = resolve; }));
  const loaded = source.load();
  await Promise.resolve();
  source.account("changing");
  reply(page([row]));
  await loaded;
  assert.equal(source.snapshot().studyDrafts, undefined);
  assert.equal(await source.confirmStudy!(pin), false);
});

test("the published pin must appear on the same reviewed draft revision on readback", async () => {
  const publication = { artifactId: "study-pub/test/1", revisionId: "p1" };
  const replies = [page([row]), Response.json({ publication }), page([{ ...row, publication, draft: { ...pin, revisionId: "r2" } }])];
  const source = controller(async () => replies.shift()!);
  await source.load();
  assert.equal(await source.confirmStudy!(pin), false);
  assert.equal(source.snapshot().studyDrafts?.drafts[0]?.draft.revisionId, "r2");
  assert.equal(replies.length, 0);
});

test("forbidden overview clears visible drafts and disables manual reload", async () => {
  let calls = 0;
  const source = controller(async () => { calls++; return page([row]); });
  await source.load();
  source.overview({ status: "forbidden" });
  assert.equal(source.snapshot().studyDrafts, undefined);
  await source.pageStudy!();
  assert.equal(await source.confirmStudy!(pin), false);
  assert.equal(calls, 1);
});

// U51.1: the whole study unit, each block traced to its 원문.
import { readDraftPage, readStudySource, studyBlockLabel, studyExcerpt, type StudyAnchor } from "../apps/web/src/live/study-drafts.js";

const ev = (anchor: StudyAnchor) => ({ artifactId: "raw/notice-1", revisionId: "n1", anchor });
const unitRow = { ...row, units: [{ unitId: "u1", header: "1단원", cue: "오늘 볼 것", summary: "요약", readCheck: "읽었나요?",
  body: [{ kind: "quote", text: "기말은 12월", evidence: ev({ kind: "span", start: 3, end: 10 }) },
    { kind: "generated-interpretation", text: "해설", evidence: ev({ kind: "body" }) }],
  selfTest: [{ question: "언제?", answer: "12월", evidence: ev({ kind: "body" }) }],
  checkpoints: [{ text: "날짜 확인", evidence: ev({ kind: "page", page: 4 }) }] }] };

test("the draft page keeps the whole unit and every block's evidence", async () => {
  const page = await readDraftPage(async () => Response.json({ drafts: [unitRow], cursor: null }));
  const unit = page!.drafts[0]!.units[0]!;
  assert.equal(unit.cue, "오늘 볼 것");
  assert.equal(unit.readCheck, "읽었나요?");
  assert.deepEqual(unit.body[0]!.evidence, ev({ kind: "span", start: 3, end: 10 }));
  assert.deepEqual(unit.checkpoints[0]!.evidence?.anchor, { kind: "page", page: 4 });
});

test("a block's 원문 is read by its draft and evidence pins only, and an unreadable one is said", async () => {
  let sent: Record<string, unknown> = {};
  const source = { kind: "notice", title: "기말 공지", text: "공지: 기말은 12월 셋째 주", observedAt: "2026-09-01T00:00:00Z", segments: [] };
  const shown = await readStudySource(async (_u, init) => { sent = JSON.parse(String(init!.body)); return Response.json(source); },
    pin, ev({ kind: "span", start: 3, end: 10 }));
  assert.deepEqual(shown, source);
  assert.equal(sent.action, "source");
  assert.deepEqual(sent.draft, pin);
  assert.deepEqual(sent.evidence, { artifactId: "raw/notice-1", revisionId: "n1" }, "the anchor stays in the page");
  assert.equal(await readStudySource(async () => new Response(null, { status: 404 }), pin, ev({ kind: "body" })), null);
  assert.equal(await readStudySource(async () => new Response(null, { status: 401 }), pin, ev({ kind: "body" })), "session_expired");
});

test("labels say who said it; a block without evidence is generated and never a quote", () => {
  assert.equal(studyBlockLabel({ kind: "quote", evidence: ev({ kind: "body" }) }), "인용 · 교수 발언 그대로");
  assert.equal(studyBlockLabel({ kind: "professor-interpretation", evidence: ev({ kind: "body" }) }), "교수 해석 · 원문 그대로");
  assert.equal(studyBlockLabel({ kind: "generated-interpretation", evidence: ev({ kind: "body" }) }), "생성된 해설");
  assert.equal(studyBlockLabel({ kind: "body", evidence: ev({ kind: "body" }) }), "본문 정리");
  assert.equal(studyBlockLabel({ kind: "quote", evidence: null }), "생성된 해설 · 근거 없음");
});

test("the excerpt marks the cited span, lists the cited transcript time, and names a page", () => {
  const source = { kind: "notice", title: "t", text: "공지: 기말은 12월 셋째 주", observedAt: "2026-09-01T00:00:00Z", segments: [] };
  assert.deepEqual(studyExcerpt(source, { kind: "span", start: 4, end: 11 }), { before: "공지: ", mark: "기말은 12월", after: " 셋째 주" });
  const talk = { ...source, kind: "transcript", segments: [{ startSeconds: 0, endSeconds: 5, text: "안녕" },
    { startSeconds: 60, endSeconds: 75, text: "시험 범위는 3장" }] };
  assert.deepEqual(studyExcerpt(talk, { kind: "time", startSeconds: 62, endSeconds: 70 }), { before: "01:00–01:15 ", mark: "시험 범위는 3장", after: "" });
  assert.deepEqual(studyExcerpt(source, { kind: "body" }), { before: "", mark: "", after: "공지: 기말은 12월 셋째 주" });
  assert.equal(studyExcerpt(null, { kind: "page", page: 4 }), null);
});

test("U59: an HTML original reads as text in the 원문 excerpt, with the span judged on the stored text marking the same words", () => {
  const text = "<p>공지:</p><p>다음 주 <b>화요일</b> 수업은 휴강입니다 &amp; 보강은 추후.</p><script>steal()</script>";
  const source = { kind: "notice", title: "t", text, observedAt: "2026-09-01T00:00:00Z", segments: [] };
  const start = text.indexOf("휴강");
  assert.deepEqual(studyExcerpt(source, { kind: "span", start, end: start + 2 }),
    { before: "공지:\n\n다음 주 화요일 수업은 ", mark: "휴강", after: "입니다 & 보강은 추후." });
  assert.deepEqual(studyExcerpt(source, { kind: "body" }), { before: "", mark: "", after: "공지:\n\n다음 주 화요일 수업은 휴강입니다 & 보강은 추후." });
  const tag = text.indexOf("<b>");
  assert.deepEqual(studyExcerpt(source, { kind: "span", start: tag, end: tag + 3 })?.mark, "", "a span of markup alone marks nothing");
});

// U51.2: F5-R4 markers, one meaning per kind, never by colour alone.
import { studyMarkerLabel } from "../apps/web/src/live/study-drafts.js";

test("markers survive the page read with their evidence, and each kind has one short Korean label", async () => {
  const marked = { ...unitRow, units: [{ ...unitRow.units[0]!, markers: [{ kind: "keyword", text: "기말", evidence: ev({ kind: "body" }) }] }] };
  const page = await readDraftPage(async () => Response.json({ drafts: [marked], cursor: null }));
  assert.deepEqual(page!.drafts[0]!.units[0]!.markers, [{ kind: "keyword", text: "기말", evidence: ev({ kind: "body" }) }]);
  assert.deepEqual(["core-sentence", "memorization", "evidence", "emphasis", "keyword", "exam-point"].map(k => studyMarkerLabel(k as never)),
    ["핵심 문장", "암기 어휘", "근거·예시", "교수 강조", "대표 키워드", "시험 포인트"]);
  const older = await readDraftPage(async () => Response.json({ drafts: [unitRow], cursor: null }));
  assert.deepEqual(older!.drafts[0]!.units[0]!.markers, [], "a draft without markers reads as none");
});
