import {
  OPERATIONS, OPERATION_SCOPES, type WorkspaceOperationStatus, type WorkspaceProofRecord,
  type WorkspaceProofRecordPort, type WorkspaceProofStatusResponse,
} from "../../../packages/contracts/src/workspace-proof-status.js";
import { readAppSession, sessionCookie } from "./browser-auth.js";
import { authorityBrowserEnv, type AuthorityBindings } from "./durable/authority-env.js";
import { authorityName, isAppTenant } from "./durable/authority-scope.js";

// GW06.2 read route: the signed-in owner's workspace proof status, per
// operation, derived only from what is recorded. Without a configured
// Google OAuth app (no WORKSPACE_PROOF port) every operation is
// "unavailable"; nothing here can produce "verified" without a real
// receipt recorded under the owner's current, active grant.
export interface StudentWorkspaceEnv extends AuthorityBindings {
  WORKSPACE_PROOF?: WorkspaceProofRecordPort;
  // GOOGLE_OAUTH_CLIENT_ID is a plain var; GOOGLE_OAUTH_CLIENT_SECRET is a
  // Worker secret. Only their presence is read here; the owner's secret
  // authority reads the values.
  GOOGLE_OAUTH_CLIENT_ID?: string;
  GOOGLE_OAUTH_CLIENT_SECRET?: string;
}

export const WORKSPACE_CALLBACK_PATH = "/api/student/workspace/oauth/callback";
const configured = (env: StudentWorkspaceEnv) => !!env.GOOGLE_OAUTH_CLIENT_ID && !!env.GOOGLE_OAUTH_CLIENT_SECRET;

async function ownerAuthority(env: StudentWorkspaceEnv, tenantId: string) {
  if (!env.USER_SECRET || !isAppTenant(tenantId)) return null;
  return env.USER_SECRET.get(env.USER_SECRET.idFromName(await authorityName("secret", tenantId)));
}

function proofPort(env: StudentWorkspaceEnv): WorkspaceProofRecordPort | undefined {
  if (env.WORKSPACE_PROOF) return env.WORKSPACE_PROOF;
  if (!configured(env) || !env.USER_SECRET) return undefined;
  return { async read(owner) {
    const authority = await ownerAuthority(env, owner.tenantId);
    if (!authority) throw new Error("workspace authority unavailable");
    return authority.workspaceRecord(owner.tenantId, owner.userId);
  } };
}

type Owner = { tenantId: string; userId: string };
class RefusedRecord extends Error {}

const headers = { "cache-control": "private, no-store" };
const reply = (request: Request, body: unknown, status = 200, extra: Record<string, string> = {}) =>
  request.method === "HEAD"
    ? new Response(null, { status, headers: { ...headers, "content-type": "application/json", ...extra } })
    : Response.json(body, { status, headers: { ...headers, ...extra } });

const unconfigured = (): WorkspaceOperationStatus[] => OPERATIONS.map(operation =>
  ({ operation, status: "unavailable", reason: "oauth_app_not_configured", recordedAt: null }));

