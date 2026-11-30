import { z } from "zod";
import { browserRefSchema } from "../../../packages/contracts/src/browser.js";
import type { AuditPort } from "../../../packages/contracts/src/gateway.js";
import { ModelFault } from "../../../packages/contracts/src/model.js";
import { AuthorityChanged, dispatchAction } from "../../../packages/core/src/action-gateway.js";
import { hashValue } from "../../../packages/core/src/collection.js";
import { ResearchSourceChanged, type ResearchSourceReadback, type ResearchSourceStore } from "../../../packages/providers/src/research-sources.js";
import { readAppSession, sessionCookie, type BrowserAuthEnv } from "./browser-auth.js";
import { mayManageOwnStudentMemory } from "./student-connection.js";

const intentSchema = z.strictObject({ requestId: browserRefSchema, notebookId: browserRefSchema,
  refresh: z.boolean().default(false) });
type Owner = ResearchSourceStore["owner"];
type SourceStore = Pick<ResearchSourceStore, "owner" | "read" | "isCurrent">;
export interface ResearchSourcesEnv {
  RESEARCH_SOURCES?: { open(owner: Owner): Promise<SourceStore | null> };
}
// Persisting reusable retrieval metadata is an implementation detail of this read.
const capabilities = ["read-source"] as const;
const permitted = (session: NonNullable<Awaited<ReturnType<typeof readAppSession>>>) =>
  mayManageOwnStudentMemory(session) && capabilities.every(cap => session.enabledCapabilities.includes(cap));
const reply = (body: unknown, status: number) => Response.json(body, { status,
  headers: { "cache-control": "private, no-store" } });
type ReadResult = { status: 200 | 409 | 429 | 503; readback: ResearchSourceReadback | null };

export async function handleResearchSources(request: Request, env: ResearchSourcesEnv,
  sessions: BrowserAuthEnv["APP_SESSIONS"], audit: AuditPort | undefined): Promise<Response> {
  const url = new URL(request.url);
  if (url.protocol !== "https:" || request.headers.get("origin") !== url.origin) return reply({}, 403);
  const token = sessionCookie(request);
  if (!token) return reply({}, 401);
  if (!sessions) return reply({}, 503);
  try {
    const auth = await readAppSession(token, sessions);
    if (!auth) return reply({}, 401);
    if (!permitted(auth)) return reply({}, 403);
    const parsed = intentSchema.safeParse(await request.json().catch(() => null));
    if (!parsed.success) return reply({}, 400);
    const source = env.RESEARCH_SOURCES;
    if (!source || !audit) return reply({}, 503);
    const intent = parsed.data, owner = { tenantId: auth.tenantId, userId: auth.userId };
    const currentAuthority = async () => {
      const current = await readAppSession(token, sessions);
      return !!current && current.tenantId === owner.tenantId && current.userId === owner.userId && permitted(current);
    };
    const open = async () => {
      if (!await currentAuthority()) throw new AuthorityChanged();
      const store = await source.open(owner);
      if (!await currentAuthority() || (store && (store.owner.tenantId !== owner.tenantId || store.owner.userId !== owner.userId)))
        throw new AuthorityChanged();
      return store;
    };
    const actionId = "research.sources", input = { intent };
    const result = await dispatchAction(auth, { actionId, pluginId: "research", tenantId: owner.tenantId,
      requestId: "research-sources:" + await hashValue([owner.userId, intent.requestId]), resourceRefs: [], input }, {
      id: actionId, capabilities, manifest: { id: "research", version: "1", contractVersion: "1",
        capabilities, inputs: ["ResearchSourceIntent"], outputs: ["ResearchSourceReadback"], stages: {} },
      inputTenant: () => owner.tenantId, inputUser: () => owner.userId,
      validateInput: (value): value is typeof input => value === input,
      secretInput: ["intent"], secretResult: ["readback"], nonReplayable: true,
      execute: async (): Promise<ReadResult> => {
        try {
          const store = await open();
          return store ? { status: 200, readback: await store.read(intent.notebookId, intent.refresh, currentAuthority) }
            : { status: 503, readback: null };
        } catch (error) {
          if (error instanceof ModelFault && error.code === "budget_wait") return { status: 429, readback: null };
          if (error instanceof ResearchSourceChanged) return { status: 409, readback: null };
          throw error;
        }
      },
    }, audit, () => new Date().toISOString());
    if (!result.ok) return reply({}, result.code === "permission_denied" ? 403 : result.code === "request_conflict" ? 409 : 503);
    if (result.value.status !== 200) return reply({}, result.value.status);
    const readback = result.value.readback;
    if (!readback) return reply({}, 404);
    const latest = await open();
    if (!latest) return reply({}, 503);
    if (readback.notebookId !== intent.notebookId || readback.snapshot.tenantId !== owner.tenantId
      || readback.sources.some(item => item.source.tenantId !== owner.tenantId)
      || !await latest.isCurrent(readback, currentAuthority)) return reply({}, 409);
    if (!await currentAuthority()) return reply({}, 403);
    return reply({ notebookId: readback.notebookId, snapshot: readback.snapshot,
      retrievedAt: readback.retrievedAt, sources: readback.sources }, 200);
  } catch (error) {
    return reply({}, error instanceof AuthorityChanged ? 403 : error instanceof ResearchSourceChanged ? 409 : 503);
  }
}
