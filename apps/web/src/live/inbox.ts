import type { Availability, InboxItemView, Source, ViewModel } from "../core/types.js";
import { kst, kstStamp } from "../core/kst.js";
import type { InboxReadView, StudentInboxRead } from "../student-inbox.js";
import { classificationLabels } from "./classification-labels.js";
import type { StudentLectureNoticeRow } from "../../../../packages/contracts/src/student-lecture-notices.js";

/** One projection for the existing inbox and board tray; a title is never a classification or a body excerpt. */
/** U54: an assignment's LMS deadline in KST, with D-n by KST calendar day until the instant passes, then 지난 마감. A row
 *  without a stored deadline says so; a value that is not a timestamp is shown as it is, without a count. */
function deadlineWords(dueAt: string | undefined, now: Date): { time: string; dday: string | null } {
  if (dueAt === undefined) return { time: "LMS 마감 정보 없음", dday: null };
  const at = Date.parse(dueAt), stamp = kstStamp(dueAt);
  if (stamp === dueAt || Number.isNaN(at)) return { time: "마감 " + dueAt, dday: null };
  if (at <= now.getTime()) return { time: "지난 마감 · " + stamp, dday: null };
  const day = (d: Date) => { const t = kst(d); return Date.UTC(t.y, t.m - 1, t.d); };
  const days = Math.round((day(new Date(at)) - day(now)) / 86_400_000), dday = days ? "D-" + days : "D-day";
  return { time: `마감 ${stamp} · ${dday}`, dday };
}

