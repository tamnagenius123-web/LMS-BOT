// BE07: the student account connection surface of the live workspace —
// the entry the 2026-11-30 live E2E measurement found missing. The
// gateway's connection endpoints (PR #564) seal the submitted LMS
// credential into the caller's own runtime vault and issue the app
// session the overview ladder reads; this module is their client and
// renders the connection state machine exactly as the server reports
// it. Nothing here invents a state: a sealed-but-unverified connection
// reads as unverified, a refusal carries the server's reason verbatim,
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
  collection: { status: CollectionStatus; reason: string | null };
  updatedAt: string | null;
}

export type ConnectionRead =
  | { kind: "view"; view: StudentConnectionView }
  | { kind: "unavailable" };

export type ConnectionSubmit =
  | { kind: "view"; view: StudentConnectionView }
  | { kind: "invalid_input" }
  | { kind: "unavailable" };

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
  return {
    state: value.state as StudentConnectionView["state"],
    loginId: value.loginId,
    credential: value.credential,
    verification: { status: verification.status as VerificationStatus, reason: verification.reason },
    collection: { status: collection.status as CollectionStatus, reason: collection.reason },
    updatedAt: value.updatedAt,
  };
}

async function readView(response: Response): Promise<StudentConnectionView | null> {
  if (!response.ok) return null;
  return parseConnectionView(await response.json().catch(() => null));
}

export async function loadStudentConnection(fetcher: typeof fetch = fetch): Promise<ConnectionRead> {
  try {
    const response = await fetcher("/api/student/connection", {
      method: "GET", credentials: "same-origin", cache: "no-store",
      headers: { accept: "application/json" }, signal: AbortSignal.timeout(10_000),
    });
    const view = await readView(response);
    return view ? { kind: "view", view } : { kind: "unavailable" };
  } catch { return { kind: "unavailable" }; }
}

export async function submitStudentConnection(
  fetcher: typeof fetch = fetch, loginId: string, password: string,
): Promise<ConnectionSubmit> {
  try {
    const response = await fetcher("/api/student/connect", {
      method: "POST", credentials: "same-origin", cache: "no-store",
      headers: { "content-type": "application/json", accept: "application/json" },
      body: JSON.stringify({ loginId, password }), signal: AbortSignal.timeout(30_000),
    });
    if (response.status === 400) return { kind: "invalid_input" };
    const view = await readView(response);
    return view ? { kind: "view", view } : { kind: "unavailable" };
  } catch { return { kind: "unavailable" }; }
}

async function postConnectionAction(fetcher: typeof fetch, path: string): Promise<ConnectionRead> {
  try {
    const response = await fetcher(path, {
      method: "POST", credentials: "same-origin", cache: "no-store",
      headers: { accept: "application/json" }, signal: AbortSignal.timeout(30_000),
    });
    const view = await readView(response);
    return view ? { kind: "view", view } : { kind: "unavailable" };
  } catch { return { kind: "unavailable" }; }
}

export function requestStudentCollection(fetcher: typeof fetch = fetch): Promise<ConnectionRead> {
  return postConnectionAction(fetcher, "/api/student/collect");
}

export function requestStudentDisconnect(fetcher: typeof fetch = fetch): Promise<ConnectionRead> {
  return postConnectionAction(fetcher, "/api/student/disconnect");
}

export type ConnectionActionId = "connect" | "retry" | "collect" | "disconnect" | "reload";

export interface ConnectionPresentation {
  headline: string;
  lines: string[];
  actions: { id: ConnectionActionId; label: string }[];
}

const COLLECT_LABELS: Record<CollectionStatus, string> = {
  not_started: "수집 시작", blocked: "수집 다시 시도", committed: "다시 수집",
};

// The state machine as the user reads it. Reasons from the server cross
// verbatim; the only prose written here names the state itself and what
// was actually verified — a connection whose verification the server
// could not run is never presented as a verified one.
export function describeConnection(view: StudentConnectionView): ConnectionPresentation {
  if (view.state === "unconnected") {
    return {
      headline: "학생 계정이 연결되어 있지 않아요.",
      lines: ["LMS 계정을 연결하면 시간표 수집을 시작할 수 있어요."],
      actions: [{ id: "connect", label: "계정 연결" }],
    };
  }
  if (view.state === "failed") {
    return {
      headline: "학교 로그인이 거부되어 연결에 실패했어요.",
      lines: [view.verification.reason ?? "거부 사유가 전달되지 않았어요."],
      actions: [{ id: "retry", label: "다시 연결하기" }],
    };
  }
  if (view.state === "needs_user_action") {
    return {
      headline: "학교 로그인을 직접 마쳐 주세요.",
      lines: [view.verification.reason ?? "학교 로그인 페이지에서 추가 확인이 필요해요."],
      actions: [
        { id: "retry", label: "다시 연결하기" },
        { id: "disconnect", label: "연결 해제" },
      ],
    };
  }
  const lines: string[] = [];
  if (view.verification.status === "verified") {
    lines.push("학교 로그인이 확인됐어요.");
  } else if (view.verification.status === "unavailable") {
    lines.push("자격 정보는 봉인되어 저장됐지만, 학교 로그인은 아직 서버에서 확인하지 못했어요.");
    if (view.verification.reason) lines.push(view.verification.reason);
  } else {
    lines.push(view.verification.reason ?? "학교 로그인 확인이 끝나지 않았어요.");
  }
  if (view.collection.status === "blocked") {
    lines.push("수집이 막혀 있어요.");
    if (view.collection.reason) lines.push(view.collection.reason);
  } else if (view.collection.status === "committed") {
    lines.push("수집이 완료됐어요.");
  } else {
    lines.push("아직 수집을 시작하지 않았어요.");
  }
  return {
    headline: view.loginId ? `${view.loginId} 계정이 연결되어 있어요.` : "학생 계정이 연결되어 있어요.",
    lines,
    actions: [
      { id: "collect", label: COLLECT_LABELS[view.collection.status] },
      { id: "disconnect", label: "연결 해제" },
    ],
  };
}

