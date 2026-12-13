import { z } from "zod";
import { domainTasks, type DomainPaidAction, type DomainModelAction, type DomainReply } from "../../../../packages/contracts/src/domain-paid.js";
import { ModelFault, PaidCallActive, type ModelRequest, type PaidMeter } from "../../../../packages/contracts/src/model.js";
import type { SpeechChunk, SpeechProfile } from "../../../../packages/contracts/src/speech.js";
import { hashValue } from "../../../../packages/core/src/collection.js";
import { TenantProviderFactory } from "../../../../packages/providers/src/provider-factory.js";
import { MAI_TRANSCRIBE_PROFILE, MAI_TRANSCRIBE_PRICING, MAI_TRANSCRIBE_UPPER_USD_PER_SECOND, type SpeechAudioPort } from "../../../../packages/providers/src/openrouter-speech.js";
import { TERRA_MODEL, TERRA_PRICING, type TerraAttemptMeter } from "../../../../packages/providers/src/terra.js";
import { BAZE_SSU_UNBILLED_RULE } from "../../../../packages/contracts/src/baze-pricing.js";
import { BAZE_CATALOG_REVISION, BAZE_OWNER_PIN } from "../../../../packages/contracts/src/model-routing.js";
import { BazeRateLimiter, type BazeRoutedMeter } from "../../../../packages/providers/src/baze.js";
import { bazeOwnerPinBinding } from "../../../../packages/providers/src/baze-owner-pin.js";
import { readPaidUsage, SqlitePaidCounter } from "../../../../packages/vault/src/paid-counter.js";
import type { SqlPort } from "../../../../packages/vault/src/sql.js";
import { billingDay, studentPayerBinding } from "./student-payer-binding.js";
import { isAppTenant } from "./authority-scope.js";

const usd = z.number().positive().max(5);
const route = { connectionId: z.string().min(1).max(256), credentialVersion: z.int().positive(),
  routeRevision: z.int().positive(), priceRevision: z.string().min(1).max(256), subBudgetUSD: usd };
const grantSchema = z.strictObject({
  capUSD: usd, startsAtMs: z.int().nonnegative(), endsAtMs: z.int().positive(),
  actions: z.array(z.enum(["notice-digest.classify", "study-page-builder.build", "media-transcribe.transcribe"])).min(1).max(3),
  // One generation route per grant: the Terra pin or the BK11 BAZE owner
  // pin. Never both, so a refusal on one is never answered by the other.
  generation: z.union([
    z.strictObject({ ...route, model: z.literal(TERRA_MODEL), inputUpperPerMillion: z.literal(TERRA_PRICING.inputUpperPerMillion),
      outputPerMillion: z.literal(TERRA_PRICING.outputPerMillion) }),
    z.strictObject({ ...route, provider: z.literal("ssu-baze"), connectionId: z.literal("deployment-ssu-baze"),
      priceRevision: z.literal(BAZE_CATALOG_REVISION), reasoningEffort: z.literal(BAZE_OWNER_PIN.reasoningEffort),
      lowModel: z.literal(BAZE_OWNER_PIN.tierModels.low), mediumModel: z.literal(BAZE_OWNER_PIN.tierModels.medium),
      highModel: z.literal(BAZE_OWNER_PIN.tierModels.high), creditsPerUsd: z.literal(BAZE_SSU_UNBILLED_RULE.creditsPerUsd),
      maskingCreditsPerCall: z.literal(BAZE_SSU_UNBILLED_RULE.maskingCreditsPerCall) }),
  ]).optional(),
  speech: z.strictObject({ ...route, model: z.literal(MAI_TRANSCRIBE_PROFILE.model), priceRevision: z.literal(MAI_TRANSCRIBE_PRICING.verifiedAt),
    upperUSDPerSecond: z.literal(MAI_TRANSCRIBE_UPPER_USD_PER_SECOND) }).optional(),
}).refine(g => g.startsAtMs < g.endsAtMs && (g.generation?.subBudgetUSD ?? 0) + (g.speech?.subBudgetUSD ?? 0) <= g.capUSD
  && g.actions.every(a => a === "media-transcribe.transcribe" ? !!g.speech : !!g.generation));

