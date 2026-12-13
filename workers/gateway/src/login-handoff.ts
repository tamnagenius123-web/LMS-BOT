import { z } from "zod";
import {
  HANDOFF_REASONS, type HandoffOwner, type HandoffReason, type HandoffView, type LoginHandoff,
} from "../../../packages/contracts/src/login-handoff.js";
import { cancelHandoff, handoffState, openHandoff, resumeHandoff } from "../../../packages/core/src/login-handoff.js";
import { readAppSession, sessionCookie } from "./browser-auth.js";
import { handleStudentConnect, type StudentConnectionEnv } from "./student-connection.js";

// School-login handoff routes (issue #833, BA09-lite). A student told to
// finish the school login opens a lease (POST), and a reauth_required
// collection fault opens one for a connected student; the student
// finishes the login on the school site and resumes. Resume re-runs the existing connection handler with the
// submitted proof, in request memory only, and closes the lease only
// when that handler reports a verified connection. While live LMS
// verification is unbound (#814) resume reports that outcome and the
// lease stays open: nothing is marked resumed without verification.
// A student without an application session yet is tracked by a
// separate handoff cookie that grants no read authority.

export interface HandoffStorePort {
  read(key: string): Promise<LoginHandoff | null>;
  write(key: string, handoff: LoginHandoff): Promise<void>;
}

export interface LoginHandoffEnv extends StudentConnectionEnv {
  LOGIN_HANDOFFS?: HandoffStorePort;
}

type Handler = (request: Request, env: LoginHandoffEnv) => Promise<Response>;

const HANDOFF_COOKIE = "__Host-lms-handoff";
const NONE: HandoffView = { state: "none", handoffId: null, reason: null, detail: null, openedAt: null, deadline: null, browserAttached: false };

function json(body: unknown, status = 200, headers: Headers | Record<string, string> = {}): Response {
  const out = new Headers(headers);
  out.set("cache-control", "private, no-store");
  out.set("x-content-type-options", "nosniff");
  return Response.json(body, { status, headers: out });
}

const sameOriginPost = (request: Request, url: URL) => url.protocol === "https:" && request.headers.get("origin") === url.origin;

function handoffToken(request: Request): string | null {
  for (const part of (request.headers.get("cookie") ?? "").split(";")) {
    const [name, value] = part.trim().split("=");
    if (name === HANDOFF_COOKIE && value && /^[a-f0-9]{64}$/.test(value)) return value;
  }
  return null;
}

async function sha256Hex(value: string): Promise<string> {
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(value));
  return Array.from(new Uint8Array(digest), b => b.toString(16).padStart(2, "0")).join("");
}

function randomHex(): string {
  const bytes = new Uint8Array(32);
  crypto.getRandomValues(bytes);
  return Array.from(bytes, b => b.toString(16).padStart(2, "0")).join("");
}

const handoffCookie = (token: string) => `${HANDOFF_COOKIE}=${token}; Path=/; HttpOnly; Secure; SameSite=Lax; Max-Age=1800`;
const clearedHandoffCookie = `${HANDOFF_COOKIE}=; Path=/; HttpOnly; Secure; SameSite=Lax; Max-Age=0`;

// The lease is keyed per owner: the application session's owner when
// one exists, otherwise the digest of the handoff cookie.
async function locate(request: Request, env: LoginHandoffEnv): Promise<{ key: string; owner: HandoffOwner; token: string | null } | null> {
  const session = sessionCookie(request);
  if (session) {
    if (!env.APP_SESSIONS) throw new Error("sessions unavailable");
    const s = await readAppSession(session, env.APP_SESSIONS);
    if (s) return { key: `session:${s.tenantId}:${s.userId}`, owner: { kind: "session", tenantId: s.tenantId, userId: s.userId }, token: null };
  }
  const token = handoffToken(request);
  return token ? { key: `pending:${await sha256Hex(token)}`, owner: { kind: "pending" }, token } : null;
}

function view(h: LoginHandoff | null, nowMs: number): HandoffView {
  if (!h) return NONE;
  return { state: handoffState(h, nowMs), handoffId: h.handoffId, reason: h.reason, detail: h.detail, openedAt: h.openedAt,
    deadline: h.deadline, browserAttached: h.attachment !== null };
}
export { view as handoffView };

// Opens (or reuses) the caller's lease. A caller without an application
// session gets a fresh handoff cookie; the cookie is returned so the
// caller can set it.
async function openFor(request: Request, env: LoginHandoffEnv, store: HandoffStorePort, reason: HandoffReason,
  detail: string, nowMs: number): Promise<{ lease: LoginHandoff; token: string | null }> {
  let where = await locate(request, env);
  let token: string | null = null;
  if (!where) {
    token = randomHex();
    where = { key: `pending:${await sha256Hex(token)}`, owner: { kind: "pending" }, token };
  }
  const existing = await store.read(where.key);
  const lease = openHandoff(existing, { handoffId: crypto.randomUUID(), owner: where.owner, reason, detail, nowMs });
  if (lease !== existing) await store.write(where.key, lease);
  return { lease, token };
}

