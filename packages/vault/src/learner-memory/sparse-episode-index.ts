import type { AuthContext } from "../../../contracts/src/gateway.js";
import type { LearnerScope } from "../../../contracts/src/learner-memory.js";
import { assertSparseBlock, scopeKey, type SparseBlock } from "../../../contracts/src/sparse-retrieval.js";
import { hashValue } from "../../../core/src/collection.js";
import type { SqlPort } from "../sql.js";

type Owner = Pick<AuthContext, "tenantId" | "userId">;
const width = 8, dayMs = 86_400_000;
const committedLeaf = "e.id=m.id AND e.tenant=m.tenant AND e.actor=m.actor AND e.scope=m.scope AND e.session=m.session AND e.digest=m.digest";
type BlockKey = [string, number, number]; // session, UTC day, segment
interface Candidate { key: BlockKey; leaves: Record<string, unknown>[] }

/** A projection of committed turns. Only bounded keywords and exact references are copied into this index. */
export class SparseEpisodeIndex {
  constructor(private readonly sql: SqlPort) {
    sql.run(`CREATE TABLE IF NOT EXISTS sparse_episode_members(
      id INTEGER PRIMARY KEY,tenant TEXT,actor TEXT,scope TEXT,session TEXT,day INTEGER,slot INTEGER,
      digest TEXT,hint TEXT,concepts TEXT,entities TEXT,UNIQUE(tenant,actor,scope,session,day,slot))`);
    sql.run("CREATE TABLE IF NOT EXISTS sparse_episode_links(id INTEGER,link TEXT,PRIMARY KEY(link,id))");
    sql.run("CREATE INDEX IF NOT EXISTS sparse_episode_link_leaf ON sparse_episode_links(id)");
    sql.run("CREATE TABLE IF NOT EXISTS sparse_episode_epoch(tenant TEXT,actor TEXT,scope TEXT,version INTEGER,removed INTEGER,PRIMARY KEY(tenant,actor,scope))");
    sql.run(`CREATE TRIGGER IF NOT EXISTS sparse_episode_added AFTER INSERT ON sparse_episode_members BEGIN
      INSERT INTO sparse_episode_epoch VALUES(NEW.tenant,NEW.actor,NEW.scope,1,0)
      ON CONFLICT(tenant,actor,scope) DO UPDATE SET version=version+1; END`);
    sql.run(`CREATE TRIGGER IF NOT EXISTS sparse_episode_deleted AFTER DELETE ON learner_episodes BEGIN
      UPDATE sparse_episode_epoch SET version=version+1,removed=removed+1 WHERE tenant=OLD.tenant AND actor=OLD.actor AND scope=OLD.scope;
      DELETE FROM sparse_episode_members WHERE id=OLD.id;
      DELETE FROM sparse_episode_links WHERE id=OLD.id; END`);
    sql.run("CREATE TABLE IF NOT EXISTS sparse_episode_migrations(version INTEGER PRIMARY KEY)");
    sql.transaction(() => {
      if (sql.rows("SELECT 1 FROM sparse_episode_migrations WHERE version=1").length) return;
      // Older MY06 databases have no descriptor metadata. Read at most a short prefix from each canonical turn once.
      let cursor = 0;
      for (;;) {
        const old = sql.rows(`SELECT e.id,e.tenant,e.actor,e.session,e.scope_json,e.recorded,e.digest,substr(f.text,1,120) AS prefix
          FROM learner_episodes e JOIN learner_episode_fts f ON e.id=f.rowid WHERE e.id>? ORDER BY e.id LIMIT 64`, cursor);
        if (!old.length) break;
        for (const row of old) {
          cursor = Number(row.id);
          this.add(cursor, { tenantId: String(row.tenant), userId: String(row.actor) }, JSON.parse(String(row.scope_json)),
            String(row.session), Number(row.recorded), String(row.digest), String(row.prefix));
        }
      }
      sql.run("INSERT INTO sparse_episode_migrations VALUES(1)");
    });
  }

  add(id: number, owner: Owner, scope: LearnerScope, session: string, recorded: number, digest: string, text: string,
    conceptIds: readonly string[] = [], entityIds: readonly string[] = []): void {
    const partition = [owner.tenantId, owner.userId, scopeKey(scope), session, Math.floor(recorded / dayMs)];
    const keywords = [...new Set([...text].slice(0, 120).join("").normalize("NFC").match(/[\p{L}\p{M}\p{N}]+/gu) ?? [])].slice(0, 4);
    const concepts = [...new Set(scope.kind === "concept" ? [scope.conceptId, ...conceptIds] : conceptIds)];
    this.sql.run(`INSERT INTO sparse_episode_members
      SELECT ?,?,?,?,?,?,COALESCE(MAX(slot)+1,0),?,?,?,? FROM sparse_episode_members
      WHERE tenant=? AND actor=? AND scope=? AND session=? AND day=?`,
      id, ...partition, digest, JSON.stringify(keywords), JSON.stringify(concepts), JSON.stringify(entityIds), ...partition);
    for (const link of new Set([...concepts, ...entityIds])) this.sql.run("INSERT INTO sparse_episode_links VALUES(?,?)", id, link);
  }

