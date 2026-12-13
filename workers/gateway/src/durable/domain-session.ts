import type { StudentCollectionAuthority } from "../../../../packages/contracts/src/student-collection.js";
import { authorityName } from "./authority-scope.js";
import type { UserIdentityNamespace } from "./user-identity.js";
import { currentAppSession } from "../browser-auth.js";

/** Whether the app session that started a domain-paid action is still the student's current, verified session with
 *  read-source enabled. The Secret DO asks this before every domain generation (DomainPaidFunding.sessionCurrent). */
export function domainSessionCurrent(identity: UserIdentityNamespace | undefined) {
  return async (a: StudentCollectionAuthority): Promise<boolean> => {
    if (!identity) return false;
    const stub = identity.get(identity.idFromName(await authorityName("identity", a.tenantId)));
    const s = currentAppSession(await stub.readSession(a.tenantId, a.sessionDigest));
    return !!s && s.tenantId === a.tenantId && s.userId === a.userId && s.studentMemoryVerified === true
      && s.enabledCapabilities.includes("read-source");
  };
}
