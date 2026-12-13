import { z } from "zod";
import { bugSubmissionSchema, ratingSubmissionSchema } from "../../../packages/vault/src/explicit-feedback.js";
import { feedbackSummarySchema, type FeedbackCommand, type FeedbackReply } from "../../../packages/vault/src/feedback-inbox.js";
import { readAppSession, sessionCookie, type BrowserAuthEnv } from "./browser-auth.js";

export type FeedbackPort = (owner: {tenantId: string; userId: string}, command: FeedbackCommand) => Promise<FeedbackReply>;
const binding = z.string().max(64);
const commands = z.discriminatedUnion("kind", [
  z.strictObject({ kind: z.literal("status") }),
  z.strictObject({ kind: z.literal("preference"), binding, enabled: z.boolean(), generation: z.number().int().nonnegative() }),
  z.strictObject({ kind: z.literal("exposure"), binding, generation: z.number().int().nonnegative(), surface: z.enum(["study", "schedule"]) }),
  z.strictObject({ kind: z.literal("summary"), summary: feedbackSummarySchema }),
  z.strictObject({ kind: z.literal("reset"), binding, generation: z.number().int().nonnegative() }),
  z.strictObject({ kind: z.literal("delete"), binding, eventId: z.uuid() }),
  // TF02: the run context is attached server-side from the recorded run, never sent.
  z.strictObject({ kind: z.literal("rate"), submission: ratingSubmissionSchema }),
  z.strictObject({ kind: z.literal("bug"), submission: bugSubmissionSchema }),
  z.strictObject({ kind: z.literal("list") }),
]);
// Erasing one's own feedback never needs the collection capability (FB02).
const erasing = new Set(["reset", "delete", "list"]);

async function readCommand(request: Request): Promise<unknown> {
  const reader = request.body?.getReader();
  if (!reader) return null;
  const decoder = new TextDecoder();
  let bytes = 0, text = "";
  try {
    while (true) {
      const {value, done} = await reader.read();
      if (done) break;
      bytes += value.byteLength;
      if (bytes > 2048) { await reader.cancel(); return null; }
      text += decoder.decode(value, {stream: true});
    }
    return JSON.parse(text + decoder.decode());
  } catch { return null; }
  finally { reader.releaseLock(); }
}

export async function handleStudentFeedback(request: Request, sessions: BrowserAuthEnv["APP_SESSIONS"], port?: FeedbackPort) {
  const reply = (status: number, value: unknown = null) => Response.json(value, {status, headers: {"cache-control":"private, no-store"}});
  const url = new URL(request.url);
  if (url.protocol !== "https:" || request.headers.get("origin") !== url.origin || url.search) return reply(403);
  const token = sessionCookie(request);
  if (!token) return reply(401);
  if (!sessions || !port) return reply(503);
  try {
    const actor = await readAppSession(token, sessions);
    if (!actor) return reply(401);
    const input = commands.safeParse(await readCommand(request));
    if (!input.success) return reply(400);
    const command = input.data;
    const owner = { tenantId: actor.tenantId, userId: actor.userId };
    const canCollect = actor.enabledCapabilities.includes("read-source");
    if (!canCollect && command.kind !== "status" && !erasing.has(command.kind)
      && !(command.kind === "preference" && !command.enabled)) return reply(403);
    const result = await port(owner, command);
    if (result.status === 200 && (command.kind === "status" || command.kind === "preference")) {
      return reply(200, { ...result.value as object, canCollect });
    }
    return reply(result.status, result.value);
  } catch { return reply(503); }
}
