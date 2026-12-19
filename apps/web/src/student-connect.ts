import { mountSignOut } from "./sign-out.js";
import type { StudentCollectionResult } from "../../../packages/contracts/src/student-collection.js";
import { parseStudentCollectionResult } from "../../../packages/contracts/src/student-collection-result.js";
import { isCollectionFault, type CollectionFault } from "../../../packages/contracts/src/collection.js";
import type { HandoffView } from "../../../packages/contracts/src/login-handoff.js";
import { loadLoginHandoff, requestLoginHandoff, type HandoffAction } from "./live/login-handoff.js";
import { kstStamp } from "./core/kst.js";

// BE07: the student account connection surface of the live workspace —
// the entry the 2026-11-30 live E2E measurement found missing. The
// gateway's connection endpoints seal the submitted LMS credential and
// issue the app session only after verification. This module is their client and
// renders the connection state machine exactly as the server reports
// it. Nothing here invents a state: a sealed-but-unverified connection
// reads as unverified, a school refusal carries its reason verbatim,
// and a failed read says the state could not be checked rather than
// claiming the account is unconnected. The password exists only in the
// form field and the submit body — it is never stored, rendered back,
// or kept after the submit.

export type VerificationStatus = "verified" | "rejected" | "needs_user_action" | "unavailable";
export type CollectionStatus = "not_started" | "blocked" | "committed";

export interface StudentConnectionView {
  state: "unconnected" | "connected" | "failed" | "needs_user_action";
  loginId: string | null;
  credential: "sealed" | "absent";
  verification: { status: VerificationStatus; reason: string | null };
  collection: { status: CollectionStatus; reason: string | null; fault?: CollectionFault; result?: StudentCollectionResult };
  updatedAt: string | null;
}

/** What the last submit from this page came back with, without the login id (DP03.3). The gateway stores nothing for an
 *  unverified or refused attempt and issues no session, so the live phase returns to signed-out after it; this is the
 *  only way the onboarding gate can tell such an attempt from none. Memory only; never persisted. */
export interface ConnectionSubmission {
  /** The submit request is still in flight. */
  pending: boolean;
  /** The server's view of the attempt (state and verification only); null while pending, or when the answer carried no
   *  view (invalid input, a failed request, a recovery status such as sign_in_required). */
  answer: (Pick<StudentConnectionView, "state" | "verification"> & {
    /** U72: true only when this answer is a verified connection for the same login as the last verified connected view
     *  this page read (kept even after an expired session's read forgets it). False when unknown or different. The login
     *  id itself never leaves this module, so callers learn only "same student or not". This module always sets it;
     *  absent (a caller's own fixture) reads as false. */
    sameAccount?: boolean;
  }) | null;
}

/** The connection section's handle for core's onboarding gate (DP03.3). Defined here, next to the form it drives; core
 *  re-exports it (core/types.ts). Every method does what the section's own buttons already do; nothing new is drawn,
 *  asked or sent. */
export interface ConnectionHandle {
  /** #live-connection: the only place the form (and the app's only password field) lives. Core moves this node into the
   *  gate and back; it is never re-mounted. */
  readonly section: HTMLElement;
  /** Same as the section's 계정 연결 / 다시 연결하기: opens the form (the section fills the id as it does today; the
   *  password field stays empty) and focuses the id field. A form that is already open is left as it is (what the
   *  student typed, an error it shows, and the focus), so a gate repaint never wipes it. Core calls it only where the
   *  gate says the form is the next step. `preventScroll` (the stage's gate, DP03.3 repair r5): the focus leaves the
   *  scroll where it is, because the stage places the gate itself (its title and trust block first). */
  openForm(options?: { preventScroll?: boolean }): void;
  /** Same as the form's 취소: hides the form and empties the password field and the form's error. Core calls it whenever
   *  the gate closes, so a password typed in the gate never waits in the page for its next opening (the browser never
   *  holds or replays a credential). While a submit is in flight it only empties the password field (the student may
   *  have retyped it while waiting) and leaves the form's visibility and error to the answer. */
  closeForm(): void;
  /** Same as the section's 수집 시작: POST /api/student/collect once. Returns false, sending nothing, while another
   *  request of the section is in flight. Core calls it only from the student's own click on [첫 읽기 시작], never by
   *  itself: a collection costs money. */
  collect(): boolean;
  /** A collect request of the section is in flight, sent by its own 수집 시작 or by collect(): the gate's [첫 읽기 시작]
   *  and the section's button send the same request, so the gate reads this to say what is running whichever was used. */
  collecting(): boolean;
  /** How many collect requests the section has sent on this page (its own 수집 시작 · 다시 수집 · 수집 다시 시도, or
   *  collect()), counted as each goes out. The gate compares it between live changes, so a request it never saw in
   *  flight (pressed while no gate was open, or answered before the gate repainted) still counts as sent. */
  collectsSent(): number;
  /** The last submit from this page; null before any, and again from the moment 연결 해제 starts (the account that answer
   *  spoke for is being removed, so it is never read as the current state). */
  submission(): ConnectionSubmission | null;
  /** Same as the section's 다시 확인 (reload): reads GET /api/student/connection again and redraws the section; nothing
   *  while another request of the section is in flight. Core calls it when the onboarding gate opens (DP03.3 repair R15). */
  reload(): void;
  /** DP04.5 (#861): the timetable's names for the round's course keys (course id -> name). The round lines name courses
   *  by these and never print a raw key; a key the timetable does not name reads as an unnamed course. Live boot calls it
   *  with every ready overview and with an empty map when the account changes. Redraws the current view. */
  setCourseNames?(names: ReadonlyMap<string, string>): void;
}

