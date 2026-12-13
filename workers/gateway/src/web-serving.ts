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
 */
export function withStudentWeb<Env>(
  gateway: Worker<Env>,
  readHtml: () => BodyInit,
  htmlRevision?: string,
): Worker<Env> {
  const etag = htmlRevision === undefined ? null : `"${htmlRevision}"`;
  return {
    async fetch(request, env) {
      const { pathname } = new URL(request.url);
      if ((request.method === "GET" || request.method === "HEAD") &&
          (pathname === "/" || pathname === "/index.html")) {
        const headers = new Headers({
          "cache-control": "no-cache",
          "x-content-type-options": "nosniff",
        });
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
