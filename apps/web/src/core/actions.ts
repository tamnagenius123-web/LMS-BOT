// Pure reducers over AppState plus a thin wrapper that commits them and runs effects.
// Nothing here touches the DOM: effects (dialogs, timers, URL, theme) come in through `Effects`.
// Live mode (ActionHost.fixtures null, DP03.2): the student's own board, notes, materials, marks, prefs and passed
// suggestions work locally; every scripted story action (proposals, hand-off, retry, inbox triage) refuses honestly.
import { analyzeMaterial } from "../material.js";
import { reduceOnboarding, type OnboardingEvent } from "./onboarding/flow.js";
import type {
  Actions, AppState, Block, BoardDoc, BoardItem, BoardOp, DemoFixtures, MotionPref, NoteDoc, NoteOp, OptionId,
  Proposal, ProposalRequest, ProposalStep, ReviewState, Route, Scope, SourceRef, StudyState, ThemePref, TurnRecord, ViewId,
} from "./types.js";

export const OPTION_IDS: readonly OptionId[] = ["a", "b", "c", "d"];
export const VIEW_IDS: readonly ViewId[] = ["today", "board", "notes", "calendar", "courses", "settings"];
export const REVIEW_STATES: readonly ReviewState[] = ["live", "auth", "empty", "loading", "error"];
export const DEFAULT_OPTION: OptionId = "c";

const isOption = (v: string | null | undefined): v is OptionId => !!v && (OPTION_IDS as readonly string[]).includes(v);

/** ?ui= wins, then the stored choice, then the default (WEB_ARCHITECTURE.md 계약). */
export function resolveOption(search: string, stored: string | null, fallback: OptionId = DEFAULT_OPTION): OptionId {
  const asked = new URLSearchParams(search).get("ui")?.toLowerCase() ?? null;
  if (isOption(asked)) return asked;
  if (isOption(stored)) return stored;
  return fallback;
}
export function resolveReview(search: string): ReviewState {
  const asked = new URLSearchParams(search).get("state");
  return (REVIEW_STATES as readonly string[]).includes(asked ?? "") ? asked as ReviewState : "live";
}
/** `#<view>[/<sub>]`: only the first '/' (or the old ':') separates, so a real course id such as '2026-2:CSE2010:01'
 *  stays one sub; the sub is percent-decoded once (a malformed escape is kept as written). */
