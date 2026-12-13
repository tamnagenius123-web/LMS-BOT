import { refKey, type ArtifactRef } from "../../../contracts/src/artifacts.js";
import { admitRetrieval, type PublicationLookup, type RetrievalContext } from "../../../contracts/src/retrieval.js";
import { hashValue } from "../../../core/src/collection.js";
import { BoundedCourseSearch } from "../../../core/src/retrieval/bounded-course-search.js";
import { KOREAN_ANALYZER, KOREAN_MORPH_ANALYZER, koreanQueryTerms, koreanTerms, type KoreanAnalyzerRevision } from "../../../core/src/retrieval/korean-terms.js";
import type { SourcePassage } from "../../../core/src/retrieval/source-passages.js";
import { budgetKey, chunkPassage, type PassageBudget } from "../../../core/src/retrieval/token-chunks.js";
import type { SqlPort } from "../sql.js";

export const PASSAGE_REVISION = "course-passages-1";
const termWeight = "CASE substr(q.value,1,2) WHEN 'e:' THEN 16 WHEN 'a:' THEN 12 WHEN 's:' THEN 8 WHEN 'm:' THEN 6 WHEN 'd:' THEN 5 ELSE 1 END";

function notebookScore(sql: SqlPort, query: string) {
  const terms = koreanQueryTerms(query, KOREAN_MORPH_ANALYZER);
  const weights = new Map(sql.rows(`SELECT q.value AS term, ${termWeight} AS weight FROM json_each(?) q`, JSON.stringify(terms))
    .map(row => [String(row.term), Number(row.weight)] as const));
  return (text: string) => koreanTerms(text, KOREAN_MORPH_ANALYZER)
    .reduce((total, term) => total + (weights.get(term) ?? 0), 0);
}

/** Choose an unchanged substring of the authorized span. Compare overlapping neighborhoods
 * for inflected or differently spaced wording using the passage ranker's Korean terms. */
export function notebookExcerpt(sql: SqlPort, query?: string) {
  const width = 240, step = width / 4;
  const literal = query?.trim();
  let score: ReturnType<typeof notebookScore> | undefined;
  return (text: string): string => {
    if (text.length <= width) return text;
    let start = 0;
    if (literal) {
      let exact = text.indexOf(literal);
      // An ASCII course code such as HW-1 must not select the earlier HW-10 answer.
      const word = /[A-Za-z0-9_]/;
      while (exact >= 0 && ((word.test(literal[0]!) && word.test(text[exact - 1] ?? "")) ||
        (word.test(literal.at(-1)!) && word.test(text[exact + literal.length] ?? "")))) {
        exact = text.indexOf(literal, exact + 1);
      }
      if (exact >= 0) start = exact - step;
      else {
        score ??= notebookScore(sql, literal);
        let best = 0;
        for (let offset = 0; offset < text.length; offset += step) {
          const value = score(text.slice(offset, offset + step * 2));
          if (value > best) { best = value; start = offset; }
        }
      }
    }
    start = Math.max(0, Math.min(start, text.length - width));
    // An excerpt boundary must not split a supplementary Unicode character.
    return text.slice(start, start + width).replace(/^[\uDC00-\uDFFF]|[\uD800-\uDBFF]$/g, "");
  };
}

/** Rank only these authorized originals. Query weights use the postings index's scoring rule;
 * no terms or locators from a private notebook are persisted by this read. */
export function notebookPassageRanking(sql: SqlPort, query: string, limit: number) {
  const scoreText = notebookScore(sql, query);
  const search = new BoundedCourseSearch();
  let matchingSources = 0;
  function add(passages: readonly SourcePassage[]) {
    let matched = false;
    for (const passage of passages) {
      const score = scoreText(passage.header + "\n" + passage.text);
      if (score <= 0) continue;
      matched = true;
      search.add({ id: passage.id, score, ref: passage.candidate.ref, contentHash: passage.candidate.contentHash });
    }
    // The catalog supplies one complete set of passages per distinct pinned original.
    if (matched) matchingSources++;
  }
  function result() {
    const ranked = search.plan(limit);
    return { hits: ranked.visible.map(({ ref, contentHash }) => ({ ref, contentHash })),
      coverage: { matchingSources, ...(ranked.protectedCount && { protectedHits: Math.min(ranked.protectedCount, ranked.visible.length) }),
        ...(ranked.requiresSelectionNarrowing && { requiresSelectionNarrowing: true as const }) } };
  }
  return { add, result };
}
type Owner = Pick<RetrievalContext, "tenantId" | "userId">;
type PassageLocator = Pick<SourcePassage, "id" | "candidate" | "kind" | "representation" | "representationHash" | "start" | "end" | "fidelity"> &
  { support?: { start: number; end: number }; mode?: "bounded" | "lexical-only" };
