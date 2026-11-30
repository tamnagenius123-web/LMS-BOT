// Browser status/timeline view-model slice (BA10). This is the typed
// state and chronological projection only: component paths, visual
// composition, event-to-copy mapping, retention/pagination and the
// takeover interaction follow the canonical UI authority
// (docs/design/CONTRACT_CLAUDE_UI.md) and are SPEC-UNDECIDED here.
// Waiting-auth, waiting-budget and uncertain outcomes are never mapped
// to a completed state.

export type BrowserUiState =
  | { readonly kind: "running"; readonly taskId: string; readonly label: string }
  | { readonly kind: "waiting_auth"; readonly taskId: string; readonly label: string; readonly takeoverAvailable: boolean }
  | { readonly kind: "waiting_budget"; readonly taskId: string; readonly label: string }
  | { readonly kind: "uncertain"; readonly taskId: string; readonly label: string; readonly readbackRequired: true }
  | { readonly kind: "completed"; readonly taskId: string; readonly label: string; readonly receiptId: string }
  | { readonly kind: "failed"; readonly taskId: string; readonly label: string; readonly reason: string };
export interface BrowserTimelineEvent {
  readonly eventId: string; readonly taskId: string; readonly at: string;
  readonly state: BrowserUiState["kind"]; readonly summary: string;
}
export function browserUiState(event: BrowserUiState): BrowserUiState {
  // Preserve the backend's typed state; waiting and uncertain are never mapped to completed.
  return event;
}
export function sortBrowserTimeline(events: readonly BrowserTimelineEvent[]): readonly BrowserTimelineEvent[] {
  return [...events].sort((a, b) => a.at.localeCompare(b.at) || a.eventId.localeCompare(b.eventId));
}
