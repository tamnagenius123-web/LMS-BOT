import type { CollectionPort, CourseTarget, ItemHeader, RawItem } from "../../../packages/contracts/src/collection.js";
import { CollectionError } from "../../../packages/core/src/collection.js";

// Canvas inventory source (F2, unit U30): the CollectionPort implementation
// the collection round was missing. Judgment recorded in decisions.tsv: the
// traversal itself — pagination following with cycle/page guards, body-
// before-diff, cursor checkpointing, completion reconciliation — already
// lives in packages/core/src/collection.ts (collectRound, U31) and is NOT
// duplicated here. This unit is the source side of that engine for Canvas:
// raw page/body outcomes in, contract-shaped SourcePage/RawItem out, with
// the failure classification F2 requires (an auth-shaped response where
// content was expected is awaiting-auth, never an empty successful course).
//
// The live Canvas routes stay blank: ORIGINALS_FIELDS §3's cookie/API route
// matrix is unobserved, and DESIGN forbids inventing endpoints from a
// familiar Canvas shape. So the actual fetching sits behind CanvasFetchPort
// — the seam a live implementation (F2-T1 observation) later fills, bound to
// its U19 session at construction. Tests drive this adapter with synthetic
// fixture outcomes only; nothing here names a URL, a cookie, or a token.

// One fetched body as the source reports it. Scope fields (tenant, source,
// course) are deliberately absent: the adapter stamps them from the target,
// so a payload can never assert another tenant's scope.
export interface CanvasItemBody {
  itemId: string; modifiedAt: string; kind: ItemHeader["kind"];
  title: string; body: string; sourceLocator: string; weekKey?: string;
  attachments: readonly { name: string; sourceLocator: string }[];
}

// auth-required: a login page, an auth redirect, a 401, or an auth-denied
// 403 arrived where content was expected (DESIGN §6.2 tells these apart from
// content failures). unavailable: the source could not be read at all.
// missing-body: the item was reached but no body came back — the inventory
// must show that as incomplete, not store a body-less item as collected.
export type CanvasPageOutcome =
  | { status: "ok"; items: readonly ItemHeader[]; nextCursor: string | null }
  | { status: "auth-required" }
  | { status: "unavailable" };
export type CanvasBodyOutcome =
  | { status: "ok"; item: CanvasItemBody }
  | { status: "auth-required" }
  | { status: "unavailable" }
  | { status: "missing-body" };
export interface CanvasFetchPort {
  fetchPage(target: CourseTarget, cursor: string | null): Promise<CanvasPageOutcome>;
  fetchBody(target: CourseTarget, header: ItemHeader): Promise<CanvasBodyOutcome>;
}

const faultFor = (status: "auth-required" | "unavailable"): CollectionError =>
  new CollectionError(status === "auth-required" ? "reauth_required" : "source_unavailable");

export function createCanvasSource(fetch: CanvasFetchPort): CollectionPort {
  // Fail closed on a wiring error: this source serves Canvas targets only,
  // and never lets a LearningX target pass as if it were collected here.
  const guard = (target: CourseTarget): void => {
    if (target.service !== "canvas") throw new CollectionError("invalid_output");
  };
  return {
    async list(target, cursor) {
      guard(target);
      const outcome = await fetch.fetchPage(target, cursor);
      if (outcome.status !== "ok") throw faultFor(outcome.status);
      return { items: outcome.items, nextCursor: outcome.nextCursor };
    },
    async body(target, header) {
      guard(target);
      const outcome = await fetch.fetchBody(target, header);
      if (outcome.status === "missing-body") throw new CollectionError("invalid_output");
      if (outcome.status !== "ok") throw faultFor(outcome.status);
      const item = outcome.item;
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
        attachments: item.attachments,
      };
      return raw;
    },
  };
}
