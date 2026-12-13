import { execFile } from "node:child_process";
import { randomUUID } from "node:crypto";
import { createRequire } from "node:module";
import { dirname, join } from "node:path";

// BA05: the browser driver behind the runtime (design: BROWSER_AGENT_DESIGN_ADDENDUM §3–4).
// - Backend: the pinned agent-browser native CLI, run with execFile (no shell) under a private session.
// - Typed operation allowlist: only the operations below exist. Anything else is refused with a typed reason; there is
//   no eval, type/fill, upload, cookie, network or arbitrary command path, whatever a model asks for.
// - Structured observations: an accessibility snapshot with refs (role, name). A screenshot is an explicit fallback
//   with its own flag, never the observation itself.
// - Fresh refs: a ref is valid only against the latest observation, and every effect (open, activate, scroll) consumes
//   that observation. Acting again requires a new observe(). This is stricter than upstream, whose refs can survive
//   same-document updates (design §2).
// - One effect at a time: operations on one driver are serialized.

/** Provenance of the pinned backend (npm registry, 2026-12-13). */
export const AGENT_BROWSER_PIN = {
  package: "agent-browser", version: "0.45.0",
  integrity: "sha512-lzdtbRwTthLy/2FyxYBWpiI7rg6CGojoVjym1UP59hWwdTYDGSO13XwzQiEvYaInvDstHmNC5UBW7rXp6vMXMA==",
  nativePackage: "@agent-browser/cli-linux-x64-gnu",
  nativeIntegrity: "sha512-3Ep+BDxFHLEqPElw/68w1OWJNs+/ucQ9RvJ47O2weqsXCLvjiDF2pmVhteXcMgbH0hUI3QK6+LG3/2ZIuC2jBQ==",
} as const;

export type DriverOperation =
  | { op: "open"; url: string }
  | { op: "observe" }
  | { op: "activate"; observationId: string; ref: string }
  | { op: "read-body"; observationId: string }
  | { op: "scroll"; observationId: string; direction: "up" | "down" }
  | { op: "wait"; ms: number }
  | { op: "screenshot-fallback" };
export const DRIVER_OPERATIONS = ["open", "observe", "activate", "read-body", "scroll", "wait", "screenshot-fallback"] as const;

export interface ObservedRef { ref: string; role: string; name: string }
export interface DriverObservation {
  observationId: string;
  sequence: number;
  /** Origin only: paths and queries can carry school or student data. */
  origin: string;
  title: string;
  semanticText: string;
  omittedContent: boolean;
  refs: readonly ObservedRef[];
}
export type DriverRefusal = "operation_not_allowed" | "invalid_operation" | "origin_not_allowed" | "stale_ref"
  | "backend_unavailable" | "backend_failed";
export type DriverResult =
  | { ok: true; op: "open"; origin: string }
  | { ok: true; op: "observe"; observation: DriverObservation }
  | { ok: true; op: "activate" | "scroll" | "wait" }
  | { ok: true; op: "read-body"; text: string; omittedContent: boolean }
  | { ok: true; op: "screenshot-fallback"; path: string; fallback: true }
  | { ok: false; code: DriverRefusal; reason: string };

/** Runs one agent-browser invocation (argv only) and returns its parsed --json envelope. Injected in unit tests. */
export type AgentBrowserRunner = (args: readonly string[]) => Promise<{ success: boolean; data: unknown; error: unknown }>;

const MAX_TEXT_BYTES = 24_000;
const MAX_REFS = 512;
const MAX_WAIT_MS = 10_000;
const SCROLL_PX = "600";

function refuse(code: DriverRefusal, reason: string): DriverResult { return { ok: false, code, reason }; }
function clip(text: string): { text: string; omitted: boolean } {
  const bytes = new TextEncoder().encode(text);
  if (bytes.length <= MAX_TEXT_BYTES) return { text, omitted: false };
  return { text: new TextDecoder().decode(bytes.slice(0, MAX_TEXT_BYTES)).replace(/�$/, ""), omitted: true };
}
function record(value: unknown): Record<string, unknown> | null {
  return typeof value === "object" && value !== null && !Array.isArray(value) ? value as Record<string, unknown> : null;
}

