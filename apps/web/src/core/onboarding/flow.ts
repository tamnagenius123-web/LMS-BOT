// DP03.3 first-run onboarding: the DOM-free flow (docs/design/ui/v3/ONBOARDING.md). Pure functions only; the stage,
// the gate and the landing (later units) render what these return and write what the reducer returns.
//
// - shouldOnboard: whether the stage opens on this load (the record, the live phase, ?onboarding= and ?state=).
// - reduceOnboarding: every step transition of the browser record, idempotent (same input → same record, and an event
//   that changes nothing returns the very same object, so nothing is written).
// - isOnboardingRecord: the record guard at the storage boundary (store.ts). Only the record's own fields pass, so no
//   login id, password or connection outcome can ride along.
// - gateView: what the connection gate shows for every live phase. The connection state always comes from the live
//   model (livePhase, the connection view) and, after a submit made on this page, from the section's own answer
//   (ConnectionHandle.submission): the gateway stores nothing for an unverified or refused attempt and issues no session,
//   so the phase alone returns to signed-out and cannot say what happened.
// - First collection is the student's explicit click: the gate offers [첫 읽기 시작] and says what it does before the
//   click ('누르면 첫 읽기를 요청해요'); nothing here, and nothing that renders this, requests a collection by itself.
import { collectReason, hasCourse, roundOf } from "../live-model.js";
import type {
  ConnectionSubmission, DataSource, LiveCapabilities, LiveConnection, LivePhase, MascotPose, OnboardingPick, OnboardingRecord, OnboardingStep,
  StudentConnectionView, StudentOverview,
} from "../types.js";

// ---------- the record ----------
const STEPS: readonly OnboardingStep[] = ["arrive", "body", "video", "board", "gate", "done"];
const EXITS: readonly NonNullable<OnboardingRecord["exit"]>[] = ["connect", "later", "returning"];
const PICKS: readonly OnboardingPick[] = ["this-week", "next-week"];
const RECORD_KEYS = ["v", "step", "completed", "skipped", "exit", "example", "tour", "updatedAt"] as const;
const EXAMPLE_KEYS = ["pick", "boarded"] as const;

export function freshRecord(now: number): OnboardingRecord {
  return { v: 1, step: "arrive", completed: false, skipped: false, exit: null, example: { pick: null, boarded: false }, tour: "pending", updatedAt: now };
}

const isObj = (v: unknown): v is Record<string, unknown> => typeof v === "object" && v !== null && !Array.isArray(v);
const exactKeys = (o: Record<string, unknown>, keys: readonly string[]) => Object.keys(o).length === keys.length && keys.every(k => Object.hasOwn(o, k));
const oneOf = <T>(list: readonly T[], v: unknown): v is T => (list as readonly unknown[]).includes(v);

/** The record's own fields and nothing else; every value is enumerated (no free text can be stored). `done` is
 *  always completed. */
export function isOnboardingRecord(v: unknown): v is OnboardingRecord {
  if (!isObj(v) || !exactKeys(v, RECORD_KEYS)) return false;
  const ex = v.example;
  return v.v === 1 && oneOf(STEPS, v.step) && typeof v.completed === "boolean" && (v.step !== "done" || v.completed)
    && typeof v.skipped === "boolean" && (v.exit === null || oneOf(EXITS, v.exit))
    && isObj(ex) && exactKeys(ex, EXAMPLE_KEYS) && (ex.pick === null || oneOf(PICKS, ex.pick)) && typeof ex.boarded === "boolean"
    && (v.tour === "pending" || v.tour === "done") && typeof v.updatedAt === "number" && Number.isFinite(v.updatedAt) && v.updatedAt >= 0;
}

/** A phase that means the student has a connection (a stored one, whatever its state): verified, unverified, rejected,
 *  needs-user, reauth. Signed-out, an unreadable state and checking are not. */
const CONNECTED: ReadonlySet<LivePhase> = new Set<LivePhase>(["verified", "unverified", "rejected", "needs-user", "reauth"]);
export function hasConnection(phase: LivePhase | null): boolean { return phase !== null && CONNECTED.has(phase); }

// ---------- first-run decision (SPEC §3.3) ----------
/** How long a first live visit waits for the first answer before it opens 00 anyway (00 is true for everyone). It
 *  counts from boot(), which live/boot.ts already delays by up to 800 ms. */
