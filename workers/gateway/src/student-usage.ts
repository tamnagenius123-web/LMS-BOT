import { parseStudentUsage } from "../../../packages/contracts/src/student-usage.js";
import { readAppSession, sessionCookie } from "./browser-auth.js";
import { authorityBrowserEnv, readAuthorityUsage, type AuthorityBindings } from "./durable/authority-env.js";

const seoulDay = new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Seoul", year: "numeric", month: "2-digit", day: "2-digit" });
const json = (body: unknown, status = 200) =>
  Response.json(body, { status, headers: { "cache-control": "private, no-store" } });

export async function handleStudentUsage(request: Request, env: AuthorityBindings): Promise<Response> {
  const url = new URL(request.url);
  const origin = request.headers.get("origin"), site = request.headers.get("sec-fetch-site");
  if (url.protocol !== "https:" || (origin !== null && origin !== url.origin)
    || (site !== null && site !== "same-origin" && site !== "none")) return json({ status: "forbidden" }, 403);
  if (url.search || request.body !== null) return json({ status: "bad_request" }, 400);
  const token = sessionCookie(request);
  if (!token) return json({ status: "sign_in_required" }, 401);
  try {
    const sessions = authorityBrowserEnv(env).APP_SESSIONS;
    if (!sessions) return json({ status: "unavailable" }, 503);
    const session = await readAppSession(token, sessions);
    if (!session) return json({ status: "sign_in_required" }, 401);
    if (!session.studentMemoryVerified || !session.enabledCapabilities.includes("read-source"))
      return json({ status: "forbidden" }, 403);
    const day = seoulDay.format(new Date());
    const usage = parseStudentUsage(await readAuthorityUsage(env, session.tenantId, session.userId, day));
    if (usage?.day !== day) return json({ status: "unavailable" }, 503);
    const current = await readAppSession(token, sessions);
    if (!current) return json({ status: "sign_in_required" }, 401);
    if (current.tenantId !== session.tenantId || current.userId !== session.userId
      || !current.studentMemoryVerified || !current.enabledCapabilities.includes("read-source"))
      return json({ status: "forbidden" }, 403);
    return json(usage);
  } catch {
    return json({ status: "unavailable" }, 503);
  }
}