// Pure derivation. Precedence: revoked > verified > synthetic > missing.
// A real receipt counts only when the connection is active, grants the
// operation's scope, and the receipt was recorded at or after the
// latest consent (a receipt from a withdrawn earlier grant is history).
export function deriveWorkspaceStatus(owner: Owner, record: WorkspaceProofRecord): WorkspaceOperationStatus[] {
  const connection = record.readback.connection;
  if (connection && (connection.tenantId !== owner.tenantId || connection.userId !== owner.userId))
    throw new RefusedRecord("workspace connection belongs to another owner");
  for (const receipt of record.receipts) {
    if (receipt.tenantId !== owner.tenantId || receipt.userId !== owner.userId)
      throw new RefusedRecord("workspace receipt belongs to another owner");
    if (!OPERATIONS.includes(receipt.operation) || (receipt.kind !== "real" && receipt.kind !== "synthetic")
      || !Number.isFinite(receipt.recordedAt)) throw new RefusedRecord("malformed workspace receipt");
  }
  const latest = (operation: string, kind: string, since = -Infinity) => record.receipts
    .filter(r => r.operation === operation && r.kind === kind && r.recordedAt >= since)
    .reduce<number | null>((at, r) => at === null || r.recordedAt > at ? r.recordedAt : at, null);
  return OPERATIONS.map((operation): WorkspaceOperationStatus => {
    if (connection?.status === "disabled") return { operation, status: "revoked", reason: "revoked", recordedAt: null };
    const granted = connection?.status === "active" && connection.grantedScopes.includes(OPERATION_SCOPES[operation]);
    const real = granted ? latest(operation, "real", connection.consentedAt) : null;
    if (real !== null) return { operation, status: "verified", reason: "receipt", recordedAt: real };
    const synthetic = latest(operation, "synthetic");
    if (synthetic !== null) return { operation, status: "synthetic", reason: "synthetic_run", recordedAt: synthetic };
    const reason = !connection ? "not_connected" : connection.status === "reauth_required" ? "reauth_required"
      : granted ? "no_receipt" : "scope_not_granted";
    return { operation, status: "missing", reason, recordedAt: null };
  });
}

async function handleStudentWorkspaceProof(request: Request, env: StudentWorkspaceEnv): Promise<Response> {
  if (request.method !== "GET" && request.method !== "HEAD")
    return reply(request, { status: "method_not_allowed" }, 405, { allow: "GET, HEAD" });
  const url = new URL(request.url);
  const origin = request.headers.get("origin"), site = request.headers.get("sec-fetch-site");
  if (url.protocol !== "https:" || (origin !== null && origin !== url.origin)
    || (site !== null && site !== "same-origin" && site !== "none")) return reply(request, { status: "forbidden" }, 403);
  // No owner selector is accepted: the owner is the session, never the URL.
  if (url.search || request.body !== null) return reply(request, { status: "bad_request" }, 400);
  const token = sessionCookie(request);
  if (!token) return reply(request, { status: "sign_in_required" }, 401);
  try {
    const sessions = authorityBrowserEnv(env).APP_SESSIONS;
    if (!sessions) return reply(request, { status: "unavailable" }, 503);
    const session = await readAppSession(token, sessions);
    if (!session) return reply(request, { status: "sign_in_required" }, 401);
    if (!session.enabledCapabilities.includes("read-source")) return reply(request, { status: "forbidden" }, 403);
    const owner = { tenantId: session.tenantId, userId: session.userId };
    const port = proofPort(env);
    const operations = port ? deriveWorkspaceStatus(owner, await port.read(owner)) : unconfigured();
    // Recheck: a sign-out or owner change during the read discloses nothing.
    const current = await readAppSession(token, sessions);
    if (!current) return reply(request, { status: "sign_in_required" }, 401);
    if (current.tenantId !== owner.tenantId || current.userId !== owner.userId
      || !current.enabledCapabilities.includes("read-source")) return reply(request, { status: "forbidden" }, 403);
    const body: WorkspaceProofStatusResponse = { status: "ok", operations };
    return reply(request, body);
  } catch {
    // A foreign or malformed record is refused like an unreachable store.
    return reply(request, { status: "unavailable" }, 503);
  }
}

// ---------- connect, callback, disconnect ----------
// Connect and the callback are top-level navigations, so they always end
// in a redirect: to Google, or back to the app with a result in the hash.
// The callback is a cross-site navigation from Google; the SameSite=Lax
// session cookie still arrives, and the consent's state, owner store and
// PKCE verifier are what bind the code to this owner.
type Navigation = "connected" | "denied" | "refused" | "failed" | "unavailable" | "sign_in_required" | "forbidden";
const navigate = (url: URL, location: string) => new Response(null, { status: 303,
  headers: { location: new URL(location, url).toString(), "cache-control": "no-store", "referrer-policy": "no-referrer" } });
