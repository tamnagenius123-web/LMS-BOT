import assert from "node:assert/strict";
import test from "node:test";
import type { ProviderId } from "../packages/contracts/src/model.js";
import {
  CONNECTION_CAPABILITIES, PINNED_DECIDER_MODEL, SELECTED_STT_MODEL,
  connectionKindOf, resolveRoute,
  type CapabilitySupport, type ConnectionKind, type CredentialKind,
  type ProviderConnection, type RouteCapability,
} from "../packages/contracts/src/provider-connection.js";

const conn = (
  provider: ProviderId, credentialKind: CredentialKind,
  extra: Partial<ProviderConnection> = {},
): ProviderConnection => ({
  connectionId: `c-${provider}-${credentialKind}`, tenantId: "t1", userId: "u1",
  provider, credentialKind, secretRef: "vault-ref:fixture", credentialVersion: 1,
  status: "active", capabilityObservations: {}, pricingRevision: null, routeRevision: 1,
  ...extra,
});

const KINDS: readonly ConnectionKind[] = [
  "openai-api-key", "anthropic-api-key", "openrouter-api-key", "ssu-baze-api-key", "chatgpt-sign-in",
  "google-workspace",
];
const CAPS: readonly RouteCapability[] = ["generation", "decider", "lecture-stt", "transcription", "image", "embedding"];

test("capability matrix matches the BYOK memo table for every connection kind", () => {
  // LMS_BOT_DELTA_BYOK_DECIDER_MEMO §2: rows are user connections, columns are
  // general generation / pinned Decider / selected MAI lecture STT.
  // Owner decision 2026-11-30 (rules review N-1): the memo's third column was
  // always the *selected MAI lecture STT*, so the contract now names it
  // lecture-stt and adds transcription — general transcription on a
  // connection's own provider surface (e.g. an OpenAI key's own models).
  const expected: Record<ConnectionKind, Record<RouteCapability, CapabilitySupport>> = {
    "openai-api-key": { generation: "supported", decider: "unsupported", "lecture-stt": "unsupported", transcription: "supported", image: "unsupported", embedding: "supported" },
    "anthropic-api-key": { generation: "supported", decider: "unsupported", "lecture-stt": "unsupported", transcription: "unsupported", image: "unsupported", embedding: "unsupported" },
    "openrouter-api-key": { generation: "supported", decider: "supported", "lecture-stt": "supported", transcription: "supported", image: "unsupported", embedding: "supported" },
    "ssu-baze-api-key": { generation: "supported", decider: "unsupported", "lecture-stt": "unsupported", transcription: "unsupported", image: "supported", embedding: "unsupported" },
    "chatgpt-sign-in": { generation: "granted-only", decider: "unsupported", "lecture-stt": "unsupported", transcription: "unsupported", image: "unsupported", embedding: "unsupported" },
    // GW01: Workspace serves scopes, not model routes — all unsupported.
    "google-workspace": { generation: "unsupported", decider: "unsupported", "lecture-stt": "unsupported", transcription: "unsupported", image: "unsupported", embedding: "unsupported" },
  };
  assert.deepEqual(Object.keys(CONNECTION_CAPABILITIES).sort(), [...KINDS].sort());
  for (const kind of KINDS) {
    for (const cap of CAPS) {
      assert.equal(CONNECTION_CAPABILITIES[kind][cap], expected[kind][cap], `${kind}/${cap}`);
    }
  }
});

