// Pure view-model builder: fixtures + persisted state + analysed user materials + DemoReadback → ViewModel.
// Review states (?state=auth|empty|loading|error) are derived here, so options never fake a state.
import { analyzeMaterial } from "../material.js";
import { workspacePreview } from "../live/workspace.js";
import { applyBoardOp, applyNoteOp } from "./actions.js";
import type {
  AppState, Area, Availability, BlockView, BoardDoc, BoardView, CourseFixture, CourseStatus, CourseView, DataSource, DemoFixtures, DemoReadback,
  InboxItemView, MascotArt, MascotPose, MaterialAnalysis, MaterialRecord, MaterialView, NeedKey, NeedView, NoteDoc, NotePageView, PendingMark,
  NeedsCount, RunView, SessionState, Source, StageMark, StatusTone, StudyState, SubWorkerFixture, ViewModel,
} from "./types.js";

/** Every ViewModel area that carries an availability flag (DP03.2). */
export const AREAS: readonly Area[] = ["inbox", "needs", "run", "courses", "classes", "deadlines", "calendar", "board", "notes", "study", "usage", "agent"];
/** The preview story has data for every area. */
export function allAvailable(): Record<Area, Availability> {
  return Object.fromEntries(AREAS.map(a => [a, { state: "ok", reason: "" }])) as Record<Area, Availability>;
}

export const STATUS_LABEL: Record<CourseStatus, { word: string; tone: StatusTone }> = {
  collected: { word: "수집됨", tone: "ok" },
  "awaiting-auth": { word: "인증 대기", tone: "need" },
  verifying: { word: "확인 중", tone: "run" },
  collecting: { word: "수집 중", tone: "run" },
  failed: { word: "실패", tone: "fail" },
  queued: { word: "대기", tone: "queue" },
  "awaiting-budget": { word: "한도 대기", tone: "queue" },
};
const STAGES: Record<CourseStatus, StageMark[]> = {
  collected: ["done", "done", "done", "done"],
  "awaiting-auth": ["wait", "none", "none", "none"],
  verifying: ["run", "none", "none", "none"],
  collecting: ["done", "done", "run", "none"],
  failed: ["done", "fail", "none", "none"],
  queued: ["none", "none", "none", "none"],
  "awaiting-budget": ["done", "done", "wait", "none"],
};
const STALE_ITEMS = ["i1", "i2", "i5"];

/** Status of each course for the review state and the hand-off phase. */
export function courseStatus(c: CourseFixture, s: Pick<AppState, "review" | "handoff" | "retrying">): CourseStatus {
  if (s.retrying.includes(c.id)) return "collecting";
  switch (s.review) {
    case "empty": return "collected";
    case "error": return "failed";
    case "loading": return c.id === "da" || c.id === "ta" ? "collecting" : "queued";
    case "auth":
      if (s.handoff === "verifying") return "verifying";
      if (s.handoff === "resumed") return c.status === "failed" ? "failed" : "collected";
      return "awaiting-auth";
    case "live":
      if (c.status !== "awaiting-auth") return c.status;
      return s.handoff === "verifying" ? "verifying" : s.handoff === "resumed" ? "collected" : "awaiting-auth";
  }
}
function courseView(c: CourseFixture, status: CourseStatus, review: AppState["review"]): CourseView {
  const label = STATUS_LABEL[status];
  const collected = status === "collected";
  // The fixture's time and cost were measured in the live story: keep them for a collected course and for the live
  // story's own stops (텍스트 분석 at login, 금융시장론 at 본문); every other state has no figure yet.
  const measured = collected || (review === "live" && status === c.status);
  const newCount = collected ? (review === "empty" ? 0 : c.newCount) : null;
  const at = (c.status === "awaiting-auth" && collected && c.resumedAt) || c.collectedAt;
  const stages = status === "failed" && c.status === "failed" ? [...c.stages] : [...STAGES[status]];
  const caption = collected ? `${at.slice(0, 5)} · 새 ${newCount}`
    : { "awaiting-auth": "로그인 필요", verifying: "서버 확인 중", collecting: "본문 읽는 중", failed: review === "error" ? "학교 서버 응답 없음 · 모름" : "본문 단계 · 모름",
      queued: "차례 기다리는 중", "awaiting-budget": "한도 대기 · 내일 07:30", collected: "" }[status];
  return { ...c, collectedAt: measured ? at : "", cost: measured ? c.cost : "$—", status, statusWord: label.word, tone: label.tone, newCount, stages, caption, detail: "", meetings: [] };
}

