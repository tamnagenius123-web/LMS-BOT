import { z } from "zod";
import type { CredentialMaterial } from "../../../packages/contracts/src/credentials.js";
import type { StudentCollectionAuthority, StudentCollectionOutcome, StudentCollectionResult } from "../../../packages/contracts/src/student-collection.js";
import { parseStudentCollectionResult } from "../../../packages/contracts/src/student-collection-result.js";
import { isCollectionFault, type CollectionFault } from "../../../packages/contracts/src/collection.js";
import { collectionNamespace } from "../../../packages/vault/src/collection-store.js";
import { readAppSession, sessionCookie, type BrowserAuthEnv } from "./browser-auth.js";
import { isAppTenant } from "./durable/authority-scope.js";
import type {
  CollectionStatus, StudentConnectionState, VerificationStatus,
} from "./durable/student-connection.js";
import type { CollectorBindingLike } from "./collector-overview.js";
import type { StudentConnectionPorts } from "./durable/user-runtime-do.js";

// Verify submitted credentials in request memory before changing durable state.
// Only verified submissions prepare an identity, seal a credential and issue
// a session. New identities use Identity/Secret DOs; verified legacy sessions
// keep their Runtime tuple. Unverified submissions leave an existing connection
// intact. See docs/design/BE01_AUTHORITY_INTEGRATION.md.
// "ssu" is the legacy shared tenant, never selected from a new login form.
export const STUDENT_TENANT_ID = "ssu";

// Sessions minted before the verified-only issuance rule (#753), and
// legacy sessions generally, can exist without studentMemoryVerified;
// these gates keep every such session away from student memory. A later
// successful login by the same student never upgrades those earlier
// sessions — it issues a new one.
export function mayAccessStudentMemory(session: { tenantId: string; studentMemoryVerified?: true }): boolean {
  return (session.tenantId !== STUDENT_TENANT_ID && !isAppTenant(session.tenantId)) || session.studentMemoryVerified === true;
}

export function mayManageOwnStudentMemory(session: { tenantId: string; studentMemoryVerified?: true }): boolean {
  return (session.tenantId === STUDENT_TENANT_ID || isAppTenant(session.tenantId)) && session.studentMemoryVerified === true;
}

// App-session lifetime for an issued connection session. A deployment
// policy value, not a measured lifetime: no original measures how long
// an LMS-BOT app session should live (the SSU session lifetime itself
// is an ORIGINALS_FIELDS blank), so this code claims no default beyond
// naming the choice here.
const SESSION_TTL_MS = 30 * 24 * 60 * 60 * 1000;

export type LmsVerificationOutcome =
  | { status: "verified" }
  | { status: "rejected"; reason: string }
  | { status: "needs_user_action"; reason: string }
  | { status: "unavailable"; reason: string };

export interface LmsVerificationPort {
  verify(tenantId: string, userId: string, material: CredentialMaterial): Promise<LmsVerificationOutcome>;
}

export const LMS_VERIFICATION_BLOCKED_REASON =
  "live LMS login verification is not bound yet: the session-fetch adapter (BA12.1) is blocked on source observation (BA11), so submitted credentials cannot be checked against the school from the server side";
export const blockedLmsVerification: LmsVerificationPort = {
  verify: async () => ({ status: "unavailable", reason: LMS_VERIFICATION_BLOCKED_REASON }),
};

// The DO-facing port the handlers consume (StudentConnectionPorts) is
// declared beside the runtime object and composed by authorityStudentConnectionEnv,
// or injected directly in tests.

export interface StudentConnectionEnv extends BrowserAuthEnv {
  STUDENT_CONNECTION?: StudentConnectionPorts;
  LMS_VERIFY?: LmsVerificationPort;
  AFTER_COLLECTION?: (owner: { tenantId: string; userId: string }, receipt: StudentCollectionResult,
    authorize: () => Promise<void>, authority: StudentCollectionAuthority) => Promise<void>;
  COLLECT_DISPATCH?: (tenantId: string, userId: string, authority: StudentCollectionAuthority) => Promise<StudentCollectionOutcome>;
}