/** The pinned native binary, resolved from the pinned package (no install script, no PATH lookup). */
export function pinnedAgentBrowserBinary(): string | null {
  try {
    const fromRuntime = createRequire(import.meta.url);
    const wrapper = dirname(fromRuntime.resolve(`${AGENT_BROWSER_PIN.package}/package.json`));
    const native = createRequire(join(wrapper, "package.json")).resolve(`${AGENT_BROWSER_PIN.nativePackage}/package.json`);
    return join(dirname(native), "bin", "agent-browser");
  } catch { return null; }
}

/** The production runner: a fixed binary, a private session and namespace, a minimal environment, bounded time. */
export function agentBrowserRunner(options: { binary: string; session: string; home: string; executablePath?: string;
  timeoutMs?: number }): AgentBrowserRunner {
  return args => new Promise(resolve => {
    execFile(options.binary, ["--session", options.session, "--namespace", options.session, "--json", ...args], {
      shell: false, timeout: options.timeoutMs ?? 30_000, killSignal: "SIGKILL", maxBuffer: 4 * 1024 * 1024,
      env: { PATH: process.env.PATH ?? "/usr/bin:/bin", HOME: options.home, LANG: "C.UTF-8",
        ...(options.executablePath ? { AGENT_BROWSER_EXECUTABLE_PATH: options.executablePath } : {}),
        NO_PROXY: "127.0.0.1,localhost" },
    }, (error, stdout) => {
      try {
        const parsed = record(JSON.parse(String(stdout)));
        if (parsed) return resolve({ success: parsed.success === true, data: parsed.data, error: parsed.error ?? error?.message ?? null });
      } catch { /* not a JSON envelope */ }
      resolve({ success: false, data: null, error: error?.message ?? "agent-browser produced no JSON envelope" });
    });
  });
}

export class BrowserDriver {
  private current: DriverObservation | null = null;
  private sequence = 0;
  private queue: Promise<unknown> = Promise.resolve();
  constructor(private readonly run: AgentBrowserRunner, private readonly allowedOrigins: readonly string[],
    private readonly screenshotDir: string) {}

  /** Every request goes through the allowlist and is serialized: one actual effect at a time. */
  perform(operation: unknown): Promise<DriverResult> {
    const next = this.queue.then(() => this.dispatch(operation), () => this.dispatch(operation));
    this.queue = next.catch(() => undefined);
    return next.catch((error: unknown) => refuse("backend_failed", error instanceof Error ? error.message : "driver error"));
  }

  private async dispatch(raw: unknown): Promise<DriverResult> {
    const operation = record(raw);
    const op = operation?.op;
    if (typeof op !== "string" || !(DRIVER_OPERATIONS as readonly string[]).includes(op))
      return refuse("operation_not_allowed", `browser operation is not in the driver allowlist: ${typeof op === "string" ? op.slice(0, 40) : "missing"}`);
    const keys = { open: ["op", "url"], observe: ["op"], activate: ["op", "observationId", "ref"], "read-body": ["op", "observationId"],
      scroll: ["op", "observationId", "direction"], wait: ["op", "ms"], "screenshot-fallback": ["op"] }[op]!;
    if (Object.keys(operation!).some(key => !keys.includes(key)) || keys.some(key => !(key in operation!)))
      return refuse("invalid_operation", `${op} takes exactly: ${keys.join(", ")}`);
    const o = operation as Record<string, unknown>;
    switch (op) {
      case "open": return this.open(o.url);
      case "observe": return this.observe();
      case "activate": {
        const stale = this.requireFresh(o.observationId, o.ref);
        if (stale) return stale;
        return this.effect(["click", "--", "@" + String(o.ref)], "activate");
      }
      case "read-body": {
        const stale = this.requireFresh(o.observationId, null);
        if (stale) return stale;
        const read = await this.run(["get", "text", "body"]);
        if (!read.success) return refuse("backend_failed", "agent-browser could not read the page body");
        const text = record(read.data)?.text;
        if (typeof text !== "string") return refuse("backend_failed", "agent-browser returned no body text");
        const clipped = clip(text);
        return { ok: true, op: "read-body", text: clipped.text, omittedContent: clipped.omitted };
      }
      case "scroll": {
        if (o.direction !== "up" && o.direction !== "down") return refuse("invalid_operation", "scroll direction is up or down");
        const stale = this.requireFresh(o.observationId, null);
        if (stale) return stale;
        return this.effect(["scroll", String(o.direction), SCROLL_PX], "scroll");
      }
      case "wait": {
        if (typeof o.ms !== "number" || !Number.isInteger(o.ms) || o.ms < 1 || o.ms > MAX_WAIT_MS)
          return refuse("invalid_operation", `wait takes 1..${MAX_WAIT_MS} ms`);
        const waited = await this.run(["wait", String(o.ms)]);
        return waited.success ? { ok: true, op: "wait" } : refuse("backend_failed", "agent-browser wait failed");
      }
      default: {
        const path = join(this.screenshotDir, `fallback-${randomUUID()}.png`);
        const shot = await this.run(["screenshot", "--", path]);
        return shot.success ? { ok: true, op: "screenshot-fallback", path, fallback: true }
          : refuse("backend_failed", "agent-browser screenshot failed");
      }
    }
  }

