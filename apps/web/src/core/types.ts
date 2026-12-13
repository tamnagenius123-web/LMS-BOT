import type { DraftPage, DraftPin } from "../live/study-drafts.js";
// Contract types for the v3 web app. Every shape an option reads or hands back is defined
// here once (AGENTS.md: 계약 타입은 한 곳에서만). Options import types from this file only.
import type { DemoReadback } from "../../../../packages/contracts/src/demo-readback.js";
import type { MaterialAnalysis, MaterialInput } from "../material.js";
// The two student read shapes stay defined by their own surfaces (LIVE-01B student-live.ts, BE07 student-connect.ts);
// core re-exports them so options and the live model import every contract from this file only. The connection
// section's handle (DP03.3) is defined next to the form it drives, in student-connect.ts, the same way.
import type { ConnectionHandle, ConnectionSubmission, StudentConnectionView } from "../student-connect.js";
import type { StudentCourse, StudentOverview } from "../student-live.js";
import type { InboxReadView, StudentInboxRead, StudentInboxRef } from "../student-inbox.js";
import type { NoticeClassification } from "../../../../packages/contracts/src/notice-classification.js";
import type { StudentLectureNoticeRow } from "../../../../packages/contracts/src/student-lecture-notices.js";

export type {
  ConnectionHandle, ConnectionSubmission, DemoReadback, MaterialAnalysis, MaterialInput, StudentConnectionView, StudentCourse, StudentOverview,
};

// ---------- routing, preferences ----------
export type OptionId = "a" | "b" | "c" | "d";
/** `settings` (DP03.2) hosts the account panel through ctx.ui.accountSlot. */
export type ViewId = "today" | "board" | "notes" | "calendar" | "courses" | "settings";
/** Review states a reviewer opens with ?state=; "live" is the normal story. */
export type ReviewState = "live" | "auth" | "empty" | "loading" | "error";
export type ThemePref = "system" | "light" | "dark";
export type MotionPref = "system" | "reduced";
export interface Route { view: ViewId; sub: string | null }

// ---------- shared vocabulary ----------
export type Swatch = "sky" | "lilac" | "peach" | "mint" | "lemon" | "rose";
export type CourseStatus =
  | "collected" | "awaiting-auth" | "verifying" | "collecting" | "failed" | "queued" | "awaiting-budget";
export type StatusTone = "ok" | "need" | "fail" | "run" | "queue";
/** Pipeline cell for 로그인 · 목록 · 본문 · 요약. */
export type StageMark = "done" | "wait" | "fail" | "run" | "none";
export type ItemKind = "휴강" | "마감" | "영상에서만" | "복습" | "공지";
export type SourceKind = "notice" | "video" | "assignment" | "textbook" | "material";
/** Provenance of a block or card (decisions 2026-11-29 19:59: user-authored added). */
export type Provenance = "original" | "derived" | "user-confirmed" | "user-authored";
export interface Span { start: number; end: number }

/** An original the judgement rests on. `highlight` indexes `body`. */
export interface Source {
  id: string;
  kind: SourceKind;
  courseId: string | null;
  title: string;
  /** e.g. "LMS 공지 · 12/01 09:10 · rev 2" */
  label: string;
  /** Short evidence chip: "공지 rev 2", "▶ 18:42", "교재 p.142". */
  chip: string;
  body: string;
  highlight: Span | null;
  timecode: string | null;
  /** Why this was judged from the body (shown under the excerpt). */
  note: string | null;
  /** Stored original, fetched only on explicit open; no body is inferred from its listing. */
  readRef?: StudentInboxRef;
  /** U91: the stored body is only an image or other embedded media, so nothing was judged from it. */
  unreadable?: "image" | "media";
}

/** Where a button takes the student. `connect` (DP03.3, live account needs only): opens the connection gate in place
 *  through ctx.ui.openConnect(button), never by way of the settings view. */
export type Target =
  | { kind: "view"; view: ViewId; sub?: string }
  | { kind: "handoff" }
  | { kind: "lms"; label: string }
  | { kind: "connect" };

// ---------- fixtures (synthetic story) ----------
export interface CourseFixture {
  id: string; name: string; swatch: Swatch; glyph: string;
  schedule: string; room: string;
  /** Status in the live story before any hand-off. */
  status: CourseStatus;
  stages: StageMark[];
  newCount: number;
  collectedAt: string;
  resumedAt: string | null;
  next: string; due: string; cost: string;
}
export interface InboxFixture {
  id: string; courseId: string; kind: ItemKind; time: string;
  title: string; summary: string; sourceId: string;
  why: string | null; dday: string | null;
  action: { label: string; target: Target } | null;
  /** Arrives only after the login hand-off resumes collection. */
  afterResume: boolean;
}
/** `retry`: the whole run stopped (every course failed); it is the top need, never an empty queue. Live: collecting
 *  is blocked, failed for some courses, or stored no timetable yet, or the connection could not be read.
 *  `account` (live only): connect, reconnect, log in to the school again, or start collecting from the student account.
 *  Live targets (DP03.3): an `account` need targets `{ kind: "connect" }` (the gate, in place); a `retry` need targets the
 *  settings view. Never the synthetic login hand-off sheet. */
