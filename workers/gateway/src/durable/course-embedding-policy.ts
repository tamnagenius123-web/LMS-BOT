import { z } from "zod";
import { OPENAI_EMBEDDING_MODEL, QWEN_EMBEDDING_MODEL, ROUTE_CAPABILITIES } from "../../../../packages/contracts/src/provider-connection.js";
import type { SqlPort } from "../../../../packages/vault/src/sql.js";

export type CourseOwner = { tenantId: string; userId: string };
const pin = z.string().trim().min(1).max(256);
const usd = z.number().positive().max(5);
const policySchema = z.strictObject({
  ledgerId: pin, capUSD: usd, subBudgetsUSD: z.partialRecord(z.enum(ROUTE_CAPABILITIES), usd),
  connectionId: pin, credentialVersion: z.int().positive(),
  model: z.enum([OPENAI_EMBEDDING_MODEL, QWEN_EMBEDDING_MODEL]), modelRevision: pin, tokenizerRevision: pin, priceSnapshot: pin,
  billing: z.enum(["direct-openai", "openrouter-credits"]), endpoint: pin, providerName: pin.optional(),
  startsAtMs: z.int().nonnegative(), endsAtMs: z.int().positive(), usdPerMillion: z.number().positive(), upperUSDPerMillion: z.number().positive(),
}).refine(p => p.startsAtMs < p.endsAtMs && p.usdPerMillion <= p.upperUSDPerMillion && p.subBudgetsUSD.embedding !== undefined);
export type CourseEmbeddingPolicy = z.infer<typeof policySchema>;

/** Private operator provisioning on the runtime's SQLite. The ledger is the same account used by other paid stages. */
export class CourseEmbeddingPolicyStore {
  constructor(private readonly sql: SqlPort) {
    sql.run(`CREATE TABLE IF NOT EXISTS course_embedding_policy (
      tenant TEXT NOT NULL, user_id TEXT NOT NULL, ledger TEXT NOT NULL UNIQUE, policy TEXT,
      PRIMARY KEY(tenant,user_id))`);
  }

  register(owner: CourseOwner, policy: CourseEmbeddingPolicy): void {
    const parsed = policySchema.parse(policy);
    if (!owner.tenantId || !owner.userId) throw new Error("missing billing owner");
    this.sql.transaction(() => {
      const existing = this.sql.rows("SELECT ledger FROM course_embedding_policy WHERE tenant=? AND user_id=?", owner.tenantId, owner.userId)[0];
      if (existing && existing.ledger !== parsed.ledgerId) throw new Error("existing shared billing ledger cannot change");
      this.sql.run(`INSERT INTO course_embedding_policy(tenant,user_id,ledger,policy) VALUES(?,?,?,?)
        ON CONFLICT(tenant,user_id) DO UPDATE SET policy=excluded.policy`,
      owner.tenantId, owner.userId, parsed.ledgerId, JSON.stringify(parsed));
    });
  }

  withdraw(owner: CourseOwner): void {
    this.sql.run("UPDATE course_embedding_policy SET policy=NULL WHERE tenant=? AND user_id=?", owner.tenantId, owner.userId);
  }

  current(owner: CourseOwner): string | null {
    const row = this.sql.rows("SELECT policy FROM course_embedding_policy WHERE tenant=? AND user_id=?", owner.tenantId, owner.userId)[0];
    return typeof row?.policy === "string" ? row.policy : null;
  }

  read(serialized: string): CourseEmbeddingPolicy { return policySchema.parse(JSON.parse(serialized)); }
}