export type ConnectionRead =
  | { kind: "view"; view: StudentConnectionView }
  | { kind: "sign_in_required" | "verification_required" | "identity_mapping_required" }
  | { kind: "unavailable" }
  // U55: a collect answer did not arrive in time and no outcome was recorded by the bounded re-reads; the round may
  // still be running on the server.
  | { kind: "collect_pending" };

export type ConnectionSubmit = ConnectionRead | { kind: "invalid_input" };

const VIEW_STATES: ReadonlySet<string> = new Set(["unconnected", "connected", "failed", "needs_user_action"]);
const VERIFICATION_STATUSES: ReadonlySet<string> = new Set(["verified", "rejected", "needs_user_action", "unavailable"]);
const COLLECTION_STATUSES: ReadonlySet<string> = new Set(["not_started", "blocked", "committed"]);

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null;
}

function parseStatusPair(
  value: unknown, statuses: ReadonlySet<string>,
): { status: string; reason: string | null } | null {
  if (!isRecord(value)) return null;
  if (typeof value.status !== "string" || !statuses.has(value.status)) return null;
  if (value.reason !== null && typeof value.reason !== "string") return null;
  return { status: value.status, reason: value.reason };
}

// Strict wire validation, mirroring the overview reader: a payload that
// does not match the gateway's view shape is not a state at all, and the
// caller renders the honest "could not check" instead of guessing.
export function parseConnectionView(value: unknown): StudentConnectionView | null {
  if (!isRecord(value)) return null;
  if (typeof value.state !== "string" || !VIEW_STATES.has(value.state)) return null;
  if (value.loginId !== null && typeof value.loginId !== "string") return null;
  if (value.credential !== "sealed" && value.credential !== "absent") return null;
  if (value.updatedAt !== null && typeof value.updatedAt !== "string") return null;
  const verification = parseStatusPair(value.verification, VERIFICATION_STATUSES);
  const collection = parseStatusPair(value.collection, COLLECTION_STATUSES);
  if (!verification || !collection) return null;
  const hasFault = isRecord(value.collection) && Object.hasOwn(value.collection, "fault");
  const fault = hasFault ? (value.collection as Record<string, unknown>).fault : undefined;
  if (hasFault && (collection.status !== "blocked" || !isCollectionFault(fault))) return null;
  const hasResult = isRecord(value.collection) && Object.hasOwn(value.collection, "result");
  const result = hasResult ? parseStudentCollectionResult((value.collection as Record<string, unknown>).result) : null;
  if (hasResult && (!result || (collection.status !== (result.status === "collected" ? "committed" : "blocked")
    && !(collection.status === "blocked" && (collection.reason || hasFault))))) return null;
  return {
    state: value.state as StudentConnectionView["state"],
    loginId: value.loginId,
    credential: value.credential,
    verification: { status: verification.status as VerificationStatus, reason: verification.reason },
    collection: { status: collection.status as CollectionStatus, reason: collection.reason,
      ...(isCollectionFault(fault) ? { fault } : {}), ...(result ? { result } : {}) },
    updatedAt: value.updatedAt,
  };
}

async function readConnectionResponse(response: Response): Promise<ConnectionRead> {
  const body: unknown = await response.json().catch(() => null);
  if (!response.ok) {
    if (isRecord(body)) {
      if (response.status === 401 && body.status === "sign_in_required") return { kind: "sign_in_required" };
      if (response.status === 403 && body.status === "verification_required") return { kind: "verification_required" };
      if (response.status === 409 && body.status === "identity_mapping_required") return { kind: "identity_mapping_required" };
    }
    return { kind: "unavailable" };
  }
  const view = parseConnectionView(body);
  return view ? { kind: "view", view } : { kind: "unavailable" };
}

export async function loadStudentConnection(fetcher: typeof fetch = fetch): Promise<ConnectionRead> {
  try {
    const response = await fetcher("/api/student/connection", {
      method: "GET", credentials: "same-origin", cache: "no-store", redirect: "error",
      headers: { accept: "application/json" }, signal: AbortSignal.timeout(10_000),
    });
    return readConnectionResponse(response);
  } catch { return { kind: "unavailable" }; }
}

// The verification may wait for the student to finish the school login in a browser window (the local agent's takeover,
// scripts/local/ssu.ts, up to 180 s), so the browser waits past it.
export const CONNECT_WAIT_MS = 240_000;
export async function submitStudentConnection(
  fetcher: typeof fetch = fetch, loginId: string, password: string,
): Promise<ConnectionSubmit> {
  try {
    const response = await fetcher("/api/student/connect", {
      method: "POST", credentials: "same-origin", cache: "no-store", redirect: "error",
      headers: { "content-type": "application/json", accept: "application/json" },
      body: JSON.stringify({ loginId, password }), signal: AbortSignal.timeout(CONNECT_WAIT_MS),
    });
    if (response.status === 400) return { kind: "invalid_input" };
    return readConnectionResponse(response);
  } catch { return { kind: "unavailable" }; }
}

