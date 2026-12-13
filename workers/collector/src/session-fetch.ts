import type { PortableCookie } from "../../../packages/contracts/src/browser-auth-state.js";
import type { CourseTarget, ItemHeader } from "../../../packages/contracts/src/collection.js";
import { CollectionError } from "../../../packages/core/src/collection.js";
import type { CanvasFetchPort, CanvasItemBody, CanvasRawResponse, CanvasResponseRules } from "./canvas-source.js";

// Session/API adapters over the routes BA11 observed (BA12.1). Source of every
// route, host and marker here: the BA11 route register
// (tests/fixtures/ssu-observed/source-register.json, 2026-12-13) and
// ORIGINALS_FIELDS sections 1, 3 and 6. Nothing is taken from a familiar Canvas
// shape: a route the register does not record is not called, and a field it
// does not list is left blank.
//
// Canvas REST answers GETs with the Canvas session cookies alone and pages by
// the Link header. One course is read as two streams in a fixed order —
// announcements (discussion_topics?only_announcements=true), then assignments —
// and the collection cursor is the registered route of the next page, path and
// query only. Bodies arrive inside the listing (no single-item route is
// recorded), so a body read hands back the page the item was listed on.
//
// Secrets: the port takes an injected fetch and an injected cookie supplier
// (the BA06 portable auth state, opened by the vault); it reads no secret
// itself. Cookies are sent only to the Canvas origin, a redirect off that
// origin is reported and never followed, and every fault carries only a
// CollectionError code — never a URL (the login chain carries sIdno and
// tokens), a cookie or an underlying error message.

export const SSU_ORIGINS = {
  lms: "https://lms.ssu.ac.kr", smartid: "https://smartid.ssu.ac.kr", canvas: "https://canvas.ssu.ac.kr",
} as const;
const CANVAS = SSU_ORIGINS.canvas;
// per_page is a registered query parameter; its value was not recorded, so this is our choice.
const PER_PAGE = 50;
const MAX_REDIRECTS = 5;
const announcementsPath = (courseId: string) => `/api/v1/courses/${courseId}/discussion_topics`;
const assignmentsPath = (courseId: string) => `/api/v1/courses/${courseId}/assignments`;
const firstAnnouncements = (courseId: string) => `${announcementsPath(courseId)}?only_announcements=true&per_page=${PER_PAGE}`;
const firstAssignments = (courseId: string) => `${assignmentsPath(courseId)}?per_page=${PER_PAGE}`;
const ROUTE = /^\/api\/v1\/courses\/(\d+)\/(discussion_topics|assignments)$/;

export type HttpFetch = (url: string,
  init: { method: "GET"; headers: Record<string, string>; redirect: "manual" }) => Promise<Response>;
// Null when the student has no usable stored school session.
export interface SchoolCookieSupplier { cookies(): Promise<readonly PortableCookie[] | null> }

// The Cookie header a browser would send to url from this jar (domain, path,
// Secure and expiry rules), or null when no cookie applies.
export function cookieHeaderFor(jar: readonly PortableCookie[], url: URL, nowMs: number): string | null {
  const host = url.hostname.toLowerCase();
  const pairs = jar.filter(c => {
    const domain = c.domain.toLowerCase();
    const domainMatch = domain.startsWith(".") ? host === domain.slice(1) || host.endsWith(domain) : host === domain;
    return domainMatch && url.pathname.startsWith(c.path) && (!c.secure || url.protocol === "https:")
      && (c.session || c.expires <= 0 || c.expires * 1000 > nowMs) && !/[;\r\n]/.test(c.name + c.value);
  }).map(c => `${c.name}=${c.value}`);
  return pairs.length ? pairs.join("; ") : null;
}

// The registered route a cursor names for this course, or a refusal. Checked
// before any request, so a tampered checkpoint can never carry cookies elsewhere.
function pageUrl(target: CourseTarget, cursor: string | null): URL {
  if (target.service !== "canvas" || !/^\d+$/.test(target.sourceId)) throw new CollectionError("invalid_output");
  let url: URL;
  try { url = new URL(cursor ?? firstAnnouncements(target.sourceId), CANVAS); } catch { throw new CollectionError("invalid_output"); }
  const route = ROUTE.exec(url.pathname);
  if (url.origin !== CANVAS || route?.[1] !== target.sourceId
    || (route[2] === "discussion_topics" && url.searchParams.get("only_announcements") !== "true"))
    throw new CollectionError("invalid_output");
  return url;
}

