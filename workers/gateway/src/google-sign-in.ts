import { readAppSession, sessionCookie } from "./browser-auth.js";
import { authorityName, isAppTenant } from "./durable/authority-scope.js";
import type { IdentityProfile, UserIdentityNamespace } from "./durable/user-identity.js";
import type { UserSecretNamespace } from "./durable/user-secret.js";
import type { BrowserAuthEnv } from "./browser-auth.js";

// Google sign-in is the application identity (DESIGN §6.1, #964): "Google 계정으로 계속하기".
//   GET /api/auth/google/start     -> 302 to Google (OIDC code flow, PKCE S256, state in a __Host- cookie)
//   GET /api/auth/google/callback  -> 302 to /, with the app session cookie on success
//   GET /api/auth/me               -> who this browser is signed in as
// The tenant is derived from the Google account's stable id (`sub`), never from its email, so the same account reaches
// the same owner from every device and after a sign-out. School credentials come after, through /api/student/connect,
// which keeps this tenant. The Google tokens are used once to read the id token and are never stored.

export interface GoogleSignInEnv {
  GOOGLE_OAUTH_CLIENT_ID?: string;
  GOOGLE_OAUTH_CLIENT_SECRET?: string;
  /** A fixed redirect URI (local development: the registered http://localhost one); else origin + the callback path. */
  GOOGLE_SIGN_IN_REDIRECT_URI?: string;
  USER_IDENTITY?: UserIdentityNamespace;
  USER_SECRET?: UserSecretNamespace;
}
export type GoogleTokenFetch = (url: string, init: RequestInit) => Promise<Response>;

const AUTHORIZE = "https://accounts.google.com/o/oauth2/v2/auth";
const TOKEN = "https://oauth2.googleapis.com/token";
const ISSUERS = new Set(["accounts.google.com", "https://accounts.google.com"]);
const CALLBACK = "/api/auth/google/callback";
const STATE_COOKIE = "__Host-lms-google";
const SESSION_TTL_MS = 30 * 24 * 60 * 60 * 1000;

const noStore = { "cache-control": "no-store", "x-content-type-options": "nosniff" };
const back = (outcome: string, cookies: string[] = []) => {
  const headers = new Headers({ ...noStore, location: outcome === "ok" ? "/" : "/?google=" + outcome });
  for (const cookie of [...cookies, `${STATE_COOKIE}=; Path=/; HttpOnly; Secure; SameSite=Lax; Max-Age=0`]) headers.append("set-cookie", cookie);
  return new Response(null, { status: 302, headers });
};
const hex = (bytes: Uint8Array) => Array.from(bytes, b => b.toString(16).padStart(2, "0")).join("");
const random = (n: number) => crypto.getRandomValues(new Uint8Array(n));
const base64url = (bytes: Uint8Array) => btoa(String.fromCharCode(...bytes)).replaceAll("+", "-").replaceAll("/", "_").replace(/=+$/, "");
const sha256 = async (value: string) => new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(value)));
const redirectUri = (env: GoogleSignInEnv, url: URL) => env.GOOGLE_SIGN_IN_REDIRECT_URI ?? url.origin + CALLBACK;

/** Whether this owner's school login is verified and its credential sealed. The Google account is the owner the school
 *  login was verified for, so its new session reads as school-verified. Without this every new device, and every
 *  sign-in again, had to type the school login once more, and that connect revokes all the owner's other sessions
 *  (beginConnection): two devices signed each other out. Any doubt reads as not verified, the earlier behavior. */
async function schoolVerified(env: GoogleSignInEnv, tenantId: string): Promise<boolean> {
  if (!env.USER_SECRET) return false;
  try {
    const state = await env.USER_SECRET.get(env.USER_SECRET.idFromName(await authorityName("secret", tenantId)))
      .studentConnectionStatus(tenantId, tenantId);
    return state.sealed && state.record?.verificationStatus === "verified";
  } catch { return false; }
}

/** The app tenant of one Google account: a hash of its stable subject id, in the app-tenant shape. */
export async function googleTenant(sub: string): Promise<string> {
  return "app:" + hex(await sha256("google:" + sub)).slice(0, 32);
}

function stateCookie(request: Request): { state: string; verifier: string } | null {
  const prefix = STATE_COOKIE + "=";
  const entries = (request.headers.get("cookie") ?? "").split(";").map(part => part.trim()).filter(part => part.startsWith(prefix));
  const match = entries.length === 1 ? /^([a-f0-9]{64})\.([A-Za-z0-9_-]{43})$/.exec(entries[0]!.slice(prefix.length)) : null;
  return match ? { state: match[1]!, verifier: match[2]! } : null;
}

function sameText(a: string, b: string): boolean {
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return diff === 0;
}

/** The id token's claims. It came straight from Google's token endpoint over TLS for our client secret, so the issuer is
 *  the endpoint itself (OIDC Core 3.1.3.7); the audience, issuer, expiry and subject are still checked. */