export interface StudentConnectionView {
  state: "unconnected" | "connected" | "failed" | "needs_user_action";
  loginId: string | null;
  credential: "sealed" | "absent";
  verification: { status: VerificationStatus; reason: string | null };
  collection: { status: CollectionStatus; reason: string | null; result?: StudentCollectionResult; fault?: CollectionFault };
  updatedAt: string | null;
}

const UNCONNECTED_VIEW: StudentConnectionView = {
  state: "unconnected", loginId: null, credential: "absent",
  verification: { status: "unavailable", reason: null },
  collection: { status: "not_started", reason: null }, updatedAt: null,
};

export function connectionView(state: StudentConnectionState): StudentConnectionView {
  const record = state.record;
  if (!record) return UNCONNECTED_VIEW;
  if (record.verificationStatus === "rejected") {
    return {
      state: "failed", loginId: state.loginId, credential: state.sealed ? "sealed" : "absent",
      verification: { status: "rejected", reason: record.verificationReason },
      collection: { status: record.collectionStatus, reason: record.collectionReason,
        ...(record.collectionFault ? { fault: record.collectionFault } : {}),
        ...(record.collectionResult ? { result: record.collectionResult } : {}) },
      updatedAt: record.updatedAt,
    };
  }
  if (!state.sealed) return UNCONNECTED_VIEW;
  return {
    state: record.verificationStatus === "needs_user_action" ? "needs_user_action" : "connected",
    loginId: state.loginId, credential: "sealed",
    verification: { status: record.verificationStatus, reason: record.verificationReason },
    collection: { status: record.collectionStatus, reason: record.collectionReason,
      ...(record.collectionFault ? { fault: record.collectionFault } : {}),
      ...(record.collectionResult ? { result: record.collectionResult } : {}) },
    updatedAt: record.updatedAt,
  };
}

function json(body: unknown, httpStatus = 200, headers: Record<string, string> = {}): Response {
  return Response.json(body, {
    status: httpStatus,
    headers: { "cache-control": "private, no-store", "x-content-type-options": "nosniff", ...headers },
  });
}

// POST surfaces require an exact same-origin Origin header, like the
// browser-task surface: a cross-origin page must never drive a
// credential submission or a state change with the user's browser.
function sameOriginPost(request: Request, url: URL): boolean {
  return url.protocol === "https:" && request.headers.get("origin") === url.origin;
}

async function sha256Hex(value: string): Promise<string> {
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(value));
  return Array.from(new Uint8Array(digest), (byte) => byte.toString(16).padStart(2, "0")).join("");
}

function newSessionToken(): string {
  const bytes = new Uint8Array(32);
  crypto.getRandomValues(bytes);
  return Array.from(bytes, (byte) => byte.toString(16).padStart(2, "0")).join("");
}

const sessionCookieValue = (token: string): string =>
  `__Host-lms-session=${token}; Path=/; HttpOnly; Secure; SameSite=Lax; Max-Age=${Math.floor(SESSION_TTL_MS / 1000)}`;
const clearedCookieValue =
  "__Host-lms-session=; Path=/; HttpOnly; Secure; SameSite=Lax; Max-Age=0";

// Only ever called on a verified outcome (#753): the issued session is
// the read authorization, so it always carries the full verified shape.
async function issueSession(
  ports: StudentConnectionPorts, tenantId: string, userId: string,
): Promise<string> {
  const token = (isAppTenant(tenantId) ? tenantId.slice(4) + "_" : "") + newSessionToken();
  await ports.putSession(await sha256Hex(token), {
    tenantId, userId, enabledCapabilities: ["read-source"], studentMemoryVerified: true,
    expiresAt: new Date(Date.now() + SESSION_TTL_MS).toISOString(), revokedAt: null,
  });
  return token;
}

