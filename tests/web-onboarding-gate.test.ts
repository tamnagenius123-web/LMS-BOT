import assert from "node:assert/strict";
import test from "node:test";
import { LIVE_CAPABILITIES } from "../apps/web/src/core/live-model.js";
import { gateView, previewGateView } from "../apps/web/src/core/onboarding/flow.js";
import { createSectionSlot, firstReadAfter, sheetButtons, shouldOpenForm, type FirstRead } from "../apps/web/src/core/onboarding/gate-sheet.js";
import * as sheet from "../apps/web/src/core/onboarding/gate-sheet.js";
import type {
  ConnectionHandle, ConnectionSubmission, LiveConnection, LivePhase, StudentConnectionView, StudentOverview,
} from "../apps/web/src/core/types.js";
import { createLiveSource } from "../apps/web/src/live/source.js";
import type { StudentCollectionResult } from "../packages/contracts/src/student-collection.js";

// DP03.3 U2: the standalone connection gate's DOM-free seams. The section is borrowed by a DOM move (never re-mounted)
// with accountSlot's token rule; the sheet's buttons come from gateView and nothing else; the live source carries the
// connection section's handle once student-live has mounted. The sheet itself is exercised in a browser (dp033/u2).

/** The smallest node tree the slot needs: parentNode, nextSibling, insertBefore, append, isConnected. */
class N {
  parentNode: N | null = null;
  kids: N[] = [];
  constructor(readonly name: string, readonly root = false) {}
  get isConnected(): boolean { for (let n: N | null = this; n; n = n.parentNode) if (n.root) return true; return false; }
  get nextSibling(): N | null { const p = this.parentNode; return p ? p.kids[p.kids.indexOf(this) + 1] ?? null : null; }
  append(...nodes: N[]) { for (const n of nodes) { n.remove(); n.parentNode = this; this.kids.push(n); } }
  insertBefore(node: N, ref: N | null) {
    if (!ref) { this.append(node); return node; }
    node.remove(); node.parentNode = this; this.kids.splice(this.kids.indexOf(ref), 0, node); return node;
  }
  remove() { const p = this.parentNode; if (p) { p.kids.splice(p.kids.indexOf(this), 1); this.parentNode = null; } }
}
const names = (n: N) => n.kids.map(k => k.name);
function tree() {
  const doc = new N("document", true), panel = new N("panel"), before = new N("before"), section = new N("section"), after = new N("after");
  doc.append(panel); panel.append(before, section, after);
  const a = new N("slot-a"), b = new N("slot-b");
  doc.append(a, b);
  return { doc, panel, section, a, b, slot: createSectionSlot(section as unknown as HTMLElement) };
}
const el = (n: N) => n as unknown as HTMLElement;

test("connectSlot moves the section (no re-mount) and its restore puts it back between the same siblings", () => {
  const { panel, section, a, slot } = tree();
  const restore = slot.slot(el(a));
  assert.deepEqual(names(a), ["section"]);
  assert.deepEqual(names(panel), ["before", "after"]);
  restore();
  assert.deepEqual(names(panel), ["before", "section", "after"]);
  assert.equal(section.parentNode, panel);
  restore();
  assert.deepEqual(names(panel), ["before", "section", "after"], "a second restore changes nothing");
});

test("connectSlot: only the latest slot holds the section, and home is where it was before the first borrow", () => {
  const { panel, a, b, slot } = tree();
  const restoreA = slot.slot(el(a)), restoreB = slot.slot(el(b));
  assert.deepEqual([names(a), names(b)], [[], ["section"]]);
  restoreA();
  assert.deepEqual(names(b), ["section"], "an older slot's restore is a no-op");
  restoreB();
  assert.deepEqual(names(panel), ["before", "section", "after"], "home, not the previous slot");
  assert.deepEqual(names(a), []);
});

test("connectSlot: a slot that left the document gives the section back at once (guard), and its restore is then a no-op", () => {
  const { doc, panel, a, b, slot } = tree();
  slot.guard();
  assert.deepEqual(names(panel), ["before", "section", "after"], "nothing borrowed: guard changes nothing");
  const restoreA = slot.slot(el(a));
  slot.guard();
  assert.deepEqual(names(a), ["section"], "a slot still in the document keeps it");
  a.remove();
  slot.guard();
  assert.deepEqual(names(panel), ["before", "section", "after"]);
  doc.append(a);
  const restoreB = slot.slot(el(b));
  restoreA();
  assert.deepEqual(names(b), ["section"], "the stale restore does not take it from the newer slot");
  restoreB();
  assert.deepEqual(names(panel), ["before", "section", "after"]);
});

