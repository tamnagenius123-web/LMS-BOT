import type { ActionRegistration, AuditPort, AuthContext } from "../../../packages/contracts/src/gateway.js";
import type { PluginManifest } from "../../../packages/contracts/src/plugin.js";
import { dispatchAction } from "../../../packages/core/src/action-gateway.js";
import { handleBrowserTask } from "./browser-auth.js";
import type { BrowserAuthEnv } from "./browser-auth.js";
import { handleStudentOverview, type GatewayEnv as StudentOverviewEnv } from "./student-overview.js";
import { runtimeBrowserEnv, type UserRuntimeNamespaceLike } from "./durable/user-runtime-do.js";

// Gateway worker (README: 진입·라우팅, 공개 진입점, 인증 인계). The fetch
// surface routes health, the browser-task hand-off and the single action
// gateway (DESIGN §2.4) end to end. Only the legacy ping accepts identity
// in its envelope. Ports come from the deployment bindings: the browser
// ports and the action audit resolve through the USER_RUNTIME state
// object (BA16) unless a caller injects ports directly, and /actions
// fails closed when no audit store is configured — an action that cannot
// be audited is never executed.

interface PingInput { tenantId: string }
interface PingOutput { worker: string; status: "ok" }

const manifest: PluginManifest = {
  id: "gateway", version: "0.1.0", contractVersion: "1",
  inputs: ["PingInput"], outputs: ["PingOutput"], capabilities: ["read-source"], stages: {},
};

// Built-in liveness action: proves the registration → gateway → audit path
// with the real contracts, without inventing product behavior.
const pingAction: ActionRegistration<PingInput, PingOutput> = {
  id: "gateway.ping", manifest, capabilities: ["read-source"],
  validateInput: (input: unknown): input is PingInput =>
    typeof input === "object" && input !== null
    && typeof (input as { tenantId?: unknown }).tenantId === "string",
  inputTenant: input => input.tenantId,
  execute: async () => ({ worker: "gateway", status: "ok" }),
};

// The gateway's deployment environment: the browser-auth ports, the
// USER_RUNTIME state-object namespace (DP01 declares the binding), and
// an optional direct audit port for non-browser action surfaces.
export interface GatewayEnv extends StudentOverviewEnv {
  USER_RUNTIME?: UserRuntimeNamespaceLike;
  AUDIT?: AuditPort;
}

// Explicitly injected ports win; otherwise the ports resolve from the
// USER_RUNTIME binding; otherwise the env passes through untouched and
// the handlers fail closed on the missing ports.
function resolveBrowserEnv(env: GatewayEnv): BrowserAuthEnv {
  if (env.APP_SESSIONS && env.BROWSER_TASKS && env.BROWSER_ADMISSION && env.BROWSER_AUDIT) return env;
  if (env.USER_RUNTIME) return runtimeBrowserEnv(env.USER_RUNTIME);
  return env;
}

// The overview's session port resolves exactly like the browser-task
// surface's (injected ports win, otherwise the USER_RUNTIME object).
// STUDENT_OVERVIEW is never resolved here: its production source is the
// collector's committed timetable read model, bound by the env-provider
// unit; until then the handler answers a verified session with an honest
// 503 instead of fixture data.
function resolveOverviewEnv(env: GatewayEnv): GatewayEnv {
  const sessions = resolveBrowserEnv(env).APP_SESSIONS;
  return sessions ? { ...env, APP_SESSIONS: sessions } : env;
}

const now = (): string => new Date().toISOString();

function json(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } });
}

interface ActionEnvelope {
  requestId: string; tenantId: string; userId: string; input: unknown;
  actionId?: string; pluginId?: string;
}

function isEnvelope(body: unknown): body is ActionEnvelope {
  if (typeof body !== "object" || body === null) return false;
  const b = body as Record<string, unknown>;
  return typeof b.requestId === "string" && typeof b.tenantId === "string"
    && typeof b.userId === "string" && "input" in b
    && (b.actionId === undefined || typeof b.actionId === "string")
    && (b.pluginId === undefined || typeof b.pluginId === "string");
}

// The gateway-local action registry. Ping is the only gateway-local
// action; domain actions live in their workers and are reached over the
// service bindings (DP01). An envelope without actionId keeps the
// legacy ping behavior.
const gatewayActions = new Map<string, ActionRegistration<PingInput, PingOutput>>([
  [pingAction.id, pingAction],
]);

export default {
  async fetch(request: Request, env: GatewayEnv = {}): Promise<Response> {
    const url = new URL(request.url);
    if (request.method === "GET" && url.pathname === "/health")
      return json({ worker: "gateway", status: "ok" });
    if (request.method === "GET" && url.pathname === "/api/student/overview")
      return handleStudentOverview(request, resolveOverviewEnv(env));
    if (request.method === "POST" && url.pathname === "/browser/tasks")
      return handleBrowserTask(request, resolveBrowserEnv(env));
    if (request.method === "POST" && url.pathname === "/actions") {
      let body: unknown;
      try { body = await request.json(); }
      catch { return json({ ok: false, code: "bad_request", reason: "body must be JSON" }, 400); }
      if (!isEnvelope(body))
        return json({ ok: false, code: "bad_request", reason: "envelope requires requestId, tenantId, userId, input" }, 400);
      const audit = env.AUDIT ?? resolveBrowserEnv(env).BROWSER_AUDIT;
      if (!audit)
        return json({ ok: false, code: "action_unavailable", reason: "the gateway audit store is not configured" }, 503);
      const action = body.actionId ? gatewayActions.get(body.actionId) : pingAction;
      if (!action)
        return json({ ok: false, code: "unknown_action", reason: `no action registered as ${body.actionId}` }, 404);
      // The gateway requires a non-empty capability set (core registry rule),
      // so the liveness action declares read-source and this entrypoint grants
      // exactly that. Real capability grants arrive with the auth hand-off unit;
      // they are never taken from request JSON beyond identity fields.
      const auth: AuthContext = { tenantId: body.tenantId, userId: body.userId, enabledCapabilities: ["read-source"] };
      // Input arrives as untyped JSON; the gateway's validateInput runs before
      // anything reads it, so the cast only satisfies the generic signature.
      const result = await dispatchAction(auth, {
        actionId: action.id, pluginId: body.pluginId ?? manifest.id, tenantId: body.tenantId,
        requestId: body.requestId, resourceRefs: [], input: body.input as PingInput,
      }, action, audit, now);
      return json(result, result.ok ? 200 : 403);
    }
    return json({ worker: "gateway", status: "not_found" }, 404);
  },
};
