import { z } from "zod";
import { browserRefSchema, browserTaskSchema } from "../../../packages/contracts/src/browser.js";
import type { BrowserTask } from "../../../packages/contracts/src/browser.js";
import type { ActionRegistration, AuditPort } from "../../../packages/contracts/src/gateway.js";
import { verifyAppSession, type AppSessionEnv } from "./app-session.js";
import { dispatchAction } from "../../../packages/core/src/action-gateway.js";
import { hashValue } from "../../../packages/core/src/collection.js";

const requestSchema = z.strictObject({
  requestId: browserRefSchema, runId: browserRefSchema, taskId: browserRefSchema, sourcePlanRef: browserRefSchema,
});

// Private bindings only. The application identity store looks up the SHA-256 digest
// of its opaque cookie. The run store selects its partition from the verified principal.
export interface BrowserAuthEnv extends AppSessionEnv {
  BROWSER_TASKS?: { readTask(tenantId: string, userId: string, runId: string, taskId: string): Promise<unknown> };
  BROWSER_ADMISSION?: { admit(task: BrowserTask): Promise<void> };
  BROWSER_AUDIT?: AuditPort;
}

const now = () => new Date().toISOString();
const failure = (status: number, code: string) => Response.json({ ok: false, code }, { status });

export async function handleBrowserTask(request: Request, env: BrowserAuthEnv): Promise<Response> {
  const session = await verifyAppSession(request, env);
  if (typeof session === "number")
    return failure(session, session === 401 ? "unauthenticated" : session === 403 ? "permission_denied" : "browser_unavailable");
  const { BROWSER_TASKS, BROWSER_ADMISSION, BROWSER_AUDIT } = env;
  if (!BROWSER_TASKS || !BROWSER_ADMISSION || !BROWSER_AUDIT)
    return failure(503, "browser_unavailable");

  try {
    const { tenantId, userId, enabledCapabilities } = session;
    const body = requestSchema.safeParse(await request.json().catch(() => null));
    if (!body.success) return failure(400, "bad_request");
    const { requestId, runId, taskId, sourcePlanRef } = body.data;
    const stored = browserTaskSchema.safeParse(await BROWSER_TASKS.readTask(tenantId, userId, runId, taskId));
    const task = stored.success ? stored.data : null;
    const scoped = task !== null && task.tenantId === tenantId && task.userId === userId
      && task.parentRunId === runId && task.taskId === taskId && task.sourcePlanRef === sourcePlanRef;
    const action: ActionRegistration<unknown, { taskId: string }> = {
      id: "gateway.browser-task", capabilities: ["read-source"],
      manifest: { id: "gateway", version: "0.1.0", contractVersion: "1", inputs: ["BrowserTask"],
        outputs: ["BrowserTaskRef"], capabilities: ["read-source"], stages: {} },
      validateInput: (input): input is BrowserTask => scoped && input === task,
      inputTenant: () => tenantId, inputUser: () => userId,
      execute: async () => {
        // The gate calls execute only after checking scope and committing the audit row.
        await BROWSER_ADMISSION.admit(task!);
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