export const LIVE_WAIT_MS = 2500;

export interface OnboardingInput {
  mode: DataSource;
  record: OnboardingRecord | null;
  /** location.search of this load. */
  search: string;
  /** Live: livePhase(source.snapshot()); null (or ignored) in preview. */
  phase: LivePhase | null;
  /** Live: ms since boot(). */
  waited: number;
}
/** show: open the stage at `step` (`resume`: draw that step's end state statically, never replay the build-up).
 *  wait: decide again in `ms` (or on the next live answer). returning: an already-connected student; write the
 *  'returning' event and show nothing. land: a submit made here, now connected; draw the landing statically.
 *  none: nothing to show on this load. */
export type OnboardingDecision =
  | { kind: "show"; step: Exclude<OnboardingStep, "done">; resume: boolean }
  | { kind: "wait"; ms: number }
  | { kind: "returning" }
  | { kind: "land" }
  | { kind: "none" };

/** URL parameters apply to this load only and never change the record (like ?drop=): ?onboarding=0 never shows (checks,
 *  review), ?onboarding=1 replays from 00 whatever the record says, and a preview review state (?state=) never shows.
 *  0 wins over 1, and an explicit 1 wins over ?state=. */
export function shouldOnboard({ mode, record, search, phase, waited }: OnboardingInput): OnboardingDecision {
  const params = new URLSearchParams(search), asked = params.getAll("onboarding");
  if (asked.includes("0")) return { kind: "none" };
  if (asked.includes("1")) return { kind: "show", step: "arrive", resume: false };
  if (params.has("state") || record?.completed) return { kind: "none" };
  const show: OnboardingDecision = { kind: "show", step: record && record.step !== "done" ? record.step : "arrive", resume: record !== null };
  if (mode === "preview") return show;
  const p = phase ?? "checking";
  if (p === "checking") return waited < LIVE_WAIT_MS ? { kind: "wait", ms: LIVE_WAIT_MS - waited } : show;
  if (p === "signed-out" || p === "server-unavailable") return show;
  return record?.step === "gate" && record.exit === "connect" ? { kind: "land" } : { kind: "returning" };
}

// ---------- reducer (SPEC §4) ----------
export type OnboardingEvent =
  /** The stage opens: writes the fresh record once (a resume keeps the stored one). */
  | { type: "open" }
  /** [예시로 먼저 보기] → body, [다음] → video / board, [내 수업으로 채우기] → gate; only one step forward. */
  | { type: "advance"; to: "body" | "video" | "board" | "gate" }
  /** 00 [바로 학교 계정 연결]. */
  | { type: "connect-now" }
  /** 02: a candidate chip, [다시 고르기] or [고르지 않고 다음] (null). */
  | { type: "pick"; pick: OnboardingPick | null }
  /** 03: [휴강 카드 보드에 올려 보기] (true) or the toast's [되돌리기] (false). */
  | { type: "board"; boarded: boolean }
  /** The section's form was submitted inside the gate (whatever the outcome). */
  | { type: "submitted" }
  /** [건너뛰기] or Esc in 00–03 (at the gate it is 나중에 연결). `connected`: the student has a connection now
   *  (hasConnection), so the run's exit is 'returning', never 'later'. */
  | { type: "skip"; connected?: boolean }
  /** The gate's [나중에 연결]. */
  | { type: "later"; connected?: boolean }
  /** The landing starts from the gate (A, B or C, or a static landing after a reload). */
  | { type: "land"; connected?: boolean }
  /** An already-connected student: never shown. */
  | { type: "returning" }
  /** The landing's tour: offered again (actions.onboarding.tour) or finished/folded. */
  | { type: "tour"; state: OnboardingRecord["tour"] }
  /** Plays again from 00 (actions.onboarding.replay, [처음부터]); a completed record stays completed. */
  | { type: "replay" };

const BEFORE: Record<"body" | "video" | "board" | "gate", OnboardingStep> = { body: "arrive", video: "body", board: "video", gate: "board" };
type Fields = Partial<Omit<OnboardingRecord, "v" | "updatedAt">>;

