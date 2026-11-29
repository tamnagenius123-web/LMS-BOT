import type { ProviderId } from "./model.js";

// ProviderConnection contract and route registry (BK01).
// Design source: LMS_BOT_DELTA_BYOK_DECIDER_MEMO §§2–3, confirmed by
// ROUND2_SUPPLEMENT §7. A user connection serves only the capabilities its
// own matrix row grants: connecting one provider cannot confer capabilities
// sold by another, and a missing capability stays visible as a typed
// refusal — it never silently borrows another connection's route, the
// operator's key, or a chat-prompt imitation of the Decider.
//
// This module is the contract only: nonsecret connection metadata, the
// static capability matrix, and route resolution. Credential envelopes
// (BK02), composition-root binding (BK03/BK04) and provider adapters
// (BK05–BK07) build on it; no secret material ever appears here.

// How the credential was obtained. "chatgpt-sign-in" is the official
// OAuth consent flow only — no password/cookie collection, no relay.
// "google-oauth" (GW01) is the user's Google consent flow for Workspace
// (Drive/Gmail/Calendar) — likewise OAuth tokens only, and it pairs
// exclusively with the "google" provider identity.
export type CredentialKind = "api-key" | "chatgpt-sign-in" | "google-oauth";

// One row of the capability matrix: a provider route plus a credential
// kind. ChatGPT sign-in is its own kind even though its result provider
// remains OpenAI. "google-workspace" is a connection kind that serves
// none of the three model-route capabilities (see the matrix below);
// its capabilities are Workspace scopes, tracked by the GW01 contract.
export type ConnectionKind =
  | "openai-api-key" | "anthropic-api-key" | "openrouter-api-key"
  | "ssu-baze-api-key" | "chatgpt-sign-in" | "google-workspace";

// The three port families a connection can be asked to serve.
export type RouteCapability = "generation" | "decider" | "speech";

// "granted-only": the route exists only to the extent an official
// integration grant is observed on the connection (ChatGPT generation).
export type CapabilitySupport = "supported" | "unsupported" | "granted-only";

// What admission/validation has actually observed for one capability.
// Absent = not yet observed. An "unverified" supported capability still
// resolves (it is tested on an explicitly initiated bounded task, memo
// §5); an observed "unavailable" does not.
export type CapabilityObservation = "verified" | "unverified" | "unavailable";

// Memo §5 failure states: quota/credit exhaustion pauses a route, an
// invalid or expired credential requires reauth, and a revoked ChatGPT
// consent disables the connection.
export type ConnectionStatus = "active" | "paused" | "reauth_required" | "disabled";

// Nonsecret metadata only (memo §3). The secret itself lives in the U18
// envelope store under UserSecretDO (BK02); `secretRef` + `credentialVersion`
// name it. Keys never enter prompts, tool packages, browser state, the
// Neural Wiki, or artifacts.
export interface ProviderConnection {
  connectionId: string;
  tenantId: string;
  userId: string;
  provider: ProviderId;
  credentialKind: CredentialKind;
  secretRef: string;
  credentialVersion: number;
  status: ConnectionStatus;
  capabilityObservations: Partial<Record<RouteCapability, CapabilityObservation>>;
  pricingRevision: string | null;
  routeRevision: number;
}

// The capability matrix (memo §2), as the contract's static ceiling.
// Runtime observations refine it; they never widen it.
export const CONNECTION_CAPABILITIES: Readonly<
  Record<ConnectionKind, Readonly<Record<RouteCapability, CapabilitySupport>>>
> = {
  "openai-api-key": { generation: "supported", decider: "unsupported", speech: "unsupported" },
  "anthropic-api-key": { generation: "supported", decider: "unsupported", speech: "unsupported" },
  "openrouter-api-key": { generation: "supported", decider: "supported", speech: "supported" },
  "ssu-baze-api-key": { generation: "supported", decider: "unsupported", speech: "unsupported" },
  "chatgpt-sign-in": { generation: "granted-only", decider: "unsupported", speech: "unsupported" },
  // Workspace connections serve Drive/Gmail/Calendar scopes, never a
  // model route: every capability is unsupported, so route resolution
  // refuses missing_route instead of borrowing a model provider's route.
  "google-workspace": { generation: "unsupported", decider: "unsupported", speech: "unsupported" },
};

