// Gmail professor-context contract (GW03).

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
  // U85: true when Gmail labels the message SENT (the student sent it), false when Gmail gave labels without SENT;
  // absent when no label data came back, so the sender is unknown and never taken for the professor.
  fromSelf?: boolean;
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
  // U85: as on GmailMessage, outside the source hash; absent on a record read before it existed.
  fromSelf?: boolean;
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