async function postConnectionAction(fetcher: typeof fetch, path: string, onTimeout?: () => void): Promise<ConnectionRead> {
  try {
    const response = await fetcher(path, {
      method: "POST", credentials: "same-origin", cache: "no-store", redirect: "error",
      headers: { accept: "application/json" }, signal: AbortSignal.timeout(30_000),
    });
    return readConnectionResponse(response);
  } catch (error) {
    if (error instanceof Error && error.name === "TimeoutError") onTimeout?.();
    return { kind: "unavailable" };
  }
}

// U55: the browser stops waiting at 30 s while the gateway keeps awaiting a long round, so a timed-out collect is not a
// failure. The section re-reads the connection, at most `attempts` times, until the round's outcome is recorded (the
// record changed from the one shown before the request).
export const COLLECT_REREAD = { attempts: 6, intervalMs: 10_000 } as const;
const outcomeOf = (view: StudentConnectionView) => JSON.stringify([view.updatedAt, view.collection.status,
  view.collection.reason, view.collection.fault ?? null, view.collection.result?.roundId ?? null, view.collection.result?.sequence ?? null]);
const recorded = (before: StudentConnectionView | null, after: StudentConnectionView) => !before || outcomeOf(before) !== outcomeOf(after);

export async function requestStudentCollection(fetcher: typeof fetch = fetch, before: StudentConnectionView | null = null,
  onWaiting?: () => void): Promise<ConnectionRead> {
  let timedOut = false;
  const read = await postConnectionAction(fetcher, "/api/student/collect", () => { timedOut = true; });
  if (!timedOut) return read;
  onWaiting?.();
  for (let attempt = 0; attempt < COLLECT_REREAD.attempts; attempt++) {
    await new Promise(resolve => setTimeout(resolve, COLLECT_REREAD.intervalMs));
    const again = await loadStudentConnection(fetcher);
    if (again.kind === "unavailable") continue;
    if (again.kind !== "view" || recorded(before, again.view)) return again;
  }
  return { kind: "collect_pending" };
}

export function requestStudentDisconnect(fetcher: typeof fetch = fetch): Promise<ConnectionRead> {
  return postConnectionAction(fetcher, "/api/student/disconnect");
}

export type ConnectionActionId = "connect" | "retry" | "collect" | "disconnect" | "reload" | "handoff";
const HANDOFF_ACTION = { id: "handoff" as const, label: "학교 사이트에서 로그인 마치기" };

/** Which presentation the section's status shows, written on the status element as data-presentation (DP03.3 repair
 *  r5): a gate that already says the same thing in its own words hides exactly those lines (onboarding.css) while the
 *  section's words stay as they are. `rejected`: refused with no reason (the fallback line); `rejected-reason`: refused
 *  with the school's own reason, which no gate restates. The last four name a request in flight. Invisible. */
export type ConnectionPresentationKind =
  | "unconnected" | "unverified-attempt" | "rejected" | "rejected-reason" | "needs-user" | "unverified" | "verified"
  | "round" | "round-blocked" | "sign-in-required" | "verification-required" | "identity-mapping-required" | "unavailable"
  | "checking" | "connecting" | "collecting" | "disconnecting" | "collect-pending";

export interface ConnectionPresentation {
  kind: ConnectionPresentationKind;
  headline: string;
  lines: string[];
  actions: { id: ConnectionActionId; label: string }[];
}

const COLLECT_LABELS: Record<CollectionStatus, string> = {
  not_started: "수집 시작", blocked: "수집 다시 시도", committed: "다시 수집",
};

const COLLECTION_FAULTS: Record<CollectionFault, string> = {
  reauth_required: "학교 로그인을 다시 확인해 주세요.", source_unavailable: "학교 자료에 접근하지 못했어요.",
  request_budget_exhausted: "오늘 수집할 수 있는 양을 모두 사용했어요. 다음 날 다시 시도해 주세요.",
  invalid_output: "학교 자료를 확인하지 못했어요.", conflicting_target: "시간표의 과목 연결을 확인해 주세요.",
  page_limit_reached: "남은 자료는 다음 수집에서 이어서 확인할 수 있어요.",
};
/** The timetable's name for a course key, or undefined when the timetable has not named it (DP04.5, #861). */
export type CourseNameLookup = (courseKey: string) => string | undefined;
const noCourseNames: CourseNameLookup = () => undefined;

function describeRoundCourses(result: StudentCollectionResult, courseName: CourseNameLookup): string[] {
  const courseLabels = { collected: "수집 완료", "awaiting-auth": "로그인 확인 필요", failed: "수집 실패" };
  // A course key is an internal id, never shown: unnamed courses are numbered so their lines stay distinguishable.
  let unnamed = 0;
  return result.courses.map(course => `${courseName(course.courseKey)?.trim() || `이름을 확인하지 못한 과목 ${++unnamed}`}: `
    + courseLabels[course.status] + (course.fault ? ` — ${COLLECTION_FAULTS[course.fault]}` : ""));
}

