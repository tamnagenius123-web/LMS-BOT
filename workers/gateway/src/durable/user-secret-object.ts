import { DurableObject } from "cloudflare:workers";
import { authorityName } from "./authority-scope.js";
import { doSqlPort, type DoStorageLike } from "./do-sql.js";
import { UserSecretAuthority, type UserSecretNamespace } from "./user-secret.js";

export class UserSecretDORuntime extends DurableObject {
  private readonly impl: UserSecretAuthority;
  constructor(
    ctx: { id: { toString(): string }; storage: DoStorageLike },
    env: { USER_SECRET: UserSecretNamespace } & Record<string, unknown>,
  ) {
    super(ctx, env);
    const strings: Record<string, string> = {};
    for (const [name, value] of Object.entries(env)) if (typeof value === "string") strings[name] = value;
    this.impl = new UserSecretAuthority(doSqlPort(ctx.storage), strings,
      async tenantId => env.USER_SECRET.idFromName(await authorityName("secret", tenantId)).toString() === ctx.id.toString());
  }
  fetch() { return Response.json({ error: "rpc_only" }, { status: 404 }); }
  studentBeginConnection(...args: Parameters<UserSecretAuthority["studentBeginConnection"]>) { return this.impl.studentBeginConnection(...args); }
  studentSealCredential(...args: Parameters<UserSecretAuthority["studentSealCredential"]>) { return this.impl.studentSealCredential(...args); }
  studentConnectionStatus(...args: Parameters<UserSecretAuthority["studentConnectionStatus"]>) { return this.impl.studentConnectionStatus(...args); }
  studentRecordVerification(...args: Parameters<UserSecretAuthority["studentRecordVerification"]>) { return this.impl.studentRecordVerification(...args); }
  studentRecordCollection(...args: Parameters<UserSecretAuthority["studentRecordCollection"]>) { return this.impl.studentRecordCollection(...args); }
  studentRevokeCredential(...args: Parameters<UserSecretAuthority["studentRevokeCredential"]>) { return this.impl.studentRevokeCredential(...args); }
  studentDisconnect(...args: Parameters<UserSecretAuthority["studentDisconnect"]>) { return this.impl.studentDisconnect(...args); }
  providerPresence() { return this.impl.providerPresence(); }
  studentProposalReady(...args: Parameters<UserSecretAuthority["studentProposalReady"]>) { return this.impl.studentProposalReady(...args); }
  generateStudentProposal(...args: Parameters<UserSecretAuthority["generateStudentProposal"]>) { return this.impl.generateStudentProposal(...args); }
  providerRegister(...args: Parameters<UserSecretAuthority["providerRegister"]>) { return this.impl.providerRegister(...args); }
  providerStatus(...args: Parameters<UserSecretAuthority["providerStatus"]>) { return this.impl.providerStatus(...args); }
  usage(...args: Parameters<UserSecretAuthority["usage"]>) { return this.impl.usage(...args); }
  providerValidate(...args: Parameters<UserSecretAuthority["providerValidate"]>) { return this.impl.providerValidate(...args); }
}
