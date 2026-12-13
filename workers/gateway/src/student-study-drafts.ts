import { z } from "zod";
import type { Artifact, ArtifactRef } from "../../../packages/contracts/src/artifacts.js";
import { browserRefSchema } from "../../../packages/contracts/src/browser.js";
import type { AuditPort } from "../../../packages/contracts/src/gateway.js";
import type { TranscriptData } from "../../../packages/contracts/src/speech.js";
import type { StudyPageDraftData, StudyPagePublicationData } from "../../../packages/contracts/src/study.js";
import { studentNotebookPinSchema } from "../../../packages/contracts/src/student-notebooks.js";
import { AuthorityChanged, dispatchAction } from "../../../packages/core/src/action-gateway.js";
import { hashValue } from "../../../packages/core/src/collection.js";
import { ObservedNotebookOriginals } from "../../../packages/vault/src/learner-memory/notebook-originals.js";
import { VaultStore } from "../../../packages/vault/src/vault-store.js";
import { r2ObjectStore, type R2BucketLike } from "../../collector/src/r2-object-store.js";
import { StaleStudyDraft, StudyPublicationStore } from "../../study/src/publish.js";
import { readAppSession, sessionCookie, type BrowserAuthEnv } from "./browser-auth.js";
import { isAppTenant } from "./durable/authority-scope.js";
import { mayManageOwnStudentMemory } from "./student-connection.js";

const command = z.discriminatedUnion("action", [
  z.strictObject({ action: z.literal("list"), requestId: browserRefSchema, cursor: z.string().min(1).max(2048).optional() }),
  z.strictObject({ action: z.literal("confirm"), requestId: browserRefSchema, draft: studentNotebookPinSchema }),
  // U51.1: the 원문 behind one block's evidence, read only when the draft was built from it
  z.strictObject({ action: z.literal("source"), requestId: browserRefSchema, draft: studentNotebookPinSchema, evidence: studentNotebookPinSchema }),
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
  const traced = (evidence: StudyPageDraftData["units"][number]["body"][number]["evidence"]) => ({ ...own(evidence), anchor: evidence.anchor });
  // runId: the build run, so the student can rate this result (TF02). U51.1: the whole unit in F5-R2 order: cue, the
  // labelled body blocks with their evidence (never the source locator: a collected URL can carry a credential), read check.
  return { draft: pin(artifact), runId: artifact.producer.runId, courseKey, weekKey, title, overview, state: artifact.state, observedAt: artifact.observedAt,
    units: units.map(unit => ({ unitId: unit.unitId, header: unit.header, cue: unit.cue,
      body: unit.body.map(({ kind, text, evidence }) => ({ kind, text, evidence: traced(evidence) })),
      summary: unit.summary, readCheck: unit.readCheck.prompt,
      selfTest: unit.selfTest.map(({ question, answer, evidence }) => ({ question, answer, evidence: { ...own(evidence), anchor: evidence.anchor } })),
      checkpoints: unit.checkpoints.map(({ text, evidence }) => ({ text, evidence: { ...own(evidence), anchor: evidence.anchor } })),
      // U51.2: F5-R4 markers, each with the evidence it opens
      markers: unit.markers.map(({ kind, text, evidence }) => ({ kind, text, evidence: traced(evidence) })),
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
    const objects = r2ObjectStore(bucket), vault = new VaultStore(objects);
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
    if (intent.action === "source") {
      // Only the current draft's own sources: its source map is the scope, so this never reads the vault at large.
      const head = await vault.readHead(tenantId, intent.draft.artifactId);
      const data = head?.data as StudyPageDraftData | undefined;
      const scoped = head?.kind === "StudyPageDraft" && intent.draft.artifactId.startsWith("study-page/") && head.revisionId === intent.draft.revisionId
        && !!data?.sourceMap.some(ref => ref.tenantId === tenantId && ref.artifactId === intent.evidence.artifactId && ref.revisionId === intent.evidence.revisionId);
      const ref = { tenantId, ...intent.evidence };
      const raw = scoped ? await new ObservedNotebookOriginals(objects, vault).readObserved({ tenantId, userId }, ref) : null;
      const other = scoped && !raw ? await vault.readRevision(ref) : null;
      const transcript = other?.kind === "Transcript" && other.tenantId === tenantId ? other.data as TranscriptData : null;
      const shown = raw ? { kind: raw.data.kind, title: raw.data.title, text: raw.data.body, observedAt: raw.observedAt, segments: [] }
        : transcript ? { kind: "transcript", title: "강의 전사", text: transcript.text, observedAt: other!.observedAt,
          segments: transcript.segments.map(({ startSeconds, endSeconds, text }) => ({ startSeconds, endSeconds, text })) }
        : null;
      await authorize();
      return shown ? reply(200, shown) : reply(404, { status: "not_found" });
    }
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
