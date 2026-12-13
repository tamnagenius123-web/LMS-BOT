import assert from "node:assert/strict";
import test from "node:test";
import type { ArtifactRef } from "../packages/contracts/src/artifacts.js";
import type { RawItem } from "../packages/contracts/src/collection.js";
import type {
  CalendarDecisionData, CalendarEventData, DecideCalendarEventInput, DecideCalendarEventOutput,
} from "../packages/contracts/src/digest.js";
import type { AuthContext, GatewayResult } from "../packages/contracts/src/gateway.js";
import { dispatchAction } from "../packages/core/src/action-gateway.js";
import { hashValue } from "../packages/core/src/collection.js";
import { MemoryObjectStore } from "../packages/vault/src/memory-object-store.js";
import { ObjectAudit } from "../packages/vault/src/object-audit.js";
import { VaultStore } from "../packages/vault/src/vault-store.js";
import { CalendarStore, calendarListAction } from "../workers/digest/src/calendar.js";
import { CalendarDecisionStore, calendarDecideAction } from "../workers/digest/src/calendar-decision.js";
import { NoticeDigestStore } from "../workers/digest/src/notice-digest.js";

// DP04.34 (F4-R2, F4-R9): the student decides proposed calendar events. Decisions live on their own chain beside the
// event; the event, its source and calendar-apply's status are never rewritten. Synthetic fixtures only.
const NOW = "2026-11-29T00:00:00Z";
const AUTH: AuthContext = { tenantId: "tenant-a", userId: "user-a", enabledCapabilities: ["read-source", "write-internal"] };
const COURSE = "2099-1/SYN-101/01";

function setup() {
  const objects = new MemoryObjectStore(), vault = new VaultStore(objects), audit = new ObjectAudit(objects);
  const deps = { vault, now: () => NOW, release: "test" };
  const digests = new NoticeDigestStore(deps), calendar = new CalendarStore(deps), decisions = new CalendarDecisionStore(deps);
  const decide = calendarDecideAction(decisions), list = calendarListAction(calendar, decisions);
  const publish = async (itemId: string, body: string): Promise<ArtifactRef> => {
    const data: RawItem = { tenantId: "tenant-a", sourceId: "syn-source", courseKey: COURSE, itemId, modifiedAt: "2026-11-25T09:00:00+09:00",
      kind: "notice", body, title: "일정 안내", sourceLocator: `fixture://notice/${itemId}`, bodyFetched: true, attachments: [] };
    const contentHash = await hashValue(data), artifactId = `raw/syn-source/${itemId}`;
    const ref: ArtifactRef = { tenantId: "tenant-a", artifactId, revisionId: contentHash };
    await vault.putArtifact({ schemaVersion: "1", ...ref, kind: "RawItem", courseKey: COURSE, observedAt: NOW, contentHash,
      provenance: { state: "original", sourceLocator: `fixture://notice/${itemId}` }, state: "complete",
      producer: { pluginId: "lms-watch", version: "0.1.0", runId: "fixture", release: "test" }, inputRefs: [], evidenceRefs: [], data });
    await vault.commitHead(ref, (await vault.readHeadEntry("tenant-a", artifactId))?.artifact.revisionId ?? null);
    return ref;
  };
  /** Publish, extract and apply a notice; return its first event's head ref and data. */
  const applyBody = async (itemId: string, body: string) => {
    const extracted = await digests.extract({ tenantId: "tenant-a", userId: "user-a", runId: "run-1", source: await publish(itemId, body) });
    assert.equal(extracted.status, "extracted"); if (extracted.status !== "extracted") throw new Error("extract");
    const applied = await calendar.apply({ tenantId: "tenant-a", userId: "user-a", runId: "run-1", digest: extracted.digest });
    assert.equal(applied.status, "applied"); if (applied.status !== "applied") throw new Error("apply");
    const ref = applied.changes[0]!.event;
    return { ref, data: (await vault.readRevision(ref))!.data as CalendarEventData };
  };
  // U118: a press that names no decisionBase is a fresh tab's: it was shown the decision chain's current head.
  const freshBase = async (event: ArtifactRef) => (await vault.readHeadEntry("tenant-a", "calendar-decisions/" + event.artifactId))?.artifact.revisionId ?? null;
  const call = async (input: Omit<DecideCalendarEventInput, "tenantId" | "userId" | "runId" | "decisionBase"> & { decisionBase?: string | null }, requestId: string) =>
    dispatchAction(AUTH, { tenantId: "tenant-a", pluginId: decide.manifest.id, actionId: decide.id, requestId, resourceRefs: [input.event],
      input: { tenantId: "tenant-a", userId: "user-a", runId: "run-1", ...input,
        decisionBase: input.decisionBase === undefined ? await freshBase(input.event) : input.decisionBase } }, decide, audit, () => NOW) as Promise<GatewayResult<DecideCalendarEventOutput>>;
  const readList = async () => {
    const r = await dispatchAction(AUTH, { tenantId: "tenant-a", pluginId: list.manifest.id, actionId: list.id, requestId: "list-" + Math.random(),
      resourceRefs: [], input: { tenantId: "tenant-a", userId: "user-a" } }, list, audit, () => NOW);
    assert.ok(r.ok); if (!r.ok) throw new Error("list");
    return r.value;
  };
  return { vault, applyBody, call, readList, publish };
}
const decided = (r: GatewayResult<DecideCalendarEventOutput>): CalendarDecisionData => {
  assert.ok(r.ok, JSON.stringify(r)); if (!r.ok) throw new Error();
  assert.equal(r.value.status, "decided", JSON.stringify(r.value)); if (r.value.status !== "decided") throw new Error();
  return r.value.detail;
};

