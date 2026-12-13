import { z } from "zod";
import {
  feedbackControls, feedbackSignals, isFeedbackControl, isFeedbackSurface,
  maxFeedbackCount, orderFeedbackCounts, type FeedbackExposure, type FeedbackSurface,
} from "../../contracts/src/feedback.js";
import type { FeedbackEligibility, FeedbackEventRef } from "../../contracts/src/feedback-consent.js";
import type { AuthContext } from "../../contracts/src/gateway.js";
import { feedbackEligibility } from "../../core/src/feedback-consent.js";
import type { ExplicitFeedback } from "./explicit-feedback.js";
import type { SqlPort } from "./sql.js";

type Principal = Pick<AuthContext, "tenantId" | "userId">;
export type FeedbackResult = "stored" | "duplicate" | "refused" | "invalid" | "conflict";
const countSchema = z.strictObject({
  control: z.enum([...feedbackControls.study, ...feedbackControls.schedule]), signal: z.enum(feedbackSignals),
  count: z.number().int().min(1).max(maxFeedbackCount),
});
export const feedbackSummarySchema = z.strictObject({
  version: z.literal(1), exposureId: z.uuid(),
  counts: z.array(countSchema).min(1).max(Math.max(feedbackControls.study.length, feedbackControls.schedule.length) * feedbackSignals.length),
});

export type FeedbackCommand =
  | { kind: "status" }
  | { kind: "preference"; binding: string; enabled: boolean; generation: number }
  | { kind: "exposure"; binding: string; generation: number; surface: FeedbackSurface }
  | { kind: "summary"; summary: z.infer<typeof feedbackSummarySchema> }
  | { kind: "reset"; binding: string; generation: number }
  | { kind: "delete"; binding: string; eventId: string }
  // TF02 explicit feedback; submissions are validated by ExplicitFeedback's strict schemas.
  | { kind: "rate"; submission: unknown }
  | { kind: "bug"; submission: unknown }
  | { kind: "list" };

// FB02: one stored summary as learning input. Summaries are write-once, so
// the only revision of an event is "1".
export interface FeedbackLearningEvent {
  ref: FeedbackEventRef; surface: FeedbackSurface; summary: z.infer<typeof feedbackSummarySchema>; observedAt: string;
}
const RETENTION_MS = 30 * 24 * 60 * 60 * 1000;

export interface FeedbackReply { status: number; value: unknown }

export class FeedbackInbox {
  constructor(private readonly sql: SqlPort, private readonly now: () => number = Date.now,
    private readonly explicit?: ExplicitFeedback) {
    sql.run(`CREATE TABLE IF NOT EXISTS feedback_opt_in (
      tenant TEXT NOT NULL, actor TEXT NOT NULL, PRIMARY KEY (tenant, actor))`);
    sql.run(`CREATE TABLE IF NOT EXISTS feedback_withdrawal (
      tenant TEXT NOT NULL, actor TEXT NOT NULL, generation INTEGER NOT NULL, binding TEXT NOT NULL, PRIMARY KEY (tenant, actor))`);
    sql.run(`CREATE TABLE IF NOT EXISTS feedback_exposure (
      id TEXT PRIMARY KEY, tenant TEXT NOT NULL, actor TEXT NOT NULL, surface TEXT NOT NULL,
      summary TEXT, created_at INTEGER NOT NULL)`);
    sql.run("CREATE INDEX IF NOT EXISTS feedback_by_actor ON feedback_exposure (tenant, actor)");
    // FB02: the consent generation an exposure was issued under (NULL for
    // rows from before FB02, which are never learning-eligible), and the
    // tombstones of deleted or expired summaries. A tombstone keeps only the
    // opaque event id, so an old reference can never become eligible again.
    try { sql.run("ALTER TABLE feedback_exposure ADD COLUMN generation INTEGER"); }
    catch (error) { if (!/duplicate column/i.test(String(error))) throw error; }
    // TF02 explicit feedback lives in the same store so FB02 retention, reset
    // and delete cover it (writes and reads: explicit-feedback.ts).
    sql.run(`CREATE TABLE IF NOT EXISTS user_feedback (
      tenant TEXT NOT NULL, actor TEXT NOT NULL, id TEXT NOT NULL, kind TEXT NOT NULL, record TEXT NOT NULL,
      created_at INTEGER NOT NULL, PRIMARY KEY (tenant, actor, id))`);
    sql.run(`CREATE TABLE IF NOT EXISTS feedback_tombstone (
      tenant TEXT NOT NULL, actor TEXT NOT NULL, event_id TEXT NOT NULL, PRIMARY KEY (tenant, actor, event_id))`);
  }