export function resolveRoute(hash: string): Route {
  const raw = hash.replace(/^#/, ""), at = raw.search(/[/:]/);
  const view = at < 0 ? raw : raw.slice(0, at), rest = at < 0 ? "" : raw.slice(at + 1);
  let sub = rest;
  try { sub = decodeURIComponent(rest); } catch { sub = rest; }
  return { view: (VIEW_IDS as readonly string[]).includes(view) ? view as ViewId : "today", sub: sub || null };
}
/** The hash ctx.go writes; the sub is percent-encoded so resolveRoute gives it back unchanged. */
export function routeHash(view: ViewId, sub: string | null = null): string {
  return "#" + view + (sub ? "/" + encodeURIComponent(sub) : "");
}

// ---------- initial state ----------
export function initialState(f: DemoFixtures, prefs: Partial<AppState["prefs"]> = {}, review: ReviewState = "live"): AppState {
  const notes: Record<string, NoteDoc> = {};
  for (const n of f.notes) notes[n.id] = structuredClone(n);
  return {
    review, handoff: "waiting", retrying: [], inboxDone: {}, todosDone: [], candidates: {}, plan: {},
    study: { read: [...f.study.initialRead], checked: [], confirmedHash: null },
    board: structuredClone(f.board), notes, proposals: [], turns: [], decided: [], passed: [], nextTurn: 1,
    materials: [], marks: {}, published: [], unsaved: [],
    prefs: { option: prefs.option ?? DEFAULT_OPTION, theme: prefs.theme ?? "system", motion: prefs.motion ?? "system" },
    onboarding: null,
  };
}

/** The normal URL's board seed: empty (the student's own board, never the synthetic '기말 지도'). */
export const LIVE_BOARD: BoardDoc = { id: "main", title: "내 보드", subtitle: "직접 붙인 카드와 메모", frames: [], items: [], arrows: [] };
/** Live state seed: only the student's own local data; no fixture notes, board, study read marks or proposals. */
export function liveInitialState(prefs: Partial<AppState["prefs"]> = {}): AppState {
  return {
    review: "live", handoff: "waiting", retrying: [], inboxDone: {}, todosDone: [], candidates: {}, plan: {},
    study: { read: [], checked: [], confirmedHash: null },
    board: structuredClone(LIVE_BOARD), notes: {}, proposals: [], turns: [], decided: [], passed: [], nextTurn: 1,
    materials: [], marks: {}, published: [], unsaved: [],
    prefs: { option: prefs.option ?? DEFAULT_OPTION, theme: prefs.theme ?? "system", motion: prefs.motion ?? "system" },
    onboarding: null,
  };
}

// ---------- board reducers ----------
const boardIds = (doc: BoardDoc) => new Set([...doc.items, ...doc.frames, ...doc.arrows].map(x => x.id));

export function applyBoardOp(doc: BoardDoc, op: BoardOp): BoardDoc {
  switch (op.op) {
    case "move":
      return { ...doc, items: doc.items.map(it => it.id === op.id ? { ...it, x: op.x, y: op.y } : it),
        frames: doc.frames.map(fr => fr.id === op.id ? { ...fr, x: op.x, y: op.y } : fr) };
    case "add-item": return boardIds(doc).has(op.item.id) ? doc : { ...doc, items: [...doc.items, op.item] };
    case "add-frame": return boardIds(doc).has(op.frame.id) ? doc : { ...doc, frames: [...doc.frames, op.frame] };
    case "connect": {
      const ids = new Set(doc.items.map(it => it.id));
      if (boardIds(doc).has(op.arrow.id) || !ids.has(op.arrow.from) || !ids.has(op.arrow.to) || op.arrow.from === op.arrow.to) return doc;
      return { ...doc, arrows: [...doc.arrows, op.arrow] };
    }
    case "remove": {
      const gone = new Set(op.ids);
      if (![...boardIds(doc)].some(id => gone.has(id))) return doc;
      return { ...doc, items: doc.items.filter(it => !gone.has(it.id)), frames: doc.frames.filter(fr => !gone.has(fr.id)),
        arrows: doc.arrows.filter(a => !gone.has(a.id) && !gone.has(a.from) && !gone.has(a.to)) };
    }
    case "restore": {
      const ids = boardIds(doc);
      return { ...doc, items: [...doc.items, ...op.items.filter(x => !ids.has(x.id))],
        frames: [...doc.frames, ...op.frames.filter(x => !ids.has(x.id))],
        arrows: [...doc.arrows, ...op.arrows.filter(x => !ids.has(x.id))] };
    }
    case "update-item":
      return { ...doc, items: doc.items.map(it => {
        if (it.id !== op.id) return it;
        if (it.type === "sticky") return { ...it, text: op.text ?? it.text, color: op.color ?? it.color };
        if (it.type === "text") return { ...it, text: op.text ?? it.text };
        if (it.type === "card" || it.type === "note") return { ...it, title: op.title ?? it.title };
        return it;
      }) };
    case "update-frame":
      return { ...doc, frames: doc.frames.map(fr => fr.id === op.id ? { ...fr, title: op.title ?? fr.title, w: op.w ?? fr.w, h: op.h ?? fr.h } : fr) };
  }
}
/** The op that undoes `op` when applied to the doc that results from it. Computed before applying. */
export function invertBoardOp(doc: BoardDoc, op: BoardOp): BoardOp | null {
  switch (op.op) {
    case "move": {
      const it = doc.items.find(x => x.id === op.id) ?? doc.frames.find(x => x.id === op.id);
      return it ? { op: "move", id: op.id, x: it.x, y: it.y } : null;
    }
    case "add-item": return boardIds(doc).has(op.item.id) ? null : { op: "remove", ids: [op.item.id] };
    case "add-frame": return boardIds(doc).has(op.frame.id) ? null : { op: "remove", ids: [op.frame.id] };
    case "connect": return applyBoardOp(doc, op) === doc ? null : { op: "remove", ids: [op.arrow.id] };
    case "remove": {
      const gone = new Set(op.ids);
      const items = doc.items.filter(x => gone.has(x.id)), frames = doc.frames.filter(x => gone.has(x.id));
      const arrows = doc.arrows.filter(a => gone.has(a.id) || gone.has(a.from) || gone.has(a.to));
      return items.length + frames.length + arrows.length ? { op: "restore", items, frames, arrows } : null;
    }
    case "restore": {
      const ids = boardIds(doc), fresh = [...op.items, ...op.frames, ...op.arrows].filter(x => !ids.has(x.id)).map(x => x.id);
      return fresh.length ? { op: "remove", ids: fresh } : null;
    }
    case "update-item": {
      const it = doc.items.find(x => x.id === op.id);
      if (!it) return null;
      if (it.type === "sticky") return { op: "update-item", id: it.id, text: it.text, color: it.color };
      if (it.type === "text") return { op: "update-item", id: it.id, text: it.text };
      return { op: "update-item", id: it.id, title: it.title };
    }
    case "update-frame": {
      const fr = doc.frames.find(x => x.id === op.id);
      return fr ? { op: "update-frame", id: fr.id, title: fr.title, w: fr.w, h: fr.h } : null;
    }
  }
}
export function freeSlots(doc: BoardDoc, exceptId: string | null = null): { frameId: string; index: number; x: number; y: number }[] {
  const out: { frameId: string; index: number; x: number; y: number }[] = [];
  for (const fr of doc.frames) fr.slots.forEach(([sx, sy], index) => {
    const x = fr.x + sx, y = fr.y + sy;
    if (!doc.items.some(it => it.id !== exceptId && Math.abs(it.x - x) < 4 && Math.abs(it.y - y) < 4)) out.push({ frameId: fr.id, index, x, y });
  });
  return out;
}

// ---------- note reducers ----------
export function applyNoteOp(notes: Record<string, NoteDoc>, op: NoteOp): Record<string, NoteDoc> {
  const doc = notes[op.noteId];
  if (!doc) return notes;
  let blocks = doc.blocks, title = doc.title;
  switch (op.op) {
    case "insert": {
      if (blocks.some(b => b.id === op.block.id)) return notes;
      const after = op.afterId === null ? -1 : blocks.findIndex(b => b.id === op.afterId);
      const at = op.afterId === null ? 0 : after < 0 ? blocks.length : after + 1;
      blocks = [...blocks.slice(0, at), op.block, ...blocks.slice(at)];
      break;
    }
    case "update": blocks = blocks.map(b => b.id === op.blockId ? { ...b, ...op.patch } : b); break;
    case "remove": blocks = blocks.filter(b => b.id !== op.blockId); break;
    case "move": {
      const b = blocks.find(x => x.id === op.blockId);
      if (!b) return notes;
      const rest = blocks.filter(x => x.id !== op.blockId), i = Math.max(0, Math.min(rest.length, op.index));
      blocks = [...rest.slice(0, i), b, ...rest.slice(i)];
      break;
    }
    case "rename": title = op.title; break;
  }
  return { ...notes, [doc.id]: { ...doc, title, blocks, version: doc.version + 1 } };
}
export function invertNoteOp(notes: Record<string, NoteDoc>, op: NoteOp): NoteOp | null {
  const doc = notes[op.noteId];
  if (!doc) return null;
  switch (op.op) {
    case "insert": return doc.blocks.some(b => b.id === op.block.id) ? null : { op: "remove", noteId: doc.id, blockId: op.block.id };
    case "remove": {
      const i = doc.blocks.findIndex(b => b.id === op.blockId), b = doc.blocks[i];
      return b ? { op: "insert", noteId: doc.id, afterId: i > 0 ? doc.blocks[i - 1]?.id ?? null : null, block: b } : null;
    }
    case "update": {
      const b = doc.blocks.find(x => x.id === op.blockId);
      if (!b) return null;
      const patch: Partial<Omit<Block, "id">> = {};
      for (const k of Object.keys(op.patch) as (keyof Omit<Block, "id">)[]) (patch as Record<string, unknown>)[k] = b[k];
      return { op: "update", noteId: doc.id, blockId: b.id, patch };
    }
    case "move": {
      const i = doc.blocks.findIndex(b => b.id === op.blockId);
      return i < 0 ? null : { op: "move", noteId: doc.id, blockId: op.blockId, index: i };
    }
    case "rename": return { op: "rename", noteId: doc.id, title: doc.title };
  }
}

// ---------- agent proposals (deterministic demo; BA10 events plug in here later) ----------
const isBoardOp = (step: ProposalStep): step is ProposalStep & { op: BoardOp } => step.target === "board";

export function buildProposal(state: AppState, f: DemoFixtures, req: ProposalRequest, turn: number, time: string, id = "p" + turn): Proposal | null {
  const steps: ProposalStep[] = [];
  const add = (label: string, reason: string, sourceId: string | null, target: "board" | "notes", op: BoardOp | NoteOp, from: { x: number; y: number } | null = null) =>
    steps.push({ id: id + "-" + steps.length, label, reason, sourceId, target, op, from, status: "pending" });
  if (state.proposals.some(p => p.kind === req.kind && (req.noteId === undefined || p.steps.some(s => "noteId" in s.op && s.op.noteId === req.noteId)))) return null;
  if (req.kind === "board-arrange") {
    const script = f.agent.arrange, doc = state.board;
    if (doc.frames.some(fr => fr.id === script.frame.id)) return null;
    for (const m of script.moves) {
      const it = doc.items.find(x => x.id === m.id);
      if (!it) return null;
      add(m.label, m.reason, m.sourceId, "board", { op: "move", id: m.id, x: m.x, y: m.y }, { x: it.x, y: it.y });
    }
    add("프레임 ‘" + script.frame.title + "’", "다른 과목 일정을 따로 묶었어요", null, "board", { op: "add-frame", frame: structuredClone(script.frame) });
    for (const a of script.arrows) add("연결 · " + a.label, "두 카드가 같은 범위를 말해요", a.sourceId, "board", { op: "connect", arrow: structuredClone(a) });
    add("스티키 제안", "계산 문제 연습을 제안해요", script.arrows[0]?.sourceId ?? null, "board", { op: "add-item", item: structuredClone(script.sticky) });
    return { id, turn, kind: req.kind, title: "보드 정리", summary: `이동 ${script.moves.length} · 연결 ${script.arrows.length} · 스티키 1 · 프레임 1`, steps, created: time };
  }
  if (req.kind === "board-quiz") {
    const q = f.agent.quiz;
    q.cards.forEach((c, i) => add(c.title, "퀴즈 3 공지와 31:05 구간에서 만든 연습문제예요", q.sourceId, "board", { op: "add-item", item: {
      id: `q${turn}-${i}`, type: "card", x: q.origin.x + i * q.gap, y: q.origin.y, kind: "퀴즈", courseId: "ec", title: c.title, body: c.body,
      sourceId: q.sourceId, sourceLabel: q.sourceLabel, timecode: null, from: null, by: "agent" } }));
    return { id, turn, kind: req.kind, title: "연습문제 카드", summary: `카드 ${q.cards.length} · 연습문제`, steps, created: time };
  }
  const script = f.agent.notes[req.kind];
  const noteId = req.noteId ?? "lec13", doc = state.notes[noteId];
  if (!doc) return null;
  const afterId = req.afterBlockId === undefined ? doc.blocks.at(-2)?.id ?? null : req.afterBlockId;
  add(script.title, "노트·전사·공지에서 썼어요 · 학생 블록은 덮어쓰지 않아요", script.sourceIds[0] ?? null, "notes", { op: "insert", noteId, afterId, block: {
    id: `ai-${id}`, type: "ai", text: script.text, sourceIds: [...script.sourceIds], by: "agent", provenance: "derived" } });
  return { id, turn, kind: req.kind, title: script.title, summary: "AI 블록 1 · 근거 " + script.sourceIds.length, steps, created: time };
}

function applyStepTo(state: AppState, step: ProposalStep): { state: AppState; inverse: TurnRecord["inverses"][number] | null } {
  if (isBoardOp(step)) {
    const inverse = invertBoardOp(state.board, step.op);
    return { state: { ...state, board: applyBoardOp(state.board, step.op) }, inverse: inverse && { target: "board", op: inverse } };
  }
  const op = step.op as NoteOp, inverse = invertNoteOp(state.notes, op);
  return { state: { ...state, notes: applyNoteOp(state.notes, op) }, inverse: inverse && { target: "notes", op: inverse } };
}
/** The activity-log line for an agent turn: the full summary only when every step was accepted in this turn.
 *  `ok` counts the steps this turn record accepted, so a step accepted and then undone is not claimed again. */
function turnLabel(p: Proposal, steps: ProposalStep[], ok: number): string {
  const no = steps.filter(s => s.status === "rejected").length;
  if (ok === steps.length) return `${p.title} 수락 · ${p.summary}`;
  return `${p.title} 일부 수락 · ${ok}/${steps.length}단계${no ? ` · 거절 ${no}` : ""}`;
}
function settle(state: AppState, proposalId: string, decide: (s: ProposalStep) => ProposalStep["status"], time: string): AppState {
  const p = state.proposals.find(x => x.id === proposalId);
  if (!p) return state;
  let next = state;
  const inverses: TurnRecord["inverses"] = [], accepted: string[] = [];
  const steps = p.steps.map(s => {
    if (s.status !== "pending") return s;
    const status = decide(s);
    if (status === "accepted") {
      const r = applyStepTo(next, s);
      next = r.state;
      if (r.inverse) inverses.push(r.inverse);
      accepted.push(s.id);
    }
    return { ...s, status };
  });
  const open = steps.some(s => s.status === "pending");
  const proposals = open ? next.proposals.map(x => x.id === p.id ? { ...p, steps } : x) : next.proposals.filter(x => x.id !== p.id);
  // Steps accepted after this proposal's turn was undone open a fresh record under the same turn number (options undo
  // by p.turn; undoTurn picks the record not yet undone), so they never join an undone turn that cannot run again.
  let turns = next.turns;
  const existing = turns.find(t => t.proposalId === p.id && !t.undone);
  if (existing) {
    const stepIds = [...existing.stepIds, ...accepted];
    turns = turns.map(t => t === existing ? { ...t, label: turnLabel(p, steps, stepIds.length), stepIds, inverses: [...t.inverses, ...inverses] } : t);
  } else if (inverses.length) turns = [...turns, { turn: p.turn, proposalId: p.id, label: turnLabel(p, steps, accepted.length), time, inverses, stepIds: accepted, undone: false }];
  return { ...next, proposals, turns, decided: open || next.decided.includes(p.id) ? next.decided : [...next.decided, p.id] };
}
export function acceptProposal(state: AppState, proposalId: string, stepId: string | undefined, time: string): AppState {
  return settle(state, proposalId, s => (!stepId || s.id === stepId ? "accepted" : "pending"), time);
}
export function rejectProposal(state: AppState, proposalId: string, stepId: string | undefined): AppState {
  return settle(state, proposalId, s => (!stepId || s.id === stepId ? "rejected" : "pending"), "");
}
/** Undo one accepted agent turn as a unit; later student edits to other entities survive. */
export function undoTurn(state: AppState, turn: number): AppState | null {
  const t = state.turns.find(x => x.turn === turn && !x.undone);
  if (!t) return null;
  let board = state.board, notes = state.notes;
  for (const inv of [...t.inverses].reverse()) {
    if (inv.target === "board") board = applyBoardOp(board, inv.op as BoardOp);
    else notes = applyNoteOp(notes, inv.op as NoteOp);
  }
  return { ...state, board, notes, turns: state.turns.map(x => x === t ? { ...x, undone: true } : x) };
}

// ---------- inbox ----------
export function placeInboxCard(state: AppState, f: DemoFixtures, itemId: string): { state: AppState; cardId: string | null } {
  const item = f.inbox.find(x => x.id === itemId), source = item && f.sources.find(s => s.id === item.sourceId);
  if (!item || !source) return { state, cardId: null };
  const cardId = "c-" + itemId;
  if (state.board.items.some(it => it.id === cardId || (it.type === "card" && it.from === itemId))) return { state, cardId: null };
  const slot = freeSlots(state.board)[0];
  const card: BoardItem = { id: cardId, type: "card", x: slot?.x ?? 40, y: slot?.y ?? 900 + state.board.items.length * 8, kind: item.kind,
    courseId: item.courseId, title: item.title, body: item.summary, sourceId: source.id, sourceLabel: "원문 · " + source.label,
    timecode: source.timecode, from: itemId, by: "student" };
  return { state: { ...state, board: applyBoardOp(state.board, { op: "add-item", item: card }) }, cardId };
}
export function clipInboxToNote(state: AppState, f: DemoFixtures, itemId: string): { state: AppState; noteId: string | null } {
  const item = f.inbox.find(x => x.id === itemId), source = item && f.sources.find(s => s.id === item.sourceId);
  if (!item || !source) return { state, noteId: null };
  const note = Object.values(state.notes).find(n => n.courseId === item.courseId && n.kind === "강의 노트") ?? state.notes["lec13"];
  if (!note) return { state, noteId: null };
  const blockId = "clip-" + itemId;
  if (note.blocks.some(b => b.id === blockId)) return { state, noteId: note.id };
  const text = source.highlight ? source.body.slice(source.highlight.start, source.highlight.end) : source.body;
  const excerpt = source.body.split("\n").find(line => line.includes(text)) ?? text;
  const afterId = note.blocks.length > 1 ? note.blocks.at(-2)?.id ?? null : note.blocks.at(-1)?.id ?? null;
  const block: Block = { id: blockId, type: source.kind === "video" ? "segment" : "clip", text: excerpt.replace(/^\[\d+:\d+\]\s*/, ""),
    sourceIds: [source.id], caption: source.label, by: "student", provenance: "original" };
  return { state: { ...state, notes: applyNoteOp(state.notes, { op: "insert", noteId: note.id, afterId, block }) }, noteId: note.id };
}

// ---------- the wrapper ----------
export interface ActionHost {
  readonly state: AppState;
  /** The synthetic story; null on the normal URL (live), where scripted actions refuse honestly. */
  readonly fixtures: DemoFixtures | null;
  commit(next: AppState, scopes: Scope[], source?: "action" | "effect"): void;
  clock(): string;
  /** Core's V-13 study state for the current model (study.confirm refuses while it is 'none'). */
  studyState(): StudyState;
}
export interface Effects {
  openAddMaterial(): void;
  openMaterial(id: string): void;
  openSource(ref: SourceRef): void;
  announce(message: string): void;
  confirm(message: string): boolean;
  later(ms: number, run: () => void): void;
  reducedMotion(): boolean;
  setReviewUrl(state: ReviewState): void;
  newId(): string;
  persistRecord(record: AppState["materials"][number]): boolean;
  removeRecord(id: string): boolean;
  /** Goes to a view (ctx.go); live actions use it to send the student to settings. */
  navigate(view: ViewId): void;
}

/** What a live action says when the story it belongs to has no real source yet. */
const NOT_CONNECTED = {
  propose: "에이전트 제안은 아직 연결 전이에요 · 보드와 노트는 직접 고칠 수 있어요",
  login: "학교 로그인 이어받기는 아직 연결 전이에요 · 설정에서 학생 계정 상태를 확인해요",
  retry: "과목별 다시 수집은 아직 연결 전이에요 · 설정에서 수집을 다시 요청할 수 있어요",
} as const;

export function createActions(host: ActionHost, fx: Effects): Actions {
  const f = host.fixtures;
  const toSettings = (message: string) => { fx.navigate("settings"); fx.announce(message); };
  const set = (patch: Partial<AppState>, scopes: Scope[], source: "action" | "effect" = "action") => host.commit({ ...host.state, ...patch }, scopes, source);
  const materials: Actions["materials"] = {
    openAdd: () => fx.openAddMaterial(),
    open: id => fx.openMaterial(id),
    add(raw) {
      // The 원문 field is the one thing a student must give; a blank title falls back to its first non-blank line.
      if (!raw.body.trim()) throw new Error("원문을 붙여넣어 주세요.");
      const title = raw.title.trim() || (raw.body.split(/\r?\n/).map(line => line.trim()).find(Boolean) ?? "").slice(0, 200);
      const input = { ...raw, course: raw.course.trim(), title };
      analyzeMaterial(input);
      const id = fx.newId(), record = { id, material: input, created: Date.now() };
      const saved = fx.persistRecord(record);
      const s = host.state;
      host.commit({ ...s, materials: [...s.materials, record], unsaved: saved ? s.unsaved : [...s.unsaved, id] }, ["materials"]);
      fx.announce(saved ? "자료를 저장했습니다." : "현재 탭에 자료를 추가했습니다.");
      return { id, saved };
    },
    remove(id) {
      const s = host.state, record = s.materials.find(m => m.id === id);
      if (!record || !fx.confirm("‘" + record.material.title + "’ 자료와 읽음 진도를 삭제할까요?")) return;
      if (!s.unsaved.includes(id) && !fx.removeRecord(id)) return;
      const marks = { ...s.marks }; delete marks[id];
      host.commit({ ...s, materials: s.materials.filter(m => m.id !== id), marks, published: s.published.filter(x => x !== id), unsaved: s.unsaved.filter(x => x !== id) }, ["materials"]);
      fx.announce("자료를 삭제했습니다.");
    },
    setRead(id, unitId, read) {
      const s = host.state, ids = new Set(s.marks[id] ?? []);
      if (read) ids.add(unitId); else ids.delete(unitId);
      host.commit({ ...s, marks: { ...s.marks, [id]: [...ids] } }, ["materials"]);
    },
    publish(id) {
      const s = host.state;
      if (s.published.includes(id)) return;
      host.commit({ ...s, published: [...s.published, id] }, ["materials"]);
      fx.announce(s.unsaved.includes(id) ? "현재 탭의 자료함에 게시했습니다." : "이 버전을 개인 자료함에 게시했습니다.");
    },
  };
  return {
    inbox: {
      markSeen: id => set({ inboxDone: { ...host.state.inboxDone, [id]: "seen" } }, ["inbox"]),
      sendToBoard(id) {
        if (!f) return null;
        const r = placeInboxCard(host.state, f, id);
        host.commit({ ...r.state, inboxDone: { ...r.state.inboxDone, [id]: "board" } }, ["inbox", "board"]);
        return r.cardId;
      },
      sendToNote(id) {
        if (!f) return null;
        const r = clipInboxToNote(host.state, f, id);
        host.commit({ ...r.state, inboxDone: { ...r.state.inboxDone, [id]: "note" } }, ["inbox", "notes"]);
        return r.noteId;
      },
      restore(id) { const done = { ...host.state.inboxDone }; delete done[id]; set({ inboxDone: done }, ["inbox"]); },
    },
    run: {
      confirmLogin() {
        if (!f) return toSettings(NOT_CONNECTED.login);
        if (host.state.handoff !== "waiting") return;
        set({ handoff: "verifying" }, ["run"]);
        // The UI 'done' is not proof: an independent server probe decides (deterministic in the demo).
        fx.later(fx.reducedMotion() ? 300 : 1300, () => {
          set({ handoff: "resumed" }, ["run", "inbox", "calendar"], "effect");
          fx.announce("재개됨 · 멈춘 지점부터 수집을 이어가요");
        });
      },
      retry(courseId) {
        if (!f) return toSettings(NOT_CONNECTED.retry);
        if (host.state.retrying.includes(courseId)) return;
        set({ retrying: [...host.state.retrying, courseId] }, ["run"]);
        fx.later(fx.reducedMotion() ? 300 : 1600, () => {
          set({ retrying: host.state.retrying.filter(x => x !== courseId) }, ["run"], "effect");
          fx.announce((f.courses.find(c => c.id === courseId)?.name ?? "") + " · 본문 단계에서 다시 실패했어요 · 10:00에 자동 재시도");
        });
      },
    },
    todos: {
      setDone(id, done) {
        const ids = new Set(host.state.todosDone);
        if (done) ids.add(id); else ids.delete(id);
        set({ todosDone: [...ids] }, ["todos"]);
      },
      reset: () => set({ todosDone: [] }, ["todos"]),
    },
    calendar: {
      confirm: (id, day, label) => set({ candidates: { ...host.state.candidates, [id]: { day, label } } }, ["calendar"]),
      unconfirm(id) { const c = { ...host.state.candidates }; delete c[id]; set({ candidates: c }, ["calendar"]); },
    },
    plan: {
      move(id, start) {
        const row = f?.plan.rows.find(r => r.kind === "task" && r.id === id);
        if (!row || row.kind !== "task") return;
        const clamped = Math.max(0, Math.min((f?.plan.days.length ?? 0) - row.span, Math.round(start)));
        const who = host.state.plan[id]?.who ?? row.who;
        set({ plan: { ...host.state.plan, [id]: { start: clamped, who } } }, ["plan"]);
      },
      acceptAgent() {
        const plan = { ...host.state.plan }, ids: string[] = [];
        if (!f) return ids;
        for (const r of f.plan.rows) if (r.kind === "task" && (plan[r.id]?.who ?? r.who) === "agent") {
          plan[r.id] = { start: plan[r.id]?.start ?? r.start, who: "me" }; ids.push(r.id);
        }
        set({ plan }, ["plan"]);
        return ids;
      },
      restoreAgent(ids) {
        const plan = { ...host.state.plan };
        if (!f) return;
        for (const r of f.plan.rows) if (r.kind === "task" && ids.includes(r.id)) plan[r.id] = { start: plan[r.id]?.start ?? r.start, who: "agent" };
        set({ plan }, ["plan"]);
      },
      reset: () => set({ plan: {} }, ["plan"]),
    },
    study: {
      toggleRead(i) { const s = host.state.study, read = s.read.includes(i) ? s.read.filter(x => x !== i) : [...s.read, i]; set({ study: { ...s, read } }, ["study"]); },
      toggleCheck(i) { const s = host.state.study, checked = s.checked.includes(i) ? s.checked.filter(x => x !== i) : [...s.checked, i]; set({ study: { ...s, checked } }, ["study"]); },
      confirm(hash) {
        // Confirmation is bound to the draft the student saw (IA: '확인하고 저장' bound to the draft hash), and there
        // must be a draft this run at all (V-13: core's study state, never 'none').
        if (!f || host.studyState() === "none" || hash !== f.study.draftHash) return false;
        set({ study: { ...host.state.study, confirmedHash: hash } }, ["study", "run"]);
        return true;
      },
    },
    board: {
      apply(op) {
        const inverse = invertBoardOp(host.state.board, op);
        const board = applyBoardOp(host.state.board, op);
        if (board !== host.state.board) set({ board }, ["board"]);
        return inverse;
      },
      reset: () => set({ board: structuredClone(f ? f.board : LIVE_BOARD), proposals: host.state.proposals.filter(p => !p.kind.startsWith("board")) }, ["board", "agent"]),
    },
    notes: {
      apply(op) {
        const inverse = invertNoteOp(host.state.notes, op);
        const notes = applyNoteOp(host.state.notes, op);
        if (notes !== host.state.notes) set({ notes }, ["notes"]);
        return inverse;
      },
      reset(noteId) {
        const seed = f?.notes.find(n => n.id === noteId);
        if (seed) set({ notes: { ...host.state.notes, [noteId]: structuredClone(seed) } }, ["notes"]);
      },
    },
    agent: {
      propose(req) {
        if (!f) { fx.announce(NOT_CONNECTED.propose); return null; }
        const s = host.state, p = buildProposal(s, f, req, s.nextTurn, host.clock());
        if (!p) return null;
        set({ proposals: [...s.proposals, p], nextTurn: s.nextTurn + 1 }, ["agent", p.kind.startsWith("board") ? "board" : "notes"]);
        return p;
      },
      accept(pid, stepId) {
        const p = host.state.proposals.find(x => x.id === pid);
        host.commit(acceptProposal(host.state, pid, stepId, host.clock()), ["agent", p?.kind.startsWith("board") ? "board" : "notes"]);
      },
      reject(pid, stepId) {
        const p = host.state.proposals.find(x => x.id === pid);
        host.commit(rejectProposal(host.state, pid, stepId), ["agent", p?.kind.startsWith("board") ? "board" : "notes"]);
      },
      undo(turn) {
        const next = undoTurn(host.state, turn);
        if (!next) return false;
        host.commit(next, ["agent", "board", "notes"]);
        return true;
      },
      pass(id) {
        if (!id || host.state.passed.includes(id)) return;
        set({ passed: [...host.state.passed, id] }, ["agent"]);
      },
    },
    materials,
    openSource: ref => fx.openSource(ref),
    prefs: {
      setOption: (option: OptionId) => set({ prefs: { ...host.state.prefs, option } }, ["prefs"]),
      setTheme: (theme: ThemePref) => set({ prefs: { ...host.state.prefs, theme } }, ["prefs"]),
      setMotion: (motion: MotionPref) => set({ prefs: { ...host.state.prefs, motion } }, ["prefs"]),
    },
    setReview(review) {
      // The normal URL has no synthetic stories to switch between.
      if (!f) return;
      fx.setReviewUrl(review);
      set({ review, handoff: "waiting", retrying: [] }, ["review", "run", "inbox", "calendar", "study"]);
    },
    // The same in both modes: the record is this browser's and mode's own (store.ts keys it by prefix).
    onboarding: { replay: () => onboard({ type: "replay" }), tour: () => onboard({ type: "tour", state: "pending" }) },
  };
  /** Commits the record only when the event changes it (the reducer returns the same object otherwise). */
  function onboard(event: OnboardingEvent) {
    const next = reduceOnboarding(host.state.onboarding, event, Date.now());
    if (next !== host.state.onboarding) set({ onboarding: next }, ["onboarding"]);
  }
}

