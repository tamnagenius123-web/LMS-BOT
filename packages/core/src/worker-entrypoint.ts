import type { ArtifactRef } from "../../contracts/src/artifacts.js";
import type { ActionRegistration, ActionRequest, AuditPort, AuthContext } from "../../contracts/src/gateway.js";
import type { Capability } from "../../contracts/src/plugin.js";
import { ObjectAudit } from "../../vault/src/object-audit.js";
import type { ObjectStorePort } from "../../vault/src/object-store.js";
import { r2ObjectStore, type R2BucketLike } from "../../vault/src/r2-object-store.js";
import { domainD1Audit, type DomainD1 } from "../../vault/src/domain-d1.js";
import { SqliteAudit } from "../../vault/src/sql-audit.js";
import type { SqlPort } from "../../vault/src/sql.js";
import { dispatchAction } from "./action-gateway.js";

// The env ports every domain worker entrypoint understands. A directly
// injected AUDIT wins; otherwise the audit is the vault SqliteAudit over
// SQL; with neither, /actions fails closed. Worker-specific ports live
// in each worker's composition module.
export interface WorkerEnvPorts {
  AUDIT?: AuditPort;
  SQL?: SqlPort;
}

export interface DomainWorkerPorts extends WorkerEnvPorts {
  OBJECTS?: ObjectStorePort;
  VAULT?: R2BucketLike;
  DOMAIN_DB?: DomainD1;
}

// This resolver is called only by the named domain service entrypoints.
export function resolveDomainPorts<T extends DomainWorkerPorts>(env: T): T {
  const objects = env.OBJECTS ?? (env.VAULT && r2ObjectStore(env.VAULT));
  if (env.AUDIT || env.SQL) return { ...env, OBJECTS: objects };
  const audit = env.DOMAIN_DB ? domainD1Audit(env.DOMAIN_DB)
    : env.VAULT && objects ? new ObjectAudit(objects) : undefined;
  return { ...env, OBJECTS: objects, AUDIT: audit };
}

export function healthOnlyHttp(worker: string) {
  return {
    async fetch(request: Request, _env?: unknown): Promise<Response> {
      const healthy = request.method === "GET" && new URL(request.url).pathname === "/health";
      return Response.json({ worker, status: healthy ? "ok" : "not_found" }, {
        status: healthy ? 200 : 404, headers: { "cache-control": "private, no-store" },
      });
    },
  };
}

export interface WorkerEntrypointConfig<Env extends WorkerEnvPorts> {
  worker: string;
  // Builds the worker's action registry from the bound ports, or null
  // when the ports the composition needs are not bound.
  compose: (env: Env, envelope: ActionEnvelope) => ReadonlyMap<string, ActionRegistration<unknown, unknown>> | null;
}

interface ActionEnvelope {
  requestId: string;
  tenantId: string;
  userId: string;
  actionId: string;
  pluginId?: string;
  resourceRefs?: readonly ArtifactRef[];
  input: unknown;
  authority?: unknown;
}

function isEnvelope(body: unknown): body is ActionEnvelope {
  if (typeof body !== "object" || body === null) return false;
  const b = body as Record<string, unknown>;
  return typeof b.requestId === "string" && typeof b.tenantId === "string"
    && typeof b.userId === "string" && typeof b.actionId === "string" && "input" in b;
}

const now = (): string => new Date().toISOString();

function json(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } });
}

// The shared domain-worker entrypoint: /health plus POST /actions
// resolved from the composition registry and dispatched through the
// single action gateway. Requests reach a domain worker over the
// trusted service-binding channel, so identity comes from the envelope
// (as on the gateway's own /actions) and the entrypoint grants exactly
// the union of its registered actions' declared capabilities; tenant,
// user, capability and input checks still run inside dispatchAction,
// and every dispatch is audited before it executes.
export function createWorkerFetch<Env extends WorkerEnvPorts>(
  config: WorkerEntrypointConfig<Env>,
): (request: Request, env?: Env) => Promise<Response> {
  return async (request: Request, env: Env = {} as Env): Promise<Response> => {
    const url = new URL(request.url);
    if (request.method === "GET" && url.pathname === "/health")
      return json({ worker: config.worker, status: "ok" });
    if (request.method !== "POST" || url.pathname !== "/actions")
      return json({ worker: config.worker, status: "not_found" }, 404);
    let body: unknown;
    try { body = await request.json(); }
    catch { return json({ ok: false, code: "bad_request", reason: "body must be JSON" }, 400); }
    if (!isEnvelope(body))
      return json({ ok: false, code: "bad_request", reason: "envelope requires requestId, tenantId, userId, actionId, input" }, 400);
    const actions = config.compose(env, body);
    const audit = env.AUDIT ?? (env.SQL ? new SqliteAudit(env.SQL) : undefined);
    if (!actions || !audit)
      return json({ ok: false, code: "worker_unavailable", reason: `${config.worker} composition ports are not bound` }, 503);
    const action = actions.get(body.actionId);
    if (!action)
      return json({ ok: false, code: "unknown_action", reason: `no action registered as ${body.actionId}` }, 404);
    const capabilities: Capability[] = [...new Set([...actions.values()].flatMap((a) => a.manifest.capabilities))];
    const auth: AuthContext = { tenantId: body.tenantId, userId: body.userId, enabledCapabilities: capabilities };
    const actionRequest: ActionRequest<unknown> = {
      actionId: action.id,
      pluginId: body.pluginId ?? action.manifest.id,
      tenantId: body.tenantId,
      requestId: body.requestId,
      resourceRefs: body.resourceRefs ?? [],
      input: body.input,
    };
    const result = await dispatchAction(auth, actionRequest, action, audit, now);
    return json(result, result.ok ? 200 : 403);
  };
}
