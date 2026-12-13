import assert from "node:assert/strict";
import test from "node:test";
import { bindLiveVisibility, bindUsageDay, createLiveSource } from "../apps/web/src/live/source.js";
import { loadStudentUsage, PAID_ACTION_FINISHED_EVENT, usageView, type UsageRead } from "../apps/web/src/live/usage.js";
import { askNotebookQuestion } from "../apps/web/src/memory/course-search.js";
import { mountAssignmentDraft } from "../apps/web/src/live/assignment-draft.js";
import type { StudentUsage } from "../packages/contracts/src/student-usage.js";

const unmetered: StudentUsage = { day: "2026-12-02", metered: false, spentUSD: 0, heldUSD: 0, capUSD: 5,
  capSource: "default", capReached: false, byRoute: {} };
const settled: StudentUsage = { ...unmetered, metered: true, spentUSD: 0.01025, heldUSD: 0.2, capUSD: 3, capSource: "explicit",
  byRoute: { generation: 0.01025 } };

test("usage GET sends only the session cookie and renders the server day, settled, reserved and configured cap", async () => {
  const read = await loadStudentUsage(async (url, init) => {
    assert.equal(url, "/api/student/usage");
    assert.equal(init?.method, "GET");
    assert.equal(init?.credentials, "same-origin");
    assert.equal(init?.cache, "no-store");
    assert.equal(init?.redirect, "error");
    assert.equal(init?.body, undefined);
    return Response.json(settled);
  });
  const { availability, usage } = usageView(read);
  assert.equal(availability.state, "ok");
  for (const text of ["2026-12-02", "정산 US$0.01025", "예약 US$0.20", "일일 한도 US$3.00 (설정된 한도)", "텍스트 생성 US$0.01025"]) {
    assert.ok(availability.reason.includes(text), text);
  }
  assert.equal(usage.limit, "US$3.00");
  const noCharges = usageView({ status: "ready", value: unmetered });
  assert.equal(noCharges.availability.state, "ok");
  assert.match(noCharges.availability.reason, /유료 호출 없음 · 일일 한도 US\$5\.00 \(기본 한도\)/);
  assert.equal(noCharges.usage.held, undefined, "no ledger, no reserved figure");
  assert.equal(noCharges.usage.capReached, undefined);
  const stopped = usageView({ status: "ready", value: { ...settled, capSource: "default", capUSD: 5, capReached: true } }).usage;
  assert.equal(stopped.capLabel, "기본 한도");
  assert.equal(stopped.capReached, "일일 한도에 닿아 유료 호출이 멈췄어요 · 한도는 2026-12-03 0시(한국 시간)에 다시 채워져요");
});

test("missing authorization, outages and invalid usage payloads never display a zero balance", async () => {
  for (const [status, expected] of [[401, "signed-out"], [403, "forbidden"], [503, "unavailable"]] as const) {
    const read = await loadStudentUsage(async () => new Response(null, { status }));
    assert.equal(read.status, expected);
    assert.equal(usageView(read).availability.state, "unavailable");
    assert.doesNotMatch(usageView(read).availability.reason, /유료 호출 없음|US\$/);
  }
  assert.equal((await loadStudentUsage(async () => Response.json({ ...unmetered, spentUSD: 2 }))).status, "unavailable");
});

test("late usage cannot reappear after an account change, pagehide or session loss", async () => {
  const replies: ((u: UsageRead) => void)[] = [];
  const source = createLiveSource({} as HTMLElement, async () => ({ kind: "unavailable" }), undefined,
    () => new Promise(resolve => replies.push(resolve)));
  await source.load();
  source.account("changing");
  const ready = { status: "ready", value: settled } as const;
  replies.shift()!(ready); await Promise.resolve();
  assert.equal(source.snapshot().usage, undefined);
  source.account("changed");
  replies.shift()!(ready); await Promise.resolve();
  assert.deepEqual(source.snapshot().usage, ready);
  source.refresh();
  source.suspend();
  replies.shift()!(ready); await Promise.resolve();
  assert.equal(source.snapshot().usage, undefined);
  source.resume();
  source.overview({ status: "sign_in_required" });
  replies.shift()!(ready); await Promise.resolve();
  assert.deepEqual(source.snapshot().usage, { status: "signed-out" });
});

