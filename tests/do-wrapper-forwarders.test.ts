import assert from "node:assert/strict";
import { registerHooks } from "node:module";
import { readFileSync } from "node:fs";
import test from "node:test";
import { proposeExamItem, type ExamItem } from "../packages/contracts/src/exam-prep.js";
import { UserIdentityAuthority } from "../workers/gateway/src/durable/user-identity.js";
import { UserKnowledgeMemory } from "../workers/gateway/src/durable/user-knowledge.js";
import { UserRuntimeDO, type UserRuntimeNamespaceLike } from "../workers/gateway/src/durable/user-runtime-do.js";
import { UserSecretAuthority, type UserSecretNamespace } from "../workers/gateway/src/durable/user-secret.js";
import { ownerRuntime } from "../workers/gateway/src/durable/runtime-scope.js";
import gateway from "../workers/gateway/src/index.js";
import { storageFixture } from "./gateway-authority-fixture.js";

// GW07 slice 1: the deployed Durable Object classes forward every public method of the class they wrap. A missing
// forwarder leaves the stub member undefined in a deployed gateway while every Node test, which constructs the inner
// class directly, still passes.
const shim = registerHooks({ resolve(id, ctx, next) {
  return id === "cloudflare:workers"
    ? { url: "data:text/javascript,export class DurableObject {}", shortCircuit: true } : next(id, ctx);
} });
const { UserRuntimeDORuntime } = await import("../workers/gateway/src/durable/user-runtime-object.js");
const { UserIdentityDORuntime } = await import("../workers/gateway/src/durable/user-identity-object.js");
const { UserSecretDORuntime } = await import("../workers/gateway/src/durable/user-secret-object.js");
const { UserKnowledgeDORuntime } = await import("../workers/gateway/src/durable/user-knowledge-object.js");
shim.deregister();

const wrappers: [string, { prototype: object }, { prototype: object }, string][] = [
  ["UserRuntimeDORuntime", UserRuntimeDORuntime, UserRuntimeDO, "user-runtime-do.ts"],
  ["UserIdentityDORuntime", UserIdentityDORuntime, UserIdentityAuthority, "user-identity.ts"],
  ["UserSecretDORuntime", UserSecretDORuntime, UserSecretAuthority, "user-secret.ts"],
  ["UserKnowledgeDORuntime", UserKnowledgeDORuntime, UserKnowledgeMemory, "user-knowledge.ts"],
];

test("every deployed Durable Object wrapper forwards every public method of its inner class", () => {
  const missing: string[] = [];
  for (const [name, wrapper, inner, file] of wrappers) {
    const source = readFileSync("workers/gateway/src/durable/" + file, "utf8");
    const hidden = new Set([...source.matchAll(/^ {2}(?:private|protected) (?:readonly )?(?:async )?(\w+)/gm)].map(m => m[1]));
    const forwarded = new Set(Object.getOwnPropertyNames(wrapper.prototype));
    for (const method of Object.getOwnPropertyNames(inner.prototype))
      if (method !== "constructor" && !hidden.has(method) && !forwarded.has(method)) missing.push(name + "." + method);
  }
  assert.deepEqual(missing, []);
});

const token = "a".repeat(32) + "_" + "e".repeat(64), tenant = "app:" + "a".repeat(32), owner = { tenantId: tenant, userId: tenant };
const origin = "https://gateway.fixture.invalid", masterKey = Buffer.alloc(32, 7).toString("base64");

test("quiz and run-history routes work through the deployed wrapper classes, not only the inner ones", async t => {
  const secretState = storageFixture(), runtimeStates = new Map<string, ReturnType<typeof storageFixture>>();
  t.after(() => { secretState.db.close(); for (const state of runtimeStates.values()) state.db.close(); });
  const runtimeStorage = (name: string) => {
    if (!runtimeStates.has(name)) runtimeStates.set(name, storageFixture());
    return runtimeStates.get(name)!.storage;
  };
  // Every get() builds a fresh wrapper over that name's own storage, as after an eviction.
  const USER_RUNTIME: UserRuntimeNamespaceLike = { idFromName: name => name,
    get: id => new UserRuntimeDORuntime({ storage: runtimeStorage(String(id)), id: { toString: () => String(id) } }, {}) as never };
  const USER_SECRET: UserSecretNamespace = { idFromName: name => ({ toString: () => name }),
    get: id => new UserSecretDORuntime({ storage: secretState.storage, id }, { USER_SECRET, LMS_BOT_MASTER_KEY: masterKey }) as never };
  const APP_SESSIONS = { async readSession() { return { tenantId: tenant, userId: tenant, studentMemoryVerified: true,
    enabledCapabilities: ["read-source"], revokedAt: null, expiresAt: "2099-01-01T00:00:00Z" }; } };
  const env = { USER_RUNTIME, USER_SECRET, APP_SESSIONS } as never;
  const send = (path: string, body?: unknown) => gateway.fetch(new Request(origin + path, { method: body === undefined ? "GET" : "POST",
    headers: { origin, cookie: "__Host-lms-session=" + token }, body: body === undefined ? undefined : JSON.stringify(body) }), env);

  const item: ExamItem = { ...await proposeExamItem("quiz-1/0", { kind: "quiz", prompt: "BFS가 쓰는 자료구조는?", answer: "큐",
    acceptedAnswers: [], choices: ["스택", "큐"], correctChoice: 1, topic: "그래프",
    anchors: [{ tenantId: tenant, artifactId: "note/1", revisionId: "r1", anchor: { kind: "span", start: 0, end: 5 } }] }),
    validity: { status: "validated", reason: null } };
  const runtime = await ownerRuntime(USER_RUNTIME, owner);
  await runtime.quizSave!(owner, "quiz-1", [item]);
  const attempt = await send("/api/student/quiz-attempts", { quizId: "quiz-1", itemId: item.id, itemRevision: item.revision,
    sourceRevision: item.sourceRevision, choice: 1, hintShown: false, attemptKey: "k-1" });
  assert.equal(attempt.status, 200);
  assert.equal((await send("/api/student/quiz-diagnosis")).status, 200);

  const day = new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Seoul" }).format(new Date());
  await runtime.recordTaskRun!(owner, { attemptId: "run-1", taskType: "assignment-draft", outcome: "success", failureCause: null,
    route: "generation", model: "fixture/model", settledUSD: 0, durationMs: 5, day, paidRequests: ["request-1"] });
  assert.deepEqual(await runtime.taskRunPending!(owner, day), ["request-1"], "the read asks the ledger about this request");
  const runs = await send("/api/student/runs");
  assert.equal(runs.status, 200);
  assert.equal((await runs.json() as { runs: unknown[] }).runs.length, 1);
});
