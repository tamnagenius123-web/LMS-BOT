// Live rehearsal for B02.6 — NOT a test (the npm test glob is tests/*.test.ts,
// so the suite never spends money). Run via scripts/run-live-terra.py, which
// injects the custom.openai surrogate as OPENAI_API_KEY at runtime; the key is
// never written to disk or printed. Exactly one paid generation is performed,
// and only when LMS_BOT_LIVE_PAID=1 is set: a key in the environment is not consent.
// The counter below is in-memory and starts at $0 on every run, so it bounds this
// single call only — it does NOT enforce the daily cap across runs.
import { TERRA_MODEL, TERRA_PRICING, TerraTestAdapter } from "../packages/providers/src/terra.js";
import type { KeyVaultPort } from "../packages/contracts/src/model.js";
import { SqlitePaidCounter } from "../packages/vault/src/paid-counter.js";
import { nodeSqlitePort } from "../packages/vault/src/node-sqlite.js";
import { liveSpendRefusal } from "./live-terra-opt-in.js";

const refusal = liveSpendRefusal(process.env);
if (refusal) { console.error(refusal); process.exit(2); }
const key = process.env.OPENAI_API_KEY;
if (!key) { console.error("OPENAI_API_KEY is not set; run via scripts/run-live-terra.py"); process.exit(2); }
const headers = { Authorization: `Bearer ${key}`, "Content-Type": "application/json" };

// Free pre-flight: the design-pinned model must exist on this key.
const models = await fetch("https://api.openai.com/v1/models", { headers });
if (!models.ok) { console.error(`models list failed: HTTP ${models.status}`); process.exit(2); }
const ids = ((await models.json()) as { data: { id: string }[] }).data.map(m => m.id);
if (!ids.includes(TERRA_MODEL)) { console.error(`model ${TERRA_MODEL} not available on this key`); process.exit(2); }

const request = {
  tenantId: "owner-test", requestId: `live-${Date.now()}`, task: "daily-chat" as const, effort: "low" as const,
  instructions: "Reply with exactly one short word.", input: "Say: ready", maxOutputTokens: 32,
};
// Count the exact request (free endpoint) and print the profile + the bound the
// adapter will reserve, before the one paid call.
const counted = await fetch("https://api.openai.com/v1/responses/input_tokens", {
  method: "POST", headers, body: JSON.stringify({ model: TERRA_MODEL, instructions: request.instructions, input: request.input }),
});
if (!counted.ok) { console.error(`input_tokens failed: HTTP ${counted.status}`); process.exit(2); }
const inputTokens = ((await counted.json()) as { input_tokens: number }).input_tokens;
const bound = Math.ceil(inputTokens * TERRA_PRICING.inputUpperPerMillion + request.maxOutputTokens * TERRA_PRICING.outputPerMillion) / 1_000_000;
console.log(`profile: model=${TERRA_MODEL} pricingVerifiedAt=${TERRA_PRICING.verifiedAt} inputUpper=$${TERRA_PRICING.inputUpperPerMillion}/M output=$${TERRA_PRICING.outputPerMillion}/M`);
console.log(`counted input tokens=${inputTokens}; reserved debit bound=$${bound.toFixed(6)} (in-memory counter: per-run bound only, no daily cap across runs)`);

const vault: KeyVaultPort = { async resolve() { return key; } };
const { sql } = nodeSqlitePort();
const day = new Date().toLocaleDateString("en-CA", { timeZone: "Asia/Seoul" });
const meter = new SqlitePaidCounter(sql, request.tenantId, () => day);
const adapter = new TerraTestAdapter(request.tenantId, "owner-openai", vault, meter);
const result = await adapter.generate(request);
console.log(`response ok: provider=${result.provider} model=${result.model} effort=${result.effort} text=${JSON.stringify(result.text)}`);
console.log(`receipt: providerRequestId=${result.receipt.providerRequestId} inputTokens=${result.receipt.inputTokens} outputTokens=${result.receipt.outputTokens} accountedUSD=$${result.receipt.accountedUSD}`);
const row = sql.rows("SELECT day, used, busy, frozen FROM paid_counter WHERE tenant=?", request.tenantId)[0];
console.log(`paid_counter readback: day=${row?.day} used=$${Number(row?.used).toFixed(6)} busy=${row?.busy} frozen=${row?.frozen}`);