function describeRound(result: StudentCollectionResult, courseName: CourseNameLookup): ConnectionPresentation {
  const headlines: Record<StudentCollectionResult["status"], string> = {
    collected: "수집이 완료됐어요.",
    partial: result.courses.some(course => course.status === "collected") ? "일부 과목의 수집을 마쳤어요." : "수집이 일부만 진행됐어요.",
    "awaiting-auth": "수집하려면 학교 로그인 확인이 필요해요.", failed: "수집을 마치지 못했어요.",
  };
  const lines = describeRoundCourses(result, courseName);
  const actions: ConnectionPresentation["actions"] = [];
  if (result.status === "collected") actions.push({ id: "collect", label: "다시 수집" });
  else if (result.courses.some(course => course.status === "failed")) {
    lines.push("이미 저장된 자료는 유지돼요. 실패한 과목만 다시 수집할 수 있어요.");
    actions.push({ id: "collect", label: "실패한 과목 다시 수집" });
  }
  if (result.courses.some(course => course.status === "awaiting-auth")) {
    lines.push("로그인을 다시 확인해도 수집이 자동으로 시작되지는 않아요.");
    actions.push({ id: "retry", label: "로그인 다시 확인" }, HANDOFF_ACTION, { id: "reload", label: "상태 다시 확인" });
  }
  actions.push({ id: "disconnect", label: "연결 해제" });
  return { kind: "round", headline: headlines[result.status], lines, actions };
}

type ConnectionViewSource = "session" | "submission";

// An unverified submission has no new session. An existing session can
// still return its own pending connection and allow the owner to disconnect.
// U53: the collector writes its refusals for the student (for example unresolved course links or a round already
// running), and the panel prints them. Internal codes (worker_unavailable, source_unavailable) are not sentences and
// stay hidden behind the generic line.
function collectorSentence(reason: string | null): string | null {
  return reason && /[가-힣]/.test(reason) ? reason : null;
}

export function describeConnection(
  view: StudentConnectionView, source: ConnectionViewSource = "session", courseName: CourseNameLookup = noCourseNames,
): ConnectionPresentation {
  if (source === "submission" && view.state === "unconnected" && view.verification.status === "unavailable") {
    return {
      kind: "unverified-attempt",
      headline: "지금은 학교 로그인을 확인할 수 없어요.",
      lines: ["잠시 후 비밀번호를 다시 입력해 주세요."],
      actions: [{ id: "retry", label: "로그인 다시 확인" }],
    };
  }
  if (view.state === "unconnected") {
    return {
      kind: "unconnected",
      headline: "학생 계정이 연결되어 있지 않아요.",
      lines: ["LMS 계정을 연결하면 시간표 수집을 시작할 수 있어요."],
      actions: [{ id: "connect", label: "계정 연결" }],
    };
  }
  if (view.state === "failed") {
    return {
      kind: view.verification.reason ? "rejected-reason" : "rejected",
      headline: "학교 로그인이 거부되어 연결에 실패했어요.",
      lines: [view.verification.reason ?? "거부 사유가 전달되지 않았어요."],
      actions: [{ id: "retry", label: "다시 연결하기" }],
    };
  }
  if (view.state === "needs_user_action") {
    return {
      kind: "needs-user",
      headline: "학교 로그인을 직접 마쳐 주세요.",
      // #833: the school-login handoff (a lease) is the way back; the student finishes the login on the school site
      // and resumes here. The app never finishes the school login itself.
      lines: [view.verification.reason ?? "학교 로그인 페이지에서 추가 확인이 필요해요.",
        "학교 LMS 사이트에 직접 로그인해서 학교가 요구하는 확인(추가 인증, 비밀번호 변경 등)을 마쳐 주세요.",
        "[학교 사이트에서 로그인 마치기]를 누르면 마친 뒤 이어서 진행할 수 있어요. 이 앱이 학교 로그인을 대신 마칠 수는 없어요."],
      actions: source === "submission" ? [{ id: "retry", label: "다시 연결하기" }, HANDOFF_ACTION] : [
        { id: "retry", label: "다시 연결하기" }, HANDOFF_ACTION, { id: "disconnect", label: "연결 해제" },
      ],
    };
  }
  if (view.verification.status !== "verified") {
    return {
      kind: "unverified",
      headline: "학교 로그인 확인을 기다리고 있어요.",
      lines: source === "submission"
        ? ["지금은 학교 로그인을 확인할 수 없어요. 잠시 후 비밀번호를 다시 입력해 주세요."]
        : ["로그인 정보는 안전하게 저장됐어요. 학교 로그인을 확인한 뒤 수집을 시작할 수 있어요."],
      actions: source === "submission" ? [{ id: "retry", label: "로그인 다시 확인" }] : [
        { id: "retry", label: "로그인 다시 확인" },
        { id: "reload", label: "상태 다시 확인" },
        { id: "disconnect", label: "연결 해제" },
      ],
    };
  }
  if (view.collection.status === "blocked" && view.collection.fault) {
    const reauth = view.collection.fault === "reauth_required";
    const lines = [COLLECTION_FAULTS[view.collection.fault]];
    if (reauth) lines.push("로그인을 다시 확인해도 수집이 자동으로 시작되지는 않아요.");
    if (view.collection.result) lines.push("아래는 이전에 저장된 수집 결과예요.", ...describeRoundCourses(view.collection.result, courseName));
    return {
      kind: "round-blocked",
      headline: reauth ? "수집하려면 학교 로그인 확인이 필요해요." : "수집을 마치지 못했어요.",
      lines,
      actions: [
        ...(reauth ? [{ id: "retry" as const, label: "로그인 다시 확인" }, HANDOFF_ACTION, { id: "reload" as const, label: "상태 다시 확인" }]
          : [{ id: "collect" as const, label: "수집 다시 시도" }]),
        { id: "disconnect", label: "연결 해제" },
      ],
    };
  }
  if (view.collection.result) {
    const previous = describeRound(view.collection.result, courseName);
    if (view.collection.status !== "blocked" || !view.collection.reason) return previous;
    return {
      kind: "round-blocked",
      headline: "수집을 마치지 못했어요.",
      lines: [view.collection.reason === "source_unavailable"
        ? "학교 자료에 접근하지 못했어요. 잠시 후 다시 시도해 주세요."
        : collectorSentence(view.collection.reason) ?? "새 수집 결과를 확인하지 못했어요. 잠시 후 다시 시도해 주세요.",
      "아래는 이전에 저장된 수집 결과예요.", ...previous.lines],
      actions: previous.actions.map(action => action.id === "collect" && view.collection.result!.status === "collected"
        ? { id: "collect", label: "수집 다시 시도" } : action),
    };
  }
  const lines = ["학교 로그인이 확인됐어요."];
  if (view.collection.status === "blocked") {
    const told = collectorSentence(view.collection.reason);
    lines.push(...(told ? ["수집을 마치지 못했어요.", told] : ["수집을 마치지 못했어요. 잠시 후 다시 시도해 주세요."]),
      "학교 로그인이 풀렸다면 로그인 확인을 다시 진행해 주세요.");
  } else if (view.collection.status === "committed") {
    lines.push("이전 수집 결과를 확인할 수 없어요. 다시 수집해 주세요.");
  } else {
    lines.push("아직 수집을 시작하지 않았어요.");
  }
  return {
    kind: "verified",
    headline: view.loginId ? `${view.loginId} 계정이 연결되어 있어요.` : "학생 계정이 연결되어 있어요.",
    lines,
    actions: [
      { id: "collect", label: COLLECT_LABELS[view.collection.status] },
      ...(view.collection.status === "blocked" ? [{ id: "retry" as const, label: "로그인 다시 확인" }] : []),
      { id: "disconnect", label: "연결 해제" },
    ],
  };
}

