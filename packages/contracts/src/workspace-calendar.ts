// Google Calendar synchronization contract (GW05).

import type { CalendarEventData } from "./digest.js";

// U86: what the student reads in Google Calendar for an exported event — the course's display name and the item's
// title from its stored source, resolved at export time. Null when the name or title is not available.
export interface CalendarEventDisplay { courseName: string | null; itemTitle: string | null }
// An event as the export maps it: the internal event, with its display when the gateway could resolve one.
export type CalendarExportEvent = CalendarEventData & { display?: CalendarEventDisplay };

// The subset of the Google Calendar event resource this unit writes.
// `status` follows Google's vocabulary: "confirmed" or "cancelled"
// (a cancellation is a state on the event, never a removal).
export interface GoogleCalendarEventBody {
  summary: string;
  description: string;
  status: "confirmed" | "cancelled";
  start: { dateTime?: string; date?: string; timeZone?: string };
  end: { dateTime?: string; date?: string; timeZone?: string };
  extendedProperties: { private: { lmsBotEventKey: string; lmsBotContentHash: string } };
}

export interface GoogleCalendarEvent extends GoogleCalendarEventBody {
  id: string;
  htmlLink?: string;
}

// The Google-facing seam. findByKey is the crash-recovery read: an
// insert whose local link write never landed is found again by its
// stable key instead of being inserted twice. There is no delete.
export interface GoogleCalendarPort {
  findByKey(accessToken: string, calendarId: string, eventKey: string): Promise<GoogleCalendarEvent | null>;
  insert(accessToken: string, calendarId: string, eventId: string, body: GoogleCalendarEventBody): Promise<GoogleCalendarEvent>;
  patch(accessToken: string, calendarId: string, eventId: string, body: GoogleCalendarEventBody): Promise<GoogleCalendarEvent>;
  get(accessToken: string, calendarId: string, eventId: string): Promise<GoogleCalendarEvent | null>;
}

// Nonsecret sync settings for one (tenant, user). Sync runs only when
// the user has enabled it; `firstSyncApprovedAt` records when the user
// approved the exact first mapping (null until then).
export interface CalendarSyncSettings {
  tenantId: string;
  userId: string;
  enabled: boolean;
  calendarId: string;
  firstSyncApprovedAt: number | null; // epoch ms
  updatedAt: number; // epoch ms
}

// The local link between one internal event key and its remote event.
// `contentHash` is the hash of the mapped body last written, so a
// re-sync of unchanged content is a no-op and changed content patches.
export interface CalendarEventLink {
  eventKey: string;
  remoteEventId: string;
  contentHash: string;
  state: "confirmed" | "cancelled";
  updatedAt: number; // epoch ms
}

// One line of a sync plan: what would happen to one internal event,
// and why. "proposal" lines are never written by sync — they are the
// records the user must decide on (U44 proposed events: conflicting
// dates, unresolved expressions, uncertain cancellations).
export interface CalendarSyncPlanEntry {
  eventKey: string;
  action: "create" | "update" | "cancel" | "unchanged" | "proposal" | "noop";
  reason: string | null;
  body: GoogleCalendarEventBody | null; // the exact body a write would send; null when nothing would be written
}

export interface CalendarSyncPlan {
  entries: readonly CalendarSyncPlanEntry[];
  requiresApproval: boolean; // true exactly while the first sync is unapproved
}

export type CalendarSyncOutput =
  | { status: "approval_required"; plan: CalendarSyncPlan }
  | { status: "synced"; plan: CalendarSyncPlan;
      applied: readonly CalendarSyncPlanEntry[]; // entries actually written (create/update/cancel)
      links: readonly CalendarEventLink[] };

export interface CalendarSyncReadback {
  settings: CalendarSyncSettings;
  links: readonly CalendarEventLink[];
}

// The remote state of one linked event, read back through the port —
// the seam GW06 uses to prove phone-side visibility.
export interface CalendarRemoteReadback {
  eventKey: string;
  remoteEventId: string;
  present: boolean;
  status: "confirmed" | "cancelled" | null;
  contentHash: string | null; // the hash the remote event carries, when present
}