/** Operator provisioning inside this app owner's Secret DO. No HTTP or RPC method writes grants. */
export function registerDomainPaidPolicy(sql: SqlPort, owner: string, value: z.infer<typeof grantSchema>): void {
  if (!isAppTenant(owner)) throw new Error("invalid domain funding owner");
  const policy = JSON.stringify(grantSchema.parse(value));
  sql.run("CREATE TABLE IF NOT EXISTS domain_paid_grant(owner TEXT PRIMARY KEY, policy TEXT NOT NULL)");
  sql.run("INSERT INTO domain_paid_grant VALUES(?,?) ON CONFLICT(owner) DO UPDATE SET policy=excluded.policy", owner, policy);
}
// One limiter per BAZE member account for this isolate: the documented
// 120 req / 60 s limit is per member, and a funding object is built per call.
const bazeLimiters = new Map<string, BazeRateLimiter>();
const unavailable = () => new ModelFault("budget_wait", "domain funding unavailable");
export async function paidReply<T>(run: () => Promise<T>): Promise<DomainReply<T>> {
  try { return { ok: true, value: await run() }; }
  catch (error) { return { ok: false, code: error instanceof PaidCallActive ? "paid_call_active"
    : error instanceof ModelFault ? error.code : "budget_wait" }; }
}
export class DomainPaidFunding {
  constructor(private readonly sql: SqlPort, private readonly env: Readonly<Record<string, string | undefined>>,
    private readonly owner: string, private readonly generationCurrent: () => boolean, private readonly sessionCurrent: () => Promise<boolean>,
    private readonly http: typeof fetch, private readonly audio?: SpeechAudioPort, private readonly now = Date.now) {}

  private binding(action: DomainPaidAction) {
    const { sql, owner } = this;
    if (!isAppTenant(owner) || !Object.hasOwn(domainTasks, action) || !sql.rows("SELECT 1 FROM sqlite_schema WHERE type='table' AND name='domain_paid_grant'").length)
      throw unavailable();
    const read = () => sql.rows("SELECT policy FROM domain_paid_grant WHERE owner=?", owner)[0]?.policy;
    const serialized = read();
    if (typeof serialized !== "string") throw unavailable();
    const grant = grantSchema.parse(JSON.parse(serialized));
    const speech = action === "media-transcribe.transcribe", pin = speech ? grant.speech : grant.generation;
    if (!pin || !grant.actions.includes(action) || (speech && billingDay.format(this.now()) > MAI_TRANSCRIBE_PRICING.launchThrough)) throw unavailable();
    const route: "lecture-stt" | "generation" = speech ? "lecture-stt" : "generation";
    const payer = studentPayerBinding(sql, this.env, owner, { ...pin, startsAtMs: grant.startsAtMs, endsAtMs: grant.endsAtMs },
      speech ? "openrouter" : pin && "provider" in pin ? "ssu-baze" : "openai", route, () => read() === serialized && this.generationCurrent(), this.now);
    const current = async () => { try { return await this.sessionCurrent() && payer.current(); } catch { return false; } };
    return { ...payer, authorized: current, grant, route, pin };
  }

  async ready(action: DomainPaidAction) {
    try {
      const b = this.binding(action);
      if (action === "media-transcribe.transcribe" && !this.audio) return false;
      const day = billingDay.format(this.now()), usage = readPaidUsage(this.sql, this.owner, day);
      if (usage.metered) {
        const [state] = this.sql.rows("SELECT day,busy,since,frozen FROM paid_counter WHERE tenant=?", this.owner);
        if ((state?.busy && this.now() - Number(state.since) <= 600_000) || (state?.day === day && state.frozen)) return false;
        const [route] = this.sql.rows("SELECT used,frozen FROM paid_counter_routes WHERE tenant=? AND day=? AND route=?",
          this.owner, day, b.route);
        if (route?.frozen) return false;
        const holds = this.sql.rows("SELECT bound_usd,route FROM paid_receipts WHERE tenant=? AND day<>? AND status IN ('reserved','unknown')", this.owner, day);
        const carry = holds.reduce((sum, hold) => sum + Number(hold.bound_usd), 0);
        if (usage.spentUSD + usage.heldUSD + carry >= b.grant.capUSD || Number(route?.used ?? 0)
          + holds.reduce((total, hold) => total + (hold.route === b.route ? Number(hold.bound_usd) : 0), 0) >= b.pin.subBudgetUSD) return false;
      }
      return b.authorized();
    } catch { return false; }
  }