export type NeedKey = "login" | "budget" | "draft" | "candidate" | "retry" | "account";
export interface NeedFixture {
  id: string; key: NeedKey; chip: string; title: string; meta: string;
  why: string; consequence: string; primary: string; target: Target; courseIds: string[];
}
export interface ClassFixture { courseId: string; title: string; start: number; end: number; note: string; resumedNote: string | null; cancelled: boolean; sourceId: string | null }
export interface DeadlineFixture { id: string; dday: string; title: string; courseId: string; when: string; note: string; staleNote: string | null; far: boolean }
export interface TodoFixture { id: string; text: string; courseId: string }
export type PlanFixture =
  | { kind: "group"; label: string }
  | { kind: "task"; id: string; name: string; courseId: string; start: number; span: number; progress: number; who: "me" | "agent"; deps: string[]; study?: true }
  | { kind: "milestone"; id: string; name: string; courseId: string; at: number; deps: string[]; lock: string };
export interface WeekEventFixture { id: string; day: number; courseId: string; title: string; start: number; end: number; kind: "class" | "study"; cancelled: boolean; sourceId: string | null }
/** `class` (live only): a timetable meeting known by weekday and period wording only; `text` never carries a clock time. */
export interface AllDayFixture { id: string; day: number; text: string; courseId: string; kind: "deadline" | "milestone" | "video" | "superseded" | "note" | "class"; note: string | null; sourceId: string | null }
export interface CandidateFixture { id: string; courseId: string; kind: ItemKind; title: string; why: string; sourceId: string; options: { label: string; day: number | null }[] }
/** `study`: this worker writes the study-note draft (V-13: renamed while StudyView.state is 'none'). */
export interface SubWorkerFixture { id: string; parent: string; name: string; detail: string; status: "wait" | "scheduled" | "done" | "review"; word: string; time: string; action: string | null; study?: true }
export interface ToolFixture { name: string; allowed: boolean; detail: string }
export interface ActivityFixture { time: string; text: string }

// ---------- board ----------
export type BoardItem =
  | { id: string; type: "card"; x: number; y: number; kind: string; courseId: string; title: string; body: string; sourceId: string | null; sourceLabel: string; timecode: string | null; from: string | null; by: "student" | "agent" }
  | { id: string; type: "sticky"; x: number; y: number; color: Swatch; rot: number; text: string; by: "student" | "agent" }
  | { id: string; type: "note"; x: number; y: number; noteId: string; title: string; lines: string[]; by: "student" | "agent" }
  | { id: string; type: "text"; x: number; y: number; text: string; by: "student" | "agent" };
export interface BoardFrame { id: string; x: number; y: number; w: number; h: number; title: string; sub: string; slots: [number, number][]; by: "student" | "agent" }
export interface BoardArrow { id: string; from: string; to: string; label: string; sourceId: string | null; by: "student" | "agent" }
export interface BoardDoc { id: string; title: string; subtitle: string; frames: BoardFrame[]; items: BoardItem[]; arrows: BoardArrow[] }
export type BoardOp =
  | { op: "move"; id: string; x: number; y: number }
  | { op: "add-item"; item: BoardItem }
  | { op: "add-frame"; frame: BoardFrame }
  | { op: "connect"; arrow: BoardArrow }
  | { op: "remove"; ids: string[] }
  | { op: "restore"; items: BoardItem[]; arrows: BoardArrow[]; frames: BoardFrame[] }
  | { op: "update-item"; id: string; text?: string; color?: Swatch; title?: string }
  | { op: "update-frame"; id: string; title?: string; w?: number; h?: number };

// ---------- notes ----------
export type BlockType =
  | "p" | "h1" | "h2" | "h3" | "todo" | "toggle" | "callout" | "quote" | "divider" | "math"
  | "clip" | "segment" | "textbook" | "ai" | "embed";
export interface Block {
  id: string; type: BlockType; text: string;
  checked?: boolean; open?: boolean; emphasis?: string;
  /** Evidence for clip / segment / textbook / ai blocks. */
  sourceIds?: string[];
  caption?: string;
  by: "student" | "agent";
  provenance: Provenance;
}
export interface NoteDoc { id: string; title: string; icon: string; courseId: string; week: number; kind: "강의 노트" | "복습" | "메모"; blocks: Block[]; version: number; savedAt: string }
export type NoteOp =
  | { op: "insert"; noteId: string; afterId: string | null; block: Block }
  | { op: "update"; noteId: string; blockId: string; patch: Partial<Omit<Block, "id">> }
  | { op: "remove"; noteId: string; blockId: string }
  | { op: "move"; noteId: string; blockId: string; index: number }
  | { op: "rename"; noteId: string; title: string };
export interface StudyUnit { title: string; question: string; body: string; quote: { timecode: string; text: string; sourceId: string; span: Span | null } | null; locator: string }
export interface StudyFixture { noteId: string; draftHash: string; drafted: string; units: StudyUnit[]; questions: { q: string; a: string }[]; integrity: string; initialRead: number[] }

