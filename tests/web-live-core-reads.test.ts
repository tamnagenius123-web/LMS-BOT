// DP04.5 post-unlock core fields. usage.held (#922): the reserved amount as its own field beside the settled spend.
// plan.agentRead (DP04.3 #945): whether the proposal record was read, so agentCount 0 is never ambiguous. The agent read
// state (#922): a failed proposal read differs from one not read yet. LiveSnapshot.offline is typed. Synthetic only.
import assert from "node:assert/strict";
import test from "node:test";
import { liveInitialState } from "../apps/web/src/core/actions.js";
import { buildLiveViewModel, type LiveModelInput } from "../apps/web/src/core/live-model.js";
import type { LiveSnapshot, StudentConnectionView, StudentOverview } from "../apps/web/src/core/types.js";
import { createLiveSource } from "../apps/web/src/live/source.js";
import { usageView } from "../apps/web/src/live/usage.js";

const VERIFIED: StudentConnectionView = { state: "connected", loginId: "synthetic", credential: "sealed",
  verification: { status: "verified", reason: null }, collection: { status: "not_started", reason: null }, updatedAt: null };
const READY: StudentOverview = { status: "ready", updatedAt: null, courses: [{ id: "c1", name: "과목 A", schedule: null, room: null }] };
const model = (patch: Partial<LiveModelInput> = {}) => buildLiveViewModel({ overview: READY, connection: VERIFIED,
  now: new Date("2026-12-02T02:00:00Z"), state: liveInitialState(), analyses: new Map(), ...patch });

test("usage.held is the reserved amount as a field, with its share of the cap; unknown when unread", () => {
  const { usage } = usageView({ status: "ready", value: { day: "2026-12-13", metered: true, spentUSD: 0.5, heldUSD: 0.25,
    capUSD: 1, byRoute: { generation: 0.5 } } as never });
  assert.equal(usage.spent, "US$0.50");
  assert.equal(usage.held, "US$0.25");
  assert.equal(usage.heldFraction, 0.25);
  assert.equal(usageView({ status: "unavailable" }).usage.held, undefined, "no reading, no held amount (never US$0)");
  const unmetered = usageView({ status: "ready", value: { day: "2026-12-13", metered: false, spentUSD: 0, heldUSD: 0, capUSD: 5, capSource: "default", capReached: false, byRoute: {} } as never });
  assert.equal(unmetered.usage.held, undefined);
});

test("plan.agentRead says whether the proposal record was read, so agentCount 0 is never ambiguous", () => {
  assert.equal(model().plan.agentRead, "unread");
  const read = model({ proposalProgress: { generationReady: true, count: 0, completed: 0, total: 0 } });
  assert.deepEqual([read.plan.agentRead, read.plan.agentCount], ["read", 0]);
  const failed = model({ proposalProgress: "unavailable" });
  assert.deepEqual([failed.plan.agentRead, failed.plan.agentCount], ["failed", 0]);
});

test("the agent area separates a failed proposal read from one not read yet", () => {
  const failed = model({ proposalProgress: "unavailable" }).availability.agent;
  const unread = model().availability.agent;
  assert.equal(failed.state, "unavailable");
  assert.match(failed.reason, /읽지 못했어요/);
  assert.notEqual(failed.reason, unread.reason);
});

test("the live source records a failed proposal read as 'unavailable' and keeps the snapshot typed (offline included)", async t => {
  t.mock.method(globalThis, "fetch", async () => new Response("", { status: 503 }));
  const source = createLiveSource({} as HTMLElement, async () => ({ kind: "view", view: VERIFIED }),
    async () => ({ rows: [], unreadCourses: 0 }), async () => ({ status: "unavailable" }),
    async () => Response.json({ drafts: [], cursor: null }));
  source.overview(READY);
  await source.load();
  await source.loadProposalProgress();
  const snapshot: LiveSnapshot = source.snapshot();
  assert.equal(snapshot.proposalProgress, "unavailable");
  source.offline();
  assert.equal(source.snapshot().offline, true);
});
