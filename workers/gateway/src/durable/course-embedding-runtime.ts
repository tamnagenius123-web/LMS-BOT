import { sameEmbeddingProfile } from "../../../../packages/contracts/src/retrieval.js";
import { ConnectionService } from "../../../../packages/providers/src/connection-service.js";
import type { CourseDocumentJob, CourseDocumentTarget } from "../../../../packages/providers/src/document-indexing.js";
import { selectedEmbeddingProfile, type EmbeddingOptions, type EmbeddingRequest } from "../../../../packages/providers/src/embedding-broker.js";
import { DEPLOYMENT_MASTER_KEY_ENV, DEPLOYMENT_MASTER_KEY_VERSION } from "../../../../packages/providers/src/env-provider.js";
import { TenantProviderFactory } from "../../../../packages/providers/src/provider-factory.js";
import { loadPinnedEmbeddingTokenizer, QWEN_TOKENIZER_ASSET_PREFIX } from "../../../../packages/runtime/src/pinned-embedding-tokenizer.js";
import { masterKeyFromEnv } from "../../../../packages/vault/src/credentials.js";
import type { ObjectStorePort } from "../../../../packages/vault/src/object-store.js";
import { SqlitePaidCounter } from "../../../../packages/vault/src/paid-counter.js";
import { ProviderCredentialVault } from "../../../../packages/vault/src/provider-credentials.js";
import type { SqlPort } from "../../../../packages/vault/src/sql.js";
import { currentAppSession } from "../browser-auth.js";
import { mayManageOwnStudentMemory } from "../student-connection.js";
import { isAppTenant } from "./authority-scope.js";
import { CourseEmbeddingPolicyStore, type CourseOwner } from "./course-embedding-policy.js";

export interface CourseEmbeddingBindings {
  sql: SqlPort;
  env: Readonly<Record<string, string | undefined>>;
  readSession(digest: string): unknown | Promise<unknown>;
  assets?: Pick<ObjectStorePort, "get">;
  http?: typeof fetch;
  now?: () => number;
}

const seoulDay = new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Seoul", year: "numeric", month: "2-digit", day: "2-digit" });
const unavailable = { mode: "lexical", reason: "unavailable" } as const;

export async function openCourseEmbeddingRuntime(owner: CourseOwner, sessionDigest: string, bindings: CourseEmbeddingBindings) {
  // Opaque students' provider credentials belong to UserSecretDO. A legacy Runtime row cannot authorize a purchase.
  if (isAppTenant(owner.tenantId) || !/^[a-f0-9]{64}$/.test(sessionDigest)) return null;
  const { sql, env, assets } = bindings;
  async function sessionCurrent() {
    const session = currentAppSession(await bindings.readSession(sessionDigest));
    return !!session && session.tenantId === owner.tenantId && session.userId === owner.userId &&
      mayManageOwnStudentMemory(session) && session.enabledCapabilities.includes("read-source");
  }
  try {
    if (!await sessionCurrent()) return null;
    const registry = new CourseEmbeddingPolicyStore(sql), serialized = registry.current(owner);
    if (!serialized || !env[DEPLOYMENT_MASTER_KEY_ENV]) return null;
    const policy = registry.read(serialized);
    const credentials = new ProviderCredentialVault(sql, { keyVersion: DEPLOYMENT_MASTER_KEY_VERSION,
      masterKey: () => masterKeyFromEnv(env, DEPLOYMENT_MASTER_KEY_ENV, DEPLOYMENT_MASTER_KEY_VERSION).masterKey() });
    const connections = new ConnectionService(sql, { credentials, checks: { async check() { return null; } } });
    const pinnedConnection = { ...owner, connectionId: policy.connectionId };
    const now = bindings.now ?? Date.now;
    const selected = connections.selectedConnection(owner.tenantId, owner.userId, "embedding");
    if (!selected || selected.connectionId !== policy.connectionId || selected.credentialVersion !== policy.credentialVersion ||
        selected.pricingRevision !== policy.priceSnapshot || credentials.currentVersion(pinnedConnection) !== policy.credentialVersion ||
        now() < policy.startsAtMs || now() >= policy.endsAtMs) return null;
    const tokenizer = await loadPinnedEmbeddingTokenizer(policy.model,
      async name => (await assets?.get(QWEN_TOKENIZER_ASSET_PREFIX + name))?.body ?? null);
    if (tokenizer.revision !== policy.tokenizerRevision) return null;
    const terms = { ...policy, tokenizer };
    const options: EmbeddingOptions = { connections, now, termsFor(connection) {
      return connection.connectionId === policy.connectionId && connection.credentialVersion === policy.credentialVersion &&
        credentials.currentVersion(pinnedConnection) === policy.credentialVersion && registry.current(owner) === serialized ? terms : null;
    } };
    const profile = selectedEmbeddingProfile(owner.tenantId, owner.userId, options);
    if (!profile || !await sessionCurrent()) return null;
    const meter = new SqlitePaidCounter(sql, policy.ledgerId, () => seoulDay.format(now()), {
      capUSD: policy.capUSD, subBudgetsUSD: policy.subBudgetsUSD, now });
    const factory = new TenantProviderFactory(owner.tenantId, owner.userId, { credentials, meter, embedding: options,
      http: bindings.http, audio: { async readChunkAudio() { throw new Error("embedding does not read audio"); } } });
    async function current(source: () => Promise<boolean>) {
      try {
        if (!await source() || !await sessionCurrent()) return false;
        const latest = selectedEmbeddingProfile(owner.tenantId, owner.userId, options);
        return !!latest && sameEmbeddingProfile(latest, profile!);
      } catch { return false; }
    }
    return {
      profile, tokenizer, current,
      async embed(request: EmbeddingRequest, currentSource: () => Promise<boolean>) {
        if (request.items.length !== 1 || request.items[0]?.role !== "query" || !await current(currentSource)) return unavailable;
        return factory.embed(request, { ...owner, current: () => current(currentSource) });
      },
      indexDocuments(job: CourseDocumentJob, target: CourseDocumentTarget, currentSource: () => Promise<boolean>, mayStart = () => true) {
        return factory.indexDocuments(job, {
          read: async (...args) => await current(currentSource) ? target.read(...args) : null,
          state: async (batch, phase) => {
            const state = await target.state(batch, phase);
            if (state === "paused" || !await current(currentSource)) return "paused";
            return state === "eligible" && phase === "dispatch" && !mayStart() ? "paused" : state;
          },
          publishIfCurrent: async (...args) => await current(currentSource) && target.publishIfCurrent(...args),
        });
      },
    };
  } catch { return null; }
}
