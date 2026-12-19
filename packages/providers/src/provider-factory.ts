import { ModelFault } from "../../contracts/src/model.js";
import type { KeyVaultPort, ModelPort, PaidMeter } from "../../contracts/src/model.js";
import {
  connectionKindOf, resolveRoute,
  type ProviderConnection, type RouteCapability, type RouteRefusalCode,
} from "../../contracts/src/provider-connection.js";
import type { MeteredSpeechPort } from "../../contracts/src/speech.js";
import { CredentialVaultError } from "../../vault/src/credentials.js";
import type { ProviderCredentialVault } from "../../vault/src/provider-credentials.js";
import { credentialSecretOf } from "../../contracts/src/provider-credentials.js";
import { TerraTestAdapter, type TerraAttemptMeter } from "./terra.js";
import {
  BazeGatewayAdapter, BazeRateLimiter, type BazeProfilePort, type BazeRoutedMeter,
} from "./baze.js";
import type { BazeReceiptValidation, BazeUnbilledSettlementRule } from "../../contracts/src/baze-pricing.js";
import type { ReasoningEffort } from "../../contracts/src/model.js";
import {
  OpenRouterSpeechAdapter, VERIFIED_SPEECH_PROFILES,
  type OpenRouterSpeechOptions, type SpeechAudioPort,
} from "./openrouter-speech.js";
import { guardedSpeechPort } from "./speech-gate.js";
import { embedSelectedBatch, selectedIndexTokenizer, type EmbeddingAuthority, type EmbeddingOptions, type EmbeddingRequest, type EmbeddingResult } from "./embedding-broker.js";
import { indexCourseDocuments, type CourseDocumentJob, type CourseDocumentTarget } from "./document-indexing.js";

export type ProviderFactoryRefusalCode =
  | RouteRefusalCode
  | "tenant_mismatch" // the connection belongs to another tenant or user
  | "adapter_unavailable" // the route resolves, but no adapter for it has landed
  | "credential_kind_mismatch"; // the stored payload's kind is not the connection's kind

export class ProviderFactoryRefusal extends Error {
  constructor(public readonly code: ProviderFactoryRefusalCode, message: string) {
    super(message);
  }
}

export interface TenantProviderFactoryDeps {
  credentials: ProviderCredentialVault;
  meter: PaidMeter;
  audio: SpeechAudioPort;
  http?: typeof fetch;
  sleep?: (ms: number) => Promise<void>;
  maySendOpenAiGeneration?: () => boolean;
  generationSessionCurrent?: () => Promise<boolean>;
  speechOptions?: OpenRouterSpeechOptions;
  embedding?: EmbeddingOptions;
  // BK06/BK11 composition binding for the BAZE route: the catalog model
  // per request effort and the profile source for the bound connection's
  // own account. Absent, the BAZE route refuses adapter_unavailable —
  // the adapter never guesses a model or a price profile.
  baze?: {
    models: Readonly<Record<ReasoningEffort, string>>;
    profiles: BazeProfilePort;
    settlement?: BazeUnbilledSettlementRule;
    uncappedOutputTokens?: Readonly<Record<string, number>>;
    reasoningHeadroomTokens?: number;
    reasoning?: Readonly<Record<ReasoningEffort, ReasoningEffort | null>>;
    // A limiter the caller keeps across factory instances (one per
    // member account); without it the factory keeps its own per instance.
    rateLimiter?: BazeRateLimiter;
    onBillingDrift?: (validation: BazeReceiptValidation) => void;
  };
}

// The routed slice of the shared counter (BK04), detected structurally:
// BAZE requires both native credit accounting and a durable admission per request.
function routedMeterOf(meter: PaidMeter): BazeRoutedMeter | null {
  const candidate = meter as PaidMeter & Partial<BazeRoutedMeter>;
  return typeof candidate.runRoutedAttempt === "function" ? candidate as BazeRoutedMeter : null;
}

export class TenantProviderFactory {
  // One rate limiter per BAZE connection (one member account), shared
  // across every adapter instance this factory binds for it — the
  // documented 120/60 s limit is per member, not per port instance.
  private readonly bazeLimiters = new Map<string, BazeRateLimiter>();

  constructor(
    private readonly tenantId: string,
    private readonly userId: string,
    private readonly deps: TenantProviderFactoryDeps,
  ) {}

