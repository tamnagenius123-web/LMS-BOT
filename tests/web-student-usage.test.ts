import assert from "node:assert/strict";
import test from "node:test";
import { bindLiveVisibility, createLiveSource } from "../apps/web/src/live/source.js";
import { loadStudentUsage, usageView, type UsageRead } from "../apps/web/src/live/usage.js";
import type { StudentUsage } from "../packages/contracts/src/student-usage.js";

const unmetered: StudentUsage = { day: "2026-12-02", metered: false, spentUSD: 0, heldUSD: 0, capUSD: null, byRoute: {} };
const settled: StudentUsage = { ...unmetered, metered: true, spentUSD: 0.01025, heldUSD: 0.2, capUSD: 3, byRoute: { generation: 0.01025 } };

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
  for (const text of ["2026-12-02", "정산 US$0.01025", "예약 US$0.20", "일일 한도 US$3.00", "텍스트 생성 US$0.01025"]) {
    assert.ok(availability.reason.includes(text), text);
  }
  assert.equal(usage.limit, "US$3.00");
  const noCharges = usageView({ status: "ready", value: unmetered });
  assert.equal(noCharges.availability.state, "ok");
  assert.match(noCharges.availability.reason, /유료 호출 없음/);
  assert.doesNotMatch(JSON.stringify(noCharges), /US\$|일일 한도/);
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
