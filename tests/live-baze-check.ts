// BK11 live acceptance for the SSU BAZE generation route — NOT a test (the
// suite glob is tests/*.test.ts, so CI never spends credits). Opt in with
// LMS_BOT_LIVE_PAID=1. The owner's key is never read here: run inside an
// environment whose egress proxy injects it for factchat-cloud.mindlogic.ai,
// with NODE_USE_ENV_PROXY=1 so Node's fetch uses that proxy. The vault holds
// the placeholder "proxy-injected" in its place.
//
// Exactly two paid calls, each bracketed by free /credits/ reads:
// 1. the deployment path end to end — DeploymentProviderEnv registration of
//    SSU_API_KEY, the operator's pricing/route provisioning, the BK11 grant
//    pin and DomainPaidFunding.generate (notice-extract, medium -> deepseek);
// 2. the low-tier pin through the factory (daily-chat -> glm), which no
//    domain action carries today.
// Output: one JSON line per call with tokens, settled credits and the
// measured credit delta. No key material is printed.
import { BAZE_CATALOG_REVISION } from "../packages/contracts/src/model-routing.js";
import type { ModelRequest } from "../packages/contracts/src/model.js";
import { bazeOwnerPinBinding } from "../packages/providers/src/baze-owner-pin.js";
import { BazeRateLimiter } from "../packages/providers/src/baze.js";
import { ConnectionService } from "../packages/providers/src/connection-service.js";
import { DeploymentProviderEnv } from "../packages/providers/src/env-provider.js";
import { TenantProviderFactory } from "../packages/providers/src/provider-factory.js";
import { masterKeyFromEnv } from "../packages/vault/src/credentials.js";
import { nodeSqlitePort } from "../packages/vault/src/node-sqlite.js";
import { ProviderCredentialVault } from "../packages/vault/src/provider-credentials.js";
import { SqlitePaidCounter } from "../packages/vault/src/paid-counter.js";
import { DomainPaidFunding, registerDomainPaidPolicy } from "../workers/gateway/src/durable/domain-paid-funding.js";
import { billingDay } from "../workers/gateway/src/durable/student-payer-binding.js";
import { LIVE_OPT_IN } from "./live-terra-opt-in.js";

if (process.env[LIVE_OPT_IN] !== "1") {
  console.error(`refusing to spend: this script makes two paid BAZE calls; set ${LIVE_OPT_IN}=1 to opt in`);
  process.exit(2);
}
const GATEWAY = "https://factchat-cloud.mindlogic.ai/v1/gateway";
const usedCredits = async (): Promise<number> => {
  const r = await fetch(`${GATEWAY}/credits/`);
  if (!r.ok) throw new Error(`credits read failed: HTTP ${r.status}`);
  // monthly_allocated.used carries the 4-place deduction; total.used is rounded to 2 places.
  return ((await r.json()) as { monthly_allocated: { used: number } }).monthly_allocated.used;
};
// Records the usage block of each chat response for the evidence line.
const usages: unknown[] = [];
const http: typeof fetch = async (input, init) => {
  const response = await fetch(input, init);
  const copy = response.clone();
  try { usages.push(((await copy.json()) as { usage?: unknown }).usage ?? null); } catch { usages.push(null); }
  return response;
};
const settle = () => new Promise(resolve => setTimeout(resolve, 5_000));

