import { z } from "zod";
import type { Artifact, ArtifactRef } from "../../../packages/contracts/src/artifacts.js";
import { browserRefSchema } from "../../../packages/contracts/src/browser.js";
import type { AuditPort } from "../../../packages/contracts/src/gateway.js";
import type { StudyPageDraftData } from "../../../packages/contracts/src/study.js";
import { studentNotebookPinSchema } from "../../../packages/contracts/src/student-notebooks.js";
import { AuthorityChanged, dispatchAction } from "../../../packages/core/src/action-gateway.js";
import { hashValue } from "../../../packages/core/src/collection.js";
import { renderReportDeck, validateReportDeck, type ReportDeckSpec } from "../../../packages/core/src/slide-deck.js";
import type { CompiledTokens } from "../../../packages/core/src/slide-design.js";
import { SK03_PROFILE_PIN } from "../../../packages/core/src/slide-profile.js";
import { deckFromStudyPage, NoCitedStudyText } from "../../../packages/core/src/study-deck.js";
import { VaultStore } from "../../../packages/vault/src/vault-store.js";
import filedTokens from "../../../docs/design/sk03-design/tokens.json" with { type: "json" };
import { r2ObjectStore, type R2BucketLike } from "../../collector/src/r2-object-store.js";
import { readAppSession, sessionCookie, type BrowserAuthEnv } from "./browser-auth.js";
import { isAppTenant } from "./durable/authority-scope.js";
import { mayManageOwnStudentMemory } from "./student-connection.js";

// SK03.14 — POST /api/student/study-deck: the signed-in student's own study page (one exact draft revision) outlined
// into an SK03 report deck and rendered with the filed, hash-pinned tokens. Same admission as /api/student/study-drafts
// (same-origin https, session, app tenant, own-memory verification, read-source, audited dispatch). No model call.
// Response: 200 { status: "ok", draft, deck, html }; otherwise { status } with 400 bad_request, 401 sign_in_required,
// 403 forbidden, 404 not_found, 409 changed, 422 no_cited_text or 503 unavailable.
export interface StudentStudyDeck { status: "ok"; draft: { artifactId: string; revisionId: string }; deck: ReportDeckSpec; html: string }

const body = z.strictObject({ requestId: browserRefSchema, draft: studentNotebookPinSchema });
const TOKENS: CompiledTokens = filedTokens;
const STATUS: Readonly<Record<number, string>> = { 400: "bad_request", 401: "sign_in_required", 403: "forbidden", 404: "not_found",
  409: "changed", 422: "no_cited_text", 503: "unavailable" };
const reply = (status: number, data?: object) => Response.json(data ?? { status: STATUS[status] ?? "unavailable" },
  { status, headers: { "cache-control": "private, no-store" } });
const now = () => new Date().toISOString();
const courseLabel = (courseKey: string) => courseKey.split("/")[1] ?? courseKey;

/** Titles of the page's cited sources, read from the exact cited revisions of the student's own artifacts. */
async function sourceTitles(vault: VaultStore, tenantId: string, page: StudyPageDraftData): Promise<Record<string, string> | null> {
  const refs = new Map<string, ArtifactRef>();
  for (const unit of page.units) for (const { evidence } of [...unit.checkpoints, ...unit.body]) {
    if (evidence.tenantId !== tenantId) return null;
    refs.set(`${evidence.artifactId}\u0000${evidence.revisionId}`, evidence);
  }
  const titles: Record<string, string> = {};
  for (const ref of refs.values()) {
    const source = await vault.readRevision({ tenantId, artifactId: ref.artifactId, revisionId: ref.revisionId });
    if (!source) return null;
    const title = (source.data as { title?: unknown } | null)?.title;
    titles[ref.artifactId] = typeof title === "string" && title.trim() ? title.trim() : source.kind;
  }
  return titles;
}

export async function handleStudentStudyDeck(request: Request, bucket: R2BucketLike | undefined,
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
    const parsed = body.safeParse(await request.json().catch(() => null));
    if (!parsed.success || !parsed.data.draft.artifactId.startsWith("study-page/")) return reply(400);
    if (!bucket || !audit) return reply(503);
    const { requestId, draft } = parsed.data, { tenantId, userId } = auth;
    const authorize = async () => {
      const live = await readAppSession(cookie, sessions);
      if (!live || live.tenantId !== tenantId || live.userId !== userId || !mayManageOwnStudentMemory(live)
        || !live.enabledCapabilities.includes("read-source")) throw new AuthorityChanged();
    };
    const vault = new VaultStore(r2ObjectStore(bucket));
    const actionId = "student.study-deck.outline";
    const admitted = await dispatchAction(auth, { actionId, pluginId: "student-study", tenantId,
      requestId: "study-deck:" + await hashValue([userId, requestId]), resourceRefs: [], input: parsed.data }, {
      id: actionId, capabilities: ["read-source"], manifest: { id: "student-study", version: "1", contractVersion: "1",
        capabilities: ["read-source"], inputs: ["StudentStudyDeckIntent"], outputs: ["Admission"], stages: {} },
      inputTenant: () => tenantId, inputUser: () => userId, validateInput: (x): x is typeof parsed.data => x === parsed.data,
      nonReplayable: true, execute: async () => { await authorize(); return { status: 200 }; },
    }, audit, now);
    if (!admitted.ok) return reply(admitted.code === "permission_denied" ? 403 : admitted.code === "request_conflict" ? 409 : 503);
    // Only the student's own tenant is read; another student's page is simply not found there.
    const head = await vault.readHead(tenantId, draft.artifactId) as Artifact<StudyPageDraftData> | null;
    if (head?.kind !== "StudyPageDraft" || head.tenantId !== tenantId
      || head.artifactId !== `study-page/${head.data.courseKey}/${head.data.weekKey}`) return reply(404);
    if (head.revisionId !== draft.revisionId) return reply(409);
    const titles = await sourceTitles(vault, tenantId, head.data);
    if (!titles) return reply(409);
    let deck: ReportDeckSpec;
    try {
      deck = deckFromStudyPage(head.data, { profile: SK03_PROFILE_PIN, course: courseLabel(head.data.courseKey), sourceTitles: titles });
      validateReportDeck(deck);
    } catch (error) {
      if (error instanceof NoCitedStudyText) return reply(422);
      throw error;
    }
    const html = renderReportDeck(deck, TOKENS);
    await authorize();
    const result: StudentStudyDeck = { status: "ok", draft: { artifactId: head.artifactId, revisionId: head.revisionId }, deck, html };
    return reply(200, result);
  } catch (error) { return reply(error instanceof AuthorityChanged ? 403 : 503); }
}
