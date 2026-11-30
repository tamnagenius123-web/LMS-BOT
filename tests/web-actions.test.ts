import assert from "node:assert/strict";
import test from "node:test";
import {
  acceptProposal, applyBoardOp, applyNoteOp, buildProposal, createActions, freeSlots, initialState, invertBoardOp, invertNoteOp,
  LIVE_BOARD, liveInitialState, rejectProposal, resolveOption, resolveRoute, routeHash, undoTurn, VIEW_IDS, type Effects,
} from "../apps/web/src/core/actions.js";
import { demoFixtures as f } from "../apps/web/src/core/fixtures.js";
import { SPRING, STAGGER, spring } from "../apps/web/src/core/motion.js";
import type { AppState, Block, BoardOp, NoteOp, Scope, StudyState, ViewId } from "../apps/web/src/core/types.js";

test("option resolution: ?ui wins, then the stored choice, then the default", () => {
  assert.equal(resolveOption("?ui=c", "b"), "c");
  assert.equal(resolveOption("?ui=C", null), "c");
  assert.equal(resolveOption("?ui=z", "b"), "b");
  assert.equal(resolveOption("", "d"), "d");
  // Default c: owner direction (decisions.tsv 2026-11-30 00:41 KST, PR #160), which also matches the best judge average (C 7.67 · A 7.5 · D 7.33 · B 6.17).
  assert.equal(resolveOption("", "x"), "c");
  assert.equal(resolveOption("", null), "c");
  assert.equal(resolveOption("?ui=z", null), "c");
  for (const option of ["a", "b", "c", "d"] as const) {
    assert.equal(resolveOption(`?ui=${option}`, "b"), option);
    assert.equal(resolveOption("", option), option);
  }
  assert.equal(resolveOption("", null, "b"), "b");
  assert.deepEqual(resolveRoute("#notes/study"), { view: "notes", sub: "study" });
  assert.deepEqual(resolveRoute("#nowhere"), { view: "today", sub: null });
});

test("board ops: move, sticky, connect, frame and remove each undo through their inverse", () => {
  const base = initialState(f).board;
  const ops: BoardOp[] = [
    { op: "move", id: "b1", x: 400, y: 400 },
    { op: "add-item", item: { id: "sx", type: "sticky", x: 10, y: 10, color: "mint", rot: 1, text: "메모", by: "student" } },
    { op: "connect", arrow: { id: "ax", from: "b1", to: "s2", label: "", sourceId: null, by: "student" } },
    { op: "add-frame", frame: { id: "fx", x: 0, y: 900, w: 320, h: 240, title: "새 프레임", sub: "", slots: [], by: "student" } },
    { op: "remove", ids: ["s1"] },
    { op: "update-item", id: "s2", text: "고침", color: "rose" },
  ];
  let doc = base;
  const inverses: BoardOp[] = [];
  for (const op of ops) { inverses.push(invertBoardOp(doc, op)!); doc = applyBoardOp(doc, op); }
  assert.equal(doc.items.find(i => i.id === "b1")?.x, 400);
  assert.ok(doc.arrows.some(a => a.id === "ax") && !doc.arrows.some(a => a.from === "s1" || a.to === "s1"), "removing a card drops its arrows");
  for (const inv of inverses.reverse()) doc = applyBoardOp(doc, inv);
  assert.deepEqual(new Set(doc.items.map(i => JSON.stringify(i))), new Set(base.items.map(i => JSON.stringify(i))));
  assert.deepEqual(new Set(doc.arrows.map(a => a.id)), new Set(base.arrows.map(a => a.id)));
  assert.deepEqual(doc.frames, base.frames);
  assert.equal(applyBoardOp(base, { op: "connect", arrow: { id: "bad", from: "b1", to: "missing", label: "", sourceId: null, by: "student" } }), base);
  assert.deepEqual(freeSlots(base).map(s => [s.x, s.y]), [[656, 120], [920, 120], [656, 328], [920, 328]]);
});

test("note ops: a slash insert lands after its block, converts, moves and undoes", () => {
  const notes = initialState(f).notes;
  const block: Block = { id: "n9", type: "p", text: "", by: "student", provenance: "user-authored" };
  const ops: NoteOp[] = [
    { op: "insert", noteId: "lec13", afterId: "l2", block },
    { op: "update", noteId: "lec13", blockId: "n9", patch: { type: "todo", text: "공식 외우기", checked: false } },
    { op: "move", noteId: "lec13", blockId: "n9", index: 0 },
    { op: "remove", noteId: "lec13", blockId: "l1" },
  ];
  let doc = notes;
  const inverses: NoteOp[] = [];
  for (const op of ops) { inverses.push(invertNoteOp(doc, op)!); doc = applyNoteOp(doc, op); if (op.op === "insert") {
    const ids = doc["lec13"]!.blocks.map(b => b.id);
    assert.equal(ids[ids.indexOf("l2") + 1], "n9");
  } }
  assert.deepEqual(doc["lec13"]!.blocks.slice(0, 2).map(b => [b.id, b.type]), [["n9", "todo"], ["l2", "h2"]]);
  for (const inv of inverses.reverse()) doc = applyNoteOp(doc, inv);
  assert.deepEqual(doc["lec13"]!.blocks, notes["lec13"]!.blocks);
});