const RECOVERY_PRESENTATIONS: Record<Exclude<ConnectionRead["kind"], "view">, ConnectionPresentation> = {
  sign_in_required: {
    kind: "sign-in-required",
    headline: "다시 로그인해 주세요.",
    lines: ["로그인 상태가 만료됐어요. 아이디와 비밀번호를 다시 입력해 주세요."],
    actions: [{ id: "connect", label: "계정 연결" }, { id: "reload", label: "상태 다시 확인" }],
  },
  verification_required: {
    kind: "verification-required",
    headline: "학교 로그인 확인이 필요해요.",
    lines: ["학교 로그인이 확인된 뒤 수집할 수 있어요. 로그인 확인을 다시 시도해 주세요."],
    actions: [{ id: "retry", label: "로그인 다시 확인" }, { id: "reload", label: "상태 다시 확인" },
      { id: "disconnect", label: "연결 해제" }],
  },
  identity_mapping_required: {
    kind: "identity-mapping-required",
    headline: "현재 연결된 계정과 입력한 계정이 달라요.",
    lines: ["현재 계정의 아이디로 다시 연결해 주세요. 다른 계정은 기존 연결을 해제한 뒤 연결할 수 있어요."],
    actions: [{ id: "retry", label: "현재 계정으로 다시 연결" }, { id: "disconnect", label: "연결 해제" },
      { id: "reload", label: "상태 다시 확인" }],
  },
  unavailable: {
    kind: "unavailable",
    headline: "연결 상태를 확인하지 못했어요.", lines: [],
    actions: [{ id: "reload", label: "다시 확인" }],
  },
  // U55: no collect retry here; a second round would be refused while this one may still be running.
  collect_pending: {
    kind: "collect-pending",
    headline: "수집이 아직 진행 중일 수 있어요.",
    lines: ["결과가 오래 걸려 화면에서 기다리기를 멈췄어요. 수집은 서버에서 계속되고 있을 수 있어요.",
      "잠시 뒤 상태 다시 확인을 눌러 결과를 확인해 주세요."],
    actions: [{ id: "reload", label: "상태 다시 확인" }, { id: "disconnect", label: "연결 해제" }],
  },
};

const isVerified = (view: StudentConnectionView) => view.state === "connected" && view.verification.status === "verified" && !!view.loginId;

