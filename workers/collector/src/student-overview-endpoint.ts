import type { ObjectStorePort } from "../../../packages/vault/src/object-store.js";
import { VaultStore } from "../../../packages/vault/src/vault-store.js";
import { timetableOverviewPort } from "./student-timetable-overview.js";
import { TimetableStore } from "./timetable.js";

// The collector's read-model surface for the gateway (BE06). The
// gateway supplies the verified tenant and user over the COLLECTOR
// service binding — the same trusted-channel posture as the action
// entrypoint, whose envelopes also carry identity — and this surface
// answers with the projected committed overview, JSON null when no
// timetable has been committed for the principal, or 503 when the read
// model is not bound (no OBJECTS port, or no active term configured).
// The composition root supplies the active term (ACTIVE_TERM), as
// timetableOverviewPort's contract requires.
export interface StudentOverviewReadEnv {
  OBJECTS?: ObjectStorePort;
  ACTIVE_TERM?: string;
}

const isScope = (value: unknown): value is { tenantId: string; userId: string } => {
  if (typeof value !== "object" || value === null || Array.isArray(value)) return false;
  const fields = value as Record<string, unknown>;
  return Object.keys(fields).length === 2
    && typeof fields.tenantId === "string" && fields.tenantId.trim().length > 0
    && typeof fields.userId === "string" && fields.userId.trim().length > 0;
};

function json(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "content-type": "application/json", "cache-control": "private, no-store" },
  });
}

export async function handleStudentOverviewRead(
  request: Request,
  env: StudentOverviewReadEnv,
): Promise<Response> {
  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return json({ status: "bad_request" }, 400);
  }
  if (!isScope(body)) return json({ status: "bad_request" }, 400);
  const term = env.ACTIVE_TERM?.trim();
  if (!env.OBJECTS || !term) return json({ status: "unavailable" }, 503);
  try {
    const store = new TimetableStore(new VaultStore(env.OBJECTS), {
      now: () => new Date().toISOString(),
      release: "collector-overview-read",
    });
    const overview = await timetableOverviewPort(store, term).readOverview(body.tenantId, body.userId);
    return json(overview);
  } catch {
    return json({ status: "unavailable" }, 503);
  }
}
