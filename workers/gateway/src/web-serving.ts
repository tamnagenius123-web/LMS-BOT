import { appDocumentHeaders } from "./web-security.js";

interface Worker<Env> {
  fetch(request: Request, env?: Env): Promise<Response>;
}

/**
 * Serve the built student app document; every other path and method goes to the existing gateway.
 *
 * Routing: the app routes by `location.hash` only (apps/web/src/core/context.ts), so every client view
 * lives under "/" and a fragment never reaches the server. There is deliberately no deep-path fallback:
 * "/courses" and friends stay with the gateway (a JSON 404), so the document can never shadow
 * /api/*, /memory/*, /actions, /browser/* or /health.
 *
 * Revision: the build's HTML sha256 is sent as `x-lms-web-revision` and as a strong ETag. With
 * `cache-control: no-cache` the browser revalidates every load; a matching If-None-Match gets a
 * body-less 304, and a deploy changes the hash, so a stale document is never reused.
 *
 * Security headers (DP04.24, web-security.ts): every app response, 200, HEAD and 304, carries the production policy.
 * Its script hashes come from the document itself: once per pinned revision, or per request when none is pinned.
 */
export function withStudentWeb<Env>(
  gateway: Worker<Env>,
  readHtml: () => BodyInit,
  htmlRevision?: string,
): Worker<Env> {
  const etag = htmlRevision === undefined ? null : `"${htmlRevision}"`;
  let pinned: Promise<Record<string, string>> | null = null;
  const security = () => {
    const compute = async () => appDocumentHeaders(await new Response(readHtml()).text());
    if (htmlRevision === undefined) return compute();
    pinned ??= compute().catch(error => { pinned = null; throw error; });
    return pinned;
  };
  return {
    async fetch(request, env) {
      const { pathname } = new URL(request.url);
      if ((request.method === "GET" || request.method === "HEAD") &&
          (pathname === "/" || pathname === "/index.html")) {
        const headers = new Headers({ ...await security(), "cache-control": "no-cache" });
        if (htmlRevision !== undefined && etag !== null) {
          headers.set("etag", etag);
          headers.set("x-lms-web-revision", htmlRevision);
          if (matchesEtag(request.headers.get("if-none-match"), etag))
            return new Response(null, { status: 304, headers });
        }
        headers.set("content-type", "text/html; charset=utf-8");
        return new Response(request.method === "HEAD" ? null : readHtml(), { headers });
      }
      return gateway.fetch(request, env);
    },
  };
}

/** RFC 9110 13.1.2 If-None-Match: weak comparison, any listed tag or "*" matches. */
function matchesEtag(header: string | null, etag: string): boolean {
  if (header === null) return false;
  return header.split(",").some(tag => {
    const value = tag.trim();
    return value === "*" || value.replace(/^W\//, "") === etag;
  });
}
