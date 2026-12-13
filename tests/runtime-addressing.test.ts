import assert from "node:assert/strict";
import { readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";
import test from "node:test";
import { proposeExamItem, type ExamItem } from "../packages/contracts/src/exam-prep.js";
import { nodeSqlitePort } from "../packages/vault/src/node-sqlite.js";
import { SqliteAudit } from "../packages/vault/src/sql-audit.js";
import { authorityName } from "../workers/gateway/src/durable/authority-scope.js";
import { ownerMethod } from "../workers/gateway/src/durable/runtime-scope.js";
import { UserRuntimeDO, type UserRuntimeNamespaceLike } from "../workers/gateway/src/durable/user-runtime-do.js";
import gateway from "../workers/gateway/src/index.js";
import { authorityFixture, storageFixture } from "./gateway-authority-fixture.js";

// GW07 slice 2: every owner-scoped USER_RUNTIME call reaches the signed-in tenant's own instance.
const origin = "https://gateway.fixture.invalid";
const student = (hex: string) => {
  const token = hex.repeat(32) + "_" + "e".repeat(64), tenant = "app:" + hex.repeat(32);
  return { token, tenant, owner: { tenantId: tenant, userId: tenant }, cookie: "__Host-lms-session=" + token };
};
const A = student("a"), B = student("b");

async function fixture(t: test.TestContext) {
  const authority = authorityFixture(); t.after(authority.close);
  const calls: string[] = [];
  const instances = new Map<string, UserRuntimeDO>();
  const USER_RUNTIME: UserRuntimeNamespaceLike = {
    idFromName: name => name,
    get(id) {
      const name = String(id);
      let runtime = instances.get(name);
      if (!runtime) {
        const state = storageFixture(); t.after(() => state.db.close());
        runtime = new UserRuntimeDO({ storage: state.storage, id: { toString: () => "id:" + name } });
        instances.set(name, runtime);
      }
      const target = runtime;
      return new Proxy(target, { get(object, prop, receiver) {
        const value = Reflect.get(object, prop, receiver);
        if (typeof value !== "function" || typeof prop !== "string") return value;
        return (...args: unknown[]) => { calls.push(name + " " + prop); return value.apply(object, args); };
      } });
    },
  };
  const APP_SESSIONS = { async readSession(_digest: string, tenant?: string) {
    return tenant && { tenantId: tenant, userId: tenant, studentMemoryVerified: true, enabledCapabilities: ["read-source"],
      revokedAt: null, expiresAt: "2099-01-01T00:00:00Z" };
  } };
  const audit = nodeSqlitePort(); t.after(audit.close);
  const env = { ...authority.env, USER_RUNTIME, APP_SESSIONS, AUDIT: new SqliteAudit(audit.sql),
    USER_KNOWLEDGE: { idFromName: (name: string) => ({ toString: () => name }), get: () => ({ notebookRevisionCurrent: async () => true }) } };
  const send = (who: typeof A, path: string, body?: unknown) => gateway.fetch(new Request(origin + path, {
    method: body === undefined ? "GET" : "POST", headers: { origin, cookie: who.cookie }, body: body === undefined ? undefined : JSON.stringify(body) }), env as never);
  return { env, calls, send, shard: (who: typeof A) => authorityName("runtime", who.tenant) };
}

const item = async (): Promise<ExamItem> => ({ ...await proposeExamItem("quiz-1/0", { kind: "quiz", prompt: "BFS가 쓰는 자료구조는?",
  answer: "큐", acceptedAnswers: [], choices: ["스택", "큐"], correctChoice: 1, topic: "그래프",
  anchors: [{ tenantId: A.tenant, artifactId: "note/1", revisionId: "r1", anchor: { kind: "span", start: 0, end: 5 } }] }),
  validity: { status: "validated", reason: null } });

test("two tenants: quiz, run history and notebook calls each reach only the signed-in tenant's own runtime", async t => {
  const f = await fixture(t);
  const quiz = await item();
  await ownerMethod(f.env.USER_RUNTIME, "quizSave")(A.owner, "quiz-1", [quiz]);
  const attempt = { quizId: "quiz-1", itemId: quiz.id, itemRevision: quiz.revision, sourceRevision: quiz.sourceRevision,
    choice: 1, hintShown: false, attemptKey: "k-1" };
  const shardA = await f.shard(A), shardB = await f.shard(B);
  const reached = async (who: typeof A, request: () => Promise<Response>) => {
    const before = f.calls.length;
    const response = await request();
    // The shared instance answers only the one-time read-through export of this owner's legacy rows.
    const instances = new Set(f.calls.slice(before).filter(call => !/^gateway runtimeExportOwner$/.test(call))
      .map(call => call.split(" ")[0]));
    return { status: response.status, body: await response.json(), instances: [...instances] };
  };

  const answered = await reached(A, () => f.send(A, "/api/student/quiz-attempts", attempt));
  assert.equal(answered.status, 200);
  assert.deepEqual(answered.instances, [shardA]);
  const foreign = await reached(B, () => f.send(B, "/api/student/quiz-attempts", { ...attempt, attemptKey: "k-2" }));
  assert.notEqual(foreign.status, 200, "B's runtime has no record of A's quiz");
  assert.deepEqual(foreign.instances, [shardB]);

  const diagnosisA = await reached(A, () => f.send(A, "/api/student/quiz-diagnosis"));
  const diagnosisB = await reached(B, () => f.send(B, "/api/student/quiz-diagnosis"));
  assert.deepEqual([diagnosisA.status, diagnosisA.instances], [200, [shardA]]);
  assert.deepEqual([diagnosisB.status, diagnosisB.instances], [200, [shardB]]);
  assert.notDeepEqual(diagnosisA.body, diagnosisB.body, "A's answer shows only in A's diagnosis");

  await ownerMethod(f.env.USER_RUNTIME, "recordTaskRun")(B.owner, { attemptId: "run-b", taskType: "assignment-draft",
    outcome: "success", failureCause: null, route: "generation", model: "fixture/model", settledUSD: 0.01, durationMs: 5,
    day: new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Seoul" }).format(new Date()) });
  const runsA = await reached(A, () => f.send(A, "/api/student/runs"));
  const runsB = await reached(B, () => f.send(B, "/api/student/runs"));
  assert.deepEqual([runsA.status, runsA.instances], [200, [shardA]]);
  assert.deepEqual([runsB.status, runsB.instances], [200, [shardB]]);
  assert.deepEqual([runsA.body.runs.length, runsB.body.runs.length], [0, 1], "B's run shows only in B's history");

  const notebook = await reached(A, () => f.send(A, "/api/student/course-search",
    { requestId: "prepare-1", notebookId: "semester", sourceSetRevisionId: "rev-1", action: "prepare" }));
  assert.equal(notebook.status, 200);
  assert.deepEqual(notebook.instances, [shardA]);
  assert.ok(f.calls.includes(shardA + " semanticNotebook"));
  assert.equal(f.calls.some(call => call.startsWith("gateway ") && call !== "gateway runtimeExportOwner"), false,
    "no owner-scoped call reaches the shared instance");
});

function sources(dir: string): string[] {
  return readdirSync(dir).flatMap(name => {
    const path = join(dir, name);
    return statSync(path).isDirectory() ? sources(path) : /\.ts$/.test(name) ? [path] : [];
  });
}

test("no USER_RUNTIME instance is addressed outside the runtime addressing helper", () => {
  const offences: string[] = [];
  for (const path of sources("workers")) {
    if (path.endsWith("durable/runtime-scope.ts")) continue;
    const text = readFileSync(path, "utf8");
    const runtimeFile = /USER_RUNTIME|UserRuntimeNamespaceLike/.test(text);
    text.split("\n").forEach((line, index) => {
      if (/idFromName\(\s*["'`]gateway["'`]\s*\)/.test(line)) offences.push(`${path}:${index + 1} literal "gateway" instance`);
      else if (runtimeFile && /\.idFromName\(/.test(line) && !/authorityName\("(?:identity|secret)"/.test(line))
        offences.push(`${path}:${index + 1} USER_RUNTIME addressed directly`);
    });
  }
  assert.deepEqual(offences, []);
});
