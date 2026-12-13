import assert from "node:assert/strict";
import test from "node:test";
import { liveInitialState } from "../apps/web/src/core/actions.js";
import { buildLiveViewModel } from "../apps/web/src/core/live-model.js";
import { createLiveSource } from "../apps/web/src/live/source.js";
import type { StudentConnectionView, StudentOverview } from "../apps/web/src/core/types.js";
import type { StudentInbox } from "../packages/contracts/src/student-inbox.js";
import { loadStudentInbox, loadStudentInboxBody, type StudentInboxRead } from "../apps/web/src/student-inbox.js";
import { studentInboxBadge, studentInboxHtml } from "../apps/web/src/live/inbox.js";
import { createDialogs } from "../apps/web/src/core/dialogs.js";
import type { Actions, ViewModel } from "../apps/web/src/core/types.js";

const COURSE = "2026-2/SYNTHETIC/01", OTHER = "2026-2/SYNTHETIC/02";
const CONNECTED: StudentConnectionView = { state: "connected", loginId: "synthetic", credential: "sealed",
  verification: { status: "verified", reason: null }, collection: { status: "committed", reason: null }, updatedAt: null };
const READY: StudentOverview = { status: "ready", updatedAt: null, courses: [
  { id: COURSE, name: "과목 A", schedule: null, room: null }, { id: OTHER, name: "과목 B", schedule: null, room: null },
] };
function page(patch: Partial<StudentInbox> = {}): StudentInbox {
  return { roundId: "round-1", sequence: 1, baseline: true, courses: [
    { courseKey: COURSE, state: "known", items: [{ kind: "notice", title: "휴강? 마감? <script>확인 전</script>",
      modifiedAt: "2026-12-02T01:00:00Z", artifactId: "student/synthetic/raw/a", revisionId: "rev1", classification: null }] },
    { courseKey: OTHER, state: "known", items: [] },
  ], cursor: null, ...patch };
}
function model(value: StudentInbox | null, extra: Record<string, unknown> = {}) {
  return buildLiveViewModel({ overview: READY, connection: CONNECTED, now: new Date("2026-12-02T02:00:00Z"),
    state: liveInitialState(), analyses: new Map(), inbox: value ? { kind: "ready", value } : null, ...extra });
}
const tick = () => new Promise<void>(resolve => setImmediate(resolve));

test("shared inbox offers evidence buttons only for classifications on the returned revision", async () => {
  const item = page().courses[0]!.items[0]!;
  const classification = { categories: [{ kind: "exam" as const, evidence: { start: 3, end: 5, text: "시험" } }],
    urgency: { level: "explicit_urgent" as const, evidence: [{ start: 7, end: 9, text: "긴급" }] } };
  const value = page({ courses: [{ courseKey: COURSE, state: "known", items: [{ ...item, classification }] }] });
  const read = await loadStudentInbox(undefined, undefined, async () => Response.json(value));
  assert.equal(read.kind, "ready");
  const vm = model(value);
  assert.deepEqual(vm.inbox[0]?.classification, classification);
  const html = studentInboxHtml(vm);
  assert.match(html, /data-inbox-evidence="exam"[^>]*>시험</);
  assert.match(html, /data-inbox-evidence="urgency-0"[^>]*>긴급 명시</);
  assert.doesNotMatch(html, /분류 모름/);
  const source = vm.inbox[0]!.source.readRef!;
  const wrongRevision = async () => Response.json({ body: "같은 원문", title: "원문", artifactId: source.artifactId, revisionId: "replacement" });
  assert.deepEqual(await loadStudentInboxBody(source, undefined, wrongRevision), { kind: "changed" });
  const unclassified = studentInboxHtml(model(page()));
  assert.match(unclassified, /분류 모름/);
  assert.doesNotMatch(unclassified, /data-inbox-evidence/);
});

test("stored inbox titles reach the existing inbox and board tray without title classification or invented body", () => {
  const vm = model(page());
  assert.equal(vm.availability.inbox.state, "ok");
  assert.equal(vm.inbox.length, 1);
  assert.deepEqual(vm.board.tray.map(entry => entry.item), vm.inbox);
  const item = vm.inbox[0]!;
  assert.equal(item.title, page().courses[0]!.items[0]!.title);
  assert.equal(item.kind, "공지", "words in the title never create cancellation/deadline classifications");
  assert.equal(item.classification, null);
  assert.equal(item.dday, null);
  assert.equal(item.source.body, "", "the title endpoint has no body evidence");
  assert.deepEqual(item.source.readRef, { courseKey: COURSE, artifactId: "student/synthetic/raw/a", revisionId: "rev1", epoch: 0 });
  assert.equal(vm.inboxRead?.label, "첫 수집 · 1건");
  assert.deepEqual(vm.candidates, []);
  assert.deepEqual(vm.deadlines, []);
});