type Revision = ArtifactRef & { contentHash: string };

/** Private derived postings. A search returns pointers to hydrate from the current catalog. */
export class CourseLexicalIndex {
  readonly chunkerRevision: string;
  private readonly budget: PassageBudget | undefined;

  constructor(private readonly sql: SqlPort, private readonly generation: string, budget?: PassageBudget,
    private readonly analyzer: KoreanAnalyzerRevision = KOREAN_ANALYZER) {
    if (!generation.trim()) throw new Error("missing index generation");
    if (analyzer !== KOREAN_ANALYZER && analyzer !== KOREAN_MORPH_ANALYZER) throw new Error("unknown Korean analyzer revision");
    this.chunkerRevision = budget ? JSON.stringify([PASSAGE_REVISION, budgetKey(budget)]) : PASSAGE_REVISION;
    this.budget = budget && { ...budget };
    sql.run(`CREATE TABLE IF NOT EXISTS course_lex_head (
      tenant TEXT, actor TEXT, gen TEXT, source TEXT, rev TEXT NOT NULL, manifest TEXT, withdrawn INTEGER NOT NULL,
      PRIMARY KEY (tenant,actor,gen,source))`);
    sql.run(`CREATE TABLE IF NOT EXISTS course_lex_passage (
      tenant TEXT, actor TEXT, gen TEXT, source TEXT, rev TEXT, id TEXT, locator TEXT NOT NULL,
      PRIMARY KEY (tenant,actor,gen,source,rev,id))`);
    sql.run(`CREATE TABLE IF NOT EXISTS course_lex_term (
      tenant TEXT, actor TEXT, gen TEXT, term TEXT, source TEXT, rev TEXT, id TEXT,
      PRIMARY KEY (tenant,actor,gen,term,source,rev,id))`);
    sql.run("CREATE INDEX IF NOT EXISTS course_lex_term_source ON course_lex_term(tenant,actor,gen,source)");
    sql.run("CREATE TABLE IF NOT EXISTS course_lex_config (gen TEXT PRIMARY KEY, chunker TEXT NOT NULL, analyzer TEXT NOT NULL)");
    sql.transaction(() => {
      const config = sql.rows("SELECT chunker,analyzer FROM course_lex_config WHERE gen=?", generation)[0];
      if (config) {
        if (config.chunker !== this.chunkerRevision || config.analyzer !== analyzer) throw new Error("incompatible index generation");
        return;
      }
      if ((budget || analyzer !== KOREAN_ANALYZER) && sql.rows("SELECT 1 FROM course_lex_head WHERE gen=? LIMIT 1", generation).length) {
        throw new Error("existing lexical passages require their original chunker");
      }
      sql.run("INSERT INTO course_lex_config VALUES(?,?,?)", generation, this.chunkerRevision, analyzer);
    });
  }

  private partition(owner: Owner, source: ArtifactRef): string[] {
    if (!owner.tenantId || !owner.userId || source.tenantId !== owner.tenantId || !source.artifactId || !source.revisionId) {
      throw new Error("invalid course index owner or revision");
    }
    return [owner.tenantId, owner.userId, this.generation, source.artifactId];
  }

  private clear(partition: string[]): void {
    this.sql.run("DELETE FROM course_lex_term WHERE tenant=? AND actor=? AND gen=? AND source=?", ...partition);
    this.sql.run("DELETE FROM course_lex_passage WHERE tenant=? AND actor=? AND gen=? AND source=?", ...partition);
  }

