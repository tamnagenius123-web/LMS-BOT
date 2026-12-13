import { decidedEvent, type CalendarDecisionHead } from "../../../packages/core/src/calendar-decided.js";
import { browserRefSchema } from "../../../packages/contracts/src/browser.js";
import { hashValue } from "../../../packages/core/src/collection.js";
import {
  OPERATIONS, OPERATION_SCOPES, type WorkspaceOperationStatus, type WorkspaceProofReceipt, type WorkspaceProofRecord,
  type WorkspaceProofRecordPort, type WorkspaceProofStatusResponse,
} from "../../../packages/contracts/src/workspace-proof-status.js";
import { readAppSession, sessionCookie } from "./browser-auth.js";
import { authorityBrowserEnv, type AuthorityBindings } from "./durable/authority-env.js";
import { authorityName, isAppTenant } from "./durable/authority-scope.js";
import type { WorkspaceAttempt, WorkspaceDraftRequest } from "./durable/workspace-authority.js";
import type { CalendarEventData } from "../../../packages/contracts/src/digest.js";
import type { CalendarEventDisplay } from "../../../packages/contracts/src/workspace-calendar.js";
import { AuthorityChanged } from "../../../packages/core/src/action-gateway.js";
import type { ReportDeckSpec } from "../../../packages/core/src/slide-deck.js";
import type { CompiledTokens } from "../../../packages/core/src/slide-design.js";
import { assertNoSilentDrop, planSlidesExport, type SlidesExportPlan } from "../../../packages/core/src/slides-export-plan.js";
import filedTokens from "../../../docs/design/sk03-design/tokens.json" with { type: "json" };

