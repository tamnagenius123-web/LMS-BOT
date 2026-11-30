import { z } from "zod";
import { browserRefSchema } from "../../../packages/contracts/src/browser.js";
import { dispatchAction } from "../../../packages/core/src/action-gateway.js";
import { readAppSession, sessionCookie } from "./browser-auth.js";
import type { MemoryBrokerEnv } from "./memory-broker.js";
import { mayAccessStudentMemory, mayManageOwnStudentMemory } from "./student-connection.js";

const inputSchema = z.strictObject({ requestId: browserRefSchema, after: browserRefSchema.optional() });
const reply = (body: unknown, status: number) => Response.json(body, { status, headers: { "cache-control": "private, no-store" } });

export async function handleMemoryReview(request: Request, env: MemoryBrokerEnv): Promise<Response> {
  const url = new URL(request.url);
  if (url.protocol !== "https:" || request.headers.get("origin") !== url.origin) return reply({}, 403);
  const token = sessionCookie(request);
  if (!token) return reply({}, 401);
  if (!env.APP_SESSIONS) return reply({}, 503);
  try {
    const auth = await readAppSession(token, env.APP_SESSIONS);
    if (!auth) return reply({}, 401);
    if (!mayAccessStudentMemory(auth)) return reply({}, 403);
    const input = inputSchema.safeParse(await request.json().catch(() => null));
    if (!input.success) return reply({}, 400);
    const review = env.MEMORY_BROKER?.review?.bind(env.MEMORY_BROKER);
    if (!review || !env.MEMORY_AUDIT) return reply({}, 503);
    const actionId = "memory.review";
    const outcome = await dispatchAction(auth, { tenantId: auth.tenantId, requestId: "memory-review:" + input.data.requestId,
      actionId, pluginId: "memory", input: input.data, resourceRefs: [] }, {
      id: actionId, capabilities: ["read-source"], manifest: { id: "memory", version: "1", contractVersion: "1",
        capabilities: ["read-source"], inputs: ["ReviewPage"], outputs: ["MemoryReviewPage"], stages: {} },
      inputTenant: () => auth.tenantId, validateInput: (value): value is z.infer<typeof inputSchema> => value === input.data,
      nonReplayable: true, secretResult: ["items"], execute: async () => ({ authorized: true }),
    }, env.MEMORY_AUDIT, () => new Date().toISOString());
    if (!outcome.ok) return reply({}, outcome.code === "permission_denied" ? 403 : outcome.code === "request_conflict" ? 409 : 503);
    const check = async () => {
      const current = await readAppSession(token, env.APP_SESSIONS!);
      if (!current || current.tenantId !== auth.tenantId || current.userId !== auth.userId) return reply({}, 401);
      if (!mayAccessStudentMemory(current) || !current.enabledCapabilities.includes("read-source")) return reply({}, 403);
      return current;
    };
    const authorized = await check();
    if (authorized instanceof Response) return authorized;
    const page = await review(authorized, input.data.after ?? "");
    const current = await check();
    if (current instanceof Response) return current;
    const decisionPath = mayManageOwnStudentMemory(current) ? "/api/student/memory/decisions"
      : current.enabledCapabilities.includes("write-internal") ? "/memory/proposals" : null;
    return reply({ ...page, canManage: decisionPath !== null, decisionPath }, 200);
  } catch { return reply({}, 503); }
}