// ChatGPT sign-in exists only for OpenAI; every other provider paired
// with that credential kind is not a connection kind at all. Google
// Workspace likewise pairs only its own OAuth kind with its own
// provider identity, in both directions.
export function connectionKindOf(
  provider: ProviderId, credentialKind: CredentialKind,
): ConnectionKind | null {
  if (credentialKind === "chatgpt-sign-in") {
    return provider === "openai" ? "chatgpt-sign-in" : null;
  }
  if (credentialKind === "google-oauth") {
    return provider === "google" ? "google-workspace" : null;
  }
  if (provider === "google") return null;
  return `${provider}-api-key`;
}

// The Decider pin (memo §2 version rule): no `latest`, no Flash/V1.2/
// TypeSafe substitution. A pin change is a recorded decision-layer
// change with conformance evidence, never an RSI edit.
export const PINNED_DECIDER_MODEL = "perplexity/pplx-decider-v1.3";
// The selected lecture STT model (ORIGINALS_FIELDS §8) — the same model
// the implemented adapter names as MAI_TRANSCRIBE_MODEL in
// packages/providers/src/openrouter-speech.ts.
export const SELECTED_STT_MODEL = "microsoft/mai-transcribe-2";

export type RouteRefusalCode =
  | "missing_route" // the connection kind cannot serve this capability, or was observed unavailable
  | "capability_unverified" // granted-only capability without an observed official grant
  | "unknown_connection_kind" // provider/credential pairing that is not a connection kind
  | "connection_not_active"; // paused, reauth_required, or disabled

export type RouteResolution =
  | {
      status: "resolved"; connectionId: string; kind: ConnectionKind;
      capability: RouteCapability; provider: ProviderId;
      // Pinned model for decider/speech routes; null for generation,
      // whose catalog model is chosen by the adapter units.
      modelPin: string | null; routeRevision: number;
    }
  | { status: "refused"; code: RouteRefusalCode; capability: RouteCapability; reason: string };

// Resolve one connection to one capability. A refusal is the visible
// outcome for a missing route — this function never substitutes another
// connection, another provider, or a fallback model.
export function resolveRoute(
  connection: ProviderConnection, capability: RouteCapability,
): RouteResolution {
  const kind = connectionKindOf(connection.provider, connection.credentialKind);
  if (kind === null) {
    return {
      status: "refused", code: "unknown_connection_kind", capability,
      reason: `${connection.credentialKind} is not a connection kind for provider ${connection.provider}`,
    };
  }
  if (connection.status !== "active") {
    return {
      status: "refused", code: "connection_not_active", capability,
      reason: `connection ${connection.connectionId} is ${connection.status}`,
    };
  }
  const support = CONNECTION_CAPABILITIES[kind][capability];
  if (support === "unsupported") {
    return {
      status: "refused", code: "missing_route", capability,
      reason: `${kind} cannot serve ${capability}; no fallback route is substituted`,
    };
  }
  const observed = connection.capabilityObservations[capability];
  if (observed === "unavailable") {
    return {
      status: "refused", code: "missing_route", capability,
      reason: `${kind} ${capability} was observed unavailable on connection ${connection.connectionId}`,
    };
  }
  if (support === "granted-only" && observed !== "verified") {
    return {
      status: "refused", code: "capability_unverified", capability,
      reason: `${kind} serves ${capability} only under an officially granted integration capability; none observed`,
    };
  }
  return {
    status: "resolved", connectionId: connection.connectionId, kind, capability,
    provider: connection.provider,
    modelPin: capability === "decider" ? PINNED_DECIDER_MODEL
      : capability === "speech" ? SELECTED_STT_MODEL : null,
    routeRevision: connection.routeRevision,
  };
}
