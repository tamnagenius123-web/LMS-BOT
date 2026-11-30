import assert from "node:assert/strict";
import { replaySpeechCredentials } from "./speech-authority.js";
import { replayMemoryOwnership } from "./memory-ownership.js";
import { execFileSync } from "node:child_process";
import { createHash, randomUUID } from "node:crypto";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { resolveBrowserChoice, type BrowserObservation, type BrowserTask } from "../../packages/contracts/src/browser.js";
import { decide } from "../../packages/core/src/decider.js";
import { nodeSqlitePort } from "../../packages/vault/src/node-sqlite.js";
import { handleBrowserTask, type QueueAuthority } from "../../workers/gateway/src/browser-auth.js";
import { runtimeBrowserEnv, UserRuntimeDO } from "../../workers/gateway/src/durable/user-runtime-do.js";
import { UserRuntimeAdmission } from "../../workers/gateway/src/durable/user-runtime.js";

type Operation = "read" | "submit";
interface Choice {
  name: string; operation: Operation; offered: number; selected: number;
  issuedEpoch: number; currentEpoch: number; accepted: boolean;
}
interface RequestCase {
  name: string; operation: Operation; revokeAfterAudit: boolean; permissions: boolean[]; handoffs: boolean[]; http: number[];
}
const fixture = JSON.parse(readFileSync(new URL("./action-traces.json", import.meta.url), "utf8")) as {
  choices: Choice[]; requests: RequestCase[];
};
// Keep every boundary represented even if a fixture edit drops a nonempty scenario.
assert.ok(fixture.choices.some(c => c.operation === "read" && c.accepted));
assert.ok(fixture.choices.some(c => c.operation === "read" && c.selected === c.offered && c.currentEpoch > c.issuedEpoch && !c.accepted));
assert.ok(fixture.choices.some(c => c.operation === "read" && c.selected !== c.offered && c.currentEpoch === c.issuedEpoch && !c.accepted));
assert.ok(fixture.choices.some(c => c.operation === "submit" && c.selected === c.offered && c.currentEpoch === c.issuedEpoch && !c.accepted));
assert.ok(fixture.requests.some(c => c.operation === "read" && c.permissions[0] && c.permissions[1] && c.handoffs[0] && c.handoffs[1] === false));
assert.ok(fixture.requests.some(c => c.operation === "read" && c.permissions[0] && c.permissions[1] === false && c.http[1] === 403));
assert.ok(fixture.requests.some(c => c.operation === "read" && c.permissions[0] === false && c.http[0] === 403));
assert.ok(fixture.requests.some(c => c.revokeAfterAudit && c.permissions[0] && c.handoffs[0] === false && c.http[0] === 403));
assert.ok(fixture.requests.some(c => c.operation === "submit" && c.permissions[0] && c.http[0] === 403));
const model = JSON.parse(execFileSync("lake", ["env", "lean", "-DwarningAsError=true", "--run", "ActionReplay.lean"], {
  cwd: fileURLToPath(new URL("../../formal/", import.meta.url)), encoding: "utf8", input: JSON.stringify(fixture) + "\n", timeout: 90_000,
})) as { choices: boolean[]; handoffs: boolean[][] };

const scope = { tenantId: "fixture-tenant", userId: "fixture-user", taskId: "fixture-task", service: "lms" as const };
const task: BrowserTask = {
  ...scope, parentRunId: "fixture-run", courseKey: null, goal: "read-source", sourcePlanRef: "fixture-plan",
  expectedResultSchema: "source", overlayVersion: "v1", maxActions: 1, maxDecisionCalls: 1, deadline: "2099-01-01T00:00:00Z",
  profile: { profileId: "fixture-profile", service: scope.service, authRevision: null, credentialFingerprint: "fixture" },
};

async function acceptedChoice(c: Choice): Promise<boolean> {
  const scopeAtIssue = { ...scope, browserInstanceId: "browser", pageId: "page", frameId: "frame",
    documentId: "document", observationId: "observation", controlEpoch: c.issuedEpoch };
  const current: BrowserObservation = { ...scopeAtIssue, controlEpoch: c.currentEpoch, observedAt: "2026-01-01T00:00:00Z",
    sanitizedUrl: "https://fixture.example", semanticText: "", refs: ["item"], screenshotRef: null, omittedContent: false };
  const candidate = { ...scopeAtIssue, choiceId: String(c.offered), description: "Fixture offer",
    operation: c.operation === "read" ? "read-body" : "submit", targetRef: "item", compiledRecipeId: "fixture", postconditionId: "seen" };
  const choices = [{ id: candidate.choiceId, description: candidate.description }];
  const selection = await decide({ tenantId: scope.tenantId, requestId: "request", state: null, question: "Fixture", choices },
    { allowedChoiceIds: choices.map(choice => choice.id), port: { choose: async () => ({ choiceId: String(c.selected), rationale: "",
      receipt: { providerRequestId: "fixture", inputTokens: 0, outputTokens: 0, accountedUSD: 0, accounting: "conservative-upper-bound" } }) } });
  if (selection.status !== "decided") return false;
  try {
    const resolved = resolveBrowserChoice(task, current, [candidate], { choiceId: selection.decision.choiceId });
    assert.equal(resolved.choiceId, String(c.selected));
  } catch (error) {
    if (error instanceof assert.AssertionError) throw error;
    return false;
  }
  return true;
}