// ---------- agent proposals ----------
export type ProposalKind = "board-arrange" | "board-quiz" | "note-summary" | "note-quiz" | "note-continue";
export interface ProposalStep {
  id: string; label: string; reason: string; sourceId: string | null;
  target: "board" | "notes";
  op: BoardOp | NoteOp;
  /** For a move: where the entity was before the agent touched it. */
  from: { x: number; y: number } | null;
  status: "pending" | "accepted" | "rejected";
}
export interface Proposal { id: string; turn: number; kind: ProposalKind; title: string; summary: string; steps: ProposalStep[]; created: string }
export interface ProposalRequest { kind: ProposalKind; noteId?: string; afterBlockId?: string | null }
/** One accepted agent turn. `stepIds`: the proposal steps this record accepted (undo reverts exactly these). */
export interface TurnRecord { turn: number; proposalId: string; label: string; time: string; inverses: { target: "board" | "notes"; op: BoardOp | NoteOp }[]; stepIds: string[]; undone: boolean }

export interface DemoFixtures {
  today: { iso: string; dateLabel: string; weekLabel: string; time: string; resumedTime: string; dayIndex: number; stale: string };
  run: { id: string; label: string; window: string; duration: string; cost: string; budget: string; task: string; handoffSince: string; waited: string; waitedAfter: string; expires: string };
  courses: CourseFixture[];
  sources: Source[];
  inbox: InboxFixture[];
  needs: NeedFixture[];
  classes: ClassFixture[];
  deadlines: DeadlineFixture[];
  todos: TodoFixture[];
  plan: { days: string[]; dows: string[]; todayIndex: number; range: string; rows: PlanFixture[] };
  week: { label: string; days: { dow: string; date: number }[]; events: WeekEventFixture[]; allDay: AllDayFixture[] };
  candidates: CandidateFixture[];
  subWorkers: SubWorkerFixture[];
  tools: ToolFixture[];
  activity: ActivityFixture[];
  /** held / heldFraction (DP04.5, #922): today's reserved (not yet settled) amount and its share of the cap; absent when
   *  there is no metered reading (never a made-up US$0). capLabel (BK04.1): whether the cap is the default or a configured
   *  one; capReached: the sentence that paid calls stopped at the cap today and when they reopen. stale (U75): the sentence
   *  that a re-read failed and these figures are the last ones read. */
  usage: { spent: string; limit: string; fraction: number; parts: { label: string; amount: string; fraction: number }[];
    held?: string; heldFraction?: number; capLabel?: string; capReached?: string; stale?: string };
  board: BoardDoc;
  notes: NoteDoc[];
  noteTree: { courseId: string; open: boolean; noteIds: string[] }[];
  study: StudyFixture;
  segments: { timecode: string; title: string; why: string; sourceId: string }[];
  /** Proposals that exist when the app opens (e.g. the AI block already waiting in a note). */
  initialProposals: ProposalRequest[];
  /** Deterministic agent output: what each proposal kind does. */
  agent: {
    arrange: { moves: { id: string; x: number; y: number; label: string; reason: string; sourceId: string | null }[]; frame: BoardFrame; arrows: BoardArrow[]; sticky: BoardItem };
    quiz: { cards: { title: string; body: string }[]; sourceId: string; sourceLabel: string; origin: { x: number; y: number }; gap: number };
    notes: Record<"note-summary" | "note-quiz" | "note-continue", { title: string; text: string; sourceIds: string[] }>;
  };
}

// ---------- persisted state ----------
export interface MaterialRecord { id: string; material: MaterialInput; created: number }
export interface AppState {
  review: ReviewState;
  handoff: "waiting" | "verifying" | "resumed";
  retrying: string[];
  inboxDone: Record<string, "seen" | "board" | "note">;
  todosDone: string[];
  candidates: Record<string, { day: number | null; label: string }>;
  plan: Record<string, { start: number; who: "me" | "agent" }>;
  study: { read: number[]; checked: number[]; confirmedHash: string | null };
  board: BoardDoc;
  notes: Record<string, NoteDoc>;
  proposals: Proposal[];
  turns: TurnRecord[];
  decided: string[];
  /** Agent suggestions the student passed on (option-local ids such as store.ts PASSED_GHOST_HINT); persisted as agent.passed. */
  passed: string[];
  nextTurn: number;
  materials: MaterialRecord[];
  marks: Record<string, string[]>;
  published: string[];
  unsaved: string[];
  prefs: { option: OptionId; theme: ThemePref; motion: MotionPref };
  /** The first-run onboarding record of this browser and mode (DP03.3); null = never started here. Never in the ViewModel. */
  onboarding: OnboardingRecord | null;
}