  epoch(owner: Owner, scope: LearnerScope) {
    const row = this.sql.rows("SELECT version,removed FROM sparse_episode_epoch WHERE tenant=? AND actor=? AND scope=?",
      owner.tenantId, owner.userId, scopeKey(scope))[0];
    return { version: Number(row?.version ?? 0), removed: Number(row?.removed ?? 0) };
  }

  /** The independent oldest matching descriptor keeps a lexical or exact entity hit reachable across long histories. */
  candidates(owner: Owner, scope: LearnerScope, exact: string, expression: string, limit: number): Candidate[] {
    const partition = [owner.tenantId, owner.userId, scopeKey(scope)];
    const groups = this.sql.rows(`WITH hits(id) AS (
        SELECT rowid FROM learner_episode_fts WHERE learner_episode_fts MATCH ?
        UNION SELECT id FROM sparse_episode_links WHERE link=?
      ), grouped AS (
        SELECT m.session,m.day,m.slot/${width} AS segment,COUNT(*) AS hits,MAX(e.recorded) AS newest,MIN(e.recorded) AS oldest
        FROM hits h JOIN sparse_episode_members m ON m.id=h.id JOIN learner_episodes e ON ${committedLeaf}
        WHERE m.tenant=? AND m.actor=? AND m.scope=? GROUP BY m.session,m.day,segment
      ), ranked AS (
        SELECT *,ROW_NUMBER() OVER(ORDER BY hits DESC,newest DESC,session,day,segment) AS relevance,
          ROW_NUMBER() OVER(ORDER BY oldest,session,day,segment) AS distant FROM grouped
      ) SELECT session,day,segment FROM ranked WHERE relevance<=? OR distant=1 ORDER BY relevance`,
      expression, exact, ...partition, limit);
    if (groups.length > limit) groups.splice(limit === 1 ? 1 : limit - 1, 1);
    return groups.map(group => {
      const key: BlockKey = [String(group.session), Number(group.day), Number(group.segment)];
      const leaves = this.sql.rows(`SELECT e.ek,e.turn,e.digest,e.recorded,m.hint,m.concepts,m.entities FROM sparse_episode_members m
        JOIN learner_episodes e ON ${committedLeaf} WHERE m.tenant=? AND m.actor=? AND m.scope=? AND m.session=? AND m.day=?
        AND m.slot>=? AND m.slot<? ORDER BY e.recorded,m.slot`, ...partition, key[0], key[1], key[2] * width, (key[2] + 1) * width);
      return { key, leaves };
    });
  }

  async describe(owner: Owner, scope: LearnerScope, { key, leaves }: Candidate, deletionGeneration: number): Promise<SparseBlock> {
    const unique = (column: string) => [...new Set(leaves.flatMap(row => JSON.parse(String(row[column])) as string[]))];
    const synopsis = unique("hint").slice(0, 8).join(" · ");
    const [artifactId, revisionId] = await Promise.all([hashValue([owner.tenantId, owner.userId, scopeKey(scope), ...key]),
      hashValue(["episode-block-v1", key, leaves.map(l => [l.ek, l.digest, l.hint, l.concepts, l.entities])])]);
    const block: SparseBlock = { blockRef: { tenantId: owner.tenantId, artifactId: "episode-block-" + artifactId, revisionId },
      scope, interval: { from: new Date(Number(leaves[0]!.recorded)).toISOString(), until: new Date(Number(leaves.at(-1)!.recorded)).toISOString() },
      conceptIds: unique("concepts"), entityIds: unique("entities"), synopsis, provenance: { state: "derived", method: "episode-keywords-v1" },
      lifecycle: "current", deletionGeneration, estimatedTokens: 0,
      leaves: leaves.map(l => ({ kind: "episode", ref: { tenantId: owner.tenantId, sessionId: key[0], turnRevision: String(l.turn) } })) };
    // A byte-based estimate of the entire descriptor, including exact references. SR04 owns model-specific admission.
    block.estimatedTokens = new TextEncoder().encode(JSON.stringify({ ...block, estimatedTokens: Number.MAX_SAFE_INTEGER })).length;
    assertSparseBlock(block);
    return block;
  }
}