function idTokenClaims(idToken: unknown, clientId: string): { sub: string; email: string; name: string } | null {
  if (typeof idToken !== "string") return null;
  const [, payload] = idToken.split(".");
  let claims: Record<string, unknown>;
  try {
    claims = JSON.parse(new TextDecoder().decode(Uint8Array.from(atob(payload!.replaceAll("-", "+").replaceAll("_", "/")), c => c.charCodeAt(0))));
  } catch { return null; }
  const aud = claims.aud, now = Date.now() / 1000;
  if (!ISSUERS.has(String(claims.iss)) || (Array.isArray(aud) ? !aud.includes(clientId) : aud !== clientId)
    || typeof claims.exp !== "number" || claims.exp <= now || typeof claims.sub !== "string" || !/^[0-9A-Za-z_-]{1,255}$/.test(claims.sub))
    return null;
  const email = claims.email_verified === true && typeof claims.email === "string" ? claims.email.slice(0, 254) : "";
  const name = typeof claims.name === "string" ? claims.name.slice(0, 200) : "";
  return { sub: claims.sub, email, name };
}

export async function handleGoogleSignIn(request: Request, env: GoogleSignInEnv & { APP_SESSIONS?: BrowserAuthEnv["APP_SESSIONS"] },
  fetcher: GoogleTokenFetch = (url, init) => fetch(url, init)): Promise<Response> {
  const url = new URL(request.url);
  if (request.method !== "GET") return Response.json({ status: "method_not_allowed" }, { status: 405, headers: noStore });
  if (url.pathname === "/api/auth/me") return me(request, env);
  if (url.protocol !== "https:") return Response.json({ status: "forbidden" }, { status: 403, headers: noStore });
  const clientId = env.GOOGLE_OAUTH_CLIENT_ID, clientSecret = env.GOOGLE_OAUTH_CLIENT_SECRET;
  if (url.pathname === "/api/auth/google/start") {
    if (!clientId || !clientSecret || !env.USER_IDENTITY) return back("unavailable");
    const state = hex(random(32)), verifier = base64url(random(32));
    const consent = new URL(AUTHORIZE);
    consent.search = new URLSearchParams({ client_id: clientId, redirect_uri: redirectUri(env, url), response_type: "code",
      scope: "openid email profile", state, code_challenge: base64url(await sha256(verifier)), code_challenge_method: "S256",
      prompt: "select_account" }).toString();
    return new Response(null, { status: 302, headers: { ...noStore, location: consent.toString(),
      "set-cookie": `${STATE_COOKIE}=${state}.${verifier}; Path=/; HttpOnly; Secure; SameSite=Lax; Max-Age=600` } });
  }
  if (url.pathname !== CALLBACK) return Response.json({ status: "not_found" }, { status: 404, headers: noStore });
  if (!clientId || !clientSecret || !env.USER_IDENTITY) return back("unavailable");
  const kept = stateCookie(request), state = url.searchParams.get("state") ?? "", code = url.searchParams.get("code");
  if (!kept || !sameText(kept.state, state)) return back("failed");
  if (url.searchParams.get("error") || !code) return back("denied");
  let claims: ReturnType<typeof idTokenClaims>;
  try {
    const response = await fetcher(TOKEN, { method: "POST", headers: { "content-type": "application/x-www-form-urlencoded" },
      body: new URLSearchParams({ grant_type: "authorization_code", code, code_verifier: kept.verifier, client_id: clientId,
        client_secret: clientSecret, redirect_uri: redirectUri(env, url) }).toString() });
    if (!response.ok) return back("failed");
    claims = idTokenClaims((await response.json() as { id_token?: unknown }).id_token, clientId);
  } catch { return back("failed"); } // the exchange's error text may carry the code; none of it is kept
  if (!claims) return back("failed");
  try {
    const tenantId = await googleTenant(claims.sub);
    const token = tenantId.slice(4) + "_" + hex(random(32));
    const session = { tenantId, userId: tenantId, enabledCapabilities: ["read-source"],
      expiresAt: new Date(Date.now() + SESSION_TTL_MS).toISOString(), revokedAt: null,
      ...(await schoolVerified(env, tenantId) ? { studentMemoryVerified: true as const } : {}) };
    const profile: IdentityProfile = { provider: "google", email: claims.email, name: claims.name };
    const identity = env.USER_IDENTITY.get(env.USER_IDENTITY.idFromName(await authorityName("identity", tenantId)));
    await identity.signIn(tenantId, hex(await sha256(token)), session, profile);
    return back("ok", [`__Host-lms-session=${token}; Path=/; HttpOnly; Secure; SameSite=Lax; Max-Age=${SESSION_TTL_MS / 1000}`]);
  } catch { return back("failed"); }
}

async function me(request: Request, env: GoogleSignInEnv & { APP_SESSIONS?: BrowserAuthEnv["APP_SESSIONS"] }): Promise<Response> {
  const googleSignIn = !!env.GOOGLE_OAUTH_CLIENT_ID && !!env.GOOGLE_OAUTH_CLIENT_SECRET && !!env.USER_IDENTITY;
  const signedOut = () => Response.json({ status: "signed_out", googleSignIn }, { headers: noStore });
  const token = sessionCookie(request);
  if (!token || !env.APP_SESSIONS) return signedOut();
  try {
    const session = await readAppSession(token, env.APP_SESSIONS);
    if (!session) return signedOut();
    const profile = isAppTenant(session.tenantId) && env.USER_IDENTITY
      ? await env.USER_IDENTITY.get(env.USER_IDENTITY.idFromName(await authorityName("identity", session.tenantId))).readProfile(session.tenantId)
      : null;
    return Response.json({ status: "signed_in", provider: profile ? "google" : "school", email: profile?.email ?? null,
      name: profile?.name ?? null, schoolVerified: session.studentMemoryVerified === true, googleSignIn }, { headers: noStore });
  } catch { return Response.json({ status: "unavailable" }, { status: 503, headers: noStore }); }
}