export interface SsuCanvasFetchOptions { fetch: HttpFetch; cookies: SchoolCookieSupplier; now?: () => number }
export function createSsuCanvasFetch(options: SsuCanvasFetchOptions): CanvasFetchPort {
  const lastPage = new Map<string, CanvasRawResponse>();
  const keyOf = (target: CourseTarget) => JSON.stringify([target.tenantId, target.sourceId]);
  const get = async (start: URL): Promise<CanvasRawResponse> => {
    let jar: readonly PortableCookie[] | null;
    try { jar = await options.cookies.cookies(); } catch { throw new CollectionError("source_unavailable"); }
    let url = start;
    for (let hop = 0; hop <= MAX_REDIRECTS; hop++) {
      const cookie = jar && cookieHeaderFor(jar, url, (options.now ?? Date.now)());
      if (!cookie) throw new CollectionError("reauth_required");
      let response: Response, body: string;
      try {
        response = await options.fetch(url.href, { method: "GET", redirect: "manual",
          headers: { accept: "application/json", cookie } });
        body = await response.text();
      } catch { throw new CollectionError("source_unavailable"); }
      const location = response.headers.get("location");
      if (response.status >= 300 && response.status < 400 && location) {
        let next: URL;
        try { next = new URL(location, url); } catch { throw new CollectionError("source_unavailable"); }
        // Off the Canvas origin (a login hop, typically): report where it points, never follow it.
        if (next.origin !== CANVAS) return { status: response.status, finalUrl: next.href, contentType: null, body: "", link: null };
        url = next;
        continue;
      }
      return { status: response.status, finalUrl: url.href, contentType: response.headers.get("content-type"),
        body, link: response.headers.get("link") };
    }
    throw new CollectionError("source_unavailable");
  };
  return {
    async fetchPage(target, cursor) {
      const raw = await get(pageUrl(target, cursor));
      lastPage.set(keyOf(target), raw);
      return raw;
    },
    // The page this course was last listed on; the rules pick the asked-for item out of it.
    async fetchBody(target) {
      const page = lastPage.get(keyOf(target));
      if (!page) throw new CollectionError("source_unavailable");
      return page;
    },
  };
}

const record = (v: unknown): Record<string, unknown> | null =>
  typeof v === "object" && v !== null && !Array.isArray(v) ? v as Record<string, unknown> : null;
const idOf = (v: unknown): string | null =>
  typeof v === "number" && Number.isSafeInteger(v) && v > 0 ? String(v) : typeof v === "string" && /^\d+$/.test(v) ? v : null;
const nullableText = (o: Record<string, unknown>, key: string): string | null | undefined =>
  !(key in o) ? undefined : o[key] === null ? null : typeof o[key] === "string" ? o[key] as string : undefined;
const canvasUrl = (v: unknown): URL | null => {
  if (typeof v !== "string") return null;
  try { const url = new URL(v); return url.origin === CANVAS ? url : null; } catch { return null; }
};

