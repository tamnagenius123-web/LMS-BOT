import assert from "node:assert/strict";
import test from "node:test";
import { mountAssignmentDraft, type SavedAssignmentNote } from "../apps/web/src/live/assignment-draft.js";

class Node extends EventTarget {
  children: Node[] = [];
  parent: Node | null = null;
  disabled = false; hidden = false; textContent = ""; style: Record<string, string> = {};
  constructor(readonly ownerDocument: Doc, readonly tag: string) { super(); }
  append(...nodes: Node[]) { for (const n of nodes) { n.parent = this; this.children.push(n); } }
  replaceChildren(...nodes: Node[]) { this.children = []; this.append(...nodes); }
  remove() { if (this.parent) this.parent.children = this.parent.children.filter(n => n !== this); }
  setAttribute() {}
  closest(tag: string): Node | null { return this.tag === tag ? this : this.parent?.closest(tag) ?? null; }
  find(text: string): Node | undefined { return this.textContent === text ? this : this.children.map(n => n.find(text)).find(Boolean); }
}
class Doc extends EventTarget {
  hidden = false;
  createElement(tag: string) { return new Node(this, tag); }
}
const tick = () => new Promise<void>(r => setImmediate(r));
const pin = { artifactId: "raw/task", revisionId: "r1" }, courseId = "course-a", body = "📚 이 자료를 비교하세요.";
const draftHash = "a".repeat(64), draft = { artifactId: "assignment-draft/" + draftHash, revisionId: "b".repeat(64) };
const quote = { sourceRef: pin, start: 3, end: 7, text: body.slice(3, 7) };
const answer = { draftHash, draft, title: "과제 초안", body: "<img>과제 본문", evidence: [quote] };
const note = { courseId, noteId: "c".repeat(64), revisionId: "d".repeat(64), title: answer.title, body: answer.body };
function fixture(original = body) {
  const doc = new Doc(), dialog = doc.createElement("dialog");
  const calls: { path: string; data: Record<string, unknown>; resolve: (r: Response) => void }[] = [];
  let opened: SavedAssignmentNote | null = null, current = true;
  const mount = () => mountAssignmentDraft(dialog as unknown as HTMLElement, { courseKey: courseId, ...pin }, original, () => current,
    ref => { opened = ref; }, (path, init) => new Promise(resolve => calls.push({ path: String(path), data: JSON.parse(String(init?.body)), resolve })),
    () => tick());
  const dispose = mount();
  const click = (text: string) => { const button = dialog.find(text); assert.ok(button && !button.hidden && !button.disabled);
    button.dispatchEvent(new Event("click")); };
  return { dialog, doc, calls, mount, dispose, click, change: () => { current = false; }, opened: () => opened };
}
const generate = "과제 원문을 내 모델에 보내 초안 만들기", save = "내 강의 노트로 저장", open = "저장한 강의 노트 열기";

test("paid generation and saving need separate clicks; only an exact confirmed note reference opens", async () => {
  const f = fixture(); assert.equal(f.calls.length, 0);
  f.click(generate); assert.equal(f.calls.length, 1);
  assert.equal(f.calls[0]!.path, "/api/student/assignment-drafts"); assert.deepEqual(f.calls[0]!.data.assignment, pin);
  f.calls[0]!.resolve(Response.json(answer)); await tick();
  assert.ok(f.dialog.find(answer.body)); assert.ok(f.dialog.find(quote.text)); assert.equal(f.calls.length, 1);
  f.click(save); const confirm = f.calls[1]!;
  assert.equal(confirm.path, "/api/student/assignment-drafts/confirm");
  assert.deepEqual(confirm.data, { courseId, assignment: pin, requestId: confirm.data.requestId, draftHash, draft });
  confirm.resolve(new Response(null, { status: 503 })); await tick(); f.click(save);
  assert.deepEqual(f.calls[2]!.data, confirm.data);
  f.calls[2]!.resolve(Response.json({ note })); await tick(); assert.equal(f.opened(), null);
  f.click(open); assert.deepEqual(f.opened(), { courseId, noteId: note.noteId, revisionId: note.revisionId });
});

