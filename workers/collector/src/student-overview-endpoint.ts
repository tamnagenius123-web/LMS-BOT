import { studentCollectionAuthoritySchema, type StudentCollectionAuthorityPort } from "../../../packages/contracts/src/student-collection.js";
import type { ObjectStorePort } from "../../../packages/vault/src/object-store.js";
import { VaultStore } from "../../../packages/vault/src/vault-store.js";
import { timetableOverviewPort } from "./student-timetable-overview.js";
import { TimetableStore } from "./timetable.js";

// The named service binding establishes the caller; the authority port checks
// the original student session and connection generation around every read.
// An absent timetable returns null only while that authority is still current.
export interface StudentOverviewReadEnv {
  OBJECTS?: ObjectStorePort;
  ACTIVE_TERM?: string;
  STUDENT_COLLECTION_AUTHORITY?: StudentCollectionAuthorityPort;
}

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
  const parsed = studentCollectionAuthoritySchema.safeParse(body);
  if (!parsed.success) return json({ status: "bad_request" }, 400);
  const authority = parsed.data, validity = env.STUDENT_COLLECTION_AUTHORITY;
  const term = env.ACTIVE_TERM?.trim();
  if (!env.OBJECTS || !term || !validity) return json({ status: "unavailable" }, 503);
  try {
    if (await validity.current(authority) !== true) return json({ status: "forbidden" }, 403);
    const store = new TimetableStore(new VaultStore(env.OBJECTS), {
      now: () => new Date().toISOString(),
      release: "collector-overview-read",
    });
    const overview = await timetableOverviewPort(store, term).readOverview(authority.tenantId, authority.userId);
    if (await validity.current(authority) !== true) return json({ status: "forbidden" }, 403);
    return json(overview);
  } catch {
    return json({ status: "unavailable" }, 503);
  }
}