const owner = "app:" + "b".repeat(32);
const env = { LMS_BOT_MASTER_KEY: Buffer.alloc(32, 11).toString("base64"), SSU_API_KEY: "proxy-injected" };
const { sql, close } = nodeSqlitePort();
try {
  // The owner's operator steps, as the slice-2 PR body lists them.
  const registration = new DeploymentProviderEnv(sql, env, http).registerDeploymentConnections(owner, owner);
  const entry = registration.entries.find(e => e.connectionId === "deployment-ssu-baze")!;
  if (entry.state !== "registered") throw new Error(`deployment registration: ${entry.state}`);
  const credentials = new ProviderCredentialVault(sql, masterKeyFromEnv(env, "LMS_BOT_MASTER_KEY", "v1"));
  const routes = new ConnectionService(sql, { credentials, checks: { async check() { return null; } } });
  const conn = routes.getConnection(owner, owner, "deployment-ssu-baze")!;
  routes.registerConnection({ ...conn, pricingRevision: BAZE_CATALOG_REVISION });
  if (routes.switchRoute(owner, owner, "generation", "deployment-ssu-baze").status !== "switched") throw new Error("route switch refused");
  const pinned = routes.getConnection(owner, owner, "deployment-ssu-baze")!;
  const now = Date.now();
  registerDomainPaidPolicy(sql, owner, { capUSD: 0.5, startsAtMs: now - 1000, endsAtMs: now + 600_000,
    actions: ["notice-digest.classify"], generation: { subBudgetUSD: 0.3, connectionId: "deployment-ssu-baze",
      credentialVersion: pinned.credentialVersion, routeRevision: pinned.routeRevision, priceRevision: BAZE_CATALOG_REVISION,
      provider: "ssu-baze", reasoningEffort: "high", lowModel: "glm-5.3-flash", mediumModel: "deepseek-v4.1-flash",
      highModel: "deepseek-v4.1-flash", creditsPerUsd: 1000, maskingCreditsPerCall: 5 } });
  const funding = new DomainPaidFunding(sql, env, owner, () => true, async () => true, http);
  const day = billingDay.format(Date.now());

  const report = async (label: string, run: () => Promise<{ model: string; text: string }>, receipts: () => { nativeAmount: number | null; accountedUSD: number | null; status: string }[]) => {
    const before = await usedCredits();
    const result = await run();
    await settle();
    const delta = Math.round((await usedCredits() - before) * 10_000) / 10_000;
    const receipt = receipts().at(-1)!;
    console.log(JSON.stringify({ label, model: result.model, textChars: result.text.length, usage: usages.at(-1),
      receiptStatus: receipt.status, settledCredits: receipt.nativeAmount, accountedUSD: receipt.accountedUSD, creditDelta: delta,
      matches: receipt.nativeAmount === delta }));
  };
  const counterRows = () => new SqlitePaidCounter(sql, owner, () => day).receipts(day);
  const medium: ModelRequest = { tenantId: owner, requestId: `bk11-live-${now}-medium`, task: "notice-extract", effort: "medium",
    instructions: "Classify the notice. Reply with one short JSON object.", input: "Midterm exam moved to Friday 10:00, room 304.", maxOutputTokens: 1024 };
  await report("domain-grant/notice-extract", () => funding.generate("notice-digest.classify", medium), counterRows);

  const tenant = "bk11-live-factory";
  const factoryCredentials = new ProviderCredentialVault(sql, masterKeyFromEnv(env, "LMS_BOT_MASTER_KEY", "v1"));
  const ref = { tenantId: tenant, userId: tenant, connectionId: "deployment-ssu-baze" };
  factoryCredentials.store(ref, { kind: "ssu-baze-api-key", apiKey: "proxy-injected" });
  const meter = new SqlitePaidCounter(sql, tenant, () => day, { subBudgetsUSD: { generation: 0.3 } });
  const port = new TenantProviderFactory(tenant, tenant, { credentials: factoryCredentials, meter, http,
    audio: { async readChunkAudio() { throw new Error("unused"); } },
    baze: bazeOwnerPinBinding("bk11-live", new BazeRateLimiter()) }).modelPort({ ...ref, provider: "ssu-baze",
    credentialKind: "api-key", secretRef: "vault-ref:ssu-baze", credentialVersion: 1, status: "active",
    capabilityObservations: {}, pricingRevision: BAZE_CATALOG_REVISION, routeRevision: 1 });
  await report("factory/daily-chat", () => port.generate({ tenantId: tenant, requestId: `bk11-live-${now}-low`, task: "daily-chat",
    effort: "low", instructions: "Answer in one sentence.", input: "What is a syllabus?", maxOutputTokens: 512 }), () => meter.receipts(day));
} finally { close(); }
