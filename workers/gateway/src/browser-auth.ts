import { z } from "zod";
import { browserRefSchema, browserTaskSchema } from "../../../packages/contracts/src/browser.js";
import type { BrowserTask } from "../../../packages/contracts/src/browser.js";
import type { ActionRegistration, AuditPort } from "../../../packages/contracts/src/gateway.js";
import { CAPABILITIES } from "../../../packages/contracts/src/plugin.js";
import { AuthorityChanged, dispatchAction } from "../../../packages/core/src/action-gateway.js";
import { hashValue } from "../../../packages/core/src/collection.js";

const requestSchema = z.strictObject({
  requestId: browserRefSchema, runId: browserRefSchema, taskId: browserRefSchema, sourcePlanRef: browserRefSchema,
});
const sessionSchema = z.object({
  tenantId: browserRefSchema, userId: browserRefSchema, enabledCapabilities: z.array(z.enum(CAPABILITIES)),
  expiresAt: z.iso.datetime({ offset: true }), revokedAt: z.null(),
  studentMemoryVerified: z.literal(true).optional(),
});

// Private bindings only. The application identity store looks up the SHA-256 digest
// of its opaque cookie. The run store selects its partition from the verified principal.
export interface QueueAuthority { sessionDigest: string; auditId: string }
export const browserTaskActionId = "gateway.browser-task";

export interface BrowserAuthEnv {
  APP_SESSIONS?: { readSession(digest: string, tenantHint?: string): Promise<unknown> };
  BROWSER_TASKS?: { readTask(tenantId: string, userId: string, runId: string, taskId: string): Promise<unknown> };
  BROWSER_ADMISSION?: { admitCurrent(task: BrowserTask, authority: QueueAuthority): Promise<boolean> };
  BROWSER_AUDIT?: AuditPort;
}

export function sessionCookie(request: Request): string | null {
  const prefix = "__Host-lms-session=";
  const entries = (request.headers.get("cookie") ?? "").split(";").map(part => part.trim())
    .filter(part => part.startsWith(prefix));
  if (entries.length !== 1) return null;
  const token = entries[0]!.slice(prefix.length);
  return /^[A-Za-z0-9_-]{32,128}$/.test(token) ? token : null;
}

export function sessionTenant(token: string): string | undefined {
  return /^[a-f0-9]{32}_[a-f0-9]{64}$/.test(token) ? "app:" + token.slice(0, 32) : undefined;
}

export async function sessionDigest(token: string): Promise<string> {
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(token));
  return Array.from(new Uint8Array(digest), byte => byte.toString(16).padStart(2, "0")).join("");
}

export function currentAppSession(raw: unknown) {
  const session = sessionSchema.safeParse(raw);
  if (!session.success || Date.parse(session.data.expiresAt) <= Date.now()) return null;
  // Legacy school-ID cookies issued without verification never established ownership.
  if (session.data.tenantId === "ssu" && session.data.studentMemoryVerified !== true) return null;
  return session.data;
}

export async function readAppSession(token: string, sessions: NonNullable<BrowserAuthEnv["APP_SESSIONS"]>) {
  return currentAppSession(await sessions.readSession(await sessionDigest(token), sessionTenant(token)));
}

const now = () => new Date().toISOString();
const failure = (status: number, code: string) => Response.json({ ok: false, code }, { status });

export async function handleBrowserTask(request: Request, env: BrowserAuthEnv): Promise<Response> {
  const url = new URL(request.url);
  if (url.protocol !== "https:" || request.headers.get("origin") !== url.origin)
    return failure(403, "permission_denied");
  const token = sessionCookie(request);
  if (!token) return failure(401, "unauthenticated");
  const { APP_SESSIONS, BROWSER_TASKS, BROWSER_ADMISSION, BROWSER_AUDIT } = env;
  if (!APP_SESSIONS || !BROWSER_TASKS || !BROWSER_ADMISSION || !BROWSER_AUDIT)
    return failure(503, "browser_unavailable");

  try {
    const digest = await sessionDigest(token);
    const session = currentAppSession(await APP_SESSIONS.readSession(digest, sessionTenant(token)));
    if (!session) return failure(401, "unauthenticated");
    const { tenantId, userId, enabledCapabilities } = session;
    const body = requestSchema.safeParse(await request.json().catch(() => null));
    if (!body.success) return failure(400, "bad_request");
    const { requestId, runId, taskId, sourcePlanRef } = body.data;
    const stored = browserTaskSchema.safeParse(await BROWSER_TASKS.readTask(tenantId, userId, runId, taskId));
    const task = stored.success ? stored.data : null;
    const scoped = task !== null && task.tenantId === tenantId && task.userId === userId
      && task.parentRunId === runId && task.taskId === taskId && task.sourcePlanRef === sourcePlanRef;
    const action: ActionRegistration<unknown, { taskId: string }> = {
      id: browserTaskActionId, capabilities: ["read-source"],
      manifest: { id: "gateway", version: "0.1.0", contractVersion: "1", inputs: ["BrowserTask"],
        outputs: ["BrowserTaskRef"], capabilities: ["read-source"], stages: {} },
      validateInput: (input): input is BrowserTask => scoped && input === task,
      inputTenant: () => tenantId, inputUser: () => userId,
      execute: async () => {
        // The gate calls execute only after checking scope and committing the audit row.
        if (await BROWSER_ADMISSION.admitCurrent(task!, { sessionDigest: digest, auditId }) !== true) throw new AuthorityChanged();
        return { taskId };
      },
    };
    // A later denial must not be hidden by an earlier admission with the same id.
    // Repeated identical refusals reuse their own audit row.
    const auditId = scoped && enabledCapabilities.includes("read-source") ? "browser:request:" + requestId
      : "browser:denied:" + await hashValue([userId, requestId, runId, taskId, sourcePlanRef, scoped]);
    const result = await dispatchAction({ tenantId, userId, enabledCapabilities }, {
      actionId: action.id, pluginId: action.manifest.id, tenantId, resourceRefs: [],
      requestId: auditId,
      input: scoped ? task : { runId, taskId, sourcePlanRef },
    }, action, BROWSER_AUDIT, now);
    const status = result.ok ? 200 : result.code === "permission_denied" ? 403
      : result.code === "request_conflict" ? 409 : 503;
    return Response.json(result, { status });
  } catch {
    return failure(503, "browser_unavailable");
  }
}
