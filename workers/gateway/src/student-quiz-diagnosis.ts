import type { QuizDiagnosis } from "../../../packages/contracts/src/exam-prep.js";
import { readAppSession, sessionCookie, type BrowserAuthEnv } from "./browser-auth.js";

// SK07.1: GET /api/student/quiz-diagnosis. The signed-in student's own provisional diagnosis (item-level feedback and
// provisional topic hypotheses with their uncertainty) from their own QuizAttempts store. Read only: same origin, a
// session cookie, the read-source capability, no query string or body, private no-store. No model call, no memory write.
export type QuizDiagnosisPort = (owner: { tenantId: string; userId: string }) => Promise<QuizDiagnosis>;

export async function handleStudentQuizDiagnosis(request: Request, sessions: BrowserAuthEnv["APP_SESSIONS"], port?: QuizDiagnosisPort) {
  const reply = (status: number, value: unknown = null) => Response.json(value, { status, headers: { "cache-control": "private, no-store" } });
  const url = new URL(request.url), origin = request.headers.get("origin"), site = request.headers.get("sec-fetch-site");
  if (url.protocol !== "https:" || (origin !== null && origin !== url.origin) || (site !== null && site !== "same-origin" && site !== "none"))
    return reply(403);
  if (request.method !== "GET" || url.search || request.body !== null) return reply(400);
  const token = sessionCookie(request);
  if (!token) return reply(401);
  if (!sessions || !port) return reply(503);
  try {
    const actor = await readAppSession(token, sessions);
    if (!actor) return reply(401);
    if (!actor.enabledCapabilities.includes("read-source")) return reply(403);
    return reply(200, await port({ tenantId: actor.tenantId, userId: actor.userId }));
  } catch { return reply(503); }
}
