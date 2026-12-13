import { z } from "zod";
import type { Artifact, ArtifactRef } from "../../../packages/contracts/src/artifacts.js";
import { browserRefSchema } from "../../../packages/contracts/src/browser.js";
import type { AuditPort } from "../../../packages/contracts/src/gateway.js";
import type { StudyPageDraftData, StudyPagePublicationData } from "../../../packages/contracts/src/study.js";
import { studentNotebookPinSchema } from "../../../packages/contracts/src/student-notebooks.js";
import { AuthorityChanged, dispatchAction } from "../../../packages/core/src/action-gateway.js";
import { hashValue } from "../../../packages/core/src/collection.js";
import { VaultStore } from "../../../packages/vault/src/vault-store.js";
import { r2ObjectStore, type R2BucketLike } from "../../collector/src/r2-object-store.js";
import { StaleStudyDraft, StudyPublicationStore } from "../../study/src/publish.js";
import { readAppSession, sessionCookie, type BrowserAuthEnv } from "./browser-auth.js";
import { isAppTenant } from "./durable/authority-scope.js";
import { mayManageOwnStudentMemory } from "./student-connection.js";

const command = z.discriminatedUnion("action", [
  z.strictObject({ action: z.literal("list"), requestId: browserRefSchema, cursor: z.string().min(1).max(2048).optional() }),
  z.strictObject({ action: z.literal("confirm"), requestId: browserRefSchema, draft: studentNotebookPinSchema }),
]);
const pin = ({ artifactId, revisionId }: ArtifactRef) => ({ artifactId, revisionId });
const reply = (status: number, data: unknown = {}) => Response.json(data, { status, headers: { "cache-control": "private, no-store" } });
const now = () => new Date().toISOString();

function project(artifact: Artifact<StudyPageDraftData>) {
  const { courseKey, weekKey, title, overview, units, sourceMap, integrity } = artifact.data;
  if (artifact.artifactId !== `study-page/${courseKey}/${weekKey}` || !["draft", "failed"].includes(artifact.state))
    throw new Error("invalid study draft head");
  const own = (ref: ArtifactRef) => {
    if (ref.tenantId !== artifact.tenantId) throw new Error("invalid draft source scope");
    return pin(ref);
  };
  // runId: the build run, so the student can rate this result (TF02).
  return { draft: pin(artifact), runId: artifact.producer.runId, courseKey, weekKey, title, overview, state: artifact.state, observedAt: artifact.observedAt,
    units: units.map(unit => ({ unitId: unit.unitId, header: unit.header, summary: unit.summary,
      selfTest: unit.selfTest.map(({ question, answer, evidence }) => ({ question, answer, evidence: { ...own(evidence), anchor: evidence.anchor } })),
      checkpoints: unit.checkpoints.map(({ text, evidence }) => ({ text, evidence: { ...own(evidence), anchor: evidence.anchor } })),
      sourceRefs: unit.sourceRefs.map(own) })), sourceMap: sourceMap.map(own), violations: integrity.violations };
}

