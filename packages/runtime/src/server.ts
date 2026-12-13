import type { IncomingMessage, RequestListener, ServerResponse } from "node:http";
import { z } from "zod";
import { runtimeSliceSchema, type RuntimeSlice } from "../../contracts/src/runtime.js";

const protocolVersion = 1;
const maxBodyBytes = 8192;
const sliceRequestSchema = z.strictObject({
  operation: z.enum(["admit", "status"]),
  slice: runtimeSliceSchema.strict(),
});
type Operation = z.infer<typeof sliceRequestSchema>["operation"];
const phases = ["accepted", "running", "completed", "failed", "unknown"] as const;
type Phase = (typeof phases)[number];

export interface RuntimeHttpPorts {
  /** Verify the transport credential, operation and issued slice against trusted state. */
  verify?(input: {
    readonly authorization: string;
    readonly operation: Operation;
    readonly requested: Readonly<RuntimeSlice>;
  }): Promise<RuntimeSlice | null>;
  /** Commit acceptance or read its prior result before returning true. */
  admit?(slice: Readonly<RuntimeSlice>): Promise<boolean>;
  status?(slice: Readonly<RuntimeSlice>): Promise<Phase | null>;
  now?(): number;
}

function send(res: ServerResponse, status: number, body: object): void {
  res.writeHead(status, { "content-type": "application/json", "cache-control": "no-store" });
  res.end(JSON.stringify(body));
}

async function readJson(req: IncomingMessage): Promise<
  { ok: true; value: unknown } | { ok: false; status: 400 | 413 }
> {
  const chunks: Buffer[] = [];
  let size = 0;
  try {
    for await (const chunk of req.iterator({ destroyOnReturn: false })) {
      const bytes = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk);
      size += bytes.length;
      if (size > maxBodyBytes) return { ok: false, status: 413 };
      chunks.push(bytes);
    }
    const text = new TextDecoder("utf-8", { fatal: true }).decode(Buffer.concat(chunks));
    return { ok: true, value: JSON.parse(text) as unknown };
  } catch {
    return { ok: false, status: 400 };
  }
}

export function createRuntimeRequestHandler(ports: RuntimeHttpPorts = {}): RequestListener {
  return (req, res) => {
    void handle(req, res).catch(() => {
      if (!res.headersSent) send(res, 503, { error: "runtime_unavailable" });
      else if (!res.writableEnded) res.end();
    });
  };

  async function handle(req: IncomingMessage, res: ServerResponse): Promise<void> {
    if (req.method === "GET" && req.url === "/health") {
      const ready = Boolean(ports.verify && ports.admit && ports.status);
      send(res, ready ? 200 : 503, { service: "runtime", protocolVersion, ready });
      return;
    }
    if (req.url !== "/runtime/slices") {
      send(res, 404, { error: "not_found" });
      return;
    }
    if (req.method !== "POST") {
      res.setHeader("allow", "POST");
      send(res, 405, { error: "method_not_allowed" });
      return;
    }
    const authorization = req.headers.authorization;
    if (!ports.verify || !authorization?.trim()) {
      send(res, 403, { error: "not_authorized" });
      return;
    }
    if (req.headers["content-type"]?.split(";", 1)[0]?.trim().toLowerCase() !== "application/json") {
      send(res, 415, { error: "json_required" });
      return;
    }
    const body = await readJson(req);
    if (!body.ok) {
      if (body.status === 413) res.setHeader("connection", "close");
      send(res, body.status, { error: body.status === 413 ? "body_too_large" : "invalid_json" });
      return;
    }
    const input = sliceRequestSchema.safeParse(body.value);
    if (!input.success) {
      send(res, 400, { error: "invalid_slice_request" });
      return;
    }
    const { operation, slice } = input.data;
    const requested = Object.freeze(slice);
    const grant = runtimeSliceSchema.strict().safeParse(await ports.verify({ authorization, operation, requested }));
    const now = (ports.now ?? Date.now)();
    if (!grant.success || !Number.isFinite(now) || Date.parse(grant.data.deadline) <= now
      || JSON.stringify(grant.data) !== JSON.stringify(requested)) {
      send(res, 403, { error: "not_authorized" });
      return;
    }
    // Only the verified, server-owned record crosses the admission/status boundary.
    const authorized = Object.freeze(grant.data);
    if (operation === "admit") {
      if (!ports.admit) {
        send(res, 503, { error: "runtime_unavailable" });
      } else if (await ports.admit(authorized) === true) {
        send(res, 202, { status: "accepted" });
      } else {
        send(res, 409, { error: "not_admitted" });
      }
      return;
    }
    if (!ports.status) {
      send(res, 503, { error: "runtime_unavailable" });
      return;
    }
    const phase = await ports.status(authorized);
    if (phase === null) send(res, 404, { error: "not_found" });
    else if (!phases.includes(phase)) send(res, 503, { error: "runtime_unavailable" });
    else send(res, 200, { status: phase });
  }
}
