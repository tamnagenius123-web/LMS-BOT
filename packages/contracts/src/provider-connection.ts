import type { ProviderId } from "./model.js";

// ProviderConnection contract and route registry (BK01).
export type CredentialKind = "api-key" | "chatgpt-sign-in" | "google-oauth";

// One row of the capability matrix: a provider route plus a credential
// kind. ChatGPT sign-in is its own kind even though its result provider
// remains OpenAI. "google-workspace" is a connection kind that serves
// none of the model-route capabilities (see the matrix below);
// its capabilities are Workspace scopes, tracked by the GW01 contract.
export type ConnectionKind =
  | "openai-api-key" | "anthropic-api-key" | "openrouter-api-key"
  | "ssu-baze-api-key" | "chatgpt-sign-in" | "google-workspace";

// The port families a connection can be asked to serve. Transcription
// is two capabilities, not one (owner decision 2026-11-30, rules review
// N-1): "lecture-stt" is the selected lecture STT profile — word
// timestamps and diarization for the lecture pipeline (U39) — pinned to
// SELECTED_STT_MODEL, which exists only on the OpenRouter surface, so
// only that connection serves it. "transcription" is general
// transcription (dictation, meeting notes, user-initiated jobs) on the
// connection's OWN provider surface: an OpenAI key serves it with
// OpenAI's own transcription models. Splitting the two keeps the BK01
// invariant exact — a connection never borrows another provider's
// capability — without erasing a capability the provider actually sells.
export const ROUTE_CAPABILITIES = ["generation", "decider", "lecture-stt", "transcription", "image", "embedding"] as const;
export type RouteCapability = typeof ROUTE_CAPABILITIES[number];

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
  "openai-api-key": { generation: "supported", decider: "unsupported", "lecture-stt": "unsupported", transcription: "supported", image: "unsupported", embedding: "supported" },
  "anthropic-api-key": { generation: "supported", decider: "unsupported", "lecture-stt": "unsupported", transcription: "unsupported", image: "unsupported", embedding: "unsupported" },
  "openrouter-api-key": { generation: "supported", decider: "supported", "lecture-stt": "supported", transcription: "supported", image: "unsupported", embedding: "supported" },
  // The BAZE gateway catalog lists STT models but exposes no callable
  // transcription endpoint or price for them (measured 2026-11-30), so
  // transcription stays unsupported here until a route actually exists.
  // Image is the separate BAZE image route (Round 4 delta section 4.3).
  "ssu-baze-api-key": { generation: "supported", decider: "unsupported", "lecture-stt": "unsupported", transcription: "unsupported", image: "supported", embedding: "unsupported" },
  "chatgpt-sign-in": { generation: "granted-only", decider: "unsupported", "lecture-stt": "unsupported", transcription: "unsupported", image: "unsupported", embedding: "unsupported" },
  // Workspace connections serve Drive/Gmail/Calendar scopes, never a
  // model route: every capability is unsupported, so route resolution
  // refuses missing_route instead of borrowing a model provider's route.
  "google-workspace": { generation: "unsupported", decider: "unsupported", "lecture-stt": "unsupported", transcription: "unsupported", image: "unsupported", embedding: "unsupported" },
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
// The selected lecture STT model (ORIGINALS_FIELDS §8) — the lecture-stt
// route's pin, and the same model the implemented adapter names as
// MAI_TRANSCRIBE_MODEL in packages/providers/src/openrouter-speech.ts.
// Serving lecture-stt with any other model first requires a recorded
// decision with profile-conformance evidence (timestamps, diarization,
// Korean accuracy); general transcription is a separate capability and
// carries no pin.
export const SELECTED_STT_MODEL = "microsoft/mai-transcribe-2";
// The live BAZE image route named in Round 4 delta section 4.3.
// The BK10 catalog leaves it unpriced, so settlement never uses a text-token price.
export const BAZE_IMAGE_MODEL = "gpt-image-2.5-sunburst";
export const QWEN_EMBEDDING_MODEL = "qwen/qwen3-embedding-8b";
export const OPENAI_EMBEDDING_MODEL = "text-embedding-3-small";

export type RouteRefusalCode =
  | "missing_route" // the connection kind cannot serve this capability, or was observed unavailable
  | "capability_unverified" // granted-only capability without an observed official grant
  | "unknown_connection_kind" // provider/credential pairing that is not a connection kind
  | "connection_not_active"; // paused, reauth_required, or disabled

export type RouteResolution =
  | {
      status: "resolved"; connectionId: string; kind: ConnectionKind;
      capability: RouteCapability; provider: ProviderId;
      // Pinned model for embedding, image, decider and lecture-stt routes; null for generation
      // and transcription, whose catalog model is chosen by the adapter
      // units.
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
      : capability === "lecture-stt" ? SELECTED_STT_MODEL
      : capability === "embedding" ? (kind === "openrouter-api-key" ? QWEN_EMBEDDING_MODEL : OPENAI_EMBEDDING_MODEL)
      : capability === "image" ? BAZE_IMAGE_MODEL : null,
    routeRevision: connection.routeRevision,
  };
}
