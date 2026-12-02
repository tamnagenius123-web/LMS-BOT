import { z } from "zod";
import { ModelFault, type ModelRequest, type PaidMeter } from "../../../../packages/contracts/src/model.js";
import { resolveRoute } from "../../../../packages/contracts/src/provider-connection.js";
import { ConnectionService } from "../../../../packages/providers/src/connection-service.js";
import { DEPLOYMENT_MASTER_KEY_ENV, DEPLOYMENT_MASTER_KEY_VERSION } from "../../../../packages/providers/src/env-provider.js";
import { TenantProviderFactory } from "../../../../packages/providers/src/provider-factory.js";
import { TERRA_MODEL, TERRA_PRICING, type TerraAttemptMeter } from "../../../../packages/providers/src/terra.js";
import { masterKeyFromEnv } from "../../../../packages/vault/src/credentials.js";
import { SqlitePaidCounter } from "../../../../packages/vault/src/paid-counter.js";
import { ProviderCredentialVault } from "../../../../packages/vault/src/provider-credentials.js";
import type { SqlPort } from "../../../../packages/vault/src/sql.js";
import { isAppTenant } from "./authority-scope.js";

const usd = z.number().positive().max(5);
const policySchema = z.strictObject({
  capUSD: usd, generationUSD: usd, connectionId: z.string().min(1).max(256),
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

const day = new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Seoul", year: "numeric", month: "2-digit", day: "2-digit" });
const unavailable = () => new ModelFault("budget_wait", "student proposal generation unavailable");
function resolveFunding(sql: SqlPort, env: Readonly<Record<string, string | undefined>>,
  owner: string, currentStudent: () => boolean) {
  if (!isAppTenant(owner)) throw unavailable();
  if (!env[DEPLOYMENT_MASTER_KEY_ENV] || !sql.rows("SELECT 1 FROM sqlite_schema WHERE type='table' AND name='student_proposal_policy'").length)
    throw unavailable();
  const readPolicy = () => sql.rows("SELECT policy FROM student_proposal_policy WHERE owner=?", owner)[0]?.policy;
  const serialized = readPolicy();
  if (typeof serialized !== "string") throw unavailable();
  const policy = policySchema.parse(JSON.parse(serialized));
  const credentials = new ProviderCredentialVault(sql, masterKeyFromEnv(env, DEPLOYMENT_MASTER_KEY_ENV, DEPLOYMENT_MASTER_KEY_VERSION));
  const connections = new ConnectionService(sql, { credentials, checks: { async check() { return null; } } });
  const selected = () => connections.selectedConnection(owner, owner, "generation");
  const current = () => {
    const connection = selected(), now = Date.now();
    return now >= policy.startsAtMs && now < policy.endsAtMs && readPolicy() === serialized && currentStudent()
      && connection?.provider === "openai" && connection.credentialKind === "api-key" && connection.tenantId === owner && connection.userId === owner
      && connection.connectionId === policy.connectionId && connection.credentialVersion === policy.credentialVersion
      && connection.routeRevision === policy.routeRevision && connection.pricingRevision === policy.priceRevision
      && resolveRoute(connection, "generation").status === "resolved"
      && credentials.currentVersion({ tenantId: owner, userId: owner, connectionId: policy.connectionId }) === policy.credentialVersion;
  };
  const connection = selected();
  if (!connection || !current()) throw unavailable();
  return { credentials, connection, policy, current };
}

export function studentProposalReady(sql: SqlPort, env: Readonly<Record<string, string | undefined>>,
  owner: string, currentStudent: () => boolean): boolean {
  try { resolveFunding(sql, env, owner, currentStudent); return true; } catch { return false; }
}

export async function generateFundedStudentProposal(sql: SqlPort, env: Readonly<Record<string, string | undefined>>,
  owner: string, request: ModelRequest, currentStudent: () => boolean, http: typeof fetch = fetch) {
  if (request.tenantId !== owner || !["summary-notes", "exam-prep"].includes(request.task))
    throw new ModelFault("invalid_input", "invalid student proposal scope");
  const { credentials, connection, policy, current } = resolveFunding(sql, env, owner, currentStudent);
  const counter = new SqlitePaidCounter(sql, owner, () => day.format(Date.now()), {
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
  return result;
}
