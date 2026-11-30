import { z } from "zod";
import type { CredentialMaterial } from "../../../packages/contracts/src/credentials.js";
import { readAppSession, sessionCookie, type BrowserAuthEnv } from "./browser-auth.js";
import type {
  CollectionStatus, StudentConnectionState, VerificationStatus,
} from "./durable/student-connection.js";
import type { CollectorBindingLike } from "./collector-overview.js";
import type { StudentConnectionPorts } from "./durable/user-runtime-do.js";

// BE07: the student account connection flow — the surface the live E2E
// measurement on 2026-11-30 found missing. The deployed UI offered no
// way to connect an account at all: no form, no button, and a successful
// LMS login in the browser changed nothing, because nothing created the
// app session the overview ladder (PR #502) reads or sealed the user's
// LMS connection into their runtime vault.
//
// The flow, end to end:
//   POST /api/student/connect     seal the submitted LMS credential into
//                                 the caller's own UserRuntimeDO vault
//                                 (U18 CredentialVault, BE04 pattern),
//                                 run the login-verification port, and —
//                                 unless verification rejected the
//                                 credential — issue the app session.
//   GET  /api/student/connection  the connection state machine readback
//                                 for the caller's session scope.
//   POST /api/student/collect     invoke collection through the COLLECTOR
//                                 service binding and record its answer.
//   POST /api/student/disconnect  revoke the credential, drop the
//                                 record, and end the app session.
//
// Truthfulness rules, mirroring the overview handler: the state machine
// names what was actually verified. Live LMS login verification resolves
// through LMS_VERIFY; no production adapter is bound yet (the live
// session-fetch adapter, BA12.1, is blocked_source on BA11's source
// observation), so the default port answers "unavailable" with that
// reason and the UI shows the connection as sealed-but-unverified —
// never as a verified success, and never as a silent hang. A rejected
// credential is revoked again immediately and no session is issued; the
// failure stays on the record with the verifier's verbatim reason.

// The deployment is Soongsil-only (SPEC: 숭실대 전용), so the tenant
// scope of a student connection is the constant "ssu"; the user scope
// is the LMS login id itself, which is also the scope the collector's
// committed read model is keyed by (BE06).
export const STUDENT_TENANT_ID = "ssu";

// Limited connection sessions exist to show verification progress. A later
// successful login by the same student never upgrades those earlier sessions.
export function mayAccessStudentMemory(session: { tenantId: string; studentMemoryVerified?: true }): boolean {
  return session.tenantId !== STUDENT_TENANT_ID || session.studentMemoryVerified === true;
}

