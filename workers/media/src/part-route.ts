import {
  isMultipartBucket, partBroker, PartRefused, validatePartConfig, type PartBrokerConfig, type R2UploadedPart,
} from "../../../packages/vault/src/object-parts.js";

// LV03: the media Worker's bounded-part route (/parts/*): writes in parts, and (slice 3) stat and ranged reads.
// It is served only on the service-binding entrypoint (mediaService), never
// on the public health-only export. The tenant comes from the trusted caller
// in `x-lms-tenant-id` — the same trust model as the /actions envelope — so
// the runtime host never names its own tenant: the gateway broker (BA13) sets
// it from the verified runtime slice. Sizes come from configuration only; with
// no configured limit the route is unavailable rather than guessing one.
export interface PartRouteEnv {
  VAULT?: unknown;                         // the R2 binding; must support multipart upload
  MEDIA_PART_BYTES?: string;               // part size in bytes
  MEDIA_REQUEST_BODY_LIMIT_BYTES?: string; // the account's Worker request-body limit in bytes
}

export const PART_TENANT_HEADER = "x-lms-tenant-id";
const reply = (body: unknown, status = 200) => Response.json(body, { status, headers: { "cache-control": "no-store" } });
const integer = (value: string | undefined) => (value && /^\d{1,15}$/.test(value) ? Number(value) : NaN);

function configOf(env: PartRouteEnv): PartBrokerConfig | null {
  const config = { partBytes: integer(env.MEDIA_PART_BYTES), requestBodyLimitBytes: integer(env.MEDIA_REQUEST_BODY_LIMIT_BYTES) };
  try { validatePartConfig(config); return config; } catch { return null; }
}

const text = (value: unknown, max = 2048): value is string => typeof value === "string" && value.length > 0 && value.length <= max;
const partsOf = (value: unknown): value is R2UploadedPart[] => Array.isArray(value) && value.every(p =>
  typeof p === "object" && p !== null && Number.isSafeInteger((p as R2UploadedPart).partNumber) && text((p as R2UploadedPart).etag, 256));

/** Answers /parts/* requests; returns null for any other path so the caller can route on. */
export async function handlePartRequest(request: Request, env: PartRouteEnv): Promise<Response | null> {
  const url = new URL(request.url);
  if (!url.pathname.startsWith("/parts/")) return null;
  const config = configOf(env);
  if (!config || !isMultipartBucket(env.VAULT)) return reply({ ok: false, code: "parts_unavailable" }, 503);
  const tenantId = request.headers.get(PART_TENANT_HEADER) ?? "";
  if (!text(tenantId, 256)) return reply({ ok: false, code: "bad_request", reason: "tenant required" }, 400);
  const port = partBroker(env.VAULT, config)(tenantId);
  try {
    const op = url.pathname.slice("/parts/".length);
    if (op === "part" && request.method === "PUT") {
      const key = url.searchParams.get("key"), uploadId = url.searchParams.get("uploadId");
      const partNumber = integer(url.searchParams.get("partNumber") ?? undefined);
      const declared = integer(request.headers.get("content-length") ?? undefined);
      if (!text(key) || !text(uploadId, 1024) || !Number.isSafeInteger(partNumber)) return reply({ ok: false, code: "bad_request" }, 400);
      if (Number.isFinite(declared) && declared > config.partBytes) return reply({ ok: false, code: "too_large" }, 413);
      const body = new Uint8Array(await request.arrayBuffer());
      if (body.length > config.partBytes) return reply({ ok: false, code: "too_large" }, 413);
      return reply({ ok: true, part: await port.part(key, uploadId, partNumber, body) });
    }
    if (request.method !== "POST") return reply({ ok: false, code: "not_found" }, 404);
    const body = await request.json().catch(() => null) as Record<string, unknown> | null;
    if (!body || !text(body.key)) return reply({ ok: false, code: "bad_request" }, 400);
    if (op === "begin") return reply({ ok: true, ...await port.begin(body.key) });
    if (op === "stat") return reply({ ok: true, stat: await port.stat(body.key) });
    if (op === "read") {
      if (!Number.isSafeInteger(body.offset) || !Number.isSafeInteger(body.length)) return reply({ ok: false, code: "bad_request" }, 400);
      const bytes = await port.read(body.key, body.offset as number, body.length as number);
      return bytes ? new Response(new Uint8Array(bytes), { headers: { "content-type": "application/octet-stream", "cache-control": "no-store" } })
        : reply({ ok: false, code: "not_found" }, 404);
    }
    if (!text(body.uploadId, 1024)) return reply({ ok: false, code: "bad_request" }, 400);
    if (op === "abort") { await port.abort(body.key, body.uploadId); return reply({ ok: true }); }
    if (op === "complete" && partsOf(body.parts) && Number.isSafeInteger(body.byteSize))
      return reply({ ok: true, ...await port.complete(body.key, body.uploadId, body.parts, body.byteSize as number) });
    return reply({ ok: false, code: op === "complete" ? "bad_request" : "not_found" }, op === "complete" ? 400 : 404);
  } catch (error) {
    if (error instanceof PartRefused) return reply({ ok: false, code: error.code, reason: error.message }, error.code === "scope" ? 403 : 400);
    return reply({ ok: false, code: "parts_failed" }, 502);
  }
}
