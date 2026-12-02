import type { Availability, InboxItemView, Source, ViewModel } from "../core/types.js";
import type { InboxReadView, StudentInboxRead } from "../student-inbox.js";
import { classificationLabels } from "./classification-labels.js";

/** One projection for the existing inbox and board tray; a title is never a classification or a body excerpt. */
export function projectStudentInbox(read: StudentInboxRead | null, epoch: number, retained = false): {
  items: InboxItemView[]; sources: Record<string, Source>; availability: Availability; read: InboxReadView;
} {
  const items: InboxItemView[] = [], sources: Record<string, Source> = {};
  if (!read || read.kind !== "ready") {
    const reason = !read ? "최근 수집한 공지·과제를 확인하고 있어요."
      : read.kind === "changed" ? "현재 수집 결과를 다시 확인해야 해요. 수집·연결 상태를 확인한 뒤 새로고침해 주세요."
      : read.kind === "unauthorized" ? "학생 계정 연결과 조회 권한을 다시 확인해 주세요."
      : "최근 수집한 공지·과제를 읽지 못했어요. 잠시 후 다시 확인해 주세요.";
    return { items, sources, availability: { state: read ? "unavailable" : "loading", reason },
      read: { label: read ? "새 항목 모름" : "확인 중", count: null, more: false, pending: false } };
  }
  const value = read.value;
  for (const course of value.courses) for (const entry of course.items) {
    const id = JSON.stringify([value.roundId, course.courseKey, entry.artifactId, entry.revisionId]);
    const summary = entry.classification ? "분류를 누르면 원문 근거를 확인할 수 있어요." : "분류 모름";
    const source: Source = { id, kind: entry.kind, courseId: course.courseKey, title: entry.title,
      label: `${entry.kind === "assignment" ? "과제" : "공지"} · ${entry.modifiedAt}`, chip: "저장된 원문",
      body: "", highlight: null, timecode: null, note: summary,
      readRef: { courseKey: course.courseKey, artifactId: entry.artifactId, revisionId: entry.revisionId, epoch } };
    sources[id] = source;
    items.push({ id, courseId: course.courseKey, kind: "공지", title: entry.title, summary,
      time: entry.modifiedAt, sourceId: id, source, why: null, dday: null, action: null, fresh: false, stale: false, classification: entry.classification });
  }
  const incomplete = value.cursor !== null || value.courses.some(course => course.state === "unknown");
  const label = (retained ? "이전 저장 회차 · " : "") + (incomplete ? `${value.baseline ? "첫 수집 · " : ""}${items.length ? `${items.length}건 확인 · ` : ""}전체 모름`
    : value.baseline ? `첫 수집 · ${items.length}건` : `새 소식 ${items.length}건`);
  const unknown = value.courses.filter(course => course.state === "unknown").length;
  const notes = [retained ? "최근 수집 시도는 완료되지 않았어요. 이전에 저장된 회차의 목록이에요." : "",
    value.baseline ? "첫 수집에 저장된 목록이에요. 이전 수집과의 비교는 아직 없어요."
      : retained ? "그 저장 회차에서 추가되거나 바뀐 원문이에요." : "마지막 수집에서 추가되거나 바뀐 원문이에요.",
    "제목으로 휴강·마감을 판정하지 않아요. 본문을 열어 확인해 주세요.",
    unknown ? `${unknown}개 과목의 새 항목은 아직 모름이에요.` : "",
    value.cursor ? "아직 읽지 않은 목록이 남아 있어 전체 개수는 모름이에요." : "",
    read.moreError ? "다음 목록을 읽지 못했어요. 다시 더 보기를 눌러 주세요." : "",
    read.capped ? "이번에는 확인한 앞부분만 표시해요. 전체 개수는 아직 모름이에요." : ""].filter(Boolean);
  return { items, sources, availability: { state: items.length || incomplete ? "ok" : "empty", reason: notes.join(" ") },
    read: { label, count: incomplete ? null : items.length, more: !!value.cursor && !read.capped, pending: !!read.pending } };
}

const escape = (value: string) => value.replace(/[&<>"']/g, char => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[char]!));
export const studentInboxLabel = (vm: ViewModel): string => vm.inboxRead?.label ?? "새 항목 모름";
export const studentInboxBadge = (vm: ViewModel): string => vm.inboxRead?.count == null ? "?" : vm.inboxRead.count ? String(vm.inboxRead.count) : "";
function evidenceLabels(item: InboxItemView): string {
  if (!item.classification) return "분류 모름";
  const buttons = classificationLabels(item.classification).map(({ key, label }) =>
    `<button type="button" class="lms-btn lms-btn--ghost" data-student-inbox-source="${escape(item.sourceId)}" data-inbox-evidence="${key}">${escape(label)}</button>`);
  if (item.classification.urgency.level === "unspecified") buttons.push("긴급도 미명시");
  return buttons.join(" ");
}
/** Replaces only each option's existing live empty branch, never its preview triage controls. */
export function studentInboxHtml(vm: ViewModel): string {
  return `<div class="lms-inbox-read"><p class="t-label"><b>${escape(studentInboxLabel(vm))}</b></p><p class="t-cap">${escape(vm.availability.inbox.reason)}</p>`
    + vm.inbox.map(item => `<article class="lms-inbox-entry"><p class="t-cap">${escape(vm.courses.find(course => course.id === item.courseId)?.name ?? item.courseId)} · ${item.source.kind === "assignment" ? "과제" : "공지"}</p><h3 class="t-title">${escape(item.title || "제목 없는 원문")}</h3><p class="t-cap">${evidenceLabels(item)}</p><p class="t-cap">${escape(item.time)}</p><button type="button" class="lms-btn lms-btn--ghost" data-student-inbox-source="${escape(item.sourceId)}">본문 열기</button></article>`).join("")
    + (vm.inboxRead?.more ? `<button type="button" class="lms-btn lms-btn--ghost" data-student-inbox-next${vm.inboxRead.pending ? " disabled" : ""}>${vm.inboxRead.pending ? "확인 중…" : "더 보기"}</button>` : "") + "</div>";
}
export const studentInboxCss = ".lms-inbox-read{padding:12px;overflow-wrap:anywhere}.lms-inbox-entry{padding:14px 0;border-top:1px solid var(--line,#d5d9df)}.lms-inbox-entry h3{margin:6px 0}.lms-inbox-entry p{margin:4px 0}.lms-inbox-read>button{margin-top:10px}";
