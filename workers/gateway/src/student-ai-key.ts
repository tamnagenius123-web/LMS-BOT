import type { StudentAiKeyView } from "../../../packages/contracts/src/student-ai-key.js";
import type { StudentModelPlanView } from "../../../packages/contracts/src/student-model-plan.js";
import { readAppSession, sessionCookie } from "./browser-auth.js";
import { authorityBrowserEnv, type AuthorityBindings } from "./durable/authority-env.js";
import { authorityName, isAppTenant } from "./durable/authority-scope.js";
import type { UserSecretStub } from "./durable/user-secret.js";

// The student's own SSU gateway key (BK11):
//   GET  /api/student/ai-key             -> StudentAiKeyView (with a live credit read)
//   POST /api/student/ai-key {key}       -> register, or rotate an existing key; validated before storing
//   POST /api/student/ai-key/disconnect  -> { status: "none" }
//   GET  /api/student/model-plan         -> StudentModelPlanView (model and reasoning level per task tier)
//   POST /api/student/model-plan {plan}  -> the saved view, or 400 when the key cannot use the plan
// The key is accepted once in the POST body and never returned or logged.
const json = (body: unknown, status = 200) =>
  Response.json(body, { status, headers: { "cache-control": "private, no-store" } });
const KEY_SHAPE = /^\S{8,512}$/;

export async function handleStudentAiKey(request: Request, env: AuthorityBindings): Promise<Response> {
  const url = new URL(request.url);
  const action = request.method === "GET" && url.pathname === "/api/student/ai-key" ? "view"
    : request.method === "POST" && url.pathname === "/api/student/ai-key" ? "connect"
    : request.method === "POST" && url.pathname === "/api/student/ai-key/disconnect" ? "disconnect"
    : request.method === "GET" && url.pathname === "/api/student/model-plan" ? "plan"
    : request.method === "POST" && url.pathname === "/api/student/model-plan" ? "set_plan" : null;
  if (!action) return json({ status: "not_found" }, 404);
  const origin = request.headers.get("origin"), site = request.headers.get("sec-fetch-site");
  // Reads tolerate an absent Origin like the other student reads; every write requires the exact origin.
  const read = action === "view" || action === "plan";
  if (url.protocol !== "https:" || (read ? origin !== null && origin !== url.origin : origin !== url.origin)
    || (site !== null && site !== "same-origin" && site !== "none")) return json({ status: "forbidden" }, 403);
  if (url.search || (action !== "connect" && action !== "set_plan" && request.body !== null)) return json({ status: "bad_request" }, 400);
  let key: string | null = null;
  if (action === "connect") {
    const body = await request.json().catch(() => null) as { key?: unknown } | null;
    if (!body || typeof body.key !== "string" || Object.keys(body).length !== 1 || !KEY_SHAPE.test(body.key.trim()))
      return json({ status: "bad_request", reason: "a gateway API key is required" }, 400);
    key = body.key.trim();
  }
  let plan: unknown = null;
  if (action === "set_plan") {
    const body = await request.json().catch(() => null) as { plan?: unknown } | null;
    if (!body || typeof body !== "object" || Object.keys(body).length !== 1 || !body.plan) return json({ status: "bad_request" }, 400);
    plan = body.plan;
  }
  const token = sessionCookie(request);
  if (!token) return json({ status: "sign_in_required" }, 401);
  try {
    const sessions = authorityBrowserEnv(env).APP_SESSIONS;
    if (!sessions || !env.USER_SECRET) return json({ status: "unavailable" }, 503);
    const session = await readAppSession(token, sessions);
    if (!session) return json({ status: "sign_in_required" }, 401);
    // An app account holds its own key: a Google sign-in (DESIGN §6.1) may store it before the school is connected.
    if (!isAppTenant(session.tenantId) || !session.enabledCapabilities.includes("read-source"))
      return json({ status: "forbidden" }, 403);
    const stub: UserSecretStub = env.USER_SECRET.get(env.USER_SECRET.idFromName(await authorityName("secret", session.tenantId)));
    if (action === "plan" || action === "set_plan") {
      const planView: StudentModelPlanView | null = action === "plan"
        ? await stub.studentModelPlanView(session.tenantId, session.userId)
        : await stub.studentModelPlanSet(session.tenantId, session.userId, plan);
      return planView ? json(planView) : json({ status: "bad_request", reason: "the key cannot use this model plan" }, 400);
    }
    const view: StudentAiKeyView = action === "connect" ? await stub.studentAiKeyConnect(session.tenantId, session.userId, key!)
      : action === "disconnect" ? await stub.studentAiKeyDisconnect(session.tenantId, session.userId)
      : await stub.studentAiKeyView(session.tenantId, session.userId);
    return json(view);
  } catch {
    // Exception text may carry request material; none of it reaches the response.
    return json({ status: "unavailable" }, 503);
  }
}
