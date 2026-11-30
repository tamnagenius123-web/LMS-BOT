import { z } from "zod";
import { browserRefSchema } from "../../../packages/contracts/src/browser.js";
import type { StudentCollectionAuthorityPort } from "../../../packages/contracts/src/student-collection.js";
import { currentAppSession } from "./browser-auth.js";
import { authorityBrowserEnv, authorityStudentConnectionEnv, type AuthorityBindings } from "./durable/authority-env.js";
import { isAppTenant } from "./durable/authority-scope.js";
import type { StudentConnectionPorts } from "./durable/user-runtime-do.js";

export interface StudentCollectionAuthorityEnv extends AuthorityBindings {
  STUDENT_CONNECTION?: Pick<StudentConnectionPorts, "connectionStatus">;
}

const inputSchema = z.strictObject({
  tenantId: browserRefSchema, userId: browserRefSchema,
  sessionDigest: z.string().regex(/^[a-f0-9]{64}$/),
  generation: z.number().int().min(0).max(Number.MAX_SAFE_INTEGER),
});

/** A read-only validity check. Credentials and connection records never cross this port. */
export function studentCollectionAuthority(env: StudentCollectionAuthorityEnv): StudentCollectionAuthorityPort {
  return {
    async current(input) {
      const parsed = inputSchema.safeParse(input);
      if (!parsed.success) return false;
      const { tenantId, userId, sessionDigest, generation } = parsed.data;
      if (tenantId.startsWith("app:") && (!isAppTenant(tenantId) || tenantId !== userId)) return false;
      const sessions = env.APP_SESSIONS ?? authorityBrowserEnv(env).APP_SESSIONS;
      const connection = env.STUDENT_CONNECTION ?? authorityStudentConnectionEnv(env);
      if (!sessions || !connection) throw new Error("student collection authority unavailable");
      const currentSession = async () => {
        const session = currentAppSession(await sessions.readSession(sessionDigest, isAppTenant(tenantId) ? tenantId : undefined));
        return !!session && session.tenantId === tenantId && session.userId === userId
          && session.studentMemoryVerified === true && session.enabledCapabilities.includes("read-source");
      };
      if (!await currentSession()) return false;
      const state = await connection.connectionStatus(tenantId, userId);
      if (state.sealed !== true || state.generation !== generation || state.record?.verificationStatus !== "verified") return false;
      // Identity revocation precedes Secret updates. The original session must still
      // exist after that awaited read; a replacement session never stands in for it.
      return currentSession();
    },
  };
}