export function mountStudentConnection(doc: Document, section: HTMLElement, onChanged: () => void, onChanging: () => void): ConnectionHandle {
  const status = doc.createElement("div");
  status.setAttribute("role", "status");
  status.setAttribute("aria-live", "polite");
  const actionsRow = doc.createElement("div");
  actionsRow.className = "live-actions";
  const form = doc.createElement("form");
  form.className = "live-connect-form";
  form.hidden = true;
  // DP04.5 (#861): the form checks its own empty fields in Korean, next to each field; the browser's English bubble for
  // `required` never shows (the attribute stays, so assistive tech still hears "required").
  form.noValidate = true;
  const idLabel = doc.createElement("label");
  idLabel.textContent = "LMS 아이디 ";
  const idInput = doc.createElement("input");
  idInput.name = "loginId";
  idInput.autocomplete = "username";
  idInput.required = true;
  idLabel.append(idInput);
  const idError = doc.createElement("p");
  idError.id = "live-connect-login-error";
  idError.className = "live-connect-field-error";
  idError.hidden = true;
  const passwordLabel = doc.createElement("label");
  passwordLabel.textContent = "비밀번호 ";
  const passwordInput = doc.createElement("input");
  passwordInput.name = "password";
  passwordInput.type = "password";
  passwordInput.autocomplete = "current-password";
  passwordInput.required = true;
  passwordLabel.append(passwordInput);
  const passwordError = doc.createElement("p");
  passwordError.id = "live-connect-password-error";
  passwordError.className = "live-connect-field-error";
  passwordError.hidden = true;
  const formError = doc.createElement("p");
  formError.id = "live-connect-error";
  formError.setAttribute("role", "alert");
  // Both fields are described by their own error and by the form's alert (a refusal, an unreadable answer).
  idInput.setAttribute("aria-describedby", `${idError.id} ${formError.id}`);
  passwordInput.setAttribute("aria-describedby", `${passwordError.id} ${formError.id}`);
  const fieldError = (input: HTMLInputElement, error: HTMLElement, message: string) => {
    error.textContent = message;
    error.hidden = !message;
    input.setCustomValidity(message);
    if (message) input.setAttribute("aria-invalid", "true"); else input.removeAttribute("aria-invalid");
  };
  const clearFieldErrors = () => { fieldError(idInput, idError, ""); fieldError(passwordInput, passwordError, ""); };
  idInput.addEventListener("input", () => fieldError(idInput, idError, ""));
  passwordInput.addEventListener("input", () => { fieldError(passwordInput, passwordError, ""); formError.textContent = ""; });
  const formButtons = doc.createElement("div");
  formButtons.className = "live-actions";
  const submitButton = doc.createElement("button");
  submitButton.type = "submit";
  submitButton.textContent = "연결하기";
  const cancelButton = doc.createElement("button");
  cancelButton.type = "button";
  cancelButton.textContent = "취소";
  formButtons.append(submitButton, cancelButton);
  form.append(idLabel, idError, passwordLabel, passwordError, formError, formButtons);
  // DP04.5 (#833): the school-login handoff. The lease is shown here; resuming reuses the form above (the app's only
  // password field), whose submit becomes 로그인을 마쳤어요 while a lease is open.
  const handoffBox = doc.createElement("div");
  handoffBox.className = "live-handoff";
  handoffBox.setAttribute("role", "group");
  handoffBox.setAttribute("aria-label", "학교 로그인 이어서 하기");
  handoffBox.hidden = true;
  // DP04.32: 로그아웃 for shared computers, apart from 연결 해제; shown while this browser holds a session.
  const signOut = mountSignOut(doc);
  section.replaceChildren(status, actionsRow, handoffBox, form, signOut.el);

  let busy = false, collecting = false, collects = 0;
  let current: { view: StudentConnectionView; source: ConnectionViewSource } | null = null;
  // U72: the login of the last verified connected view this page read. Memory only; never logged, rendered or handed out.
  let lastAccount: string | null = null;
  // DP03.3: the last submit from this page, for the onboarding gate (ConnectionHandle.submission). Never the login id.
  let submitted: ConnectionSubmission | null = null;
  let courseNames: ReadonlyMap<string, string> = new Map();
  const courseName: CourseNameLookup = key => courseNames.get(key);

  // DP04.5: while the form is open, the row's buttons that only open it (계정 연결 · 다시 연결하기 · 로그인 다시 확인) are
  // hidden; the form's own 연결하기 / 취소 are the ones to press, and 취소 brings them back.
  const syncFormButtons = () => {
    for (const node of actionsRow.children) {
      const button = node as HTMLElement;
      if (button.dataset?.action === "connect" || button.dataset?.action === "retry" || button.dataset?.action === "handoff")
        button.hidden = !form.hidden;
    }
  };
  const setFormOpen = (open: boolean) => { form.hidden = !open; syncFormButtons(); };
  let lastRead: ConnectionRead | null = null, lastSource: ConnectionViewSource = "session";
  const render = (read: ConnectionRead, source: ConnectionViewSource = "session") => {
    actionsRow.replaceChildren();
    // DP04.50: the pair follows whether this browser holds an app session. A session read says so. A submission's answer
    // issues one only when verified (#753); any other answer writes none and leaves the session as it was.
    if (source === "session") signOut.show(read.kind === "view" ? read.view.state !== "unconnected"
      : read.kind === "verification_required" || read.kind === "identity_mapping_required");
    else if (read.kind === "view" && read.view.verification.status === "verified") signOut.show(true);
    if (read.kind === "view") current = { view: read.view, source };
    if (read.kind === "view" && isVerified(read.view)) lastAccount = read.view.loginId;
    else if (read.kind === "sign_in_required" || read.kind === "unavailable") current = null;
    const presentation = read.kind === "view" ? describeConnection(read.view, source, courseName) : RECOVERY_PRESENTATIONS[read.kind];
    status.setAttribute("data-presentation", presentation.kind);
    const headline = doc.createElement("p");
    headline.textContent = presentation.headline;
    const parts: Node[] = [headline];
    for (const line of presentation.lines) {
      const p = doc.createElement("p");
      p.textContent = line;
      parts.push(p);
    }
    status.replaceChildren(...parts);
    lastRead = read; lastSource = source;
    for (const action of presentation.actions) {
      const button = doc.createElement("button");
      button.type = "button";
      button.textContent = action.label;
      button.dataset.action = action.id;
      button.addEventListener("click", () => void runAction(action.id));
      actionsRow.append(button);
    }
    syncFormButtons();
  };

  const focusHeadline = () => {
    const headline = status.children[0] as HTMLElement | undefined;
    if (!headline) return;
    headline.setAttribute("tabindex", "-1");
    headline.focus();
  };

  // A request in flight: one line, and the status names it (data-presentation) like every presentation.
  const say = (kind: ConnectionPresentationKind, text: string) => {
    status.setAttribute("data-presentation", kind);
    status.textContent = text;
  };

  const reloadState = async () => {
    if (busy) return;
    busy = true;
    say("checking", "연결 상태를 확인 중이에요.");
    actionsRow.replaceChildren();
    render(await loadStudentConnection());
    busy = false;
  };

  // ---------- #833 handoff ----------
  let handoff: HandoffView | null = null;
  const handoffButton = (label: string, action: () => void) => {
    const button = doc.createElement("button");
    button.type = "button"; button.textContent = label; button.addEventListener("click", action);
    return button;
  };
  const line = (text: string, tag = "p") => { const p = doc.createElement(tag); p.textContent = text; return p; };
  /** A terminal or failed outcome: one note, no resume; the lease (if any) is gone from the screen. */
  const endHandoff = (note: string) => {
    handoff = null;
    submitButton.textContent = "연결하기";
    handoffBox.replaceChildren(line(note));
    handoffBox.hidden = false;
    cancelForm();
  };
  const showHandoff = (view: HandoffView) => {
    handoff = view;
    const why = view.reason === "reauth_required" ? "학교 로그인이 만료됐어요." : "학교가 추가 확인을 요구했어요.";
    handoffBox.replaceChildren(line("학교 사이트에서 로그인을 마쳐 주세요", "h4"), line(why),
      ...(view.detail ? [line(view.detail)] : []),
      ...(view.deadline ? [line(`${kstStamp(view.deadline)}까지 이어서 진행할 수 있어요.`)] : []),
      line("학교 LMS 사이트에 직접 로그인해 요구하는 확인을 마친 뒤, 비밀번호를 다시 입력하고 [로그인을 마쳤어요]를 눌러 주세요."),
      // The form below is where 로그인을 마쳤어요 is pressed; after its 취소, 학교 사이트에서 로그인 마치기 reopens it on this lease.
      handoffButton("인계 취소", () => void cancelHandoff()));
    handoffBox.hidden = false;
    openHandoffForm();
  };
  const openHandoffForm = () => {
    formError.textContent = "";
    clearFieldErrors();
    idInput.value = current?.view.loginId ?? idInput.value;
    passwordInput.value = "";
    submitButton.textContent = "로그인을 마쳤어요";
    setFormOpen(true);
    (idInput.value ? passwordInput : idInput).focus();
  };
  const TERMINAL: Partial<Record<HandoffAction["status"], string>> = {
    expired: "인계 시간이 지났어요. 다시 시작하려면 [학교 사이트에서 로그인 마치기]를 눌러 주세요.",
    cancelled: "인계를 취소했어요.", no_handoff: "열려 있는 학교 로그인 인계가 없어요.",
    not_open: "이 인계는 이미 끝났어요. 다시 시작하려면 [학교 사이트에서 로그인 마치기]를 눌러 주세요.",
  };
  const startHandoff = async () => {
    if (busy) return;
    busy = true;
    handoffBox.replaceChildren(line("학교 로그인 인계를 준비하고 있어요."));
    handoffBox.hidden = false;
    const read = await loadLoginHandoff();
    const opened = read.status === "ready" && read.handoff.state === "open" ? null : await requestLoginHandoff("open");
    busy = false;
    if (read.status === "ready" && read.handoff.state === "open") showHandoff(read.handoff);
    else if (opened?.status === "open") showHandoff(opened.handoff);
    else endHandoff("지금은 학교 로그인 인계를 시작할 수 없어요. 잠시 후 다시 시도해 주세요.");
  };
  const cancelHandoff = async () => {
    if (busy) return;
    busy = true;
    const result = await requestLoginHandoff("cancel");
    busy = false;
    if (result.status === "unavailable") { handoffBox.append(line("인계 취소 결과를 확인하지 못했어요. 잠시 후 다시 시도해 주세요.")); return; }
    endHandoff(TERMINAL[result.status] ?? "인계를 취소했어요.");
  };
  const resumeHandoff = async (loginId: string, password: string) => {
    const result = await requestLoginHandoff("resume", fetch, { loginId, password });
    busy = false;
    if (result.status === "resumed") {
      handoff = null; submitButton.textContent = "연결하기";
      handoffBox.hidden = true; handoffBox.replaceChildren();
      cancelForm();
      onChanged();
      await reloadState();
      focusHeadline();
    } else if (result.status === "not_verified" || result.status === "open") {
      if (result.handoff.state === "open") handoff = result.handoff;
      formError.textContent = "학교 로그인이 아직 확인되지 않았어요. 학교 사이트에서 로그인을 마쳤는지 확인한 뒤 다시 입력해 주세요.";
      passwordInput.focus();
    } else if (result.status === "unavailable") {
      formError.textContent = "인계 결과를 확인하지 못했어요. 잠시 후 다시 시도해 주세요.";
      passwordInput.focus();
    } else endHandoff(TERMINAL[result.status] ?? "이 인계는 이미 끝났어요.");
  };

  const runAction = async (id: ConnectionActionId, focus?: FocusOptions) => {
    if (id === "handoff") return startHandoff();
    if (id === "connect" || id === "retry") {
      formError.textContent = "";
      clearFieldErrors();
      idInput.value = current?.view.loginId ?? "";
      passwordInput.value = "";
      setFormOpen(true);
      // A re-entry (refusal, reauth) already knows the id: the password is what is asked.
      (idInput.value ? passwordInput : idInput).focus(focus);
      return;
    }
    if (id === "reload") return reloadState();
    if (busy) return;
    busy = true;
    // DP03.3: which request is in flight, for the onboarding gate (ConnectionHandle.collecting).
    collecting = id === "collect";
    if (collecting) collects++;
    if (id === "disconnect") {
      setFormOpen(false);
      passwordInput.value = "";
      formError.textContent = "";
      // DP03.3: the last submit's answer spoke for the account being removed; core never reads it again.
      submitted = null;
      lastAccount = null; // a removed account is never "the same" again on this page
      handoff = null; submitButton.textContent = "연결하기"; handoffBox.hidden = true; handoffBox.replaceChildren();
      onChanging();
    }
    if (id === "collect") say("collecting", "수집 중이에요.");
    else say("disconnecting", "연결을 해제 중이에요.");
    actionsRow.replaceChildren();
    render(id === "collect"
      ? await requestStudentCollection(fetch, current?.view ?? null,
        () => say("collecting", "수집이 30초 넘게 걸리고 있어요. 아직 진행 중일 수 있어 결과를 다시 확인하고 있어요."))
      : await requestStudentDisconnect());
    busy = false;
    collecting = false;
    onChanged();
  };

  const cancelForm = () => {
    setFormOpen(false);
    passwordInput.value = "";
    formError.textContent = "";
    clearFieldErrors();
  };
  cancelButton.addEventListener("click", cancelForm);

  form.addEventListener("submit", (event) => {
    event.preventDefault();
    if (busy) return;
    const missingId = !idInput.value.trim(), missingPassword = !passwordInput.value;
    fieldError(idInput, idError, missingId ? "LMS 아이디를 입력해 주세요." : "");
    fieldError(passwordInput, passwordError, missingPassword ? "비밀번호를 입력해 주세요." : "");
    if (missingId || missingPassword) {
      formError.textContent = "";
      (missingId ? idInput : passwordInput).focus();
      return;
    }
    busy = true;
    if (handoff?.state === "open") {
      // #833: resume the open lease with the typed credentials (sent once, never kept); connect itself is not called.
      const loginId = idInput.value, password = passwordInput.value;
      passwordInput.value = "";
      formError.textContent = "";
      void resumeHandoff(loginId, password);
      return;
    }
    submitted = { pending: true, answer: null };
    const before = lastAccount;
    onChanging();
    const loginId = idInput.value;
    const password = passwordInput.value;
    passwordInput.value = "";
    formError.textContent = "";
    say("connecting", "연결 중이에요.");
    actionsRow.replaceChildren();
    void (async () => {
      const result = await submitStudentConnection(fetch, loginId, password);
      submitted = { pending: false, answer: result.kind === "view"
        ? { state: result.view.state, verification: { status: result.view.verification.status, reason: result.view.verification.reason },
          sameAccount: before !== null && isVerified(result.view) && result.view.loginId === before } : null };
      // A new session cookie can arrive even if the response body is unreadable.
      onChanged();
      if (result.kind === "view" && result.view.state === "failed") {
        // #861: a refusal keeps the form open with the id, says so in the form's alert and puts focus on the (emptied)
        // password field; the status above carries the school's reason verbatim.
        render(result, "submission");
        formError.textContent = "학교 로그인이 거부됐어요. 비밀번호를 확인하고 다시 입력해 주세요.";
        passwordInput.focus();
      } else if (result.kind === "view") {
        setFormOpen(false);
        render(result, "submission");
        // needs_user_action: focus lands on the guidance, which says what to do on the school site.
        if (result.view.state === "needs_user_action") focusHeadline();
      } else if (result.kind === "invalid_input") {
        formError.textContent = "아이디와 비밀번호를 확인해 주세요.";
        if (current) render({ kind: "view", view: current.view }, current.source);
        else render(await loadStudentConnection());
      } else if (result.kind === "unavailable") {
        formError.textContent = "연결 요청 결과를 확인하지 못했어요.";
        render(await loadStudentConnection());
      } else {
        setFormOpen(false);
        render(result);
      }
      busy = false;
    })();
  });

  void reloadState();
  return {
    section,
    openForm(options) { if (form.hidden) void runAction("connect", options?.preventScroll ? { preventScroll: true } : undefined); },
    closeForm() { passwordInput.value = ""; if (!submitted?.pending) cancelForm(); },
    collect() {
      if (busy) return false;
      void runAction("collect");
      return true;
    },
    collecting: () => collecting,
    collectsSent: () => collects,
    reload() { void reloadState(); },
    setCourseNames(names) {
      courseNames = new Map(names);
      // Only a view with a round names courses; redrawing it keeps keyboard focus on the same action.
      if (busy || lastRead?.kind !== "view" || !lastRead.view.collection.result) return;
      const focused = [...actionsRow.children].findIndex(node => node === doc.activeElement);
      render(lastRead, lastSource);
      if (focused >= 0) (actionsRow.children[focused] as HTMLElement | undefined)?.focus();
    },
    submission: () => submitted && { pending: submitted.pending, answer: submitted.answer && {
      state: submitted.answer.state, verification: { ...submitted.answer.verification }, sameAccount: submitted.answer.sameAccount } },
  };
}