test("U59: a span cited from an HTML assignment body is quoted as the words the student reads", async () => {
  const html = "<p>📚 이 <b>자료를</b> 비교하세요.</p><script>steal()</script>", raw = "<b>자료를</b>";
  const span = { sourceRef: pin, start: html.indexOf(raw), end: html.indexOf(raw) + raw.length, text: raw };
  const f = fixture(html); f.click(generate);
  f.calls[0]!.resolve(Response.json({ ...answer, evidence: [span] })); await tick();
  assert.ok(f.dialog.find("자료를"), "the cited words, without markup");
  assert.equal(f.dialog.find(raw), undefined);
});

test("foreign source, mismatched content, split surrogate and invalid draft pin never expose a preview or enable saving", async () => {
  for (const invalid of [
    { ...answer, evidence: [{ ...quote, sourceRef: { ...pin, revisionId: "other" } }] },
    { ...answer, evidence: [{ ...quote, text: "other" }] },
    { ...answer, evidence: [{ ...quote, start: 0, end: 1, text: body.slice(0, 1) }] },
    { ...answer, draft: { ...draft, artifactId: "foreign" } },
  ]) {
    const f = fixture(); f.click(generate); f.calls[0]!.resolve(Response.json(invalid)); await tick();
    assert.equal(f.dialog.find(answer.body), undefined); assert.equal(f.dialog.find(save)?.hidden, true);
  }
});

// DP04.33: a save conflict (409) means the note this draft makes was saved before (another tab or device) and edited
// elsewhere since; the gateway refused to write over it. The draft stays, the conflict is named, and the same save, which
// would conflict again, is not offered. A note for another course never gets an open control.
test("a conflicting save keeps the draft, names the change made elsewhere and offers no repeat; a different note never opens", async () => {
  const f = fixture(); f.click(generate); f.calls[0]!.resolve(Response.json(answer)); await tick();
  f.click(save); f.calls[1]!.resolve(new Response(JSON.stringify({ code: "revision_conflict" }), { status: 409 })); await tick();
  assert.ok(f.dialog.find(answer.body), "the draft stays on screen");
  const named = (n: { textContent: string; children: typeof f.dialog.children }): boolean =>
    n.textContent.includes("다른 곳에서 바뀌었어요") || n.children.some(named);
  assert.ok(named(f.dialog), "the conflict is named");
  assert.equal(f.dialog.find(save)?.disabled, true, "the same save is not offered again");
  assert.notEqual(f.dialog.find(open)?.hidden, false); assert.equal(f.opened(), null);
  const g = fixture(); g.click(generate); g.calls[0]!.resolve(Response.json(answer)); await tick();
  g.click(save); g.calls[1]!.resolve(Response.json({ note: { ...note, courseId: "another" } })); await tick();
  assert.notEqual(g.dialog.find(open)?.hidden, false); assert.equal(g.opened(), null);
});

test("an ambiguous request reuses its paid admission on reopening; a hidden tab keeps a late reply, closing and stale epochs suppress it", async () => {
  const f = fixture(); f.click(generate);
  f.calls[0]!.resolve(new Response(null, { status: 503 })); await tick();
  f.dialog.dispatchEvent(new Event("close")); f.mount(); f.click(generate);
  assert.equal(f.calls[0]!.data.requestId, f.calls[1]!.data.requestId);
  // U110: hiding the tab (the student checks the LMS original) keeps the draft; 원문 보기 masks it until the account is
  // confirmed, and closing the dialog still withdraws it
  f.doc.hidden = true; f.doc.dispatchEvent(new Event("visibilitychange"));
  f.calls[1]!.resolve(Response.json(answer)); await tick();
  assert.ok(f.dialog.find(answer.body), "a reply landing while the tab is hidden is kept");
  f.doc.hidden = false; f.dialog.dispatchEvent(new Event("close"));
  assert.equal(f.dialog.children.length, 0);
  f.mount(); f.click(generate); f.change();
  f.calls[2]!.resolve(Response.json(answer)); await tick();
  assert.equal(f.dialog.find(answer.body), undefined);
});

