import { z } from "zod";
import { browserRefSchema } from "../../../packages/contracts/src/browser.js";
import type { AuditPort } from "../../../packages/contracts/src/gateway.js";
import { admitRetrieval, assertRetrievalDisclosure, sameEmbeddingProfile, type EmbeddingProfile,
  type PublicationLookup, type RetrievalCandidate, type RetrievalContext, type RetrievalReceipt } from "../../../packages/contracts/src/retrieval.js";
import { AuthorityChanged, dispatchAction } from "../../../packages/core/src/action-gateway.js";
import { hashValue } from "../../../packages/core/src/collection.js";
import type { TenantProviderFactory } from "../../../packages/providers/src/provider-factory.js";
import type { CourseLexicalIndex } from "../../../packages/vault/src/retrieval/lexical-index.js";
import { readAppSession, sessionCookie, type BrowserAuthEnv } from "./browser-auth.js";
import { mayManageOwnStudentMemory } from "./student-connection.js";

const intentSchema = z.strictObject({ requestId: browserRefSchema, notebookId: browserRefSchema,
  query: z.string().trim().min(1).max(512), limit: z.int().min(1).max(30), semantic: z.boolean().default(false) });
type Owner = Pick<RetrievalContext, "tenantId" | "userId">;

export interface CourseSearchView {
  ctx: RetrievalContext;
  current: PublicationLookup;
  lexical: Pick<CourseLexicalIndex, "search">;
  /** A searchable index and provider factory privately bound to this owner and notebook. */
  dense?: Pick<TenantProviderFactory, "embed"> & {
    profile: EmbeddingProfile; indexRevision: string;
    /** An exact course reference covered by this index in the selected notebook. */
    indexedEvidence: Extract<RetrievalCandidate, { corpus: "course" }>;
    search(ctx: RetrievalContext, vector: number[], limit: number): Promise<readonly RetrievalCandidate[]>;
  };
}
export interface CourseRetrievalEnv {
  /** Resolve current per-user membership and publications independently of the derived index. */
  COURSE_RETRIEVAL?: { open(owner: Owner, notebookId: string): Promise<CourseSearchView | null> };
}
type Found = { mode: "dense" | "lexical"; receipt: RetrievalReceipt };
const reply = (body: unknown, status: number) => Response.json(body, { status, headers: { "cache-control": "private, no-store" } });

function denseFor(view: CourseSearchView) {
  const dense = view.dense;
  if (!dense || dense.indexRevision !== view.ctx.indexRevision || !sameEmbeddingProfile(dense.profile, view.ctx.profile)) return null;
  const pins = admitRetrieval(view.ctx, "course-evidence", [dense.indexedEvidence], view.current);
  return pins.accepted.length ? { index: dense, pins } : null;
}

async function search(intent: z.infer<typeof intentSchema>, attemptId: string,
  open: () => Promise<CourseSearchView | null>): Promise<Found | null> {
  const view = await open();
  if (!view) return null;
  const dense = intent.semantic && denseFor(view);
  if (dense) {
    const { index, pins } = dense;
    const currentDense = async () => {
      const fresh = await open();
      if (!fresh || fresh.ctx.deletionGeneration !== pins.deletionGeneration) return null;
      assertRetrievalDisclosure(fresh.ctx, pins, fresh.current);
      return denseFor(fresh) ? fresh : null;
    };
    try {
      const result = await index.embed({ attemptId, index: pins.profile, items: [{ role: "query", text: intent.query }] },
        { tenantId: pins.tenantId, userId: pins.userId, current: async () => !!await currentDense() });
      if (result.mode === "dense" && sameEmbeddingProfile(result.profile, pins.profile)) {
        const fresh = await currentDense();
        if (fresh?.dense && result.vectors.length === 1) {
          const hits = await fresh.dense.search(fresh.ctx, result.vectors[0]!, intent.limit);
          if (hits.length <= 120) {
            const receipt = admitRetrieval(fresh.ctx, "course-evidence", hits, fresh.current);
            if (receipt.accepted.length) return { mode: "dense", receipt: { ...receipt, accepted: receipt.accepted.slice(0, intent.limit) } };
          }
        }
      }
    } catch (error) {
      if (error instanceof AuthorityChanged) throw error;
      // An unavailable provider or index leaves the current Korean lexical branch usable.
    }
  }
  const { receipt } = view.lexical.search(view.ctx, intent.query, intent.limit, view.current);
  return { mode: "lexical", receipt };
}

