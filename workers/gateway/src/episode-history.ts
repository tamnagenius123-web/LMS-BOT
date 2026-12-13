import { z } from "zod";
import { browserRefSchema as id } from "../../../packages/contracts/src/browser.js";
import { AuthorityChanged, dispatchAction } from "../../../packages/core/src/action-gateway.js";
import { episodeQuerySchema, episodeScopeSchema, type RetainedEpisode } from "../../../packages/vault/src/learner-memory/episodes.js";
import { readAppSession, sessionCookie } from "./browser-auth.js";
import type { MemoryBrokerEnv } from "./memory-broker.js";
import { mayAccessStudentMemory, mayManageOwnStudentMemory } from "./student-connection.js";

const episodeIntent = z.discriminatedUnion("action", [
  z.strictObject({ action: z.literal("search"), requestId: id, scope: episodeScopeSchema, query: episodeQuerySchema,
    limit: z.int().min(1).max(20) }),
  z.strictObject({ action: z.enum(["retain", "erase"]), requestId: id, sessionId: id, turnRevision: id }),
]);
export type EpisodeIntent = z.infer<typeof episodeIntent>;
export type EpisodeReply = { status: number; state?: string; episodes?: RetainedEpisode[] };
const reply = (body: unknown, status: number) => Response.json(body, { status, headers: { "cache-control": "private, no-store" } });

export async function handleEpisodeHistory(request: Request, env: MemoryBrokerEnv): Promise<Response> {
  const url = new URL(request.url);
  if (url.protocol !== "https:" || request.headers.get("origin") !== url.origin) return reply({}, 403);
  const token = sessionCookie(request), sessions = env.APP_SESSIONS;
  if (!token) return reply({}, 401);
  if (!sessions) return reply({}, 503);
  try {
    const auth = await readAppSession(token, sessions);
    if (!auth) return reply({}, 401);
    if (!mayAccessStudentMemory(auth)) return reply({}, 403);
    const parsed = episodeIntent.safeParse(await request.json().catch(() => null));
    if (!parsed.success) return reply({}, 400);
    const intent = parsed.data, broker = env.MEMORY_BROKER;
    const history = broker?.history?.bind(broker);
    if (!history || !env.MEMORY_AUDIT) return reply({}, 503);
    const ownDecision = intent.action !== "search" && mayManageOwnStudentMemory(auth);
    const capability = intent.action === "search" || ownDecision ? "read-source" : "write-internal";
    const actionId = "memory.episode-" + intent.action;
    const stillAuthorized = async () => {
      const current = await readAppSession(token, sessions);
      return current && current.tenantId === auth.tenantId && current.userId === auth.userId && mayAccessStudentMemory(current)
        && (!ownDecision || mayManageOwnStudentMemory(current)) && current.enabledCapabilities.includes(capability) ? current : null;
    };
    const owner = { tenantId: auth.tenantId, userId: auth.userId };
    const outcome = await dispatchAction(auth, { tenantId: auth.tenantId, requestId: "memory-history:" + intent.requestId,
      actionId, pluginId: "memory", input: intent, resourceRefs: [] }, {
      id: actionId, capabilities: [capability], manifest: { id: "memory", version: "1", contractVersion: "1",
        capabilities: [capability], inputs: ["EpisodeIntent"], outputs: ["EpisodeHistory"], stages: {} },
      inputTenant: () => auth.tenantId, validateInput: (value): value is EpisodeIntent => value === intent,
      nonReplayable: true, secretInput: ["query"], secretResult: ["episodes"], execute: async value => {
        if (value.action === "search") return { status: 200 };
        if (!await stillAuthorized()) throw new AuthorityChanged();
        return history(owner, value);
      },
    }, env.MEMORY_AUDIT, () => new Date().toISOString());
    if (!outcome.ok) return reply({}, outcome.code === "permission_denied" ? 403 : outcome.code === "request_conflict" ? 409 : 503);
    if (intent.action !== "search") return reply(outcome.value, outcome.value.status);
    if (!await stillAuthorized()) return reply({}, 403);
    // Read the current corpus only after the authorized access has been recorded.
    const fresh = await history(owner, intent);
    const current = await stillAuthorized();
    if (!current) return reply({}, 403);
    if (fresh.status !== 200) return reply(fresh, fresh.status);
    return reply({ ...fresh, canErase: mayManageOwnStudentMemory(current) || current.enabledCapabilities.includes("write-internal") }, fresh.status);
  } catch { return reply({}, 503); }
}