/** Counts only fully collected courses: waiting for auth or budget is never reported as complete. */
export function summarizeRun(courses: CourseView[]) {
  const counts = Object.fromEntries(Object.keys(STATUS_LABEL).map(k => [k, 0])) as Record<CourseStatus, number>;
  for (const c of courses) counts[c.status]++;
  const collected = counts.collected, total = courses.length;
  const busy = counts.collecting + counts.queued + counts.verifying;
  const phase: ViewModel["run"]["phase"] = collected === total ? "complete"
    : counts.failed === total ? "failed"
    : collected === 0 && busy === 0 ? "stopped"
    : busy > 0 && collected === 0 ? "collecting"
    : "partial";
  const verdict = { complete: "완료", failed: "실패", stopped: "멈춤", collecting: "수집 중", partial: "부분 성공" }[phase];
  return { counts, collected, total, phase, verdict, ratio: `${collected}/${total}` };
}

/** A sub-worker is never further along than its course: the fixture story holds only in the live story while the
 *  course is in its story status; otherwise a collected course finishes its waiting workers and any other state
 *  parks them (in ?state=error a failed course is the school server's silence, not the story's retry plan). */
function subWorkerView(w: SubWorkerFixture, f: DemoFixtures, course: CourseView | undefined, confirmed: boolean, live: boolean): SubWorkerFixture {
  const story = f.courses.find(c => c.id === w.parent)?.status;
  if (!course) return w;
  if (course.status === "collected") {
    if (w.status === "wait" || w.status === "scheduled")
      return { ...w, status: "done", word: "완료", time: story === "awaiting-auth" ? `재개 ${f.today.resumedTime}` : course.collectedAt.slice(0, 5), action: null };
    return w.status === "review" && confirmed ? { ...w, status: "done", word: "확인함", action: null } : w;
  }
  if (live && course.status === story) return w;
  // Parked: the story detail (e.g. '10:00 자동 재시도 예약') belongs to the live story, not to this state.
  return { ...w, status: "scheduled", word: course.statusWord, detail: `과목 ${course.statusWord} · 시작 전`, time: course.caption, action: null };
}

export function sourceOf(f: DemoFixtures, id: string): Source {
  const s = f.sources.find(x => x.id === id);
  if (!s) throw new Error("unknown source " + id);
  return s;
}
/** Split a source body around its highlight (or a given span) for rendering. */
export function excerpt(source: Source, span = source.highlight): { before: string; mark: string; after: string } {
  if (!span) return { before: source.body, mark: "", after: "" };
  return { before: source.body.slice(0, span.start), mark: source.body.slice(span.start, span.end), after: source.body.slice(span.end) };
}

function projectBoard(state: AppState): { doc: BoardDoc; marks: Map<string, PendingMark>; from: Map<string, { x: number; y: number }> } {
  let doc = state.board;
  const marks = new Map<string, PendingMark>(), from = new Map<string, { x: number; y: number }>();
  for (const p of state.proposals) for (const step of p.steps) {
    if (step.status !== "pending" || step.target !== "board") continue;
    const op = step.op;
    if (!("op" in op) || "noteId" in op) continue;
    doc = applyBoardOp(doc, op);
    const id = op.op === "move" ? op.id : op.op === "add-item" ? op.item.id : op.op === "add-frame" ? op.frame.id : op.op === "connect" ? op.arrow.id : null;
    if (id) { marks.set(id, { proposalId: p.id, stepId: step.id }); if (step.from) from.set(id, step.from); }
  }
  return { doc, marks, from };
}
function projectNotes(state: AppState): { notes: Record<string, NoteDoc>; marks: Map<string, PendingMark> } {
  let notes = state.notes;
  const marks = new Map<string, PendingMark>();
  for (const p of state.proposals) for (const step of p.steps) {
    if (step.status !== "pending" || step.target !== "notes") continue;
    const op = step.op;
    if (!("noteId" in op)) continue;
    notes = applyNoteOp(notes, op);
    if (op.op === "insert") marks.set(op.block.id, { proposalId: p.id, stepId: step.id });
  }
  return { notes, marks };
}

