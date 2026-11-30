/** Tenant-local CLI input. Reject oversized or malformed UTF-8 before parsing and never echo source strings. */
export async function readTokenizerRequest(): Promise<Record<string, unknown>> {
  const chunks: Buffer[] = [];
  let bytes = 0;
  for await (const part of process.stdin) {
    const chunk = Buffer.from(part);
    bytes += chunk.length;
    if (bytes > 65536) throw new Error("oversized request");
    chunks.push(chunk);
  }
  const raw: unknown = JSON.parse(new TextDecoder("utf-8", { fatal: true }).decode(Buffer.concat(chunks)));
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) throw new Error("invalid request");
  return raw as Record<string, unknown>;
}