export function projectStudentInbox(read: StudentInboxRead | null, epoch: number, retained = false, now = new Date()): {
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
    const summary = entry.removed ? REMOVED_NOTE : entry.unreadable ? UNREADABLE[entry.unreadable]
      : entry.classification ? "분류를 누르면 원문 근거를 확인할 수 있어요." : "분류 모름";
    // U57: a deleted assignment's LMS deadline is no longer proposed; the row shows when its original was last stored.
    const due = entry.kind === "assignment" && !entry.removed ? deadlineWords(entry.dueAt, now) : null;
    const time = due ? due.time : kstStamp(entry.modifiedAt), timeISO = due ? entry.dueAt ?? "" : entry.modifiedAt;
    const source: Source = { id, kind: entry.kind, courseId: course.courseKey, title: entry.title,
      label: `${entry.kind === "assignment" ? "과제" : "공지"} · ${time}`, chip: entry.removed ? REMOVED : "저장된 원문",
      body: "", highlight: null, timecode: null, note: summary,
      readRef: { courseKey: course.courseKey, artifactId: entry.artifactId, revisionId: entry.revisionId, epoch },
      ...entry.unreadable ? { unreadable: entry.unreadable } : {} };
    sources[id] = source;
    items.push({ id, courseId: course.courseKey, kind: "공지", title: entry.title, summary,
      time, timeISO, sourceId: id, source, why: null, dday: due?.dday ?? null, action: null, fresh: false, stale: false,
      classification: entry.removed ? null : entry.classification, ...entry.removed ? { removed: true as const } : {} });
  }
  const removedCount = items.filter(item => item.removed).length, originalCount = items.length - removedCount;
  const removedWords = removedCount ? `${REMOVED} ${removedCount}건` : "";
  const comparisons = value.lectureComparisons;
  if (comparisons?.state === "ready") for (const entry of comparisons.items) {
    const id = "lecture-comparison:" + entry.id;
    const source: Source = { id, kind: "video", courseId: entry.courseKey, title: entry.title,
      label: lectureNoticeLabel(entry), chip: lectureNoticeTime(entry), body: entry.quote, highlight: null,
      timecode: entry.startSeconds === null ? null : clock(entry.startSeconds), note: "저장된 전사 날짜 근거 · 영상 재생은 연결되지 않았어요." };
    sources[id] = source;
    items.push({ id, courseId: entry.courseKey, kind: entry.status === "video_only_as_of" ? "영상에서만" : "공지", title: entry.title,
      summary: entry.quote, time: entry.asOf ? kstStamp(entry.asOf) : "비교 기준 시각 미확인",
      ...(entry.asOf ? { timeISO: entry.asOf } : {}), sourceId: id, source, why: lectureNoticeLabel(entry),
      dday: null, action: null, fresh: false, stale: false, classification: null, lectureComparison: entry });
  }
  const incomplete = value.cursor !== null || value.courses.some(course => course.state === "unknown");
  const label = (retained ? "이전 저장 회차 · " : "") + (incomplete ? `${value.baseline ? "첫 수집 · " : ""}${originalCount ? `${originalCount}건 확인 · ` : ""}${removedWords ? removedWords + " 확인 · " : ""}전체 모름`
    : value.baseline ? `첫 수집 · ${originalCount}건` : `새 소식 ${originalCount}건${removedWords ? " · " + removedWords : ""}`);
  const unknown = value.courses.filter(course => course.state === "unknown").length;
  // A first collection has nothing to compare; an older server that sends no removals field claims nothing either.
  const removalsUnknown = value.baseline ? 0 : value.courses.filter(course => course.state === "known" && course.removals === "unknown").length;
  // DP04.8: a list read to the end with nothing in it says so, and never asks to open bodies that are not there.
  const none = !originalCount && !removedCount && !incomplete;
  const notes = [retained ? "최근 수집 시도는 완료되지 않았어요. 이전에 저장된 회차의 목록이에요." : "",
    none ? (value.baseline ? "첫 수집에 저장된 공지·과제가 없어요."
      : retained ? "그 저장 회차에서 추가되거나 바뀐 공지·과제가 없어요." : "마지막 수집에서 추가되거나 바뀐 공지·과제가 없어요.")
    : value.baseline ? "첫 수집에 저장된 목록이에요. 이전 수집과의 비교는 아직 없어요."
      : (retained ? "그 저장 회차에서 추가되거나 바뀐" : "마지막 수집에서 추가되거나 바뀐") + (removedCount ? " 원문과 학교 목록에서 사라진 원문이에요." : " 원문이에요."),
    none ? "" : "제목으로 휴강·마감을 판정하지 않아요. 본문을 열어 확인해 주세요.",
    unknown ? `${unknown}개 과목의 새 항목은 아직 모름이에요.` : "",
    removalsUnknown ? `${removalsUnknown}개 과목은 삭제 여부를 아직 몰라요. 학교 목록을 처음부터 끝까지 읽은 회차끼리만 비교해요.` : "",
    value.cursor ? "아직 읽지 않은 목록이 남아 있어 전체 개수는 모름이에요." : "",
    read.moreError ? "다음 목록을 읽지 못했어요. 다시 더 보기를 눌러 주세요." : "",
    read.capped ? "이번에는 확인한 앞부분만 표시해요. 전체 개수는 아직 모름이에요." : ""].filter(Boolean);
  const spokenCount = comparisons?.items.filter(row => row.status !== "matched").length ?? 0;
  const comparisonUnknown = comparisons?.state !== "ready" || !!comparisons.cursor || !!read.comparisonCapped || !!read.comparisonMoreError;
  const comparisonLabel = comparisons?.state !== "ready" ? "영상 날짜 비교를 읽지 못했어요 · 전체 모름"
    : `영상 날짜 비교 ${spokenCount}건${comparisonUnknown ? " 확인 · 전체 모름" : ""}`
      + (read.comparisonMoreError ? " · 다음 비교 결과를 읽지 못했어요. 다시 더 보기를 눌러 주세요." : "");
  return { items, sources, availability: { state: items.length || incomplete ? "ok" : "empty", reason: notes.join(" ") },
    read: { label, count: incomplete ? null : originalCount, more: !!value.cursor && !read.capped, pending: !!read.pending,
      comparisons: { label: comparisonLabel, count: comparisonUnknown ? null : spokenCount,
        more: !!comparisons?.cursor && !read.comparisonCapped, pending: !!read.comparisonPending } } };
}