test("null, unknown courses and unfinished pages never become measured zero or a complete total", () => {
  assert.equal(model(null).availability.inbox.state, "loading");
  const empty = page({ baseline: false, courses: [{ courseKey: COURSE, state: "known", items: [] }, { courseKey: OTHER, state: "known", items: [] }] });
  assert.equal(model(empty).availability.inbox.state, "empty");
  assert.equal(model(empty).inboxRead?.label, "새 소식 0건");
  for (const value of [ { ...empty, cursor: "next" }, { ...empty, courses: [{ courseKey: COURSE, state: "unknown" as const, items: [] }] } ]) {
    const vm = model(value);
    assert.notEqual(vm.availability.inbox.state, "empty");
    assert.match(vm.inboxRead?.label ?? "", /모름/);
    assert.doesNotMatch(vm.inboxRead?.label ?? "", /0건/);
    assert.equal(studentInboxBadge(vm), "?", "the navigation badge never turns a partial or unknown list into a total");
  }
  assert.equal(model(page(), { connection: { ...CONNECTED, state: "unconnected" } }).inbox.length, 0);
});

test("a failed latest attempt labels retained inbox receipts as an earlier stored round", () => {
  const result: NonNullable<StudentConnectionView["collection"]["result"]> = { roundId: "round-1", sequence: 1,
    snapshotRef: { tenantId: "synthetic", artifactId: "student/synthetic/collection/round-1", revisionId: "r1" }, status: "collected",
    courses: [{ courseKey: COURSE, status: "collected" }, { courseKey: OTHER, status: "collected" }] };
  for (const failure of [{ reason: "학교 자료에 접근하지 못했어요" }, { reason: null, fault: "reauth_required" as const }]) {
    const collection: StudentConnectionView["collection"] = { status: "blocked", result, ...failure };
    for (const value of [page(), page({ baseline: false, cursor: "next" })]) {
      const vm = model(value, { connection: { ...CONNECTED, collection } });
      assert.match(vm.inboxRead?.label ?? "", /^이전 저장 회차 · /);
      assert.match(vm.availability.inbox.reason, /최근 수집 시도는 완료되지 않았어요/);
      assert.match(vm.availability.inbox.reason, /이전에 저장된 회차/);
      assert.doesNotMatch(vm.availability.inbox.reason, /마지막 수집에서/);
      assert.equal(vm.inbox[0]?.source.readRef?.revisionId, "rev1", "the stored original remains readable");
      assert.equal(vm.inboxRead?.count, value.cursor ? null : 1);
      assert.match(studentInboxHtml(vm), /이전 저장 회차/);
    }
  }
  const current = model(page(), { connection: { ...CONNECTED, collection: { status: "committed", reason: null, result } } });
  assert.equal(current.inboxRead?.label, "첫 수집 · 1건", "a completed new read removes the historical warning");
});

test("inbox paging is explicit, accumulates one fixed round and discards a changed-round continuation", async () => {
  const cursors: (string | undefined)[] = [];
  const source = createLiveSource({} as HTMLElement, async () => ({ kind: "view", view: CONNECTED }), undefined, undefined, undefined, async cursor => {
    cursors.push(cursor);
    return { kind: "ready", value: cursors.length === 1 ? page({ cursor: "next" }) : page({ roundId: "replacement", sequence: 2 }) };
  });
  source.overview(READY);
  await source.load();
  assert.deepEqual(cursors, [undefined], "a cursor never starts a background pagination loop");
  assert.equal(source.snapshot().inbox?.kind, "ready");
  await source.loadMoreInbox();
  assert.deepEqual(cursors, [undefined, "next"]);
  assert.equal(source.snapshot().inbox?.kind, "changed", "never mix receipts from two rounds");
});