  async generate(action: DomainModelAction, request: ModelRequest) {
    if (request.tenantId !== this.owner || !Object.hasOwn(domainTasks, action)
      || !(domainTasks[action] as readonly string[]).includes(request.task)) throw new ModelFault("invalid_input", "invalid domain model scope");
    const b = this.binding(action);
    if (!await b.authorized()) throw unavailable();
    const counter = new SqlitePaidCounter(this.sql, this.owner, () => billingDay.format(this.now()), {
      now: this.now, capUSD: b.grant.capUSD, subBudgetsUSD: { generation: b.pin.subBudgetUSD },
    });
    const meter: PaidMeter & TerraAttemptMeter & BazeRoutedMeter = { run: counter.run.bind(counter),
      runAttempt: (ctx, bound, call) => counter.runAuthorizedRoutedAttempt({ ...ctx, route: "generation" }, bound, b.authorized, call),
      runRoutedAttempt: (ctx, bound, call) => counter.runAuthorizedRoutedAttempt({ ...ctx, route: "generation" }, bound, b.authorized, call) };
    const baze = "provider" in b.pin ? bazeOwnerPinBinding(await hashValue(["bk11-account", this.owner]),
      bazeLimiters.get(b.connection.connectionId) ?? bazeLimiters.set(b.connection.connectionId, new BazeRateLimiter()).get(b.connection.connectionId)!) : undefined;
    const port = new TenantProviderFactory(this.owner, this.owner, { credentials: b.credentials, meter,
      audio: { async readChunkAudio() { throw unavailable(); } }, http: this.http,
      maySendOpenAiGeneration: b.current, generationSessionCurrent: b.authorized, ...(baze ? { baze } : {}) }).modelPort(b.connection);
    return port.generate(request);
  }

  async transcribe(chunk: SpeechChunk, profile: SpeechProfile, attempt: number) {
    if (chunk.tenantId !== this.owner || chunk.audio.tenantId !== this.owner || chunk.recording.tenantId !== this.owner
      || !Number.isInteger(attempt) || attempt < 1 || attempt > 2 || !this.audio) throw new ModelFault("invalid_input", "invalid domain speech scope");
    const b = this.binding("media-transcribe.transcribe");
    if (!await b.authorized()) throw unavailable();
    const counter = new SqlitePaidCounter(this.sql, this.owner, () => billingDay.format(this.now()), {
      now: this.now, capUSD: b.grant.capUSD, subBudgetsUSD: { "lecture-stt": b.pin.subBudgetUSD },
    });
    const attemptId = "domain-stt/" + await hashValue([this.owner, chunk.audio, attempt]);
    const requestDigest = await hashValue([chunk, profile]);
    const meter: PaidMeter = { run: async (bound, call) => {
      const paid = await counter.runAuthorizedRoutedAttempt({ route: "lecture-stt", attemptId, requestDigest,
        connectionId: b.connection.connectionId, credentialVersion: b.connection.credentialVersion }, bound, b.authorized, call);
      if (paid.kind === "replayed") throw unavailable();
      return paid.value;
    } };
    const port = new TenantProviderFactory(this.owner, this.owner, { credentials: b.credentials, meter, audio: this.audio,
      http: this.http, speechOptions: { maySend: b.current, sessionCurrent: b.authorized, now: () => new Date(this.now()) } }).speechPort(b.connection);
    return port.transcribe(chunk, profile);
  }
}
