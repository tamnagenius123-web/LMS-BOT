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
import { TerraTestAdapter } from "./terra.js";
import {
  BazeGatewayAdapter, BazeRateLimiter, type BazeProfilePort, type BazeRoutedMeter,
} from "./baze.js";
import type { BazeReceiptValidation } from "../../contracts/src/baze-pricing.js";
import {
  OpenRouterSpeechAdapter, VERIFIED_SPEECH_PROFILES,
  type OpenRouterSpeechOptions, type SpeechAudioPort,
} from "./openrouter-speech.js";
import { guardedSpeechPort } from "./speech-gate.js";

// Tenant-bound provider factories (unit BK03). Design source:
// LMS_BOT_DELTA_BYOK_DECIDER_MEMO §3/§6 (builder row BK03) over BK01's
// route registry and BK02's credential envelopes: generation and STT
// dispatch through the user's chosen connection — the factory is bound to
// one (tenant, user), binds one ProviderConnection at a time to the port
// family it can serve, and the credential is read from that connection's
// BK02 envelope, pinned to the connection's recorded credential version.
//
// Refusals are typed and nothing is substituted: a BK01 route refusal
// surfaces with its own code, a route that resolves but has no landed
// adapter refuses `adapter_unavailable` rather than borrowing another
// provider's adapter, and a credential that is absent, revoked, rotated
// past the pinned version, or stored under a different kind refuses at
// call time instead of sending some other key. Metering stays with the
// existing shared PaidMeter the adapters already take (per-route
// sub-budgets are BK04, not this unit), and decision dispatch is not
// here: the Decider adapter is BA07.1/BA07.2, which BK03 does not
// depend on.
//
// Scope note from the registered unit: provider revocation does not
// erase unrelated SSU sessions. The factory touches only BK02 envelopes;
// the U18 school vault and the U19 session store are never called from
// here (covered by a test in tests/providers-factory.test.ts).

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
  speechOptions?: OpenRouterSpeechOptions;
  // BK06 composition binding for the BAZE route: the one catalog model
  // the route serves and the profile source for the bound connection's
  // own account. Absent, the BAZE route refuses adapter_unavailable —
  // the adapter never guesses a model or a price profile.
  baze?: {
    modelId: string;
    profiles: BazeProfilePort;
    onBillingDrift?: (validation: BazeReceiptValidation) => void;
  };
}

// The routed slice of the shared counter (BK04), detected structurally:
// SqlitePaidCounter carries runRouted; a plain PaidMeter does not, and a
// BAZE call without it could not record its native credit usage.
function routedMeterOf(meter: PaidMeter): BazeRoutedMeter | null {
  const candidate = meter as PaidMeter & Partial<BazeRoutedMeter>;
  return typeof candidate.runRouted === "function" ? candidate as BazeRoutedMeter : null;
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

  // Generation through the chosen connection. Landed adapters: the
  // OpenAI API-key route (TerraTestAdapter) and the SSU BAZE route
  // (BK06, BazeGatewayAdapter); every other resolved route refuses
  // `adapter_unavailable` until its own adapter unit lands (ChatGPT is
  // BK07.2).
  modelPort(connection: ProviderConnection): ModelPort {
    this.bind(connection, "generation");
    if (connection.provider === "openai" && connection.credentialKind === "api-key")
      return new TerraTestAdapter(this.tenantId, connection.secretRef,
        this.keyVaultFor(connection), this.deps.meter, this.deps.http, this.deps.sleep);
    if (connection.provider === "ssu-baze" && connection.credentialKind === "api-key") {
      if (!this.deps.baze)
        throw new ProviderFactoryRefusal("adapter_unavailable",
          "the BAZE adapter (BK06) needs the composition root to bind a catalog model and its BK09.2 pricing profiles; none configured, and no other route is substituted");
      const routed = routedMeterOf(this.deps.meter);
      if (!routed)
        throw new ProviderFactoryRefusal("adapter_unavailable",
          "BAZE dispatch requires the routed paid meter (BK04) so credit usage is recorded natively; the injected meter has no runRouted");
      let limiter = this.bazeLimiters.get(connection.connectionId);
      if (!limiter) {
        limiter = new BazeRateLimiter();
        this.bazeLimiters.set(connection.connectionId, limiter);
      }
      return new BazeGatewayAdapter(this.tenantId, connection.secretRef,
        this.keyVaultFor(connection), routed, this.deps.http, {
          modelId: this.deps.baze.modelId, profiles: this.deps.baze.profiles,
          rateLimiter: limiter, connectionId: connection.connectionId,
          credentialVersion: connection.credentialVersion,
          onBillingDrift: this.deps.baze.onBillingDrift,
        });
    }
    throw new ProviderFactoryRefusal("adapter_unavailable",
      `no generation adapter has landed for connection kind ${connectionKindOf(connection.provider, connection.credentialKind)}; no other route is substituted`);
  }

  // STT through the chosen connection. Only the OpenRouter route resolves
  // for speech (BK01), and its adapter is the evaluated MAI-Transcribe-2
  // one; the port handed out is the guarded, metered one — never the raw
  // adapter.
  speechPort(connection: ProviderConnection): MeteredSpeechPort {
    this.bind(connection, "speech");
    if (connection.provider === "openrouter" && connection.credentialKind === "api-key")
      return guardedSpeechPort(
        new OpenRouterSpeechAdapter(this.tenantId, connection.secretRef,
          this.keyVaultFor(connection), this.deps.audio, this.deps.http, this.deps.sleep,
          this.deps.speechOptions),
        this.deps.meter, VERIFIED_SPEECH_PROFILES);
    throw new ProviderFactoryRefusal("adapter_unavailable",
      `no speech adapter has landed for connection kind ${connectionKindOf(connection.provider, connection.credentialKind)}; no other route is substituted`);
  }

  private bind(connection: ProviderConnection, capability: RouteCapability): void {
    if (connection.tenantId !== this.tenantId || connection.userId !== this.userId)
      throw new ProviderFactoryRefusal("tenant_mismatch",
        `connection ${connection.connectionId} does not belong to this factory's tenant/user`);
    const route = resolveRoute(connection, capability);
    if (route.status === "refused")
      throw new ProviderFactoryRefusal(route.code, route.reason);
  }

  // The KeyVaultPort the adapters resolve through, scoped to exactly one
  // connection: tenant, keyRef (the connection's secretRef), and provider
  // must all match the connection, and the secret itself is the BK02
  // payload stored under the connection's ref, read pinned to the
  // connection's credential version. Plaintext exists only as this
  // return value, on its way to the adapter's Authorization header.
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
