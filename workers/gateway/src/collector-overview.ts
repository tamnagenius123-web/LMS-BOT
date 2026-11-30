import type { StudentCollectionAuthority } from "../../../packages/contracts/src/student-collection.js";
import { AuthorityChanged } from "../../../packages/core/src/action-gateway.js";
import { readAppSession, sessionCookie, sessionDigest, type BrowserAuthEnv } from "./browser-auth.js";
import type { StudentConnectionPorts } from "./durable/user-runtime-do.js";

// This binding targets the named collector service entrypoint. Its requests
// carry the original verified session, not an owner selected by request JSON.
export interface CollectorBindingLike {
  fetch(request: Request): Promise<Response>;
}

const COLLECTOR_OVERVIEW_URL = "https://collector.internal/internal/student-overview";

type ResolveAuthority = (tenantId: string, userId: string) => Promise<StudentCollectionAuthority>;

export function requestCollectorAuthority(request: Request, env: BrowserAuthEnv & {
  STUDENT_CONNECTION?: Pick<StudentConnectionPorts, "connectionStatus">;
}): ResolveAuthority {
  const token = sessionCookie(request), sessions = env.APP_SESSIONS, connection = env.STUDENT_CONNECTION;
  return async (tenantId, userId) => {
    if (!token) throw new AuthorityChanged();
    if (!sessions || !connection) throw new Error("collector read authority unavailable");
    const checkSession = async () => {
      const session = await readAppSession(token, sessions);
      if (!session || session.tenantId !== tenantId || session.userId !== userId
        || session.studentMemoryVerified !== true || !session.enabledCapabilities.includes("read-source"))
        throw new AuthorityChanged();
    };
    await checkSession();
    const state = await connection.connectionStatus(tenantId, userId);
    if (!state.sealed || state.record?.verificationStatus !== "verified" || !Number.isSafeInteger(state.generation)
      || state.generation! < 0) throw new AuthorityChanged();
    await checkSession();
    return { tenantId, userId, sessionDigest: await sessionDigest(token), generation: state.generation! };
  };
}

export function collectorOverviewPort(collector: CollectorBindingLike, resolveAuthority?: ResolveAuthority) {
  return {
    async readOverview(tenantId: string, userId: string): Promise<unknown> {
      if (!resolveAuthority) throw new Error("collector read authority unavailable");
      const authority = await resolveAuthority(tenantId, userId);
      const response = await collector.fetch(new Request(COLLECTOR_OVERVIEW_URL, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify(authority),
      }));
      if (response.status === 403) throw new AuthorityChanged();
      if (response.status !== 200)
        throw new Error("collector overview unavailable");
      const value: unknown = await response.json();
      const current = await resolveAuthority(tenantId, userId);
      if (current.sessionDigest !== authority.sessionDigest || current.generation !== authority.generation
        || current.tenantId !== authority.tenantId || current.userId !== authority.userId) throw new AuthorityChanged();
      return value;
    },
  };
}
