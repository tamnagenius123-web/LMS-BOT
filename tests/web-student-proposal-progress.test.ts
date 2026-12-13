import assert from "node:assert/strict";
import test from "node:test";
import { liveInitialState } from "../apps/web/src/core/actions.js";
import { buildLiveViewModel } from "../apps/web/src/core/live-model.js";
import type { LiveSnapshot, StudentConnectionView } from "../apps/web/src/core/types.js";
import { readProposalProgress } from "../apps/web/src/live/proposal-progress.js";
import { createLiveSource } from "../apps/web/src/live/source.js";

const connected: StudentConnectionView = { state: "connected", loginId: "synthetic", credential: "sealed",
  verification: {status: "verified", reason: null}, collection: {status: "not_started", reason: null}, updatedAt: null };
const overview = {status: "ready", courses: [], updatedAt: null} as const;
const data = { generationReady: true, tasks: [
  {taskId: "one", completed: 2, total: 2}, {taskId: "two", completed: 0, total: 1},
] };
const vm = (state: LiveSnapshot) => buildLiveViewModel({...state, now: new Date("2026-12-02T07:00:00Z"),
  state: liveInitialState(), analyses: new Map()});
const tick = () => new Promise<void>(resolve => setImmediate(resolve));

test("reads only the session-scoped task list and derives real progress independently of generation readiness", async () => {
  const progress = await readProposalProgress(async (url, init) => {
    assert.equal(url, "/api/student/tasks"); assert.equal(init?.method ?? "GET", "GET");
    assert.equal(init?.credentials, "same-origin"); assert.equal(init?.cache, "no-store");
    assert.equal(init?.redirect, "error"); assert.equal(init?.body, undefined);
    return Response.json(data);
  });
  assert.deepEqual(progress, { generationReady: true, count: 2, completed: 2, total: 3 });
  const model = vm({ connection: connected, overview: { ...overview, courses: [] }, proposalProgress: progress });
  assert.equal(model.plan.agentCount, 2); assert.equal(model.availability.agent.state, "ok");
  assert.match(model.availability.agent.reason, /3단계 중 2단계/);
  const noFunding = vm({connection: connected, overview: null, proposalProgress: {...progress!, generationReady: false}});
  assert.equal(noFunding.plan.agentCount, 2); assert.equal(noFunding.availability.agent.state, "unavailable");
  const newlyReady = vm({connection: connected, overview: null, proposalProgress: {generationReady: true, count: 0, completed: 0, total: 0}});
  assert.equal(newlyReady.plan.agentCount, 0); assert.equal(newlyReady.availability.agent.state, "ok");
  const signedOut = vm({ connection: connected, overview: { status: "sign_in_required" }, proposalProgress: progress });
  assert.equal(signedOut.plan.agentCount, 0); assert.equal(signedOut.availability.agent.state, "unavailable");
});

test("failed or malformed reads do not enable generation or invent completed stages", async () => {
  for (const res of [new Response(null, {status: 401}), new Response(null, {status: 503}),
    Response.json({tasks: []}), Response.json({generationReady: "yes", tasks: []}),
    Response.json({generationReady: true, tasks: [{taskId: "x", completed: 2, total: 1}]})]) {
    assert.equal(await readProposalProgress(async () => res), undefined);
  }
});

test("the real live source refreshes permissions and receipts, rejects out-of-order reads and clears them across account changes", async t => {
  const replies: ((r: Response) => void)[] = [];
  t.mock.method(globalThis, "fetch", (url: string) => {
    assert.equal(url, "/api/student/tasks");
    return new Promise<Response>(resolve => replies.push(resolve));
  });
  const source = createLiveSource({} as HTMLElement, async () => ({kind: "view", view: connected}));
  await source.load(); // connection success triggers the initial task read
  const old = replies.shift()!;
  const refresh = source.loadProposalProgress();
  replies.shift()!(Response.json(data)); await refresh;
  assert.equal(vm(source.snapshot()).availability.agent.state, "ok");
  old(Response.json({generationReady: false, tasks: []})); await tick();
  assert.equal(vm(source.snapshot()).plan.agentCount, 2);
  const previousAccount = source.loadProposalProgress(), answerA = replies.shift()!;
  source.account("changing");
  assert.equal(source.snapshot().proposalProgress, undefined);
  source.account("changed"); await tick();
  replies.shift()!(Response.json({generationReady: false, tasks: []})); await tick();
  answerA(Response.json(data)); await previousAccount;
  assert.equal(vm(source.snapshot()).plan.agentCount, 0);
  assert.equal(vm(source.snapshot()).availability.agent.state, "unavailable");
  const beforeHide = source.loadProposalProgress(), hiddenReply = replies.shift()!;
  source.suspend();
  hiddenReply(Response.json(data)); await beforeHide;
  assert.equal(source.snapshot().proposalProgress, undefined);
  source.resume(); await tick();
  replies.shift()!(Response.json(data)); await tick();
  assert.equal(vm(source.snapshot()).plan.agentCount, 2);
  source.overview({status: "forbidden"});
  assert.equal(source.snapshot().proposalProgress, undefined);
});
