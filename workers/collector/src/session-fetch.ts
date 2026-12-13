import type { PortableCookie } from "../../../packages/contracts/src/browser-auth-state.js";
import type { CourseTarget, ItemHeader } from "../../../packages/contracts/src/collection.js";
import { CollectionError } from "../../../packages/core/src/collection.js";
import type { NotebookOwner } from "../../../packages/vault/src/learner-memory/notebooks.js";
import { classifyCanvasResponse, createCanvasSource, type CanvasFetchPort, type CanvasItemBody, type CanvasRawResponse,
  type CanvasResponseRules } from "./canvas-source.js";
import type { AuthenticatedCollectionSources } from "./fanout.js";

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

// The cookies a browser would send to url from this jar (domain, path, Secure
// and expiry rules), in jar order.
function applicableCookies(jar: readonly PortableCookie[], url: URL, nowMs: number): PortableCookie[] {
  const host = url.hostname.toLowerCase();
  return jar.filter(c => {
    const domain = c.domain.toLowerCase();
    const domainMatch = domain.startsWith(".") ? host === domain.slice(1) || host.endsWith(domain) : host === domain;
    return domainMatch && url.pathname.startsWith(c.path) && (!c.secure || url.protocol === "https:")
      && (c.session || c.expires <= 0 || c.expires * 1000 > nowMs) && !/[;\r\n]/.test(c.name + c.value);
  });
}
// The Cookie header for url, or null when no cookie applies.
export function cookieHeaderFor(jar: readonly PortableCookie[], url: URL, nowMs: number): string | null {
  const pairs = applicableCookies(jar, url, nowMs).map(c => `${c.name}=${c.value}`);
  return pairs.length ? pairs.join("; ") : null;
}

export interface SsuSessionOptions { fetch: HttpFetch; cookies: SchoolCookieSupplier; now?: () => number }
// Request headers carrying this session's credentials for url, or null when the jar has none for it.
type Credentials = (jar: readonly PortableCookie[], url: URL, nowMs: number) => Record<string, string> | null;

// One GET on the session, redirects followed by hand within `origin` only. A
// redirect elsewhere is reported (status and target) and never followed, so
// credentials reach no other host. Faults are bare codes.
async function sessionGet(options: SsuSessionOptions, start: URL, origin: string,
  credentials: Credentials): Promise<CanvasRawResponse> {
  let jar: readonly PortableCookie[] | null;
  try { jar = await options.cookies.cookies(); } catch { throw new CollectionError("source_unavailable"); }
  let url = start;
  for (let hop = 0; hop <= MAX_REDIRECTS; hop++) {
    const headers = jar && credentials(jar, url, (options.now ?? Date.now)());
    if (!headers) throw new CollectionError("reauth_required");
    let response: Response, body: string;
    try {
      response = await options.fetch(url.href, { method: "GET", redirect: "manual", headers });
      body = await response.text();
    } catch { throw new CollectionError("source_unavailable"); }
    const location = response.headers.get("location");
    if (response.status >= 300 && response.status < 400 && location) {
      let next: URL;
      try { next = new URL(location, url); } catch { throw new CollectionError("source_unavailable"); }
      if (next.origin !== origin) return { status: response.status, finalUrl: next.href, contentType: null, body: "", link: null };
      url = next;
      continue;
    }
    return { status: response.status, finalUrl: url.href, contentType: response.headers.get("content-type"),
      body, link: response.headers.get("link") };
  }
  throw new CollectionError("source_unavailable");
}
const withCookies: Credentials = (jar, url, nowMs) => {
  const cookie = cookieHeaderFor(jar, url, nowMs);
  return cookie ? { accept: "application/json", cookie } : null;
};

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