// ---------- onboarding (DP03.3: core-owned first run; docs/design/ui/v3/ONBOARDING.md) ----------
/** A region of an option's 'today' that core reveals, outlines and moves the stage's cells into at the landing.
 *
 *  DOM contract (options only tag elements that already exist; core owns everything else):
 *  - `[data-lms-region="<RegionName>"]` on the option's own 'today' elements. `nav` may be tagged twice (side nav and
 *    tab bar); core uses the visible one. The stage's own cells never carry this attribute (check.mjs reads it
 *    document-wide), and `#lms-onboarding` sits after `#app`.
 *  - `[data-lms-slot="example"]`: one empty element on the live 'today' (outside any node the option repaints with
 *    innerHTML). Core alone decides its content and whether it shows; it is emptied for good once the live phase
 *    leaves signed-out.
 *  - `[data-lms-example]`: every card or cell that draws example data carries a visible '예시' chip (`.lms-onb-ex`)
 *    inside it, and lives only inside `#lms-onboarding` or `[data-lms-slot="example"]`.
 *  - `html[data-lms-onb]`: present while the stage is up (core sets it before the option mounts, so it is already there
 *    when an option decides its morning drop; value "wait" while the live phase is still being read). Every option's
 *    `shouldDrop()` starts with `if (document.documentElement.dataset.lmsOnb) return false;`.
 *  - `#lms-onboarding[data-step="<OnboardingStep>"][data-mode="stage"|"gate"]`: the stage root (`gate` = the gate
 *    opened alone through ctx.ui.openConnect). Options never style or query inside it. */
export type RegionName = "hero" | "needs" | "strip" | "inbox" | "classes" | "deadlines" | "nav" | "agent";
/** 00 arrive · 01 body (제목 말고 본문) · 02 video (영상에서만 나온 말) · 03 board (너는 고르기만) · 04 gate · done (landed). */
export type OnboardingStep = "arrive" | "body" | "video" | "board" | "gate" | "done";
/** The example's throwaway date choice (02). Never written to the student's calendar or board. */
export type OnboardingPick = "this-week" | "next-week";
/** The browser's onboarding record (lms-bot.v1.onboarding · lms-bot.v1.live.onboarding). It never holds a connection
 *  outcome, a login id or a password: the connection state always comes from the live model. The guard
 *  (core/onboarding/flow.ts isOnboardingRecord) rejects any other field. */
export interface OnboardingRecord {
  v: 1;
  step: OnboardingStep;
  /** Landed (by any exit). True stops the stage from opening again; `step: "done"` always has it. */
  completed: boolean;
  /** Left before the three beats ended: 건너뛰기, Esc, or 바로 학교 계정 연결. */
  skipped: boolean;
  /** connect: the form was submitted in this browser's gate (whatever the outcome). later: 나중에 (or a landing without
   *  a submit). returning: an already-connected student, never shown. */
  exit: "connect" | "later" | "returning" | null;
  /** Choices inside the example only. */
  example: { pick: OnboardingPick | null; boarded: boolean };
  /** Whether the landing still offers the three-region tour. */
  tour: "pending" | "done";
  updatedAt: number;
}

// ---------- view model ----------
/** `collectedAt` and `cost` are measured figures: '' and '$—' for a course this run did not finish (waiting, queued,
 *  collecting, or failed outside the live story), never the fixture's numbers next to 인증 대기 · 실패 · 대기. */
/** One timetable meeting: `day` 0–6 is 월–일, `period` is the source's own period wording (never parsed). `start`/`end`
 *  ("HH:MM") come only from the published period table the overview names (U29.2); both null otherwise. */
export interface CourseMeeting { day: number; dow: string; period: string; room: string | null; start: string | null; end: string | null }
export interface CourseView extends Omit<CourseFixture, "status" | "stages" | "newCount"> {
  status: CourseStatus; statusWord: string; tone: StatusTone;
  /** null = 모름 (not collected this run); never 0 for an unread course. */
  newCount: number | null;
  firstCollection?: boolean;
  stages: StageMark[];
  caption: string;
  /** The course's own reason, ready to print under its status word: the caption without the status word and without
   *  '새 항목 모름' (DP03.2 r2; options print this instead of cutting the caption). Live: a stored round's fault sentence,
   *  '이전 수집 결과' for a retained round, or why there is no result ('이번 수집 결과에 없어요', '수집이 막혔어요', …);
   *  '' when the status word says it all. Preview: '' (the caption is the story's own line). */
  detail: string;
  /** Live: the overview's structured meetings ([] when it has none). Preview: [] (the story uses
   *  classes and week events). */
  meetings: CourseMeeting[];
}
export interface InboxItemView extends Omit<InboxFixture, "afterResume"> {
  source: Source; fresh: boolean; stale: boolean;
  classification?: NoticeClassification | null;
  lectureComparison?: StudentLectureNoticeRow;
  /** U57: the school no longer lists this item; the row opens its last stored revision. */
  removed?: true;
  /** DP04.5 (#962): the exact stored timestamp behind `time` (which is KST wording), kept as evidence; absent when the
   *  source carried none. */
  timeISO?: string;
}
export interface NeedView extends NeedFixture { rank: number; wait: string | null }
/** How many things wait for the student, ready to print (DP03.2 r2). Options print this, never `needs.length`:
 *  a bare length reads as a measured 0 while the queue is still being checked, and in live the queue lists only account
 *  actions (connect, log in, collect), while needs that would come from notices (deadlines, drafts, date candidates)
 *  have no source yet. */