const connectBodySchema = z.strictObject({
  // The loginId becomes the session's user scope, which the landed
  // session schema validates as a browser ref (letters, numbers and
  // _. : / % -). A submission outside that class could never produce a
  // readable session, so it is refused here instead of stranding the
  // user in a connected state nothing can read back.
  loginId: z.string().trim().min(1).max(64).regex(/^[\p{L}\p{N}_.:/%-]+$/u),
  password: z.string().min(1).max(256),
});

export async function handleStudentConnect(request: Request, env: StudentConnectionEnv): Promise<Response> {
  const url = new URL(request.url);
  if (!sameOriginPost(request, url)) return json({ status: "forbidden" }, 403);
  const ports = env.STUDENT_CONNECTION;
  if (!ports) return json({ status: "unavailable" }, 503);
  const parsed = connectBodySchema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) return json({ status: "bad_request", reason: "loginId and password are required" }, 400);
  const material: CredentialMaterial = { loginId: parsed.data.loginId, password: parsed.data.password };
  // A typed school login is not application identity. Preserve a verified
  // legacy session's exact owner, but never infer an old owner from this form.
  const cookie = sessionCookie(request);
  if (cookie && !env.APP_SESSIONS) return json({ status: "unavailable" }, 503);
  let existing;
  try { existing = cookie && env.APP_SESSIONS ? await readAppSession(cookie, env.APP_SESSIONS) : null; }
  catch { return json({ status: "unavailable" }, 503); }
  // DP04.39: a cookie whose session the server ended (or never knew) is no session. This submit takes the cookieless
  // path below, the same tenant a cookieless connect reaches, with one school verification; a verified answer replaces
  // the dead cookie and any other answer clears it. (It used to answer 401 before verifying, so only a second student
  // submit got through.) No owner is ever inferred from the dead cookie.
  const token = existing ? cookie : undefined;
  const dead = cookie && !existing ? { "set-cookie": clearedCookieValue } : undefined;
  if (existing && !isAppTenant(existing.tenantId) && (existing.studentMemoryVerified !== true
      || (existing.tenantId === STUDENT_TENANT_ID && existing.userId !== material.loginId)))
    return json({ status: "identity_mapping_required" }, 409);
  const tenantId = existing?.tenantId ?? "app:" + crypto.randomUUID().replaceAll("-", "");
  const userId = existing?.userId ?? tenantId;
  if (existing && isAppTenant(tenantId)) {
    try {
      const current = await ports.connectionStatus(tenantId, userId);
      if (current.loginId !== null && current.loginId !== material.loginId)
        return json({ status: "identity_mapping_required" }, 409);
    } catch { return json({ status: "unavailable" }, 503); }
  }
  let outcome: LmsVerificationOutcome;
  try {
    outcome = await (env.LMS_VERIFY ?? blockedLmsVerification).verify(tenantId, userId, material);
  } catch {
    // Exception text may contain submitted material; it never reaches storage or the response.
    outcome = {
      status: "unavailable",
      reason: "login verification is unavailable",
    };
  }
  if (outcome.status !== "verified") {
    // This describes the submission, not a stored connection. No secret,
    // identity or session is written for an unverified attempt.
    const view: StudentConnectionView = {
      state: outcome.status === "rejected" ? "failed"
        : outcome.status === "needs_user_action" ? "needs_user_action" : "unconnected",
      loginId: material.loginId, credential: "absent",
      verification: { status: outcome.status, reason: outcome.reason.slice(0, 500) },
      collection: { status: "not_started", reason: null }, updatedAt: new Date().toISOString(),
    };
    return json(view, 200, dead);
  }
  if (!ports.prepareIdentity || !ports.abortConnection) return json({ status: "unavailable" }, 503);
  let preparedEpoch: number | undefined;
  try {
    preparedEpoch = await ports.prepareIdentity(tenantId, userId, token ? await sha256Hex(token) : undefined);
    await ports.sealCredential(tenantId, userId, material);
    await ports.recordVerification(tenantId, userId, "verified", null);
    const view = connectionView(await ports.connectionStatus(tenantId, userId));
    const nextToken = await issueSession(ports, tenantId, userId);
    return json(view, 200, { "set-cookie": sessionCookieValue(nextToken) });
  } catch {
    // A failed prepare owns no cleanup authority. Later faults may remove
    // only the epoch returned to this request, including a session write
    // that committed remotely before its response was lost.
    if (preparedEpoch !== undefined) {
      try { await ports.abortConnection(tenantId, userId, preparedEpoch); }
      catch { /* Both cleanup authorities were attempted; the response remains unavailable. */ }
    }
    return json({ status: "unavailable" }, 503);
  }
}