async function requestOutcomes(c: RequestCase) {
  const { sql, close } = nodeSqlitePort();
  try {
    const runtime = new UserRuntimeDO({ storage: {
      sql: { exec(query, ...values) {
        const rows = sql.rows(query, ...values);
        return { toArray: () => rows };
      } }, transactionSync: sql.transaction,
    } });
    const ports = runtimeBrowserEnv({ idFromName: name => name, get: () => runtime });
    const queue = new UserRuntimeAdmission(sql, scope);
    const token = randomUUID().replaceAll("-", "");
    const digest = createHash("sha256").update(token).digest("hex");
    let handoffs = 0;
    const observed: boolean[] = [];
    const statuses: number[] = [];
    await runtime.putTask(task);
    // The stored task port normally validates on write. Use a synthetic invalid stored task for the schema refusal.
    const storedTask = c.operation === "read" ? ports.BROWSER_TASKS : { readTask: async () => ({ ...task, goal: "submit" }) };
    const setRead = (allow: boolean) => runtime.putSession(digest, { ...scope, enabledCapabilities: allow ? ["read-source"] : [],
      expiresAt: "2099-01-01T00:00:00Z", revokedAt: null });
    const env = {
      ...ports, BROWSER_TASKS: storedTask,
      BROWSER_AUDIT: {
        ...ports.BROWSER_AUDIT, async record(...args: Parameters<typeof ports.BROWSER_AUDIT.record>) {
          const prior = await ports.BROWSER_AUDIT.record(...args);
          if (c.revokeAfterAudit) await setRead(false);
          return prior;
        },
      },
      BROWSER_ADMISSION: { admitCurrent: async (value: BrowserTask, guard: QueueAuthority) => {
        assert.deepEqual(value, task, "original queued task");
        const hash = createHash("sha256").update(JSON.stringify(["gateway.browser-task", "gateway", scope.tenantId, [], value])).digest("hex");
        const row = sql.rows("SELECT outcome,execution,request_hash FROM action_audit WHERE tenant_id=? AND user_id=? AND request_id=?",
          scope.tenantId, scope.userId, "browser:request:request")[0];
        assert.deepEqual({ ...row }, { outcome: "allowed", execution: null, request_hash: hash }, "pre-dispatch audit");
        const admitted = await ports.BROWSER_ADMISSION.admitCurrent(value, guard);
        if (admitted) handoffs++;
        return admitted;
      } },
    };
    for (const allow of c.permissions) {
      await setRead(allow);
      const before = handoffs;
      const response = await handleBrowserTask(new Request("https://fixture.example/browser/tasks", { method: "POST",
        headers: { origin: "https://fixture.example", cookie: "__Host-lms-session=" + token },
        body: JSON.stringify({ requestId: "request", runId: task.parentRunId, taskId: task.taskId, sourcePlanRef: task.sourcePlanRef }),
      }), env);
      statuses.push(response.status);
      observed.push(handoffs > before);
      const auditOutcome = response.status === 200 || c.revokeAfterAudit ? "allowed" : "denied";
      if (c.revokeAfterAudit) {
        const [row] = sql.rows("SELECT execution,result_json FROM action_audit");
        assert.equal(row?.execution, "failed");
        assert.equal(JSON.parse(String(row?.result_json)).code, "permission_denied");
      }
      assert.ok(sql.rows("SELECT 1 FROM action_audit WHERE tenant_id=? AND user_id=? AND outcome=?",
        scope.tenantId, scope.userId, auditOutcome).length > 0, "expected durable authorization decision");
    }
    assert.deepEqual(statuses, c.http, c.name);
    assert.equal(queue.readStatus(task.parentRunId, task.taskId)?.status ?? null, handoffs > 0 ? "pending" : null);
    return observed;
  } finally { close(); }
}

assert.deepEqual(model.choices, fixture.choices.map(c => c.accepted));
assert.deepEqual(model.handoffs, fixture.requests.map(c => c.handoffs));
for (const [i, c] of fixture.choices.entries()) assert.equal(await acceptedChoice(c), model.choices[i], c.name);
for (const [i, c] of fixture.requests.entries()) assert.deepEqual(await requestOutcomes(c), model.handoffs[i], c.name);
console.log(`FM02: ${fixture.choices.length} choice cases and ${fixture.requests.reduce((n, c) => n + c.permissions.length, 0)} gateway deliveries agree with Lean; SQLite audit precedes every observed queue handoff.`);
await replaySpeechCredentials();
await replayMemoryOwnership();
