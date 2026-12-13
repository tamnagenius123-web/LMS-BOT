import { z } from "zod";
import type { QuizAttemptInput } from "../../../packages/contracts/src/exam-prep.js";
import type { QuizAnswerResult } from "../../../packages/vault/src/quiz-attempts.js";
import { readAppSession, sessionCookie, type BrowserAuthEnv } from "./browser-auth.js";

// SK05.3: POST /api/student/quiz-attempts. The signed-in student (same origin, read-source capability) answers one item
// of a board quiz saved in their own store; the server scores the chosen option, stores the response once per attempt
// key and only then returns the reveal. No model call, no learner-memory write.
const id = z.string().min(1).max(256);
const attempt = z.strictObject({ quizId: id, itemId: id, itemRevision: z.string().regex(/^[a-f0-9]{64}$/),
  sourceRevision: z.string().regex(/^[a-f0-9]{64}$/), choice: z.int().min(0).max(31).nullable(), hintShown: z.boolean(),
  attemptKey: z.string().min(1).max(256).refine(k => k.trim().length > 0) });
export type QuizAttemptPort = (owner: { tenantId: string; userId: string }, input: QuizAttemptInput) => Promise<QuizAnswerResult>;

export async function handleStudentQuizAttempt(request: Request, sessions: BrowserAuthEnv["APP_SESSIONS"], port?: QuizAttemptPort) {
  const reply = (status: number, value: unknown = null) => Response.json(value, { status, headers: { "cache-control": "private, no-store" } });
  const url = new URL(request.url);
  if (url.protocol !== "https:" || request.headers.get("origin") !== url.origin || url.search) return reply(403);
  const token = sessionCookie(request);
  if (!token) return reply(401);
  if (!sessions || !port) return reply(503);
  try {
    const actor = await readAppSession(token, sessions);
    if (!actor) return reply(401);
    if (!actor.enabledCapabilities.includes("read-source")) return reply(403);
    let body: unknown;
    try { body = await request.json(); } catch { return reply(400); }
    const input = attempt.safeParse(body);
    if (!input.success) return reply(400);
    const result = await port({ tenantId: actor.tenantId, userId: actor.userId }, input.data);
    if (result.status === "refused")
      return reply(result.reason === "stale" ? 409 : result.reason === "not_found" ? 404 : 400, { status: "refused", reason: result.reason });
    return reply(200, { status: result.status, reveal: result.reveal, hintShown: result.entry.hintShown });
  } catch { return reply(503); }
}