/** The record with `fields`, or the record itself when they change nothing (no write, same object). */
function patch(r: OnboardingRecord, fields: Fields, now: number): OnboardingRecord {
  const next: OnboardingRecord = { ...r, ...fields };
  const same = (Object.keys(fields) as (keyof Fields)[]).every(k => JSON.stringify(next[k]) === JSON.stringify(r[k]));
  return same ? r : { ...next, updatedAt: now };
}
const DONE = { step: "done", completed: true } as const;
/** How a run that reached done ended: a submit made here stays a fact; a student who has a connection is 'returning'
 *  (an older run's 'later' is not this run's); otherwise 나중에. */
const exitOf = (r: OnboardingRecord, connected: boolean | undefined): NonNullable<OnboardingRecord["exit"]> =>
  r.exit === "connect" ? "connect" : connected ? "returning" : "later";

function transition(r: OnboardingRecord, e: OnboardingEvent, now: number): OnboardingRecord {
  switch (e.type) {
    case "open": return r;
    case "advance": return r.step === BEFORE[e.to] ? patch(r, { step: e.to }, now) : r;
    case "connect-now": return r.step === "arrive" ? patch(r, { step: "gate", skipped: true }, now) : r;
    case "pick": return r.step === "video" ? patch(r, { example: { ...r.example, pick: e.pick } }, now) : r;
    case "board": return r.step === "board" ? patch(r, { example: { ...r.example, boarded: e.boarded } }, now) : r;
    case "submitted": return r.step === "gate" ? patch(r, { exit: "connect" }, now) : r;
    case "skip":
      if (r.step === "gate") return transition(r, { type: "later", connected: e.connected }, now);
      return r.step === "done" ? r : patch(r, { ...DONE, skipped: true, exit: e.connected ? "returning" : "later" }, now);
    // A submit made here stays a fact whatever exit follows it.
    case "later": return r.step === "gate" ? patch(r, { ...DONE, exit: exitOf(r, e.connected) }, now) : r;
    case "land": return r.step === "gate" ? patch(r, { ...DONE, exit: exitOf(r, e.connected) }, now) : r;
    case "returning": return r.completed ? r : patch(r, { ...DONE, exit: "returning", tour: "done" }, now);
    case "tour": return r.completed ? patch(r, { tour: e.state }, now) : r;
    case "replay": return patch(r, { step: "arrive", skipped: false, example: { pick: null, boarded: false }, tour: "pending" }, now);
  }
}

/** The next record. Without a record, `open` and `replay` start a fresh one and every other event applies to a fresh one
 *  only if it changes it (so a stray event never creates a record). */
export function reduceOnboarding(record: OnboardingRecord | null, event: OnboardingEvent, now: number): OnboardingRecord | null {
  if (record) return transition(record, event, now);
  const fresh = freshRecord(now);
  if (event.type === "open" || event.type === "replay") return fresh;
  const next = transition(fresh, event, now);
  return next === fresh ? null : next;
}

// ---------- the dock's progress (one bar of four: 본문 · 영상 · 고르기 · 연결) ----------
export interface DockProgress { chip: string | null; cells: ("done" | "on" | "todo")[] }
const BEAT: Record<OnboardingStep, { at: number; chip: string | null }> = {
  arrive: { at: -1, chip: null }, body: { at: 0, chip: "1/3 · 제목 말고 본문" }, video: { at: 1, chip: "2/3 · 영상에서만 나온 말" },
  board: { at: 2, chip: "3/3 · 너는 고르기만" }, gate: { at: 3, chip: "연결" }, done: { at: 4, chip: null },
};
/** 바로 연결 (skipped at the gate) leaves the beats unseen: they stay 'todo'. */
export function dockProgress(r: OnboardingRecord): DockProgress {
  const { at, chip } = BEAT[r.step], unseen = r.skipped && r.step === "gate";
  return { chip, cells: [0, 1, 2, 3].map(i => i < at ? (unseen ? "todo" : "done") : i === at ? "on" : "todo") };
}

// ---------- the gate (SPEC §3.5, §4.5 as the code reads today) ----------
export type GateStepState = "todo" | "run" | "done" | "fail" | "later" | "unknown";
/** ① 학교 로그인 확인 → ② 시간표에서 과목 찾기 → ③ 공지 본문 읽기. A cell changes only on a real answer (no timer,
 *  no percent); ③ is '준비 중' while LIVE_CAPABILITIES.notices is false. */
export interface GateStep { label: string; state: GateStepState; note: string }
/** `aux`: the server's own words (verbatim, may be English), shown as secondary detail only, never as the status.
 *  `trust`: the block next to the form that says who runs the site and what happens to the password (TRUST). */