// ---------- DP04.5 (#1037): the refinement (PD01, POST /refine) after a first draft ----------
const refine = "이 초안을 내 모델에 한 번 더 보내 다듬기", saveRefined = "다듬은 초안을 내 강의 노트로 저장";
const refinedHash = "e".repeat(64), refinedPin = { artifactId: "assignment-draft/" + refinedHash, revisionId: "f".repeat(64) };
const refined = { draftHash: refinedHash, draft: refinedPin, title: "과제 초안", body: "다듬은 과제 본문", evidence: [quote] };
const delivery = { firstDraft: { revisionId: draftHash, kind: "first-usable-draft", bodyHash: draftHash },
  latest: { revisionId: refinedHash, kind: "refinement", bodyHash: refinedHash }, accepted: false,
  failedGates: ["formula-correctness", "notation", "assignment-requirements", "human-approval"] };
async function withFirstDraft() {
  const f = fixture(); f.click(generate); f.calls[0]!.resolve(Response.json(answer)); await tick(); return f;
}

test("refinement is its own paid click after a first draft; the first draft stays and both cite the original", async () => {
  const f = fixture();
  assert.equal(f.dialog.find(refine)?.hidden ?? true, true, "nothing to refine before a first draft");
  f.click(generate); f.calls[0]!.resolve(Response.json(answer)); await tick();
  assert.equal(f.calls.length, 1, "a first draft never refines by itself");
  f.click(refine);
  const call = f.calls[1]!;
  assert.equal(call.path, "/api/student/assignment-drafts/refine");
  assert.deepEqual(call.data, { courseId, assignment: pin, requestId: call.data.requestId, draftHash });
  call.resolve(Response.json({ first: answer, refined, delivery })); await tick();
  assert.ok(f.dialog.find(answer.body), "the first draft stays readable");
  assert.ok(f.dialog.find(refined.body));
  assert.ok(f.dialog.find("다듬은 초안 · 검토 전 · 제출은 직접 해요"), "the refinement is marked as a draft the student reviews and submits");
  assert.equal(f.dialog.find("제출"), undefined);
  f.click(saveRefined);
  assert.equal(f.calls[2]!.path, "/api/student/assignment-drafts/confirm");
  assert.deepEqual(f.calls[2]!.data, { courseId, assignment: pin, requestId: f.calls[2]!.data.requestId,
    draftHash: refinedHash, draft: refinedPin, refines: draftHash });
  f.calls[2]!.resolve(Response.json({ note: { ...note, title: refined.title, body: refined.body } })); await tick();
  f.click(open); assert.deepEqual(f.opened(), { courseId, noteId: note.noteId, revisionId: note.revisionId });
});

test("an unavailable refinement says so honestly, keeps the first draft and its save, and retries with the same request", async () => {
  const f = await withFirstDraft();
  f.click(refine); f.calls[1]!.resolve(new Response(JSON.stringify({ code: "draft_unavailable" }), { status: 503 })); await tick();
  assert.ok(f.dialog.find("초안을 다듬을 수 없어요. 모델 연결과 사용 한도를 확인한 뒤 같은 요청으로 다시 시도해 주세요."));
  assert.ok(f.dialog.find(answer.body)); assert.equal(f.dialog.find(save)?.hidden, false);
  f.click(refine); assert.equal(f.calls[2]!.data.requestId, f.calls[1]!.data.requestId);
});

// DP04.9: a refine conflict (409: the same refine request already answered differently) cannot be retried with the same
// request, but nothing about the first draft changed, so the first draft and its save stay and the copy says so.
test("a conflicting refinement keeps the first draft and its save, says it cannot continue, and offers no retry", async () => {
  const f = await withFirstDraft();
  f.click(refine); f.calls[1]!.resolve(new Response(JSON.stringify({ code: "request_conflict", detail: "LEAK-SENTINEL" }), { status: 409 })); await tick();
  assert.ok(f.dialog.find(answer.body), "the first draft stays"); assert.equal(f.dialog.find(save)?.hidden, false);
  assert.ok(f.dialog.find("이 초안은 더 다듬을 수 없어요. 첫 초안은 그대로 있고 저장할 수 있어요."));
  assert.equal(f.dialog.find(refine)?.hidden ?? true, true, "a retry with the same request would conflict again");
  assert.equal(f.dialog.find("LEAK-SENTINEL"), undefined);
});

