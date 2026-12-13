import { parseStudentUsage } from "../../../packages/contracts/src/student-usage.js";
import { buildRunHistory, RUN_HISTORY_DAYS, RUN_HISTORY_LIMIT } from "../../../packages/vault/src/run-history.js";
import { readAppSession, sessionCookie } from "./browser-auth.js";
import { authorityBrowserEnv, readAuthorityPaidRequests, readAuthorityUsage, type AuthorityBindings } from "./durable/authority-env.js";
import { ownerRuntime } from "./durable/runtime-scope.js";

const seoulDay = new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Seoul", year: "numeric", month: "2-digit", day: "2-digit" });
const json = (body: unknown, status = 200) =>
  Response.json(body, { status, headers: { "cache-control": "private, no-store" } });
const daysBefore = (day: string, days: number) =>
  new Date(Date.parse(day + "T00:00:00Z") - days * 86_400_000).toISOString().slice(0, 10);

/** TF01.1: GET /api/student/runs — the signed-in student's own recent runs and today's reconciled total. */
export async function handleStudentRunHistory(request: Request, env: AuthorityBindings): Promise<Response> {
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
    // The owner comes from the session only; no query, header or body can name another student.
    const owner = { tenantId: session.tenantId, userId: session.userId };
    const runtime = env.USER_RUNTIME && await ownerRuntime(env.USER_RUNTIME, owner);
    if (!runtime?.taskRunHistory) return json({ status: "unavailable" }, 503);
    const day = seoulDay.format(new Date()), since = daysBefore(day, RUN_HISTORY_DAYS - 1);
    // TF01.2: before reading, ask the student's ledger about linked requests not yet settled and append its answer
    // as settlement events (idempotent; nothing is dispatched, so no paid retry can come from a read).
    const pending = await runtime.taskRunPending?.(owner, since) ?? [];
    if (pending.length && runtime.recordTaskSettlements)
      await runtime.recordTaskSettlements(owner, await readAuthorityPaidRequests(env, owner.tenantId, owner.userId, pending.slice(0, 200)));
    const { attempts, rollup } = await runtime.taskRunHistory(owner, day, since, RUN_HISTORY_LIMIT);
    const usage = parseStudentUsage(await readAuthorityUsage(env, owner.tenantId, owner.userId, day));
    if (usage?.day !== day) return json({ status: "unavailable" }, 503);
    const history = buildRunHistory(day, attempts, rollup, usage);
    const current = await readAppSession(token, sessions);
    if (!current) return json({ status: "sign_in_required" }, 401);
    if (current.tenantId !== owner.tenantId || current.userId !== owner.userId
      || !current.studentMemoryVerified || !current.enabledCapabilities.includes("read-source"))
      return json({ status: "forbidden" }, 403);
    return json(history);
  } catch {
    return json({ status: "unavailable" }, 503);
  }
}
