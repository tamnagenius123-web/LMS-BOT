import { domainTasks, type DomainPaidAction, type DomainReply, type DomainModelBinding, type DomainSpeechBinding } from "../../../packages/contracts/src/domain-paid.js";
import type { StudentCollectionAuthority } from "../../../packages/contracts/src/student-collection.js";
import { studentCollectionAuthoritySchema } from "../../../packages/contracts/src/student-collection.js";
import { studentCollectionAuthority, type StudentCollectionAuthorityEnv } from "./student-collection-authority.js";
import { authorityName, isAppTenant } from "./durable/authority-scope.js";
import type { UserSecretStub } from "./durable/user-secret.js";

async function secretFor(env: StudentCollectionAuthorityEnv, authority: StudentCollectionAuthority) {
  if (!env.USER_SECRET || !studentCollectionAuthoritySchema.safeParse(authority).success
    || !isAppTenant(authority.tenantId) || authority.tenantId !== authority.userId
    || !await studentCollectionAuthority(env).current(authority)) return null;
  return env.USER_SECRET.get(env.USER_SECRET.idFromName(await authorityName("secret", authority.tenantId)));
}
export async function domainPaidReady(env: StudentCollectionAuthorityEnv, authority: StudentCollectionAuthority, action: DomainPaidAction) {
  try {
    const secret = Object.hasOwn(domainTasks, action) && await secretFor(env, authority);
    return !!secret && await secret.domainPaidReady(authority, action) && await studentCollectionAuthority(env).current(authority);
  } catch { return false; }
}
export function domainPaidGateway(env: StudentCollectionAuthorityEnv): DomainModelBinding & DomainSpeechBinding {
  async function call<T>(authority: StudentCollectionAuthority, invoke: (secret: UserSecretStub) => Promise<DomainReply<T>>): Promise<DomainReply<T>> {
    try {
      const secret = await secretFor(env, authority);
      if (!secret) return { ok: false, code: "budget_wait" };
      const reply = await invoke(secret);
      if (!await studentCollectionAuthority(env).current(authority)) return { ok: false, code: "reauth_required" };
      return reply;
    } catch { return { ok: false, code: "budget_wait" }; }
  }
  return {
    generate: (authority, action, request, runKey) => call(authority, secret => secret.domainGenerate(authority, action, request, runKey)),
    transcribe: (authority, chunk, profile, attempt) => call(authority, secret => secret.domainTranscribe(authority, chunk, profile, attempt)),
  };
}
