import { createHash } from "node:crypto";
import { createReadStream } from "node:fs";
import { open, rm } from "node:fs/promises";
import { mediaBytesKey, type PartUploadPort, type R2UploadedPart } from "../../vault/src/object-parts.js";

// LV03 host side: stream a local media file into R2 through the broker in
// bounded parts. The file is never held whole in memory: one pass hashes it
// (the key is content-addressed), the second reads one part at a time.
export async function sha256File(path: string): Promise<{ sha256: string; byteSize: number }> {
  const hash = createHash("sha256");
  let byteSize = 0;
  for await (const chunk of createReadStream(path)) {
    hash.update(chunk as Buffer);
    byteSize += (chunk as Buffer).length;
  }
  return { sha256: hash.digest("hex"), byteSize };
}

export async function uploadFileInParts(path: string, tenantId: string, port: PartUploadPort, partBytes: number):
  Promise<{ key: string; sha256: string; byteSize: number; status: "stored" | "exists" }> {
  const { sha256, byteSize } = await sha256File(path);
  if (byteSize === 0) throw new Error("refusing to upload an empty media file");
  const key = mediaBytesKey(tenantId, sha256);
  const begun = await port.begin(key);
  if (begun.status === "exists") return { key, sha256, byteSize, status: "exists" };
  const file = await open(path, "r");
  try {
    const parts: R2UploadedPart[] = [];
    const buffer = new Uint8Array(partBytes);
    for (let offset = 0, partNumber = 1; offset < byteSize; offset += partBytes, partNumber++) {
      const { bytesRead } = await file.read(buffer, 0, Math.min(partBytes, byteSize - offset), offset);
      parts.push(await port.part(key, begun.uploadId, partNumber, buffer.slice(0, bytesRead)));
    }
    const { etag } = await port.complete(key, begun.uploadId, parts, byteSize);
    if (etag !== sha256) throw new Error("broker stored a different content key");
    return { key, sha256, byteSize, status: "stored" };
  } catch (error) {
    await port.abort(key, begun.uploadId).catch(() => undefined);
    throw error;
  } finally {
    await file.close();
  }
}

// The host's view of the media Worker part route. The request carries no
// tenant: the trusted broker that forwards it to the media Worker adds it.
export type PartSend = (path: string, init: { method: "POST" | "PUT"; body: string | Uint8Array; contentType: string }) => Promise<Response>;
export function httpPartUploadPort(send: PartSend): PartUploadPort {
  const call = async <T>(path: string, method: "POST" | "PUT", body: string | Uint8Array, contentType: string): Promise<T> => {
    const response = await send(path, { method, body, contentType });
    const value = await response.json().catch(() => null) as ({ ok: boolean; code?: string; reason?: string } & T) | null;
    if (!response.ok || !value?.ok) throw new Error(`part route refused (${response.status} ${value?.code ?? "unknown"}): ${value?.reason ?? ""}`);
    return value;
  };
  const post = <T>(op: string, payload: object) => call<T>(`/parts/${op}`, "POST", JSON.stringify(payload), "application/json");
  return {
    begin: key => post("begin", { key }),
    async part(key, uploadId, partNumber, body) {
      const query = new URLSearchParams({ key, uploadId, partNumber: String(partNumber) });
      return (await call<{ part: R2UploadedPart }>(`/parts/part?${query}`, "PUT", body, "application/octet-stream")).part;
    },
    async complete(key, uploadId, parts, byteSize) {
      return { etag: (await post<{ etag: string }>("complete", { key, uploadId, parts, byteSize })).etag };
    },
    async abort(key, uploadId) { await post("abort", { key, uploadId }); },
    async stat(key) { return (await post<{ stat: { byteSize: number } | null }>("stat", { key })).stat; },
    async read(key, offset, length) {
      const response = await send("/parts/read", { method: "POST", body: JSON.stringify({ key, offset, length }), contentType: "application/json" });
      if (response.status === 404) return null;
      if (!response.ok) throw new Error(`part route refused read (${response.status})`);
      return new Uint8Array(await response.arrayBuffer());
    },
  };
}

/** Bounded readback: copy a stored media object to a local file one range at a time, hashing as it goes. */
export async function downloadFileInParts(key: string, path: string, port: PartUploadPort, partBytes: number):
  Promise<{ sha256: string; byteSize: number } | null> {
  const stat = await port.stat(key);
  if (!stat) return null;
  const hash = createHash("sha256");
  const file = await open(path, "w");
  let byteSize = 0;
  try {
    while (byteSize < stat.byteSize) {
      const chunk = await port.read(key, byteSize, Math.min(partBytes, stat.byteSize - byteSize));
      if (!chunk || chunk.length === 0) throw new Error(`stored object ended early at ${byteSize} of ${stat.byteSize} bytes`);
      await file.write(chunk);
      hash.update(chunk);
      byteSize += chunk.length;
    }
  } catch (error) {
    await file.close();
    await rm(path, { force: true });
    throw error;
  }
  await file.close();
  return { sha256: hash.digest("hex"), byteSize };
}
