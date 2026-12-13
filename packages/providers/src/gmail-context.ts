import {
  GMAIL_EPISTEMIC_STATUS, type GmailDateCandidate, type GmailMessage,
  type GmailMessageSource, type GmailProfessorContext, type GmailReadPort,
  type GmailSelection,
} from "../../contracts/src/gmail-context.js";
import { hashValue } from "../../core/src/collection.js";
import { extractDateCandidates } from "../../../workers/digest/src/notice-digest.js";
import type { WorkspaceConnectionService } from "./workspace-connection.js";

export type GmailContextRefusalCode = "empty_selection";

export class GmailContextRefusal extends Error {
  constructor(public readonly code: GmailContextRefusalCode, message: string) {
    super(message);
  }
}

export interface GmailContextDeps {
  workspace: WorkspaceConnectionService;
  gmail: GmailReadPort;
}

export class GmailProfessorContextReader {
  constructor(private readonly deps: GmailContextDeps) {}

  async read(selection: GmailSelection): Promise<GmailProfessorContext> {
    // An empty selection names nothing to read. Refusing it (instead
    // of reading "everything" or silently returning nothing) keeps the
    // selection as the only way mail enters this unit.
    if (selection.kind === "threads" && selection.threadIds.length === 0)
      throw new GmailContextRefusal("empty_selection", "a thread selection must name at least one thread");
    if (selection.kind === "course" && selection.senderAddresses.length === 0)
      throw new GmailContextRefusal("empty_selection",
        "a course selection must name at least one configured sender address");

    const lease = await this.deps.workspace.leaseAccessToken("gmail-read");
    const fetched = selection.kind === "threads"
      ? (await Promise.all(selection.threadIds.map(id => this.deps.gmail.readThread(lease.accessToken, id)))).flat()
      : await this.deps.gmail.readCourseMessages(lease.accessToken, selection.courseKey, selection.senderAddresses);

    const seen = new Set<string>();
    const distinct: GmailMessage[] = [];
    for (const message of fetched) {
      if (seen.has(message.messageId)) continue;
      seen.add(message.messageId);
      distinct.push(message);
    }

    const messages: GmailMessageSource[] = [];
    const dateCandidates: GmailDateCandidate[] = [];
    for (const message of distinct) {
      const sourceHash = await hashValue(
        [message.messageId, message.threadId, message.senderAddress, message.sentAt, message.subject, message.body]);
      messages.push({
        messageId: message.messageId, threadId: message.threadId,
        senderAddress: message.senderAddress, senderName: message.senderName,
        subject: message.subject, sentAt: message.sentAt, sourceHash,
        epistemicStatus: GMAIL_EPISTEMIC_STATUS,
        // U85: carried as read, outside the source hash above.
        ...(message.fromSelf === undefined ? {} : { fromSelf: message.fromSelf }),
      });
      // Relative dates anchor to when the message was sent, not to processing time.
      for (const candidate of extractDateCandidates(message.body, message.sentAt, true))
        dateCandidates.push({
          messageId: message.messageId, sourceHash,
          epistemicStatus: GMAIL_EPISTEMIC_STATUS, candidate,
        });
    }
    return { selection, messages, dateCandidates };
  }
}