test("account change and newer connection reads fence held inbox replies", async () => {
  const replies: ((value: { kind: "ready"; value: StudentInbox }) => void)[] = [];
  const source = createLiveSource({} as HTMLElement, async () => ({ kind: "view", view: CONNECTED }), undefined, undefined, undefined,
    () => new Promise(resolve => replies.push(resolve)));
  source.overview(READY);
  const old = source.load(); await tick();
  assert.equal(replies.length, 1);
  source.account("changing");
  assert.equal(source.snapshot().inbox, null);
  source.account("changed"); await tick();
  assert.equal(replies.length, 2);
  replies[1]!({ kind: "ready", value: page({ roundId: "new-owner", sequence: 2 }) }); await tick();
  replies[0]!({ kind: "ready", value: page() }); await old;
  const read = source.snapshot().inbox;
  assert.equal(read?.kind === "ready" && read.value.roundId, "new-owner");
  source.suspend();
  assert.equal(source.snapshot().inbox, null, "pagehide also clears potentially private data");
});

test("actual inbox reader posts a bounded same-origin request and rejects malformed, classified or oversized pages", async () => {
  let payload: unknown = page();
  const inputs: { path: string; init: RequestInit }[] = [];
  const fetcher = (async (path, init) => { inputs.push({ path: String(path), init: init! }); return Response.json(payload); }) as typeof fetch;
  assert.deepEqual(await loadStudentInbox(undefined, undefined, fetcher), { kind: "ready", value: page() });
  await loadStudentInbox("opaque-cursor", undefined, fetcher);
  assert.equal(inputs[0]!.path, "/api/student/inbox");
  assert.deepEqual([inputs[0]!.init.method, inputs[0]!.init.credentials, inputs[0]!.init.cache, inputs[0]!.init.redirect], ["POST", "same-origin", "no-store", "error"]);
  const first = JSON.parse(String(inputs[0]!.init.body)), second = JSON.parse(String(inputs[1]!.init.body));
  assert.ok(first.requestId && first.requestId !== second.requestId);
  assert.equal(second.cursor, "opaque-cursor");
  const item = page().courses[0]!.items[0]!;
  for (const invalid of [null, {}, page({ courses: [{ courseKey: COURSE, state: "known", items: [{ ...item, classification: "휴강" } as never] }] }),
    page({ courses: [{ courseKey: COURSE, state: "known", items: Array.from({ length: 17 }, (_, index) => ({ ...item, artifactId: "raw/" + index })) }] }),
    page({ courses: [page().courses[0]!, page().courses[0]!] })]) {
    payload = invalid;
    assert.deepEqual(await loadStudentInbox(undefined, undefined, fetcher), { kind: "unavailable" });
  }
  for (const [status, kind] of [[401, "unauthorized"], [403, "unauthorized"], [409, "changed"], [503, "unavailable"]] as const) {
    assert.deepEqual(await loadStudentInbox(undefined, undefined, (async () => new Response(null, { status })) as typeof fetch), { kind });
  }
});

test("shared inbox and tray renderer escapes titles, marks first collection and offers only explicit body/paging reads", () => {
  const vm = model(page({ cursor: "next" })), html = studentInboxHtml(vm);
  assert.match(html, /첫 수집/);
  assert.match(html, /전체 모름/);
  assert.match(html, /&lt;script&gt;/);
  assert.doesNotMatch(html, /<script>|파생 · 근거|본문 확인|data-act=|data-do=/);
  assert.match(html, /분류 모름/);
  assert.match(html, /data-student-inbox-source=/);
  assert.match(html, /data-student-inbox-next/);
  assert.match(html, /본문 열기/);
});

test("explicit continuation merges original revisions once and stops at eight pages with an unknown total", async () => {
  let calls = 0;
  const source = createLiveSource({} as HTMLElement, async () => ({ kind: "view", view: CONNECTED }), undefined, undefined, undefined, async () => {
    const index = ++calls, item = page().courses[0]!.items[0]!;
    return { kind: "ready", value: page({ courses: [{ courseKey: COURSE, state: "known", items: [{ ...item, artifactId: "raw/" + index }] },
      { courseKey: OTHER, state: "known", items: [] }], cursor: "page-" + index }) };
  });
  source.overview(READY); await source.load();
  for (let count = 0; count < 10; count++) await source.loadMoreInbox();
  assert.equal(calls, 8);
  const read = source.snapshot().inbox;
  assert.ok(read?.kind === "ready");
  assert.equal(read.value.courses[0]!.items.length, 8);
  assert.equal(read.capped, true);
  const vm = model(read.value, { inbox: read });
  assert.equal(vm.inboxRead?.count, null);
  assert.equal(vm.inboxRead?.more, false);
  assert.match(vm.availability.inbox.reason, /앞부분만 표시/);
});