/** Memoised analyzeMaterial per record id (records are immutable once saved). */
export function analyzeRecords(records: MaterialRecord[], cache: Map<string, MaterialAnalysis>): Map<string, MaterialAnalysis> {
  for (const r of records) if (!cache.has(r.id)) cache.set(r.id, analyzeMaterial(r.material));
  for (const id of [...cache.keys()]) if (!records.some(r => r.id === id)) cache.delete(id);
  return cache;
}

// ---------- mascot (docs/design/ui/v3/mascot/README.md) ----------
export const MASCOT_POSES: readonly MascotPose[] = ["idle-wave", "reading", "waiting-you", "done", "oops", "sleepy"];
/** Needs only the student can clear. `budget` waits on the daily limit and `retry` on the school server. */
const STUDENT_NEEDS: ReadonlySet<NeedKey> = new Set<NeedKey>(["login", "draft", "candidate"]);

/** The mascot pose and its chip word, first match wins:
 *  1. the whole run failed → oops · 오류
 *  2. collecting, loading, or the hand-off being verified (the student's part is done) → reading · 작업 중
 *  3. the top need is the student's (login hand-off, draft to confirm, date to confirm) → waiting-you · 나를 기다림
 *  4. a course is being re-read (retry) → reading · 작업 중
 *  5. every course collected and nothing needed: nothing new → sleepy · 완료, otherwise → done · 완료
 *  6. a course failed or nothing was collected → oops · 부분 완료 (or 오류): 모름 stays honest, never a celebration
 *  7. otherwise (the top need waits on the agent or the school) → idle-wave · 완료 or 부분 완료
 *  The model has no 'proposal being played' phase: a pending agent proposal waits for the student's accept/reject
 *  on the board or note it belongs to, and is not in the needs queue, so it does not move the mascot. */
export function mascotPose(m: Pick<ViewModel, "loading" | "run" | "needs" | "courses" | "inboxTotal">): { pose: MascotPose; word: string } {
  const { run } = m;
  const reading = { pose: "reading", word: "작업 중" } as const;
  if (run.phase === "failed") return { pose: "oops", word: "오류" };
  if (m.loading || run.phase === "collecting" || run.handoff.phase === "verifying") return reading;
  const top = m.needs[0];
  if (top && STUDENT_NEEDS.has(top.key)) return { pose: "waiting-you", word: "나를 기다림" };
  if (m.courses.some(c => c.status === "collecting" || c.status === "verifying")) return reading;
  const complete = run.phase === "complete";
  if (complete && !m.needs.length) return { pose: m.inboxTotal ? "done" : "sleepy", word: "완료" };
  if (run.counts.failed > 0 || run.collected === 0) return { pose: "oops", word: run.collected ? "부분 완료" : "오류" };
  return { pose: "idle-wave", word: complete ? "완료" : "부분 완료" };
}

/** The activity log for the review state: the live story keeps its own log; every other state says only what that
 *  state ran (verifier V-07: no '부분 성공 4/6' while every course waits, fails or is still collecting). Newest first. */
function activityFor(f: DemoFixtures, s: AppState, run: ReturnType<typeof summarizeRun>): DemoFixtures["activity"] {
  const at = f.run.window.slice(0, 5), all = `${run.total}과목`;
  const resumed = s.handoff === "resumed"
    ? [{ time: f.today.resumedTime, text: `${s.review === "auth" ? "학교 세션" : f.courses.filter(c => c.status === "awaiting-auth").map(c => c.name).join(" · ")} 로그인 이어받기 → 재개 · 수집 ${run.ratio}` }] : [];
  switch (s.review) {
    case "live": return [...resumed, ...f.activity];
    case "auth": return [...resumed, { time: at, text: `학교 세션 만료 → 자동 로그인 1회 → 멈춤 · ${all} 인증 대기` }];
    case "error": return [{ time: at, text: `${all} 수집 → 학교 서버 응답 없음 · ${all} 모두 못 읽음` }];
    case "loading": return [{ time: at, text: `${all} 수집 시작 · 끝난 과목부터 보여줘요` }];
    case "empty": return [{ time: at, text: `${all} 수집 · 완료 ${run.ratio} · 새 항목 0` }];
  }
}
export const SESSION_WORD: Record<SessionState, string> = { valid: "유효", expired: "로그인 필요", checking: "확인 중", unknown: "모름" };
/** ViewModel.needsCount for both builders: preview's queue lists every kind of need; live's lists account actions only. */
export function needsCount(source: DataSource, needs: readonly NeedView[], av: Availability): NeedsCount {
  if (av.state === "loading") return { n: null, complete: false, badge: "확인 중", phrase: "필요해요 확인 중", clear: false };
  const n = needs.length, complete = source === "preview";
  if (n) return { n, complete, badge: String(n), phrase: `필요해요 ${n}`, clear: false };
  return complete ? { n, complete, badge: "0", phrase: "필요해요 없음", clear: true }
    : { n, complete, badge: "—", phrase: "계정 할 일 없음 · 나머지는 모름", clear: false };
}
/** RunView.session: '유효' only after a fresh collection (see SessionState). */
function sessionState(handoff: RunView["handoff"]["phase"], run: ReturnType<typeof summarizeRun>, loading: boolean, stale: boolean): SessionState {
  if (handoff === "waiting") return "expired";
  if (handoff === "verifying" || loading || run.phase === "collecting") return "checking";
  if (run.phase === "failed") return "unknown";
  return run.collected > 0 && !stale ? "valid" : "unknown";
}

