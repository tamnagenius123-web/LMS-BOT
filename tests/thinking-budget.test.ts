import assert from "node:assert/strict";
import test from "node:test";
import {
  LANDED_ADAPTER_CONTROLS, THINKING_BUDGET_TOKENS, THINKING_LEVELS, aaVariantLevel, effortReceipt, evidenceAppliesAt, resolveEffort,
} from "../packages/contracts/src/thinking-budget.js";

// ER01 — five-level thinking budget, provider-effort compatibility, effective-effort reporting.

test("five ordered levels carry the 8K/16K/64K/96K/128K budgets", () => {
  assert.deepEqual(THINKING_LEVELS, ["low", "medium", "high", "xhigh", "max"]);
  assert.deepEqual(THINKING_LEVELS.map(l => THINKING_BUDGET_TOKENS[l]), [8_192, 16_384, 65_536, 98_304, 131_072]);
});

test("an effort-enum route delivers the highest supported level not above the request, and says when it downgraded", () => {
  const openai = LANDED_ADAPTER_CONTROLS["openai-api-key"]!;
  assert.deepEqual(resolveEffort("medium", openai), { status: "resolved", requested: "medium", effective: "medium",
    budgetTokens: THINKING_BUDGET_TOKENS.medium, native: { parameter: "reasoning.effort", value: "medium" }, downgraded: false });
  assert.deepEqual(resolveEffort("max", openai), { status: "resolved", requested: "max", effective: "high",
    budgetTokens: THINKING_BUDGET_TOKENS.high, native: { parameter: "reasoning.effort", value: "high" }, downgraded: true });
  const highOnly = { kind: "effort-enum" as const, parameter: "reasoning.effort", supported: ["high", "max"] as const };
  assert.deepEqual(resolveEffort("low", highOnly), { status: "incompatible", requested: "low",
    reason: "the route's lowest effort is above the requested budget" });
});

test("a budget-token route is capped by the route maximum and never above the request", () => {
  const capped = { kind: "budget-tokens" as const, parameter: "thinking.budget_tokens", maxTokens: 100_000 };
  assert.deepEqual(resolveEffort("max", capped), { status: "resolved", requested: "max", effective: "xhigh",
    budgetTokens: 98_304, native: { parameter: "thinking.budget_tokens", value: 98_304 }, downgraded: true });
  assert.deepEqual(resolveEffort("high", capped), { status: "resolved", requested: "high", effective: "high",
    budgetTokens: 65_536, native: { parameter: "thinking.budget_tokens", value: 65_536 }, downgraded: false });
  assert.equal(resolveEffort("low", { ...capped, maxTokens: 4_000 }).status, "incompatible");
});

test("a route with no reasoning control reports effective effort none, never the requested level", () => {
  assert.deepEqual(LANDED_ADAPTER_CONTROLS["ssu-baze"], { kind: "none" });
  assert.deepEqual(resolveEffort("medium", LANDED_ADAPTER_CONTROLS["ssu-baze"]!), { status: "resolved", requested: "medium",
    effective: "none", budgetTokens: null, native: null, downgraded: true });
  assert.equal(LANDED_ADAPTER_CONTROLS["anthropic-api-key"], undefined, "no generation adapter has landed for this route");
});

test("the effort receipt reports what was delivered and whether observed reasoning stayed inside the budget", () => {
  const r = resolveEffort("max", LANDED_ADAPTER_CONTROLS["openai-api-key"]!);
  assert.deepEqual(effortReceipt(r, { reasoningTokens: 70_000 }), { requested: "max", effective: "high", downgraded: true,
    budgetTokens: 65_536, reasoningTokens: 70_000, overBudget: true });
  assert.deepEqual(effortReceipt(r, { reasoningTokens: null }).overBudget, null);
  assert.throws(() => effortReceipt(resolveEffort("low", { kind: "effort-enum", parameter: "p", supported: ["max"] }), { reasoningTokens: 1 }));
});

test("benchmark evidence applies only at the effort variant it was measured at", () => {
  assert.equal(aaVariantLevel("GPT-6.1 Terra (Medium)"), "medium");
  assert.equal(aaVariantLevel("Claude Opus 5.5 (XHigh)"), "xhigh");
  assert.equal(aaVariantLevel("Some Model"), null, "an unsuffixed AA entry does not state its variant");
  assert.equal(evidenceAppliesAt("GPT-6.1 Terra (Low)", "high"), false);
  assert.equal(evidenceAppliesAt("GPT-6.1 Terra (High)", "high"), true);
  assert.equal(evidenceAppliesAt("Some Model", "max"), false);
});