test("a foreground tab re-reads usage after the session cookie changed in another tab", async () => {
  const doc = Object.assign(new EventTarget(), { hidden: false });
  const pending: ((u: UsageRead) => void)[] = [];
  const source = createLiveSource({} as HTMLElement, async () => ({ kind: "unavailable" }), undefined,
    () => new Promise(resolve => pending.push(resolve)));
  bindLiveVisibility(doc as Document, source);
  await source.load();
  pending.shift()!({ status: "ready", value: settled }); await Promise.resolve();
  source.refresh();
  const delayedA = pending.shift()!;
  doc.hidden = true; doc.dispatchEvent(new Event("visibilitychange"));
  assert.equal(source.snapshot().usage, undefined);
  doc.hidden = false; doc.dispatchEvent(new Event("visibilitychange"));
  source.overview({ status: "ready", courses: [{ id: "B", name: "B", room: null, schedule: null }], updatedAt: null });
  delayedA({ status: "ready", value: settled }); await Promise.resolve();
  assert.deepEqual(source.snapshot().usage, { status: "loading" });
  pending.shift()!({ status: "ready", value: unmetered }); await Promise.resolve();
  assert.deepEqual(source.snapshot().usage, { status: "ready", value: unmetered });
});

// U75: the card stays current. Usage is read again after a paid action finishes and at the KST day change; a re-read that
// fails keeps the last reading and says it may be out of date, so 남음 is never silently higher than the truth.
const afterDraft: StudentUsage = { ...settled, spentUSD: 0.5, byRoute: { generation: 0.5 } };

test("a paid action's finish re-reads usage in place; a failed re-read keeps the last value and says so", async () => {
  const answers: UsageRead[] = [{ status: "ready", value: settled }, { status: "ready", value: afterDraft }, { status: "unavailable" }];
  let reads = 0;
  const source = createLiveSource({} as HTMLElement, async () => ({ kind: "unavailable" }), undefined,
    async () => { reads++; return answers.shift()!; });
  await source.load(); await Promise.resolve();
  assert.deepEqual(source.snapshot().usage, { status: "ready", value: settled });
  const seen: (UsageRead | undefined)[] = [];
  source.subscribe(() => seen.push(source.snapshot().usage));
  await source.refreshUsage();
  assert.equal(reads, 2);
  assert.ok(!seen.some(u => u?.status === "loading"), "the card is not blanked to 확인 중 while it re-reads");
  assert.deepEqual(source.snapshot().usage, { status: "ready", value: afterDraft });
  assert.match(usageView(source.snapshot().usage).availability.reason, /정산 US\$0\.50/);
  await source.refreshUsage();
  const kept = source.snapshot().usage;
  assert.equal(kept?.status, "ready");
  assert.deepEqual(kept?.status === "ready" && kept.value, afterDraft, "the last reading stays, never a zero");
  const view = usageView(kept);
  assert.equal(view.usage.spent, "US$0.50");
  assert.match(view.usage.stale ?? "", /최신 사용량을 다시 읽지 못했어요/);
  assert.match(view.availability.reason, /최신이 아닐 수 있어요/);
  assert.equal(usageView({ status: "ready", value: afterDraft }).usage.stale, undefined);
});