test("agent proposals: accept all, one by one, reject, and undo a whole turn", () => {
  const s0 = initialState(f);
  const p = buildProposal(s0, f, { kind: "board-arrange" }, 1, "09:41")!;
  assert.ok(p.steps.length >= 6);
  const pending: AppState = { ...s0, proposals: [p] };
  assert.equal(buildProposal(pending, f, { kind: "board-arrange" }, 2, "09:41"), null, "one pending arrangement at a time");

  const all = acceptProposal(pending, p.id, undefined, "09:42");
  assert.equal(all.proposals.length, 0);
  assert.ok(all.board.frames.some(fr => fr.id === "fa") && all.board.arrows.some(a => a.id === "ag1"));
  assert.deepEqual([all.board.items.find(i => i.id === "b2")?.x, all.decided], [656, [p.id]]);
  const undone = undoTurn(all, p.turn)!;
  assert.deepEqual(undone.board, s0.board);
  assert.equal(undoTurn(undone, p.turn), null, "a turn undoes once");

  const one = acceptProposal(pending, p.id, p.steps[0]!.id, "09:42");
  assert.equal(one.proposals[0]?.steps.filter(x => x.status === "pending").length, p.steps.length - 1);
  assert.equal(one.board.items.find(i => i.id === "b2")?.x, 656);
  const rest = rejectProposal(one, p.id, undefined);
  assert.equal(rest.proposals.length, 0);
  assert.ok(!rest.board.frames.some(fr => fr.id === "fa"), "rejected steps never reach the board");
  assert.deepEqual(undoTurn(rest, p.turn)!.board, s0.board);

  const rejected = rejectProposal(pending, p.id, undefined);
  assert.deepEqual([rejected.board, rejected.turns.length], [s0.board, 0]);

  const note = buildProposal(s0, f, { kind: "note-summary", noteId: "lec13", afterBlockId: "h-ai" }, 3, "09:43")!;
  const withNote = acceptProposal({ ...s0, proposals: [note] }, note.id, undefined, "09:43");
  const blocks = withNote.notes["lec13"]!.blocks, ai = blocks.find(b => b.type === "ai")!;
  assert.deepEqual([ai.by, ai.provenance, blocks[blocks.findIndex(b => b.id === "h-ai") + 1]?.id], ["agent", "derived", ai.id]);
  assert.ok((ai.sourceIds ?? []).length > 0, "an AI block keeps its evidence");
});

function harness(extra: Partial<AppState> = {}, opts: { live?: boolean; study?: StudyState } = {}) {
  let state: AppState = { ...(opts.live ? liveInitialState() : initialState(f)), ...extra };
  const log: Scope[][] = [], timers: (() => void)[] = [], said: string[] = [], went: ViewId[] = [];
  const fx: Effects = {
    openAddMaterial() {}, openMaterial() {}, openSource() {}, announce: m => said.push(m), confirm: () => true,
    later: (_ms, run) => timers.push(run), reducedMotion: () => false, setReviewUrl() {}, newId: () => "id1",
    persistRecord: () => true, removeRecord: () => true, navigate: v => went.push(v),
  };
  const actions = createActions({ get state() { return state; }, fixtures: opts.live ? null : f, commit: (n, scopes) => { state = n; log.push(scopes); },
    clock: () => "09:41", studyState: () => opts.study ?? (opts.live ? "none" : "draft") }, fx);
  return { actions, get state() { return state; }, log, timers, said, went };
}

test("inbox triage places a card in the first free slot, clips into the course note, and records the verb", () => {
  const h = harness();
  assert.equal(h.actions.inbox.sendToBoard("i1"), "c-i1");
  const card = h.state.board.items.find(i => i.id === "c-i1")!;
  assert.deepEqual([card.x, card.y, h.state.inboxDone["i1"]], [656, 120, "board"]);
  assert.equal(h.actions.inbox.sendToBoard("i1"), null, "idempotent");
  assert.equal(h.actions.inbox.sendToNote("i2"), "lec13");
  assert.ok(h.state.notes["lec13"]!.blocks.some(b => b.id === "clip-i2" && b.sourceIds?.[0] === "n-ec-quiz"));
  h.actions.inbox.restore("i1");
  assert.equal(h.state.inboxDone["i1"], undefined);
});

