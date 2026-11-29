import type { ActionRegistration, AuditEntry, AuditPort, AuditRecord, AuthContext } from "../../../packages/contracts/src/gateway.js";
import type { PluginManifest } from "../../../packages/contracts/src/plugin.js";
import { dispatchAction } from "../../../packages/core/src/action-gateway.js";
import { handleBrowserTask } from "./browser-auth.js";
import type { BrowserAuthEnv } from "./browser-auth.js";
import { handleMemoryProposal, type MemoryBrokerEnv } from "./memory-broker.js";

// Gateway worker (README: 진입·라우팅, 공개 진입점, 인증 인계). Skeleton scope:
// the fetch surface exists and the wiring reaches the single action gateway
// (DESIGN §2.4) end to end. Only the legacy ping accepts identity in its envelope.
// The audit port here is an in-memory placeholder for this entrypoint only —
// the durable audit store is the vault SQLite adapter (Node runtime).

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

class MemoryAudit implements AuditPort {
  private readonly entries = new Map<string, AuditEntry>();
  async record(record: AuditRecord): Promise<AuditEntry | null> {
    const key = `${record.tenantId}\0${record.requestId}`;
    const stored = this.entries.get(key);
    if (stored) return stored;
    this.entries.set(key, { record, completion: null });
    return null;
  }
  async complete(tenantId: string, requestId: string, completion: AuditEntry["completion"]): Promise<void> {
    const entry = this.entries.get(`${tenantId}\0${requestId}`);
    if (entry && entry.completion === null && completion !== null) entry.completion = completion;
  }
}

const audit = new MemoryAudit();
const now = (): string => new Date().toISOString();

function json(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } });
}

interface ActionEnvelope { requestId: string; tenantId: string; userId: string; input: unknown }

function isEnvelope(body: unknown): body is ActionEnvelope {
  if (typeof body !== "object" || body === null) return false;
  const b = body as Record<string, unknown>;
  return typeof b.requestId === "string" && typeof b.tenantId === "string"
    && typeof b.userId === "string" && "input" in b;
}

export default {
  async fetch(request: Request, env: BrowserAuthEnv & MemoryBrokerEnv = {}): Promise<Response> {
    const url = new URL(request.url);
    if (request.method === "GET" && url.pathname === "/health")
      return json({ worker: "gateway", status: "ok" });
    if (request.method === "POST" && url.pathname === "/browser/tasks")
      return handleBrowserTask(request, env);
    if (request.method === "POST" && url.pathname === "/memory/proposals")
      return handleMemoryProposal(request, env);
    if (request.method === "POST" && url.pathname === "/actions") {
      let body: unknown;
      try { body = await request.json(); }
      catch { return json({ ok: false, code: "bad_request", reason: "body must be JSON" }, 400); }
      if (!isEnvelope(body))
        return json({ ok: false, code: "bad_request", reason: "envelope requires requestId, tenantId, userId, input" }, 400);
      // The gateway requires a non-empty capability set (core registry rule),
      // so the liveness action declares read-source and this entrypoint grants
      // exactly that. Real capability grants arrive with the auth hand-off unit;
      // they are never taken from request JSON beyond identity fields.
      const auth: AuthContext = { tenantId: body.tenantId, userId: body.userId, enabledCapabilities: ["read-source"] };
      // Input arrives as untyped JSON; the gateway's validateInput runs before
      // anything reads it, so the cast only satisfies the generic signature.
      const result = await dispatchAction(auth, {
        actionId: pingAction.id, pluginId: manifest.id, tenantId: body.tenantId,
        requestId: body.requestId, resourceRefs: [], input: body.input as PingInput,
      }, pingAction, audit, now);
      return json(result, result.ok ? 200 : 403);
    }
    return json({ worker: "gateway", status: "not_found" }, 404);
  },
};
