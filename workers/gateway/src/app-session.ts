import { z } from "zod";
import { browserRefSchema } from "../../../packages/contracts/src/browser.js";
import type { AuthContext } from "../../../packages/contracts/src/gateway.js";
import { CAPABILITIES } from "../../../packages/contracts/src/plugin.js";

export interface AppSessionEnv { APP_SESSIONS?: { readSession(digest: string): Promise<unknown> } }
const sessionSchema = z.object({
  tenantId: browserRefSchema, userId: browserRefSchema, enabledCapabilities: z.array(z.enum(CAPABILITIES)),
  expiresAt: z.iso.datetime({ offset: true }), revokedAt: z.null(),
});

/** Resolve an authenticated same-origin application write against the private session store. */
export async function verifyAppSession(request: Request, env: AppSessionEnv): Promise<AuthContext | 401 | 403 | 503> {
  const url = new URL(request.url);
  if (url.protocol !== "https:" || request.headers.get("origin") !== url.origin) return 403;
  const prefix = "__Host-lms-session=";
  const cookies = (request.headers.get("cookie") ?? "").split(";").map(part => part.trim())
    .filter(part => part.startsWith(prefix));
  const token = cookies.length === 1 ? cookies[0]!.slice(prefix.length) : "";
  if (!/^[A-Za-z0-9_-]{32,128}$/.test(token)) return 401;
  if (!env.APP_SESSIONS) return 503;
  try {
    const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(token));
    const key = Array.from(new Uint8Array(digest), byte => byte.toString(16).padStart(2, "0")).join("");
    const session = sessionSchema.safeParse(await env.APP_SESSIONS.readSession(key));
    if (!session.success || Date.parse(session.data.expiresAt) <= Date.now()) return 401;
    const { tenantId, userId, enabledCapabilities } = session.data;
    return { tenantId, userId, enabledCapabilities };
  } catch { return 503; }
}