test("a failed continuation keeps already read items uncertain, while authorization loss removes them", async () => {
  let calls = 0;
  const replies: StudentInboxRead[] = [{ kind: "ready", value: page({ cursor: "next" }) }, { kind: "unavailable" }, { kind: "unauthorized" }];
  const source = createLiveSource({} as HTMLElement, async () => ({ kind: "view", view: CONNECTED }), undefined, undefined, undefined, async () => replies[calls++]!);
  await source.load(); await source.loadMoreInbox();
  const retained = source.snapshot().inbox;
  assert.ok(retained?.kind === "ready" && retained.moreError);
  assert.equal(retained.value.courses[0]!.items.length, 1);
  await source.loadMoreInbox();
  assert.deepEqual(source.snapshot().inbox, { kind: "unauthorized" });
});

class DialogNode extends EventTarget {
  open = false; textContent = ""; hidden = false; isConnected = true;
  nodes = new Map<string, DialogNode>();
  querySelector(selector: string) { return this.nodes.get(selector) ?? null; }
  showModal() { this.open = true; }
  replaceChildren(...children: { textContent: string }[]) { this.textContent = children.map(child => child.textContent).join(""); }
  close() { this.open = false; this.dispatchEvent(new Event("close")); }
  focus() {}
}
test("the existing original dialog reads on explicit open and clears held and displayed bodies across account epochs", async () => {
  const add = new DialogNode(), source = new DialogNode(), material = new DialogNode(), form = new DialogNode();
  add.nodes.set("form", form);
  for (const key of [".lms-source__meta", ".lms-source__text", ".lms-source__note"]) source.nodes.set(key, new DialogNode());
  for (const key of [".lms-dialog__body", ".lms-dialog__title"]) material.nodes.set(key, new DialogNode());
  const nodes = new Map([["#lms-add-dialog", add], ["#lms-source-dialog", source], ["#lms-material-dialog", material]]);
  const doc = { querySelector: (key: string) => nodes.get(key), querySelectorAll: () => [], activeElement: null,
    createTextNode: (text: string) => ({ textContent: text }) } as unknown as Document;
  const priorElement = globalThis.HTMLElement;
  Object.assign(globalThis, { HTMLElement: DialogNode });
  let vm: ViewModel = model(page(), { inboxEpoch: 1 });
  const responses: ((response: Response) => void)[] = [], bodies: Record<string, unknown>[] = [];
  const fetcher = (async (path, init) => {
    assert.equal(path, "/api/student/course-notices");
    bodies.push(JSON.parse(String(init?.body)));
    return new Promise<Response>(resolve => responses.push(resolve));
  }) as typeof fetch;
  try {
    const dialogs = createDialogs(doc, () => vm, () => ({} as Actions), fetcher);
    assert.equal(bodies.length, 0);
    dialogs.openSource({ sourceId: vm.inbox[0]!.sourceId });
    assert.equal(source.open, true);
    assert.equal(bodies[0]?.action, "read");
    assert.equal(bodies[0]?.courseKey, COURSE);
    assert.equal(bodies[0]?.artifactId, "student/synthetic/raw/a");
    vm = model(page(), { inboxEpoch: 2 }); dialogs.refresh();
    assert.equal(source.open, false);
    responses[0]!(Response.json({ title: "old", body: "prior-account-body" })); await tick();
    assert.equal(source.querySelector(".lms-source__text")!.textContent, "");
    dialogs.openSource({ sourceId: vm.inbox[0]!.sourceId });
    // U59: the original reads as its text projection; a script never runs and never shows.
    responses[1]!(Response.json({ title: "current", body: "<script>alert(1)</script><p>plain original</p>" })); await tick();
    assert.equal(source.querySelector(".lms-source__text")!.textContent, "plain original");
    vm = model(null); dialogs.refresh();
    assert.equal(source.open, false);
    assert.equal(source.querySelector(".lms-source__text")!.textContent, "");
  } finally { Object.assign(globalThis, { HTMLElement: priorElement }); }
});

