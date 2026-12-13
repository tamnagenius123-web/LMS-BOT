// GW06.2: the thin client for option C's Google Workspace pane (the same pattern as live/ai-key.ts). Settings is the
// only consumer, so state stays in the pane (no ViewModel field). Routes (gateway student-workspace.ts):
//   GET  /api/student/workspace-proof            → per-operation status from what the gateway recorded
//   GET  /api/student/workspace/connect          → (navigation) Google consent, back to #settings/workspace-<result>
//   POST /api/student/workspace/disconnect       → revoke (local first, then Google)
//   POST /api/student/workspace/proof/<kind>     → run one operation; a receipt is recorded only from a Google id
// Nothing here can show a state the server did not report: an unreadable answer is "unreadable", never a guess.
import {
  OPERATIONS, type WorkspaceOperationStatus, type WorkspaceProofStatusResponse,
} from "../../../../packages/contracts/src/workspace-proof-status.js";
import type { DriveFolderChoice, GmailThreadSummary, RecordingChoice } from "../../../../packages/contracts/src/workspace-pickers.js";

export type WorkspaceRead = { status: "ready"; value: WorkspaceProofStatusResponse } | { status: "signed-out" | "forbidden" | "unreadable" };
export type ProofKind = "drive-upload" | "gmail-read" | "professor-draft" | "calendar-event";
/** `unknown`: the request may have reached Google but no answer came back, so the recorded status must be re-read. */
/** `reauth`: Google no longer honours the grant (U65), so the connection itself now says reconnect; re-read it. */
export type ProofResult = { status: "done"; value: Record<string, unknown> } | { status: "failed"; reason: string; unknown?: true; reauth?: true };
// The connection record changed, so the pane re-reads it: a revoked grant (U65) or a scope now not granted (U95).
const reauthCode = (data: Record<string, unknown>) => data.code === "reauth_required" || data.code === "credential_missing"
  || data.code === "scope_not_granted" || data.code === "account_unknown";
/** U133: the pane's words for a connection that names no Google account (made before accounts were recorded). */
export const ACCOUNT_UNCONFIRMED = "연결된 Google 계정을 확인하려면 한 번 다시 연결해 주세요.";

const STATUSES = ["verified", "synthetic", "missing", "revoked", "unavailable"];
const REASONS = ["oauth_app_not_configured", "not_connected", "revoked", "reauth_required", "scope_not_granted",
  "no_receipt", "synthetic_run", "receipt"];

export function parseWorkspaceProof(raw: unknown): WorkspaceProofStatusResponse | null {
  if (typeof raw !== "object" || raw === null) return null;
  const { status, operations } = raw as { status?: unknown; operations?: unknown };
  if (status !== "ok" || !Array.isArray(operations) || operations.length !== OPERATIONS.length) return null;
  const ok = operations.every((o: Record<string, unknown> | null, i) => !!o && o.operation === OPERATIONS[i]
    && STATUSES.includes(o.status as string) && REASONS.includes(o.reason as string)
    && (o.recordedAt === null || typeof o.recordedAt === "number") && (o.remoteId === null || typeof o.remoteId === "string"));
  if (!ok) return null;
  // U133: only the two states the gateway sends; anything else is read as nothing to say.
  const account = (raw as { account?: unknown }).account;
  return { status: "ok", operations: operations as WorkspaceOperationStatus[],
    ...(account === "changed" || account === "unconfirmed" ? { account } : {}) };
}

const base: RequestInit = { credentials: "same-origin", cache: "no-store", redirect: "error" };

export async function readWorkspace(fetcher: typeof fetch = fetch): Promise<WorkspaceRead> {
  try {
    const response = await fetcher("/api/student/workspace-proof",
      { ...base, method: "GET", headers: { accept: "application/json" }, signal: AbortSignal.timeout(10_000) });
    if (response.status === 401) return { status: "signed-out" };
    if (response.status === 403) return { status: "forbidden" };
    const value = response.ok ? parseWorkspaceProof(await response.json()) : null;
    return value ? { status: "ready", value } : { status: "unreadable" };
  } catch { return { status: "unreadable" }; }
}

export async function disconnectWorkspace(fetcher: typeof fetch = fetch): Promise<boolean> {
  try {
    const response = await fetcher("/api/student/workspace/disconnect",
      { ...base, method: "POST", headers: { accept: "application/json" }, signal: AbortSignal.timeout(15_000) });
    return response.ok;
  } catch { return false; }
}

