import assert from "node:assert/strict";
import { ConnectionService } from "../packages/providers/src/connection-service.js";
import { MAI_TRANSCRIBE_PRICING, MAI_TRANSCRIBE_PROFILE, MAI_TRANSCRIBE_UPPER_USD_PER_SECOND, OPENROUTER_TRANSCRIPTIONS_URL } from "../packages/providers/src/openrouter-speech.js";
import { masterKeyFromEnv } from "../packages/vault/src/credentials.js";
import { nodeSqlitePort } from "../packages/vault/src/node-sqlite.js";
import { ProviderCredentialVault } from "../packages/vault/src/provider-credentials.js";
import { r2ObjectStore } from "../packages/vault/src/r2-object-store.js";
import { SqliteAudit } from "../packages/vault/src/sql-audit.js";
import { sessionDigest } from "../workers/gateway/src/browser-auth.js";
import { registerDomainPaidPolicy } from "../workers/gateway/src/durable/domain-paid-funding.js";
import { domainSpeechAudio } from "../workers/gateway/src/durable/domain-speech-audio.js";
import { UserSecretAuthority } from "../workers/gateway/src/durable/user-secret.js";
import type { GatewayEnv } from "../workers/gateway/src/index.js";
import { fakeR2Bucket } from "./fake-r2-bucket.js";

export async function studentRecordingSpeechFixture() {
  const origin = "https://fixture.invalid", tenantId = "app:" + "a".repeat(32);
  const token = "a".repeat(32) + "_" + "b".repeat(64), digest = await sessionDigest(token);
  const now = Date.parse("2026-12-02T00:00:00Z"), db = nodeSqlitePort(), bucket = fakeR2Bucket();
  const strings = { LMS_BOT_MASTER_KEY: Buffer.alloc(32, 9).toString("base64") };
  const keys = new ProviderCredentialVault(db.sql, masterKeyFromEnv(strings, "LMS_BOT_MASTER_KEY", "v1"));
  const routes = new ConnectionService(db.sql, { credentials: keys, checks: { async check() { return null; } } });
  const connectionId = "openrouter", owner = { tenantId, userId: tenantId }, ref = { ...owner, connectionId };
  keys.store(ref, { kind: "openrouter-api-key", apiKey: "fixture-only" });
  routes.registerConnection({ ...ref, credentialKind: "api-key", provider: "openrouter", secretRef: connectionId,
    credentialVersion: 1, status: "active", routeRevision: 0, pricingRevision: MAI_TRANSCRIBE_PRICING.verifiedAt,
    capabilityObservations: {} });
  assert.equal(routes.switchRoute(tenantId, tenantId, "lecture-stt", connectionId).status, "switched");
  let active = true, cost = 0.000001, rejecting = false, afterProvider: (() => void) | undefined, beforeSend: (() => void) | undefined;
  const calls: { format: string; byteSize: number; firstSampleByte: number }[] = [];
  const http: typeof fetch = async (url, init) => {
    assert.equal(String(url), OPENROUTER_TRANSCRIPTIONS_URL);
    const { input_audio } = JSON.parse(String(init?.body)), bytes = Buffer.from(input_audio.data, "base64");
    calls.push({ format: input_audio.format, byteSize: bytes.length, firstSampleByte: bytes[44]! });
    afterProvider?.();
    // U62: the provider refuses the key (OpenRouter answers 401 to an invalid or revoked key).
    if (rejecting) return Response.json({ error: { code: 401, message: "fixture key refused" } }, { status: 401 });
    return Response.json({ id: "fixture-" + calls.length, text: "synthetic fragment " + calls.length,
      words: [{ word: "synthetic", start: 0, end: 0.1 }], usage: { cost } });
  };
  const secret = new UserSecretAuthority(db.sql, strings, async id => id === tenantId, http, {
    sessionCurrent: async a => active && a.sessionDigest === digest,
    // U79: `onAudio` runs as the Secret authority reads a window's audio: after admission, before the provider is called.
    audio: { readChunkAudio: async chunk => { beforeSend?.(); return domainSpeechAudio(r2ObjectStore(bucket)).readChunkAudio(chunk); } },
    now: () => now,
  });
  await secret.studentBeginConnection(tenantId, tenantId, 1);
  await secret.studentSealCredential(tenantId, tenantId, { loginId: "fixture", password: "fixture-only" }, 1);
  await secret.studentRecordVerification(tenantId, tenantId, "verified", null, 1);
  const env = {
    VAULT: bucket, AUDIT: new SqliteAudit(db.sql),
    USER_SECRET: { idFromName: () => ({ toString: () => "synthetic-secret" }), get: () => secret },
    STUDENT_CONNECTION: secretConnection(),
    APP_SESSIONS: { readSession: async (d: string) => active && d === digest ? { ...owner, enabledCapabilities: ["read-source"],
      studentMemoryVerified: true, expiresAt: "2099-01-01T00:00:00Z", revokedAt: null } : null },
  } satisfies GatewayEnv;
  function secretConnection(): NonNullable<GatewayEnv["STUDENT_CONNECTION"]> {
    return {
      connectionStatus: () => secret.studentConnectionStatus(tenantId, tenantId),
      sealCredential: (...args) => secret.studentSealCredential(...args),
      recordVerification: (...args) => secret.studentRecordVerification(...args),
      recordCollection: (...args) => secret.studentRecordCollection(...args),
      revokeCredential: (...args) => secret.studentRevokeCredential(...args),
      disconnect: (...args) => secret.studentDisconnect(...args),
      putSession: async () => { throw new Error("unsupported test action"); },
      deleteSession: async () => { active = false; },
    };
  }
  return { env, tenantId, token, origin, calls, db, close: db.close,
    /** The operator's funding window, pinned to one credential version of the student's key (U79: re-pinned after a replacement). */
    grant(credentialVersion = 1) { registerDomainPaidPolicy(db.sql, tenantId, {
      capUSD: 0.5, startsAtMs: now - 1000, endsAtMs: now + 60_000, actions: ["media-transcribe.transcribe"],
      speech: { subBudgetUSD: 0.2, connectionId, credentialVersion, routeRevision: 1,
        priceRevision: MAI_TRANSCRIBE_PRICING.verifiedAt, model: MAI_TRANSCRIBE_PROFILE.model,
        upperUSDPerSecond: MAI_TRANSCRIBE_UPPER_USD_PER_SECOND },
    }); },
    revoke() { active = false; },
    /** The student signs in again: the same app session answers once more. */
    restore() { active = true; },
    charge(amount: number) { cost = amount; },
    /** U62: the provider refuses (true) or accepts (false) the stored key. */
    reject(on: boolean) { rejecting = on; },
    /** U79: the student saves a new key for the same connection; returns its credential version. */
    replaceKey() { return routes.reconnect(tenantId, tenantId, connectionId, { kind: "openrouter-api-key", apiKey: "fixture-only-2" }).credentialVersion; },
    /** U79: the connection's stored status, as the route selection sees it. */
    connectionStatus() { return routes.getConnection(tenantId, tenantId, connectionId)?.status; },
    onProvider(callback: () => void) { afterProvider = callback; },
    onAudio(callback: () => void) { beforeSend = callback; },
  };
}
