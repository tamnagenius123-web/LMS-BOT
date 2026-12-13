import { z } from "zod";
import { ModelFault, type ModelRequest, type PaidMeter } from "../../../../packages/contracts/src/model.js";
import { DEPLOYMENT_MASTER_KEY_ENV } from "../../../../packages/providers/src/env-provider.js";
import { billingDay, studentPayerBinding } from "./student-payer-binding.js";
import { TenantProviderFactory } from "../../../../packages/providers/src/provider-factory.js";
import { TERRA_MODEL, TERRA_PRICING, type TerraAttemptMeter } from "../../../../packages/providers/src/terra.js";
import { SqlitePaidCounter } from "../../../../packages/vault/src/paid-counter.js";
import type { SqlPort } from "../../../../packages/vault/src/sql.js";
import { isAppTenant } from "./authority-scope.js";
import { studentBazeGeneration } from "./student-baze-generation.js";
import { BAZE_CATALOG_REVISION } from "../../../../packages/contracts/src/model-routing.js";
import { lastReceiptRow, withSettledCost } from "./settled-call-cost.js";

// MR05 task classes of the student proposal and assignment draft model tasks.
const TASK_TYPE = { "summary-notes": "study-page", "exam-prep": "problem-set", "form-draft": "essay-draft" } as const;

const usd = z.number().positive().max(5);
const policySchema = z.strictObject({
  capUSD: usd, generationUSD: usd, connectionId: z.string().min(1).max(256),
  assignmentDrafts: z.boolean().optional(),
  credentialVersion: z.int().positive(), routeRevision: z.int().positive(),
  model: z.literal(TERRA_MODEL), priceRevision: z.string().min(1).max(256),
  inputUpperPerMillion: z.literal(TERRA_PRICING.inputUpperPerMillion), outputPerMillion: z.literal(TERRA_PRICING.outputPerMillion),
  startsAtMs: z.int().nonnegative(), endsAtMs: z.int().positive(),
}).refine(p => p.generationUSD <= p.capUSD && p.startsAtMs < p.endsAtMs);
type Policy = z.infer<typeof policySchema>;

/** Private operator provisioning in this app owner's Secret DO. No RPC or student route grants funding. */
export function registerStudentProposalPolicy(sql: SqlPort, owner: string, policy: Policy): void {
  if (!isAppTenant(owner)) throw new Error("invalid proposal billing owner");
  const serialized = JSON.stringify(policySchema.parse(policy));
  sql.run("CREATE TABLE IF NOT EXISTS student_proposal_policy(owner TEXT PRIMARY KEY, policy TEXT NOT NULL)");
  sql.run("INSERT INTO student_proposal_policy VALUES(?,?) ON CONFLICT(owner) DO UPDATE SET policy=excluded.policy", owner, serialized);
}

const unavailable = () => new ModelFault("budget_wait", "student proposal generation unavailable");
function resolveFunding(sql: SqlPort, env: Readonly<Record<string, string | undefined>>,
  owner: string, currentStudent: () => boolean, use: "proposal" | "assignment") {
  if (!isAppTenant(owner)) throw unavailable();
  if (!env[DEPLOYMENT_MASTER_KEY_ENV] || !sql.rows("SELECT 1 FROM sqlite_schema WHERE type='table' AND name='student_proposal_policy'").length)
    throw unavailable();
  const readPolicy = () => sql.rows("SELECT policy FROM student_proposal_policy WHERE owner=?", owner)[0]?.policy;
  const serialized = readPolicy();
  if (typeof serialized !== "string") throw unavailable();
  const policy = policySchema.parse(JSON.parse(serialized));
  if (use === "assignment" && policy.assignmentDrafts !== true) throw unavailable();
  return { policy, ...studentPayerBinding(sql, env, owner, policy, "openai", "generation",
    () => readPolicy() === serialized && currentStudent()) };
}

type StudentModelUse = "proposal" | "assignment" | "notebook";
export function studentProposalReady(sql: SqlPort, env: Readonly<Record<string, string | undefined>>,
  owner: string, currentStudent: () => boolean, use: StudentModelUse = "proposal"): boolean {
  try {
    const own = studentBazeGeneration(sql, env, owner, currentStudent);
    if (own) return own.current();
    // MY07.3: notebook answers run only on the student's own gateway key (BK11 BYOK), never on operator funding.
    if (use === "notebook") return false;
    resolveFunding(sql, env, owner, currentStudent, use); return true;
  } catch { return false; }
}

export async function generateFundedStudentProposal(sql: SqlPort, env: Readonly<Record<string, string | undefined>>,
  owner: string, request: ModelRequest, currentStudent: () => boolean, http: typeof fetch = fetch,
  use: StudentModelUse = "proposal") {
  const allowed = use === "assignment" ? request.task === "form-draft" : use === "notebook" ? request.task === "notebook-answer"
    : ["summary-notes", "exam-prep"].includes(request.task);
  if (request.tenantId !== owner || !allowed)
    throw new ModelFault("invalid_input", "invalid student proposal scope");
  // BK11: the student's own gateway key pays first; no operator policy is needed for it.
  const taskType = TASK_TYPE[request.task as keyof typeof TASK_TYPE], before = lastReceiptRow(sql, owner);
  const own = studentBazeGeneration(sql, env, owner, currentStudent, http);
  if (own) {
    const result = await own.generate(request, async () => currentStudent());
    if (!currentStudent()) throw unavailable();
    return withSettledCost(sql, owner, before, result, taskType, BAZE_CATALOG_REVISION, request.requestId);
  }
  if (use === "notebook") throw unavailable();
  const { credentials, connection, policy, current } = resolveFunding(sql, env, owner, currentStudent, use);
  const counter = new SqlitePaidCounter(sql, owner, () => billingDay.format(Date.now()), {
    capUSD: policy.capUSD, subBudgetsUSD: { generation: policy.generationUSD },
  });
  const meter: PaidMeter & TerraAttemptMeter = {
    run: counter.run.bind(counter),
    runAttempt: (attempt, bound, call) => counter.runAuthorizedRoutedAttempt({ ...attempt, route: "generation" }, bound, async () => current(), call),
  };
  const model = new TenantProviderFactory(owner, owner, { credentials, meter, http,
    maySendOpenAiGeneration: current, audio: { async readChunkAudio() { throw unavailable(); } } }).modelPort(connection);
  const result = await model.generate(request);
  if (!current()) throw unavailable();
  return withSettledCost(sql, owner, before, result, taskType, policy.priceRevision, request.requestId);
}