// The owner's collected calendar (student-calendar.ts StudentCalendar.page).
export interface WorkspaceCalendarSource {
  page(owner: Owner, cursor: string | undefined, authorize: () => Promise<void>):
    Promise<{ events: readonly (CalendarEventData & Partial<CalendarDecisionHead>)[]; cursor: string | null }>;
  /** U86: the course's display name and the item's title for an exported event, from the owner's own stored sources. */
  describe?(owner: Owner, event: CalendarEventData, authorize: () => Promise<void>): Promise<CalendarEventDisplay>;
}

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
  ({ operation, status: "unavailable", reason: "oauth_app_not_configured", recordedAt: null, remoteId: null }));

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
      || !Number.isFinite(receipt.recordedAt) || typeof receipt.remoteId !== "string" || !receipt.remoteId) throw new RefusedRecord("malformed workspace receipt");
  }
  const latest = (operation: string, kind: string, since = -Infinity) => record.receipts
    .filter(r => r.operation === operation && r.kind === kind && r.recordedAt >= since)
    .reduce<WorkspaceProofReceipt | null>((best, r) => best === null || r.recordedAt > best.recordedAt ? r : best, null);
  const none = { recordedAt: null, remoteId: null };
  return OPERATIONS.map((operation): WorkspaceOperationStatus => {
    if (connection?.status === "disabled") return { operation, status: "revoked", reason: "revoked", ...none };
    const granted = connection?.status === "active" && connection.grantedScopes.includes(OPERATION_SCOPES[operation]);
    const real = granted ? latest(operation, "real", connection.consentedAt) : null;
    if (real !== null) return { operation, status: "verified", reason: "receipt", recordedAt: real.recordedAt, remoteId: real.remoteId };
    const synthetic = latest(operation, "synthetic");
    if (synthetic !== null) return { operation, status: "synthetic", reason: "synthetic_run", recordedAt: synthetic.recordedAt, remoteId: synthetic.remoteId };
    const reason = !connection ? "not_connected" : connection.status === "reauth_required" ? "reauth_required"
      : granted ? "no_receipt" : "scope_not_granted";
    return { operation, status: "missing", reason, ...none };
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
const back = (url: URL, result: Navigation) => navigate(url, "/#settings/workspace-" + result);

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

// ---------- proof operations (JSON, same-origin POST) ----------
const ID = /^[A-Za-z0-9_-]{1,128}$/;
const isRecord = (v: unknown): v is Record<string, unknown> => typeof v === "object" && v !== null && !Array.isArray(v);
const exactKeys = (v: Record<string, unknown>, keys: string[]) => Object.keys(v).every(k => keys.includes(k));

const HEX64 = /^[0-9a-f]{64}$/;
function driveRequest(body: unknown): { revisionId: string; folderId: string } | null {
  return isRecord(body) && exactKeys(body, ["revisionId", "folderId"]) && typeof body.revisionId === "string" && HEX64.test(body.revisionId)
    && typeof body.folderId === "string" && ID.test(body.folderId) ? { revisionId: body.revisionId, folderId: body.folderId } : null;
}
const REQUEST_KEY = /^[A-Za-z0-9-]{16,64}$/;

// U80: one attempt's identity, the same fields its write sent (request key / recording+folder / event key).
function attemptRequest(body: unknown): WorkspaceAttempt | null {
  if (!isRecord(body)) return null;
  const { operation, ...rest } = body;
  if (operation === "professorDraft") return exactKeys(rest, ["requestKey"]) && typeof rest.requestKey === "string"
    && REQUEST_KEY.test(rest.requestKey) ? { operation, requestKey: rest.requestKey } : null;
  if (operation === "driveUpload") { const drive = driveRequest(rest); return drive && Object.keys(rest).length === 2 ? { operation, ...drive } : null; }
  if (operation === "calendarCreate") { const eventKey = eventRequest(rest); return eventKey ? { operation, eventKey } : null; }
  return null;
}

async function handleAttempt(request: Request, env: StudentWorkspaceEnv, url: URL): Promise<Response> {
  const read = await jsonPost(request, url, 4 * 1024);
  if (read instanceof Response) return read;
  const attempt = attemptRequest(read.body);
  if (!attempt) return reply(request, { status: "bad_request" }, 400);
  try {
    const who = await owner(request, env);
    if (!who) return reply(request, { status: "sign_in_required" }, 401);
    const authority = configured(env) ? await ownerAuthority(env, who.tenantId) : null;
    if (!authority) return reply(request, { status: "unavailable", reason: "oauth_app_not_configured" }, 503);
    return reply(request, { status: "ok", remoteId: await authority.workspaceAttempt(who.tenantId, who.userId, attempt) });
  } catch { return reply(request, { status: "unavailable" }, 503); }
}

function eventRequest(body: unknown): string | null {
  return isRecord(body) && exactKeys(body, ["eventKey"]) && typeof body.eventKey === "string"
    && body.eventKey.length >= 1 && body.eventKey.length <= 512 ? body.eventKey : null;
}
// The event is read from the owner's own collected calendar, never taken
// from the request; at most 20 pages are scanned for its key.
async function findEvent(calendar: WorkspaceCalendarSource, who: Owner, eventKey: string, authorize: () => Promise<void>) {
  let cursor: string | undefined;
  for (let pages = 0; pages < 20; pages++) {
    const page = await calendar.page(who, cursor, authorize);
    const found = page.events.find(event => event.eventKey === eventKey);
    // U82: the student's decision rides with the event the page serves: 내가 확정 exports their date, dismissed is not found
    if (found) return decidedEvent(found, found.decision === undefined ? null : { decision: found.decision, decisionStale: found.decisionStale });
    if (!page.cursor) return null;
    cursor = page.cursor;
  }
  return null;
}

function threadRequest(body: unknown): string | null {
  return isRecord(body) && exactKeys(body, ["threadId"]) && typeof body.threadId === "string" && ID.test(body.threadId) ? body.threadId : null;
}

function draftRequest(body: unknown): WorkspaceDraftRequest | null {
  if (!isRecord(body) || !exactKeys(body, ["to", "subject", "body", "threadId", "citedSources", "requestKey"])) return null;
  const { to, subject, body: text, threadId, citedSources, requestKey } = body;
  // U67: one key per draft request; a retry with the same key gets the first draft back.
  if (typeof requestKey !== "string" || !REQUEST_KEY.test(requestKey)) return null;
  if (!Array.isArray(to) || to.length < 1 || to.length > 10 || !to.every(a => typeof a === "string" && a.length <= 254)) return null;
  if (typeof subject !== "string" || subject.length > 998 || /[\r\n]/.test(subject)) return null;
  if (typeof text !== "string" || text.length > 20_000 || typeof threadId !== "string" || !ID.test(threadId)) return null;
  // A draft must cite at least one message the owner read; the authority checks each one.
  if (!Array.isArray(citedSources) || citedSources.length < 1 || citedSources.length > 20 || !citedSources.every(c =>
    isRecord(c) && exactKeys(c, ["messageId", "sourceHash"]) && typeof c.messageId === "string" && ID.test(c.messageId)
    && typeof c.sourceHash === "string" && /^[A-Za-z0-9:_-]{1,200}$/.test(c.sourceHash))) return null;
  return { to: to as string[], subject, body: text, threadId, requestKey,
    citedSources: (citedSources as { messageId: string; sourceHash: string }[]).map(c => ({ messageId: c.messageId, sourceHash: c.sourceHash })) };
}

// Same-origin JSON POST, at most `limit` characters (64 Ki by default); anything else is answered before the owner is
// even looked up. `tooLarge` names the refusal for a body past the limit.
async function jsonPost(request: Request, url: URL, limit = 64 * 1024, tooLarge?: string): Promise<Response | { body: unknown }> {
  if (request.method !== "POST") return reply(request, { status: "method_not_allowed" }, 405, { allow: "POST" });
  if (url.protocol !== "https:" || request.headers.get("origin") !== url.origin || url.search) return reply(request, { status: "forbidden" }, 403);
  if (request.headers.get("content-type")?.split(";")[0]?.trim().toLowerCase() !== "application/json")
    return reply(request, { status: "bad_request" }, 415);
  try {
    const text = await request.text();
    if (text.length > limit) return reply(request, tooLarge ? { status: "bad_request", reason: tooLarge } : { status: "bad_request" }, 413);
    return { body: JSON.parse(text) };
  } catch { return reply(request, { status: "bad_request" }, 400); }
}

type ProofKind = "gmail-read" | "professor-draft" | "drive-upload" | "calendar-event";
async function handleProof(request: Request, env: StudentWorkspaceEnv, url: URL, kind: ProofKind,
  calendar?: () => WorkspaceCalendarSource | undefined): Promise<Response> {
  const read = await jsonPost(request, url);
  if (read instanceof Response) return read;
  const body = read.body;
  const thread = kind === "gmail-read" ? threadRequest(body) : null, draft = kind === "professor-draft" ? draftRequest(body) : null;
  const drive = kind === "drive-upload" ? driveRequest(body) : null, eventKey = kind === "calendar-event" ? eventRequest(body) : null;
  if (!thread && !draft && !drive && !eventKey) return reply(request, { status: "bad_request" }, 400);
  try {
    const who = await owner(request, env);
    if (!who) return reply(request, { status: "sign_in_required" }, 401);
    const authority = configured(env) ? await ownerAuthority(env, who.tenantId) : null;
    if (!authority) return reply(request, { status: "unavailable", reason: "oauth_app_not_configured" }, 503);
    const redirectUri = url.origin + WORKSPACE_CALLBACK_PATH;
    let result;
    if (thread) result = await authority.workspaceReadThread(who.tenantId, who.userId, redirectUri, thread);
    else if (draft) result = await authority.workspaceCreateDraft(who.tenantId, who.userId, redirectUri, draft);
    else if (drive) result = await authority.workspaceUploadRecording(who.tenantId, who.userId, redirectUri, drive.revisionId, drive.folderId);
    else {
      const source = calendar?.();
      if (!source) return reply(request, { status: "unavailable", reason: "calendar_unavailable" }, 503);
      const authorize = async () => {
        const current = await owner(request, env);
        if (current?.tenantId !== who.tenantId || current.userId !== who.userId) throw new AuthorityChanged();
      };
      const event = await findEvent(source, who, eventKey!, authorize);
      if (!event) return reply(request, { status: "not_found" }, 404);
      // U127: the assignment's LMS due date now names another day; the confirmed date is not written until the student looks again.
      if (event.lmsDue) return reply(request, { status: "refused", reason: "lms_due_changed", lmsDue: event.lmsDue }, 409);
      const display = await source.describe?.(who, event, authorize);
      result = await authority.workspaceCreateEvent(who.tenantId, who.userId, redirectUri, display ? { ...event, display } : event);
    }
    switch (result.status) {
      case "ok": return reply(request, { status: "ok", ...result.value });
      case "refused": return reply(request, result, 409);
      case "failed": return reply(request, result, 502);
      default: return reply(request, { status: "unavailable", reason: "oauth_app_not_configured" }, 503);
    }
  } catch { return reply(request, { status: "unavailable" }, 503); }
}

// ---------- SK03.7 Google Slides export of an SK03 deck ----------
// The deck is planned here against the filed, hash-pinned tokens (tokens.json is DESIGN.md's compiled output). A deck
// that does not validate, does not match the profile, or would drop an element without a recorded loss is refused
// before any Google call; the owner's authority then leases Drive first, so no Drive grant means no Slides call.
const SLIDES_TOKENS: CompiledTokens = filedTokens;
// U102: an export names its attempt (one per student intent); a repeat of the same attempt returns what it made.
function slidesPlan(body: unknown): { plan: SlidesExportPlan; attemptKey: string } | null {
  if (!isRecord(body) || !exactKeys(body, ["deck", "attemptKey"]) || !isRecord(body.deck)
    || !browserRefSchema.safeParse(body.attemptKey).success) return null;
  try {
    const deck = body.deck as unknown as ReportDeckSpec, plan = planSlidesExport(deck, SLIDES_TOKENS);
    assertNoSilentDrop(deck, plan);
    return { plan, attemptKey: body.attemptKey as string };
  } catch { return null; }
}

// A large study page outlines to roughly 155 KB of deck JSON (SK03.14's measure for 20 units × 12 bullets); 1 Mi leaves
// room for larger pages while bounding the plan. A bigger deck is refused by name, never cut short.
const SLIDES_EXPORT_MAX = 1024 * 1024;
async function handleSlidesExport(request: Request, env: StudentWorkspaceEnv, url: URL): Promise<Response> {
  const read = await jsonPost(request, url, SLIDES_EXPORT_MAX, "deck_too_large");
  if (read instanceof Response) return read;
  const parsed = slidesPlan(read.body);
  if (!parsed) return reply(request, { status: "bad_request", reason: "deck_invalid" }, 400);
  try {
    const who = await owner(request, env);
    if (!who) return reply(request, { status: "sign_in_required" }, 401);
    const authority = configured(env) ? await ownerAuthority(env, who.tenantId) : null;
    if (!authority) return reply(request, { status: "unavailable", reason: "oauth_app_not_configured" }, 503);
    const result = await authority.workspaceExportSlides(who.tenantId, who.userId, url.origin + WORKSPACE_CALLBACK_PATH, parsed.plan,
      { key: parsed.attemptKey, hash: await hashValue(["slides-export", parsed.plan]) });
    switch (result.status) {
      case "ok": return reply(request, { status: "ok", ...result.value });
      case "refused": return reply(request, result, 409);
      case "failed": return reply(request, result, 502);
      default: return reply(request, { status: "unavailable", reason: "oauth_app_not_configured" }, 503);
    }
  } catch { return reply(request, { status: "unavailable" }, 503); }
}

// ---------- pickers (GW06.2): the minimum needed to choose an operation's input ----------
// GET lists (threads · folders · recordings); POST /pick/folders creates the app's own folder (idempotent by name).
// Every answer is private and no-store; nothing is cached between requests.
async function handlePick(request: Request, env: StudentWorkspaceEnv, url: URL, kind: "threads" | "folders" | "recordings"): Promise<Response> {
  const create = request.method === "POST" && kind === "folders";
  if (request.method !== "GET" && !create) return reply(request, { status: "method_not_allowed" }, 405, { allow: kind === "folders" ? "GET, POST" : "GET" });
  const origin = request.headers.get("origin"), site = request.headers.get("sec-fetch-site");
  if (url.protocol !== "https:" || url.search || (create ? origin !== url.origin
    : (origin !== null && origin !== url.origin) || (site !== null && site !== "same-origin" && site !== "none")))
    return reply(request, { status: "forbidden" }, 403);
  try {
    const who = await owner(request, env);
    if (!who) return reply(request, { status: "sign_in_required" }, 401);
    const authority = kind === "recordings" || configured(env) ? await ownerAuthority(env, who.tenantId) : null;
    if (!authority) return reply(request, { status: "unavailable", reason: "oauth_app_not_configured" }, 503);
    const result = await authority.workspacePick(who.tenantId, who.userId, url.origin + WORKSPACE_CALLBACK_PATH,
      { kind: create ? "create-folder" : kind });
    switch (result.status) {
      case "ok": { const { kind: _kind, ...value } = result.value; return reply(request, { status: "ok", ...value }); }
      case "refused": return reply(request, result, 409);
      case "failed": return reply(request, result, 502);
      default: return reply(request, { status: "unavailable" }, 503);
    }
  } catch { return reply(request, { status: "unavailable" }, 503); }
}

export async function handleStudentWorkspace(request: Request, env: StudentWorkspaceEnv,
  calendar?: () => WorkspaceCalendarSource | undefined): Promise<Response> {
  const url = new URL(request.url);
  switch (url.pathname) {
    case "/api/student/workspace-proof": return handleStudentWorkspaceProof(request, env);
    case "/api/student/workspace/connect": return handleConnect(request, env, url);
    case WORKSPACE_CALLBACK_PATH: return handleCallback(request, env, url);
    case "/api/student/workspace/disconnect": return handleDisconnect(request, env, url);
    case "/api/student/workspace/attempt": return handleAttempt(request, env, url);
    case "/api/student/workspace/proof/gmail-read": return handleProof(request, env, url, "gmail-read");
    case "/api/student/workspace/proof/professor-draft": return handleProof(request, env, url, "professor-draft");
    case "/api/student/workspace/proof/drive-upload": return handleProof(request, env, url, "drive-upload");
    case "/api/student/workspace/proof/calendar-event": return handleProof(request, env, url, "calendar-event", calendar);
    case "/api/student/workspace/pick/threads": return handlePick(request, env, url, "threads");
    case "/api/student/workspace/pick/folders": return handlePick(request, env, url, "folders");
    case "/api/student/workspace/pick/recordings": return handlePick(request, env, url, "recordings");
    case "/api/student/workspace/slides-export": return handleSlidesExport(request, env, url);
    default: return reply(request, { worker: "gateway", status: "not_found" }, 404);
  }
}