test("connection kind derives from provider + credential kind; chatgpt is openai-only", () => {
  assert.equal(connectionKindOf("openai", "api-key"), "openai-api-key");
  assert.equal(connectionKindOf("anthropic", "api-key"), "anthropic-api-key");
  assert.equal(connectionKindOf("openrouter", "api-key"), "openrouter-api-key");
  assert.equal(connectionKindOf("ssu-baze", "api-key"), "ssu-baze-api-key");
  assert.equal(connectionKindOf("openai", "chatgpt-sign-in"), "chatgpt-sign-in");
  assert.equal(connectionKindOf("anthropic", "chatgpt-sign-in"), null);
  assert.equal(connectionKindOf("openrouter", "chatgpt-sign-in"), null);
  assert.equal(connectionKindOf("ssu-baze", "chatgpt-sign-in"), null);
  // GW01: google-oauth pairs only with the google provider, both ways.
  assert.equal(connectionKindOf("google", "google-oauth"), "google-workspace");
  assert.equal(connectionKindOf("openai", "google-oauth"), null);
  assert.equal(connectionKindOf("google", "api-key"), null);
  assert.equal(connectionKindOf("google", "chatgpt-sign-in"), null);
});

test("generation resolves for every api-key connection, under its own provider identity", () => {
  for (const provider of ["openai", "anthropic", "openrouter", "ssu-baze"] as const) {
    const r = resolveRoute(conn(provider, "api-key"), "generation");
    assert.equal(r.status, "resolved", provider);
    if (r.status === "resolved") {
      // A BAZE route resolves as ssu-baze, never falsified as a direct OpenAI call.
      assert.equal(r.provider, provider);
      assert.equal(r.modelPin, null);
    }
  }
});

test("decider resolves only via OpenRouter and carries the pinned Perplexity model", () => {
  const r = resolveRoute(conn("openrouter", "api-key"), "decider");
  assert.equal(r.status, "resolved");
  if (r.status === "resolved") {
    assert.equal(r.provider, "openrouter");
    assert.equal(r.modelPin, "perplexity/pplx-decider-v1.3");
    assert.equal(r.modelPin, PINNED_DECIDER_MODEL);
  }
  for (const provider of ["openai", "anthropic", "ssu-baze"] as const) {
    const refused = resolveRoute(conn(provider, "api-key"), "decider");
    assert.equal(refused.status, "refused", provider);
    if (refused.status === "refused") assert.equal(refused.code, "missing_route");
  }
});

test("lecture-stt resolves only via OpenRouter, pinned to the selected MAI model", () => {
  const r = resolveRoute(conn("openrouter", "api-key"), "lecture-stt");
  assert.equal(r.status, "resolved");
  if (r.status === "resolved") assert.equal(r.modelPin, SELECTED_STT_MODEL);
  assert.equal(SELECTED_STT_MODEL, "microsoft/mai-transcribe-2");
  for (const provider of ["openai", "anthropic", "ssu-baze"] as const) {
    const refused = resolveRoute(conn(provider, "api-key"), "lecture-stt");
    assert.equal(refused.status, "refused", provider);
    if (refused.status === "refused") assert.equal(refused.code, "missing_route");
  }
});

test("transcription resolves per-connection on the provider's own surface, with no model pin", () => {
  // The point of the split: an OpenAI key serves general transcription
  // with OpenAI's own transcription models — it borrows nothing from
  // OpenRouter, and no model is pinned (the adapter chooses, as with
  // generation).
  for (const provider of ["openai", "openrouter"] as const) {
    const r = resolveRoute(conn(provider, "api-key"), "transcription");
    assert.equal(r.status, "resolved", provider);
    if (r.status === "resolved") {
      assert.equal(r.provider, provider);
      assert.equal(r.modelPin, null);
    }
  }
  // Kinds whose provider sells no transcription surface of its own
  // refuse typed — the capability is missing, never borrowed.
  for (const provider of ["anthropic", "ssu-baze"] as const) {
    const refused = resolveRoute(conn(provider, "api-key"), "transcription");
    assert.equal(refused.status, "refused", provider);
    if (refused.status === "refused") assert.equal(refused.code, "missing_route");
  }
});