test("a usage re-read never lands across an account change, a hidden page or offline, and a sign-out replaces it", async () => {
  const replies: ((u: UsageRead) => void)[] = [];
  const source = createLiveSource({} as HTMLElement, async () => ({ kind: "unavailable" }), undefined,
    () => new Promise(resolve => replies.push(resolve)));
  await source.load();
  replies.shift()!({ status: "ready", value: settled }); await Promise.resolve();
  const late = source.refreshUsage();
  source.account("changing");
  replies.shift()!({ status: "ready", value: afterDraft }); await late;
  assert.equal(source.snapshot().usage, undefined);
  source.account("changed");
  replies.shift()!({ status: "ready", value: settled }); await Promise.resolve();
  source.offline();
  await source.refreshUsage();
  assert.equal(replies.length, 0, "offline sends no usage read");
  await source.online();
  replies.shift()!({ status: "ready", value: settled }); await Promise.resolve();
  const reread = source.refreshUsage();
  replies.shift()!({ status: "signed-out" }); await reread;
  assert.deepEqual(source.snapshot().usage, { status: "signed-out" }, "a sign-out is the truth, not a stale reading");
});

test("the KST day change re-reads usage at Seoul midnight, then every midnight after", async t => {
  t.mock.timers.enable({ apis: ["setTimeout", "Date"], now: Date.parse("2026-12-14T14:59:00Z") }); // 23:59 KST
  let reads = 0;
  const stop = bindUsageDay(globalThis as unknown as Window, { refreshUsage: async () => { reads++; }, snapshot: () => ({}) as never });
  // U139: the next midnight is scheduled once the read has settled, so each tick lets its promise run
  const tick = async (ms: number) => { t.mock.timers.tick(ms); for (let i = 0; i < 4; i++) await Promise.resolve(); };
  await tick(59_000);
  assert.equal(reads, 0, "not before midnight");
  await tick(2_000);
  assert.equal(reads, 1, "just after 00:00 KST");
  await tick(86_400_000);
  assert.equal(reads, 2, "and the next midnight");
  stop();
  await tick(86_400_000);
  assert.equal(reads, 2, "unbound");
});

test("the ask client announces a finished paid call, whatever its answer", async () => {
  const doc = new EventTarget();
  let finished = 0;
  doc.addEventListener(PAID_ACTION_FINISHED_EVENT, () => finished++);
  const pin = { notebookId: "n", sourceSetRevisionId: "r" } as Parameters<typeof askNotebookQuestion>[0];
  const g = globalThis as { document?: unknown };
  const before = g.document; g.document = doc;
  try {
    await askNotebookQuestion(pin, "q", [], async () => new Response(null, { status: 503 }));
    assert.equal(finished, 1);
    await askNotebookQuestion(pin, "q", [], async () => { throw new TypeError("network"); });
    assert.equal(finished, 2);
  } finally { g.document = before; }
});

class FakeNode extends EventTarget {
  children: FakeNode[] = []; disabled = false; hidden = false; textContent = ""; style: Record<string, string> = {};
  constructor(readonly ownerDocument: FakeDoc, readonly tag: string) { super(); }
  append(...nodes: FakeNode[]) { this.children.push(...nodes); }
  replaceChildren(...nodes: FakeNode[]) { this.children = nodes; }
  remove() {} setAttribute() {}
  closest(): null { return null; }
  find(text: string): FakeNode | undefined { return this.textContent === text ? this : this.children.map(n => n.find(text)).find(Boolean); }
}
class FakeDoc extends EventTarget { hidden = false; createElement(tag: string) { return new FakeNode(this, tag); } }

test("the draft client announces a finished paid call on its document, a refusal included", async () => {
  const doc = new FakeDoc(), dialog = doc.createElement("dialog");
  let finished = 0;
  doc.addEventListener(PAID_ACTION_FINISHED_EVENT, () => finished++);
  const answers = [new Response(null, { status: 503 })];
  mountAssignmentDraft(dialog as unknown as HTMLElement, { courseKey: "course-a", artifactId: "raw/task", revisionId: "r1" }, "본문",
    () => true, () => {}, async () => answers.shift()!);
  dialog.find("과제 원문을 내 모델에 보내 초안 만들기")!.dispatchEvent(new Event("click"));
  await new Promise<void>(resolve => setImmediate(resolve));
  assert.equal(finished, 1);
});
