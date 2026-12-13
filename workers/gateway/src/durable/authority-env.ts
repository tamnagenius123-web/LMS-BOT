import type { BrowserAuthEnv } from "../browser-auth.js";
import { sharedRuntime } from "./runtime-scope.js";
import type { StudentUsage } from "../../../../packages/contracts/src/student-usage.js";
import { authorityName, isAppTenant } from "./authority-scope.js";
import type { UserIdentityNamespace } from "./user-identity.js";
import type { UserSecretNamespace } from "./user-secret.js";
import type { SignOutPorts } from "../student-sign-out.js";
import { runtimeBrowserEnv, runtimeStudentConnectionEnv, runtimeProviderEnv,
  type UserRuntimeNamespaceLike, type StudentConnectionPorts, type ProviderEnvPorts } from "./user-runtime-do.js";

export interface AuthorityBindings extends BrowserAuthEnv {
  USER_RUNTIME?: UserRuntimeNamespaceLike;
  USER_IDENTITY?: UserIdentityNamespace;
  USER_SECRET?: UserSecretNamespace;
}

/** TF01.2: the ledger state of the student's own linked model requests, from their secret shard. */
export async function readAuthorityPaidRequests(env: AuthorityBindings, tenant: string, user: string, requestIds: readonly string[]) {
  if (!env.USER_SECRET || !isAppTenant(tenant)) throw new Error("ledger authority unavailable");
  const shard = env.USER_SECRET.idFromName(await authorityName("secret", tenant));
  return env.USER_SECRET.get(shard).paidRequestStates(tenant, user, requestIds);
}

export async function readAuthorityUsage(env: AuthorityBindings, tenant: string, user: string, day: string): Promise<StudentUsage> {
  if (!env.USER_SECRET || !isAppTenant(tenant)) throw new Error("usage authority unavailable");
  const shard = env.USER_SECRET.idFromName(await authorityName("secret", tenant));
  return env.USER_SECRET.get(shard).usage(tenant, user, day);
}

export function authorityBrowserEnv(env: AuthorityBindings): BrowserAuthEnv {
  if (env.APP_SESSIONS && env.BROWSER_TASKS && env.BROWSER_ADMISSION && env.BROWSER_AUDIT) return env;
  const runtime: BrowserAuthEnv = env.USER_RUNTIME ? runtimeBrowserEnv(env.USER_RUNTIME) : {};
  return {
    APP_SESSIONS: env.APP_SESSIONS ?? (env.USER_IDENTITY || runtime.APP_SESSIONS ? {
      async readSession(digest, tenantHint) {
        if (tenantHint) {
          if (!isAppTenant(tenantHint)) return null;
          if (!env.USER_IDENTITY) throw new Error("identity authority unavailable");
          const identity = env.USER_IDENTITY.get(env.USER_IDENTITY.idFromName(await authorityName("identity", tenantHint)));
          return identity.readSession(tenantHint, digest);
        }
        if (!runtime.APP_SESSIONS) throw new Error("runtime authority unavailable");
        return runtime.APP_SESSIONS.readSession(digest);
      },
    } : undefined),
    BROWSER_TASKS: env.BROWSER_TASKS ?? runtime.BROWSER_TASKS,
    BROWSER_ADMISSION: env.BROWSER_ADMISSION ?? runtime.BROWSER_ADMISSION,
    BROWSER_AUDIT: env.BROWSER_AUDIT ?? runtime.BROWSER_AUDIT,
  };
}

/** DP04.32 sign-out over the owner's authorities. App tenants: the identity shard revokes one digest (and its runtime
 *  fence) or, for every device, all of the owner's sessions. Legacy tenants: the runtime's session store. Neither path
 *  touches the school credential or stored data. */
export function authoritySignOutPorts(env: AuthorityBindings): SignOutPorts | undefined {
  if (!env.USER_RUNTIME) return undefined;
  const runtime = sharedRuntime(env.USER_RUNTIME); // legacy tenants only; app tenants revoke at their identity shard
  const identity = async (tenant: string) => {
    if (!env.USER_IDENTITY) throw new Error("identity authority unavailable");
    return env.USER_IDENTITY.get(env.USER_IDENTITY.idFromName(await authorityName("identity", tenant)));
  };
  return {
    async revokeSession(tenant, _user, digest) {
      if (isAppTenant(tenant)) return (await identity(tenant)).revokeSession(tenant, digest);
      return runtime.deleteSession(digest);
    },
    async revokeAllSessions(tenant, user) {
      if (isAppTenant(tenant)) { await (await identity(tenant)).revokeOwnerSessions(tenant, user); return; }
      return runtime.revokeOwnerSessions(tenant, user);
    },
  };
}

