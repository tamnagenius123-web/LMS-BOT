// Gmail professor-email draft contract (GW04).
// Design source: ASTRA_ROUND3_DELTA §6.1 (GW04) — create Gmail
// drafts; bind each draft to its exact body hash and recipient;
// permit edit, discard and regenerate; the user reviews and sends
// independently.
//
// Draft-only authority is structural here, not a usage convention.
// The GmailDraftPort seam below is the whole agent surface for
// professor email: create, get, update and delete of DRAFTS. There
// is deliberately no send-shaped method on the port, so no caller of
// this unit can dispatch a message — the capability does not exist
// to be misused, misrouted, or widened by a later edit without
// changing this contract in the open.
//
// Residual OAuth-scope distinction (kept explicit, per the design):
// the token this unit leases is GW01's "gmail-drafts" scope, whose
// Google URI is gmail.compose. At the token level that scope is
// broader than draft creation alone. The breadth lives in the token,
// never in the exposed surface: the gateway binds calls to this port,
// and this port offers drafts only. A future unit that wants any
// other Gmail operation must widen this contract deliberately, with
// its own decision row — it cannot inherit one from the token.
//
// The binding: a draft's identity is the sha256 hash of its exact
// content (recipients, subject, body, thread) together with its
// recipient set. The hash is computed by the service over the same
// canonical fields it writes remotely, so a readback can recompute
// it from the remote draft and report divergence instead of trusting
// the local record.

// The exact message content of one draft, as written to and read
// from Gmail. `threadId` places the draft inside an existing
// conversation (a professor thread read by GW03); null starts a new
// conversation. Recipients are the full "to" set, in given order.
export interface GmailDraftMessage {
  to: readonly string[];
  subject: string;
  body: string;
  threadId: string | null;
}

// One draft as the Gmail surface returns it: the message content plus
// the Gmail-assigned draft ID. The ID is Gmail's, assigned at
// creation; it is never derived locally.
export interface GmailRemoteDraft extends GmailDraftMessage {
  draftId: string;
}

// The Gmail-facing seam: draft operations only. The access token is
// the GW01 lease, passed per call and never stored here. This unit
// ships no real Gmail client: tests drive the seam with a synthetic
// implementation, as GW03 does for its read port.
export interface GmailDraftPort {
  createDraft(accessToken: string, message: GmailDraftMessage): Promise<GmailRemoteDraft>;
  getDraft(accessToken: string, draftId: string): Promise<GmailRemoteDraft | null>;
  updateDraft(accessToken: string, draftId: string, message: GmailDraftMessage): Promise<GmailRemoteDraft>;
  deleteDraft(accessToken: string, draftId: string): Promise<void>;
}

// A reference to one GW03 source record a draft was written against:
// the original message ID and that message's source hash. Citations
// are provenance about the draft — they are recorded on the local
// record and are NOT part of the content binding (the binding covers
// the message itself: recipients, subject, body, thread).
export interface DraftSourceCitation {
  messageId: string;
  sourceHash: string;
}

export type ProfessorDraftStatus = "active" | "discarded";

// One immutable bound revision of a draft. A revision is written
// once and never mutated: an edit appends the next revision with its
// own hash. `action` names how the revision came to exist — the
// first revision of a fresh draft is "create", of a regenerated
// draft "regenerate"; later revisions are "edit".
export interface ProfessorDraftRevision {
  draftKey: string;
  revision: number;
  remoteDraftId: string;
  to: readonly string[];
  subject: string;
  bodyHash: string;
  threadId: string | null;
  citedSources: readonly DraftSourceCitation[];
  action: "create" | "edit" | "regenerate";
  createdAt: number; // epoch ms
}

// The local record of one draft: its current bound revision's
// content, plus lifecycle facts. `draftKey` is the local stable key;
// `remoteDraftId` is Gmail's ID for the current remote draft (an
// edit updates that same remote draft, so the ID is stable across
// revisions). `regeneratedFrom` names the source draft when this
// draft was produced by regeneration, else null.
export interface ProfessorDraft {
  draftKey: string;
  remoteDraftId: string;
  revision: number;
  to: readonly string[];
  subject: string;
  bodyHash: string;
  threadId: string | null;
  citedSources: readonly DraftSourceCitation[];
  status: ProfessorDraftStatus;
  regeneratedFrom: string | null;
  createdAt: number; // epoch ms
  updatedAt: number; // epoch ms
}

// One draft's full local truth: the head record and every bound
// revision in order — the exact-draft readback GW06 demonstrates.
export interface ProfessorDraftReadback {
  draft: ProfessorDraft;
  revisions: readonly ProfessorDraftRevision[];
}

// The remote verification of one draft: whether the remote draft is
// still present, and whether the content read back from Gmail still
// hashes to the local binding. A user editing the draft inside Gmail
// is legitimate — verification reports the divergence, it does not
// treat the local record as silently authoritative.
export interface DraftRemoteVerification {
  draftKey: string;
  present: boolean;
  matches: boolean;
  boundHash: string;
  remoteHash: string | null;
}