/** The student's own materials, newest first (the same in preview and live: user-authored, never synthetic). */
export function materialViews(s: AppState, analyses: Map<string, MaterialAnalysis>): MaterialView[] {
  return [...s.materials].sort((a, b) => b.created - a.created).map(r => ({
    ...r, analysis: analyses.get(r.id) ?? analyzeMaterial(r.material), read: s.marks[r.id] ?? [],
    published: s.published.includes(r.id), unsaved: s.unsaved.includes(r.id) }));
}

/** `art` maps each pose to its image (context.ts passes the bundled WebP data URLs); without it `src` is empty. */
export interface ModelInput { fixtures: DemoFixtures; state: AppState; analyses: Map<string, MaterialAnalysis>; readback: DemoReadback | null; art?: MascotArt }

export function buildViewModel(input: ModelInput): ViewModel {
  const model = buildModel(input), { pose, word } = mascotPose(model);
  return { ...model, mascot: { pose, word, src: input.art?.[pose] ?? "" } };
}

function buildModel({ fixtures: f, state: s, analyses, readback }: ModelInput): Omit<ViewModel, "mascot"> {
  const resumed = s.handoff === "resumed";
  const courses = f.courses.map(c => courseView(c, courseStatus(c, s), s.review));
  const byId = new Map(courses.map(c => [c.id, c]));
  const run = summarizeRun(courses);
  const stale = (s.review === "auth" && !resumed) || s.review === "error";
  const loading = s.review === "loading";
  const unknown = courses.filter(c => c.status !== "collected");
  const time = loading ? "07:31" : resumed || s.review === "empty" ? f.today.resumedTime : f.today.time;
  const sources = Object.fromEntries(f.sources.map(x => [x.id, x]));

  // inbox
  let ids: string[];
  if (s.review === "empty" || loading) ids = [];
  else if (stale) ids = STALE_ITEMS;
  else ids = f.inbox.filter(i => !i.afterResume || resumed).sort((a, b) => Number(b.afterResume) - Number(a.afterResume)).map(i => i.id);
  const all: InboxItemView[] = ids.map(id => f.inbox.find(i => i.id === id)!).map(({ afterResume, ...i }) => ({
    ...i, source: sourceOf(f, i.sourceId), fresh: afterResume, stale }));
  const inbox = all.filter(i => !s.inboxDone[i.id]);

  // V-13: a study draft exists only when its course was collected this run (live, empty, auth after the hand-off).
  const studyCourse = f.notes.find(n => n.id === f.study.noteId)?.courseId;
  const studyState: StudyState = studyCourse === undefined || byId.get(studyCourse)?.status !== "collected" ? "none"
    : s.study.confirmedHash === f.study.draftHash ? "confirmed" : "draft";

  // needs (ranked login > budget > draft > candidate)
  const need = (id: string) => f.needs.find(n => n.id === id)!;
  const needs: NeedView[] = [];
  const handoffPhase = s.review === "live" || s.review === "auth" ? s.handoff : "none";
  if (handoffPhase === "waiting" || handoffPhase === "verifying") needs.push({ ...need(s.review === "auth" ? "need-login-all" : "need-login"), rank: 0, wait: f.run.waited });
  if (s.review === "live" || (s.review === "auth" && resumed)) {
    if (studyState === "draft") needs.push({ ...need("need-draft"), rank: 0, wait: null });
    if (!s.candidates["c1"]) needs.push({ ...need("need-candidate"), rank: 0, wait: null });
  }
  if (s.review === "error") needs.push({ ...need("need-retry"), rank: 0, wait: null });
  needs.forEach((n, i) => (n.rank = i + 1));

  const handoffCourses = s.review === "auth" ? f.courses.map(c => c.id) : f.courses.filter(c => c.status === "awaiting-auth").map(c => c.id);
  const stepState = (i: number): "done" | "on" | "todo" => {
    const at = handoffPhase === "waiting" ? 0 : handoffPhase === "verifying" ? 1 : 3;
    return i < at ? "done" : i === at ? "on" : "todo";
  };
  const loginNeed = need(s.review === "auth" ? "need-login-all" : "need-login");
  const summary = loading ? "07:30 수집 중 · 끝난 과목부터 보여줘요"
    : s.review === "error" ? `학교 서버가 응답하지 않아 07:30 수집이 멈췄어요 · ${f.today.stale} 기준이에요 · 새 항목은 0이 아니라 모름`
    : stale ? `오늘 07:30 수집 전이라 ${f.today.stale} 기준이에요 · 새 항목은 0이 아니라 모름`
    : unknown.length ? `6과목 중 ${run.collected}과목 기준 · ${unknown.map(c => `${c.name}(${c.statusWord})`).join(" · ")}은 모름`
    : "6과목 모두 확인했어요 · 한 과목이라도 못 읽으면 ‘모름’으로 적어요";

  // board projection
  const pb = projectBoard(s);
  const placed = new Set(s.board.items.flatMap(it => it.type === "card" && it.from ? [it.from] : []));
  const trayItems = f.inbox.filter(i => !i.afterResume || resumed).map(({ afterResume, ...i }) => ({ ...i, source: sourceOf(f, i.sourceId), fresh: afterResume, stale: false }));
  const board: BoardView = {
    id: pb.doc.id, title: pb.doc.title, subtitle: pb.doc.subtitle,
    frames: pb.doc.frames.map(fr => ({ ...fr, pending: pb.marks.get(fr.id) ?? null })),
    items: pb.doc.items.map(it => ({ ...it, pending: pb.marks.get(it.id) ?? null, movedFrom: pb.from.get(it.id) ?? null })),
    arrows: pb.doc.arrows.map(a => ({ ...a, pending: pb.marks.get(a.id) ?? null })),
    tray: trayItems.map(item => ({ item, placed: placed.has(item.id), sentFromToday: s.inboxDone[item.id] === "board" })),
  };

  // notes projection
  const pn = projectNotes(s);
  const study = f.study, read = s.study.read.filter(i => i < study.units.length), checked = s.study.checked.filter(i => i < study.questions.length);
  const steps = study.units.length + study.questions.length;
  const percent = steps ? Math.round((read.length + checked.length) / steps * 100) : 0;
  const pages: Record<string, NotePageView> = {};
  for (const n of Object.values(pn.notes)) {
    const blocks: BlockView[] = n.blocks.map(b => ({ ...b, pending: pn.marks.get(b.id) ?? null }));
    const ids = new Set(blocks.flatMap(b => b.sourceIds ?? []));
    pages[n.id] = { ...n, blocks, course: byId.get(n.courseId) ?? courses[0]!, sourceCount: n.id === study.noteId ? 6 : ids.size };
  }

  const turns = [...s.turns].reverse();
  const undo = turns.find(t => !t.undone) ?? null;
  const finished = s.review === "live" || s.review === "empty";
  const session = sessionState(handoffPhase, run, loading, stale);
  const day = f.today.dayIndex;
  const availability = allAvailable();
  return {
    source: "preview",
    availability,
    review: s.review,
    demoLabel: "데모 데이터 · 합성",
    loading,
    clock: { iso: f.today.iso, dateLabel: f.today.dateLabel, weekLabel: f.today.weekLabel, time,
      stamp: `${f.today.weekLabel} · 12/3(목) ${time} KST`, dayIndex: day },
    run: {
      // Only the live and empty stories finished a run: collecting, stopped at login or failed shows no final figures.
      id: f.run.id, label: f.run.label, budget: f.run.budget, task: f.run.task,
      window: finished ? f.run.window : f.run.window.split("–")[0] + "–",
      duration: finished ? f.run.duration : loading ? "진행 중" : "—", cost: finished ? f.run.cost : "$—",
      // The story's run is always a measured round (ratio n/t in every review state), never a retained one.
      ...run, round: { retained: false }, stale, staleAt: stale ? f.today.stale : null, unknown, summary,
      session: { state: session, word: SESSION_WORD[session], reason: null },
      handoff: {
        phase: handoffPhase, scope: s.review === "auth" ? "all" : "course", courseIds: handoffCourses,
        since: f.run.handoffSince, wait: resumed ? f.run.waitedAfter : f.run.waited, expires: f.run.expires,
        consequence: loginNeed.consequence, trail: loginNeed.meta,
        steps: ["이어받기", "확인 중", "재개됨"].map((label, i) => ({ label, state: stepState(i) })),
      },
    },
    courses, needs, needsCount: needsCount("preview", needs, availability.needs), inbox, inboxTotal: all.length,
    classes: f.classes.map(c => {
      const st = byId.get(c.courseId)?.status;
      const state = c.cancelled ? "cancelled" : st === "collected" ? "normal" : "unknown";
      const note = state === "unknown" ? c.note.split(" · ")[0] + " · 오늘 소식 모름" : resumed && c.resumedNote ? c.resumedNote : c.note;
      return { courseId: c.courseId, title: c.title, start: c.start, end: c.end, note, state, sourceId: c.sourceId };
    }),
    deadlines: f.deadlines.map(d => {
      const st = byId.get(d.courseId)?.status, isStale = st !== "collected";
      return { ...d, stale: isStale, note: isStale ? d.staleNote ?? d.note : d.note };
    }),
    todos: f.todos.map(t => ({ ...t, done: s.todosDone.includes(t.id) })),
    plan: {
      days: f.plan.days, dows: f.plan.dows, todayIndex: f.plan.todayIndex, range: f.plan.range,
      rows: f.plan.rows.map(r => r.kind !== "task" ? r : {
        ...r, start: s.plan[r.id]?.start ?? r.start, who: s.plan[r.id]?.who ?? r.who, deps: [...r.deps],
        // V-13: no draft this run, so no reading progress on it and a name that says so.
        ...(r.study && studyState === "none" ? { name: r.name + " · 초안 아직 없음", progress: 0 } : {}) }),
      agentCount: f.plan.rows.filter(r => r.kind === "task" && (s.plan[r.id]?.who ?? r.who) === "agent").length,
    },
    week: {
      label: f.week.label, days: f.week.days.map((d, i) => ({ ...d, today: i === day })),
      events: f.week.events.map(e => {
        const st = byId.get(e.courseId)?.status;
        const state = e.kind === "study" ? "study" : e.cancelled ? "cancelled" : e.day === day && st !== "collected" ? "unknown" : "class";
        return { ...e, state };
      }),
      allDay: f.week.allDay,
    },
    candidates: f.candidates.map(c => ({ ...c, confirmed: s.candidates[c.id] ?? null, nodate: c.options.length === 0 })),
    fleet: { subWorkers: f.subWorkers.map(w => {
      const v = subWorkerView(w, f, byId.get(w.parent), studyState === "confirmed", s.review === "live");
      // V-13: the parked draft worker names the job, not a draft that does not exist.
      return w.study && studyState === "none" ? { ...v, name: "복습 노트 만들기" } : v;
    }) },
    tools: f.tools,
    activity: [...turns.map(t => ({ time: t.time, text: t.label, turn: t.turn, undone: t.undone })), ...activityFor(f, s, run).map(a => ({ ...a, turn: null, undone: false }))],
    usage: f.usage,
    workspace: workspacePreview(),
    segments: f.segments,
    board,
    notes: {
      tree: f.noteTree.map(g => ({ course: byId.get(g.courseId)!, open: g.open, notes: g.noteIds.map(id => {
        const page = pages[id]!;
        return { id, title: page.title, kind: page.kind, progress: id === study.noteId && studyState !== "none" ? `${read.length}/${study.units.length}` : null };
      }) })),
      pages, defaultId: "lec13",
    },
    study: { ...study, read, checked, confirmed: studyState === "confirmed", percent, label: `${read.length}/${study.units.length}`, state: studyState },
    proposals: s.proposals.map(p => ({ ...p, pending: p.steps.filter(x => x.status === "pending").length, accepted: p.steps.filter(x => x.status === "accepted").length })),
    undo,
    sources,
    materials: materialViews(s, analyses),
    readback,
    prefs: s.prefs,
    passed: s.passed,
  };
}