const REFUSALS: Record<string, string> = {
  no_connection: "Google 계정이 연결되지 않았어요.", connection_not_active: "Google 연결이 철회됐어요.",
  scope_not_granted: "이 작업 권한을 허용하지 않았어요. 다시 연결하면서 허용해 주세요.",
  reauth_required: "Google 연결을 다시 해야 해요.", credential_missing: "Google 연결을 다시 해야 해요.",
  account_unknown: ACCOUNT_UNCONFIRMED,
  citation_not_read: "먼저 이 앱에서 읽은 메일만 근거로 쓸 수 있어요.", empty_recipients: "받는 사람을 입력해 주세요.",
  recording_missing: "그 녹음을 찾지 못했어요.", recording_mismatch: "저장된 녹음이 원본과 달라 올리지 않았어요.",
  upload_unverified: "Drive에 올라간 파일의 확인 값이 맞지 않아요.", folder_not_selected: "Drive 폴더를 입력해 주세요.",
  cross_tenant: "다른 계정의 자료라 처리하지 않았어요.", sync_not_enabled: "캘린더 동기화가 꺼져 있어요.",
  draft_in_progress: "같은 초안 요청이 아직 끝나지 않았어요. 잠시 뒤 다시 시도해도 초안은 하나만 남아요.",
  request_key_reused: "이전 요청과 내용이 달라 처리하지 않았어요. 다시 시도해 주세요.",
};

// 403: the session lacks the student capability or the request did not come from this page; retrying cannot help.
const FORBIDDEN_RUN = "이 계정으로는 이 작업을 할 수 없어요. 학생 계정으로 다시 로그인해 주세요.";
const OFFLINE = "네트워크에 연결하지 못했어요. 다시 시도해 주세요.";
// A write that got no answer may still have happened at Google: never report it as simply failed.
const UNKNOWN = "응답을 받지 못해 Google에서 실행됐는지 알 수 없어요. 기록된 상태를 다시 읽었어요.";
// U67: a draft retry carries the same request key, so the gateway returns the first draft instead of a second one.
const UNKNOWN_DRAFT = "응답을 받지 못해 Gmail에 초안이 만들어졌는지 알 수 없어요. 기록된 상태를 다시 읽었어요. 같은 내용으로 다시 시도해도 초안은 하나만 남아요.";
const WRITES: readonly ProofKind[] = ["drive-upload", "professor-draft", "calendar-event"];
const unknownFor = (kind: ProofKind) => kind === "professor-draft" ? UNKNOWN_DRAFT : UNKNOWN;
const GOOGLE_BUSY = "Google에 요청이 몰려 잠시 처리하지 못했어요. 잠시 뒤 다시 시도해 주세요.";
// U95: Google's typed reason (googleReason) for a refusal; a full Drive cannot be helped by trying again.
const STORAGE_FULL = "Google Drive 저장공간이 가득 찼어요. 공간을 비운 뒤 다시 시도해 주세요.";

/** Runs one operation. "done" carries the server's answer (with the Google id); "failed" the reason in Korean. */
export async function runProof(kind: ProofKind, body: unknown, fetcher: typeof fetch = fetch): Promise<ProofResult> {
  try {
    const response = await fetcher(`/api/student/workspace/proof/${kind}`, { ...base, method: "POST",
      headers: { accept: "application/json", "content-type": "application/json" }, body: JSON.stringify(body),
      signal: AbortSignal.timeout(30_000) });
    const data = await response.json().catch(() => ({})) as Record<string, unknown>;
    if (response.ok && data.status === "ok") return { status: "done", value: data };
    if (response.status === 401) return { status: "failed", reason: "먼저 학생 계정으로 로그인해 주세요." };
    if (response.status === 403) return { status: "failed", reason: FORBIDDEN_RUN };
    if (response.status === 400) return { status: "failed", reason: "입력한 값을 확인해 주세요." };
    if (response.status === 404) return { status: "failed", reason: "그 일정을 내 캘린더에서 찾지 못했어요." };
    // draft_in_progress: the first request with this key may still finish, so the recorded status decides
    if (response.status === 409 && data.code === "draft_in_progress") return { status: "failed", reason: REFUSALS.draft_in_progress!, unknown: true };
    if (response.status === 409) return { status: "failed", reason: REFUSALS[String(data.code)] ?? "요청을 처리하지 않았어요.", ...reauthCode(data) ? { reauth: true as const } : {} };
    if (response.status === 502) {
      const googleStatus = Number(data.googleStatus) || 0;
      // U93: a 429 means Google did not do it yet; a 5xx on a write may have happened at Google, so it is unknown
      if (googleStatus === 429 || data.googleReason === "rate_limited") return { status: "failed", reason: GOOGLE_BUSY };
      if (data.googleReason === "storage_full") return { status: "failed", reason: STORAGE_FULL };
      if (googleStatus >= 500 && WRITES.includes(kind)) return { status: "failed", reason: unknownFor(kind), unknown: true };
      return { status: "failed", reason: `Google이 요청을 거절했어요 (HTTP ${googleStatus || "?"}).` };
    }
    if (response.status === 503) return { status: "failed", reason: data.reason === "oauth_app_not_configured"
      ? "Google 연동 앱이 아직 설정되지 않았어요." : "지금은 처리할 수 없어요. 잠시 뒤 다시 시도해 주세요." };
    return { status: "failed", reason: "지금은 처리할 수 없어요." };
  } catch {
    if (!WRITES.includes(kind)) return { status: "failed", reason: OFFLINE };
    return { status: "failed", reason: unknownFor(kind), unknown: true };
  }
}

