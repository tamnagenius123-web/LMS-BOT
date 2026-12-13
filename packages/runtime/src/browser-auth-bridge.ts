import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { parsePortableAuthState, type PortableAuthState } from "../../contracts/src/browser-auth-state.js";
import type { BrowserDriver } from "./browser-driver.js";

// BA06 runtime bridge (BROWSER_AGENT_DESIGN_ADDENDUM section 7): moves portable
// auth state between the pinned agent-browser session and the vault store
// (packages/vault/src/browser-auth-state.ts), which stays the only durable copy.
// - Trusted runtime calls only: these are not model operations and are not in
//   the driver's allowlist. They run in the driver's exclusive queue and consume
//   its observation, so the next action must observe again (export or load can navigate).
// - Plaintext exists only in a private scratch directory (mode 0700, file 0600)
//   for the duration of one CLI call and is removed in `finally`.
// - Scope: only cookies and storage for the driver's allowed origins cross the
//   bridge. Which of those a school service actually needs is the blank
//   ORIGINALS_FIELDS section 3 matrix; nothing here narrows by name.
// - Results and refusals never carry state values.

export type AuthExport = { ok: true; state: PortableAuthState } | { ok: false; reason: "backend_failed" | "format_changed" };
export type AuthImport = { ok: true; skippedOrigins: string[] } | { ok: false; reason: "backend_failed" | "state_invalid" };

function hostAllowed(cookieDomain: string, allowedOrigins: readonly string[]): boolean {
  const domain = cookieDomain.replace(/^\./, "").toLowerCase();
  return allowedOrigins.some(origin => {
    const host = new URL(origin).hostname.toLowerCase();
    return host === domain || (cookieDomain.startsWith(".") && host.endsWith("." + domain));
  });
}

export function scopeToOrigins(state: PortableAuthState, allowedOrigins: readonly string[]): PortableAuthState {
  return { cookies: state.cookies.filter(c => hostAllowed(c.domain, allowedOrigins)),
    origins: state.origins.filter(o => allowedOrigins.includes(o.origin)) };
}

function withScratch<T>(scratchRoot: string, work: (file: string) => Promise<T>): Promise<T> {
  const dir = mkdtempSync(join(scratchRoot, "auth-state-"));
  const file = join(dir, "state.json");
  return work(file).finally(() => rmSync(dir, { recursive: true, force: true }));
}

export function exportAuthState(driver: BrowserDriver, scratchRoot: string, allowedOrigins: readonly string[]): Promise<AuthExport> {
  return driver.exclusive(run => withScratch(scratchRoot, async (file): Promise<AuthExport> => {
    const saved = await run(["state", "save", "--", file]);
    if (!saved.success) return { ok: false, reason: "backend_failed" };
    let parsed: PortableAuthState | null;
    try { parsed = parsePortableAuthState(JSON.parse(readFileSync(file, "utf8"))); } catch { parsed = null; }
    if (!parsed) return { ok: false, reason: "format_changed" };
    return { ok: true, state: scopeToOrigins(parsed, allowedOrigins) };
  }));
}

export function importAuthState(driver: BrowserDriver, state: PortableAuthState, scratchRoot: string,
  allowedOrigins: readonly string[]): Promise<AuthImport> {
  if (!parsePortableAuthState(state)) return Promise.resolve({ ok: false, reason: "state_invalid" });
  return driver.exclusive(run => withScratch(scratchRoot, async (file): Promise<AuthImport> => {
    writeFileSync(file, JSON.stringify(scopeToOrigins(state, allowedOrigins)), { mode: 0o600 });
    const loaded = await run(["state", "load", "--", file]);
    const data = typeof loaded.data === "object" && loaded.data !== null ? loaded.data as Record<string, unknown> : {};
    if (!loaded.success || data.loaded === false) return { ok: false, reason: "backend_failed" };
    const skipped = Array.isArray(data.skippedOrigins) ? data.skippedOrigins.filter((o): o is string => typeof o === "string") : [];
    return { ok: true, skippedOrigins: skipped };
  }));
}
