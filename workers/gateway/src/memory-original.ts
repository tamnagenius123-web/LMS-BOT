import { refKey } from "../../../packages/contracts/src/artifacts.js";
import type { LearnerScope } from "../../../packages/contracts/src/learner-memory.js";
import { AuthorityChanged } from "../../../packages/core/src/action-gateway.js";
import { NotebookSourceSetRepository } from "../../../packages/vault/src/learner-memory/notebooks.js";
import { ObservedNotebookOriginals } from "../../../packages/vault/src/learner-memory/notebook-originals.js";
import { VaultStore } from "../../../packages/vault/src/vault-store.js";
import { r2ObjectStore, type R2BucketLike } from "../../collector/src/r2-object-store.js";
import { readBoundCourseSources } from "./course-notices.js";
import type { GatewayEnv as OverviewEnv } from "./student-overview.js";

export interface MemoryOriginalEnv {
  VAULT?: R2BucketLike;
  STUDENT_OVERVIEW?: OverviewEnv["STUDENT_OVERVIEW"];
}
const reply = (status: number, original?: { title: string; body: string; artifactId: string; revisionId: string }) =>
  Response.json(original ? { status, original } : { status }, { status, headers: { "cache-control": "private, no-store" } });

export async function readMemoryOriginal(env: MemoryOriginalEnv, owner: { tenantId: string; userId: string },
  intent: { requestId: string; source: { artifactId: string; revisionId: string } },
  card: () => Promise<{ status: number; scope?: LearnerScope }>, authorize: () => Promise<void>): Promise<Response> {
  try {
    const current = await card();
    if (current.status !== 200 || !current.scope) return reply(current.status === 200 ? 404 : current.status);
    if (!env.VAULT || !env.STUDENT_OVERVIEW) return reply(503);
    const objects = r2ObjectStore(env.VAULT), vault = new VaultStore(objects);
    const originals = new ObservedNotebookOriginals(objects, vault);
    const ref = { tenantId: owner.tenantId, ...intent.source }, scope = current.scope;
    const notebooks = new NotebookSourceSetRepository(objects, vault, null, owner, originals);
    const selection = scope.kind === "notebook" ? await notebooks.readCurrentSourceSet(owner.tenantId, scope.notebookId) : null;
    if (scope.kind === "notebook" && !selection?.sources.some(source => refKey(source) === refKey(ref))) return reply(404);
    // A user/notebook scope has no course key. Only the owner's observed original may supply it.
    const courseKey = scope.kind === "course" || scope.kind === "concept" ? scope.courseKey
      : (await originals.readObserved(owner, ref))?.courseKey;
    if (!courseKey) return reply(404);
    const response = await readBoundCourseSources(owner, env.VAULT, env.STUDENT_OVERVIEW,
      { action: "read", courseKey, ...intent.source, requestId: intent.requestId }, authorize, true);
    if (!response.ok) return reply(response.status);
    const original = await response.json() as { title: string; body: string };
    const latest = await card();
    if (latest.status !== 200) return reply(latest.status);
    if (scope.kind === "notebook" && (!selection ||
      !await notebooks.readCurrentSourceSet(owner.tenantId, scope.notebookId, selection.revisionId))) return reply(409);
    await authorize();
    return reply(200, { ...intent.source, title: original.title, body: original.body });
  } catch (error) { return reply(error instanceof AuthorityChanged ? 403 : 503); }
}