export async function handleStudentConnectionStatus(request: Request, env: StudentConnectionEnv): Promise<Response> {
  const url = new URL(request.url);
  const origin = request.headers.get("origin");
  const site = request.headers.get("sec-fetch-site");
  if (url.protocol !== "https:" || (origin !== null && origin !== url.origin)
    || (site !== null && site !== "same-origin" && site !== "none"))
    return json({ status: "forbidden" }, 403);
  const ports = env.STUDENT_CONNECTION;
  if (!ports) return json({ status: "unavailable" }, 503);
  const token = sessionCookie(request);
  if (!token) return json(UNCONNECTED_VIEW);
  if (!env.APP_SESSIONS) return json({ status: "unavailable" }, 503);
  try {
    const session = await readAppSession(token, env.APP_SESSIONS);
    // A late passive read must not erase a newer cookie issued in another tab.
    // Explicit connect/disconnect actions own cookie replacement and clearing.
    if (!session) return json(UNCONNECTED_VIEW);
    return json(connectionView(await ports.connectionStatus(session.tenantId, session.userId)));
  } catch {
    return json({ status: "unavailable" }, 503);
  }
}

export async function handleStudentDisconnect(request: Request, env: StudentConnectionEnv): Promise<Response> {
  const url = new URL(request.url);
  if (!sameOriginPost(request, url)) return json({ status: "forbidden" }, 403);
  const ports = env.STUDENT_CONNECTION;
  if (!ports || !env.APP_SESSIONS) return json({ status: "unavailable" }, 503);
  const token = sessionCookie(request);
  if (!token) return json({ status: "sign_in_required" }, 401);
  try {
    const session = await readAppSession(token, env.APP_SESSIONS);
    if (!session) return json({ status: "sign_in_required" }, 401);
    await ports.disconnect(session.tenantId, session.userId);
    await ports.deleteSession(await sha256Hex(token));
    return json(UNCONNECTED_VIEW, 200, { "set-cookie": clearedCookieValue });
  } catch {
    return json({ status: "unavailable" }, 503);
  }
}

