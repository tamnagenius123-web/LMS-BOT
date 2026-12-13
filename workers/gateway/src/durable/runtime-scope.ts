import { authorityName, isAppTenant } from "./authority-scope.js";
import type { UserRuntimeNamespaceLike, UserRuntimeStubLike } from "./user-runtime-do.js";

// GW07: the one place that names a USER_RUNTIME instance. An app tenant's owner-scoped runtime state (quiz,
// task runs, proposal tasks, feedback, semantic notebook) lives in that tenant's shard, addressed like USER_SECRET.
// The shared instance keeps only tenantless state (sessions read by digest, login-handoff leases, provider registry,
// browser tasks, admission and audit, session fences) and every legacy (non-app) tenant, whose sessions live there.
const SHARED_RUNTIME_INSTANCE = "gateway";
const ADOPTION_BATCH_ROWS = 200;
const ADOPTION_MAX_BATCHES = 5;

type Owner = { tenantId: string; userId: string };

export function sharedRuntime(namespace: UserRuntimeNamespaceLike): UserRuntimeStubLike {
  return namespace.get(namespace.idFromName(SHARED_RUNTIME_INSTANCE));
}

export async function runtimeInstanceName(tenantId: string): Promise<string> {
  return isAppTenant(tenantId) ? authorityName("runtime", tenantId) : SHARED_RUNTIME_INSTANCE;
}

/** The owner's runtime. An app tenant's shard first adopts that owner's rows from the shared instance: at most
 *  ADOPTION_MAX_BATCHES batches per call, so a large backlog finishes over the next calls; rows are deleted from
 *  the shared instance only after the shard confirms them, and never when both names reach the same instance. */
export async function ownerRuntime(namespace: UserRuntimeNamespaceLike, owner: Owner): Promise<UserRuntimeStubLike> {
  if (!isAppTenant(owner.tenantId)) return sharedRuntime(namespace);
  const shard = namespace.get(namespace.idFromName(await authorityName("runtime", owner.tenantId)));
  if (!shard.runtimeOwnerAdopted || await shard.runtimeOwnerAdopted(owner)) return shard;
  const shared = sharedRuntime(namespace);
  if (!shared.runtimeExportOwner || !shared.runtimeReleaseOwner || !shard.runtimeAdoptOwner) return shard;
  for (let batch = 0; batch < ADOPTION_MAX_BATCHES; batch++) {
    const rows = await shared.runtimeExportOwner(owner, ADOPTION_BATCH_ROWS);
    const count = rows.reduce((sum, b) => sum + b.rows.length, 0);
    const { present, instance } = await shard.runtimeAdoptOwner(owner, rows, count === 0);
    if (count === 0) break;
    if (present !== count) throw new Error("runtime shard did not confirm the adopted rows");
    if (await shared.runtimeReleaseOwner(owner, rows, instance) === null) {
      await shard.runtimeAdoptOwner(owner, [], true); // one instance behind both names: nothing to move
      break;
    }
  }
  return shard;
}

type OwnerMethodName = "semanticNotebook" | "quizSave" | "quizAnswer" | "quizDiagnosis" | "studentFeedback" | "recordTaskRun";
type OwnerMethod<K extends OwnerMethodName> = NonNullable<UserRuntimeStubLike[K]>;

/** One owner-scoped runtime method, bound to the instance of the owner it is called for (its first argument). */
export function ownerMethod<K extends OwnerMethodName>(namespace: UserRuntimeNamespaceLike, name: K) {
  return async (...args: Parameters<OwnerMethod<K>>): Promise<Awaited<ReturnType<OwnerMethod<K>>>> => {
    const runtime = await ownerRuntime(namespace, args[0] as Owner);
    const method = runtime[name] as ((...a: Parameters<OwnerMethod<K>>) => ReturnType<OwnerMethod<K>>) | undefined;
    if (!method) throw new Error("runtime method unavailable");
    return await method.apply(runtime, args) as Awaited<ReturnType<OwnerMethod<K>>>;
  };
}