test("connectSlot: when the old next sibling has moved away, the section goes back to the end of its parent", () => {
  const { doc, panel, a, slot } = tree();
  const restore = slot.slot(el(a));
  const after = panel.kids[1]!;
  doc.append(after);
  restore();
  assert.deepEqual(names(panel), ["before", "section"]);
});

// ---------- the sheet's buttons (standalone: no landing stage) ----------
const view = (patch: Partial<StudentConnectionView> = {}): StudentConnectionView => ({
  state: "connected", loginId: "test-student", credential: "sealed", verification: { status: "verified", reason: null },
  collection: { status: "not_started", reason: null }, updatedAt: null, ...patch,
});
const UNCONNECTED = view({ state: "unconnected", loginId: null, credential: "absent", verification: { status: "unavailable", reason: null } });
const READY: StudentOverview = { status: "ready", updatedAt: null, courses: [{ id: "t:1", name: "테스트 과목 A", schedule: "월 1-2", room: null }] };
/** A first read that went through (#843): committed with its stored round. */
const COLLECTED: StudentConnectionView["collection"] = { status: "committed", reason: null, result: {
  roundId: "test-round", sequence: 1, snapshotRef: { tenantId: "app:test", artifactId: "test/round", revisionId: "1" }, status: "collected",
  courses: [{ courseKey: "t:1", status: "collected" }] } as StudentCollectionResult };
const g = (...args: Parameters<typeof gateView>) => gateView(...args);

test("sheet buttons: the gate's own primary and exit, mapped to what a standalone sheet can do", () => {
  const caps = LIVE_CAPABILITIES;
  assert.deepEqual(sheetButtons(g("signed-out", UNCONNECTED, null, caps)), [{ command: "close", label: "나중에 연결", primary: false }],
    "before a connection the form's own [연결하기] is the main action; the sheet adds only [나중에 연결]");
  assert.deepEqual(sheetButtons(g("verified", view(), { status: "awaiting_collection" }, caps)), [
    { command: "first-read", label: "첫 읽기 시작", primary: true }, { command: "today", label: "오늘로 가기", primary: false }]);
  assert.deepEqual(sheetButtons(g("verified", view({ collection: COLLECTED }), READY, caps)),
    [{ command: "today", label: "오늘로 가기", primary: true }], "no landing stage here: a found timetable goes to today on the student's click");
  assert.deepEqual(sheetButtons(g("needs-user", view({ state: "needs_user_action", verification: { status: "needs_user_action", reason: null } }), null, caps)),
    [{ command: "open-form", label: "다시 연결하기", primary: true }, { command: "close", label: "나중에 연결", primary: false }]);
  assert.deepEqual(sheetButtons(g("unverified", view({ verification: { status: "unavailable", reason: "x" } }), null, caps)),
    [{ command: "today", label: "오늘로 가기", primary: true }]);
  assert.deepEqual(sheetButtons(previewGateView(caps)), [{ command: "today", label: "예시 워크스페이스로 계속", primary: true }]);
  for (const v of [g("signed-out", UNCONNECTED, null, caps), g("checking", null, null, caps), g("verified", view(), null, caps)])
    assert.ok(sheetButtons(v).every(b => b.command !== "first-read" || v.primary?.action === "first-read"),
      "[첫 읽기 시작] appears only where the gate offers it (the student's explicit click is the only collect)");
});

test("sheet form: opened when a form view first shows, never again while the same view repaints", () => {
  const caps = LIVE_CAPABILITIES;
  const out = g("signed-out", UNCONNECTED, null, caps);
  const pending = g("signed-out", UNCONNECTED, null, caps, { submission: { pending: true, answer: null }, requested: false });
  const refused = g("signed-out", UNCONNECTED, null, caps,
    { submission: { pending: false, answer: { state: "failed", verification: { status: "rejected", reason: "거부" } } }, requested: false });
  const unverified = g("signed-out", UNCONNECTED, null, caps,
    { submission: { pending: false, answer: { state: "connected", verification: { status: "unavailable", reason: null } } }, requested: false });
  assert.equal(shouldOpenForm(null, out), true, "the sheet opens on the form");
  assert.equal(shouldOpenForm(out, out), false, "a repaint of the same view leaves the form (and what is typed) alone");
  assert.equal(shouldOpenForm(out, pending), false);
  assert.equal(shouldOpenForm(pending, refused), true, "a refused attempt reopens the form (id kept, password empty)");
  assert.equal(shouldOpenForm(refused, refused), false);
  assert.equal(shouldOpenForm(pending, unverified), false, "an attempt that could not be checked does not ask again");
  assert.equal(shouldOpenForm(null, previewGateView(caps)), false, "the preview has no form");
});

