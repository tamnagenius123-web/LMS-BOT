import { DurableObject } from "cloudflare:workers";
import { authorityName } from "./authority-scope.js";
import { doSqlPort, type DoStorageLike } from "./do-sql.js";
import { UserIdentityAuthority, type UserIdentityNamespace } from "./user-identity.js";
import type { UserRuntimeNamespaceLike } from "./user-runtime-do.js";
import { sharedRuntime } from "./runtime-scope.js";

export class UserIdentityDORuntime extends DurableObject {
  private readonly impl: UserIdentityAuthority;
  constructor(
    ctx: { id: { toString(): string }; storage: DoStorageLike },
    env: { USER_IDENTITY: UserIdentityNamespace; USER_RUNTIME: UserRuntimeNamespaceLike },
  ) {
    super(ctx, env);
    this.impl = new UserIdentityAuthority(doSqlPort(ctx.storage),
      async tenantId => env.USER_IDENTITY.idFromName(await authorityName("identity", tenantId)).toString() === ctx.id.toString(),
      sharedRuntime(env.USER_RUNTIME)); // session fences are read by digest by shared admission
  }
  bind(...args: Parameters<UserIdentityAuthority["bind"]>) { return this.impl.bind(...args); }
  beginConnection(...args: Parameters<UserIdentityAuthority["beginConnection"]>) { return this.impl.beginConnection(...args); }
  readSession(...args: Parameters<UserIdentityAuthority["readSession"]>) { return this.impl.readSession(...args); }
  putSession(...args: Parameters<UserIdentityAuthority["putSession"]>) { return this.impl.putSession(...args); }
  revokeOwnerSessions(...args: Parameters<UserIdentityAuthority["revokeOwnerSessions"]>) { return this.impl.revokeOwnerSessions(...args); }
  revokeSession(...args: Parameters<UserIdentityAuthority["revokeSession"]>) { return this.impl.revokeSession(...args); }
  signIn(...args: Parameters<UserIdentityAuthority["signIn"]>) { return this.impl.signIn(...args); }
  readProfile(...args: Parameters<UserIdentityAuthority["readProfile"]>) { return this.impl.readProfile(...args); }
  fetch() { return Response.json({ error: "rpc_only" }, { status: 404 }); }
}