export interface GateLine { text: string; aux: boolean; trust?: boolean }
export type GateAction = "first-read" | "open-form" | "land";
export interface GateView {
  chip: string;
  title: string;
  lines: GateLine[];
  steps: GateStep[];
  pose: MascotPose;
  /** The status chip next to the mascot, in the existing words (작업 중 · 나를 기다림 · 완료 · 확인 중 · 오류 · …). */
  word: string;
  /** What the student does next: fill the section's form, press `primary`, use the section's own button, wait for the
   *  next answer, or nothing (landing A starts by itself). */
  next: "form" | "primary" | "section" | "wait" | "land";
  /** Open the section's form (ConnectionHandle.openForm) when this view first shows. */
  form: boolean;
  /** The gate's one primary button: first-read → handle.collect() (the only caller), open-form → handle.openForm(),
   *  land → the landing. */
  primary: { action: GateAction; label: string } | null;
  /** The dock's other button: [나중에 연결] before a connection, [오늘로 가기] once there is one (or it cannot be read). */
  exit: { action: "later" | "land"; label: string } | null;
  /** auto: landing A starts by itself; button: only through the one land button; false: the gate stays. */
  canLand: "auto" | "button" | false;
}
export interface GateContext {
  /** ConnectionHandle.submission(): the last submit from this page, null before any. */
  submission: ConnectionSubmission | null;
  /** The first read was asked for on this page (either button: [첫 읽기 시작] or the section's own 수집 시작) and is in
   *  flight or its answer is being read again (gate-sheet.ts createGateMemory). */
  requested: boolean;
  /** That first read was answered and the server still says not_started: it did not go through (gate-sheet.ts
   *  firstReadAfter 'missed'). The gate says so and offers the click again. */
  missed?: boolean;
  /** A collect of the section is in flight (ConnectionHandle.collecting), whichever button sent it. Where the way on was
   *  the section's own retry (blocked, failed courses, a committed record without its round) the gate says a re-read is
   *  being asked for, never '다시 시도는 아래 …' beside the section's '수집 중이에요.' (repair r4, gate-6). */
  collecting?: boolean;
}

const CHIP = "학교 계정 연결 · 한 번만";
const LABELS = ["학교 로그인 확인", "시간표에서 과목 찾기", "공지 본문 읽기"] as const;
const LATER = { action: "later", label: "나중에 연결" } as const;
const TO_TODAY = { action: "land", label: "오늘로 가기" } as const;
const FIRST_READ = { action: "first-read", label: "첫 읽기 시작" } as const;
const REOPEN = { action: "open-form", label: "다시 연결하기" } as const;
const WAITING = { pose: "waiting-you", word: "나를 기다림" } as const;
const READING = { pose: "reading", word: "작업 중" } as const;
const OOPS = { pose: "oops", word: "오류" } as const;

/** Next to the form, before a password is typed: who runs the site and what happens to the password. Facts only, each
 *  read in the code: README.md:3 (a contest entry); student-connect.ts submitStudentConnection (POST
 *  /api/student/connect, same origin); workers/gateway/src/student-connection.ts handleStudentConnect (verify first; an
 *  unverified attempt writes no secret, identity or session; a verified one is sealed); packages/vault/src/credentials.ts
 *  CredentialVault.store (AES-256-GCM, the data key wrapped by the deployment's master key); gateway
 *  durable/student-connection.ts (the password never appears in the record, a readback or across the RPC boundary;
 *  disconnect revokes the credential and deletes the record) and handleStudentDisconnect. Nothing here says which school
 *  host is logged into: no code binds one yet (LMS_VERIFY is not wired). 설정 · 학생 계정 exists only once connected
 *  (signed out, the stage and the sheet have no such entry), so the line says 연결한 뒤에는 (repair r3 D3). Nothing says
 *  when the server decrypts the password: no bound code does it yet (the collector's STUDENT_COLLECTION_SOURCE is an
 *  unbound port), so no such clause is added (r3 D4). */
