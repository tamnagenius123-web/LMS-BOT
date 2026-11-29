// Gmail professor-context contract (GW03).
// Design source: ASTRA_ROUND3_DELTA §6.1 (GW03) — read only
// user-selected professor threads or explicitly configured
// course-related messages; extract source-linked announcement/date
// candidates; preserve original message IDs, timestamps and source
// hashes; never scan or ingest the entire inbox by default.
//
// The selection is the boundary: a read names either the exact thread
// IDs the user selected, or one course with the exact sender addresses
// configured for it. The GmailReadPort seam exposes only those two
// reads — no list-all or inbox-search method exists, so whole-inbox
// ingestion is unrepresentable rather than merely discouraged.
//
// Epistemic status: a Gmail message is evidence of what the sender
// wrote, not proof of a confirmed LMS announcement. Every record this
// unit emits carries that status literally; nothing here promotes a
// sender statement to a confirmed announcement. Date expressions are
// U43's DateCandidates (packages/contracts/src/digest.ts), extracted
// deterministically from the body — classification and summary remain
// model work for a later unit (SPEC §5), exactly as in U43.

import type { DateCandidate } from "./digest.js";

export const GMAIL_EPISTEMIC_STATUS = "sender-statement-unconfirmed" as const;
export type GmailEpistemicStatus = typeof GMAIL_EPISTEMIC_STATUS;

// What the user (or their saved configuration) selected for one read.
// "threads": exactly these Gmail thread IDs, chosen by the user.
// "course": messages for one course from exactly these sender
// addresses, as explicitly configured — never "anyone who emailed".
export type GmailSelection =
  | { kind: "threads"; threadIds: readonly string[] }
  | { kind: "course"; courseKey: string; senderAddresses: readonly string[] };

// One message as the Gmail surface returns it. `sentAt` is the
// message's own send timestamp (ISO 8601) — the source's occurrence
// time, against which relative date expressions resolve (U43 rule).
export interface GmailMessage {
  messageId: string;
  threadId: string;
  senderAddress: string;
  senderName: string | null;
  subject: string;
  body: string;
  sentAt: string;
}

// The Gmail-facing seam. Both reads are selection-scoped; the access
// token is the GW01 lease, passed per call and never stored here.
// This unit ships no real Gmail client: tests drive the seam with a
// synthetic implementation, as GW01 does for its OAuth port.
export interface GmailReadPort {
  readThread(accessToken: string, threadId: string): Promise<readonly GmailMessage[]>;
  readCourseMessages(accessToken: string, courseKey: string,
    senderAddresses: readonly string[]): Promise<readonly GmailMessage[]>;
}

// The source-linked record kept for one read message: the original
// message ID, thread, sender, subject and send timestamp, plus the
// source hash over the message's canonical fields (see the reader).
// The body itself is not copied into the record — candidates anchor
// back to it by span through (messageId, sourceHash).
export interface GmailMessageSource {
  messageId: string;
  threadId: string;
  senderAddress: string;
  senderName: string | null;
  subject: string;
  sentAt: string;
  sourceHash: string;
  epistemicStatus: GmailEpistemicStatus;
}

// One date candidate extracted from one message body: U43's candidate
// verbatim (its span slices back to that message's body), bound to the
// message it came from and to that message's source hash.
export interface GmailDateCandidate {
  messageId: string;
  sourceHash: string;
  epistemicStatus: GmailEpistemicStatus;
  candidate: DateCandidate;
}

// One read's output: the selection as given, one source record per
// distinct message read (the announcement candidates — each is a
// sender statement awaiting confirmation, never a confirmed notice),
// and every date candidate extracted from those messages' bodies.
export interface GmailProfessorContext {
  selection: GmailSelection;
  messages: readonly GmailMessageSource[];
  dateCandidates: readonly GmailDateCandidate[];
}
