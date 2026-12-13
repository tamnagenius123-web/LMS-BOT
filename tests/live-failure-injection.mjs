// DP04.8 / DP04.9 shared helper: inject one failure mode at the network boundary of the built live app (Playwright route
// interception), with every other student endpoint answering like DP04.6's `full` scenario
// (apps/web/scripts/check-scenarios.mjs). Synthetic data only; nothing leaves the page's origin.
//
//   const net = await mountLiveApp(context, { html, origin });   // serves dist/index.html + the full scenario
//   net.fail(["/api/student/inbox"], "503");                       // from now on those paths answer 503
//   net.fail(paths, "empty", () => ({ ... }));                     // an empty-but-valid 200 body for those paths
//   net.heal();                                                    // everything answers normally again
//   net.calls                                                      // ["GET /api/student/connection", ...]
//
// Modes: "401" | "403" | "409" | "503" (JSON bodies carry LEAK_SENTINEL, which must never reach the page),
// "timeout" (the request fails as timed out), "offline" (fails as disconnected), "hang" (never answers; for checking
// that a surface does not wait forever behind its own client timeout), "empty" (200 with the body you give).
import { SCENARIOS } from "../apps/web/scripts/check-scenarios.mjs";

export const FAILURE_MODES = ["401", "403", "409", "503", "timeout", "offline", "empty"];
/** DP04.46: modes a check runs only for the groups that opt in. "hang" holds a request until the surface's own client
 *  timeout gives up, so it is slow, and a surface without one would wait forever: each group opts in once it has one. */
export const OPT_IN_MODES = ["hang"];
/** Text that stands for a raw error body, a key and a tenant id: it must never be on the page. */
export const LEAK_SENTINEL = "LEAK-app:tenant-9f2 sk_test_DO_NOT_SHOW";
export const leaked = text => text.includes("LEAK-") || text.includes("sk_test");
/** A loading sentence: none may be left once every request answered (no unbounded spinner). */
export const LOADING = /확인하고 있어요|읽고 있어요|불러오는 중|만들고 있어요|준비하고 있어요/;

const STATUS = { 401: "sign_in_required", 403: "forbidden", 409: "conflict", 503: "unavailable" };

/** Serves the built app at `origin` over the full scenario; returns the failure switch. `scenario` may be another
 *  check-scenarios.mjs scenario name; `answer(method, path, body, query)` may answer first (return [status, json]). */
export async function mountLiveApp(context, { html, origin, scenario = "full", answer } = {}) {
  const base = SCENARIOS[scenario], state = base.make?.() ?? {};
  const failing = { paths: [], mode: null, empty: null };
  const calls = [];
  await context.route("**/*", async route => {
    const request = route.request(), url = new URL(request.url());
    if (url.origin !== origin) return route.abort();
    if (url.pathname === "/") return route.fulfill({ status: 200, contentType: "text/html", body: html });
    calls.push(`${request.method()} ${url.pathname}`);
    if (failing.mode && failing.paths.some(p => url.pathname === p || (p.endsWith("*") && url.pathname.startsWith(p.slice(0, -1))))) {
      const mode = failing.mode;
      if (mode === "timeout") return route.abort("timedout");
      if (mode === "offline") return route.abort("internetdisconnected");
      if (mode === "hang") return new Promise(() => {});
      if (mode === "empty") return route.fulfill({ json: failing.empty?.(request) ?? {} });
      return route.fulfill({ status: Number(mode), json: { status: STATUS[mode], detail: LEAK_SENTINEL, error: LEAK_SENTINEL } });
    }
    let body = null; try { body = request.postDataJSON(); } catch { /* not JSON */ }
    const own = answer?.(request.method(), url.pathname, body, url.searchParams) ?? state.api?.(request.method(), url.pathname, body, url.searchParams);
    const [status, json] = own ?? (url.pathname === "/api/student/connection" ? base.connection
      : url.pathname === "/api/student/overview" ? base.overview : base.other);
    return route.fulfill({ status, json });
  });
  return {
    calls,
    fail(paths, mode, empty) { failing.paths = paths; failing.mode = mode; failing.empty = empty ?? null; },
    heal() { failing.paths = []; failing.mode = null; failing.empty = null; },
  };
}