/** U67: one request key per draft request. The same draft retried after an unknown answer keeps its key; a definite
 *  answer (done or a refusal) or a changed draft starts a new request with a new key. */
export class DraftRequestKeys {
  private pending: { draft: string; key: string } | null = null;
  keyFor(draft: unknown): string {
    const text = JSON.stringify(draft);
    if (this.pending?.draft !== text) this.pending = { draft: text, key: crypto.randomUUID() };
    return this.pending.key;
  }
  settle(result: ProofResult): void { if (!(result.status === "failed" && result.unknown)) this.pending = null; }
}

// U80: POST /api/student/workspace/attempt. After an unknown answer, whether the server holds what THIS attempt asked
// for (its own idempotency key), so an older receipt is never shown as this attempt's result.
export type AttemptIdentity =
  | { operation: "professorDraft"; requestKey: string }
  | { operation: "driveUpload"; revisionId: string; folderId: string }
  | { operation: "calendarCreate"; eventKey: string };
export type AttemptRead = { status: "found"; remoteId: string } | { status: "absent" | "unreadable" };
export async function readAttempt(identity: AttemptIdentity, fetcher: typeof fetch = fetch): Promise<AttemptRead> {
  try {
    const response = await fetcher("/api/student/workspace/attempt", { ...base, method: "POST",
      headers: { accept: "application/json", "content-type": "application/json" }, body: JSON.stringify(identity),
      signal: AbortSignal.timeout(10_000) });
    const data = response.ok ? await response.json() as { status?: unknown; remoteId?: unknown } : null;
    if (data?.status !== "ok") return { status: "unreadable" };
    if (data.remoteId === null) return { status: "absent" };
    return typeof data.remoteId === "string" && data.remoteId ? { status: "found", remoteId: data.remoteId } : { status: "unreadable" };
  } catch { return { status: "unreadable" }; }
}

export interface CollectedEvent { eventKey: string; label: string }
/** U86: an event the Google Calendar export writes — the one rule the picker offers by. A dated, confirmed event the student
 *  has not set aside (내가 뺌). A 취소 date, a 제안 and an undated event are never written, so they are not offered. */
export function exportableCalendarEvent(e: Record<string, unknown>): boolean {
  const decision = (e.decision as { decision?: unknown } | null | undefined)?.decision;
  return (!!e.date && e.status === "confirmed" && decision !== "dismissed") || studentConfirmed(e) !== null;
}
/** U82: the date and time a student confirmed (내가 확정) on a proposal, while that decision is current; null otherwise. */
function studentConfirmed(e: Record<string, unknown>): { date: string; time: string | null } | null {
  const d = e.decision as { decision?: unknown; date?: unknown; time?: unknown } | null | undefined;
  if (e.status !== "proposed" || e.decisionStale === true || d?.decision !== "confirmed" || typeof d.date !== "string") return null;
  return { date: d.date, time: typeof d.time === "string" ? d.time : null };
}
/** The picker's date: the student's own (labelled 내가 확정) for a date they confirmed, else the event's. */
function when(e: Record<string, unknown>): string {
  const mine = studentConfirmed(e);
  return mine ? `내가 확정 · ${mine.date}${mine.time ? " " + mine.time : ""}` : `${String(e.date)}${e.time ? " " + String(e.time) : ""}`;
}
/** The first page of the student's collected calendar (the same read the calendar view uses). */
export async function listCollectedEvents(fetcher: typeof fetch = fetch): Promise<CollectedEvent[] | null> {
  try {
    const response = await fetcher("/api/student/calendar", { ...base, method: "POST",
      headers: { accept: "application/json", "content-type": "application/json" },
      body: JSON.stringify({ action: "list", requestId: "workspace-" + crypto.randomUUID() }), signal: AbortSignal.timeout(20_000) });
    if (!response.ok) return null;
    const data = await response.json() as { events?: unknown };
    if (!Array.isArray(data.events)) return null;
    return data.events.flatMap((e: Record<string, unknown>) => typeof e?.eventKey === "string" && exportableCalendarEvent(e)
      ? [{ eventKey: e.eventKey, label: `${when(e)} · ${String(e.courseKey ?? "")} · ${String((e.candidate as { text?: unknown } | undefined)?.text ?? "")}` }]
      : []);
  } catch { return null; }
}

