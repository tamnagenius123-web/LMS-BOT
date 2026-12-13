// DP04.13: the thin client for SK03.14's study-page deck route (agreed contract, owned by the SK03.14 lane):
//   POST /api/student/study-deck { requestId, draft: { artifactId, revisionId } }
//   200 { status: "ok", draft, deck: ReportDeckSpec, html }   html = renderReportDeck(deck), a whole document
//   400 bad_request · 401 sign_in_required · 403 forbidden · 404 not_found · 409 changed · 422 no_cited_text · 503 unavailable
// The deck is passed on unchanged to the Slides export route, which validates it against the filed profile; here only
// the shape the surface needs is checked, and an unreadable answer is a failure, never a guessed deck.
import type { ReportDeckSpec } from "../../../../packages/core/src/slide-deck.js";
import type { DraftPin } from "./study-drafts.js";
import { isSessionExpired } from "./session-expired.js";

export type StudyDeckResult = { status: "ok"; deck: ReportDeckSpec; html: string } | { status: "failed"; reason: string }
  | { status: "session_expired" }; // DP04.27: a 401 is the shared expired state (live/session-expired.ts)

const REASONS: Record<number, string> = {
  400: "요청을 확인하지 못했어요. 새로고침 후 다시 시도해 주세요.",
  403: "이 복습 노트로는 슬라이드를 만들 수 없어요.",
  404: "이 복습 노트를 찾지 못했어요.",
  409: "학습 페이지가 바뀌었어요 · 새로고침 후 다시 만들어 주세요.",
  422: "근거가 있는 내용이 없어 슬라이드를 만들 수 없어요.",
  503: "지금은 슬라이드를 만들 수 없어요. 잠시 뒤 다시 시도해 주세요.",
};

export function parseStudyDeck(raw: unknown, draft: DraftPin): Extract<StudyDeckResult, { status: "ok" }> | null {
  if (typeof raw !== "object" || raw === null) return null;
  const { status, draft: pin, deck, html } = raw as Record<string, unknown>;
  const p = pin as Partial<DraftPin> | null;
  const d = deck as { slides?: unknown; sources?: unknown; template?: unknown } | null;
  if (status !== "ok" || !p || p.artifactId !== draft.artifactId || p.revisionId !== draft.revisionId) return null;
  if (!d || typeof d !== "object" || !Array.isArray(d.slides) || !d.slides.length || !Array.isArray(d.sources)) return null;
  if (typeof html !== "string" || !/^<!doctype html>/i.test(html) || html.length > 2_000_000) return null;
  return { status: "ok", deck: deck as ReportDeckSpec, html };
}

export async function readStudyDeck(draft: DraftPin, fetcher: typeof fetch = fetch): Promise<StudyDeckResult> {
  try {
    const response = await fetcher("/api/student/study-deck", { method: "POST", credentials: "same-origin", cache: "no-store",
      redirect: "error", headers: { accept: "application/json", "content-type": "application/json" }, signal: AbortSignal.timeout(20_000),
      body: JSON.stringify({ requestId: crypto.randomUUID(), draft: { artifactId: draft.artifactId, revisionId: draft.revisionId } }) });
    if (isSessionExpired(response)) return { status: "session_expired" };
    if (response.ok) return parseStudyDeck(await response.json().catch(() => null), draft)
      ?? { status: "failed", reason: "슬라이드 결과를 읽지 못했어요. 다시 시도해 주세요." };
    return { status: "failed", reason: REASONS[response.status] ?? "지금은 슬라이드를 만들 수 없어요." };
  } catch { return { status: "failed", reason: "네트워크에 연결하지 못했어요." }; }
}
