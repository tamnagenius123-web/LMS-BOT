import { createHash } from "node:crypto";
import { createReadStream } from "node:fs";
import { open } from "node:fs/promises";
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
