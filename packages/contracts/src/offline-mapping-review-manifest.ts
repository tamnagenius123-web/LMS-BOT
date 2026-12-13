import type { AdmissionReview, FutureTaskTypeManifest } from "./task-type-admission.js";

// U48.3: the future task type for the offline-mapping review's suspected-typo stage (ROUND5_DELTA section 1.3, TX01).
// Neither registered type fits: T-02 transcription permits only registered deterministic and speech stages at Low
// effort, and T-04 study-page is a different task whose MR05 receipts it would misfile. This manifest is a candidate
// for admitTaskType only. Admission is a separate read-only record: it does not extend REGISTERED_TASK_TYPES or the
// catalog and grants no execution, payment or gateway authority by itself. The binding is U48.4.
//
// Names follow U48.2 (packages/contracts/src/offline-mapping.ts): TextbookTypoPort.propose, TextbookTypoRequest/Reply,
// acceptTextbookTypos, MappingResult.textbookTypos (TextbookTypo) and MappingRunData.typoReview (#1499). 'budget-wait' is
// not in TypoReviewState yet: the U48.4 binding, the only producer of that state, adds it.
export const OFFLINE_MAPPING_REVIEW_MANIFEST: FutureTaskTypeManifest = {
  schemaVersion: 1,
  manifestVersion: "1.0.0",
  taskType: "offline-mapping-review",
  // The type's inputs are the run's: align produces the mapping that the later stages read (review finding 1).
  inputs: [
    "the committed transcript revision of an attributed recording (course and meeting, U40)",
    "the course's committed material revisions with their U46 anchors",
  ],
  evidencePrerequisites: [
    "the recording is attributed to a course and meeting before mapping (U40)",
    "the course has collected material with U46 anchors; without any the attempt is recorded as no-material (U48.1) and no stage after align runs",
    "the student's own active SSU gateway key (BK11) before the reasoning stage is sent",
  ],
  stages: [
    { stageId: "align", description: "Map transcript spans to material anchors with candidates and the U46.2 section (mapTranscriptToAnchors, bigram-containment/v1); never force-matches",
      execution: "deterministic", dependsOn: [] },
    { stageId: "stt-corrections", description: "Propose one-edit STT corrections from the accepted anchor's text (MappingResult.sttCorrections), in the same deterministic pass as align",
      execution: "deterministic", dependsOn: ["align"] },
    { stageId: "textbook-typo", description: "Send each mapped span whose primary anchor has a block (TextbookTypoRequest: lecturerSpeech, anchorId, materialText, page) to TextbookTypoPort.propose; with no such span the port is not called",
      execution: "reasoning", dependsOn: ["align"] },
    { stageId: "typo-accept", description: "acceptTextbookTypos: keep a proposal only for its span's own primary anchor, with a nonempty quote found verbatim in that block and a nonempty, different suggestion; drop duplicates; attach blockIndex and page",
      execution: "deterministic", dependsOn: ["textbook-typo"] },
    { stageId: "readback", description: "Publish the mapping run through publishRevision with typoReview set (part of its content hash) and read it back",
      execution: "deterministic", dependsOn: ["stt-corrections", "typo-accept"] },
  ],
  pluginConnections: [
    "offline-mapping plugin on the study worker (read-source, write-internal)",
    "TextbookTypoPort (U48.2), bound to the student's own key in U48.4",
    "the Secret DO's student payer binding and paid counter (BK04, BK11)",
  ],
  effortProfile: "Medium",
  permittedExecutors: [
    "offline-mapping plugin (deterministic stages)",
    "textbook-typo reasoning executor on the student's own SSU gateway key",
  ],
  humanGates: [
    "proposals (suspected typos, STT corrections) are shown in 매핑 검토 as proposals, labelled 자료에 적용하지 않음 and kept apart from the lecturer's speech and the material text (F4-R13); the student judges them",
    "a proposal is never applied: the material and the transcript are never rewritten",
    "the reasoning stage runs only when the student has connected their own gateway key",
  ],
  // Both rules are enforced where the stage is bound (U48.4), not by this manifest (review finding 2).
  retrySemantics: {
    retry: "Enforced by the U48.4 binding: the reasoning stage is sent at most once per mapping artifact. A thrown provider fault is recorded as typoReview 'failed', the mapping is still published without typos, and that request is not re-sent. A budget wait sends nothing, is recorded as 'budget-wait' and may be sent on a later Korean day. A new transcript or material revision is a new run",
    idempotency: "Enforced by the U48.4 binding: before asking, it reads back an existing mapping artifact for the same transcript revision and material set and does not re-ask; publishRevision's content hash (which includes typoReview) commits nothing new for an identical result",
  },
  // The four attributions stay separate (F4-R7, F4-R13; review finding 5).
  outputContracts: [
    "MappingResult.lecturerSpeech: the transcript span's text, verbatim",
    "MappingResult.materialText: the primary anchor's own material text",
    "MappingResult.textbookTypos: TextbookTypo { quote, suggested, anchorId, blockIndex, page } whose quote occurs verbatim in the cited material block and page",
    "MappingResult.sttCorrections: CorrectionProposal { heard, suggested, anchorId }, kept separate from typos",
    "MappingRunData.typoReview: 'checked' (also when no span was mapped) | 'no-student-key' | 'not-enabled' (no port bound; legacy runs read so) | 'failed', plus 'budget-wait' (held back by the BK04 daily cap; nothing sent; retried on a later day), which the U48.4 binding adds to TypoReviewState and the wire enum",
  ],
  observableCompletion: [
    "the published mapping run reads back with typoReview set",
    "every published typo's quote is found verbatim in its cited block",
    "each dispatched typo request has a settled or unknown receipt on the paid counter, never a silent zero",
  ],
  actionGatewayInteraction: "No external action: nothing is sent to the school, the LMS or any third party, and nothing is written to material or transcript; the run is an internal artifact (write-internal) and proposals wait for the student in 매핑 검토",
  bk04Interaction: "The textbook-typo stage is metered through the paid counter on the student's own key (BYOK only, BK11); the BK04 daily cap applies unchanged, a budget wait sends nothing, and deterministic stages make no paid call",
  executionAuthority: { kind: "no-external-action" },
};

// The independent review recorded verbatim in the U48.3 PR (#1506): the BA12 lane session approved the manifest at
// head e64b3216 at this time. A change to the manifest content needs a new review.
export const OFFLINE_MAPPING_REVIEW_REVIEW: AdmissionReview = {
  submittedBy: "claude/DP04.7-lane-session",
  reviewerId: "claude/BA12-lane-session",
  reviewedAt: "2026-12-13T20:36:17Z",
};