export function mountStudentConnection(doc: Document, section: HTMLElement, onChanged: () => void, onChanging: () => void): void {
  const status = doc.createElement("div");
  status.setAttribute("role", "status");
  status.setAttribute("aria-live", "polite");
  const actionsRow = doc.createElement("div");
  actionsRow.className = "live-actions";
  const form = doc.createElement("form");
  form.className = "live-connect-form";
  form.hidden = true;
  const idLabel = doc.createElement("label");
  idLabel.textContent = "LMS 아이디 ";
  const idInput = doc.createElement("input");
  idInput.name = "loginId";
  idInput.autocomplete = "username";
  idInput.required = true;
  idLabel.append(idInput);
  const passwordLabel = doc.createElement("label");
  passwordLabel.textContent = "비밀번호 ";
  const passwordInput = doc.createElement("input");
  passwordInput.name = "password";
  passwordInput.type = "password";
  passwordInput.autocomplete = "current-password";
  passwordInput.required = true;
  passwordLabel.append(passwordInput);
  const formError = doc.createElement("p");
  formError.setAttribute("role", "alert");
  const formButtons = doc.createElement("div");
  formButtons.className = "live-actions";
  const submitButton = doc.createElement("button");
  submitButton.type = "submit";
  submitButton.textContent = "연결하기";
  const cancelButton = doc.createElement("button");
  cancelButton.type = "button";
  cancelButton.textContent = "취소";
  formButtons.append(submitButton, cancelButton);
  form.append(idLabel, passwordLabel, formError, formButtons);
  section.replaceChildren(status, actionsRow, form);

  let busy = false;
  let current: StudentConnectionView | null = null;

  const render = (read: ConnectionRead) => {
    actionsRow.replaceChildren();
    if (read.kind === "unavailable") {
      current = null;
      status.textContent = "연결 상태를 확인하지 못했어요.";
      const reload = doc.createElement("button");
      reload.type = "button";
      reload.textContent = "다시 확인";
      reload.addEventListener("click", () => void reloadState());
      actionsRow.append(reload);
      return;
    }
    current = read.view;
    const presentation = describeConnection(read.view);
    const headline = doc.createElement("p");
    headline.textContent = presentation.headline;
    const parts: Node[] = [headline];
    for (const line of presentation.lines) {
      const p = doc.createElement("p");
      p.textContent = line;
      parts.push(p);
    }
    status.replaceChildren(...parts);
    for (const action of presentation.actions) {
      const button = doc.createElement("button");
      button.type = "button";
      button.textContent = action.label;
      button.addEventListener("click", () => void runAction(action.id));
      actionsRow.append(button);
    }
  };

  const reloadState = async () => {
    if (busy) return;
    busy = true;
    status.textContent = "연결 상태를 확인 중이에요.";
    actionsRow.replaceChildren();
    render(await loadStudentConnection());
    busy = false;
  };

  const runAction = async (id: ConnectionActionId) => {
    if (id === "connect" || id === "retry") {
      formError.textContent = "";
      if (current?.loginId) idInput.value = current.loginId;
      form.hidden = false;
      idInput.focus();
      return;
    }
    if (id === "reload") return reloadState();
    if (busy) return;
    busy = true;
    if (id === "disconnect") onChanging();
    status.textContent = id === "collect" ? "수집 중이에요." : "연결을 해제 중이에요.";
    actionsRow.replaceChildren();
    render(id === "collect" ? await requestStudentCollection() : await requestStudentDisconnect());
    busy = false;
    onChanged();
  };

  cancelButton.addEventListener("click", () => {
    form.hidden = true;
    passwordInput.value = "";
    formError.textContent = "";
  });

  form.addEventListener("submit", (event) => {
    event.preventDefault();
    if (busy) return;
    busy = true;
    onChanging();
    const loginId = idInput.value;
    const password = passwordInput.value;
    passwordInput.value = "";
    formError.textContent = "";
    status.textContent = "연결 중이에요.";
    actionsRow.replaceChildren();
    void (async () => {
      const result = await submitStudentConnection(fetch, loginId, password);
      // A new session cookie can arrive even if the response body is unreadable.
      onChanged();
      if (result.kind === "view") {
        form.hidden = true;
        render(result);
      } else if (result.kind === "invalid_input") {
        formError.textContent = "아이디와 비밀번호를 확인해 주세요.";
        render(current ? { kind: "view", view: current } : await loadStudentConnection());
      } else {
        formError.textContent = "연결 요청 결과를 확인하지 못했어요.";
        render(await loadStudentConnection());
      }
      busy = false;
    })();
  });

  void reloadState();
}