test("a refinement that cites outside the original, names another first draft or claims acceptance is never shown", async () => {
  for (const reply of [
    { first: answer, refined: { ...refined, evidence: [{ ...quote, text: "other" }] }, delivery },
    { first: { ...answer, draftHash: "9".repeat(64) }, refined, delivery },
    { first: answer, refined: { ...refined, draft: { ...refinedPin, artifactId: "foreign" } }, delivery },
    { first: answer, refined, delivery: { ...delivery, accepted: true, failedGates: [] } },
  ]) {
    const f = await withFirstDraft(); f.click(refine); f.calls[1]!.resolve(Response.json(reply)); await tick();
    assert.equal(f.dialog.find(refined.body), undefined); assert.equal(f.dialog.find(saveRefined)?.hidden ?? true, true);
    assert.ok(f.dialog.find(answer.body), "the first draft stays");
  }
});

// ---------- DP04.5 (TF02 hand-off): rating a draft's run; hidden without a runId ----------
const UP = "도움이 됐어요", DOWN = "아쉬워요", SEND = "평가 보내기";
const RUN_1 = "run-first-0001", RUN_2 = "run-refined-0002";
const feedbackCalls = (f: ReturnType<typeof fixture>) => f.calls.filter(c => c.path === "/api/student/feedback");

test("a draft without a runId offers no rating (it would be refused)", async () => {
  const f = await withFirstDraft();
  assert.equal(f.dialog.find(UP), undefined); assert.equal(f.dialog.find(DOWN), undefined);
});

test("도움이 됐어요 rates the first draft's run once, for an assignment; a retry reuses the request", async () => {
  const f = fixture(); f.click(generate); f.calls[0]!.resolve(Response.json({ ...answer, runId: RUN_1 })); await tick();
  f.click(UP);
  const [call] = feedbackCalls(f);
  assert.deepEqual(call!.data, { kind: "rate", submission: { requestId: (call!.data.submission as { requestId: string }).requestId, runId: RUN_1,
    rating: "up", reasons: [], freeText: null, purposeContext: "assignment", inputFormat: "none" } });
  call!.resolve(new Response(null, { status: 503 })); await tick();
  assert.ok(f.dialog.find("지금은 보낼 수 없어요. 다시 눌러 주세요."));
  f.click(UP);
  const retry = feedbackCalls(f)[1]!;
  assert.deepEqual(retry.data, call!.data, "same request id on retry");
  retry.resolve(Response.json({ result: "stored" })); await tick();
  assert.ok(f.dialog.find("보냈어요. 고마워요!"));
  assert.equal(f.dialog.find(UP)?.disabled, true, "one rating per run");
});

test("아쉬워요 asks which reasons, then rates the refined draft's own run", async () => {
  const f = fixture(); f.click(generate); f.calls[0]!.resolve(Response.json({ ...answer, runId: RUN_1 })); await tick();
  f.click(refine);
  f.calls[1]!.resolve(Response.json({ first: { ...answer, runId: RUN_1 }, refined: { ...refined, runId: RUN_2 }, delivery })); await tick();
  const groups = () => f.dialog.children[0]!.children.filter(n => n.tag === "div" && n.children.some(c => c.textContent === DOWN));
  assert.equal(groups().length, 2, "each draft with a run has its own rating");
  groups()[1]!.find(DOWN)!.dispatchEvent(new Event("click"));
  assert.equal(feedbackCalls(f).length, 0, "아쉬워요 waits for reasons");
  groups()[1]!.find("부정확해요")!.dispatchEvent(new Event("click"));
  groups()[1]!.find(SEND)!.dispatchEvent(new Event("click"));
  const [call] = feedbackCalls(f);
  assert.equal((call!.data.submission as { runId: string }).runId, RUN_2);
  assert.deepEqual((call!.data.submission as { reasons: string[] }).reasons, ["inaccurate"]);
  call!.resolve(Response.json({ result: "refused" }, { status: 403 })); await tick();
  assert.ok(f.dialog.find("이 결과는 평가할 수 없어요."));
});