export interface NeedsCount {
  /** needs.length once the queue is known; null while availability.needs is 'loading'. */
  n: number | null;
  /** true when the queue covers every kind of need (preview). Live: false — a live 0 is not "nothing waits". */
  complete: boolean;
  /** For a count slot (badge, pill): digits when counted ('1'); '확인 중' while loading; '—' for a live 0. Never a bare
   *  '0' unless `clear`. */
  badge: string;
  /** One phrase for a header or an empty queue: '필요해요 2' · '필요해요 확인 중' · '필요해요 없음' (only when `clear`) ·
   *  '계정 할 일 없음 · 나머지는 모름' (live 0). */
  phrase: string;
  /** true only when nothing is known to wait (preview with an empty queue): the one case an option may show a cleared,
   *  green or hidden needs pill. */
  clear: boolean;
}
export interface ClassView { courseId: string; title: string; start: number; end: number; note: string; state: "normal" | "cancelled" | "unknown"; sourceId: string | null }
export interface DeadlineView extends DeadlineFixture { stale: boolean }
export interface TodoView extends TodoFixture { done: boolean }
export type PlanRowView =
  | { kind: "group"; label: string }
  | { kind: "task"; id: string; name: string; courseId: string; start: number; span: number; progress: number; who: "me" | "agent"; deps: string[] }
  | { kind: "milestone"; id: string; name: string; courseId: string; at: number; deps: string[]; lock: string };
export interface WeekEventView extends WeekEventFixture { state: "class" | "cancelled" | "unknown" | "study" }
export interface CandidateView extends CandidateFixture { confirmed: { day: number | null; label: string } | null; nodate: boolean }
export interface HandoffView {
  phase: "waiting" | "verifying" | "resumed" | "none";
  scope: "course" | "all";
  courseIds: string[];
  since: string; wait: string; expires: string; consequence: string; trail: string;
  /** Never a credential: the hand-off only explains and points at the school page. */
  steps: { label: string; state: "done" | "on" | "todo" }[];
}
/** The school (LMS) session as this run shows it, derived by core so no option claims '유효' on its own:
 *  valid only after a fresh collection; expired while the login hand-off waits; checking while it is verified or
 *  a run is still collecting; unknown when the school server did not answer. Options word it in their own copy.
 *  Live (live-model.ts): valid for a verified school login whose overview is ready or awaiting_collection; expired
 *  while a stored round waits for the school login. */
export type SessionState = "valid" | "expired" | "checking" | "unknown";
/** `reason`: the server's own words (verbatim, may be English) when the session state comes from a server answer
 *  that said why; null otherwise. Show it as secondary detail, never as the status word. */
export interface SessionView { state: SessionState; word: string; reason: string | null }
export interface RunView {
  /** `window`, `duration` and `cost` are the finished run's figures only in the live and empty stories;
   *  a run that is collecting, stopped at login or failed shows its start only and '—' / '$—'. */
  id: string; label: string; window: string; duration: string; cost: string; budget: string; task: string;
  phase: "partial" | "complete" | "stopped" | "collecting" | "failed";
  verdict: string;
  counts: Record<CourseStatus, number>;
  collected: number; total: number; ratio: string;
  /** The measured round behind `ratio`, `counts` and the course words (DP03.2 r2; options read this instead of parsing
   *  `ratio`). Preview: the story's run, always measured, never retained. Live: the stored round the connection view
   *  carries (collection.result, read only for a verified school login) over at least one timetable course; null
   *  without one, and `ratio` is then '모름' ('—' with no course). `retained`: the previous round, kept after a newer
   *  attempt failed — `ratio` reads '이전 n/t' and the course details '이전 수집 결과'. Live `phase` 'complete' (and the
   *  words 수집 완료) means every timetable course was collected in that round; a round over part of the timetable is
   *  'partial', and one over none of it is not this timetable's measure (round null, verdict 결과 모름; 확인 중 while the
   *  overview is unread, because which courses the timetable has is not known yet). */
  round: { retained: boolean } | null;
  stale: boolean; staleAt: string | null;
  unknown: CourseView[];
  summary: string;
  handoff: HandoffView;
  /** `word`: 유효 · 로그인 필요 · 확인 중 · 모름. */
  session: SessionView;
}
export type PendingMark = { proposalId: string; stepId: string } | null;
/** `movedFrom`: where a pending agent move picked the item up (draw the ghost path from here). */
export type BoardItemView = BoardItem & { pending: PendingMark; movedFrom: { x: number; y: number } | null };
export type BoardFrameView = BoardFrame & { pending: PendingMark };
export type BoardArrowView = BoardArrow & { pending: PendingMark };
export interface BoardView {
  id: string; title: string; subtitle: string;
  frames: BoardFrameView[]; items: BoardItemView[]; arrows: BoardArrowView[];
  /** Collected items a student can drag in; `placed` when already on the board. */
  tray: { item: InboxItemView; placed: boolean; sentFromToday: boolean }[];
}
export type BlockView = Block & { pending: PendingMark };
export interface NotePageView extends Omit<NoteDoc, "blocks"> { blocks: BlockView[]; course: CourseView; sourceCount: number }
/** V-13. `none`: no draft exists for this run (preview: the study course was not collected this run — auth before the
 *  hand-off resumes, loading, error; live: always), so draw an empty state and never a confirmable draft.
 *  `draft`: a draft the student can read and confirm. `confirmed`: the student confirmed this draft hash. */