const NOTICES: Record<string, string> = {
  connected: "Google 계정을 연결했어요.", denied: "Google 연결을 취소했어요.",
  refused: "연결 요청을 확인하지 못했어요. 다시 시도해 주세요.", failed: "Google이 연결을 거절했어요. 다시 시도해 주세요.",
  unavailable: "Google 연동 앱이 아직 설정되지 않았어요.", sign_in_required: "먼저 학생 계정으로 로그인해 주세요.",
  forbidden: "이 창에서는 연결할 수 없어요.",
};
/** The callback's result from the URL hash "#settings/workspace-<result>"; "" for anything else. */
export function workspaceNotice(hash: string): string {
  const result = /^#settings\/workspace-([a-z_]+)$/.exec(hash)?.[1];
  return result ? NOTICES[result] ?? "" : "";
}

// ---------- pickers (GET/POST /api/student/workspace/pick/*): the inputs a student chooses, never typed ids ----------
export type { DriveFolderChoice, GmailThreadSummary, RecordingChoice };
/** `retry`: whether reading the list again can help (not after a refusal or a forbidden account). */
export type Picked<T> = { status: "ok"; items: T[] } | { status: "failed"; reason: string; retry: boolean; reauth?: true };

async function pick<T>(path: string, key: string, method: "GET" | "POST", fetcher: typeof fetch): Promise<Picked<T>> {
  try {
    const response = await fetcher(`/api/student/workspace/pick/${path}`, { ...base, method,
      headers: { accept: "application/json" }, signal: AbortSignal.timeout(20_000) });
    const data = await response.json().catch(() => ({})) as Record<string, unknown>;
    if (response.ok && data.status === "ok" && Array.isArray(data[key])) return { status: "ok", items: data[key] as T[] };
    if (response.status === 403) return { status: "failed", reason: "이 계정으로는 목록을 볼 수 없어요. 학생 계정으로 다시 로그인해 주세요.", retry: false };
    if (response.status === 409) return { status: "failed", reason: REFUSALS[String(data.code)] ?? "목록을 불러오지 않았어요.", retry: false, ...reauthCode(data) ? { reauth: true as const } : {} };
    if (response.status === 502 && data.googleReason === "storage_full") return { status: "failed", reason: STORAGE_FULL, retry: false };
    if (response.status === 502 && (data.googleReason === "rate_limited" || Number(data.googleStatus) === 429)) return { status: "failed", reason: GOOGLE_BUSY, retry: true };
    if (response.status === 502) return { status: "failed", reason: `Google이 목록 요청을 거절했어요 (HTTP ${Number(data.googleStatus) || "?"}).`, retry: true };
    return { status: "failed", reason: "지금은 목록을 불러올 수 없어요.", retry: true };
  } catch { return { status: "failed", reason: OFFLINE, retry: true }; }
}
/** Recent inbox threads: subject, date and sender name or domain only. */
export const pickThreads = (fetcher: typeof fetch = fetch) => pick<GmailThreadSummary>("threads", "threads", "GET", fetcher);
/** Folders this app created; `create` makes the app folder first when it does not exist yet. */
export const pickFolders = (create = false, fetcher: typeof fetch = fetch) => pick<DriveFolderChoice>("folders", "folders", create ? "POST" : "GET", fetcher);
/** The student's own stored recordings. */
export const pickRecordings = (fetcher: typeof fetch = fetch) => pick<RecordingChoice>("recordings", "recordings", "GET", fetcher);

