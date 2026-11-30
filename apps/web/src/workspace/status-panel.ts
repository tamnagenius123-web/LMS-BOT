export const OPERATIONS = [
  "driveUpload",
  "gmailRead",
  "professorDraft",
  "calendarCreate",
] as const;

export type WorkspaceOperation =
  typeof OPERATIONS[number];

export type WorkspaceStatus =
  | "verified"
  | "synthetic"
  | "missing"
  | "revoked"
  | "unavailable";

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