export type StudyState = "none" | "draft" | "confirmed";
export interface StudyView extends StudyFixture { read: number[]; checked: number[]; confirmed: boolean; percent: number; label: string; state: StudyState }
export interface ProposalView extends Proposal { pending: number; accepted: number }
export interface MaterialView extends MaterialRecord { analysis: MaterialAnalysis; read: string[]; published: boolean; unsaved: boolean }
/** The six mascot stickers (docs/design/ui/v3/mascot/README.md). */
export type MascotPose = "idle-wave" | "reading" | "waiting-you" | "done" | "oops" | "sleepy";
/** One image per pose (256px WebP data URLs in the build). */
export type MascotArt = Record<MascotPose, string>;
/** The mascot only accompanies a status chip: `word` is that chip's text (작업 중 · 나를 기다림 · 완료 · 부분 완료 · 오류)
 *  and must be rendered as visible text; the image itself is decorative. */
export interface MascotView { pose: MascotPose; src: string; word: string }

// ---------- data source (DP03.2) ----------
/** preview: the synthetic story (?mode=preview, file:). live: the normal URL over the student's real data. */
export type DataSource = "preview" | "live";
/** The normal URL's account phase, mapped in one place (live-model.ts livePhase) from the connection view and the
 *  overview's 401. The live model and the onboarding flow both read it; options never derive it. */
export type LivePhase = "checking" | "signed-out" | "rejected" | "needs-user" | "reauth" | "unverified" | "server-unavailable" | "verified";
/** What the normal URL can show right after a verified connection (live-model.ts LIVE_CAPABILITIES, which agrees with
 *  the availability flags). The gate's and the landing's '지금 바로 보이는 것' and '준비 중' come from it. */
export interface LiveCapabilities { timetable: boolean; notices: boolean; deadlines: boolean }
/** ViewModel areas whose data can be missing on the normal URL. */
export type Area = "inbox" | "needs" | "run" | "courses" | "classes" | "deadlines" | "calendar" | "board" | "notes" | "study" | "usage" | "agent";
/** ok: real data to draw · empty: the real source answered with nothing · loading: still reading ·
 *  unavailable: no real source yet. `reason` is Korean UI copy naming what is missing ('' when ok and nothing to add).
 *  Preview sets every area ok with reason ''. */
export interface Availability { state: "ok" | "empty" | "loading" | "unavailable"; reason: string }
/** The live connection read: the server's view, 'unavailable' when it could not be read, null while loading. */
export type LiveConnection = StudentConnectionView | "unavailable" | null;
/** What the normal URL knows right now. overview null = still loading (or cleared by an account change). */
export interface LiveSnapshot {
  overview: StudentOverview | null;
  connection: LiveConnection;
  inbox?: StudentInboxRead | null;
  inboxEpoch?: number;
  appliedCalendar?: import("../live/applied-calendar.js").CalendarPage;
  studyDrafts?: DraftPage;
  usage?: import("../live/usage.js").UsageRead;
  courseDates?: import("../live/course-dates.js").CourseDates;
  /** "unavailable": the proposal record was requested and could not be read (DP04.5); absent: not read (yet). */
  proposalProgress?: import("../live/proposal-progress.js").ProposalProgress | "unavailable";
  /** DP04.5: the browser is offline; every stored read above is kept (live/source.ts). */
  offline?: true;
}
/** The live data source boot() reads in live mode (apps/web/src/live/source.ts makes it). */
export interface LiveSource {
  pageStudy?(cursor?: string): Promise<void>;
  /** "session_expired": the app session ended before the confirm; the drafts are kept (DP04.27). */
  confirmStudy?(draft: DraftPin): Promise<boolean | "session_expired">;
  snapshot(): LiveSnapshot;
  calendarPage?(mode: "first" | "refresh" | "next" | "comparisons"): void;
  /** DP04.34: the student's confirm, dismiss or undo on a proposed calendar event (stored by the gateway). */
  calendarDecide?(eventKey: string, action: import("../live/applied-calendar.js").CalendarDecisionAction, date?: string): void;
  /** Called after every snapshot change; returns the unsubscribe. */
  subscribe(listener: () => void): () => void;
  /** U110 (live/source.ts): whether what was read at an inbox epoch still speaks for this account; core's 원문 보기 asks. */
  continuity?(epoch: number): "same" | "held" | "changed";
  /** The persistent account panel (student-live's surfaces) that ctx.ui.accountSlot moves into an option. */
  readonly accountHost: HTMLElement;
  /** The connection section's handle (DP03.3 gate), attached once student-live has mounted; null until then. */
  readonly connection: ConnectionHandle | null;
  /** Reads everything again — the connection, the section's own state and the timetable — with the requests the account
   *  panel's own 다시 확인 buttons send (no new endpoint). The snapshot clears first, so nothing stale is shown while the
   *  answers come. DP03.3 repair R15: the onboarding gate calls it when 04 opens. */
  refresh(): void;
  /** DP04.17: a visible 다시 확인 — reads every source read again without clearing first, so what was read stays until
   *  its answer replaces it and only what failed changes. */
  retry?(): void;
  loadMoreInbox?(kind?: "comparisons"): Promise<void>;
  refreshLectureComparisons?(): Promise<void>;
}

