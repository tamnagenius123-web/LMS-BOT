import { z } from "zod";
import { readAppSession, sessionCookie, sessionDigest, type BrowserAuthEnv } from "./browser-auth.js";

// DP04.32: sign out on a shared computer.
// - `this` (로그아웃) ends this browser's app session on the server: its session row and runtime fence are revoked,
//   not only the cookie cleared. The owner's other devices stay signed in.
// - `all` (모든 기기에서 로그아웃) ends every session of the owner.
// Neither touches the school (LMS) connection or stored data. The answer always clears the cookie with the attributes it
// was issued with, asks the browser to drop this origin's cache and storage, and is never cached. It is idempotent: no
// cookie or an ended session is already signed out. Only a same-origin POST is honoured, so another site cannot sign a
// student out; a refused request leaves the cookie alone.

export interface SignOutPorts {
  revokeSession(tenantId: string, userId: string, digest: string): Promise<void>;
  revokeAllSessions(tenantId: string, userId: string): Promise<void>;
}
export interface StudentSignOutEnv { APP_SESSIONS?: BrowserAuthEnv["APP_SESSIONS"]; SIGN_OUT?: SignOutPorts }

const CLEARED_COOKIE = "__Host-lms-session=; Path=/; HttpOnly; Secure; SameSite=Lax; Max-Age=0";
const body = z.strictObject({ scope: z.enum(["this", "all"]) });
const refuse = (status: number, code: string) =>
  Response.json({ status: code }, { status, headers: { "cache-control": "no-store", "x-content-type-options": "nosniff" } });
const signedOut = (status: number, value: object) => Response.json(value, { status, headers: {
  "set-cookie": CLEARED_COOKIE, "cache-control": "no-store", "clear-site-data": '"cache", "storage"',
  "x-content-type-options": "nosniff" } });

export async function handleStudentSignOut(request: Request, env: StudentSignOutEnv): Promise<Response> {
  const url = new URL(request.url), site = request.headers.get("sec-fetch-site");
  if (request.method !== "POST") return refuse(405, "method_not_allowed");
  if (url.protocol !== "https:" || request.headers.get("origin") !== url.origin
    || (site !== null && site !== "same-origin")) return refuse(403, "forbidden");
  const text = await request.text().catch(() => null);
  let scope: "this" | "all" = "this";
  if (text === null) return refuse(400, "bad_request");
  if (text.trim()) {
    let parsed: unknown;
    try { parsed = JSON.parse(text); } catch { return refuse(400, "bad_request"); }
    const checked = body.safeParse(parsed);
    if (!checked.success) return refuse(400, "bad_request");
    scope = checked.data.scope;
  }
  const token = sessionCookie(request);
  if (!token) return signedOut(200, { status: "signed_out", scope });
  try {
    if (!env.APP_SESSIONS || !env.SIGN_OUT) throw new Error("sign-out authority unavailable");
    const session = await readAppSession(token, env.APP_SESSIONS);
    if (!session) return signedOut(200, { status: "signed_out", scope });
    if (scope === "all") await env.SIGN_OUT.revokeAllSessions(session.tenantId, session.userId);
    else await env.SIGN_OUT.revokeSession(session.tenantId, session.userId, await sessionDigest(token));
    return signedOut(200, { status: "signed_out", scope });
  } catch {
    // This browser no longer holds the cookie either way; the server did not confirm the session ended.
    return signedOut(503, { status: "revoke_unavailable" });
  }
}