export function createSsuCanvasFetch(options: SsuSessionOptions): CanvasFetchPort {
  const lastPage = new Map<string, CanvasRawResponse>();
  const keyOf = (target: CourseTarget) => JSON.stringify([target.tenantId, target.sourceId]);
  return {
    async fetchPage(target, cursor) {
      const raw = await sessionGet(options, pageUrl(target, cursor), CANVAS, withCookies);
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
const DUE_AT = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(:\d{2}(\.\d+)?)?(Z|[+-]\d{2}:\d{2})$/;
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
  // The register lists no modification time for an assignment; due_at is not one. It is the LMS deadline (U54), kept
  // as served when it is a full timestamp with an offset; null, missing or anything else is no deadline, not a fault.
  const dueAt = typeof o.due_at === "string" && DUE_AT.test(o.due_at) && !Number.isNaN(Date.parse(o.due_at)) ? o.due_at : undefined;
  return { itemId: `assignment:${id}`, modifiedAt: "", kind: "assignment", title: o.name,
    body: description ?? "", sourceLocator: locator.href, attachments: [], ...(dueAt ? { dueAt } : {}) };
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

// LearningX (/learningx/api/v1/...) takes Authorization: Bearer <xn_api_token
// cookie> and answers 401 { message } without it (register probe
// learningx.unauthenticated). Only the Bearer header is sent; without the
// token cookie nothing is sent at all.
const withBearer: Credentials = (jar, url, nowMs) => {
  const token = applicableCookies(jar, url, nowMs).find(c => c.name === "xn_api_token")?.value;
  return token ? { accept: "application/json", authorization: `Bearer ${token}` } : null;
};

// The student's courses for one LearningX term, from the dashboard's
// learn_activities/courses route. Their ids equal the Canvas course ids (14 of
// 14 matched in BA11), so each is a valid Canvas CourseTarget sourceId. They
// are candidates only: BA11 observed no join key from a u-Saint timetable
// cell to a Canvas course (the cell shows text only), so nothing here binds a
// timetable course, and the link is reported as unconfirmed.
export interface SsuCourseCandidates {
  timetableLink: "unconfirmed";
  courses: readonly { canvasCourseId: string; name: string; termId: string }[];
}
export async function readSsuCourseCandidates(options: SsuSessionOptions, termId: string): Promise<SsuCourseCandidates> {
  if (!/^\d+$/.test(termId)) throw new CollectionError("invalid_output");
  const raw = await sessionGet(options, new URL(`/learningx/api/v1/learn_activities/courses?term_ids[]=${termId}`, CANVAS),
    CANVAS, withBearer);
  const kind = classifyCanvasResponse(raw, SSU_CANVAS_RULES);
  if (kind !== "content") throw new CollectionError(kind === "auth-required" ? "reauth_required" : "source_unavailable");
  let parsed: unknown;
  try { parsed = JSON.parse(raw.body); } catch { throw new CollectionError("invalid_output"); }
  if (!Array.isArray(parsed)) throw new CollectionError("invalid_output");
  const courses = parsed.map(entry => {
    const o = record(entry), id = o && idOf(o.id);
    if (!o || !id || typeof o.name !== "string" || idOf(o.term_id) !== termId) throw new CollectionError("invalid_output");
    return { canvasCourseId: id, name: o.name, termId };
  });
  if (new Set(courses.map(c => c.canvasCourseId)).size !== courses.length) throw new CollectionError("invalid_output");
  return { timetableLink: "unconfirmed", courses };
}

// The LMS session probe: GET /session/status with the LMS cookies and the
// page script's headers returns { authenticated, expires_at, reason,
// server_now, ttl } (ORIGINALS_FIELDS section 9). This is the LMS app session;
// Canvas and smartID lifetimes were not measured, so a Canvas read still
// classifies its own response. No stored session, a 401 or a hop to the
// smartID host is false; any other answer is not evidence either way.
export async function ssuLmsSessionCurrent(options: SsuSessionOptions): Promise<boolean> {
  const lms = SSU_ORIGINS.lms;
  let raw: CanvasRawResponse;
  try {
    raw = await sessionGet(options, new URL("/session/status", lms), lms, (jar, url, nowMs) => {
      const cookie = cookieHeaderFor(jar, url, nowMs);
      return cookie ? { accept: "application/json", "x-requested-with": "XMLHttpRequest", cookie } : null;
    });
  } catch (error) {
    if (error instanceof CollectionError && error.code === "reauth_required") return false;
    throw error;
  }
  let host = "";
  try { host = new URL(raw.finalUrl).host; } catch { /* unreadable target stays unavailable */ }
  if (raw.status === 401 || host === new URL(SSU_ORIGINS.smartid).host) return false;
  const mediaType = raw.contentType?.split(";")[0]!.trim().toLowerCase();
  if (raw.status === 200 && host === new URL(lms).host && mediaType === "application/json") {
    try {
      const authenticated = record(JSON.parse(raw.body))?.authenticated;
      if (typeof authenticated === "boolean") return authenticated;
    } catch { /* not the status document */ }
  }
  throw new CollectionError("source_unavailable");
}

// The composition seam into the existing student collection flow. The school
// auth state is opened by whoever holds it (the BA06 BrowserAuthStateStore in
// the student's secret store); the owner returned is the one its sealed slot
// names, which the flow checks against the requesting student. A student
// with no stored state gets null (the flow then reports the source unready).
// timetable is deliberately absent: the u-Saint capture is a WebDynpro page
// read (browser path), and no join key from its cells to a Canvas course was
// observed, so no capture or mapping is offered here.
export interface SchoolAuthStatePort {
  open(owner: NotebookOwner): Promise<{ owner: NotebookOwner; cookies: readonly PortableCookie[] } | null>;
}
export function ssuStudentCollectionSources(deps: { fetch: HttpFetch; authState: SchoolAuthStatePort; now?: () => number }):
  AuthenticatedCollectionSources {
  return {
    async open(owner) {
      const opened = await deps.authState.open(owner);
      if (!opened) return null;
      const cookies = opened.cookies;
      const options: SsuSessionOptions = { fetch: deps.fetch, cookies: { cookies: async () => cookies }, now: deps.now };
      return { owner: opened.owner, source: createCanvasSource(createSsuCanvasFetch(options), SSU_CANVAS_RULES),
        current: () => ssuLmsSessionCurrent(options) };
    },
  };
}
