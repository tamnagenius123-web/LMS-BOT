// U81: every paid action the web starts re-reads today's usage. The usage figure is USER_SECRET's paid counter; only five
// RPCs on it reserve or settle (generateStudentProposal, generateAssignmentDraft, generateNotebookAnswer, domainGenerate,
// domainTranscribe), and the domain pair only carries the DOMAIN_PAID_ACTIONS (contracts/domain-paid.ts domainTasks).
// This pins every gateway file that starts one of them to its HTTP route and to the web callers of that route, and
// fails when a route gains a paid call without a caller that re-reads usage when it answers.
import assert from "node:assert/strict";
import { readdir, readFile } from "node:fs/promises";
import test from "node:test";
import { domainTasks } from "../packages/contracts/src/domain-paid.js";

const GATEWAY = new URL("../workers/gateway/src/", import.meta.url), WEB = new URL("../apps/web/src/", import.meta.url);
const PAID_RPC = /\.(generateStudentProposal|generateAssignmentDraft|generateNotebookAnswer|domainGenerate|domainTranscribe)\(|domainPaidGateway\(/;
/** The re-read hooks live/boot.ts listens to (U75): the paid event, and the proposal paths' own finished event. */
const REREAD = /paidActionFinished\(|"student-proposal-finished"/;

/** Gateway route files that start a paid call → the route and the web files that call it. */
const PAID_ROUTES: Record<string, { route: string; callers: string[] }> = {
  "student-agent-proposals.ts": { route: "POST /api/student/agent/proposals", callers: ["course-notes.ts", "board-quiz.ts"] },
  "student-assignment-drafts.ts": { route: "POST /api/student/assignment-drafts (+/refine)", callers: ["live/assignment-draft.ts"] },
  "student-notebooks.ts": { route: "POST /api/student/notebooks action ask", callers: ["memory/course-search.ts"] },
  "student-recording-speech.ts": { route: "POST /api/student/recordings/transcribe", callers: ["voice/recording-files.ts", "voice/recording-live.ts"] },
};
/** The service-binding plumbing the workers reach the domain pair through: not HTTP routes. */
const PLUMBING = ["domain-paid.ts", "domain-paid-entrypoint.ts"];
/** Each domain action → the HTTP request that starts it, and how the web re-reads usage after it. The background spend
 *  (waitUntil after the answer) is the gap U81 states: the day change and the next paid action's re-read cover it. */
const DOMAIN_ACTIONS: Record<string, string> = {
  "notice-digest.classify": "POST /api/student/collect and /api/student/inbox, in the background after the answer",
  "study-page-builder.build": "POST /api/student/collect before the answer; its answer re-reads (account 'changed' → load)",
  "media-transcribe.transcribe": "POST /api/student/recordings/transcribe; and the lecture pipeline after collect, in the background",
};

test("every gateway file that starts a paid call is a pinned route or the domain plumbing", async () => {
  const files = (await readdir(GATEWAY)).filter(f => f.endsWith(".ts"));
  const paying: string[] = [];
  for (const f of files) if (PAID_RPC.test(await readFile(new URL(f, GATEWAY), "utf8"))) paying.push(f);
  assert.deepEqual(paying.sort(), [...Object.keys(PAID_ROUTES), ...PLUMBING].sort(),
    "a new paid route needs a PAID_ROUTES row naming its web callers, each re-reading usage when it answers");
});

test("the domain paid actions are the pinned ones", () => {
  assert.deepEqual(Object.keys(domainTasks).sort(), Object.keys(DOMAIN_ACTIONS).sort());
});

test("every web caller of a paid route re-reads usage when its call answers", async () => {
  for (const [file, { route, callers }] of Object.entries(PAID_ROUTES)) {
    for (const caller of callers) {
      const source = await readFile(new URL(caller, WEB), "utf8");
      assert.match(source, REREAD, `${caller} calls ${route} (${file}) but never re-reads usage`);
    }
  }
});
