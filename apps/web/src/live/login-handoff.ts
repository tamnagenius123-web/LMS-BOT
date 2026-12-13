import type { HandoffView } from "../../../../packages/contracts/src/login-handoff.js";

// Thin live client for the school-login handoff (issue #833). It only
// reads the lease and posts resume or cancel; the DP04.5 lane mounts it
// in its needs_user_action / reauth guidance. Resume reports the
// server's verdict as is: "resumed" only when the server verified the
// connection, "not_verified" otherwise (including while live LMS
// verification is not bound). The proof is sent once and never kept.

export type HandoffRead = { status: "ready"; handoff: HandoffView } | { status: "unavailable" };
export type HandoffAction = { status: "open" | "resumed" | "not_verified" | "cancelled" | "expired" | "not_open" | "no_handoff"; handoff: HandoffView }
  | { status: "unavailable" };

const base = "/api/student/login-handoff";
const init = (method: string, body?: unknown): RequestInit => ({
  method, credentials: "same-origin", cache: "no-store", redirect: "error", signal: AbortSignal.timeout(15_000),
  headers: body === undefined ? { accept: "application/json" } : { accept: "application/json", "content-type": "application/json" },
  ...(body === undefined ? {} : { body: JSON.stringify(body) }),
});

const isView = (v: unknown): v is HandoffView =>
  typeof v === "object" && v !== null && typeof (v as { state?: unknown }).state === "string";

export async function loadLoginHandoff(fetcher: typeof fetch = fetch): Promise<HandoffRead> {
  try {
    const response = await fetcher(base, init("GET"));
    const body: unknown = response.ok ? await response.json() : null;
    return isView(body) ? { status: "ready", handoff: body } : { status: "unavailable" };
  } catch { return { status: "unavailable" }; }
}

const ACTION_STATUSES = new Set(["open", "resumed", "not_verified", "cancelled", "expired", "not_open", "no_handoff"]);

// "open": the student chooses to finish the school login after a
// needs_user_action outcome (the connect response itself stores nothing).
export async function requestLoginHandoff(action: "open" | "resume" | "cancel", fetcher: typeof fetch = fetch,
  credentials?: { loginId: string; password: string }): Promise<HandoffAction> {
  try {
    const body = action === "resume" ? { kind: "credentials", ...credentials } : {};
    const response = await fetcher(action === "open" ? base : `${base}/${action}`, init("POST", body));
    const reply = await response.json().catch(() => null) as { status?: unknown; handoff?: unknown } | null;
    const status = typeof reply?.status === "string" && ACTION_STATUSES.has(reply.status) ? reply.status as Exclude<HandoffAction["status"], "unavailable"> : null;
    return status && isView(reply?.handoff) ? { status, handoff: reply.handoff } : { status: "unavailable" };
  } catch { return { status: "unavailable" }; }
}