export async function handleCourseSearch(request: Request, env: CourseRetrievalEnv,
  sessions: BrowserAuthEnv["APP_SESSIONS"], audit: AuditPort | undefined): Promise<Response> {
  const url = new URL(request.url);
  if (url.protocol !== "https:" || request.headers.get("origin") !== url.origin) return reply({}, 403);
  const token = sessionCookie(request);
  if (!token) return reply({}, 401);
  if (!sessions) return reply({}, 503);
  try {
    const auth = await readAppSession(token, sessions);
    if (!auth) return reply({}, 401);
    if (!mayManageOwnStudentMemory(auth) || !auth.enabledCapabilities.includes("read-source")) return reply({}, 403);
    const parsed = intentSchema.safeParse(await request.json().catch(() => null));
    if (!parsed.success) return reply({}, 400);
    const source = env.COURSE_RETRIEVAL;
    if (!source || !audit) return reply({}, 503);
    const intent = parsed.data, owner = { tenantId: auth.tenantId, userId: auth.userId };
    const readNotebook = async () => {
      const view = await source.open(owner, intent.notebookId);
      return view && view.ctx.tenantId === owner.tenantId && view.ctx.userId === owner.userId &&
        view.ctx.scope.kind === "notebook" && view.ctx.scope.notebookId === intent.notebookId &&
        view.ctx.sourceSet.notebookId === intent.notebookId ? view : null;
    };
    const open = async () => {
      const before = await readNotebook();
      const current = await readAppSession(token, sessions);
      if (!current || current.tenantId !== owner.tenantId || current.userId !== owner.userId ||
          !mayManageOwnStudentMemory(current) || !current.enabledCapabilities.includes("read-source")) throw new AuthorityChanged();
      // A remote notebook catalog may return immutable snapshots. Discard the earlier snapshot:
      // a source can be removed while the independent session store is being read.
      return before && readNotebook();
    };
    const actionId = "retrieval.course-search";
    const requestId = "course-search:" + await hashValue([owner.userId, intent.requestId]);
    const result = await dispatchAction(auth, { actionId, pluginId: "retrieval", tenantId: owner.tenantId,
      requestId, resourceRefs: [], input: intent }, {
      id: actionId, capabilities: ["read-source"], manifest: { id: "retrieval", version: "1", contractVersion: "1",
        capabilities: ["read-source"], inputs: ["CourseSearch"], outputs: ["CourseEvidence"], stages: {} },
      inputTenant: () => owner.tenantId, validateInput: (input): input is typeof intent => input === intent,
      secretInput: ["query"], secretResult: ["receipt"], nonReplayable: true, execute: value => search(value, requestId, open),
    }, audit, () => new Date().toISOString());
    if (!result.ok) return reply({}, result.code === "permission_denied" ? 403 : result.code === "request_conflict" ? 409 : 503);
    if (!result.value) return reply({}, 404);
    const latest = await open();
    if (!latest) return reply({}, 404);
    const { mode, receipt } = result.value;
    try { assertRetrievalDisclosure(latest.ctx, receipt, latest.current); }
    catch { return reply({}, 409); }
    return reply({ mode, evidence: receipt.accepted.map(hit => hit.ref) }, 200);
  } catch (error) { return reply({}, error instanceof AuthorityChanged ? 403 : 503); }
}
