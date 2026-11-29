interface Worker<Env> {
  fetch(request: Request, env?: Env): Promise<Response>;
}

/** Serve the immutable demo artifact; all other paths/methods go to the existing gateway. */
export function withStudentWeb<Env>(
  gateway: Worker<Env>,
  readHtml: () => BodyInit,
): Worker<Env> {
  return {
    async fetch(request, env) {
      const { pathname } = new URL(request.url);
      if ((request.method === "GET" || request.method === "HEAD") &&
          (pathname === "/" || pathname === "/index.html")) {
        return new Response(request.method === "HEAD" ? null : readHtml(), {
          headers: {
            "content-type": "text/html; charset=utf-8",
            "cache-control": "no-cache",
            "x-content-type-options": "nosniff",
          },
        });
      }
      return gateway.fetch(request, env);
    },
  };
}