  /** Expected predecessor fences delayed source notifications and retries. A changed parser projection of
   * the same source revision belongs in a new generation, so active readers keep a coherent view. */
  async replace(owner: Owner, source: Revision, predecessor: string | null, passages: readonly SourcePassage[]) {
    const partition = this.partition(owner, source);
    const rows = passages.flatMap(p => {
      if (refKey(p.candidate.ref) !== refKey(source) || p.candidate.contentHash !== source.contentHash) {
        throw new Error("passage belongs to another source revision");
      }
      const chunks = this.budget ? chunkPassage(p, this.budget) : [{ ...p, input: p.header + "\n" + p.text, support: undefined, mode: undefined }];
      return chunks.map(({ id, candidate, kind, representation, representationHash, start, end, fidelity, support, mode, input }) => {
        const locator: PassageLocator = { id, candidate, kind, representation, representationHash, start, end, fidelity,
          ...(support ? { support } : {}), ...(mode ? { mode } : {}) };
        return { id, locator: JSON.stringify(locator), terms: koreanTerms(input, this.analyzer).sort() };
      });
    }).sort((a, b) => a.id < b.id ? -1 : a.id > b.id ? 1 : 0);
    if (new Set(rows.map(r => r.id)).size !== rows.length) throw new Error("duplicate course passage");
    const manifest = await hashValue([source.contentHash, this.analyzer, this.chunkerRevision, rows]);
    return this.sql.transaction(() => {
      const head = this.sql.rows("SELECT rev,manifest,withdrawn FROM course_lex_head WHERE tenant=? AND actor=? AND gen=? AND source=?", ...partition)[0];
      if (head?.rev === source.revisionId && !head.withdrawn && head.manifest === manifest) return "unchanged";
      if (head?.rev === source.revisionId || (head?.rev ?? null) !== predecessor) throw new Error("stale course indexing operation");
      this.clear(partition);
      for (const row of rows) {
        this.sql.run("INSERT INTO course_lex_passage VALUES(?,?,?,?,?,?,?)", ...partition, source.revisionId, row.id, row.locator);
        this.sql.run(`INSERT INTO course_lex_term(tenant,actor,gen,source,rev,id,term)
          SELECT ?,?,?,?,?,?,value FROM json_each(?)`, ...partition, source.revisionId, row.id, JSON.stringify(row.terms));
      }
      this.sql.run("INSERT OR REPLACE INTO course_lex_head VALUES(?,?,?,?,?,?,0)", ...partition, source.revisionId, manifest);
      return "indexed";
    });
  }

  withdraw(owner: Owner, ref: ArtifactRef): boolean {
    const partition = this.partition(owner, ref);
    return this.sql.transaction(() => {
      const head = this.sql.rows("SELECT rev FROM course_lex_head WHERE tenant=? AND actor=? AND gen=? AND source=?", ...partition)[0];
      if (head && head.rev !== ref.revisionId) return false;
      this.clear(partition);
      this.sql.run("INSERT OR REPLACE INTO course_lex_head VALUES(?,?,?,?,?,NULL,1)", ...partition, ref.revisionId);
      return true;
    });
  }

  search(ctx: RetrievalContext, query: string, limit: number, current: PublicationLookup) {
    if (ctx.indexRevision !== this.generation || ctx.chunkerRevision !== this.chunkerRevision ||
        (this.budget && ctx.profile.tokenizerRevision !== this.budget.tokenizerRevision) ||
        ctx.analyzerRevision !== this.analyzer || !Number.isSafeInteger(limit) || limit < 1 || limit > 30) {
      throw new Error("invalid lexical retrieval limits or generation");
    }
    const terms = koreanQueryTerms(query, this.analyzer);
    const sources = ctx.sourceSet.sources.map(r => [r.artifactId, r.revisionId]);
    const ranked = this.sql.rows(`SELECT p.locator,
        SUM(${termWeight}) AS score
      FROM course_lex_term t JOIN json_each(?) q ON q.value=t.term
      JOIN json_each(?) s ON json_extract(s.value,'$[0]')=t.source AND json_extract(s.value,'$[1]')=t.rev
      JOIN course_lex_passage p USING (tenant,actor,gen,source,rev,id)
      WHERE t.tenant=? AND t.actor=? AND t.gen=?
      GROUP BY p.id ORDER BY score DESC, p.id LIMIT 120`,
      JSON.stringify(terms), JSON.stringify(sources), ctx.tenantId, ctx.userId, this.generation);
    const locators = ranked.map(r => JSON.parse(String(r.locator)) as PassageLocator);
    const receipt = admitRetrieval(ctx, "course-evidence", locators.map(l => l.candidate), current);
    const allowed = new Set(receipt.accepted.map(c => JSON.stringify(c.ref)));
    const matches = locators.filter(l => allowed.has(JSON.stringify(l.candidate.ref))).slice(0, limit);
    const selected = new Set(matches.map(l => JSON.stringify(l.candidate.ref)));
    return { matches, receipt: { ...receipt, accepted: receipt.accepted.filter(c => selected.has(JSON.stringify(c.ref))) } };
  }
}