// attachments[].url is /files/<file_id>/download?download_frd=..&verifier=..
// (ORIGINALS_FIELDS section 3). The verifier is a capability, so the locator
// keeps path only. No attachment name field is recorded: the name stays blank.
function attachmentsOf(v: unknown): CanvasItemBody["attachments"] | null {
  if (v === undefined) return [];
  if (!Array.isArray(v)) return null;
  const out: { name: string; sourceLocator: string }[] = [];
  for (const entry of v) {
    const url = canvasUrl(record(entry)?.url);
    if (!url || !/^\/files\/\d+\/download$/.test(url.pathname)) return null;
    out.push({ name: "", sourceLocator: `${url.origin}${url.pathname}` });
  }
  return out;
}
function itemOf(stream: string, v: unknown): CanvasItemBody | null {
  const o = record(v), id = o && idOf(o.id), locator = o && canvasUrl(o.html_url);
  if (!o || !id || !locator) return null;
  if (stream === "discussion_topics") {
    const message = nullableText(o, "message"), postedAt = nullableText(o, "posted_at"), attachments = attachmentsOf(o.attachments);
    if (typeof o.title !== "string" || message === undefined || postedAt === undefined || !attachments) return null;
    return { itemId: `announcement:${id}`, modifiedAt: postedAt ?? "", kind: "notice", title: o.title,
      body: message ?? "", sourceLocator: locator.href, attachments };
  }
  const description = nullableText(o, "description");
  if (typeof o.name !== "string" || description === undefined) return null;
  // The register lists no modification time for an assignment; due_at is not one.
  return { itemId: `assignment:${id}`, modifiedAt: "", kind: "assignment", title: o.name,
    body: description ?? "", sourceLocator: locator.href, attachments: [] };
}
function nextLink(link: string | null | undefined, current: URL): URL | null | undefined {
  for (const part of (link ?? "").split(",")) {
    const match = /^\s*<([^>]*)>(.*)$/.exec(part);
    if (!match || !/;\s*rel="?next"?\s*(;|$)/.test(match[2]!)) continue;
    try { return new URL(match[1]!, current); } catch { return undefined; }
  }
  return null;
}

// The listing a response positively decodes to, with the cursor of the next
// registered page; null for anything else.
function decodeListing(body: string, raw: CanvasRawResponse): { items: CanvasItemBody[]; nextCursor: string | null } | null {
  let url: URL, parsed: unknown;
  try { url = new URL(raw.finalUrl); } catch { return null; }
  const route = ROUTE.exec(url.pathname);
  if (url.origin !== CANVAS || !route) return null;
  const [, courseId, stream] = route;
  if (stream === "discussion_topics" && url.searchParams.get("only_announcements") !== "true") return null;
  // BA11 did not record whether Canvas prefixes session-cookie JSON with
  // while(1); — tolerate exactly that prefix, nothing looser.
  try { parsed = JSON.parse(body.startsWith("while(1);") ? body.slice(9) : body); } catch { return null; }
  if (!Array.isArray(parsed)) return null;
  const items = parsed.map(entry => itemOf(stream!, entry));
  if (items.some(item => item === null) || new Set(items.map(item => item!.itemId)).size !== items.length) return null;
  const next = nextLink(raw.link, url);
  if (next === undefined) return null;
  if (next !== null && (next.origin !== CANVAS || next.pathname !== url.pathname
    || (stream === "discussion_topics" && next.searchParams.get("only_announcements") !== "true"))) return null;
  const nextCursor = next ? `${next.pathname}${next.search}`
    : stream === "discussion_topics" ? firstAssignments(courseId!) : null;
  return { items: items as CanvasItemBody[], nextCursor };
}

// Classification inputs from BA11: content comes from the Canvas host as JSON;
// smartID and the LMS host only appear on a Canvas read as a login hop; the
// markers are the observed smartID form and LMS integrated-login link. Each
// marker carries a literal double quote, which a JSON string body escapes, so
// a notice that merely mentions the login page cannot match one.
export const SSU_CANVAS_RULES: CanvasResponseRules = {
  contentHosts: [new URL(CANVAS).host],
  loginHosts: [new URL(SSU_ORIGINS.smartid).host, new URL(SSU_ORIGINS.lms).host],
  loginMarkers: ['name="LoginInfo"', 'href="https://lms.ssu.ac.kr/login?type=xn-sso-dir-sso"'],
  contentTypes: ["application/json"],
  decodePage(body, raw) {
    const listing = decodeListing(body, raw);
    return listing && { items: listing.items.map((item): ItemHeader =>
      ({ itemId: item.itemId, modifiedAt: item.modifiedAt, kind: item.kind })), nextCursor: listing.nextCursor };
  },
  decodeBody(body, raw, header) {
    const item = decodeListing(body, raw)?.items.find(candidate => candidate.itemId === header.itemId);
    return item && item.kind === header.kind ? item : null;
  },
};