export const TRUST = [
  "LMS-BOT은 바이브코딩 대회 출품작이에요 · 숭실대 공식 서비스가 아니에요",
  "비밀번호는 학교 로그인을 확인하려고 이 사이트 서버로 보내요 · 확인되면 서버의 키로 암호화해 보관하고, 확인되지 않으면 아무것도 저장하지 않아요",
  "저장된 비밀번호는 화면이나 응답에 다시 나오지 않아요 · 연결한 뒤에는 설정 · 학생 계정의 [연결 해제]로 언제든 지울 수 있어요",
] as const;
const TRUST_LINE: GateLine = { text: TRUST.join("\n"), aux: false, trust: true };

type Cell = { state: GateStepState; note: string };
const cell = (state: GateStepState, note = ""): Cell => ({ state, note });
const main = (text: string): GateLine => ({ text, aux: false });
/** A refused login (verification rejected): what the school's answer means, in plain words. The section beside it
 *  already shows the school's own reason (or its fallback) verbatim, so the gate repeats neither (r3 D5). */
const REFUSED = main("학교가 이 아이디와 비밀번호로는 로그인을 받지 않았어요 · 아이디와 비밀번호를 다시 확인해 주세요");
/** A server reason as an auxiliary line, or our own sentence when the server gave none. */
const why = (reason: string | null, fallback: string | null = null): GateLine[] => reason ? [{ text: reason, aux: true }] : fallback ? [main(fallback)] : [];

interface Draft {
  title: string; lines: GateLine[]; cells: [Cell, Cell, Cell]; pose: MascotPose; word: string; next: GateView["next"];
  form?: boolean; primary?: GateView["primary"]; exit?: GateView["exit"];
}
function gate(d: Draft): GateView {
  const primary = d.primary ?? null, exit = d.exit ?? null;
  const canLand = d.next === "land" ? "auto" : primary?.action === "land" || exit?.action === "land" ? "button" : false;
  // Wherever the form is the way on (it opens by itself, or [다시 연결하기] opens it), the trust block sits beside it.
  const lines = d.form || primary?.action === "open-form" ? [...d.lines, TRUST_LINE] : d.lines;
  return { chip: CHIP, title: d.title, lines, steps: d.cells.map((c, i) => ({ label: LABELS[i]!, ...c })), pose: d.pose, word: d.word,
    next: d.next, form: d.form ?? false, primary, exit, canLand };
}

/** ③: 준비 중 while the server cannot read notices; once it can, 결과 모름 after a read was asked for. */
const noticeCell = (caps: LiveCapabilities, asked: boolean): Cell =>
  !caps.notices ? cell("later", "준비 중") : asked ? cell("unknown", "읽기 요청함 · 결과 모름") : cell("todo");
const timetableTodo = (caps: LiveCapabilities): Cell => caps.timetable ? cell("todo") : cell("later", "준비 중");
/** ② from the overview: never a bare 0 (a ready timetable without courses says so in words). */
function timetableCell(o: StudentOverview | null, caps: LiveCapabilities, asked: boolean): Cell {
  if (!caps.timetable) return cell("later", "준비 중");
  if (o === null) return cell("run", "시간표 확인 중");
  switch (o.status) {
    case "ready": return o.courses.length ? cell("done", `${o.courses.length}과목`) : cell("done", "과목 없음");
    case "awaiting_collection": return asked ? cell("unknown", "요청함 · 결과 모름") : cell("todo", "누르면 시작");
    default: return cell("fail", "읽지 못함");
  }
}
/** What the first read shows and what is '준비 중', from LIVE_CAPABILITIES only (SPEC's '지금 바로 보이는 것': with the
 *  explicit first-read button, nothing shows before that read). */
function capabilityLines(caps: LiveCapabilities): GateLine[] {
  const now = [caps.timetable ? "내 시간표(과목·요일·교시)" : null, caps.notices ? "공지 본문" : null, caps.deadlines ? "마감 날짜 후보(확인 전)" : null].filter((x): x is string => x !== null);
  const later = [caps.notices ? null : "공지 본문 읽기", caps.deadlines ? null : "마감 읽기"].filter((x): x is string => x !== null);
  return [main(`첫 읽기로 보이는 것 · ${now.length ? now.join(" · ") : "아직 없어요"}`),
    ...later.length ? [main(`준비 중 · ${later.join(" · ")}`)] : []]; // no time word: nothing backs one (r3 D6)
}

