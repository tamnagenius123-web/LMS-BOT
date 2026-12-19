// Local LMS-BOT: the real gateway, collector, digest and study workers in one Node process, served at
// http://localhost:8787 for a person to try end to end (Google sign-in → AI key → school login → collection).
//   node --import tsx scripts/local/server.ts            (after `pnpm --filter @lms-bot/web build`)
// Secrets come only from the environment or a gitignored .dev.vars file (GOOGLE_OAUTH_CLIENT_SECRET); the local vault
// key is made on first run in .local/master.key. See scripts/local/README.md.
import { createServer } from "node:http";
import { existsSync, mkdirSync, readFileSync, statSync } from "node:fs";
import { join, resolve } from "node:path";
import gateway, { type GatewayEnv } from "../../workers/gateway/src/index.js";
import { withStudentWeb } from "../../workers/gateway/src/web-serving.js";
import { collectorService, type CollectorEnv } from "../../workers/collector/src/index.js";
import { studentCollectionAuthority } from "../../workers/gateway/src/student-collection-authority.js";
import { WORKSPACE_CALLBACK_PATH } from "../../workers/gateway/src/student-workspace.js";
import { domainPaidGateway } from "../../workers/gateway/src/domain-paid.js";
import { digestService } from "../../workers/digest/src/index.js";
import { studyService } from "../../workers/study/src/index.js";
import { r2ObjectStore } from "../../workers/collector/src/r2-object-store.js";
import { ObjectAudit } from "../../packages/vault/src/object-audit.js";
import { SqliteAudit } from "../../packages/vault/src/sql-audit.js";
import { nodeSqlitePort } from "../../packages/vault/src/node-sqlite.js";
import { localAuthorities, localMasterKey, sqliteBucket } from "./storage.js";
import { localSchool, type Stage } from "./ssu.js";

const repo = resolve(import.meta.dirname, "../..");
const vars: Record<string, string> = {};
for (const file of [".dev.vars", ".dev.vars.local"]) {
  const path = join(repo, file);
  if (existsSync(path)) for (const line of readFileSync(path, "utf8").split(/\r?\n/)) {
    const match = /^\s*([A-Z0-9_]+)\s*=\s*"?(.*?)"?\s*$/.exec(line);
    if (match && !line.trimStart().startsWith("#")) vars[match[1]!] = match[2]!;
  }
}
const setting = (name: string, fallback?: string) => process.env[name] ?? vars[name] ?? fallback;
const port = Number(setting("PORT", "8787")), host = "localhost";
const httpOrigin = `http://${host}:${port}`, httpsOrigin = `https://${host}:${port}`;
const root = resolve(repo, setting("LMS_LOCAL_STATE", ".local")!);
mkdirSync(root, { recursive: true });
const term = setting("ACTIVE_TERM", "2026-2")!;
const htmlPath = join(repo, "apps/web/dist/index.html");
if (!existsSync(htmlPath)) { console.error("웹 문서가 없어요. 먼저 `pnpm --filter @lms-bot/web build`를 실행해 주세요."); process.exit(1); }

const stamp = () => new Date().toLocaleTimeString("ko-KR", { hour12: false });
const STAGES: Record<Stage, string> = { browser: "Chrome 창을 열어요", restore: "저장된 학교 세션을 확인해요", login: "통합 로그인을 한 번 제출해요",
  takeover: "직접 로그인 대기", courses: "LearningX 과목 목록을 읽어요", timetable: "u-Saint 시간표", sealed: "학교 세션을 vault에 봉인했어요",
  failed: "실패" };
const masterKey = localMasterKey(root);
const bucket = sqliteBucket(join(root, "vault.sqlite")), objects = r2ObjectStore(bucket);
const clientId = setting("GOOGLE_OAUTH_CLIENT_ID", "365941633491-4rdqbtvt1d99kefa9d8it4t6jaf8gf7n.apps.googleusercontent.com")!;
const clientSecret = setting("GOOGLE_OAUTH_CLIENT_SECRET");
// The owner's secret authority builds the Google Workspace OAuth client from its own env, as a Durable Object does from
// the Worker's vars and secrets; without these it answers 'unavailable' and the Workspace connect never leaves the app.
const secretEnv: Record<string, string> = { LMS_BOT_MASTER_KEY: masterKey,
  ...(clientSecret ? { GOOGLE_OAUTH_CLIENT_ID: clientId, GOOGLE_OAUTH_CLIENT_SECRET: clientSecret } : {}) };
const school = localSchool({ root, masterKey, term, chromePath: setting("LMS_LOCAL_CHROME"), headless: setting("LMS_LOCAL_HEADLESS") === "1",
  log: (stage, detail) => console.log(`[${stamp()}] 학교 · ${STAGES[stage]}${detail ? " · " + detail : ""}`) });
const audit = nodeSqlitePort(join(root, "audit.sqlite"));