export function mayManageOwnStudentMemory(session: { tenantId: string; studentMemoryVerified?: true }): boolean {
  return session.tenantId === STUDENT_TENANT_ID && session.studentMemoryVerified === true;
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
  "live LMS login verification is not bound yet: the session-fetch adapter (BA12.1) is blocked on source observation (BA11), so a sealed credential cannot be checked against the school from the server side";
export const blockedLmsVerification: LmsVerificationPort = {
  verify: async () => ({ status: "unavailable", reason: LMS_VERIFICATION_BLOCKED_REASON }),
};

// The DO-facing port the handlers consume (StudentConnectionPorts) is
// declared beside the runtime object and resolved from USER_RUNTIME by
// runtimeStudentConnectionEnv, or injected directly in tests.

export interface StudentConnectionEnv extends BrowserAuthEnv {
  STUDENT_CONNECTION?: StudentConnectionPorts;
  LMS_VERIFY?: LmsVerificationPort;
  // One collection invocation through the collector binding. Resolves
  // ok only when the collector accepted and completed the dispatch;
  // every other answer carries the collector's own reason, verbatim.
  COLLECT_DISPATCH?: (tenantId: string, userId: string) => Promise<{ ok: true } | { ok: false; reason: string }>;
}

export interface StudentConnectionView {
  state: "unconnected" | "connected" | "failed" | "needs_user_action";
  loginId: string | null;
  credential: "sealed" | "absent";
  verification: { status: VerificationStatus; reason: string | null };
  collection: { status: CollectionStatus; reason: string | null };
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
      collection: { status: record.collectionStatus, reason: record.collectionReason },
      updatedAt: record.updatedAt,
    };
  }
  if (!state.sealed) return UNCONNECTED_VIEW;
  return {
    state: record.verificationStatus === "needs_user_action" ? "needs_user_action" : "connected",
    loginId: state.loginId, credential: "sealed",
    verification: { status: record.verificationStatus, reason: record.verificationReason },
    collection: { status: record.collectionStatus, reason: record.collectionReason },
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

async function issueSession(
  ports: StudentConnectionPorts, tenantId: string, userId: string, verified: boolean,
): Promise<string> {
  const token = newSessionToken();
  await ports.putSession(await sha256Hex(token), {
    tenantId, userId, enabledCapabilities: ["read-source"],
    ...(verified ? { studentMemoryVerified: true } : {}),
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
  const tenantId = STUDENT_TENANT_ID;
  const userId = material.loginId;
  try {
    await ports.sealCredential(tenantId, userId, material);
  } catch {
    // Sealing fails closed (no master key, or an envelope fault): no
    // record was written and no session exists, so the truthful answer
    // is the deployment-level unavailable, not a user-facing failure.
    return json({ status: "unavailable" }, 503);
  }
  let outcome: LmsVerificationOutcome;
  try {
    outcome = await (env.LMS_VERIFY ?? blockedLmsVerification).verify(tenantId, userId, material);
  } catch (error) {
    // A verifier that throws has not verified anything: record the
    // honest unavailable with its message rather than surfacing a bare
    // 500 that names no state at all.
    outcome = {
      status: "unavailable",
      reason: `login verification errored: ${error instanceof Error ? error.message : "unknown error"}`,
    };
  }
  if (outcome.status === "rejected") {
    await ports.recordVerification(tenantId, userId, "rejected", outcome.reason);
    await ports.revokeCredential(tenantId, userId);
    return json(connectionView(await ports.connectionStatus(tenantId, userId)));
  }
  await ports.recordVerification(
    tenantId, userId, outcome.status, outcome.status === "verified" ? null : outcome.reason);
  const token = await issueSession(ports, tenantId, userId, outcome.status === "verified");
  const view = connectionView(await ports.connectionStatus(tenantId, userId));
  return json(view, 200, { "set-cookie": sessionCookieValue(token) });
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
  if (!token || !env.APP_SESSIONS) return json(UNCONNECTED_VIEW);
  try {
    const session = await readAppSession(token, env.APP_SESSIONS);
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
    const state = await ports.connectionStatus(tenantId, userId);
    if (!state.sealed) return json(connectionView(state));
    const dispatch = env.COLLECT_DISPATCH;
    if (!dispatch) {
      await ports.recordCollection(tenantId, userId, "blocked", "the collector service binding is not configured on the gateway");
    } else {
      const result = await dispatch(tenantId, userId);
      if (result.ok) await ports.recordCollection(tenantId, userId, "committed", null);
      else await ports.recordCollection(tenantId, userId, "blocked", result.reason);
    }
    return json(connectionView(await ports.connectionStatus(tenantId, userId)));
  } catch {
    return json({ status: "unavailable" }, 503);
  }
}

// The collection dispatch over the COLLECTOR service binding (BE06's
// channel). The envelope names the fan-out action and the caller's
// scope only: the bound course target set a real round runs over is
// produced by the session-fetch adapter (BA12.1), so until that lands
// the collector's answer — today a worker_unavailable refusal, because
// its /actions surface has no audit store bound in production — is the
// measured blocker, and it is recorded verbatim rather than dressed up
// as a collection.
const COLLECTOR_ACTIONS_URL = "https://collector.internal/actions";

export function collectorCollectPort(collector: CollectorBindingLike) {
  return async (tenantId: string, userId: string): Promise<{ ok: true } | { ok: false; reason: string }> => {
    try {
      const response = await collector.fetch(new Request(COLLECTOR_ACTIONS_URL, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          requestId: `collect-${crypto.randomUUID()}`,
          tenantId, userId, actionId: "lms-watch.fanout", pluginId: "lms-watch",
          input: { tenantId, userId },
        }),
      }));
      const body: unknown = await response.json().catch(() => null);
      const fields = typeof body === "object" && body !== null ? body as Record<string, unknown> : {};
      if (response.ok && fields.ok === true) return { ok: true };
      const reason = typeof fields.reason === "string" && fields.reason
        ? fields.reason
        : typeof fields.code === "string" && fields.code
          ? fields.code
          : `collector answered ${response.status}`;
      return { ok: false, reason };
    } catch (error) {
      return { ok: false, reason: error instanceof Error ? error.message : "collector dispatch failed" };
    }
  };
}