test("an item the school deleted is a 학교에서 삭제됨 row with its stored body, never counted as news", async () => {
  const base = page().courses[0]!.items[0]!;
  const value = page({ baseline: false, courses: [
    { courseKey: COURSE, state: "known", removals: "known", items: [
      { ...base, title: "합성 시험 공지", artifactId: "student/synthetic/raw/gone", revisionId: "rev9", removed: true }] },
    { courseKey: OTHER, state: "known", removals: "unknown", items: [] },
  ] });
  const read = await loadStudentInbox(undefined, undefined, async () => Response.json(value));
  assert.equal(read.kind, "ready");
  const vm = model(value);
  assert.equal(vm.inboxRead?.label, "새 소식 0건 · 학교에서 삭제됨 1건");
  assert.equal(vm.inboxRead?.count, 0, "a deletion is not a new item");
  const row = vm.inbox.find(entry => entry.removed)!;
  assert.equal(row.source.chip, "학교에서 삭제됨");
  assert.deepEqual(row.source.readRef, { courseKey: COURSE, artifactId: "student/synthetic/raw/gone", revisionId: "rev9", epoch: 0 });
  assert.match(vm.availability.inbox.reason, /마지막 수집에서 추가되거나 바뀐 원문과 학교 목록에서 사라진 원문이에요\./);
  assert.match(vm.availability.inbox.reason, /1개 과목은 삭제 여부를 아직 몰라요/);
  const html = studentInboxHtml(vm);
  assert.match(html, /<article class="lms-inbox-entry lms-inbox-removed"><p class="t-cap">과목 A · 공지 · <b>학교에서 삭제됨<\/b><\/p><h3 class="t-title">합성 시험 공지<\/h3>/);
  assert.match(html, /저장된 마지막 원문은 지우지 않고 남겨 두었어요/);
  assert.match(html, /data-student-inbox-source="[^"]*gone[^"]*">본문 열기</);
  assert.doesNotMatch(html.slice(html.indexOf("lms-inbox-removed")), /분류 모름|data-inbox-evidence/);
  const assignment = model(page({ baseline: false, courses: [{ courseKey: COURSE, state: "known", removals: "known", items: [
    { ...base, kind: "assignment", dueAt: "2026-12-05T14:59:59Z", removed: true }] }, { courseKey: OTHER, state: "known", items: [] }] }));
  assert.equal(assignment.inbox[0]!.dday, null, "a deleted assignment's deadline is never counted down");
  assert.doesNotMatch(studentInboxHtml(assignment), /LMS 마감|D-/);
});

// DP04.58: a live update (since #1562 a usage re-read after a paid draft) can re-render the view while a dialog is open,
// replacing the opener with a new element. Closing the dialog must put focus on what now stands in the opener's place,
// or on the view's heading when the item is gone, never on <body>. A minimal tree: a view section, a region, buttons.
class Node58 extends DialogNode {
  kids: Node58[] = []; parent: Node58 | null = null; attrs = new Map<string, string>(); tabIndex = 0;
  constructor(public tagName: string, attrs: Record<string, string> = {}, public owner?: { active: unknown }) {
    super(); // connected while its chain of parents reaches the document root, like a real node
    Object.defineProperty(this, "isConnected", { get: (): boolean => this.parent ? this.parent.isConnected : this.tagName === "HTML" });
    for (const [k, v] of Object.entries(attrs)) this.attrs.set(k, v);
  }
  get id() { return this.attrs.get("id") ?? ""; }
  get parentElement() { return this.parent; }
  append(...kids: Node58[]) { for (const kid of kids) { kid.parent = this; this.kids.push(kid); } }
  replace(old: Node58, next: Node58) { this.kids[this.kids.indexOf(old)] = next; next.parent = this; old.parent = null; }
  getAttributeNames() { return [...this.attrs.keys()]; }
  getAttribute(name: string) { return this.attrs.get(name) ?? null; }
  hasAttribute(name: string) { return name === "tabindex" ? this.attrs.has("tabindex") : this.attrs.has(name); }
  getClientRects() { return this.isConnected ? [{}] : []; }
  matches(selector: string): boolean {
    return selector.split(",").map(s => s.trim()).some(s => s === "[id]" ? !!this.id : s === ".view[id]" ? this.attrs.get("class") === "view" && !!this.id
      : s === ".view" ? this.attrs.get("class") === "view" : s === "[role=heading]" ? this.attrs.get("role") === "heading" : s.toUpperCase() === this.tagName);
  }
  closest(selector: string): Node58 | null { return this.matches(selector) ? this : this.parent?.closest(selector) ?? null; }
  all(): Node58[] { return this.kids.flatMap(kid => [kid, ...kid.all()]); }
  querySelectorAll(selector: string): Node58[] { return this.all().filter(node => node.matches(selector)); }
  override querySelector(selector: string): DialogNode | null { return super.querySelector(selector) ?? this.all().find(node => node.matches(selector)) ?? null; }
  override focus() { if (this.owner) this.owner.active = this; }
}