test("the login hand-off goes waiting → verifying → resumed through a deterministic check", () => {
  const h = harness();
  h.actions.run.confirmLogin();
  assert.equal(h.state.handoff, "verifying");
  h.timers.shift()!();
  assert.equal(h.state.handoff, "resumed");
  assert.match(h.said.at(-1) ?? "", /재개됨/);
  assert.equal(h.actions.study.confirm("wrong-hash"), false);
  assert.equal(h.actions.study.confirm(f.study.draftHash), true);
  assert.equal(h.state.study.confirmedHash, f.study.draftHash);
});

test("materials: invalid input throws the existing Korean message; valid input is stored and announced", () => {
  const h = harness();
  assert.throws(() => h.actions.materials.add({ course: "", title: "t", kind: "notice", body: "본문" }), /과목명을 입력해 주세요/);
  const r = h.actions.materials.add({ course: "자료구조", title: "안내", kind: "notice", body: "발표는 2026년 12월 10일입니다." });
  assert.deepEqual([r, h.state.materials.length, h.said.at(-1)], [{ id: "id1", saved: true }, 1, "자료를 저장했습니다."]);
  h.actions.materials.publish("id1");
  h.actions.materials.setRead("id1", "p0", true);
  assert.deepEqual([h.state.published, h.state.marks["id1"]], [["id1"], ["p0"]]);
});

test("materials: a blank title falls back to the first non-blank body line; a blank body names the 원문 field", () => {
  const h = harness();
  assert.throws(() => h.actions.materials.add({ course: "자료구조", title: "", kind: "notice", body: "  \n  " }), /원문을 붙여넣어 주세요/);
  const { id } = h.actions.materials.add({ course: "자료구조", title: "  ", kind: "notice", body: "\n\n  12월 10일 휴강 안내  \n본문" });
  assert.equal(h.state.materials.find(m => m.id === id)?.material.title, "12월 10일 휴강 안내");
});

test("motion tokens stay inside the brief: springs bounce ≤ 0.15, stagger total under 500ms", () => {
  for (const s of Object.values(SPRING)) {
    assert.ok(s.bounce <= 0.15 && s.duration >= 300 && s.duration <= 450);
    const values = s.easing.slice("linear(".length, -1).split(",").map(Number);
    assert.ok(Math.max(...values) < 1.02, "overshoot stays small");
    assert.equal(values.at(-1), 1);
  }
  assert.equal(spring(0.4, 400).bounce, 0.15);
  assert.ok(STAGGER.cap < 500);
});

