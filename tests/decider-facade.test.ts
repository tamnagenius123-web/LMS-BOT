import assert from "node:assert/strict";
import test from "node:test";
import { decide } from "../packages/core/src/decider.js";
const request = { tenantId: "t", requestId: "r", state: null, question: "Choose", choices: [{ id: "a", description: "A" }] };
test("missing DecisionPort requires user choice; no chat model substitution", async () => {
  assert.deepEqual(await decide(request, { port: null, allowedChoiceIds: ["a"] }), { status: "user_choice_required", reason: "decider_unavailable" });
});
test("facade rejects choices outside the request allowlist", async () => {
  const port = { choose: async () => ({ choiceId: "b", rationale: "x", receipt: { providerRequestId: "p", inputTokens: 1, outputTokens: 1, accountedUSD: .01, accounting: "conservative-upper-bound" as const } }) };
  assert.deepEqual(await decide(request, { port, allowedChoiceIds: ["a"] }), { status: "user_choice_required", reason: "invalid_choice" });
});
