// The student's own SSU gateway (BAZE) key, over the student AI-key routes (BK11 #959):
//   GET  /api/student/ai-key             → the key's state (a live credit read on the gateway)
//   POST /api/student/ai-key {key}       → registers, or rotates when one exists; a rejected key stores nothing
//   POST /api/student/ai-key/disconnect  → {status:"none"}
// The view mirrors packages/contracts/src/student-ai-key.ts. Settings is the only consumer, so the state stays pane-local (no ViewModel field until a second consumer appears).
// The key is sent once in the POST body and is never returned, logged or kept here.
import { z } from "zod";
import type { StudentAiCredits, StudentAiKeyView } from "../../../../packages/contracts/src/student-ai-key.js";

export type AiCredits = StudentAiCredits;
/** The key's state: the server's StudentAiKeyView plus the pane's client-only `not-ready`, `checking`,
 *  `session_expired` (DP04.19: the app session ended between opening the pane and sending; nothing was sent or stored)
 *  and `no_answer` (U112: our own server did not answer, so whether a key is stored is unknown; the server's
 *  `unreachable` is its own answer that the school gateway could not be reached). */
export type AiKeyState = StudentAiKeyView | { status: "not-ready"; reason: string } | { status: "checking" } | { status: "session_expired" }
  | { status: "no_answer" };

const credits = z.object({ remaining: z.number().nonnegative(), quota: z.number().positive().nullable(), renews: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).nullable() });
const models = z.array(z.string().min(1).max(80)).max(8);
const view = z.discriminatedUnion("status", [
  z.object({ status: z.literal("none") }),
  z.object({ status: z.literal("invalid"), reason: z.string().max(300).nullable() }),
  z.object({ status: z.literal("reauth_required") }),
  z.object({ status: z.literal("unreachable") }),
  z.object({ status: z.literal("connected"), models, credits: credits.nullable() }),
  z.object({ status: z.literal("budget_wait"), models, credits }),
]) satisfies z.ZodType<StudentAiKeyView>; // the contract's view (BK11 #959); a drift fails the typecheck

const SIGNED_OUT: AiKeyState = { status: "not-ready", reason: "학생 계정에 로그인하면 키를 등록할 수 있어요" };
const FORBIDDEN: AiKeyState = { status: "not-ready", reason: "이 계정은 게이트웨이 키를 등록할 수 없어요" };
const MISSING: AiKeyState = { status: "not-ready", reason: "게이트웨이 키 연결 기능은 아직 준비 중이에요" };

const EXPIRED: AiKeyState = { status: "session_expired" };
const NO_ANSWER: AiKeyState = { status: "no_answer" };

/** `action`: a POST the student pressed, so a 401 means the session ended under it (not a page opened signed out). */
async function call(path: string, init: RequestInit, fetcher: typeof fetch, action = false): Promise<AiKeyState> {
  try {
    const response = await fetcher(path, { credentials: "same-origin", cache: "no-store", redirect: "error",
      signal: AbortSignal.timeout(15_000), ...init, headers: { accept: "application/json", ...(init.body ? { "content-type": "application/json" } : {}) } });
    if (response.status === 401) return action ? EXPIRED : SIGNED_OUT;
    if (response.status === 403) return FORBIDDEN;
    if (response.status === 404) return MISSING;
    if (response.status === 400) return { status: "invalid", reason: "키 형식을 확인해 주세요 · 공백 없이 8자 이상이에요" };
    if (!response.ok) return NO_ANSWER;
    const parsed = view.safeParse(await response.json());
    return parsed.success ? parsed.data : NO_ANSWER;
  } catch { return NO_ANSWER; }
}

export const readAiKey = (fetcher: typeof fetch = fetch) => call("/api/student/ai-key", { method: "GET" }, fetcher);
/** Sends the key once; the caller has already emptied the field. */
export const sendAiKey = (key: string, fetcher: typeof fetch = fetch) =>
  call("/api/student/ai-key", { method: "POST", body: JSON.stringify({ key }) }, fetcher, true);
export const disconnectAiKey = (fetcher: typeof fetch = fetch) => call("/api/student/ai-key/disconnect", { method: "POST" }, fetcher, true);