export async function handleStudentCollect(request: Request, env: StudentConnectionEnv): Promise<Response> {
  const url = new URL(request.url);
  if (!sameOriginPost(request, url)) return json({ status: "forbidden" }, 403);
  const ports = env.STUDENT_CONNECTION;
  if (!ports || !env.APP_SESSIONS) return json({ status: "unavailable" }, 503);
  const token = sessionCookie(request);
  if (!token) return json({ status: "sign_in_required" }, 401);
  try {
    const session = await readAppSession(token, env.APP_SESSIONS);
    if (!session) return json({ status: "sign_in_required" }, 401);
    const { tenantId, userId } = session;
    if (!session.enabledCapabilities.includes("read-source") || session.studentMemoryVerified !== true)
      return json({ status: "verification_required" }, 403);
    const state = await ports.connectionStatus(tenantId, userId);
    if (!state.sealed) return json(connectionView(state));
    if (state.record?.verificationStatus !== "verified") return json({ status: "verification_required" }, 403);
    // The connection read may yield across a replacement/revocation. An old
    // session must not adopt the replacement's generation before dispatch.
    const current = await readAppSession(token, env.APP_SESSIONS);
    if (!current || current.tenantId !== tenantId || current.userId !== userId
        || current.studentMemoryVerified !== true || !current.enabledCapabilities.includes("read-source"))
      return json({ status: "sign_in_required" }, 401);
    const dispatch = env.COLLECT_DISPATCH;
    if (!dispatch || !Number.isSafeInteger(state.generation)) {
      await ports.recordCollection(tenantId, userId, "blocked", "수집 서비스와 현재 로그인 연결을 확인할 수 없어요. 잠시 후 다시 시도해 주세요.",
        state.generation, undefined, undefined, state.record?.collectionResult?.sequence ?? null);
    } else {
      const authority = { tenantId, userId, sessionDigest: await sha256Hex(token), generation: state.generation! };
      const result = await dispatch(tenantId, userId, authority);
      const after = await readAppSession(token, env.APP_SESSIONS);
      if (!after || after.tenantId !== tenantId || after.userId !== userId || after.studentMemoryVerified !== true
          || !after.enabledCapabilities.includes("read-source")) return json({ status: "verification_required" }, 403);
      if (result.ok) {
        await ports.recordCollection(tenantId, userId, result.result.status === "collected" ? "committed" : "blocked",
          null, state.generation, result.result);
        const authorize = async () => {
          const live = await readAppSession(token, env.APP_SESSIONS!);
          const record = await ports.connectionStatus(tenantId, userId);
          if (live?.tenantId !== tenantId || live.userId !== userId || !live.studentMemoryVerified ||
            !live.enabledCapabilities.includes("read-source") || !record.sealed || record.generation !== state.generation ||
            record.record?.verificationStatus !== "verified")
            throw new Error("collection authority changed");
        };
        if (env.AFTER_COLLECTION) await env.AFTER_COLLECTION({ tenantId, userId }, result.result, authorize, authority);
      }
      else await ports.recordCollection(tenantId, userId, "blocked", result.reason, state.generation, undefined, result.fault,
        state.record?.collectionResult?.sequence ?? null);
    }
    return json(connectionView(await ports.connectionStatus(tenantId, userId)));
  } catch {
    return json({ status: "unavailable" }, 503);
  }
}

const COLLECTOR_ACTIONS_URL = "https://collector.internal/internal/student-collection";

export function collectorCollectPort(collector: CollectorBindingLike) {
  return async (tenantId: string, userId: string, authority: StudentCollectionAuthority): Promise<StudentCollectionOutcome> => {
    try {
      if (authority.tenantId !== tenantId || authority.userId !== userId) throw new Error("owner mismatch");
      const response = await collector.fetch(new Request(COLLECTOR_ACTIONS_URL, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify(authority),
      }));
      const body: unknown = await response.json().catch(() => null);
      const fields = typeof body === "object" && body !== null ? body as Record<string, unknown> : {};
      if (fields.fault !== undefined && (!isCollectionFault(fields.fault) || fields.ok !== false))
        throw new Error("invalid collection fault");
      const result = parseStudentCollectionResult(fields.result);
      if (response.ok && fields.ok === true && result && result.sequence !== undefined && result.snapshotRef.tenantId === tenantId
        && result.snapshotRef.artifactId === `${await collectionNamespace({ tenantId, userId })}/collection/${encodeURIComponent(result.roundId)}`)
        return { ok: true, result };
      const reason = typeof fields.reason === "string" && fields.reason
        ? fields.reason
        : typeof fields.code === "string" && fields.code
          ? fields.code
          : "수집 결과가 저장됐는지 확인하지 못했어요. 상태를 다시 확인해 주세요.";
      return { ok: false, reason, ...(isCollectionFault(fields.fault) ? { fault: fields.fault } : {}) };
    } catch {
      return { ok: false, reason: "수집 서비스의 응답을 확인하지 못했어요. 잠시 후 다시 시도해 주세요." };
    }
  };
}