test("a student confirms a flagged proposal on the candidate's own date; the event and its status stay untouched", async () => {
  const h = setup();
  const ev = await h.applyBody("item-1", "시험은 12월 3일 2시에 봅니다."); // time-unresolved
  assert.equal(ev.data.status, "proposed");
  const d = decided(await h.call({ event: ev.ref, decision: "confirm", date: "2026-12-03" }, "req-1"));
  assert.deepEqual([d.decision, d.date, d.time, d.eventKey], ["confirmed", "2026-12-03", null, ev.data.eventKey]);
  assert.deepEqual(d.open, ["time-unresolved"], "what the source left open travels with the student's confirmation");
  assert.deepEqual(d.event, ev.ref);
  // the event chain is unchanged: same head, same status
  assert.equal((await h.vault.readHeadEntry("tenant-a", ev.ref.artifactId))!.artifact.revisionId, ev.ref.revisionId);
  const page = await h.readList();
  assert.equal(page.events[0]!.status, "proposed", "calendar-apply's own status is not overwritten");
  assert.deepEqual(page.heads![0]!.event, ev.ref);
  assert.equal(page.heads![0]!.decision?.decision, "confirmed");
  assert.equal(page.heads![0]!.decisionStale, false);
});

test("a date the candidate does not name, an unresolved candidate, and an automatic or cancelled event are refused", async () => {
  const h = setup();
  const flagged = await h.applyBody("item-1", "과제는 12월 3일 자정까지 제출하세요.");
  assert.match(JSON.stringify((await h.call({ event: flagged.ref, decision: "confirm", date: "2026-12-05" }, "r1"))), /names no such date|refused/);
  const unresolved = await h.applyBody("item-2", "자세한 일정은 다음 시간에 안내하겠습니다.");
  const r2 = await h.call({ event: unresolved.ref, decision: "confirm" }, "r2");
  assert.ok(r2.ok && r2.value.status === "refused" && /names no date/.test(r2.value.reason), JSON.stringify(r2));
  // dismissing an unresolved proposal is allowed: the student sets it aside
  assert.equal(decided(await h.call({ event: unresolved.ref, decision: "dismiss" }, "r3")).decision, "dismissed");
  const auto = await h.applyBody("item-3", "과제 제출 마감은 12월 7일(월) 오후 11시 59분까지입니다.");
  assert.equal(auto.data.status, "confirmed");
  const r4 = await h.call({ event: auto.ref, decision: "confirm", date: "2026-12-07" }, "r4");
  assert.ok(r4.ok && r4.value.status === "refused" && /only a proposed event/.test(r4.value.reason), JSON.stringify(r4));
});

test("a decision on a revision that is no longer the head is refused with the current revision; a stale decision stops applying", async () => {
  const h = setup();
  const v1 = await h.applyBody("item-1", "시험은 12월 3일 2시에 봅니다.");
  decided(await h.call({ event: v1.ref, decision: "confirm", date: "2026-12-03" }, "a"));
  const v2 = await h.applyBody("item-1", "시험은 12월 4일 2시에 봅니다."); // the notice changed
  assert.equal(v2.ref.artifactId, v1.ref.artifactId);
  assert.notEqual(v2.ref.revisionId, v1.ref.revisionId);
  const moved = await h.call({ event: v1.ref, decision: "dismiss" }, "b");
  assert.ok(moved.ok); if (!moved.ok) return;
  assert.deepEqual(moved.value, { status: "moved", current: v2.ref });
  const page = await h.readList();
  assert.deepEqual([page.heads![0]!.decision, page.heads![0]!.decisionStale], [null, true]);
});