test("first read: the gate says it is asking only until the section has re-read after the answer", () => {
  assert.equal(firstReadAfter("idle", "checking"), "idle", "nothing asked, nothing to settle");
  assert.equal(firstReadAfter("sent", "verified"), "sent", "the request is still in flight");
  assert.equal(firstReadAfter("sent", "checking"), "answering", "the answer came; the section reads its state again");
  assert.equal(firstReadAfter("answering", "checking"), "answering");
  for (const phase of ["verified", "signed-out", "server-unavailable", "unverified"] as const)
    assert.equal(firstReadAfter("answering", phase), "idle", `settled at ${phase}: a refused request offers the button again`);
});

// ---------- truth-4 / ux-1: the section's own [수집 시작] sends the same request as [첫 읽기 시작] ----------
test("first read seen: a collect of the section in flight while the gate offers the first read is that first read", () => {
  const seen = sheet.firstReadSeen;
  assert.equal(seen("idle", true, true), "sent", "whichever button sent it");
  assert.equal(seen("idle", false, true), "idle", "nothing in flight: the gate still offers the button");
  assert.equal(seen("idle", true, false), "idle", "a re-collect where the gate offers no first read is not the first read");
  for (const state of ["sent", "answering"] as const) assert.equal(seen(state, true, true), state, "already asked");
});

test("truth-4 / ux-1: the section's [수집 시작] in the verified + not_started gate — never the consent words while it runs, never '나중에 연결' after", () => {
  const caps = LIVE_CAPABILITIES, awaiting: StudentOverview = { status: "awaiting_collection" };
  const committed = view({ collection: COLLECTED });
  // [phase, connection, overview, the section's collecting()] in the order the page sees them; the sheet's own memory
  // (first read) follows the same steps as gate-sheet: firstReadAfter at each snapshot, firstReadSeen at each paint.
  const moments: [LivePhase, LiveConnection, StudentOverview | null, boolean][] = [
    ["verified", view(), awaiting, false],      // the gate offers [첫 읽기 시작]
    ["verified", view(), awaiting, true],       // the section's own 수집 시작 is pressed: no snapshot changes, the sheet repaints
    ["checking", null, null, false],            // the answer: onChanged clears the source and it re-reads
    ["verified", committed, awaiting, false],   // the re-read answers
  ];
  let first: FirstRead = "idle";
  const views = moments.map(([phase, c, o, collecting]) => {
    if (first !== "idle") first = firstReadAfter(first, phase);
    const at = (requested: boolean) => gateView(phase, c, o, caps, { submission: null, requested });
    let v = at(first !== "idle");
    const next = sheet.firstReadSeen(first, collecting, v.primary?.action === "first-read");
    if (next !== first) { first = next; v = at(true); }
    return v;
  });
  const consent = (v: (typeof views)[number]) => v.lines.some(l => l.text.includes("누르기 전에는 학교 LMS에서 아무것도 가져오지 않아요"));
  assert.deepEqual(views.map(v => v.title), ["학교 로그인을 확인했어요", "첫 읽기를 요청하고 있어요", "첫 읽기를 요청하고 있어요", "읽기를 요청했어요"]);
  assert.deepEqual(views.map(consent), [true, false, false, false], "the consent words only before anything was sent");
  assert.deepEqual(views.map(v => v.primary?.action ?? null), ["first-read", null, null, "land"], "no dead [첫 읽기 시작] while the request runs");
  assert.ok(views.every(v => v.exit?.label !== "나중에 연결"), "a connected student is never offered 나중에 연결");
});

// ---------- code-1: a submit's answer is honoured only until the server's own state answers after it ----------
const VERIFIED_ANSWER: ConnectionSubmission = { pending: false, answer: { state: "connected", verification: { status: "verified", reason: null } } };
const REFUSED_ANSWER: ConnectionSubmission = { pending: false, answer: { state: "failed", verification: { status: "rejected", reason: "거부" } } };
const UNVERIFIED_ANSWER: ConnectionSubmission = { pending: false, answer: { state: "unconnected", verification: { status: "unavailable", reason: null } } };
const PENDING: ConnectionSubmission = { pending: true, answer: null };