  private async open(raw: unknown): Promise<DriverResult> {
    let url: URL;
    try { url = new URL(String(raw)); } catch { return refuse("invalid_operation", "open takes an absolute URL"); }
    if (url.username || url.password || !this.allowedOrigins.includes(url.origin))
      return refuse("origin_not_allowed", "the URL's origin is not configured for this driver");
    this.current = null; // navigation always consumes the observation
    const opened = await this.run(["open", "--", url.href]);
    if (!opened.success) return refuse("backend_failed", "agent-browser could not open the page");
    return { ok: true, op: "open", origin: url.origin };
  }

  private async observe(): Promise<DriverResult> {
    const snap = await this.run(["snapshot", "-i"]);
    const data = record(snap.data);
    if (!snap.success || !data || typeof data.snapshot !== "string" || !record(data.refs))
      return refuse("backend_failed", "agent-browser returned no snapshot");
    let origin: string;
    try { origin = new URL(String(data.origin)).origin; } catch { return refuse("backend_failed", "snapshot has no page origin"); }
    if (!this.allowedOrigins.includes(origin)) { this.current = null; return refuse("origin_not_allowed", "the page left the configured origins"); }
    const refs = Object.entries(record(data.refs)!).slice(0, MAX_REFS).flatMap(([ref, value]) => {
      const entry = record(value);
      return /^e\d{1,5}$/.test(ref) && entry ? [{ ref, role: String(entry.role ?? ""), name: String(entry.name ?? "").slice(0, 500) }] : [];
    });
    const titled = await this.run(["get", "title"]);
    const title = String(record(titled.data)?.title ?? "").slice(0, 500);
    const text = clip(data.snapshot);
    this.current = { observationId: randomUUID(), sequence: ++this.sequence, origin, title, semanticText: text.text,
      omittedContent: text.omitted || Object.keys(record(data.refs)!).length > MAX_REFS, refs };
    return { ok: true, op: "observe", observation: this.current };
  }

  private requireFresh(observationId: unknown, ref: unknown): DriverResult | null {
    if (!this.current || observationId !== this.current.observationId)
      return refuse("stale_ref", "observe again: the observation was consumed by an effect or replaced");
    if (ref !== null && !this.current.refs.some(r => r.ref === ref))
      return refuse("stale_ref", "the ref is not in the current observation");
    return null;
  }

  private async effect(args: string[], op: "activate" | "scroll"): Promise<DriverResult> {
    this.current = null; // one effect per observation: the next action needs fresh readback
    const done = await this.run(args);
    return done.success ? { ok: true, op } : refuse("backend_failed", `agent-browser ${op} failed`);
  }

  /** Trusted runtime work (BA06 auth-state export/import), never a model operation: it runs in the same one-effect-at-a-time
   *  queue and consumes the current observation, because state load or save may navigate. The next action needs a fresh observe. */
  exclusive<T>(work: (run: AgentBrowserRunner) => Promise<T>): Promise<T> {
    const next = this.queue.then(() => { this.current = null; return work(this.run); },
      () => { this.current = null; return work(this.run); });
    this.queue = next.catch(() => undefined);
    return next;
  }

  async close(): Promise<void> { this.current = null; await this.run(["close"]).catch(() => undefined); }
}
