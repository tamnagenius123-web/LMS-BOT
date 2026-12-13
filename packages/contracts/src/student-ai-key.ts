// The student's own SSU gateway (BAZE) key, as the settings surface
// reads it (BK11; owner 2026-12-13: each student uses a personal key).
// The key itself never appears in any view: presence and status only.
// `not-ready` and `checking` are client-side states of the settings pane
// (DP04.2 AiKeyState) and are never sent by the gateway.

export const STUDENT_AI_KEY_CONNECTION_ID = "student-ssu-baze";

export interface StudentAiCredits {
  remaining: number;
  quota: number | null;
  renews: string | null; // YYYY-MM-DD of the monthly allocation's renewal
}

export type StudentAiKeyView =
  | { status: "none" }
  | { status: "invalid"; reason: string | null }
  | { status: "connected"; models: string[]; credits: StudentAiCredits | null }
  | { status: "budget_wait"; models: string[]; credits: StudentAiCredits }
  | { status: "reauth_required" }
  | { status: "unreachable" };