export function authorityStudentConnectionEnv(env: AuthorityBindings): StudentConnectionPorts | undefined {
  if (!env.USER_RUNTIME) return undefined;
  const runtime = sharedRuntime(env.USER_RUNTIME); // legacy tenants' connection state and sessions live there
  const legacy = runtimeStudentConnectionEnv(env.USER_RUNTIME);
  // This composition belongs to one request; its writes share that request's prepared epoch.
  const epochs = new Map<string, number>();
  const identity = async (tenant: string) => {
    if (!env.USER_IDENTITY) throw new Error("identity authority unavailable");
    return env.USER_IDENTITY.get(env.USER_IDENTITY.idFromName(await authorityName("identity", tenant)));
  };
  const secret = async (tenant: string) => {
    if (!env.USER_SECRET) throw new Error("secret authority unavailable");
    return env.USER_SECRET.get(env.USER_SECRET.idFromName(await authorityName("secret", tenant)));
  };
  const revoke = async (tenant: string, user: string) => {
    if (isAppTenant(tenant)) {
      const store = await identity(tenant);
      return store.revokeOwnerSessions(tenant, user, epochs.get(tenant));
    }
    await runtime.revokeOwnerSessions(tenant, user);
    return undefined;
  };
  return {
    async prepareIdentity(tenant, user, sourceDigest) {
      if (isAppTenant(tenant)) {
        await secret(tenant);
        const store = await identity(tenant);
        const epoch = await store.beginConnection(tenant, user, sourceDigest);
        await (await secret(tenant)).studentBeginConnection(tenant, user, epoch);
        epochs.set(tenant, epoch);
        return epoch;
      } else {
        if (!sourceDigest) throw new Error("verified legacy source session required");
        const epoch = await runtime.beginStudentConnection(tenant, user, sourceDigest);
        epochs.set(tenant, epoch);
        return epoch;
      }
    },
    async abortConnection(tenant, user, expectedEpoch) {
      if (!isAppTenant(tenant)) {
        await runtime.studentRevokeCredential(tenant, user, expectedEpoch);
        return;
      }
      // Neither authority's outage may skip the other's cleanup. Keep the
      // original epoch for both: a delayed abort must not close a newer login.
      const results = await Promise.allSettled([
        (async () => (await identity(tenant)).revokeOwnerSessions(tenant, user, expectedEpoch))(),
        (async () => (await secret(tenant)).studentRevokeCredential(tenant, user, expectedEpoch))(),
      ]);
      if (results.some(result => result.status === "rejected")) throw new Error("connection cleanup unavailable");
    },
    async putSession(digest, session) {
      const owner = session as { tenantId: string };
      if (!isAppTenant(owner.tenantId)) return runtime.putSession(digest, session, epochs.get(owner.tenantId));
      const epoch = epochs.get(owner.tenantId);
      if (epoch === undefined) throw new Error("identity must precede credentials");
      await (await identity(owner.tenantId)).putSession(owner.tenantId, digest, session, epoch);
    },
    deleteSession: digest => legacy.deleteSession(digest),
    async sealCredential(tenant, user, material) {
      if (isAppTenant(tenant)) return (await secret(tenant)).studentSealCredential(tenant, user, material, epochs.get(tenant));
      return runtime.studentSealCredential(tenant, user, material, epochs.get(tenant));
    },
    async connectionStatus(tenant, user) {
      return isAppTenant(tenant) ? (await secret(tenant)).studentConnectionStatus(tenant, user) : legacy.connectionStatus(tenant, user);
    },
    async recordVerification(tenant, user, status, reason) {
      if (isAppTenant(tenant)) return (await secret(tenant)).studentRecordVerification(tenant, user, status, reason, epochs.get(tenant));
      return runtime.studentRecordVerification(tenant, user, status, reason, epochs.get(tenant));
    },
    async recordCollection(tenant, user, status, reason, expectedEpoch, result, fault, expectedResultSequence) {
      if (isAppTenant(tenant)) return (await secret(tenant)).studentRecordCollection(tenant, user, status, reason, expectedEpoch, result, fault, expectedResultSequence);
      return runtime.studentRecordCollection(tenant, user, status, reason, expectedEpoch, result, fault, expectedResultSequence);
    },
    async revokeCredential(tenant, user) {
      if (!isAppTenant(tenant)) return runtime.studentRevokeCredential(tenant, user, epochs.get(tenant));
      const epoch = await revoke(tenant, user);
      return (await secret(tenant)).studentRevokeCredential(tenant, user, epoch);
    },
    async disconnect(tenant, user) {
      if (!isAppTenant(tenant)) return runtime.studentDisconnect(tenant, user);
      const epoch = await revoke(tenant, user);
      return (await secret(tenant)).studentDisconnect(tenant, user, epoch);
    },
  };
}

export function authorityProviderEnv(env: AuthorityBindings): ProviderEnvPorts {
  const legacy: ProviderEnvPorts = env.USER_RUNTIME ? runtimeProviderEnv(env.USER_RUNTIME) : {};
  const secret = async (tenant: string) => {
    if (!env.USER_SECRET) throw new Error("secret authority unavailable");
    return env.USER_SECRET.get(env.USER_SECRET.idFromName(await authorityName("secret", tenant)));
  };
  return {
    ...(env.USER_SECRET || legacy.PROVIDER_STATUS ? { PROVIDER_STATUS: async (tenant: string, user: string) =>
      isAppTenant(tenant) ? (await secret(tenant)).providerStatus(tenant, user) : legacy.PROVIDER_STATUS!(tenant, user) } : {}),
    ...(env.USER_SECRET || legacy.PROVIDER_VALIDATE ? { PROVIDER_VALIDATE: async (tenant: string, user: string, connection: string) =>
      isAppTenant(tenant) ? (await secret(tenant)).providerValidate(tenant, user, connection) : legacy.PROVIDER_VALIDATE!(tenant, user, connection) } : {}),
  };
}
