// Digest worker (README: 공지 요약·캘린더). Skeleton scope: the package is
// wired into the workspace and the root typecheck, and exposes its health
// surface only. Product behavior lands with this worker's own units.

function json(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } });
}

export default {
  async fetch(request: Request): Promise<Response> {
    const url = new URL(request.url);
    if (request.method === "GET" && url.pathname === "/health")
      return json({ worker: "digest", status: "ok" });
    return json({ worker: "digest", status: "not_found" }, 404);
  },
};