// ---------- TF01.3: a spent request (409) is never re-sent; the student's next click is a new request in the same run ----------
test("after a 409 the draft request is not re-sent; the next click opens a new request naming the first with retryOf", async () => {
  const f = fixture(); f.click(generate);
  f.calls[0]!.resolve(new Response(null, { status: 503 })); await tick();
  f.click(generate);
  assert.equal(f.calls[1]!.data.requestId, f.calls[0]!.data.requestId, "an ambiguous failure first retries the same request");
  f.calls[1]!.resolve(new Response(null, { status: 409 })); await tick();
  assert.equal(f.calls.length, 2, "nothing is sent until the student clicks again");
  f.click(generate);
  const first = f.calls[0]!.data.requestId;
  assert.notEqual(f.calls[2]!.data.requestId, first);
  assert.equal(f.calls[2]!.data.retryOf, first);
  f.calls[2]!.resolve(new Response(null, { status: 409 })); await tick();
  f.click(generate);
  assert.equal(f.calls[3]!.data.retryOf, first, "every retry names the run's first request");
  assert.notEqual(f.calls[3]!.data.requestId, f.calls[2]!.data.requestId);
});

// U56: the gateway answers 422 when the stored assignment has no body text. A model call cannot fix that, so the
// student is told why and is not offered the same request again.
test("an assignment with no body text says so on 422 and offers no retry", async () => {
  const f = fixture(); f.click(generate);
  f.calls[0]!.resolve(new Response(null, { status: 422 })); await tick();
  assert.ok(f.dialog.find("이 과제는 본문이 비어 있어서 초안을 만들 수 없어요. LMS에서 과제 원문과 첨부파일을 확인해 주세요."));
  assert.equal(f.dialog.find(generate)?.disabled, true);
  assert.equal(f.calls.length, 1);
});

// ---------- U73: a request still being written (202) is picked up with the same request; it is never called failed ----------
const inProgress = () => new Response(JSON.stringify({ code: "draft_in_progress" }), { status: 202 });
type TextNode = { textContent: string; children: TextNode[] };
const statusText = (node: TextNode): string => [node.textContent, ...node.children.map(statusText)].join(" ");
test("U73: a draft still being written says so, polls the same request, and shows the draft when it is done", async () => {
  const f = fixture();
  f.click(generate);
  const first = f.calls[0]!.data.requestId;
  f.calls[0]!.resolve(inProgress()); await tick();
  assert.match(statusText(f.dialog as never), /아직 만드는 중/);
  assert.doesNotMatch(statusText(f.dialog as never), /실패|새 유료 호출\)/);
  assert.equal(f.dialog.find(generate)!.disabled, true, "no second paid click is offered while it is being written");
  await tick(); await tick();
  assert.equal(f.calls.length, 2);
  assert.deepEqual([f.calls[1]!.path, f.calls[1]!.data.requestId, f.calls[1]!.data.retryOf], ["/api/student/assignment-drafts", first, undefined]);
  f.calls[1]!.resolve(Response.json(answer)); await tick();
  assert.ok(f.dialog.find("과제 초안"), "the finished draft is picked up");
  assert.ok(f.dialog.find(save) && !f.dialog.find(save)!.hidden);
});

test("U73: a draft still unfinished after the bounded wait keeps the same request for the next click", async () => {
  const f = fixture();
  f.click(generate);
  const first = f.calls[0]!.data.requestId;
  for (let i = 0; i < 200 && f.dialog.find(generate)!.disabled; i++) {
    f.calls.at(-1)!.resolve(inProgress()); await tick(); await tick(); await tick();
  }
  assert.equal(f.dialog.find(generate)!.disabled, false);
  assert.match(statusText(f.dialog as never), /아직 끝나지 않았어요/);
  assert.ok(f.calls.every(c => c.data.requestId === first), "every poll and the bound itself keep the one request");
  const polls = f.calls.length;
  f.click(generate);
  assert.equal(f.calls.length, polls + 1);
  assert.deepEqual([f.calls.at(-1)!.data.requestId, f.calls.at(-1)!.data.retryOf], [first, undefined]);
});
