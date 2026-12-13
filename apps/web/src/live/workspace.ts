// GW06.2: the live Google Workspace read for the 설정 pane. GET /api/student/workspace-proof answers one status per
// proof operation from what the gateway recorded; this module parses it strictly and words it. Nothing here can show
// a state the server did not report: an unreadable answer is "확인할 수 없어요", never a guessed status.
import {
  OPERATIONS, type WorkspaceOperationStatus, type WorkspaceProofStatusResponse, type WorkspaceStatusReason,
} from "../../../../packages/contracts/src/workspace-proof-status.js";
import type { Availability } from "../core/types.js";
import { workspaceStatusRows, type WorkspaceStatusRow } from "../workspace/status-panel.js";

export type WorkspaceRead = { status: "ready"; value: WorkspaceProofStatusResponse }
  | { status: "loading" | "signed-out" | "unavailable" };

/** Fired after a disconnect so the live source reads the status again. */
export const WORKSPACE_CHANGED = "lms:workspace-changed";

const STATUSES = ["verified", "synthetic", "missing", "revoked", "unavailable"];
const REASONS: Record<WorkspaceStatusReason, string> = {
  oauth_app_not_configured: "Google 연동 앱이 아직 설정되지 않았어요.",
  not_connected: "Google 계정이 연결되지 않았어요.",
  revoked: "연결 권한을 철회했어요.",
  reauth_required: "Google 연결을 다시 해야 해요.",
  scope_not_granted: "이 작업 권한을 허용하지 않았어요.",
  no_receipt: "연결됐지만 아직 실행한 기록이 없어요.",
  synthetic_run: "합성 데모로만 실행했어요.",
  receipt: "Google에서 받은 실행 기록이 있어요.",
};

export function parseWorkspaceProof(raw: unknown): WorkspaceProofStatusResponse | null {
  if (typeof raw !== "object" || raw === null) return null;
  const { status, operations } = raw as { status?: unknown; operations?: unknown };
  if (status !== "ok" || !Array.isArray(operations) || operations.length !== OPERATIONS.length) return null;
  const parsed = operations.map((o: unknown, i): WorkspaceOperationStatus | null => {
    const op = o as Record<string, unknown> | null;
    return op && op.operation === OPERATIONS[i] && STATUSES.includes(op.status as string) && (op.reason as string) in REASONS
      && (op.recordedAt === null || typeof op.recordedAt === "number") && (op.remoteId === null || typeof op.remoteId === "string")
      ? op as unknown as WorkspaceOperationStatus : null;
  });
  return parsed.every(Boolean) ? { status: "ok", operations: parsed as WorkspaceOperationStatus[] } : null;
}

export async function loadWorkspaceProof(fetcher: typeof fetch = fetch): Promise<WorkspaceRead> {
  try {
    const response = await fetcher("/api/student/workspace-proof", {
      method: "GET", credentials: "same-origin", cache: "no-store", redirect: "error",
      headers: { accept: "application/json" }, signal: AbortSignal.timeout(10_000),
    });
    if (response.status === 401) return { status: "signed-out" };
    const value = response.ok ? parseWorkspaceProof(await response.json()) : null;
    return value ? { status: "ready", value } : { status: "unavailable" };
  } catch { return { status: "unavailable" }; }
}

/** Revokes the owner's grant (locally first, then at Google) and asks the live source to read the status again. */
export async function disconnectWorkspace(fetcher: typeof fetch = fetch, target: EventTarget = globalThis): Promise<boolean> {
  try {
    const response = await fetcher("/api/student/workspace/disconnect", {
      method: "POST", credentials: "same-origin", cache: "no-store", redirect: "error",
      headers: { accept: "application/json" }, signal: AbortSignal.timeout(10_000),
    });
    return response.ok;
  } catch { return false; } finally { target.dispatchEvent(new Event(WORKSPACE_CHANGED)); }
}

export interface WorkspaceView {
  availability: Availability;
  rows: (WorkspaceStatusRow & { reason: string })[];
  /** none: no Google OAuth app (nothing to press) · available: can connect · connected: can disconnect. */
  connect: "none" | "available" | "connected";
  /** The result the gateway's callback reported in the URL (#settings/workspace-<result>), worded; "" when none. */
  notice: string;
}

const NOTICES: Record<string, string> = {
  connected: "Google 계정을 연결했어요.", denied: "Google 연결을 취소했어요.",
  refused: "연결 요청을 확인하지 못했어요. 다시 시도해 주세요.", failed: "Google이 연결을 거절했어요. 다시 시도해 주세요.",
  unavailable: "Google 연동 앱이 아직 설정되지 않았어요.", sign_in_required: "먼저 학생 계정으로 로그인해 주세요.",
  forbidden: "이 창에서는 연결할 수 없어요.",
};
/** The callback's result from a route sub such as "workspace-connected"; "" for anything else. */
export function workspaceNotice(sub: string | null | undefined): string {
  const result = sub?.startsWith("workspace-") ? sub.slice("workspace-".length) : "";
  return NOTICES[result] ?? "";
}

export function workspaceView(read: WorkspaceRead | undefined, notice = ""): WorkspaceView {
  if (read?.status !== "ready") {
    const reasons = { loading: "Google 연결 상태를 확인하고 있어요.", "signed-out": "로그인하면 Google 연결 상태를 볼 수 있어요.",
      unavailable: "지금은 Google 연결 상태를 확인할 수 없어요." };
    const status = read?.status ?? "unavailable";
    return { availability: { state: status === "loading" ? "loading" : "unavailable", reason: reasons[status] }, rows: [], connect: "none", notice };
  }
  const ops = read.value.operations;
  const rows = workspaceStatusRows(Object.fromEntries(ops.map(o => [o.operation, o.status])))
    .map((row, i) => ({ ...row, reason: REASONS[ops[i]!.reason] }));
  const configured = ops.some(o => o.reason !== "oauth_app_not_configured");
  const connected = ops.some(o => ["receipt", "no_receipt", "scope_not_granted", "reauth_required"].includes(o.reason));
  return { availability: { state: "ok", reason: "" }, rows, connect: !configured ? "none" : connected ? "connected" : "available", notice };
}

/** Preview: the four operations as a synthetic demo, never as a real connection. */
export function workspacePreview(): WorkspaceView {
  return { availability: { state: "ok", reason: "" }, connect: "none", notice: "",
    rows: workspaceStatusRows({ driveUpload: "synthetic", gmailRead: "synthetic", professorDraft: "synthetic", calendarCreate: "synthetic" })
      .map(row => ({ ...row, reason: "미리보기 · 합성 데이터예요." })) };
}