export interface ViewModel {
  /** Evidence read for the current account, cleared with its overview. */
  appliedCalendar?: import("../live/applied-calendar.js").CalendarPage;
  courseDates?: import("../live/course-dates.js").CourseDates;
  /** Where every value below came from. Live values come only from the student's real sources or local edits. */
  source: DataSource;
  /** Per-area honesty flags: draw an empty or unavailable state with `reason` instead of the area's normal UI. */
  availability: Record<Area, Availability>;
  review: ReviewState;
  /** Preview: everything except user materials is synthetic demo data. Live: names the real source, never 합성. */
  demoLabel: string;
  loading: boolean;
  clock: { iso: string; dateLabel: string; weekLabel: string; time: string; stamp: string; dayIndex: number };
  run: RunView;
  courses: CourseView[];
  /** DP04.29: the academic term the server says the timetable is for (live, ready overview only). Never derived from
   *  dates in the browser; absent while nothing is collected and in preview. */
  term?: import("../student-live.js").AcademicTerm;
  /** Live (U29.2): where the class clock times came from ("u-Saint 시간표 기준 · 2026-12-13"), printed wherever a time
   *  appears; absent when no meeting has a clock time. */
  periodCitation?: string;
  needs: NeedView[];
  /** Print this instead of needs.length (see NeedsCount). */
  needsCount: NeedsCount;
  inbox: InboxItemView[];
  inboxTotal: number;
  inboxRead?: InboxReadView;
  classes: ClassView[];
  deadlines: DeadlineView[];
  todos: TodoView[];
  /** agentRead (DP04.5, DP04.3 #945): whether agentCount comes from a read proposal record — "unread" (not read yet, or
   *  not readable before a verified account) and "failed" both mean agentCount 0 is not a measured zero. */
  plan: { days: string[]; dows: string[]; todayIndex: number; range: string; rows: PlanRowView[]; agentCount: number;
    agentRead: "read" | "unread" | "failed" };
  week: { label: string; days: { dow: string; date: number; today: boolean }[]; events: WeekEventView[]; allDay: AllDayFixture[] };
  candidates: CandidateView[];
  fleet: { subWorkers: SubWorkerFixture[] };
  tools: ToolFixture[];
  activity: { time: string; text: string; turn: number | null; undone: boolean }[];
  usage: DemoFixtures["usage"];
  segments: DemoFixtures["segments"];
  board: BoardView;
  notes: { tree: { course: CourseView; open: boolean; notes: { id: string; title: string; kind: NoteDoc["kind"]; progress: string | null }[] }[]; pages: Record<string, NotePageView>; defaultId: string };
  study: StudyView;
  proposals: ProposalView[];
  /** The latest agent turn that can still be undone. */
  undo: TurnRecord | null;
  sources: Record<string, Source>;
  materials: MaterialView[];
  readback: DemoReadback | null;
  prefs: AppState["prefs"];
  /** Agent suggestions the student passed on (durable; see Actions.agent.pass). */
  passed: string[];
  /** Pose derived by core from the run, the hand-off and the needs queue (model.ts mascotPose; live: live-model.ts). */
  mascot: MascotView;
}

// ---------- context handed to an option ----------
export type Scope =
  | "run" | "inbox" | "board" | "notes" | "calendar" | "plan" | "todos" | "study" | "materials" | "agent" | "prefs" | "review" | "onboarding"
  /** U74: the minute tick; only the clock-dependent parts changed (stamp, next class, now-line, passed dates). */
  | "clock";
export interface Change { scopes: Scope[]; source: "action" | "sync" | "effect" }
export type SourceRef = { sourceId: string; span?: Span; inboxEvidence?: string } | { materialId: string; start?: number; end?: number };

