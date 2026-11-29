import {
  GMAIL_EPISTEMIC_STATUS, type GmailDateCandidate, type GmailMessage,
  type GmailMessageSource, type GmailProfessorContext, type GmailReadPort,
  type GmailSelection,
} from "../../contracts/src/gmail-context.js";
import { hashValue } from "../../core/src/collection.js";
import { extractDateCandidates } from "../../../workers/digest/src/notice-digest.js";
import type { WorkspaceConnectionService } from "./workspace-connection.js";

// Gmail professor-context reader (unit GW03). Design source:
// ASTRA_ROUND3_DELTA §6.1 (GW03) over GW01's connection and U43's
// candidate contracts.
//
// The reader's identity is the GW01 service's construction binding
// (tenant, user from the server-side session); no method accepts a
// tenant or user from the caller. The only token surface is GW01's
// leaseAccessToken("gmail-read") — a scope the user never granted, a
// revoked connection, or no connection at all refuses there, before
// any Gmail call, and the refusal propagates unchanged.
//
// A read is bounded by its selection, structurally: the GmailReadPort
// seam has no list-all or inbox-search method, so the whole inbox
// cannot be ingested through this reader. For each message read, the
// reader keeps a source record (original message ID, thread, sender,
// subject, send timestamp, and a source hash over the canonical
// fields) and extracts U43 date candidates from the body with the
// message's own send time as the reference instant. Every record
// carries the epistemic status "sender-statement-unconfirmed": a
// message is evidence of what the sender wrote, never proof of a
// confirmed LMS announcement, and nothing here promotes it.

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

    // A message reachable through two selected threads is one source,
    // recorded once, in first-seen order.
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
      });
      // U43's deterministic pass over the body; the message's send
      // time is its own occurrence time, so relative expressions
      // ("내일까지") anchor to when the professor wrote, not to now.
      for (const candidate of extractDateCandidates(message.body, message.sentAt, true))
        dateCandidates.push({
          messageId: message.messageId, sourceHash,
          epistemicStatus: GMAIL_EPISTEMIC_STATUS, candidate,
        });
    }
    return { selection, messages, dateCandidates };
  }
}
