import type { CollectionPort, CourseTarget, ItemHeader, RawItem } from "../../../packages/contracts/src/collection.js";
import { CollectionError } from "../../../packages/core/src/collection.js";

// Canvas inventory source (F2, unit U30): the CollectionPort implementation
// the collection round was missing. Judgment recorded in decisions.tsv: the
// traversal itself — pagination following with cycle/page guards, body-
// before-diff, cursor checkpointing, completion reconciliation — already
// lives in packages/core/src/collection.ts (collectRound, U31) and is NOT
// duplicated here. This unit is the source side of that engine for Canvas:
// raw responses in, contract-shaped SourcePage/RawItem out, with the failure
// classification F2 requires made here from the raw response itself (an
// auth-shaped response where content was expected is awaiting-auth, never an
// empty successful course — an empty listing counts only when the response is
// positively content and positively decodes as a listing).
//
// No route is named here. The actual fetching sits behind CanvasFetchPort;
// the production port and rules for the BA11-observed SSU routes live in
// session-fetch.ts (BA12.1), and tests may drive this adapter with synthetic
// raw responses. Nothing here names a URL, a cookie, or a token.

// One fetched body as the source reports it. Scope fields (tenant, source,
// course) are deliberately absent: the adapter stamps them from the target,
// so a payload can never assert another tenant's scope.
export interface CanvasItemBody {
  itemId: string; modifiedAt: string; kind: ItemHeader["kind"];
  title: string; body: string; sourceLocator: string; weekKey?: string;
  attachments: readonly { name: string; sourceLocator: string }[]; dueAt?: string;
}

// What the fetch port hands back: the response as it arrived, unjudged. The
// port follows redirects and reports where it ended up; deciding what the
// response IS happens here, at the adapter boundary, never in the port.
// link is the raw Link header when the source paginates by it (BA11: Canvas REST does).
export interface CanvasRawResponse { status: number; finalUrl: string; contentType: string | null; body: string; link?: string | null }
export interface CanvasFetchPort {
  fetchPage(target: CourseTarget, cursor: string | null): Promise<CanvasRawResponse>;
  fetchBody(target: CourseTarget, header: ItemHeader): Promise<CanvasRawResponse>;
}
// Everything route-specific is injected, because none of it is observed yet:
// which hosts serve content and which serve login, what marks a login page,
// which media types a listing/body arrives as, and how one decodes. A decoder
// returns null for anything it does not positively recognise — it must never
// turn an unrecognised document into an empty listing. The raw response (and,
// for a body, the header asked for) is passed too, for decoders whose page
// position lives in the URL or Link header rather than the body.
export interface CanvasResponseRules {
  contentHosts: readonly string[]; loginHosts: readonly string[];
  loginMarkers: readonly string[]; contentTypes: readonly string[];
  decodePage(body: string, raw: CanvasRawResponse): { items: readonly ItemHeader[]; nextCursor: string | null } | null;
  decodeBody(body: string, raw: CanvasRawResponse, header: ItemHeader): CanvasItemBody | null;
}

// content: positively a successful response of the expected kind from a content
// host. auth-required: a login host after redirects, a 401, or a login-page
// marker — whatever the status, so a 200 HTML login page is never content
// (DESIGN §6.2). unavailable: everything else; nothing is content by default.
export type CanvasResponseClass = "content" | "auth-required" | "unavailable";
export function classifyCanvasResponse(raw: CanvasRawResponse, rules: CanvasResponseRules): CanvasResponseClass {
  let host: string;
  try { host = new URL(raw.finalUrl).host.toLowerCase(); } catch { return "unavailable"; }
  if (rules.loginHosts.includes(host) || raw.status === 401
    || rules.loginMarkers.some(marker => raw.body.includes(marker))) return "auth-required";
  const mediaType = raw.contentType?.split(";")[0]!.trim().toLowerCase() ?? "";
  return raw.status >= 200 && raw.status < 300 && rules.contentHosts.includes(host)
    && rules.contentTypes.includes(mediaType) ? "content" : "unavailable";
}

export function createCanvasSource(fetch: CanvasFetchPort, rules: CanvasResponseRules): CollectionPort {
  // Fail closed on a wiring error: this source serves Canvas targets only,
  // and never lets a LearningX target pass as if it were collected here.
  const guard = (target: CourseTarget): void => {
    if (target.service !== "canvas") throw new CollectionError("invalid_output");
  };
  // The one gate every response passes: classified first, decoded only as
  // content, and an undecodable content response is a fault, not "no items".
  const read = <T>(raw: CanvasRawResponse, decode: (body: string, raw: CanvasRawResponse) => T | null): T => {
    const kind = classifyCanvasResponse(raw, rules);
    if (kind !== "content") throw new CollectionError(kind === "auth-required" ? "reauth_required" : "source_unavailable");
    const decoded = decode(raw.body, raw);
    if (decoded === null) throw new CollectionError("invalid_output");
    return decoded;
  };
  return {
    async list(target, cursor) {
      guard(target);
      const page = read(await fetch.fetchPage(target, cursor), (body, raw) => rules.decodePage(body, raw));
      return { items: page.items, nextCursor: page.nextCursor };
    },
    async body(target, header) {
      guard(target);
      const item = read(await fetch.fetchBody(target, header), (body, raw) => rules.decodeBody(body, raw, header));
      // The fetched body must belong to the header that was asked for, and
      // must actually carry a body; the round re-checks scope on its side,
      // but this boundary never stamps bodyFetched onto an absent body.
      if (item.itemId !== header.itemId || typeof item.body !== "string")
        throw new CollectionError("invalid_output");
      const raw: RawItem = {
        itemId: item.itemId, modifiedAt: item.modifiedAt, kind: item.kind,
        tenantId: target.tenantId, sourceId: target.sourceId, courseKey: target.courseKey,
        body: item.body, title: item.title, sourceLocator: item.sourceLocator, bodyFetched: true,
        ...(item.weekKey ? { weekKey: item.weekKey } : {}),
        attachments: item.attachments, ...(item.dueAt !== undefined ? { dueAt: item.dueAt } : {}),
      };
      return raw;
    },
  };
}