function requesting(caps: LiveCapabilities): GateView {
  return gate({ title: "첫 읽기를 요청하고 있어요", lines: [main("답이 오면 이 자리에서 이어서 보여 줘요")],
    cells: [cell("done", "확인됨"), cell("run", "요청 중"), noticeCell(caps, true)], ...READING, next: "wait", exit: TO_TODAY });
}
/** The section's own retry running (GateContext.collecting): no new request of the gate's, the section's own. */
function rereading(caps: LiveCapabilities): GateView {
  return gate({ title: "다시 읽기를 요청하고 있어요", lines: [main("답이 오면 이 자리에서 이어서 보여 줘요")],
    cells: [cell("done", "확인됨"), cell("run", "요청 중"), noticeCell(caps, true)], ...READING, next: "wait", exit: TO_TODAY });
}

/** A verified connection: in the needs' order of recovery (live-model needsFor), then the timetable. */
function verifiedGate(v: StudentConnectionView, o: StudentOverview | null, caps: LiveCapabilities, at: GateContext): GateView {
  const { requested, missed = false, collecting = false } = at;
  const col = v.collection, round = roundOf(col), asked = requested || col.status === "committed";
  const login = cell("done", "확인됨"), notices = noticeCell(caps, asked), table = timetableCell(o, caps, asked);
  if (col.fault === "reauth_required" || (!round?.retained && hasCourse(round, "awaiting-auth"))) return gate({ title: "학교 로그인을 다시 확인해 주세요",
    lines: [main("읽으려면 학교 로그인을 다시 확인해야 해요 · 확인해도 읽기가 저절로 시작되지는 않아요")],
    cells: [cell("fail", "다시 확인 필요"), table, notices], ...WAITING, next: "form", form: true, exit: TO_TODAY });
  if (col.status === "blocked" && (!round || round.retained)) {
    if (collecting) return rereading(caps);
    const said = collectReason(col.reason, col.fault);
    return gate({ title: "읽기가 막혔어요",
      lines: [main(round ? "이전에 저장된 결과는 그대로예요 · 다시 시도는 아래 연결 구역에서 직접 할 수 있어요" : "아직 읽은 것은 없어요 · 다시 시도는 아래 연결 구역에서 직접 할 수 있어요"),
        ...said === col.reason ? why(said) : [main(said)]],
      cells: [login, cell("fail", "막힘"), notices], ...OOPS, next: "primary", primary: TO_TODAY });
  }
  if (hasCourse(round, "failed")) return collecting ? rereading(caps) : gate({ title: round!.result.status === "failed" ? "읽기를 마치지 못했어요" : "읽지 못한 과목이 있어요",
    lines: [main("이미 저장된 자료는 유지돼요 · 실패한 과목은 아래 연결 구역에서 다시 읽을 수 있어요")],
    cells: [login, table, notices], ...OOPS, next: "primary", primary: TO_TODAY });
  if (col.status === "not_started") {
    if (requested) return requesting(caps);
    // The first read was answered and the server still says not_started: it did not go through. Each retry is a click.
    if (missed) return gate({ title: "첫 읽기가 시작되지 않았어요",
      lines: [main("요청이 처리되지 않아 아직 아무것도 가져오지 않았어요"), main("다시 누르면 첫 읽기를 요청해요 · 누를 때마다 한 번만 요청해요")],
      cells: [login, table, notices], ...OOPS, next: "primary", primary: FIRST_READ, exit: TO_TODAY });
    return gate({ title: "학교 로그인을 확인했어요",
      lines: [main("누르면 첫 읽기를 요청해요 · 누르기 전에는 학교 LMS에서 아무것도 가져오지 않아요"), ...capabilityLines(caps)],
      cells: [login, table, notices], ...WAITING, next: "primary", primary: FIRST_READ, exit: TO_TODAY });
  }
  // committed with no stored round (a record from before collection results were kept, #843): the dispatch was taken,
  // nothing says what it read. The section says '이전 수집 결과를 확인할 수 없어요. 다시 수집해 주세요.'; the gate
  // agrees and points at its [다시 수집] — never 완료, never 작업 중.
  if (col.status === "committed" && !round) return collecting ? rereading(caps) : gate({ title: "이전 읽기 결과를 확인할 수 없어요",
    lines: [main("읽기를 요청한 기록은 있지만 저장된 결과가 없어요 · 확인되기 전에는 다 읽었다고 하지 않아요"),
      main("다시 읽으려면 아래 연결 구역의 [다시 수집]을 직접 눌러요")],
    cells: [login, table, notices], ...WAITING, next: "section", exit: TO_TODAY });
  if (o === null) return gate({ title: "학교 로그인을 확인했어요", lines: [main("시간표를 읽는 중이에요 · 답이 오면 이 자리에서 이어서 보여 줘요")],
    cells: [login, table, notices], ...READING, next: "wait", exit: TO_TODAY });
  if (o.status === "awaiting_collection") return gate({ title: "읽기를 요청했어요",
    lines: [main("아직 저장된 시간표가 없어요 · 저장되면 '오늘'에 내 과목이 나타나요")],
    cells: [login, table, notices], ...READING, next: "primary", primary: TO_TODAY });
  if (o.status === "ready") {
    const n = o.courses.length;
    return gate({ title: n ? "내 시간표를 찾았어요" : "시간표를 읽었어요", lines: [main(n ? `시간표에서 ${n}과목을 찾았어요` : "시간표에 과목이 없어요"), ...capabilityLines(caps)],
      cells: [login, table, notices], pose: "done", word: "완료", next: "land" });
  }
  return gate({ title: "시간표를 읽지 못했어요", lines: [main("지금은 시간표를 읽을 수 없어요 · 미리보기 데이터로 대신 보여 주지 않아요")],
    cells: [login, table, notices], ...OOPS, next: "primary", primary: TO_TODAY });
}