  // Called by the trusted preferences service. No client report changes consent.
  setEnabled({tenantId, userId}: Principal, enabled: boolean, expectedGeneration?: number): boolean {
    return this.sql.transaction(() => {
      if (enabled) {
        if (expectedGeneration !== undefined && expectedGeneration !== this.setting({tenantId, userId}).generation) return false;
        this.sql.run("INSERT OR IGNORE INTO feedback_opt_in VALUES (?, ?)", tenantId, userId);
      } else {
        this.sql.run("DELETE FROM feedback_opt_in WHERE tenant = ? AND actor = ?", tenantId, userId);
        this.sql.run("DELETE FROM feedback_exposure WHERE tenant = ? AND actor = ? AND summary IS NULL", tenantId, userId);
        this.setting({tenantId, userId});
        this.sql.run("UPDATE feedback_withdrawal SET generation=generation+1 WHERE tenant=? AND actor=?", tenantId, userId);
      }
      return true;
    });
  }

  private setting({tenantId, userId}: Principal): { binding: string; generation: number } {
    const read = () => this.sql.rows("SELECT generation,binding FROM feedback_withdrawal WHERE tenant=? AND actor=?", tenantId, userId)[0];
    let row = read();
    if (!row) {
      this.sql.run("INSERT OR IGNORE INTO feedback_withdrawal VALUES (?,?,0,?)", tenantId, userId, crypto.randomUUID());
      row = read()!;
    }
    return { binding: String(row.binding), generation: Number(row.generation) };
  }

  execute(owner: Principal, command: FeedbackCommand): FeedbackReply {
    const setting = this.setting(owner);
    if ("binding" in command && command.binding !== setting.binding) return { status: 409, value: null };
    if ((command.kind === "exposure" || command.kind === "reset") && command.generation !== setting.generation) return { status: 409, value: null };
    switch (command.kind) {
      case "status": return { status: 200, value: { enabled: this.enabled(owner), ...setting } };
      case "preference":
        if (!this.setEnabled(owner, command.enabled, command.generation)) return { status: 409, value: null };
        return { status: 200, value: { enabled: this.enabled(owner), ...this.setting(owner) } };
      case "exposure": return { status: 200, value: this.issue(owner, command.surface) };
      case "rate": case "bug": {
        if (!this.explicit) return { status: 503, value: null };
        const result = command.kind === "rate" ? this.explicit.submitRating(owner, command.submission)
          : this.explicit.submitBug(owner, command.submission);
        return { status: { invalid: 400, refused: 403, conflict: 409, stored: 200, duplicate: 200 }[result], value: { result } };
      }
      case "list": return this.explicit ? { status: 200, value: { records: this.explicit.list(owner) } } : { status: 503, value: null };
      case "delete": return { status: 200, value: { deleted: this.deleteEvent(owner, command.eventId) } };
      case "reset": return { status: 200, value: { deleted: this.reset(owner), enabled: this.enabled(owner), ...this.setting(owner) } };
      case "summary": {
        const result = this.accept(owner, command.summary);
        return { status: { invalid: 400, refused: 403, conflict: 409, stored: 200, duplicate: 200 }[result], value: { result } };
      }
    }
  }

  enabled({tenantId, userId}: Principal): boolean {
    const cutoff = this.now() - RETENTION_MS;
    this.sql.run(`INSERT OR IGNORE INTO feedback_tombstone SELECT tenant, actor, id FROM feedback_exposure
      WHERE tenant=? AND actor=? AND created_at<=? AND summary IS NOT NULL`, tenantId, userId, cutoff);
    this.sql.run("DELETE FROM feedback_exposure WHERE tenant=? AND actor=? AND created_at<=?", tenantId, userId, cutoff);
    this.sql.run("DELETE FROM user_feedback WHERE tenant=? AND actor=? AND created_at<=?", tenantId, userId, cutoff);
    return this.sql.rows("SELECT 1 FROM feedback_opt_in WHERE tenant = ? AND actor = ?", tenantId, userId).length > 0;
  }

  issue(actor: Principal, surface: FeedbackSurface): FeedbackExposure | null {
    return this.sql.transaction(() => {
      if (!isFeedbackSurface(surface) || !this.enabled(actor)) return null;
      const id = crypto.randomUUID();
      this.sql.run("INSERT INTO feedback_exposure (id,tenant,actor,surface,created_at,generation) VALUES (?,?,?,?,?,?)",
        id, actor.tenantId, actor.userId, surface, this.now(), this.setting(actor).generation);
      return { id, surface };
    });
  }

  accept(actor: Principal, input: unknown): FeedbackResult {
    const parsed = feedbackSummarySchema.safeParse(input);
    if (!parsed.success) return "invalid";
    const { counts, exposureId } = parsed.data;
    return this.sql.transaction(() => {
      if (!this.enabled(actor)) return "refused";
      const [exposure] = this.sql.rows("SELECT surface, summary FROM feedback_exposure WHERE id=? AND tenant=? AND actor=?",
        exposureId, actor.tenantId, actor.userId);
      if (!exposure || !isFeedbackSurface(exposure.surface)) return "refused";
      const surface = exposure.surface;
      if (counts.some(row => !isFeedbackControl(surface, row.control)) ||
          new Set(counts.map(row => row.control + "/" + row.signal)).size !== counts.length) return "invalid";
      const summary = JSON.stringify({ version: 1, exposureId, counts: counts.sort(orderFeedbackCounts) });
      if (exposure.summary !== null) return exposure.summary === summary ? "duplicate" : "conflict";
      this.sql.run("UPDATE feedback_exposure SET summary=? WHERE id=?", summary, exposureId);
      return "stored";
    });
  }

