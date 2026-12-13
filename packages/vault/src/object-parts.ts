// LV03 — bounded-part writes of large media bytes into R2 (F3 architect pass,
// docs/design/F3_LECTURE_VIDEO_PIPELINE.md §3.2). The runtime host must not
// send a 443 MB original as one request through a Worker, and it holds no R2
// credential, so the media Worker exposes R2 multipart upload behind this
// broker. Only content-addressed media keys of the caller's own tenant are
// accepted (`media-bytes/<tenant>/<sha256>`, the key every media store uses).
//
// Sizes are configuration, never assumed here: `requestBodyLimitBytes` is the
// account's Worker request-body limit read at deployment, and every part must
// fit under it. R2's own multipart rules bound the part size from below and
// the part count from above (https://developers.cloudflare.com/r2/objects/multipart-objects/).
export const R2_MIN_PART_BYTES = 5 * 1024 * 1024;
export const R2_MAX_PARTS = 10_000;

export interface R2UploadedPart { partNumber: number; etag: string }
export interface R2MultipartUploadLike {
  readonly key: string;
  readonly uploadId: string;
  uploadPart(partNumber: number, value: Uint8Array): Promise<R2UploadedPart>;
  complete(parts: readonly R2UploadedPart[]): Promise<{ size: number }>;
  abort(): Promise<void>;
}
export const isMultipartBucket = (bucket: unknown): bucket is R2MultipartBucketLike =>
  typeof bucket === "object" && bucket !== null
  && ["head", "get", "createMultipartUpload", "resumeMultipartUpload", "delete"]
    .every(method => typeof (bucket as Record<string, unknown>)[method] === "function");
export interface R2MultipartBucketLike {
  head(key: string): Promise<{ size: number } | null>;
  get(key: string, options?: { range?: { offset: number; length: number } }): Promise<{ arrayBuffer(): Promise<ArrayBuffer> } | null>;
  createMultipartUpload(key: string): Promise<R2MultipartUploadLike>;
  resumeMultipartUpload(key: string, uploadId: string): R2MultipartUploadLike;
  delete(key: string): Promise<void>;
}

export interface PartBrokerConfig { partBytes: number; requestBodyLimitBytes: number }
// `scope`: the key is not a media key of the calling tenant; `invalid`: a bad part or layout.
export class PartRefused extends Error {
  constructor(readonly code: "scope" | "invalid", message: string) { super(message); }
}

// What a host sees. The tenant is bound by the transport from the verified
// runtime slice, never taken from the request body.
export interface PartUploadPort {
  begin(key: string): Promise<{ status: "exists" } | { status: "upload"; uploadId: string }>;
  part(key: string, uploadId: string, partNumber: number, body: Uint8Array): Promise<R2UploadedPart>;
  complete(key: string, uploadId: string, parts: readonly R2UploadedPart[], byteSize: number): Promise<{ etag: string }>;
  abort(key: string, uploadId: string): Promise<void>;
  // Bounded readback (LV03 slice 3): the stored size, and one range of at most one part.
  stat(key: string): Promise<{ byteSize: number } | null>;
  read(key: string, offset: number, length: number): Promise<Uint8Array | null>;
}

const SHA256 = /^[0-9a-f]{64}$/;
export const mediaBytesKey = (tenantId: string, sha256: string): string =>
  `media-bytes/${encodeURIComponent(tenantId)}/${sha256}`;

export function validatePartConfig(config: PartBrokerConfig): void {
  const { partBytes, requestBodyLimitBytes } = config;
  if (!Number.isSafeInteger(requestBodyLimitBytes) || requestBodyLimitBytes <= 0)
    throw new Error("requestBodyLimitBytes must be the account's configured Worker request-body limit");
  if (!Number.isSafeInteger(partBytes) || partBytes < R2_MIN_PART_BYTES || partBytes > requestBodyLimitBytes)
    throw new Error("partBytes must be at least R2's minimum part size and fit under the request-body limit");
}

/** The media Worker side: one tenant per call, scoped to that tenant's content-addressed keys. */
export function partBroker(bucket: R2MultipartBucketLike, config: PartBrokerConfig) {
  validatePartConfig(config);
  const shaOf = (tenantId: string, key: string): string => {
    const prefix = `media-bytes/${encodeURIComponent(tenantId)}/`;
    const sha = key.startsWith(prefix) ? key.slice(prefix.length) : "";
    if (!tenantId || !SHA256.test(sha)) throw new PartRefused("scope", "key is not a media-bytes key of this tenant");
    return sha;
  };
  return (tenantId: string): PartUploadPort => ({
    async begin(key) {
      shaOf(tenantId, key);
      if (await bucket.head(key)) return { status: "exists" }; // content-addressed: same key, same bytes
      return { status: "upload", uploadId: (await bucket.createMultipartUpload(key)).uploadId };
    },
    async part(key, uploadId, partNumber, body) {
      shaOf(tenantId, key);
      if (!Number.isSafeInteger(partNumber) || partNumber < 1 || partNumber > R2_MAX_PARTS)
        throw new PartRefused("invalid", "part number out of range");
      if (body.length === 0 || body.length > config.partBytes) throw new PartRefused("invalid", "part size out of range");
      return bucket.resumeMultipartUpload(key, uploadId).uploadPart(partNumber, body);
    },
    async complete(key, uploadId, parts, byteSize) {
      const sha = shaOf(tenantId, key);
      const n = parts.length;
      if (!n || n > R2_MAX_PARTS || parts.some((p, i) => p.partNumber !== i + 1 || !p.etag))
        throw new PartRefused("invalid", "parts must be numbered 1..n without gaps");
      const last = byteSize - (n - 1) * config.partBytes;
      if (!Number.isSafeInteger(byteSize) || last <= 0 || last > config.partBytes)
        throw new PartRefused("invalid", "byte size does not match the part layout");
      const stored = await bucket.resumeMultipartUpload(key, uploadId).complete(parts);
      if (stored.size !== byteSize) {
        await bucket.delete(key);
        throw new PartRefused("invalid", "stored size differs from the declared byte size");
      }
      return { etag: sha };
    },
    async abort(key, uploadId) {
      shaOf(tenantId, key);
      await bucket.resumeMultipartUpload(key, uploadId).abort();
    },
    async stat(key) {
      shaOf(tenantId, key);
      const head = await bucket.head(key);
      return head ? { byteSize: head.size } : null;
    },
    async read(key, offset, length) {
      shaOf(tenantId, key);
      if (!Number.isSafeInteger(offset) || offset < 0 || !Number.isSafeInteger(length) || length <= 0 || length > config.partBytes)
        throw new PartRefused("invalid", "read range out of bounds");
      const object = await bucket.get(key, { range: { offset, length } });
      return object ? new Uint8Array(await object.arrayBuffer()) : null;
    },
  });
}
