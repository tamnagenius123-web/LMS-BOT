// Synthetic raw-response fixtures for the Canvas source. The hosts, media
// type, and login marker are invented labels (the live route matrix is
// unobserved); the wire format here is plain JSON chosen by this fixture.
import type { ItemHeader } from "../packages/contracts/src/collection.js";
import type { CanvasItemBody, CanvasRawResponse, CanvasResponseRules } from "../workers/collector/src/canvas-source.js";

export type CanvasPageOutcome =
  | { status: "ok"; items: readonly ItemHeader[]; nextCursor: string | null }
  | { status: "auth-required" } | { status: "unavailable" };
export type CanvasBodyOutcome =
  | { status: "ok"; item: CanvasItemBody }
  | { status: "auth-required" } | { status: "unavailable" } | { status: "missing-body" };

export const CONTENT_URL = "https://lms.synthetic.test/listing";
export const LOGIN_URL = "https://login.synthetic.test/sso";
export const LOGIN_HTML = "<html><form id=\"synthetic-login-form\"></form></html>";
const object = (body: string): Record<string, unknown> | null => {
  try {
    const value: unknown = JSON.parse(body);
    return typeof value === "object" && value !== null && !Array.isArray(value) ? value as Record<string, unknown> : null;
  } catch { return null; }
};
export const RULES: CanvasResponseRules = {
  contentHosts: ["lms.synthetic.test"], loginHosts: ["login.synthetic.test"],
  loginMarkers: ["synthetic-login-form"], contentTypes: ["application/json"],
  decodePage: body => {
    const page = object(body);
    return page && Array.isArray(page.items) && (page.nextCursor === null || typeof page.nextCursor === "string")
      ? { items: page.items as ItemHeader[], nextCursor: page.nextCursor } : null;
  },
  decodeBody: body => {
    const item = object(body);
    return item && typeof item.body === "string" ? item as unknown as CanvasItemBody : null;
  },
};
export const json = (payload: unknown): CanvasRawResponse =>
  ({ status: 200, finalUrl: CONTENT_URL, contentType: "application/json; charset=utf-8", body: JSON.stringify(payload) });
/** The raw response a scripted outcome stands for: what the adapter must classify. */
export function rawOf(outcome: CanvasPageOutcome | CanvasBodyOutcome): CanvasRawResponse {
  if (outcome.status === "auth-required") return { status: 200, finalUrl: LOGIN_URL, contentType: "text/html", body: LOGIN_HTML };
  if (outcome.status === "unavailable") return { status: 503, finalUrl: CONTENT_URL, contentType: "text/html", body: "" };
  if (outcome.status === "missing-body") return json({ itemId: "absent" });
  return json("item" in outcome ? outcome.item : { items: outcome.items, nextCursor: outcome.nextCursor });
}