// ---------- SK03.7: export an SK03 deck to a new Google Slides presentation ----------
// POST /api/student/workspace/slides-export {deck}. "created" means Google made the presentation; whether it matches the
// plan is readback.result, which the caller must show (a FAILED readback is never presented as a clean export).
export interface SlidesLossView { code: string; element: string; detail: string }
export type SlidesExportResult =
  | { status: "created"; url: string; losses: SlidesLossView[]; readback: { result: "PASSED" | "FAILED"; mismatches: string[] } }
  | { status: "failed"; reason: string }
  /** U102: the answer was lost (a thrown fetch, its own timeout included) or an earlier try of this attempt never
   *  recorded its outcome. `url` is the presentation the attempt made, when Google had already named one. */
  | { status: "unknown"; url: string | null };

const SLIDES_URL = /^https:\/\/docs\.google\.com\/presentation\/d\/[A-Za-z0-9_-]{1,200}\/edit$/;
export function parseSlidesExport(raw: unknown): Extract<SlidesExportResult, { status: "created" }> | null {
  if (typeof raw !== "object" || raw === null) return null;
  const { status, url, losses, readback } = raw as Record<string, unknown>;
  const rb = readback as { result?: unknown; mismatches?: unknown } | null;
  if (status !== "ok" || typeof url !== "string" || !SLIDES_URL.test(url) || !Array.isArray(losses) || !rb
    || (rb.result !== "PASSED" && rb.result !== "FAILED") || !Array.isArray(rb.mismatches)
    || !rb.mismatches.every(m => typeof m === "string") || (rb.result === "PASSED") !== (rb.mismatches.length === 0)
    || !losses.every((l: Record<string, unknown> | null) => !!l && typeof l.code === "string" && typeof l.element === "string" && typeof l.detail === "string"))
    return null;
  return { status: "created", url, losses: (losses as SlidesLossView[]).map(l => ({ code: l.code, element: l.element, detail: l.detail })),
    readback: { result: rb.result, mismatches: rb.mismatches as string[] } };
}

/** U102: `attemptKey` names one export intent; sending it again returns what that attempt made, never a second copy. */
export async function exportSlides(deck: unknown, attemptKey: string, fetcher: typeof fetch = fetch): Promise<SlidesExportResult> {
  let response: Response;
  try {
    response = await fetcher("/api/student/workspace/slides-export", { ...base, method: "POST",
      headers: { accept: "application/json", "content-type": "application/json" }, body: JSON.stringify({ deck, attemptKey }),
      signal: AbortSignal.timeout(60_000) });
  } catch { return { status: "unknown", url: null }; }
  try {
    const data = await response.json().catch(() => null) as Record<string, unknown> | null;
    if (response.ok) return parseSlidesExport(data) ?? { status: "failed", reason: "Slides 결과를 읽지 못했어요. Drive에서 직접 확인해 주세요." };
    if (response.status === 401) return { status: "failed", reason: "먼저 학생 계정으로 로그인해 주세요." };
    if (response.status === 403) return { status: "failed", reason: FORBIDDEN_RUN };
    if (response.status === 400) return { status: "failed", reason: "이 발표 자료는 Slides로 옮길 수 없는 형식이에요." };
    if (response.status === 413) return { status: "failed", reason: "발표 자료가 너무 커서 Slides로 옮기지 않았어요. 복습 노트를 나눠서 만들어 주세요." };
    if (response.status === 409 && data?.code === "attempt_unknown")
      return { status: "unknown", url: typeof data.url === "string" && SLIDES_URL.test(data.url) ? data.url : null };
    if (response.status === 409 && data?.code === "attempt_conflict")
      return { status: "failed", reason: "이 내보내기는 다른 발표 자료로 이미 시작됐어요. 새로 내보내기를 눌러 주세요." };
    if (response.status === 409) return { status: "failed", reason: data?.code === "scope_not_granted"
      ? "Drive 권한을 허용하지 않아 Slides를 만들지 않았어요. 설정 · Google Workspace에서 다시 연결해 주세요."
      : REFUSALS[String(data?.code)] ?? "요청을 처리하지 않았어요." };
    if (response.status === 502) return { status: "failed", reason: `Google이 요청을 거절했어요 (HTTP ${Number(data?.googleStatus) || "?"}).` };
    if (response.status === 503) return { status: "failed", reason: data?.reason === "oauth_app_not_configured"
      ? "Google 연동 앱이 아직 설정되지 않았어요." : "지금은 처리할 수 없어요. 잠시 뒤 다시 시도해 주세요." };
    return { status: "failed", reason: "지금은 처리할 수 없어요." };
  } catch { return { status: "unknown", url: null }; }
}