export interface Actions {
  inbox: {
    markSeen(id: string): void;
    /** Places a card on the board (first free slot); returns the new card id or null when already placed. */
    sendToBoard(id: string): string | null;
    /** Appends a clip block to the course's lecture note; returns the note id. */
    sendToNote(id: string): string | null;
    restore(id: string): void;
  };
  run: {
    /** Student says the school login is done; core verifies independently, then resumes.
     *  Live: no hand-off exists, so it opens the settings view and says so (never a faked resume). */
    confirmLogin(): void;
    /** Live: there is no per-course retry yet; it opens the settings view and says so. */
    retry(courseId: string): void;
  };
  todos: { setDone(id: string, done: boolean): void; reset(): void };
  calendar: { confirm(candidateId: string, day: number | null, label: string): void; unconfirm(candidateId: string): void };
  plan: { move(id: string, start: number): void; acceptAgent(): string[]; restoreAgent(ids: string[]): void; reset(): void };
  /** `confirm` refuses (false) while StudyView.state is 'none' or the hash is not the draft's. */
  study: { toggleRead(index: number): void; toggleCheck(index: number): void; confirm(draftHash: string): boolean };
  board: {
    /** Applies a student op; returns its inverse for the option's own undo stack. */
    apply(op: BoardOp): BoardOp | null;
    reset(): void;
  };
  notes: { apply(op: NoteOp): NoteOp | null; reset(noteId: string): void };
  agent: {
    /** Live: the agent is not connected yet, so it announces that and returns null (never a scripted proposal). */
    propose(request: ProposalRequest): Proposal | null;
    accept(proposalId: string, stepId?: string): void;
    reject(proposalId: string, stepId?: string): void;
    undo(turn: number): boolean;
    /** Records that the student passed on an option-local suggestion (idempotent, persisted, synced across tabs). */
    pass(id: string): void;
  };
  materials: {
    openAdd(): void;
    open(id: string): void;
    /** Trims course/title, falls back to the body's first non-blank line for a blank title, validates with analyzeMaterial
     *  (throws its Korean message; a blank body throws "원문을 붙여넣어 주세요.") and stores the record. */
    add(input: MaterialInput): { id: string; saved: boolean };
    setRead(id: string, unitId: string, read: boolean): void;
    publish(id: string): void;
    remove(id: string): void;
  };
  openSource(ref: SourceRef): void;
  prefs: { setOption(id: OptionId): void; setTheme(theme: ThemePref): void; setMotion(motion: MotionPref): void };
  setReview(state: ReviewState): void;
  /** DP03.3. `replay`: plays the first-run stage again from 00 (settings '처음 안내 다시 보기', ⌘K, the example slot); a
   *  completed record stays completed. `tour`: offers the landing's three-region tour again (only after a landing).
   *  Both commit the record under the 'onboarding' scope; core's stage reacts to that action change. */
  onboarding: { replay(): void; tour(): void };
}

export interface AppContext {
  /** Current view model; rebuilt after every change. */
  readonly model: ViewModel;
  subscribe(listener: (model: ViewModel, change: Change) => void): () => void;
  readonly route: Route;
  go(view: ViewId, sub?: string | null): void;
  onRoute(listener: (route: Route) => void): () => void;
  actions: Actions;
  ui: {
    announce(message: string): void;
    renderStudyDrafts?(host: HTMLElement): boolean;
    /** DP04.17: live only — a view's own 다시 확인 for a read that failed (LiveSource.retry); absent in preview. */
    retryReads?(): void;
    /** SK06.1: live only. Renders the cold-start next-study list into `host` and returns its disposer; false in preview. */
    renderNextStudy?(host: HTMLElement): false | (() => void);
    /** Renders the build-time DemoReadback (수집 시연) into a host element. */
    renderReadback(host: HTMLElement): void;
    /** Resolved theme after system preference. */
    theme(): "light" | "dark";
    reducedMotion(): boolean;
    /** Opens main's 연결 (Connections) dialog. On close focus returns to `returnFocus` when given, else to the control
     *  focused at the call. Pass `returnFocus` when that control is gone by then (a ⌘K row that closes its palette).
     *  Live: there is no synthetic dialog; it goes to the settings view, where the real account panel lives. */
    openConnections(returnFocus?: HTMLElement): void;
    /** DP03.3: opens the connection gate on its own (1440: a panel dropping from the top; 390: a bottom sheet;
     *  core/onboarding/gate-sheet.ts), with the real #live-connection section inside (borrowed, given back on close);
     *  focus returns to `returnFocus` (else the control focused at the call) on close. Preview: the same sheet holds the
     *  preview's honest not-connected notice instead of a form. A `connect` target calls it. */
    openConnect(returnFocus?: HTMLElement): void;
    /** Moves the one account panel into `el` (a DOM move, never a re-mount) and returns the function that parks it
     *  back, hidden, outside the option host. Only the latest slot holds the panel: an older slot's park function
     *  becomes a no-op. Core also parks it before an option switch and whenever its slot leaves the document.
     *  Live: the student's real account surfaces (connection, timetable, course notes, memory, recording).
     *  Preview: an honest note that the preview is not connected to a real account, with a button that opens the
     *  synthetic Connections dialog. Hook: the panel is `.lms-account` (data-source="preview"|"live"). */
    accountSlot(el: HTMLElement): () => void;
  };
}

export interface OptionUI {
  id: OptionId;
  name: string;
  /** Option stylesheet text; core injects it only while this option is mounted. */
  css: string;
  /** The option has its own 연결 entry that calls ctx.ui.openConnections(). While it is mounted core sets
   *  html[data-connections="docked"] and the floating '연결' button is hidden; without it the button stays. */
  connectionsEntry?: true;
  mount(root: HTMLElement, ctx: AppContext): void;
  unmount(): void;
}
