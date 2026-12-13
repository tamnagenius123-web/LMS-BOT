import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { proposeExamItem, type ExamItem } from "../packages/contracts/src/exam-prep.js";
import { authorityName } from "../workers/gateway/src/durable/authority-scope.js";
import { ownerRuntime, runtimeInstanceName, sharedRuntime } from "../workers/gateway/src/durable/runtime-scope.js";
import { OWNER_TABLES } from "../workers/gateway/src/durable/runtime-owner-rows.js";
import { UserRuntimeDO, type UserRuntimeNamespaceLike } from "../workers/gateway/src/durable/user-runtime-do.js";
import { storageFixture } from "./gateway-authority-fixture.js";

// GW07 slice 1: one addressing helper for USER_RUNTIME, and the bounded read-through that moves an app tenant's
// owner-scoped rows from the shared instance into that tenant's shard.
const tenantA = "app:" + "a".repeat(32), tenantB = "app:" + "b".repeat(32);
const ownerA = { tenantId: tenantA, userId: tenantA }, ownerB = { tenantId: tenantB, userId: tenantB };
const run = (attemptId: string) => ({ attemptId, taskType: "assignment-draft", outcome: "success" as const, failureCause: null,
  route: "generation", model: "fixture/model", settledUSD: 0.01, durationMs: 10, day: "2099-01-06" });
const item = async (id: string): Promise<ExamItem> => ({ ...await proposeExamItem(id, { kind: "quiz", prompt: "BFS가 쓰는 자료구조는?",
  answer: "큐", acceptedAnswers: [], choices: ["스택", "큐"], correctChoice: 1, topic: "그래프",
  anchors: [{ tenantId: tenantA, artifactId: "note/1", revisionId: "r1", anchor: { kind: "span", start: 0, end: 5 } }] }),
  validity: { status: "validated", reason: null } });

function namespace(t: test.TestContext) {
  const stores = new Map<string, { state: ReturnType<typeof storageFixture>; runtime: UserRuntimeDO }>();
  const calls: string[] = [];
  const instance = (name: string) => {
    let entry = stores.get(name);
    if (!entry) {
      const state = storageFixture();
      entry = { state, runtime: new UserRuntimeDO({ storage: state.storage, id: { toString: () => "id:" + name } }) };
      stores.set(name, entry);
      t.after(() => state.db.close());
    }
    return entry;
  };
  const ns: UserRuntimeNamespaceLike = {
    idFromName: name => name,
    get: id => { calls.push(String(id)); return instance(String(id)).runtime; },
  };
  const count = (name: string, table: string) => Number(instance(name).state.db.prepare(`SELECT COUNT(*) AS n FROM ${table}`).get()!.n);
  return { ns, instance, count, calls };
}

async function seedShared(f: ReturnType<typeof namespace>, owner: typeof ownerA, runs: number) {
  const shared = f.instance("gateway");
  await shared.runtime.quizSave(owner, "quiz-1", [await item("quiz-1/0")]);
  for (let i = 0; i < runs; i++) await shared.runtime.recordTaskRun(owner, run("run-" + i));
  shared.state.db.prepare("INSERT INTO feedback_opt_in VALUES (?, ?)").run(owner.tenantId, owner.userId);
  shared.state.db.prepare("INSERT INTO student_proposal_tasks VALUES (?,?,?,?,?,?,?)")
    .run(owner.tenantId, owner.userId, "task-1", "board-quiz", "{}", "{}", "done");
}

test("an app tenant's runtime is its own shard, named like USER_SECRET; a legacy tenant stays on the shared instance", async t => {
  const f = namespace(t);
  assert.equal(await runtimeInstanceName(tenantA), await authorityName("runtime", tenantA));
  assert.notEqual(await runtimeInstanceName(tenantA), await runtimeInstanceName(tenantB));
  assert.equal(await runtimeInstanceName("legacy-tenant"), "gateway");
  assert.equal(await ownerRuntime(f.ns, { tenantId: "legacy-tenant", userId: "u" }), sharedRuntime(f.ns));
  assert.equal(await ownerRuntime(f.ns, ownerA), f.instance(await authorityName("runtime", tenantA)).runtime);
});

