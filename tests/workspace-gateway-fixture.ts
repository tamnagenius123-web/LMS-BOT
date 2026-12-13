import { WORKSPACE_SCOPE_URIS, WORKSPACE_SCOPES } from "../packages/contracts/src/workspace-connection.js";
import type { GoogleFetch } from "../packages/providers/src/google-http.js";
import { nodeSqlitePort } from "../packages/vault/src/node-sqlite.js";
import { sessionDigest } from "../workers/gateway/src/browser-auth.js";
import { authorityName } from "../workers/gateway/src/durable/authority-scope.js";
import { UserSecretAuthority, type UserSecretNamespace } from "../workers/gateway/src/durable/user-secret.js";
import gateway from "../workers/gateway/src/index.js";
import { handleStudentWorkspace } from "../workers/gateway/src/student-workspace.js";
import type { CalendarEventData } from "../packages/contracts/src/digest.js";
import type { ObjectStorePort } from "../packages/vault/src/object-store.js";

// Shared by the GW06 gateway suites: the owner's real secret authority on
// SQLite behind a fake USER_SECRET namespace, two signed-in owners, and a
// fake Google (token and revoke here; `api` answers every other URL).
export const origin = "https://gateway.fixture.invalid";
export const callback = origin + "/api/student/workspace/oauth/callback";
export const clientSecret = "synthetic-client-secret-value";
export const tokenA = "a".repeat(32) + "_" + "b".repeat(64), tokenB = "c".repeat(32) + "_" + "d".repeat(64);
const ownerOf = (token: string) => "app:" + token.slice(0, 32);
const session = (owner: string) => ({ tenantId: owner, userId: owner, enabledCapabilities: ["read-source"],
  revokedAt: null, expiresAt: "2099-11-01T00:00:00Z" });

// The owner's real secret authority on SQLite, reached through a fake
// USER_SECRET namespace, and a fake Google token/revoke endpoint.
export async function setup(opts: { configured?: boolean; granted?: (requested: string) => string;
  api?: (url: URL, init: RequestInit) => Response | Promise<Response>; objects?: ObjectStorePort;
  calendar?: () => { page(owner: { tenantId: string; userId: string }, cursor: string | undefined, authorize: () => Promise<void>):
    Promise<{ events: readonly CalendarEventData[]; cursor: string | null }> } | undefined } = {}) {
  const configured = opts.configured ?? true;
  const google: { url: string; form: Record<string, string> }[] = [];
  // U133: the Google account the next consent signs in as (its ID token's subject); null: the answer names no account.
  let subject: string | null = "test-google-subject-A";
  const idToken = (sub: string) => [{ alg: "RS256" }, { iss: "https://accounts.google.com", aud: "synthetic-client.apps.googleusercontent.com", sub }]
    .map(part => Buffer.from(JSON.stringify(part)).toString("base64url")).join(".") + ".synthetic-signature";
  const fetch: GoogleFetch = async (url, init) => {
    if (!url.startsWith("https://oauth2.googleapis.com/")) {
      if (!opts.api) throw new Error("unexpected Google call " + url);
      google.push({ url, form: {} });
      return opts.api(new URL(url), init);
    }
    const form = Object.fromEntries(new URLSearchParams(String(init.body)));
    google.push({ url, form });
    if (url.endsWith("/revoke")) return new Response(null, { status: 200 });
    const scope = (opts.granted ?? (all => all))(WORKSPACE_SCOPES.map(s => WORKSPACE_SCOPE_URIS[s]).join(" "));
    if (form.grant_type !== "authorization_code") return Response.json({ access_token: "synthetic-access", expires_in: 3600, scope });
    return Response.json({ access_token: "synthetic-access", refresh_token: "synthetic-refresh", expires_in: 3600,
      scope: "openid " + scope, ...(subject !== null ? { id_token: idToken(subject) } : {}) });
  };
  const secretEnv = { LMS_BOT_MASTER_KEY: Buffer.alloc(32, 3).toString("base64"),
    ...(configured ? { GOOGLE_OAUTH_CLIENT_ID: "synthetic-client.apps.googleusercontent.com", GOOGLE_OAUTH_CLIENT_SECRET: clientSecret } : {}) };
  const dbs: { close(): void }[] = [];
  const stores = new Map<string, UserSecretAuthority>();
  const USER_SECRET: UserSecretNamespace = {
    idFromName: name => ({ toString: () => name }),
    get(id) {
      const name = id.toString();
      if (!stores.has(name)) {
        const db = nodeSqlitePort(); dbs.push(db);
        stores.set(name, new UserSecretAuthority(db.sql, secretEnv, async tenant => await authorityName("secret", tenant) === name,
          undefined, undefined, { fetch, objects: opts.objects }));
      }
      return stores.get(name)!;
    },
  };
  const byDigest = new Map([[await sessionDigest(tokenA), session(ownerOf(tokenA))], [await sessionDigest(tokenB), session(ownerOf(tokenB))]]);
  const env = { APP_SESSIONS: { async readSession(digest: string) { return byDigest.get(digest) ?? null; } }, USER_SECRET,
    ...(configured ? { GOOGLE_OAUTH_CLIENT_ID: secretEnv.GOOGLE_OAUTH_CLIENT_ID, GOOGLE_OAUTH_CLIENT_SECRET: clientSecret } : {}) };
  const call = (path: string, token = tokenA, init: RequestInit = {}) => {
    const request = new Request(origin + path,
      { ...init, headers: { cookie: "__Host-lms-session=" + token, ...(init.headers as Record<string, string> ?? {}) } });
    // index.ts builds the calendar from DIGEST/VAULT bindings this fixture lacks; a test calendar is injected directly.
    return opts.calendar ? handleStudentWorkspace(request, env as never, opts.calendar) : gateway.fetch(request, env as never);
  };
  const connect = async (token = tokenA) => new URL((await call("/api/student/workspace/connect", token)).headers.get("location")!);
  const statuses = async (token = tokenA) => Object.fromEntries(((await (await call("/api/student/workspace-proof", token)).json())
    .operations as { operation: string; status: string; reason: string }[]).map(o => [o.operation, `${o.status}/${o.reason}`]));
  const connected = async (token = tokenA) => {
    const state = (await connect(token)).searchParams.get("state")!;
    await call(`/api/student/workspace/oauth/callback?state=${state}&code=synthetic-code`, token);
  };
  return { google, call, connect, connected, statuses, as: (next: string | null) => { subject = next; },
    close: () => dbs.forEach(db => db.close()) };
}
