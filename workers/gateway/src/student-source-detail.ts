import { refKey, type ArtifactRef } from "../../../packages/contracts/src/artifacts.js";
import type { AuditPort } from "../../../packages/contracts/src/gateway.js";
import { studentSourceDetailIntentSchema, studentSourceDetailSchema } from "../../../packages/contracts/src/student-source-detail.js";
import { AuthorityChanged, dispatchAction } from "../../../packages/core/src/action-gateway.js";
import { hashValue } from "../../../packages/core/src/collection.js";
import { NotebookSourceSetRepository } from "../../../packages/vault/src/learner-memory/notebooks.js";
import { ObservedNotebookOriginals } from "../../../packages/vault/src/learner-memory/notebook-originals.js";
import { VaultStore } from "../../../packages/vault/src/vault-store.js";
import { r2ObjectStore, type R2BucketLike } from "../../collector/src/r2-object-store.js";
import { readableDateCandidates } from "../../digest/src/notice-digest.js";
import { readAppSession, sessionCookie, type BrowserAuthEnv } from "./browser-auth.js";
import { mayManageOwnStudentMemory } from "./student-connection.js";

const reply = (body: unknown, status: number) => Response.json(body, { status, headers: { "cache-control": "private, no-store" } });
class Unavailable extends Error { constructor(readonly status: 404 | 409) { super("source unavailable"); } }

/** The collected original's LMS page as a browser link, or null when it could carry a credential. */
export function sourceLink(value: string): string | null {
  try {
    const url = new URL(value);
    if (url.protocol !== "https:" || url.username || url.password || url.port || url.hash) return null;
    // The collected body stays intact; credential-bearing locators never become browser links.
    for (const key of url.searchParams.keys())
      if (/token|secret|pass|auth|session|credential|signature|key|ticket|verifier|^code$|^sig$|^jwt$/i.test(key)) return null;
    return url.href;
  } catch { return null; }
}

export async function handleStudentSourceDetail(request: Request, bucket: R2BucketLike | undefined,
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
    const parsed = studentSourceDetailIntentSchema.safeParse(await request.json().catch(() => null));
    if (!parsed.success) return reply({}, 400);
    if (!bucket || !audit) return reply({}, 503);
    const intent = parsed.data, owner = { tenantId: auth.tenantId, userId: auth.userId };
    const source: ArtifactRef = { ...intent.source, tenantId: owner.tenantId };
    const objects = r2ObjectStore(bucket), vault = new VaultStore(objects);
    const originals = new ObservedNotebookOriginals(objects, vault);
    const notebooks = new NotebookSourceSetRepository(objects, vault, null, owner, originals);
    const authorize = async () => {
      const current = await readAppSession(token, sessions);
      if (!current || current.tenantId !== owner.tenantId || current.userId !== owner.userId ||
        !mayManageOwnStudentMemory(current) || !current.enabledCapabilities.includes("read-source")) throw new AuthorityChanged();
    };
    const read = async () => {
      const selection = await notebooks.readCurrentSourceSet(owner.tenantId, intent.notebookId);
      if (!selection) throw new Unavailable(404);
      if (selection.revisionId !== intent.sourceSetRevisionId) throw new Unavailable(409);
      if (!selection.sources.some(ref => refKey(ref) === refKey(source))) throw new Unavailable(404);
      // Historical originals are valid only while still selected, published and observed by this owner.
      const original = await originals.readObserved(owner, source);
      if (!original || original.state !== "complete" || original.provenance.state !== "original" ||
        original.data.tenantId !== owner.tenantId || original.data.bodyFetched !== true ||
        !["notice", "assignment"].includes(original.data.kind) || typeof original.data.body !== "string" ||
        typeof original.data.title !== "string") throw new Unavailable(404);
      return original;
    };
    const actionId = "student.source-detail";
    const result = await dispatchAction(auth, { actionId, pluginId: "notebooks", tenantId: owner.tenantId,
      requestId: "source-detail:" + await hashValue([owner.userId, intent.requestId]), resourceRefs: [], input: intent }, {
      id: actionId, capabilities: ["read-source"], manifest: { id: "notebooks", version: "1", contractVersion: "1",
        capabilities: ["read-source"], inputs: ["StudentSourceDetailIntent"], outputs: ["AccessResult"], stages: {} },
      inputTenant: () => owner.tenantId, inputUser: () => owner.userId,
      validateInput: (value): value is typeof intent => value === intent, nonReplayable: true,
      execute: async () => {
        await authorize();
        try { await read(); return { status: 200 }; }
        catch (error) { if (error instanceof Unavailable) return { status: error.status }; throw error; }
      },
    }, audit, () => new Date().toISOString());
    if (!result.ok) return reply({}, result.code === "permission_denied" ? 403 : result.code === "request_conflict" ? 409 : 503);
    await authorize();
    if (result.value.status !== 200) return reply({}, result.value.status);
    // Hydrate only after the audit await, then repeat the selection/grant fence before disclosure.
    const original = await read(), data = original.data;
    const detail = studentSourceDetailSchema.parse({ notebookId: intent.notebookId,
      sourceSetRevisionId: intent.sourceSetRevisionId, source: intent.source, title: data.title, body: data.body,
      kind: data.kind, sourceUrl: sourceLink(data.sourceLocator), observedAt: original.observedAt,
      dates: readableDateCandidates(data.body, original.sourceOccurredAt || data.modifiedAt || original.observedAt,
        !!(original.sourceOccurredAt || data.modifiedAt)) });
    await authorize();
    // This repository checks every original grant, then the selection head's etag.
    if (!await notebooks.readCurrentSourceSet(owner.tenantId, intent.notebookId, intent.sourceSetRevisionId))
      throw new Unavailable(409);
    await authorize();
    return reply(detail, 200);
  } catch (error) {
    return reply({}, error instanceof AuthorityChanged ? 403 : error instanceof Unavailable ? error.status : 503);
  }
}