/** No session (signed-out, unreadable, or still checking): a submit made on this page decides first, because the
 *  phase returns to signed-out after an unverified or refused attempt (and passes through checking and a transient
 *  server-unavailable on the way); then a first read in flight; then the phase. */
function noSessionGate(phase: "signed-out" | "server-unavailable" | "checking", at: GateContext, caps: LiveCapabilities): GateView {
  const todo = timetableTodo(caps), notices = noticeCell(caps, false), sub = at.submission;
  if (sub?.pending) return gate({ title: "학교 로그인을 확인하고 있어요", lines: [main("답이 오면 이 자리에서 바로 알려 줘요")],
    cells: [cell("run", "확인 중"), todo, notices], pose: "reading", word: "확인 중", next: "wait", exit: LATER });
  const answer = sub?.answer, reason = answer?.verification.reason ?? null;
  if (answer) {
    if (answer.state === "failed" || answer.verification.status === "rejected") return gate({ title: "학교 로그인이 거부됐어요",
      lines: [REFUSED, main("이번 시도는 저장되지 않았어요")],
      cells: [cell("fail", "거부됨"), todo, notices], ...WAITING, next: "form", form: true, exit: LATER });
    if (answer.state === "needs_user_action" || answer.verification.status === "needs_user_action") return gate({ title: "학교 확인이 한 번 더 필요해요",
      lines: [main("학교 로그인 페이지에서 추가 확인을 마친 뒤 다시 연결해 주세요 · 이번 시도는 저장되지 않았어요"), ...why(reason)],
      cells: [cell("fail", "직접 확인 필요"), todo, notices], ...WAITING, next: "primary", primary: REOPEN, exit: LATER });
    if (answer.verification.status !== "verified") return gate({ title: "이번 연결은 아직 확인되지 않았어요",
      lines: [main("이번 연결 시도는 저장되지 않았고 아직 아무것도 읽지 않았어요"),
        main("학교 로그인을 확인할 수 있게 되면 '오늘' 맨 위 '필요해요'에서 다시 연결할 수 있어요"), ...why(reason)],
      cells: [cell("fail", "확인 불가"), todo, notices], pose: "oops", word: "로그인 확인 불가", next: "primary", primary: TO_TODAY });
    // verified: the session exists; the phase is still catching up. A first read already asked for in that gap (the
    // section's own 수집 시작 beside this answer, repair r4 gate-2) is what runs.
    if (phase !== "signed-out") return at.requested ? requesting(caps) : gate({ title: "학교 로그인을 확인했어요", lines: [main("시간표를 읽는 중이에요 · 답이 오면 이 자리에서 이어서 보여 줘요")],
      cells: [cell("done", "확인됨"), cell("run", "시간표 확인 중"), notices], ...READING, next: "wait", exit: TO_TODAY });
  }
  if (at.requested && phase === "checking") return requesting(caps);
  switch (phase) {
    case "signed-out": return gate({ title: "이제 내 수업으로 채워 볼까요?",
      lines: [main("연결은 학교 로그인만 확인해요 · 연결한 뒤 [첫 읽기 시작]을 누르기 전에는 읽지 않아요 · 과제 제출은 하지 않아요"),
        ...capabilityLines(caps)],
      cells: [cell("todo"), todo, notices], ...WAITING, next: "form", form: true, exit: LATER });
    case "server-unavailable": return gate({ title: "서버가 지금 답하지 않아요",
      lines: [main("확인되기 전에는 아무것도 추측해서 보여 주지 않아요 · 아래 연결 구역에서 다시 확인할 수 있어요")],
      cells: [cell("unknown", "모름"), todo, notices], pose: "oops", word: "서버 확인 불가", next: "section", exit: TO_TODAY });
    case "checking": return gate({ title: "연결 상태를 확인하고 있어요", lines: [main("답이 오기 전에는 아무것도 추측해서 보여 주지 않아요")],
      cells: [cell("run", "확인 중"), todo, notices], pose: "reading", word: "확인 중", next: "wait", exit: LATER });
  }
}

