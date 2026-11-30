import assert from "node:assert/strict";
import { LearnerMemoryStore } from "../packages/vault/src/learner-memory/store.js";
import { MemoryBroker } from "../workers/gateway/src/memory-broker.js";
import { courseKeyOf, TimetableStore } from "../workers/collector/src/timetable.js";
import { timetableOverviewPort } from "../workers/collector/src/student-timetable-overview.js";
import { sourceDetailFixture } from "./student-source-detail-fixture.js";

export async function memoryOriginalFixture(kind: "notice" | "assignment" = "notice") {
  const term = "2026-2", courseCode = "A/1%", courseKey = courseKeyOf(term, courseCode, "01");
  const f = await sourceDetailFixture(courseKey, kind);
  const timetable = new TimetableStore(f.vault, { now: () => "2026-11-30T00:00:00Z", release: "synthetic" });
  const sections = ["01", "02"];
  await timetable.sync({ ...f.owner, term, syncId: "memory-course-seed",
    capture: { sourceLocator: "synthetic", records: sections.map(section => ({ courseCode, section, title: "Course", meetings: [] })) },
    mappings: sections.map(section => ({ term, courseCode, section, service: "canvas", sourceId: section === "01" ? "canvas/course" : "canvas/other" })) });
  f.env.STUDENT_OVERVIEW = timetableOverviewPort(timetable, term);
  const entries = new LearnerMemoryStore(f.vault, f.objects);
  const source = { artifactId: f.source.artifactId, revisionId: f.source.revisionId };
  const broker = new MemoryBroker(f.db.sql, entries, { async readEpisode(actor, sessionId, turnRevision) {
    return { ...actor, episode: { tenantId: actor.tenantId, sessionId, turnRevision },
      evidence: { tenantId: actor.tenantId, ...source, anchor: { kind: "body" } },
      scope: { kind: "course", courseKey: turnRevision === "cross-course" ? courseKeyOf(term, courseCode, "02") : courseKey },
      entryKind: "preference", summary: "Synthetic course preference.", expiresAt: null };
  } }, { async generate() {
    return { provider: "openai", model: "synthetic", effort: "low", text: JSON.stringify({
      statement: "합성 수업에서 예시를 선호해요.", reason: "Synthetic fixture.",
    }), receipt: { providerRequestId: "synthetic", inputTokens: 1, outputTokens: 1, accountedUSD: 0,
      accounting: "conservative-upper-bound" } };
  } });
  f.env.MEMORY_BROKER = broker;
  f.env.MEMORY_AUDIT = f.audit;
  async function seed(operationId: string) {
    const command = { operationId, requestId: "seed-" + operationId };
    const result = await broker.handle(f.owner, { ...command, action: "propose", sessionId: "fixture", turnRevision: operationId });
    assert.equal(result.status, 200);
    const [card] = (await broker.review(f.owner, "")).items.filter(x => x.operationId === operationId);
    assert.ok(card);
    return { operationId, artifactId: card.artifactId, revisionId: card.revisionId, contentHash: card.contentHash, source, action: "read-original" };
  }
  const intent = await seed("memory-original");
  return { ...f, intent, seed, broker };
}