test("the activity log names a partly accepted agent turn as partial, not as the whole proposal", () => {
  const s0 = initialState(f);
  const p = buildProposal(s0, f, { kind: "board-arrange" }, 1, "09:41")!;
  const one = acceptProposal({ ...s0, proposals: [p] }, p.id, p.steps[0]!.id, "09:42");
  const rest = rejectProposal(one, p.id, undefined);
  const label = rest.turns.find(t => t.proposalId === p.id)?.label ?? "";
  assert.match(label, /일부/);
  assert.match(label, new RegExp(`1/${p.steps.length}`));
  assert.doesNotMatch(label, new RegExp(p.summary.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")), "the full summary is not claimed");
  const all = acceptProposal({ ...s0, proposals: [p] }, p.id, undefined, "09:42");
  assert.equal(all.turns[0]?.label, `${p.title} 수락 · ${p.summary}`);
});

test("undo inside an open proposal: the next accepted step is its own turn, undoes on its own, and the undone step is not counted", () => {
  const s0 = initialState(f);
  const p = buildProposal(s0, f, { kind: "board-arrange" }, 1, "09:41")!;
  const one = acceptProposal({ ...s0, proposals: [p] }, p.id, p.steps[0]!.id, "09:42");
  const back = undoTurn(one, p.turn)!;
  assert.deepEqual(back.board, s0.board);
  const two = acceptProposal(back, p.id, p.steps[1]!.id, "09:43");
  assert.notDeepEqual(two.board, s0.board, "the second step landed");
  const open = two.turns.filter(t => !t.undone);
  assert.equal(open.length, 1, "the accept after an undo is a turn that can still be undone");
  assert.match(open[0]!.label, new RegExp(`일부 수락 · 1/${p.steps.length}단계`), "the undone step does not count as accepted");
  assert.equal(two.turns.find(t => t.undone)?.label, one.turns[0]?.label, "the undone turn keeps its own line");
  const again = undoTurn(two, p.turn);
  assert.ok(again, "Ctrl+Z after the second ✓ undoes it");
  assert.deepEqual(again!.board, s0.board, "undo restores exactly");
  assert.equal(again!.proposals[0]?.steps.filter(x => x.status === "pending").length, p.steps.length - 2, "the rest of the proposal stays open");
});

test("settings is a route: #settings resolves, ctx.go accepts it, unknown hashes still fall back to today", () => {
  assert.ok(VIEW_IDS.includes("settings"));
  assert.deepEqual(resolveRoute("#settings"), { view: "settings", sub: null });
  assert.deepEqual(resolveRoute(""), { view: "today", sub: null });
});

test("a real course id ('2026-2:CSE2010:01') is one route sub: raw, percent-encoded and ctx.go's hash all resolve to it", () => {
  const id = "2026-2:CSE2010:01";
  assert.deepEqual(resolveRoute(`#courses/${id}`), { view: "courses", sub: id }, "raw ':' stays inside the sub");
  assert.deepEqual(resolveRoute(`#courses/${encodeURIComponent(id)}`), { view: "courses", sub: id }, "percent-encoded sub is decoded once");
  assert.equal(routeHash("courses", id), `#courses/${encodeURIComponent(id)}`);
  assert.deepEqual(resolveRoute(routeHash("courses", id)), { view: "courses", sub: id }, "go → hash → route round-trips");
  assert.deepEqual(resolveRoute(routeHash("notes", "mat-7f")), { view: "notes", sub: "mat-7f" });
  assert.equal(routeHash("calendar", null), "#calendar");
  assert.deepEqual(resolveRoute("#calendar/plan"), { view: "calendar", sub: "plan" });
  assert.deepEqual(resolveRoute("#notes:lec13"), { view: "notes", sub: "lec13" }, "the old ':' separator still works");
  assert.deepEqual(resolveRoute("#courses/%E0%A4%A"), { view: "courses", sub: "%E0%A4%A" }, "a malformed escape is kept, not thrown");
});

test("V-13: study.confirm refuses while core says no draft exists, even with the right hash", () => {
  const none = harness({}, { study: "none" });
  assert.equal(none.actions.study.confirm(f.study.draftHash), false);
  assert.equal(none.state.study.confirmedHash, null);
  assert.equal(none.log.length, 0, "nothing committed");
  const draft = harness({}, { study: "draft" });
  assert.equal(draft.actions.study.confirm(f.study.draftHash), true);
});

test("passing on a suggestion is durable state: idempotent, scoped to agent", () => {
  const h = harness();
  h.actions.agent.pass("d.ghost-hint");
  h.actions.agent.pass("d.ghost-hint");
  assert.deepEqual(h.state.passed, ["d.ghost-hint"]);
  assert.deepEqual(h.log, [["agent"]]);
});

test("live actions never fake the scripted story: no proposal, no resume, no retry; they go to settings or say what is not connected", () => {
  const h = harness({}, { live: true });
  assert.equal(h.actions.agent.propose({ kind: "board-arrange" }), null);
  assert.equal(h.actions.agent.propose({ kind: "note-summary", noteId: "lec13" }), null);
  assert.deepEqual([h.state.proposals, h.state.nextTurn], [[], 1]);
  assert.match(h.said.at(-1) ?? "", /연결 전/);
  h.actions.run.confirmLogin();
  assert.equal(h.state.handoff, "waiting");
  assert.equal(h.timers.length, 0, "no scripted verification timer");
  assert.deepEqual(h.went, ["settings"]);
  h.actions.run.retry("any");
  assert.deepEqual([h.state.retrying, h.went.at(-1), h.timers.length], [[], "settings", 0]);
  assert.equal(h.actions.study.confirm(f.study.draftHash), false);
  assert.equal(h.actions.inbox.sendToBoard("i1"), null, "no fixture inbox in live");
  assert.equal(h.actions.inbox.sendToNote("i2"), null);
  h.actions.setReview("auth");
  assert.equal(h.state.review, "live", "review is pinned in live");
  const inverse = h.actions.board.apply({ op: "add-item", item: { id: "s-me", type: "sticky", x: 0, y: 0, color: "mint", rot: 0, text: "내 메모", by: "student" } });
  assert.deepEqual(inverse, { op: "remove", ids: ["s-me"] });
  assert.equal(h.state.board.items.length, 1, "the student's own board works locally");
  h.actions.board.reset();
  assert.deepEqual(h.state.board, LIVE_BOARD, "reset goes back to the empty live seed, never the fixture map");
  h.actions.notes.reset("lec13");
  assert.deepEqual(h.state.notes, {});
  assert.deepEqual(h.actions.plan.acceptAgent(), []);
  const r = h.actions.materials.add({ course: "자료구조", title: "안내", kind: "notice", body: "발표는 2026년 12월 10일입니다." });
  assert.equal(r.saved, true);
});