/** What the gate shows: one exhaustive switch over every live phase. Stored phases (rejected, needs-user, reauth,
 *  unverified, verified) are the server's truth and decide; without a session, this page's submit decides (see
 *  noSessionGate). Server reasons appear only as auxiliary lines. */
export function gateView(phase: LivePhase, connection: LiveConnection, overview: StudentOverview | null, caps: LiveCapabilities,
  at: GateContext = { submission: null, requested: false }): GateView {
  const v = typeof connection === "object" && connection !== null ? connection : null, reason = v?.verification.reason ?? null;
  const todo = timetableTodo(caps), notices = noticeCell(caps, false);
  switch (phase) {
    case "verified": return v ? verifiedGate(v, overview, caps, at) : noSessionGate("checking", at, caps);
    case "rejected": return gate({ title: "학교 로그인이 거부됐어요",
      lines: [REFUSED, main("다시 연결하기 전에는 아무것도 읽지 않아요")],
      cells: [cell("fail", "거부됨"), todo, notices], ...WAITING, next: "form", form: true, exit: LATER });
    case "needs-user": return gate({ title: "학교 확인이 한 번 더 필요해요",
      lines: [main("로그인을 마치기 전에는 시간표와 공지를 읽지 않아요"), ...why(reason, "학교 로그인 페이지에서 추가 확인이 필요해요")],
      cells: [cell("fail", "직접 확인 필요"), todo, notices], ...WAITING, next: "primary", primary: REOPEN, exit: LATER });
    case "reauth": return gate({ title: "LMS 연결이 만료됐어요 · 다시 인증해 주세요", lines: [main("다시 인증하기 전에는 시간표를 표시하지 않아요")],
      cells: [cell("fail", "만료됨"), todo, notices], ...WAITING, next: "form", form: true, exit: LATER });
    // Only a stored connection (a sealed credential) reaches this phase, so '저장돼 있' is true here, and only here.
    case "unverified": return gate({ title: "학교 로그인을 아직 확인하지 못했어요",
      lines: [main("로그인 정보는 저장돼 있지만 지금은 학교 로그인을 확인할 수 없어요 · 확인되기 전에는 아무것도 읽지 않아요"),
        main("확인되면 '오늘' 맨 위 '필요해요'에서 이어서 할 수 있어요"), ...why(reason)],
      cells: [cell("fail", "확인 불가"), todo, notices], pose: "oops", word: "로그인 확인 불가", next: "primary", primary: TO_TODAY });
    case "signed-out": case "server-unavailable": case "checking": return noSessionGate(phase, at, caps);
  }
}

/** The preview's gate: no real account exists here, so the form slot holds the preview's not-connected notice
 *  (context.ts previewNotice: 미리보기는 실제 학생 계정과 연결되지 않아요 … 실제 계정은 일반 주소에서 연결해요), which
 *  these lines do not repeat, and the one button continues into the example workspace (landing C). Never '연결됨'. */
export function previewGateView(caps: LiveCapabilities): GateView {
  return gate({ title: "이제 내 수업으로 채워 볼까요?",
    lines: [main("여기부터는 예시 워크스페이스로 이어서 볼 수 있어요")],
    cells: [cell("todo"), timetableTodo(caps), noticeCell(caps, false)], ...WAITING, next: "primary",
    primary: { action: "land", label: "예시 워크스페이스로 계속" } });
}
