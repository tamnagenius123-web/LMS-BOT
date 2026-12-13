import { z } from "zod";
import type { AuthContext } from "../../contracts/src/gateway.js";
import {
  FEEDBACK_INPUT_FORMATS, FEEDBACK_PURPOSES, FEEDBACK_RATINGS, FEEDBACK_REASONS,
  type ExplicitFeedbackRecord, type FeedbackReason, type FeedbackRunContext,
} from "../../contracts/src/user-feedback.js";
import { maskFeedbackText, redactSecrets } from "../../core/src/user-feedback.js";
import type { SqlPort } from "./sql.js";

// TF02 explicit feedback over the FB02 store (table user_feedback, created by
// FeedbackInbox, whose retention, reset and single-event delete cover it).
// The client sends only its request id, the run id, its answer and the input
// format; the run's task type and route/model come from the TF01 run record,
// and a run the student does not own is refused. Strict schemas refuse any
// extra field, so raw input, transcripts or notice bodies cannot be attached.
// Pasted credentials are redacted before storage, and nothing is logged.

type Principal = Pick<AuthContext, "tenantId" | "userId">;
export type RunLookup = (owner: Principal, runId: string) =>
  { taskType: string; route: string | null; model: string | null } | null;
export type ExplicitFeedbackResult = "stored" | "duplicate" | "conflict" | "invalid" | "refused";

const RETENTION_MS = 30 * 24 * 60 * 60 * 1000;
const text = (max: number) => z.string().trim().min(1).max(max);
const base = { requestId: z.uuid(), runId: text(128), inputFormat: z.enum(FEEDBACK_INPUT_FORMATS) };
export const ratingSubmissionSchema = z.strictObject({
  ...base, rating: z.enum(FEEDBACK_RATINGS), reasons: z.array(z.enum(FEEDBACK_REASONS)).max(FEEDBACK_REASONS.length),
  freeText: text(2000).nullable(), purposeContext: z.enum(FEEDBACK_PURPOSES).nullable(),
});
export const bugSubmissionSchema = z.strictObject({ ...base, description: text(2000) });

export interface OperatorFeedbackReport {
  day: string; rated: number; negative: number; bugs: number;
  byReason: Partial<Record<FeedbackReason, number>>; texts: string[]; // masked free text and bug descriptions
}

export class ExplicitFeedback {
  constructor(private readonly sql: SqlPort, private readonly runs: RunLookup,
    private readonly now: () => number = Date.now) {}

  submitRating(owner: Principal, input: unknown): ExplicitFeedbackResult {
    const parsed = ratingSubmissionSchema.safeParse(input);
    if (!parsed.success || new Set(parsed.data.reasons).size !== parsed.data.reasons.length) return "invalid";
    const { requestId, runId, inputFormat, rating, reasons, freeText, purposeContext } = parsed.data;
    return this.write(owner, requestId, runId, inputFormat, context => ({ kind: "rating", feedbackId: requestId, rating,
      reasons: [...reasons].sort(), freeText: freeText === null ? null : redactSecrets(freeText), purposeContext, runContext: context }));
  }

  submitBug(owner: Principal, input: unknown): ExplicitFeedbackResult {
    const parsed = bugSubmissionSchema.safeParse(input);
    if (!parsed.success) return "invalid";
    const { requestId, runId, inputFormat, description } = parsed.data;
    return this.write(owner, requestId, runId, inputFormat, context => ({ kind: "bug", feedbackId: requestId,
      description: redactSecrets(description), runContext: context, rawInputIncluded: false }));
  }

  private write(owner: Principal, id: string, runId: string, inputFormat: FeedbackRunContext["inputFormat"],
    build: (context: FeedbackRunContext) => Omit<ExplicitFeedbackRecord, "createdAt">): ExplicitFeedbackResult {
    const run = this.runs(owner, runId);
    if (!run) return "refused";
    const record = build({ runId, taskType: run.taskType, route: run.route, model: run.model, inputFormat });
    const content = JSON.stringify(record);
    return this.sql.transaction(() => {
      if (this.sql.rows("SELECT 1 FROM feedback_tombstone WHERE tenant=? AND actor=? AND event_id=?",
        owner.tenantId, owner.userId, id).length) return "refused";
      const [row] = this.sql.rows("SELECT record FROM user_feedback WHERE tenant=? AND actor=? AND id=?", owner.tenantId, owner.userId, id);
      if (row) {
        const { createdAt: _, ...stored } = JSON.parse(String(row.record)) as ExplicitFeedbackRecord;
        return JSON.stringify(stored) === content ? "duplicate" : "conflict";
      }
      const createdAt = this.now();
      this.sql.run("INSERT INTO user_feedback VALUES (?,?,?,?,?,?)", owner.tenantId, owner.userId, id, record.kind,
        JSON.stringify({ ...record, createdAt: new Date(createdAt).toISOString() }), createdAt);
      return "stored";
    });
  }

  // The student's own feedback, unmasked, within retention.
  list(owner: Principal): ExplicitFeedbackRecord[] {
    return this.sql.rows("SELECT record FROM user_feedback WHERE tenant=? AND actor=? AND created_at>? ORDER BY created_at, id",
      owner.tenantId, owner.userId, this.now() - RETENTION_MS).map(row => JSON.parse(String(row.record)) as ExplicitFeedbackRecord);
  }

  // TF01's quality-failure signal: negative ratings by reason, plus masked text.
  operatorReport(day: string): OperatorFeedbackReport {
    const start = Date.parse(day + "T00:00:00Z");
    const report: OperatorFeedbackReport = { day, rated: 0, negative: 0, bugs: 0, byReason: {}, texts: [] };
    for (const row of this.sql.rows("SELECT record FROM user_feedback WHERE created_at>=? AND created_at<? AND created_at>? ORDER BY created_at, id",
      start, start + 24 * 60 * 60 * 1000, this.now() - RETENTION_MS)) {
      const record = JSON.parse(String(row.record)) as ExplicitFeedbackRecord;
      if (record.kind === "bug") { report.bugs++; report.texts.push(maskFeedbackText(record.description)); continue; }
      report.rated++;
      if (record.rating === "down") {
        report.negative++;
        for (const reason of record.reasons) report.byReason[reason] = (report.byReason[reason] ?? 0) + 1;
      }
      if (record.freeText !== null) report.texts.push(maskFeedbackText(record.freeText));
    }
    return report;
  }
}