test("a dialog closed after its opener was re-rendered returns focus to its stand-in, or to the view heading (DP04.58)", async () => {
  const focus: { active: unknown } = { active: null };
  const node = (tag: string, attrs: Record<string, string> = {}) => new Node58(tag, attrs, focus);
  const html = node("HTML"), view = node("SECTION", { class: "view", id: "v-today" }), heading = node("H2"), region = node("DIV", { id: "c-inbox" });
  const add = node("DIALOG"), source = node("DIALOG"), material = node("DIALOG"), form = node("FORM");
  add.nodes.set("form", form);
  for (const key of [".lms-source__meta", ".lms-source__text", ".lms-source__note"]) source.nodes.set(key, node("P"));
  for (const key of [".lms-dialog__body", ".lms-dialog__title"]) material.nodes.set(key, node("DIV"));
  html.append(view, add, source, material); view.append(heading, region);
  const dialogsById = new Map([["#lms-add-dialog", add], ["#lms-source-dialog", source], ["#lms-material-dialog", material]]);
  const doc = { querySelector: (key: string) => dialogsById.get(key) ?? null, querySelectorAll: (s: string) => s === "[data-lms-close]" ? [] : html.querySelectorAll(s),
    getElementById: (id: string) => html.all().find(n => n.id === id) ?? null, get activeElement() { return focus.active; }, body: node("BODY"),
    createTextNode: (text: string) => ({ textContent: text }) } as unknown as Document;
  const priorElement = globalThis.HTMLElement;
  Object.assign(globalThis, { HTMLElement: Node58 });
  const vm = model(page());
  const fetcher = (async () => new Promise<Response>(() => {})) as unknown as typeof fetch;
  try {
    const dialogs = createDialogs(doc, () => vm, () => ({} as Actions), fetcher);
    const key = { "data-student-inbox-source": vm.inbox[0]!.sourceId };
    const opener = node("BUTTON", key), other = node("BUTTON", { "data-student-inbox-source": "another-item" });
    region.append(other, opener);
    // each shared dialog: the opener is replaced by an identical new one while it is open
    for (const [name, open, dialog] of [["원문 보기", () => dialogs.openSource({ sourceId: vm.inbox[0]!.sourceId }), source],
      ["자료 추가", () => dialogs.openAdd(), add]] as const) {
      const before = region.kids.find(kid => kid.attrs.get("data-student-inbox-source") === key["data-student-inbox-source"])!;
      before.focus(); open();
      const after = node("BUTTON", key); region.replace(before, after);
      dialog.close();
      assert.equal(focus.active, after, `${name}: focus is on the re-rendered opener, found by what it opens`);
    }
    // the item left the list while the dialog was open: the view's heading takes focus, never <body>
    const last = region.kids.find(kid => kid.attrs.get("data-student-inbox-source") === key["data-student-inbox-source"])!;
    last.focus(); dialogs.openSource({ sourceId: vm.inbox[0]!.sourceId });
    region.kids.splice(region.kids.indexOf(last), 1); last.parent = null;
    source.close();
    assert.equal(focus.active, heading, "the view heading takes focus when the item is gone");
    assert.equal(heading.tabIndex, -1, "the heading is focusable without entering the tab order");
    // an opener still in place is focused exactly as before
    other.focus(); dialogs.openAdd(); add.close();
    assert.equal(focus.active, other);
  } finally { Object.assign(globalThis, { HTMLElement: priorElement }); }
});

test("U91: an image-only notice row says it is an image to check in the LMS, never 분류 모름 or empty", () => {
  const base = page().courses[0]!.items[0]!;
  const vm = model(page({ courses: [{ courseKey: COURSE, state: "known", items: [
    { ...base, title: "시험 포스터", unreadable: "image" }, { ...base, title: "영상 안내", artifactId: "student/synthetic/raw/v", unreadable: "media" }] },
    { courseKey: OTHER, state: "known", items: [] }] }));
  const html = studentInboxHtml(vm);
  const poster = html.slice(html.indexOf("시험 포스터")), video = html.slice(html.indexOf("영상 안내"));
  assert.match(poster, /^시험 포스터<\/h3><p class="t-cap">본문이 이미지로만 되어 있어요 · LMS에서 확인해 주세요<\/p>/);
  assert.match(video, /^영상 안내<\/h3><p class="t-cap">본문이 영상이나 첨부 미디어로만 되어 있어요 · LMS에서 확인해 주세요<\/p>/);
  assert.doesNotMatch(html, /분류 모름/);
  assert.equal(vm.inbox[0]!.summary, "본문이 이미지로만 되어 있어요 · LMS에서 확인해 주세요");
});
