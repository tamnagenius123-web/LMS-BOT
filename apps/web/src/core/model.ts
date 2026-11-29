// Pure view-model builder: fixtures + persisted state + analysed user materials + DemoReadback → ViewModel.
// Review states (?state=auth|empty|loading|error) are derived here, so options never fake a state.
import { analyzeMaterial } from "../material.js";
import { applyBoardOp, applyNoteOp } from "./actions.js";
import type {
  AppState, BlockView, BoardDoc, BoardView, CourseFixture, CourseStatus, CourseView, DemoFixtures, DemoReadback,
  InboxItemView, MaterialAnalysis, MaterialRecord, NeedView, NoteDoc, NotePageView, PendingMark, Source, StageMark,
  StatusTone, SubWorkerFixture, ViewModel,
} from "./types.js";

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
  const newCount = collected ? (review === "empty" ? 0 : c.newCount) : null;
  const at = (c.status === "awaiting-auth" && collected && c.resumedAt) || c.collectedAt;
  const stages = status === "failed" && c.status === "failed" ? [...c.stages] : [...STAGES[status]];
  const caption = collected ? `${at.slice(0, 5)} · 새 ${newCount}`
    : { "awaiting-auth": "로그인 필요", verifying: "서버 확인 중", collecting: "본문 읽는 중", failed: review === "error" ? "학교 서버 응답 없음 · 모름" : "본문 단계 · 모름",
      queued: "차례 기다리는 중", "awaiting-budget": "한도 대기 · 내일 07:30", collected: "" }[status];
  return { ...c, collectedAt: at, status, statusWord: label.word, tone: label.tone, newCount, stages, caption };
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

/** A sub-worker is never further along than its course: the fixture story holds only while the course is in
 *  its story status; otherwise a collected course finishes its waiting workers and any other state parks them. */
function subWorkerView(w: SubWorkerFixture, f: DemoFixtures, course: CourseView | undefined, confirmed: boolean): SubWorkerFixture {
  const story = f.courses.find(c => c.id === w.parent)?.status;
  if (!course) return w;
  if (course.status === "collected") {
    if (w.status === "wait" || w.status === "scheduled")
      return { ...w, status: "done", word: "완료", time: story === "awaiting-auth" ? `재개 ${f.today.resumedTime}` : course.collectedAt.slice(0, 5), action: null };
    return w.status === "review" && confirmed ? { ...w, status: "done", word: "확인함", action: null } : w;
  }
  if (course.status === story) return w;
  return { ...w, status: "scheduled", word: course.statusWord, time: course.caption, action: null };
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

export interface ModelInput { fixtures: DemoFixtures; state: AppState; analyses: Map<string, MaterialAnalysis>; readback: DemoReadback | null }

export function buildViewModel({ fixtures: f, state: s, analyses, readback }: ModelInput): ViewModel {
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

  // needs (ranked login > budget > draft > candidate)
  const need = (id: string) => f.needs.find(n => n.id === id)!;
  const needs: NeedView[] = [];
  const handoffPhase = s.review === "live" || s.review === "auth" ? s.handoff : "none";
  if (handoffPhase === "waiting" || handoffPhase === "verifying") needs.push({ ...need(s.review === "auth" ? "need-login-all" : "need-login"), rank: 0, wait: f.run.waited });
  if (s.review === "live" || (s.review === "auth" && resumed)) {
    if (s.study.confirmedHash !== f.study.draftHash) needs.push({ ...need("need-draft"), rank: 0, wait: null });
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
  const percent = Math.round((read.length + checked.length) / (study.units.length + study.questions.length) * 100);
  const pages: Record<string, NotePageView> = {};
  for (const n of Object.values(pn.notes)) {
    const blocks: BlockView[] = n.blocks.map(b => ({ ...b, pending: pn.marks.get(b.id) ?? null }));
    const ids = new Set(blocks.flatMap(b => b.sourceIds ?? []));
    pages[n.id] = { ...n, blocks, course: byId.get(n.courseId) ?? courses[0]!, sourceCount: n.id === study.noteId ? 6 : ids.size };
  }

  const turns = [...s.turns].reverse();
  const undo = turns.find(t => !t.undone) ?? null;
  const day = f.today.dayIndex;
  return {
    review: s.review,
    demoLabel: "데모 데이터 · 합성",
    loading,
    clock: { iso: f.today.iso, dateLabel: f.today.dateLabel, weekLabel: f.today.weekLabel, time,
      stamp: `${f.today.weekLabel} · 12/3(목) ${time} KST`, dayIndex: day },
    run: {
      // A run still collecting has no final figures yet: never show the finished run's duration and cost.
      id: f.run.id, label: f.run.label, window: f.run.window, budget: f.run.budget, task: f.run.task,
      duration: loading ? "진행 중" : f.run.duration, cost: loading ? "$—" : f.run.cost,
      ...run, stale, staleAt: stale ? f.today.stale : null, unknown, summary,
      handoff: {
        phase: handoffPhase, scope: s.review === "auth" ? "all" : "course", courseIds: handoffCourses,
        since: f.run.handoffSince, wait: resumed ? f.run.waitedAfter : f.run.waited, expires: f.run.expires,
        consequence: loginNeed.consequence, trail: loginNeed.meta,
        steps: ["이어받기", "확인 중", "재개됨"].map((label, i) => ({ label, state: stepState(i) })),
      },
    },
    courses, needs, inbox, inboxTotal: all.length,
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
      rows: f.plan.rows.map(r => r.kind === "task" ? { ...r, start: s.plan[r.id]?.start ?? r.start, who: s.plan[r.id]?.who ?? r.who, deps: [...r.deps] } : r),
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
    fleet: { subWorkers: f.subWorkers.map(w => subWorkerView(w, f, byId.get(w.parent), s.study.confirmedHash === f.study.draftHash)) },
    tools: f.tools,
    activity: [...turns.map(t => ({ time: t.time, text: t.label, turn: t.turn, undone: t.undone })), ...f.activity.map(a => ({ ...a, turn: null, undone: false }))],
    usage: f.usage,
    segments: f.segments,
    board,
    notes: {
      tree: f.noteTree.map(g => ({ course: byId.get(g.courseId)!, open: g.open, notes: g.noteIds.map(id => {
        const page = pages[id]!;
        return { id, title: page.title, kind: page.kind, progress: id === study.noteId ? `${read.length}/${study.units.length}` : null };
      }) })),
      pages, defaultId: "lec13",
    },
    study: { ...study, read, checked, confirmed: s.study.confirmedHash === study.draftHash, percent, label: `${read.length}/${study.units.length}` },
    proposals: s.proposals.map(p => ({ ...p, pending: p.steps.filter(x => x.status === "pending").length, accepted: p.steps.filter(x => x.status === "accepted").length })),
    undo,
    sources,
    materials: [...s.materials].sort((a, b) => b.created - a.created).map(r => ({
      ...r, analysis: analyses.get(r.id) ?? analyzeMaterial(r.material), read: s.marks[r.id] ?? [],
      published: s.published.includes(r.id), unsaved: s.unsaved.includes(r.id) })),
    readback,
    prefs: s.prefs,
  };
}