test("answer spent: a verified answer bridges the phase while it catches up, never a later re-read; a refused one only while no session speaks", () => {
  const spent = sheet.answerSpent;
  assert.equal(spent(false, null, "verified"), false, "no submit, nothing to spend");
  assert.equal(spent(true, PENDING, "checking"), false, "a new attempt starts over");
  assert.equal(spent(true, { pending: false, answer: null }, "signed-out"), false, "an attempt with no view in its answer has nothing to spend");
  assert.equal(spent(false, VERIFIED_ANSWER, "checking"), false, "the session exists and the phase is still catching up");
  for (const phase of ["verified", "reauth", "server-unavailable", "signed-out"] as const)
    assert.equal(spent(false, VERIFIED_ANSWER, phase), true, `the server answered (${phase}): the answer is no longer the news`);
  assert.equal(spent(true, VERIFIED_ANSWER, "checking"), true, "a later re-read (after a collect, a resume) never brings it back");
  for (const sub of [REFUSED_ANSWER, UNVERIFIED_ANSWER]) {
    for (const phase of ["checking", "server-unavailable", "signed-out"] as const)
      assert.equal(spent(false, sub, phase), false, `no session (${phase}): the answer is the only record of the attempt`);
    for (const phase of ["rejected", "needs-user", "unverified", "verified"] as const)
      assert.equal(spent(false, sub, phase), true, `a stored phase speaks for the account (${phase})`);
  }
});

test("code-1: what the sheet shows after a verified submit — a later re-read that is still checking or fails is never '학교 로그인을 확인했어요'", () => {
  const caps = LIVE_CAPABILITIES, awaiting: StudentOverview = { status: "awaiting_collection" };
  // The live moments in the order the page sees them, with the section's submission() at each (what gate-sheet passes on).
  const moments: [LivePhase, LiveConnection, StudentOverview | null, ConnectionSubmission | null][] = [
    ["checking", null, null, PENDING],                                // submit → 'changing'
    ["checking", null, null, VERIFIED_ANSWER],                        // the answer → 'changed', the phase re-reads
    ["verified", view(), awaiting, VERIFIED_ANSWER],                  // the phase caught up
    ["checking", null, null, VERIFIED_ANSWER],                        // a later re-read (after a collect, a resume)
    ["server-unavailable", "unavailable", null, VERIFIED_ANSWER],     // and it fails
  ];
  let used = false;
  const titles = moments.map(([phase, c, o, sub]) => {
    used = sheet.answerSpent(used, sub, phase);
    return gateView(phase, c, o, caps, { submission: used ? null : sub, requested: false }).title;
  });
  assert.deepEqual(titles, ["학교 로그인을 확인하고 있어요", "학교 로그인을 확인했어요", "학교 로그인을 확인했어요", "연결 상태를 확인하고 있어요", "연결 상태를 확인하지 못했어요"]);
  // The refused attempt keeps its words through the transient server-unavailable and signed-out that follow it.
  used = false;
  const refused = (["checking", "server-unavailable", "signed-out"] as const).map(phase => {
    used = sheet.answerSpent(used, REFUSED_ANSWER, phase);
    return gateView(phase, phase === "checking" ? null : phase === "server-unavailable" ? "unavailable" : UNCONNECTED, null, caps,
      { submission: used ? null : REFUSED_ANSWER, requested: false }).title;
  });
  assert.deepEqual(refused, ["학교 로그인이 거부됐어요", "학교 로그인이 거부됐어요", "학교 로그인이 거부됐어요"]);
});

// ---------- the live source carries the handle ----------
test("the live source's connection handle is null until student-live has mounted, then the one attached", () => {
  const source = createLiveSource({} as HTMLElement, async () => ({ kind: "unavailable" }));
  assert.equal(source.connection, null);
  const handle: ConnectionHandle = { section: {} as HTMLElement, openForm() {}, closeForm() {}, collect: () => true, collecting: () => false, submission: () => null, reload() {} };
  source.attach(handle);
  assert.equal(source.connection, handle);
  assert.deepEqual(source.snapshot(), { overview: null, connection: null }, "attaching reads nothing and changes no snapshot");
});