// Wraps the collect handler: its response is returned unchanged, and a
// reauth_required collection fault opens (or reuses) the connected
// student's lease. The connect handler is deliberately not wrapped: an
// unverified connection attempt writes no durable state and sets no
// cookie (#753, #806), so a student who must finish the school login
// opens the lease explicitly with handleLoginHandoffOpen.
export function withLoginHandoff(handler: Handler, now: () => number = Date.now): Handler {
  return async (request, env) => {
    const probe = request.clone();
    const response = await handler(request, env);
    const store = env.LOGIN_HANDOFFS;
    if (!store || response.status !== 200) return response;
    const body = await response.clone().json().catch(() => null) as { collection?: { fault?: string; reason?: string | null } } | null;
    if (body?.collection?.fault !== "reauth_required") return response;
    try {
      // Only a student with an application session reaches collection; never mint a pending owner here.
      if ((await locate(probe, env))?.owner.kind !== "session") return response;
      await openFor(probe, env, store, "reauth_required", body.collection.reason ?? "", now());
      return response;
    } catch {
      return response; // The collection outcome stands; the lease can be opened on the next outcome.
    }
  };
}

const openSchema = z.strictObject({ reason: z.enum(HANDOFF_REASONS).optional(), detail: z.string().max(500).optional() });

// POST: the student chooses to finish the school login themselves after
// a needs_user_action outcome. Opening grants no read authority.
export async function handleLoginHandoffOpen(request: Request, env: LoginHandoffEnv, now: () => number = Date.now): Promise<Response> {
  const url = new URL(request.url);
  if (!sameOriginPost(request, url)) return json({ status: "forbidden" }, 403);
  const store = env.LOGIN_HANDOFFS;
  if (!store) return json({ status: "unavailable" }, 503);
  const body = openSchema.safeParse(await request.json().catch(() => ({})));
  if (!body.success) return json({ status: "bad_request" }, 400);
  try {
    const nowMs = now();
    const { lease, token } = await openFor(request, env, store, body.data.reason ?? "needs_user_action", body.data.detail ?? "", nowMs);
    return json({ status: "open", handoff: view(lease, nowMs) }, 200, token ? { "set-cookie": handoffCookie(token) } : {});
  } catch {
    return json({ status: "unavailable" }, 503);
  }
}

export async function handleLoginHandoffStatus(request: Request, env: LoginHandoffEnv, now: () => number = Date.now): Promise<Response> {
  const url = new URL(request.url);
  const origin = request.headers.get("origin");
  if (url.protocol !== "https:" || (origin !== null && origin !== url.origin)) return json({ status: "forbidden" }, 403);
  if (!env.LOGIN_HANDOFFS) return json({ status: "unavailable" }, 503);
  try {
    const where = await locate(request, env);
    return json(view(where ? await env.LOGIN_HANDOFFS.read(where.key) : null, now()));
  } catch {
    return json({ status: "unavailable" }, 503);
  }
}

const proofSchema = z.strictObject({ kind: z.literal("credentials"), loginId: z.string(), password: z.string() });

export async function handleLoginHandoffResume(request: Request, env: LoginHandoffEnv, now: () => number = Date.now): Promise<Response> {
  const url = new URL(request.url);
  if (!sameOriginPost(request, url)) return json({ status: "forbidden" }, 403);
  const store = env.LOGIN_HANDOFFS;
  if (!store) return json({ status: "unavailable" }, 503);
  const proof = proofSchema.safeParse(await request.json().catch(() => null));
  if (!proof.success) return json({ status: "bad_request" }, 400);
  try {
    const where = await locate(request, env);
    const lease = where ? await store.read(where.key) : null;
    if (!where || !lease) return json({ status: "no_handoff", handoff: NONE }, 404);
    const gate = resumeHandoff(lease, { verified: false }, now());
    if (!gate.ok) return json({ status: gate.reason, handoff: view(lease, now()) }, 409);
    // Re-run the existing verification and verified-connection path; the proof stays in request memory.
    const connect = await handleStudentConnect(new Request(url.origin + "/api/student/connect", {
      method: "POST", headers: { origin: url.origin, cookie: request.headers.get("cookie") ?? "", "content-type": "application/json" },
      body: JSON.stringify({ loginId: proof.data.loginId, password: proof.data.password }),
    }), env);
    const connection = await connect.json().catch(() => null) as { state?: string } | null;
    const verified = connect.status === 200 && connection?.state === "connected";
    const result = resumeHandoff(lease, { verified }, now());
    if (!result.ok) return json({ status: result.reason, handoff: view(lease, now()), connection }, 409);
    const headers = new Headers();
    if (verified) {
      await store.write(where.key, result.handoff);
      const issued = connect.headers.get("set-cookie");
      if (issued) headers.append("set-cookie", issued);
      if (where.token) headers.append("set-cookie", clearedHandoffCookie);
    }
    return json({ status: verified ? "resumed" : "not_verified", handoff: view(result.handoff, now()), connection },
      connect.status === 200 ? 200 : connect.status, headers);
  } catch {
    return json({ status: "unavailable" }, 503);
  }
}

export async function handleLoginHandoffCancel(request: Request, env: LoginHandoffEnv, now: () => number = Date.now): Promise<Response> {
  const url = new URL(request.url);
  if (!sameOriginPost(request, url)) return json({ status: "forbidden" }, 403);
  const store = env.LOGIN_HANDOFFS;
  if (!store) return json({ status: "unavailable" }, 503);
  try {
    const where = await locate(request, env);
    const lease = where ? await store.read(where.key) : null;
    if (!where || !lease) return json({ status: "no_handoff", handoff: NONE }, 404);
    const result = cancelHandoff(lease, now());
    if (!result.ok) return json({ status: result.reason, handoff: view(lease, now()) }, 409);
    await store.write(where.key, result.handoff);
    return json({ status: "cancelled", handoff: view(result.handoff, now()) }, 200,
      where.token ? { "set-cookie": clearedHandoffCookie } : {});
  } catch {
    return json({ status: "unavailable" }, 503);
  }
}