  // Reset: every stored summary is deleted and tombstoned, pending exposures
  // are dropped, and the generation moves so stale bindings are refused. The
  // consent switch itself is unchanged.
  reset(actor: Principal): number {
    return this.sql.transaction(() => {
      const [row] = this.sql.rows(`SELECT (SELECT COUNT(*) FROM feedback_exposure WHERE tenant=?1 AND actor=?2 AND summary IS NOT NULL)
        + (SELECT COUNT(*) FROM user_feedback WHERE tenant=?1 AND actor=?2) AS n`, actor.tenantId, actor.userId);
      this.sql.run(`INSERT OR IGNORE INTO feedback_tombstone SELECT tenant, actor, id FROM feedback_exposure
        WHERE tenant=? AND actor=? AND summary IS NOT NULL`, actor.tenantId, actor.userId);
      this.sql.run("DELETE FROM feedback_exposure WHERE tenant=? AND actor=?", actor.tenantId, actor.userId);
      this.sql.run(`INSERT OR IGNORE INTO feedback_tombstone SELECT tenant, actor, id FROM user_feedback
        WHERE tenant=? AND actor=?`, actor.tenantId, actor.userId);
      this.sql.run("DELETE FROM user_feedback WHERE tenant=? AND actor=?", actor.tenantId, actor.userId);
      this.setting(actor);
      this.sql.run("UPDATE feedback_withdrawal SET generation=generation+1 WHERE tenant=? AND actor=?", actor.tenantId, actor.userId);
      return Number(row?.n ?? 0);
    });
  }

  deleteEvent(actor: Principal, eventId: string): boolean {
    return this.sql.transaction(() => {
      const found = this.sql.rows("SELECT 1 FROM feedback_exposure WHERE id=? AND tenant=? AND actor=? AND summary IS NOT NULL",
        eventId, actor.tenantId, actor.userId).length > 0
        || this.sql.rows("SELECT 1 FROM user_feedback WHERE id=? AND tenant=? AND actor=?", eventId, actor.tenantId, actor.userId).length > 0;
      if (!found) return false;
      this.sql.run("INSERT OR IGNORE INTO feedback_tombstone VALUES (?,?,?)", actor.tenantId, actor.userId, eventId);
      this.sql.run("DELETE FROM feedback_exposure WHERE id=? AND tenant=? AND actor=?", eventId, actor.tenantId, actor.userId);
      this.sql.run("DELETE FROM user_feedback WHERE id=? AND tenant=? AND actor=?", eventId, actor.tenantId, actor.userId);
      return true;
    });
  }

  // Learning input: stored summaries of the current consent generation that
  // are within retention and not deleted. Nothing is returned while opted out.
  learningEvents(actor: Principal): FeedbackLearningEvent[] {
    if (!this.enabled(actor)) return [];
    const { generation } = this.setting(actor);
    return this.sql.rows(`SELECT id, surface, summary, created_at FROM feedback_exposure
      WHERE tenant=? AND actor=? AND summary IS NOT NULL AND generation=? ORDER BY created_at, id`,
      actor.tenantId, actor.userId, generation).flatMap(row => {
      if (!isFeedbackSurface(row.surface)) return [];
      return [{ ref: { tenantId: actor.tenantId, eventId: String(row.id), revision: "1" }, surface: row.surface,
        summary: feedbackSummarySchema.parse(JSON.parse(String(row.summary))), observedAt: new Date(Number(row.created_at)).toISOString() }];
    });
  }

  // Re-checks a reference a derived copy kept: deletion, expiry, opt-out and
  // an earlier consent generation all make it ineligible, permanently.
  eligibility(actor: Principal, ref: FeedbackEventRef): FeedbackEligibility {
    if (ref.tenantId !== actor.tenantId) return { eligible: false, reason: "tenant_mismatch" };
    const enabled = this.enabled(actor);
    const { generation } = this.setting(actor);
    const tombstoned = this.sql.rows("SELECT 1 FROM feedback_tombstone WHERE tenant=? AND actor=? AND event_id=?",
      actor.tenantId, actor.userId, ref.eventId).length > 0;
    const [row] = this.sql.rows("SELECT generation, created_at FROM feedback_exposure WHERE id=? AND tenant=? AND actor=? AND summary IS NOT NULL",
      ref.eventId, actor.tenantId, actor.userId);
    if (tombstoned || !row || ref.revision !== "1") return { eligible: false, reason: "deleted" };
    if (!enabled || row.generation !== generation) return { eligible: false, reason: "revoked" };
    return feedbackEligibility({
      tenantId: actor.tenantId, userId: actor.userId, revision: generation, learningAllowed: true, grantedAt: null, revokedAt: null,
      retentionUntil: new Date(Number(row.created_at) + RETENTION_MS).toISOString(),
    }, ref, { tenantId: actor.tenantId, userId: actor.userId, generation, deletedEventRefs: [], committedAt: "" },
    new Date(this.now()).toISOString());
  }
}