const env = { ...localAuthorities(root, secretEnv, bucket), ...secretEnv, VAULT: bucket, AUDIT: new SqliteAudit(audit.sql),
  GOOGLE_OAUTH_CLIENT_ID: clientId, GOOGLE_OAUTH_CLIENT_SECRET: clientSecret, GOOGLE_SIGN_IN_REDIRECT_URI: httpOrigin + "/api/auth/google/callback",
  GOOGLE_WORKSPACE_REDIRECT_URI: httpOrigin + WORKSPACE_CALLBACK_PATH,
  DIGEST: { fetch: (request: Request) => digestService.fetch(request, { OBJECTS: objects, AUDIT: new ObjectAudit(objects) }) },
  LMS_VERIFY: school.verify } as GatewayEnv;
env.STUDY = { fetch: request => studyService.fetch(request, { OBJECTS: objects, AUDIT: new ObjectAudit(objects), DOMAIN_MODEL: domainPaidGateway(env) }) };
const collectorEnv: CollectorEnv = { VAULT: bucket, ACTIVE_TERM: term, STUDENT_COLLECTION_AUTHORITY: studentCollectionAuthority(env),
  COLLECTION_REQUEST_LIMIT: 50, STUDENT_COLLECTION_SOURCE: school.sources } as CollectorEnv;
env.COLLECTOR = { fetch: request => collectorService.fetch(request, collectorEnv) };

let html = "", htmlAt = 0;
const readHtml = () => {
  const at = statSync(htmlPath).mtimeMs;
  if (at !== htmlAt) { html = readFileSync(htmlPath, "utf8"); htmlAt = at; }
  return html;
};
const app = withStudentWeb(gateway as never, readHtml) as { fetch(request: Request, env: GatewayEnv, ctx: unknown): Promise<Response> };
const pending = new Set<Promise<unknown>>();
const ctx = { waitUntil(work: Promise<unknown>) { const p = work.catch(e => console.error("[background]", e instanceof Error ? e.message : e)); pending.add(p); void p.finally(() => pending.delete(p)); },
  passThroughOnException() {} };

// Cloudflare terminates TLS in production and the Worker sees https URLs; on loopback this server plays that part, so the
// gateway's https-only and exact-Origin checks hold unchanged. Only localhost is served (Google's redirect URI names it).
const server = createServer(async (req, res) => {
  try {
    if (req.headers.host !== `${host}:${port}`) { res.writeHead(302, { location: httpOrigin + (req.url ?? "/") }).end(); return; }
    const headers = new Headers();
    for (const [name, value] of Object.entries(req.headers)) if (value !== undefined) headers.set(name, Array.isArray(value) ? value.join(", ") : value);
    for (const name of ["origin", "referer"]) { const v = headers.get(name); if (v?.startsWith(httpOrigin)) headers.set(name, httpsOrigin + v.slice(httpOrigin.length)); }
    const chunks: Buffer[] = [];
    for await (const chunk of req) chunks.push(chunk as Buffer);
    const body = req.method === "GET" || req.method === "HEAD" ? undefined : Buffer.concat(chunks);
    const started = Date.now();
    const response = await app.fetch(new Request(httpsOrigin + req.url, { method: req.method, headers, body }), env, ctx);
    const out: Record<string, string | string[]> = {};
    response.headers.forEach((value, name) => { if (name !== "set-cookie") out[name] = name === "location" && value.startsWith(httpsOrigin) ? httpOrigin + value.slice(httpsOrigin.length) : value; });
    const cookies = response.headers.getSetCookie();
    if (cookies.length) out["set-cookie"] = cookies;
    res.writeHead(response.status, out);
    if (response.body && req.method !== "HEAD") for await (const chunk of response.body as unknown as AsyncIterable<Uint8Array>) res.write(chunk);
    res.end();
    if (req.url?.startsWith("/api/")) console.log(`[${stamp()}] ${req.method} ${req.url.split("?")[0]} → ${response.status} (${Date.now() - started}ms)`);
  } catch (error) {
    console.error(`[${stamp()}] ${req.method} ${req.url?.split("?")[0]} 실패:`, error instanceof Error ? error.message : error);
    if (!res.headersSent) res.writeHead(500, { "content-type": "text/plain; charset=utf-8" });
    res.end("local server error");
  }
});
server.listen(port, "127.0.0.1", () => {
  console.log(`LMS-BOT 로컬 서버: ${httpOrigin}`);
  console.log(`  Google 로그인: ${clientSecret ? "켜짐" : "꺼짐 (.dev.vars에 GOOGLE_OAUTH_CLIENT_SECRET이 없어요)"} · 리디렉트 URI ${httpOrigin}/api/auth/google/callback`);
  console.log(`  Google Workspace 연결: ${clientSecret ? "켜짐" : "꺼짐"} · 리디렉트 URI ${httpOrigin}${WORKSPACE_CALLBACK_PATH}`);
  console.log(`  학기 ${term} · 상태 폴더 ${root}`);
});
