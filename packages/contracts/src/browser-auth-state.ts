import type { SessionService } from "./sessions.js";

// Portable browser auth state (BA06; BROWSER_AGENT_DESIGN_ADDENDUM section 7).
// This is the exact state-file format of the pinned agent-browser driver
// (`state save` / `state load`), observed on 2026-12-13 against 0.45.0 on a
// loopback fixture: cookies plus per-origin localStorage and sessionStorage,
// no IndexedDB. It is NOT Playwright storageState and not a native profile.
// Which cookies or storage keys a school service actually needs is the
// ORIGINALS_FIELDS section 3 matrix, still blank until BA11 evidence; nothing
// here names one. The parser is exact: an unknown field means the driver's
// format changed, and a changed format is refused rather than half-restored.

export const AUTH_STATE_FORMAT = "agent-browser-state/0.45.0";

export interface PortableCookie {
  name: string; value: string; domain: string; path: string;
  expires: number; size: number; httpOnly: boolean; secure: boolean; session: boolean;
  sameSite?: string;
}
export interface StorageEntry { name: string; value: string }
export interface PortableOriginStorage { origin: string; localStorage: StorageEntry[]; sessionStorage: StorageEntry[] }
export interface PortableAuthState { cookies: PortableCookie[]; origins: PortableOriginStorage[] }

// The slot one state revision belongs to: one student, one school service,
// one stored school credential. Nothing here is secret.
export interface AuthStateSlot { tenantId: string; userId: string; service: SessionService; credentialId: string }

const record = (v: unknown): Record<string, unknown> | null =>
  typeof v === "object" && v !== null && !Array.isArray(v) ? v as Record<string, unknown> : null;
const exactKeys = (r: Record<string, unknown>, required: readonly string[], optional: readonly string[] = []): boolean =>
  required.every(k => k in r) && Object.keys(r).every(k => required.includes(k) || optional.includes(k));
const str = (v: unknown): v is string => typeof v === "string";
const COOKIE_KEYS = ["name", "value", "domain", "path", "expires", "size", "httpOnly", "secure", "session"] as const;

function isCookie(v: unknown): v is PortableCookie {
  const c = record(v);
  return !!c && exactKeys(c, COOKIE_KEYS, ["sameSite"]) && str(c.name) && c.name.length > 0 && str(c.value)
    && str(c.domain) && str(c.path) && typeof c.expires === "number" && Number.isFinite(c.expires)
    && Number.isSafeInteger(c.size) && typeof c.httpOnly === "boolean" && typeof c.secure === "boolean"
    && typeof c.session === "boolean" && (c.sameSite === undefined || str(c.sameSite));
}
const isEntry = (v: unknown): v is StorageEntry => {
  const e = record(v);
  return !!e && exactKeys(e, ["name", "value"]) && str(e.name) && str(e.value);
};
function isOrigin(v: unknown): v is PortableOriginStorage {
  const o = record(v);
  if (!o || !exactKeys(o, ["origin", "localStorage", "sessionStorage"]) || !str(o.origin)) return false;
  let origin: URL;
  try { origin = new URL(o.origin); } catch { return false; }
  return origin.origin === o.origin && Array.isArray(o.localStorage) && o.localStorage.every(isEntry)
    && Array.isArray(o.sessionStorage) && o.sessionStorage.every(isEntry);
}

// Null when the value is not exactly the observed format.
export function parsePortableAuthState(value: unknown): PortableAuthState | null {
  const s = record(value);
  if (!s || !exactKeys(s, ["cookies", "origins"]) || !Array.isArray(s.cookies) || !Array.isArray(s.origins)) return null;
  return s.cookies.every(isCookie) && s.origins.every(isOrigin) ? s as unknown as PortableAuthState : null;
}
