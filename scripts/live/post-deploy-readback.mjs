#!/usr/bin/env node
// DEP01 post-deploy readback, for the OWNER to run after a redeploy
// (docs/deploy/REDEPLOY.md step 6). Agents do not run it against production.
//
//   node scripts/live/post-deploy-readback.mjs <gateway origin> [--worker digest=<origin>] ...
//
// GET only, never a cookie or credential, redirects reported and not followed.
// Checks: each Worker's /health; the web index under the DP04.24 production
// security headers; a sample of /api/student routes answering 401 with no-store
// without a session; the Google connect route answering a no-store 303 back to
// the app. Without a session that route answers sign_in_required before it
// looks at the Google configuration, so configuration is reported as not
// observable here rather than guessed. Prints a table; exit code 1 on any fail.

const WORKERS = ["gateway", "collector", "digest", "media", "study"];
const STUDENT_401 = ["/api/student/overview", "/api/student/usage", "/api/student/tasks"];

// The origins to read. Domain Workers on workers.dev are derived from a
// lms-bot-gateway.<account>.workers.dev origin; the collector has
// workers_dev = false and is reached only through the gateway.
export function targetsFor(gatewayOrigin, overrides) {
  const gateway = new URL(gatewayOrigin);
  if (gateway.protocol !== "https:" || gateway.pathname !== "/" || gateway.search) throw new Error("gateway origin must be a bare https origin");
  const derived = (worker) => gateway.hostname.startsWith("lms-bot-gateway.")
    ? `https://${gateway.hostname.replace(/^lms-bot-gateway\./, `lms-bot-${worker}.`)}` : null;
  return {
    gateway: gateway.origin,
    health: WORKERS.map(worker => ({ worker, origin: worker === "gateway" ? gateway.origin
      : worker === "collector" ? null : overrides[worker] ? new URL(overrides[worker]).origin : derived(worker) })),
  };
}

const get = (fetchImpl, url) => fetchImpl(url, { method: "GET", redirect: "manual", credentials: "omit", headers: { accept: "*/*" } });
const row = (check, target, expected, observed, result) => ({ check, target, expected, observed, result });

function securityHeaderProblems(response) {
  const problems = [], csp = new Map((response.headers.get("content-security-policy") ?? "").split(";")
    .map(part => part.trim()).filter(Boolean).map(part => { const [name, ...sources] = part.split(/\s+/); return [name, sources]; }));
  const exact = { "default-src": "'none'", "connect-src": "'self'", "frame-ancestors": "'none'", "object-src": "'none'",
    "base-uri": "'none'", "form-action": "'self'" };
  for (const [name, value] of Object.entries(exact)) if (csp.get(name)?.join(" ") !== value) problems.push(name);
  const scripts = csp.get("script-src") ?? [];
  if (!scripts.length || !scripts.every(source => /^'sha256-[A-Za-z0-9+/=]+'$/.test(source))) problems.push("script-src");
  const header = (name, value) => { if (response.headers.get(name) !== value) problems.push(name); };
  header("referrer-policy", "no-referrer"); header("x-content-type-options", "nosniff"); header("x-frame-options", "DENY");
  const permissions = response.headers.get("permissions-policy") ?? "";
  if (!["microphone=(self)", "camera=()", "geolocation=()", "payment=()"].every(rule => permissions.includes(rule))) problems.push("permissions-policy");
  return problems;
}
const noStore = (response) => /\bno-store\b/.test(response.headers.get("cache-control") ?? "");

export async function readback(targets, fetchImpl) {
  const rows = [];
  const attempt = async (check, target, expected, judge) => {
    try { rows.push(row(check, target, expected, ...await judge())); }
    catch { rows.push(row(check, target, expected, "request failed", "fail")); }
  };
  for (const { worker, origin } of targets.health) {
    if (!origin) { rows.push(row(`health ${worker}`, "-", "200 ok", worker === "collector"
      ? "not public (workers_dev = false); reached through the gateway" : "no public origin given", "skip")); continue; }
    await attempt(`health ${worker}`, `${origin}/health`, "200 ok", async () => {
      const response = await get(fetchImpl, `${origin}/health`), body = await response.json().catch(() => null);
      return [`${response.status} ${body?.status ?? "?"}`, response.status === 200 && body?.status === "ok" ? "pass" : "fail"];
    });
  }
  await attempt("web index security headers", `${targets.gateway}/`, "200 text/html, DP04.24 headers", async () => {
    const response = await get(fetchImpl, `${targets.gateway}/`), problems = securityHeaderProblems(response);
    const html = /^text\/html\b/.test(response.headers.get("content-type") ?? "");
    return [`${response.status}${problems.length ? ", missing or wrong: " + problems.join(" ") : ""}`,
      response.status === 200 && html && !problems.length ? "pass" : "fail"];
  });
  for (const path of STUDENT_401) await attempt(`student ${path}`, targets.gateway + path, "401 no-store", async () => {
    const response = await get(fetchImpl, targets.gateway + path);
    return [`${response.status} ${response.headers.get("cache-control") ?? "(no cache-control)"}`,
      response.status === 401 && noStore(response) ? "pass" : "fail"];
  });
  await attempt("google connect", `${targets.gateway}/api/student/workspace/connect`, "303 no-store to the app", async () => {
    const response = await get(fetchImpl, `${targets.gateway}/api/student/workspace/connect`);
    const location = response.headers.get("location") ?? "", result = /#settings\/workspace-([a-z_]+)$/.exec(location)?.[1];
    const back = response.status === 303 && noStore(response) && location.startsWith(targets.gateway + "/") && !!result;
    return [`${response.status} ${result ?? location}${result === "sign_in_required"
      ? " (configuration not observable without a session)" : ""}`,
      back && ["sign_in_required", "unavailable"].includes(result) ? "pass" : "fail"];
  });
  return rows;
}

function table(rows) {
  const columns = ["check", "result", "observed", "expected", "target"];
  const width = columns.map(c => Math.max(c.length, ...rows.map(r => String(r[c]).length)));
  const line = values => values.map((v, i) => String(v).padEnd(width[i])).join(" | ");
  return [line(columns), width.map(w => "-".repeat(w)).join("-|-"), ...rows.map(r => line(columns.map(c => r[c])))].join("\n");
}

if (import.meta.url === `file://${process.argv[1]}`) {
  const [origin, ...rest] = process.argv.slice(2), overrides = {};
  for (let i = 0; i < rest.length; i += 2) {
    const [worker, value] = (rest[i] === "--worker" ? rest[i + 1] ?? "" : "").split("=");
    if (!WORKERS.includes(worker) || !value) { console.error("usage: post-deploy-readback.mjs <gateway origin> [--worker <name>=<origin>]..."); process.exit(2); }
    overrides[worker] = value;
  }
  let targets;
  try { targets = targetsFor(origin ?? "", overrides); } catch {
    console.error("usage: post-deploy-readback.mjs <https gateway origin> [--worker <name>=<origin>]..."); process.exit(2);
  }
  const rows = await readback(targets, (url, init) => fetch(url, init));
  console.log(table(rows));
  process.exit(rows.some(r => r.result === "fail") ? 1 : 0);
}