export async function handleStudentStudyDrafts(request: Request, bucket: R2BucketLike | undefined,
  sessions: BrowserAuthEnv["APP_SESSIONS"], audit: AuditPort | undefined): Promise<Response> {
  const url = new URL(request.url);
  if (url.protocol !== "https:" || request.headers.get("origin") !== url.origin) return reply(403);
  const cookie = sessionCookie(request);
  if (!cookie) return reply(401);
  if (!sessions) return reply(503);
  try {
    const auth = await readAppSession(cookie, sessions);
    if (!auth) return reply(401);
    if (!isAppTenant(auth.tenantId) || !mayManageOwnStudentMemory(auth) || !auth.enabledCapabilities.includes("read-source")) return reply(403);
    const parsed = command.safeParse(await request.json().catch(() => null));
    if (!parsed.success) return reply(400);
    if (!bucket || !audit) return reply(503);
    const intent = parsed.data, { tenantId, userId } = auth;
    const authorize = async () => {
      const live = await readAppSession(cookie, sessions);
      if (!live || live.tenantId !== tenantId || live.userId !== userId || !mayManageOwnStudentMemory(live)
        || !live.enabledCapabilities.includes("read-source")) throw new AuthorityChanged();
    };
    const vault = new VaultStore(r2ObjectStore(bucket));
    const publisher = new StudyPublicationStore({ vault, now, release: "student-study-drafts" });
    const actionId = "student.study-drafts." + intent.action;
    async function confirm(value: Extract<typeof intent, { action: "confirm" }>): Promise<{ status: number; publication?: ReturnType<typeof pin> }> {
      const head = await vault.readHead(tenantId, value.draft.artifactId);
      if (!value.draft.artifactId.startsWith("study-page/") || head?.kind !== "StudyPageDraft") return { status: 404 };
      if (head.revisionId !== value.draft.revisionId) return { status: 409 };
      project(head as Artifact<StudyPageDraftData>);
      const out = await publisher.publish({ tenantId, userId, approver: userId, runId: value.requestId,
        draft: { tenantId, ...value.draft } }, authorize);
      if (out.status === "refused") return { status: await vault.headRevision(tenantId, head.artifactId) === head.revisionId ? 422 : 409 };
      await authorize();
      return { status: 200, publication: pin(out.publication) };
    }
    const admitted = await dispatchAction(auth, { actionId, pluginId: "student-study", tenantId,
      requestId: "study-drafts:" + await hashValue([userId, intent.requestId]), resourceRefs: [], input: intent }, {
      id: actionId, capabilities: ["read-source"], manifest: { id: "student-study", version: "1", contractVersion: "1",
        capabilities: ["read-source"], inputs: ["StudentStudyIntent"], outputs: ["Admission"], stages: {} },
      inputTenant: () => tenantId, inputUser: () => userId, validateInput: (x): x is typeof intent => x === intent,
      nonReplayable: true, secretResult: ["publication"],
      execute: async (value): Promise<{ status: number; publication?: ReturnType<typeof pin> }> => {
        await authorize();
        try { return value.action === "confirm" ? await confirm(value) : { status: 200 }; }
        catch (error) { if (error instanceof StaleStudyDraft) return { status: 409 }; throw error; }
      },
    }, audit, now);
    if (!admitted.ok) return reply(admitted.code === "permission_denied" ? 403 : admitted.code === "request_conflict" ? 409 : 503);
    await authorize();
    if (intent.action === "confirm") return reply(admitted.value.status, admitted.value.publication ? { publication: admitted.value.publication } : {});
    const page = await vault.listHeadRefsPage(tenantId, "study-page/", intent.cursor, 12);
    const drafts = [];
    for (const ref of page.refs) {
      const head = await vault.readHead(tenantId, ref.artifactId);
      if (head?.kind !== "StudyPageDraft" || head.revisionId !== ref.revisionId) continue;
      const row = project(head as Artifact<StudyPageDraftData>);
      const published = await vault.readHead(tenantId, `study-publication/${row.courseKey}/${row.weekKey}`);
      const data = published?.data as StudyPagePublicationData | undefined;
      const publication = published?.kind === "StudyPagePublication" && data?.approver === userId
        && data.draft.tenantId === tenantId && data.draft.artifactId === ref.artifactId && data.draft.revisionId === ref.revisionId
        ? pin(published) : null;
      drafts.push({ ...row, publication });
    }
    const heads = await Promise.all(drafts.map(d => vault.headRevision(tenantId, d.draft.artifactId)));
    await authorize();
    return reply(200, { drafts: drafts.filter((d, i) => d.draft.revisionId === heads[i]), cursor: page.cursor });
  } catch (error) { return reply(error instanceof AuthorityChanged ? 403 : 503); }
}
