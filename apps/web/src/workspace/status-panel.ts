import {
  OPERATIONS,
  type WorkspaceOperation,
  type WorkspaceStatus,
} from "../../../../packages/contracts/src/workspace-proof-status.js";

export { OPERATIONS, type WorkspaceOperation, type WorkspaceStatus };

export type WorkspaceStatusInput =
  Readonly<Partial<Record<WorkspaceOperation, WorkspaceStatus>>>;

const operationLabels: Record<WorkspaceOperation, string> = {
  driveUpload: "Drive 업로드",
  gmailRead: "Gmail 스레드 읽기",
  professorDraft: "교수님 메일 초안 생성",
  calendarCreate: "Calendar 일정 생성",
};

const statusLabels: Record<WorkspaceStatus, string> = {
  verified: "검증된 결과",
  synthetic: "합성 데모",
  missing: "미확인",
  revoked: "권한 철회됨",
  unavailable: "사용 불가",
};

export interface WorkspaceStatusRow {
  operation: WorkspaceOperation;
  label: string;
  status: WorkspaceStatus;
  statusLabel: string;
}

function normalizeStatus(value: unknown): WorkspaceStatus {
  switch (value) {
    case "verified":
    case "synthetic":
    case "missing":
    case "revoked":
    case "unavailable":
      return value;
    default:
      return "missing";
  }
}

export function workspaceStatusRows(
  input: WorkspaceStatusInput,
): WorkspaceStatusRow[] {
  return OPERATIONS.map(operation => {
    const status = normalizeStatus(input[operation]);

    return {
      operation,
      label: operationLabels[operation],
      status,
      statusLabel: statusLabels[status],
    };
  });
}

export function mountWorkspaceStatusPanel(
  root: HTMLElement,
  initial: WorkspaceStatusInput = {},
) {
  const doc = root.ownerDocument;
  const section = doc.createElement("section");
  const heading = doc.createElement("h2");
  const list = doc.createElement("dl");

  heading.textContent = "Workspace 작업 상태";
  section.append(heading, list);
  root.append(section);

  function update(input: WorkspaceStatusInput): void {
    const nodes = workspaceStatusRows(input).flatMap(row => {
      const term = doc.createElement("dt");
      const value = doc.createElement("dd");

      term.textContent = row.label;
      value.textContent = row.statusLabel;
      value.dataset.status = row.status;

      return [term, value];
    });

    list.replaceChildren(...nodes);
  }

  update(initial);

  return {
    update,
    dispose(): void {
      section.remove();
    },
  };
}

const escapeHTML = (text: string) => text.replace(/[&<>"']/g, ch =>
  ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[ch]!);

/** GW06.2: option C's 설정 pane. Plain markup with one action hook (data-ws-act="disconnect"); connecting is a
 *  top-level navigation to the gateway, which returns to #settings/workspace-<result>. */
export function workspacePaneHTML(view: import("../live/workspace.js").WorkspaceView): string {
  const notice = view.notice ? `<p class="t-cap set-why" role="status">${escapeHTML(view.notice)}</p>` : "";
  const body = view.availability.state !== "ok"
    ? `<p class="t-cap muted set-why" role="status">${escapeHTML(view.availability.reason)}</p>`
    : `<dl class="ws-rows">${view.rows.map(row => `<div class="sess-row ws-row"><dt class="grow">${escapeHTML(row.label)}</dt>`
      + `<dd><span class="tag line" data-status="${row.status}">${escapeHTML(row.statusLabel)}</span></dd>`
      + `<dd class="t-cap muted set-why ws-why">${escapeHTML(row.reason)}</dd></div>`).join("")}</dl>`;
  const act = view.connect === "available"
    ? `<a class="btn btn-xs set-act" href="/api/student/workspace/connect">Google 계정 연결</a>`
    : view.connect === "connected"
      ? `<button class="btn btn-ghost btn-xs set-act" type="button" data-ws-act="disconnect">Google 연결 해제</button>` : "";
  return `<section class="pane set-pane set-ws" aria-labelledby="c-set-ws-h"><h3 class="t-ui" id="c-set-ws-h">Google Workspace</h3>`
    + `${notice}${body}${act}<p class="t-cap muted set-why">메일은 초안까지만 만들고 보내지 않아요.</p></section>`;
}