  modelPort(connection: ProviderConnection): ModelPort {
    this.bind(connection, "generation");
    if (connection.provider === "openai" && connection.credentialKind === "api-key") {
      const meter = this.deps.meter as PaidMeter & Partial<TerraAttemptMeter>;
      if (typeof meter.runAttempt !== "function")
        throw new ProviderFactoryRefusal("adapter_unavailable", "OpenAI generation requires durable request accounting");
      return new TerraTestAdapter(this.tenantId, connection.secretRef,
        this.keyVaultFor(connection), meter as TerraAttemptMeter, this.deps.http, this.deps.sleep,
        { userId: this.userId, connectionId: connection.connectionId, credentialVersion: connection.credentialVersion },
        this.deps.maySendOpenAiGeneration, this.deps.generationSessionCurrent);
    }
    if (connection.provider === "ssu-baze" && connection.credentialKind === "api-key") {
      if (!this.deps.baze)
        throw new ProviderFactoryRefusal("adapter_unavailable",
          "the BAZE adapter (BK06) needs the composition root to bind a catalog model and its BK09.2 pricing profiles; none configured, and no other route is substituted");
      const routed = routedMeterOf(this.deps.meter);
      if (!routed)
        throw new ProviderFactoryRefusal("adapter_unavailable",
          "BAZE dispatch requires the routed paid meter with durable attempt identity and native credit accounting");
      let limiter = this.deps.baze.rateLimiter ?? this.bazeLimiters.get(connection.connectionId);
      if (!limiter) {
        limiter = new BazeRateLimiter();
        this.bazeLimiters.set(connection.connectionId, limiter);
      }
      return new BazeGatewayAdapter(this.tenantId, connection.secretRef,
        this.keyVaultFor(connection), routed, this.deps.http, {
          models: this.deps.baze.models, profiles: this.deps.baze.profiles,
          settlement: this.deps.baze.settlement, uncappedOutputTokens: this.deps.baze.uncappedOutputTokens,
          reasoningHeadroomTokens: this.deps.baze.reasoningHeadroomTokens,
          ...(this.deps.baze.reasoning ? { reasoning: this.deps.baze.reasoning } : {}),
          rateLimiter: limiter, connectionId: connection.connectionId, userId: this.userId,
          credentialVersion: connection.credentialVersion,
          onBillingDrift: this.deps.baze.onBillingDrift,
        });
    }
    throw new ProviderFactoryRefusal("adapter_unavailable",
      `no generation adapter has landed for connection kind ${connectionKindOf(connection.provider, connection.credentialKind)}; no other route is substituted`);
  }

  speechPort(connection: ProviderConnection): MeteredSpeechPort {
    // The speech port is the lecture-stt dispatch: it serves only the
    // pinned MAI profile (BK01). General transcription has no adapter
    // yet — a resolved transcription route refuses in its own unit with
    // adapter_unavailable rather than being substituted by this port.
    this.bind(connection, "lecture-stt");
    if (connection.provider === "openrouter" && connection.credentialKind === "api-key")
      return guardedSpeechPort(
        new OpenRouterSpeechAdapter(this.tenantId, connection.secretRef,
          this.keyVaultFor(connection), this.deps.audio, this.deps.http, this.deps.sleep,
          this.deps.speechOptions),
        this.deps.meter, VERIFIED_SPEECH_PROFILES);
    throw new ProviderFactoryRefusal("adapter_unavailable",
      `no lecture-stt adapter has landed for connection kind ${connectionKindOf(connection.provider, connection.credentialKind)}; no other route is substituted`);
  }

  private bind(connection: ProviderConnection, capability: RouteCapability): void {
    if (connection.tenantId !== this.tenantId || connection.userId !== this.userId)
      throw new ProviderFactoryRefusal("tenant_mismatch",
        `connection ${connection.connectionId} does not belong to this factory's tenant/user`);
    const route = resolveRoute(connection, capability);
    if (route.status === "refused")
      throw new ProviderFactoryRefusal(route.code, route.reason);
  }

  embed(request: EmbeddingRequest, authority?: EmbeddingAuthority): Promise<EmbeddingResult> {
    return embedSelectedBatch(this.tenantId, this.userId, request, this.deps.embedding, this.deps.meter,
      connection => this.keyVaultFor(connection).resolve(this.tenantId, connection.secretRef, connection.provider),
      this.deps.http ?? fetch, authority);
  }

  indexDocuments(job: CourseDocumentJob, target: CourseDocumentTarget) {
    const owner = { tenantId: this.tenantId, userId: this.userId };
    const tokenizer = selectedIndexTokenizer(this.tenantId, this.userId, this.deps.embedding, job.index);
    return indexCourseDocuments(owner, job, target, tokenizer, (request, authority) => this.embed(request, authority));
  }

  private keyVaultFor(connection: ProviderConnection): KeyVaultPort {
    const credentials = this.deps.credentials;
    return {
      resolve: async (tenantId, keyRef, provider) => {
        if (tenantId !== connection.tenantId || keyRef !== connection.secretRef
          || provider !== connection.provider)
          throw new ModelFault("invalid_input", "key resolution scope does not match the bound connection");
        let payload;
        try {
          payload = credentials.retrieve(
            { tenantId: connection.tenantId, userId: connection.userId, connectionId: connection.connectionId },
            connection.credentialVersion);
        } catch (fault) {
          // A rotation past the pinned version means this connection's
          // credential was replaced; the user reconnects (BK05.1) rather
          // than the factory silently serving the new version.
          if (fault instanceof CredentialVaultError && fault.code === "credential_version_stale")
            throw new ModelFault("reauth_required",
              `credential for connection ${connection.connectionId} rotated past version ${connection.credentialVersion}; reconnect required`);
          throw fault;
        }
        if (!payload)
          throw new ModelFault("reauth_required",
            `no credential stored for connection ${connection.connectionId}; reconnect required`);
        const kind = connectionKindOf(connection.provider, connection.credentialKind);
        if (payload.kind !== kind)
          throw new ProviderFactoryRefusal("credential_kind_mismatch",
            `stored payload kind ${payload.kind} does not match connection kind ${kind}`);
        return credentialSecretOf(payload);
      },
    };
  }
}
