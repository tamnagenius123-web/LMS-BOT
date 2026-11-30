import { z } from "zod";
import {
  feedbackControls, feedbackSignals, isFeedbackControl, isFeedbackSurface,
  maxFeedbackCount, orderFeedbackCounts, type FeedbackExposure, type FeedbackSurface,
} from "../../contracts/src/feedback.js";
import type { AuthContext } from "../../contracts/src/gateway.js";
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
  | { kind: "summary"; summary: z.infer<typeof feedbackSummarySchema> };

export interface FeedbackReply { status: number; value: unknown }

export class FeedbackInbox {
  constructor(private readonly sql: SqlPort, private readonly now: () => number = Date.now) {
    sql.run(`CREATE TABLE IF NOT EXISTS feedback_opt_in (
      tenant TEXT NOT NULL, actor TEXT NOT NULL, PRIMARY KEY (tenant, actor))`);
    sql.run(`CREATE TABLE IF NOT EXISTS feedback_withdrawal (
      tenant TEXT NOT NULL, actor TEXT NOT NULL, generation INTEGER NOT NULL, binding TEXT NOT NULL, PRIMARY KEY (tenant, actor))`);
    sql.run(`CREATE TABLE IF NOT EXISTS feedback_exposure (
      id TEXT PRIMARY KEY, tenant TEXT NOT NULL, actor TEXT NOT NULL, surface TEXT NOT NULL,
      summary TEXT, created_at INTEGER NOT NULL)`);
    sql.run("CREATE INDEX IF NOT EXISTS feedback_by_actor ON feedback_exposure (tenant, actor)");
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
    if (command.kind === "exposure" && command.generation !== setting.generation) return { status: 409, value: null };
    switch (command.kind) {
      case "status": return { status: 200, value: { enabled: this.enabled(owner), ...setting } };
      case "preference":
        if (!this.setEnabled(owner, command.enabled, command.generation)) return { status: 409, value: null };
        return { status: 200, value: { enabled: this.enabled(owner), ...this.setting(owner) } };
      case "exposure": return { status: 200, value: this.issue(owner, command.surface) };
      case "summary": {
        const result = this.accept(owner, command.summary);
        return { status: { invalid: 400, refused: 403, conflict: 409, stored: 200, duplicate: 200 }[result], value: { result } };
      }
    }
  }

  enabled({tenantId, userId}: Principal): boolean {
    this.sql.run("DELETE FROM feedback_exposure WHERE tenant=? AND actor=? AND created_at<=?",
      tenantId, userId, this.now() - 30 * 24 * 60 * 60 * 1000);
    return this.sql.rows("SELECT 1 FROM feedback_opt_in WHERE tenant = ? AND actor = ?", tenantId, userId).length > 0;
  }

  issue(actor: Principal, surface: FeedbackSurface): FeedbackExposure | null {
    return this.sql.transaction(() => {
      if (!isFeedbackSurface(surface) || !this.enabled(actor)) return null;
      const id = crypto.randomUUID();
      this.sql.run("INSERT INTO feedback_exposure (id,tenant,actor,surface,created_at) VALUES (?,?,?,?,?)",
        id, actor.tenantId, actor.userId, surface, this.now());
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
}