// U91: an image or embed alone was not judged; the student reads it in the LMS.
const UNREADABLE = { image: "본문이 이미지로만 되어 있어요 · LMS에서 확인해 주세요",
  media: "본문이 영상이나 첨부 미디어로만 되어 있어요 · LMS에서 확인해 주세요" } as const;
const REMOVED = "학교에서 삭제됨", REMOVED_NOTE = "학교 목록에서 사라졌어요. 저장된 마지막 원문은 지우지 않고 남겨 두었어요.";
const escape = (value: string) => value.replace(/[&<>"']/g, char => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[char]!));
const clock = (seconds: number) => `${String(Math.floor(seconds / 60)).padStart(2, "0")}:${String(Math.floor(seconds % 60)).padStart(2, "0")}`;
export const lectureNoticeTime = (row: StudentLectureNoticeRow) => row.startSeconds === null || row.endSeconds === null
  ? "전사 시각 미확인" : `${clock(row.startSeconds)}–${clock(row.endSeconds)} · 전사 구간`;
// asOf is a stored timestamp: said in KST (#962); the exact value stays on the row (InboxItemView.timeISO).
export const lectureNoticeLabel = (row: StudentLectureNoticeRow) => {
  const asOf = row.asOf ? kstStamp(row.asOf) : null;
  return row.status === "matched" ? "서면 공지에 같은 날짜 있음" + (asOf ? ` · ${asOf} 기준` : "")
    : row.status === "video_only_as_of" ? `영상에서만 언급된 날짜 · ${asOf} 기준 수집된 서면 공지에서 찾지 못했어요.`
    : `날짜 비교 대기 · ${asOf ? asOf + " 기준 " : ""}공지 수집 범위와 전사 근거를 확인해야 해요.`;
};
export const studentInboxLabel = (vm: ViewModel): string => vm.inboxRead?.label ?? "새 항목 모름";
export const studentInboxBadge = (vm: ViewModel): string => vm.inboxRead?.count == null ? "?" : vm.inboxRead.count ? String(vm.inboxRead.count) : "";
function evidenceLabels(item: InboxItemView): string {
  if (!item.classification) return "분류 모름";
  const buttons = classificationLabels(item.classification).map(({ key, label }) =>
    `<button type="button" class="lms-btn lms-btn--ghost" data-student-inbox-source="${escape(item.sourceId)}" data-inbox-evidence="${key}">${escape(label)}</button>`);
  if (item.classification.urgency.level === "unspecified") buttons.push("긴급도 미명시");
  return buttons.join(" ");
}
type InboxFilter = "all" | "video";
let selectedFilter: InboxFilter = "all";
export function setStudentInboxFilter(doc: Document, vm: ViewModel, filter: InboxFilter) {
  selectedFilter = filter;
  doc.querySelectorAll<HTMLElement>(".lms-inbox-read").forEach(host => {
    const focused = host.contains(doc.activeElement);
    host.innerHTML = studentInboxContents(vm, filter);
    if (focused) host.querySelector<HTMLButtonElement>(`[data-student-inbox-filter="${filter}"]`)?.focus();
  });
}
/** Replaces only each option's existing live empty branch, never its preview triage controls. */
export function studentInboxHtml(vm: ViewModel, filter: InboxFilter = selectedFilter): string {
  return `<div class="lms-inbox-read">${studentInboxContents(vm, filter)}</div>`;
}
function studentInboxContents(vm: ViewModel, filter: InboxFilter): string {
  const comparisons = vm.inboxRead?.comparisons;
  const tabs = `<div role="tablist" aria-label="새 항목 유형">${(["all", "video"] as const).map(key =>
    `<button type="button" role="tab" aria-selected="${filter === key}" data-student-inbox-filter="${key}">${key === "all" ? "전체" : "영상"}</button>`).join("")}</div>`;
  const items = filter === "all" ? vm.inbox : vm.inbox.filter(item => item.lectureComparison && item.lectureComparison.status !== "matched");
  return tabs + `<p class="t-label"><b>${escape(filter === "all" ? studentInboxLabel(vm) : comparisons?.label ?? "영상 날짜 비교 모름")}</b></p>`
    + `<p class="t-cap">${escape(filter === "all" ? vm.availability.inbox.reason
      : "저장된 전사 날짜와 서면 공지를 비교한 결과예요. ‘영상에서만’은 표시된 기준 시각의 수집 범위에 한정돼요.")}</p>`
    + (filter === "all" && comparisons ? `<p class="t-cap">${escape(comparisons.label)}</p>` : "")
    + items.map(item => {
      const course = escape(vm.courses.find(course => course.id === item.courseId)?.name ?? item.courseId);
      const row = item.lectureComparison;
      return row ? `<article class="lms-inbox-entry lms-lecture-candidate"><p class="t-cap">${course} · ${escape(lectureNoticeLabel(row))}</p>`
        + `<h3 class="t-title">${escape(item.title || "제목 없는 강의")}</h3><p>${escape(row.date ?? "날짜 미확정")} · ${escape(lectureNoticeTime(row))}</p>`
        + `<p class="lms-lecture-quote">${escape(row.quote)}</p><p class="t-cap">저장된 전사 근거 · 영상 재생은 연결되지 않았어요.</p></article>`
        : item.removed ? `<article class="lms-inbox-entry lms-inbox-removed"><p class="t-cap">${course} · ${item.source.kind === "assignment" ? "과제" : "공지"} · <b>${REMOVED}</b></p><h3 class="t-title">${escape(item.title || "제목 없는 원문")}</h3><p class="t-cap">${REMOVED_NOTE}</p><p class="t-cap">${item.timeISO ? `마지막 저장 <time datetime="${escape(item.timeISO)}">${escape(item.time)}</time>` : escape(item.time)}</p><button type="button" class="lms-btn lms-btn--ghost" data-student-inbox-source="${escape(item.sourceId)}">본문 열기</button></article>`
        : `<article class="lms-inbox-entry"><p class="t-cap">${course} · ${item.source.kind === "assignment" ? "과제" : "공지"}</p><h3 class="t-title">${escape(item.title || "제목 없는 원문")}</h3><p class="t-cap">${item.source.unreadable ? escape(UNREADABLE[item.source.unreadable]) : evidenceLabels(item)}</p><p class="t-cap">${item.timeISO ? `<time datetime="${escape(item.timeISO)}">${escape(item.time)}</time>` : escape(item.time)}</p><button type="button" class="lms-btn lms-btn--ghost" data-student-inbox-source="${escape(item.sourceId)}">본문 열기</button></article>`;
    }).join("")
    + (filter === "all" && vm.inboxRead?.more ? `<button type="button" class="lms-btn lms-btn--ghost" data-student-inbox-next${vm.inboxRead.pending ? " disabled" : ""}>${vm.inboxRead.pending ? "확인 중…" : "더 보기"}</button>` : "")
    + (comparisons?.more ? `<button type="button" class="lms-btn lms-btn--ghost" data-student-inbox-next="comparisons"${comparisons.pending ? " disabled" : ""}>${comparisons.pending ? "확인 중…" : "영상 비교 더 보기"}</button>` : "");
}
export const studentInboxCss = ".lms-inbox-read{padding:12px;overflow-wrap:anywhere}.lms-inbox-entry{padding:14px 0;border-top:1px solid var(--line,#d5d9df)}.lms-inbox-entry h3{margin:6px 0}.lms-inbox-entry p{margin:4px 0}.lms-inbox-read>button{margin-top:10px}.lms-lecture-candidate{border:1px dashed var(--line,#64748b);padding:12px;margin:10px 0}.lms-lecture-quote{white-space:pre-wrap}.lms-inbox-removed h3{text-decoration:line-through;text-decoration-thickness:1px}.lms-inbox-removed b{background:var(--need,#ff5a1f);color:var(--need-ink,#0a0c12);padding:0 6px;font-weight:700;white-space:nowrap}.lms-inbox-read [role=tablist]{display:flex;gap:8px}.lms-inbox-read [aria-selected=true]{font-weight:700;text-decoration:underline}";