test("two tenants: each shard adopts only its own owner's rows, and the shared instance keeps the other's", async t => {
  const f = namespace(t);
  await seedShared(f, ownerA, 2);
  await seedShared(f, ownerB, 3);
  const shardA = await ownerRuntime(f.ns, ownerA);
  const nameA = await authorityName("runtime", tenantA), nameB = await authorityName("runtime", tenantB);
  assert.deepEqual((await shardA.taskRunHistory!(ownerA, "2099-01-06", "2099-01-01", 10)).attempts.map(a => a.attemptId).sort(), ["run-0", "run-1"]);
  for (const table of ["quiz_items", "task_runs", "feedback_opt_in", "student_proposal_tasks"]) {
    assert.ok(f.count(nameA, table) > 0, "shard A holds " + table);
    assert.equal(f.count("gateway", table), table === "task_runs" ? 3 : 1, "shared keeps only B's " + table);
  }
  const shardB = await ownerRuntime(f.ns, ownerB);
  assert.deepEqual((await shardB.taskRunHistory!(ownerB, "2099-01-06", "2099-01-01", 10)).attempts.length, 3);
  assert.deepEqual((await shardA.taskRunHistory!(ownerB, "2099-01-06", "2099-01-01", 10)).attempts, [], "A's shard has none of B's runs");
  for (const table of ["quiz_items", "task_runs", "feedback_opt_in", "student_proposal_tasks"]) assert.equal(f.count("gateway", table), 0);
  assert.equal(f.count(nameB, "task_runs"), 3);
  assert.equal(await f.instance(nameA).runtime.runtimeOwnerAdopted(ownerA), true);
});

test("adoption is bounded per call: a large backlog finishes on the next call and is adopted only once complete", async t => {
  const f = namespace(t);
  await seedShared(f, ownerA, 1100);
  const name = await authorityName("runtime", tenantA);
  await ownerRuntime(f.ns, ownerA);
  assert.equal(f.count(name, "task_runs") + f.count("gateway", "task_runs"), 1100, "no row is lost between instances");
  assert.ok(f.count("gateway", "task_runs") > 0, "the first call stops at its batch bound");
  assert.equal(await f.instance(name).runtime.runtimeOwnerAdopted(ownerA), false);
  await ownerRuntime(f.ns, ownerA);
  assert.equal(f.count(name, "task_runs"), 1100);
  assert.equal(f.count("gateway", "task_runs"), 0);
  assert.equal(await f.instance(name).runtime.runtimeOwnerAdopted(ownerA), true);
  const after = f.calls.length;
  await ownerRuntime(f.ns, ownerA);
  assert.deepEqual(f.calls.slice(after), [name], "an adopted owner reaches only its shard");
});

test("when one instance answers both names nothing is deleted, and the owner is still marked adopted", async t => {
  const state = storageFixture(); t.after(() => state.db.close());
  const runtime = new UserRuntimeDO({ storage: state.storage });
  const ns: UserRuntimeNamespaceLike = { idFromName: name => name, get: () => runtime };
  await runtime.recordTaskRun(ownerA, run("only"));
  await ownerRuntime(ns, ownerA);
  assert.equal((await runtime.taskRunHistory(ownerA, "2099-01-06", "2099-01-01", 10)).attempts.length, 1);
  assert.equal(await runtime.runtimeOwnerAdopted(ownerA), true);
});

test("a shard refuses rows of another owner, and the shared instance releases nothing to an unidentified adopter", async t => {
  const f = namespace(t);
  await seedShared(f, ownerB, 1);
  const shared = f.instance("gateway").runtime;
  const rowsB = await shared.runtimeExportOwner(ownerB, 10);
  const shardA = f.instance(await authorityName("runtime", tenantA)).runtime;
  await assert.rejects(shardA.runtimeAdoptOwner(ownerA, rowsB, true), /does not belong/);
  assert.equal(await shared.runtimeReleaseOwner(ownerB, rowsB, null), null);
  assert.equal(await shared.runtimeReleaseOwner(ownerB, rowsB, "id:gateway"), null);
  assert.equal(f.count("gateway", "task_runs"), 1);
  await assert.rejects(shared.runtimeExportOwner({ tenantId: "legacy", userId: "u" }, 10), /app tenants/);
});

test("every owner table in the read-through exists in a fresh runtime, so no owner-scoped store is missed", async t => {
  const f = namespace(t);
  const tables = new Set((f.instance("x").state.db.prepare("SELECT name FROM sqlite_master WHERE type='table'").all() as { name: string }[]).map(r => r.name));
  for (const { table } of OWNER_TABLES) assert.ok(tables.has(table), table);
  const ownerScoped = [...tables].filter(name => /^(quiz_|task_run|feedback_|user_feedback|student_proposal_tasks)/.test(name)).sort();
  assert.deepEqual(ownerScoped, OWNER_TABLES.map(t => t.table).sort());
});

test("the deployed runtime class forwards every public method of the runtime implementation", () => {
  const impl = readFileSync("workers/gateway/src/durable/user-runtime-do.ts", "utf8");
  const body = impl.slice(impl.indexOf("export class UserRuntimeDO {"), impl.indexOf("export interface UserRuntimeStubLike"));
  const privates = new Set([...body.matchAll(/^ {2}private (?:async )?(\w+)\(/gm)].map(m => m[1]));
  const publics = Object.getOwnPropertyNames(UserRuntimeDO.prototype).filter(n => n !== "constructor" && !privates.has(n));
  const deployed = readFileSync("workers/gateway/src/durable/user-runtime-object.ts", "utf8");
  const forwarded = new Set([...deployed.matchAll(/^ {2}(\w+)\(/gm)].map(m => m[1]));
  assert.deepEqual(publics.filter(n => !forwarded.has(n)), []);
});