test("undo returns to 제안, a repeated press is never applied twice, and history stays on the chain", async () => {
  const h = setup();
  const ev = await h.applyBody("item-1", "과제는 12월 3일 자정까지 제출하세요.");
  // a retried press resends the same body, decisionBase included
  const first = await h.call({ event: ev.ref, decision: "confirm", date: "2026-12-03", decisionBase: null }, "press-1");
  const replay = await h.call({ event: ev.ref, decision: "confirm", date: "2026-12-03", decisionBase: null }, "press-1");
  assert.deepEqual(replay, first, "the same request key is answered from its audit row");
  const again = await h.call({ event: ev.ref, decision: "confirm", date: "2026-12-03" }, "press-2");
  assert.ok(first.ok && again.ok && first.value.status === "decided" && again.value.status === "decided");
  if (!(first.ok && again.ok && first.value.status === "decided" && again.value.status === "decided")) return;
  assert.deepEqual(again.value.decision, first.value.decision, "an identical decision adds no revision");
  const undone = decided(await h.call({ event: ev.ref, decision: "undo" }, "press-3"));
  assert.equal(undone.decision, "none");
  assert.equal((await h.readList()).heads![0]!.decision, null, "undo reads back as no decision");
  const head = await h.vault.readHeadEntry("tenant-a", "calendar-decisions/" + ev.ref.artifactId);
  const prior = await h.vault.readRevision({ tenantId: "tenant-a", artifactId: "calendar-decisions/" + ev.ref.artifactId,
    revisionId: (head!.artifact.data as CalendarDecisionData).supersedesRevision! });
  assert.equal((prior!.data as CalendarDecisionData).decision, "confirmed", "the confirmation stays readable on the chain");
  assert.equal(head!.artifact.provenance.state, "user-confirmed");
});

test("a conflict proposal records the holding event as what was open", async () => {
  const h = setup();
  await h.applyBody("item-1", "과제 제출 마감은 12월 7일(월) 오후 11시 59분까지입니다.");
  const second = await h.applyBody("item-2", "과제 제출 마감은 12월 7일(월) 오후 11시 59분까지입니다.");
  assert.equal(second.data.status, "proposed");
  const d = decided(await h.call({ event: second.ref, decision: "confirm", date: "2026-12-07" }, "c"));
  assert.deepEqual(d.open, [`conflict:${COURSE}#item-1#0`]);
  assert.equal(d.time, "23:59");
});

// U118 (from the DP04.46 two-tab probe, 8b8257da): a decision names the decision revision its row was shown
// (decisionBase, null for none). One made in a tab that never saw the other tab's newer decision is refused as
// "changed" with the current decision; it never silently replaces it. A matching decision stays idempotent.
test("U118: a stale tab's decision does not replace the other tab's newer one; it is told what stands now", async () => {
  const h = setup();
  const ev = await h.applyBody("item-1", "시험은 12월 3일 2시에 봅니다.");
  const seen = (await h.readList()).heads!.find(x => x.event.artifactId === ev.ref.artifactId)! as { decisionRevision?: string | null };
  assert.equal(seen.decisionRevision, null, "both tabs read the proposal undecided");
  const a = decided(await h.call({ event: ev.ref, decision: "confirm", date: "2026-12-03", decisionBase: null }, "req-a"));
  const b = await h.call({ event: ev.ref, decision: "dismiss", decisionBase: null }, "req-b");
  assert.ok(b.ok);
  if (!b.ok) return;
  assert.equal(b.value.status, "changed", JSON.stringify(b.value));
  if (b.value.status !== "changed") return;
  assert.deepEqual(b.value.current, a, "B is given A's confirmation to show");
  const head = (await h.readList()).heads!.find(x => x.event.artifactId === ev.ref.artifactId)! as { decision: CalendarDecisionData | null; decisionRevision?: string | null };
  assert.equal(head.decision?.decision, "confirmed", "A's confirmation stands");
  assert.equal(b.value.decisionRevision, head.decisionRevision, "B learns the revision to base its next press on");
  const undo = await h.call({ event: ev.ref, decision: "undo", decisionBase: null }, "req-b-undo");
  assert.ok(undo.ok && undo.value.status === "changed", "a stale undo is refused the same way");
  // B, now showing A's decision, decides on that base: accepted
  const fresh = decided(await h.call({ event: ev.ref, decision: "dismiss", decisionBase: head.decisionRevision! }, "req-b-fresh"));
  assert.equal(fresh.decision, "dismissed");
});

test("U118: the same decision from a stale tab is idempotent, not refused", async () => {
  const h = setup();
  const ev = await h.applyBody("item-1", "시험은 12월 3일 2시에 봅니다.");
  const a = decided(await h.call({ event: ev.ref, decision: "confirm", date: "2026-12-03", decisionBase: null }, "req-a"));
  assert.deepEqual(decided(await h.call({ event: ev.ref, decision: "confirm", date: "2026-12-03", decisionBase: null }, "req-b")), a);
});
