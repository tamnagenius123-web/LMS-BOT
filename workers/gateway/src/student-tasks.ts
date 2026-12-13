import type { ModelPort } from "../../../packages/contracts/src/model.js";
import type { StageReceipt } from "../../../packages/core/src/task-receipts.js";
import { readAppSession, sessionCookie, type BrowserAuthEnv } from "./browser-auth.js";
import { authorityName, isAppTenant } from "./durable/authority-scope.js";
import type { ProposalTaskKind, ProposalTaskOwner } from "./durable/task-schedule-store.js";
import type { UserRuntimeNamespaceLike, UserRuntimeStubLike } from "./durable/user-runtime-do.js";
import { ownerRuntime } from "./durable/runtime-scope.js";
import type { UserSecretNamespace } from "./durable/user-secret.js";
import { mayManageOwnStudentMemory } from "./student-connection.js";

type ProposalTaskPort = Required<Pick<UserRuntimeStubLike, "beginProposal" | "finishProposalStage" | "studentTasks">>;

export function proposalTaskPort(namespace: UserRuntimeNamespaceLike, tenantId: string): ProposalTaskPort {
  const runtime = async (owner: ProposalTaskOwner) => {
    if (!tenantId || owner.tenantId !== tenantId) throw new Error("proposal task crosses tenants");
    return ownerRuntime(namespace, owner);
  };
  return {
    async beginProposal(owner, ...args) { return (await runtime(owner)).beginProposal!(owner, ...args); },
    async finishProposalStage(owner, ...args) { return (await runtime(owner)).finishProposalStage!(owner, ...args); },
    async studentTasks(owner) { return (await runtime(owner)).studentTasks!(owner); },
  };
}

/** A stage succeeds only after the skill validates the returned text. A thrown provider call has no charge receipt. */
export async function trackStudentProposal<T>(port: ProposalTaskPort, owner: ProposalTaskOwner, taskId: string,
  kind: ProposalTaskKind, model: ModelPort, generate: (tracked: ModelPort) => Promise<T>): Promise<T> {
  type Stage = "summary-notes" | "exam-prep";
  let active: { id: Stage; startedAt: string; cost: number | null } | null = null;
  const finish = async (outcome: StageReceipt["outcome"]) => {
    if (!active) return;
    const { id, startedAt, cost } = active;
    active = null;
    await port.finishProposalStage(owner, taskId, id, cost === null ? null : {
      stageId: id, startedAt, finishedAt: new Date().toISOString(), costUSD: cost, intervention: "none", outcome,
    });
  };
  let expected: Stage | null = "summary-notes";
  await port.beginProposal(owner, taskId, kind);
  try {
    const result = await generate({ generate: async request => {
      if (!expected || request.task !== expected || request.tenantId !== owner.tenantId) throw new Error("unexpected student proposal stage");
      await finish("succeeded");
      active = { id: expected, startedAt: new Date().toISOString(), cost: null };
      expected = kind === "board-quiz" && expected === "summary-notes" ? "exam-prep" : null;
      const response = await model.generate(request);
      if (!Number.isFinite(response.receipt.accountedUSD) || response.receipt.accountedUSD < 0)
        throw new Error("invalid student proposal charge");
      active.cost = response.receipt.accountedUSD;
      return response;
    } });
    if (expected) throw new Error("student proposal ended before its required stages");
    await finish("succeeded");
    return result;
  } catch (error) {
    await finish("failed");
    throw error;
  }
}

export async function handleStudentTasks(request: Request, env: BrowserAuthEnv & {
  USER_RUNTIME?: UserRuntimeNamespaceLike; USER_SECRET?: UserSecretNamespace;
}) {
  const reply = (status: number, value: unknown = {}) => Response.json(value, {status, headers: {"cache-control": "private, no-store"}});
  const url = new URL(request.url), origin = request.headers.get("origin"), site = request.headers.get("sec-fetch-site");
  if (url.protocol !== "https:" || (origin !== null && origin !== url.origin) || (site !== null && site !== "same-origin" && site !== "none"))
    return reply(403);
  if (request.method !== "GET" || url.search || request.body !== null) return reply(400);
  const token = sessionCookie(request);
  if (!token) return reply(401);
  const sessions = env.APP_SESSIONS;
  if (!sessions) return reply(503);
  try {
    const session = await readAppSession(token, sessions);
    if (!session) return reply(401);
    if (!mayManageOwnStudentMemory(session) || !session.enabledCapabilities.includes("read-source")) return reply(403);
    if (!env.USER_RUNTIME) return reply(503);
    const { tenantId, userId } = session;
    const tasks = await proposalTaskPort(env.USER_RUNTIME, tenantId).studentTasks({ tenantId, userId });
    let generationReady = false;
    if (isAppTenant(tenantId) && env.USER_SECRET) {
      try {
        const secret = env.USER_SECRET.get(env.USER_SECRET.idFromName(await authorityName("secret", tenantId)));
        generationReady = await secret.studentProposalReady(tenantId, userId) === true;
      } catch { /* Receipts remain readable when generation is unavailable. */ }
    }
    const current = await readAppSession(token, sessions);
    if (!current || current.tenantId !== tenantId || current.userId !== userId ||
      !mayManageOwnStudentMemory(current) || !current.enabledCapabilities.includes("read-source")) return reply(403);
    return reply(200, { tasks, generationReady });
  } catch { return reply(503); }
}