const back = (url: URL, result: Navigation) => navigate(url, "/#workspace-" + result);

async function owner(request: Request, env: StudentWorkspaceEnv) {
  const token = sessionCookie(request), sessions = authorityBrowserEnv(env).APP_SESSIONS;
  if (!token) return null;
  if (!sessions) throw new Error("session authority unavailable");
  const session = await readAppSession(token, sessions);
  return session?.enabledCapabilities.includes("read-source") ? { tenantId: session.tenantId, userId: session.userId } : null;
}

async function handleConnect(request: Request, env: StudentWorkspaceEnv, url: URL): Promise<Response> {
  if (request.method !== "GET") return reply(request, { status: "method_not_allowed" }, 405, { allow: "GET" });
  const site = request.headers.get("sec-fetch-site");
  if (url.protocol !== "https:" || (site !== null && site !== "same-origin" && site !== "none")) return back(url, "forbidden");
  if (url.search) return back(url, "refused");
  try {
    const who = await owner(request, env);
    if (!who) return back(url, "sign_in_required");
    const authority = configured(env) ? await ownerAuthority(env, who.tenantId) : null;
    if (!authority) return back(url, "unavailable");
    const begun = await authority.workspaceBegin(who.tenantId, who.userId, url.origin + WORKSPACE_CALLBACK_PATH);
    return begun.status === "redirect" ? navigate(url, begun.authorizationUrl) : back(url, "unavailable");
  } catch { return back(url, "unavailable"); }
}

async function handleCallback(request: Request, env: StudentWorkspaceEnv, url: URL): Promise<Response> {
  if (request.method !== "GET") return reply(request, { status: "method_not_allowed" }, 405, { allow: "GET" });
  if (url.protocol !== "https:") return back(url, "forbidden");
  const state = url.searchParams.get("state"), code = url.searchParams.get("code"), error = url.searchParams.get("error");
  try {
    const who = await owner(request, env);
    if (!who) return back(url, "sign_in_required");
    if (error !== null) return back(url, error === "access_denied" ? "denied" : "failed");
    if (!state || !code) return back(url, "refused");
    const authority = configured(env) ? await ownerAuthority(env, who.tenantId) : null;
    if (!authority) return back(url, "unavailable");
    const done = await authority.workspaceComplete(who.tenantId, who.userId, url.origin + WORKSPACE_CALLBACK_PATH, state, code);
    return back(url, done.status);
  } catch { return back(url, "unavailable"); }
}

async function handleDisconnect(request: Request, env: StudentWorkspaceEnv, url: URL): Promise<Response> {
  if (request.method !== "POST") return reply(request, { status: "method_not_allowed" }, 405, { allow: "POST" });
  if (url.protocol !== "https:" || request.headers.get("origin") !== url.origin) return reply(request, { status: "forbidden" }, 403);
  try {
    const who = await owner(request, env);
    if (!who) return reply(request, { status: "sign_in_required" }, 401);
    // Revocation never depends on the OAuth client: without one it is local only.
    const authority = await ownerAuthority(env, who.tenantId);
    if (!authority) return reply(request, { status: "unavailable" }, 503);
    return reply(request, await authority.workspaceRevoke(who.tenantId, who.userId, url.origin + WORKSPACE_CALLBACK_PATH));
  } catch { return reply(request, { status: "unavailable" }, 503); }
}

export async function handleStudentWorkspace(request: Request, env: StudentWorkspaceEnv): Promise<Response> {
  const url = new URL(request.url);
  switch (url.pathname) {
    case "/api/student/workspace-proof": return handleStudentWorkspaceProof(request, env);
    case "/api/student/workspace/connect": return handleConnect(request, env, url);
    case WORKSPACE_CALLBACK_PATH: return handleCallback(request, env, url);
    case "/api/student/workspace/disconnect": return handleDisconnect(request, env, url);
    default: return reply(request, { worker: "gateway", status: "not_found" }, 404);
  }
}
