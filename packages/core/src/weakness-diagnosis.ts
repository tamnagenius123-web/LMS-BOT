import { scorableResponses, type ExamItem, type ResponseLogEntry } from "../../contracts/src/exam-prep.js";
import {
  assertLearnerEntry,
  type LearnerEntry, type MemoryProposal,
} from "../../contracts/src/learner-memory.js";
import { hashValue, revisionIdOf } from "./collection.js";

// Weakness diagnosis (SK07). A topic with a missed exam response becomes
// a proposed learner-memory entry. Confirmed memory is never written here.
// The feedback is a question; it does not supply an answer.

export interface WeaknessDiagnosis {
  topic: string;
  missed: number;
  attempts: number;
  feedback: string;
  proposal: MemoryProposal;
}

export async function diagnoseWeakness(input: {
  tenantId: string;
  courseKey: string;
  responses: readonly ResponseLogEntry[];
  items: readonly ExamItem[]; // SK05.1: only responses to a validated item, at the revision answered, are evidence
  createdAt: string;
}): Promise<readonly WeaknessDiagnosis[]> {
  const byTopic = new Map<string, ResponseLogEntry[]>();
  for (const response of scorableResponses(input.responses, input.items)) {
    const rows = byTopic.get(response.topic) ?? [];
    rows.push(response);
    byTopic.set(response.topic, rows);
  }
  const diagnoses: WeaknessDiagnosis[] = [];
  for (const [topic, rows] of byTopic) {
    const missed = rows.filter(row => row.outcome !== "correct").length;
    if (missed === 0) continue;
    const statement = `Missed ${missed} of ${rows.length} exam items on ${topic}.`;
    const data = {
      entryKind: "misconception_hypothesis" as const,
      scope: { kind: "concept" as const, courseKey: input.courseKey, conceptId: topic },
      statement,
      epistemicState: "observed" as const,
      lifecycle: "proposed" as const,
      confirmation: null,
      validFrom: null,
      validUntil: null,
      evidenceWindow: null,
      supersedes: [],
      contradictedBy: [],
      alternatives: [],
      sourceStatus: "current" as const,
    };
    const contentHash = await hashValue(data);
    const revisionId = await revisionIdOf(null, contentHash);
    const candidate: LearnerEntry = {
      tenantId: input.tenantId,
      artifactId: `weakness:${topic}`,
      revisionId,
      schemaVersion: "1",
      kind: "learner-entry",
      observedAt: input.createdAt,
      contentHash,
      provenance: { state: "original", sourceLocator: `exam-response:${topic}` },
      state: "complete",
      producer: { pluginId: "weakness-diagnosis", version: "1", runId: input.createdAt, release: "sk07" },
      inputRefs: [],
      evidenceRefs: [],
      data,
    };
    assertLearnerEntry(candidate);
    const proposal: MemoryProposal = {
      operationId: `weakness:${input.tenantId}:${topic}`,
      tenantId: input.tenantId,
      candidate,
      reason: statement,
      episodeRefs: [],
      expiresAt: null,
      createdAt: input.createdAt,
    };
    diagnoses.push({
      topic,
      missed,
      attempts: rows.length,
      feedback: `Which step in ${topic} did the missed item turn on?`,
      proposal,
    });
  }
  return diagnoses;
}