test("the split holds on one connection: OpenAI transcription resolves while lecture-stt refuses", () => {
  const openai = conn("openai", "api-key");
  assert.equal(resolveRoute(openai, "transcription").status, "resolved");
  const lecture = resolveRoute(openai, "lecture-stt");
  assert.equal(lecture.status, "refused");
  if (lecture.status === "refused") {
    assert.equal(lecture.code, "missing_route");
    assert.match(lecture.reason, /no fallback route is substituted/);
  }
  // Observation discipline carries over: an observed-unavailable
  // transcription refuses instead of resolving on hope.
  const unavailable = resolveRoute(
    conn("openai", "api-key", { capabilityObservations: { transcription: "unavailable" } }), "transcription",
  );
  assert.equal(unavailable.status, "refused");
  if (unavailable.status === "refused") assert.equal(unavailable.code, "missing_route");
});

test("a missing capability is a typed refusal — never a silent route to another provider", () => {
  const r = resolveRoute(conn("openai", "api-key"), "decider");
  assert.equal(r.status, "refused");
  // The refusal names no substitute provider and carries no route.
  assert.equal("provider" in r, false);
  assert.equal("modelPin" in r, false);
});

test("chatgpt generation is granted-only: unverified refuses, a verified grant resolves", () => {
  const unverified = resolveRoute(conn("openai", "chatgpt-sign-in"), "generation");
  assert.equal(unverified.status, "refused");
  if (unverified.status === "refused") assert.equal(unverified.code, "capability_unverified");

  const granted = resolveRoute(
    conn("openai", "chatgpt-sign-in", { capabilityObservations: { generation: "verified" } }),
    "generation",
  );
  assert.equal(granted.status, "resolved");
  if (granted.status === "resolved") {
    assert.equal(granted.kind, "chatgpt-sign-in");
    // The result provider remains OpenAI; the connection kind stays distinct.
    assert.equal(granted.provider, "openai");
  }
  // Even with a generation grant, decider, lecture-stt and transcription stay refused.
  for (const cap of ["decider", "lecture-stt", "transcription"] as const) {
    const r = resolveRoute(
      conn("openai", "chatgpt-sign-in", { capabilityObservations: { generation: "verified" } }), cap,
    );
    assert.equal(r.status, "refused", cap);
  }
});

test("unknown provider/credential combinations refuse as unknown_connection_kind", () => {
  for (const provider of ["anthropic", "openrouter", "ssu-baze"] as const) {
    const r = resolveRoute(conn(provider, "chatgpt-sign-in"), "generation");
    assert.equal(r.status, "refused", provider);
    if (r.status === "refused") assert.equal(r.code, "unknown_connection_kind");
  }
});

test("non-active connections refuse even supported capabilities", () => {
  for (const status of ["paused", "reauth_required", "disabled"] as const) {
    const r = resolveRoute(conn("openrouter", "api-key", { status }), "generation");
    assert.equal(r.status, "refused", status);
    if (r.status === "refused") assert.equal(r.code, "connection_not_active");
  }
});

test("an observed-unavailable capability refuses as missing route; unverified still resolves", () => {
  const unavailable = resolveRoute(
    conn("openrouter", "api-key", { capabilityObservations: { decider: "unavailable" } }), "decider",
  );
  assert.equal(unavailable.status, "refused");
  if (unavailable.status === "refused") assert.equal(unavailable.code, "missing_route");

  const unverified = resolveRoute(
    conn("openrouter", "api-key", { capabilityObservations: { decider: "unverified" } }), "decider",
  );
  assert.equal(unverified.status, "resolved");
});

test("connection metadata round-trips JSON unchanged and holds no secret material", () => {
  const c = conn("ssu-baze", "api-key", { pricingRevision: "ssu-account-profile:v1", routeRevision: 3 });
  assert.deepEqual(JSON.parse(JSON.stringify(c)), c);
  assert.equal("apiKey" in c, false);
  assert.equal("secret" in c, false);
  // secretRef is a vault reference, never the key itself.
  assert.match(c.secretRef, /^vault-ref:/);
});
