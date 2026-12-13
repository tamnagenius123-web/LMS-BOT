import { expiredBlock, isSessionExpired } from "./live/session-expired.js";
import { z } from "zod";
import { COURSE_LABEL_STYLE, COURSE_SELECT_STYLE, nameChosenCourse } from "./course-select.js";
import { refKey } from "../../../packages/contracts/src/artifacts.js";
import type { StudentLecture, StudentLectureNoticeComparison, StudentLecturesPage } from "../../../packages/contracts/src/student-lectures.js";
import { LECTURE_STEPS, type LectureStep } from "../../../packages/contracts/src/lecture-pipeline.js";

export const LECTURES_INVALIDATED_EVENT = "student-lectures-invalidated";
export const LECTURE_COMPARISON_SAVED_EVENT = "student-lecture-comparison-saved";
const ref = z.strictObject({ tenantId: z.string().min(1), artifactId: z.string().min(1), revisionId: z.string().min(1) });
const range = { index: z.number().int().nonnegative(), startSeconds: z.number().finite().nonnegative(), endSeconds: z.number().finite().nonnegative() };
const segment = z.strictObject({ ...range, text: z.string(), transcriptRef: ref }).refine(v => v.endSeconds >= v.startSeconds);
const gap = z.strictObject(range).refine(v => v.endSeconds >= v.startSeconds);
const pendingReasons = ["scan_incomplete", "scan_unverifiable", "notice_dates_unresolved", "transcript_incomplete", "transcript_date_unresolved"] as const;
const comparisonEntry = z.strictObject({ id: z.string().min(1), date: z.string().min(1).nullable(), quote: z.string(),
  startSeconds: z.number().finite().nonnegative().nullable(), endSeconds: z.number().finite().nonnegative().nullable(),
  status: z.enum(["matched", "video_only_as_of", "comparison_pending"]), asOf: z.string().nullable(),
  pendingReason: z.enum(pendingReasons).nullable().optional(),
}).refine(value => (value.startSeconds === null ? value.endSeconds === null
  : value.endSeconds !== null && value.endSeconds > value.startSeconds)
  && (value.status === "comparison_pending" || value.date !== null)
  && (value.status !== "video_only_as_of" || (value.asOf !== null && Number.isFinite(Date.parse(value.asOf)))));
const comparison: z.ZodType<StudentLectureNoticeComparison> = z.strictObject({
  status: z.enum(["not_compared", "pending", "ready"]), entries: z.array(comparisonEntry),
  pendingReason: z.enum([...pendingReasons, "no_transcript_dates"]).nullable().optional(),
  unresolvedNotices: z.array(z.strictObject({ quote: z.string().min(1), noticeRef: ref.extend({ anchor: z.strictObject({
    kind: z.literal("span"), start: z.number().int().nonnegative(), end: z.number().int().positive() }) }) })).optional(),
}).refine(value => (value.status !== "not_compared" || value.entries.length === 0)
  && new Set(value.entries.map(entry => entry.id)).size === value.entries.length);
const highlight = z.strictObject({ candidateId: z.string().min(1), playbackSeconds: z.number().finite().nonnegative(),
  selectionReason: z.string().min(1), transcriptRef: ref.extend({ anchor: z.strictObject({ kind: z.literal("time"),
    startSeconds: z.number().finite().nonnegative(), endSeconds: z.number().finite().nonnegative() }) }),
}).refine(v => v.transcriptRef.anchor.endSeconds > v.transcriptRef.anchor.startSeconds
  && v.playbackSeconds >= v.transcriptRef.anchor.startSeconds && v.playbackSeconds < v.transcriptRef.anchor.endSeconds);
const compared = z.strictObject({ status: z.literal("compared") });
const lecture: z.ZodType<StudentLecture> = z.strictObject({ title: z.string(), sourceRef: ref, bundleRef: ref, transcriptRef: ref.nullable(),
  status: z.enum(["complete", "partial", "processing", "failed"]), segments: z.array(segment), gaps: z.array(gap),
  highlights: z.array(highlight), highlightStatus: z.enum(["unavailable", "ready"]), noticeComparison: comparison.optional(),
  waiting: z.enum(["speech_route_required", "speech_key_rejected", "media_retrying"]).optional(),
  gaveUp: z.literal(true).optional(),
  replacing: z.enum(["processing", "failed"]).optional(),
  stoppedAt: z.enum(LECTURE_STEPS).optional(),
  removed: z.literal(true).optional(),
}).refine(value => {
  const tenant = value.sourceRef.tenantId;
  return value.bundleRef.tenantId === tenant && (!value.transcriptRef || value.transcriptRef.tenantId === tenant)
    && value.segments.every(s => value.transcriptRef && refKey(s.transcriptRef) === refKey(value.transcriptRef))
    && (value.transcriptRef !== null || !value.noticeComparison?.entries.length)
    && (value.highlightStatus === "ready") === (value.highlights.length > 0)
    && value.highlights.every(h => value.transcriptRef && refKey(h.transcriptRef) === refKey(value.transcriptRef))
    && new Set([...value.segments, ...value.gaps].map(s => s.index)).size === value.segments.length + value.gaps.length;
});
const page: z.ZodType<StudentLecturesPage> = z.strictObject({ status: z.enum(["empty", "ready", "in_progress"]),
  lectures: z.array(lecture), cursor: z.string().min(1).nullable(),
}).refine(value => value.status !== "empty" || value.lectures.length === 0);
/** #1060: one honest sentence per pending reason; undated notice phrases are quoted from the notice body. */
const waiting = (reason: StudentLectureNoticeComparison["pendingReason"], unresolved: readonly string[]) => {
  switch (reason) {
    case "notice_dates_unresolved": return unresolved.length
      ? `날짜 비교 대기 · 서면 공지의 ${unresolved.map(quote => `「${quote}」`).join(", ")}를 날짜로 확정하지 못해 비교를 기다려요.`
      : "날짜 비교 대기 · 서면 공지의 날짜 표현을 확정하지 못해 비교를 기다려요.";
    case "scan_incomplete": return "날짜 비교 대기 · 이 과목의 서면 공지를 아직 다 수집하지 못했어요.";
    case "scan_unverifiable": return "날짜 비교 대기 · 서면 공지 수집 범위를 확인할 수 없어요.";
    case "transcript_incomplete": return "날짜 비교 대기 · 전사가 아직 끝나지 않아 비교를 기다려요.";
    case "transcript_date_unresolved": return "날짜 비교 대기 · 전사의 날짜 표현을 하나의 날짜로 확정하지 못했어요.";
    case "no_transcript_dates": return "비교할 날짜 후보가 없어요.";
    default: return null;
  }
};
const time = (seconds: number) => `${String(Math.floor(seconds / 60)).padStart(2, "0")}:${String(Math.floor(seconds % 60)).padStart(2, "0")}`;
const STEP_NAMES: Record<LectureStep, string> = { resolve: "영상 확인", "download.prepare": "다운로드 준비", "download.complete": "다운로드",
  "audio.extract": "오디오 추출", transcribe: "전사", stitch: "전사 정리" };
const states = { complete: "전사 완료", partial: "일부 전사 · 전사가 없는 구간을 확인해 주세요.", processing: "전사 처리 중", failed: "전사 처리 실패" };
const accessFailure = (status: number) => status === 401 ? "학생 계정을 다시 연결해 주세요."
  : status === 403 ? "이 과목의 강의를 볼 권한이 없어요. 계정과 수강 상태를 확인해 주세요."
  : status === 404 ? "현재 이 과목이나 강의 자료를 찾을 수 없어요. 시간표에서 다시 확인해 주세요."
  : status === 409 ? "계정이나 강의 자료가 변경됐어요. 시간표에서 다시 확인한 뒤 열어 주세요." : null;

/** One live readback panel shared by the four course views. No media or preview defaults. */
export function mountCourseLectures(doc: Document, fetcher: typeof fetch = fetch) {
  const el = <K extends keyof HTMLElementTagNameMap>(tag: K, text = "") => {
    const node = doc.createElement(tag); node.textContent = text; return node;
  };
  const panel = el("section");
  panel.setAttribute("aria-label", "저장된 강의 자료");
  panel.style.minWidth = "0"; panel.style.overflowWrap = "anywhere"; panel.style.marginTop = "1.5rem";
  const select = el("select"), label = el("label", "과목 ");
  label.style.cssText = COURSE_LABEL_STYLE; select.style.cssText = COURSE_SELECT_STYLE; label.append(select);
  const nameCourse = () => nameChosenCourse(select);
  const query = el("button", "강의 조회"); query.type = "button";
  const controls = el("div"); controls.style.display = "flex"; controls.style.flexWrap = "wrap"; controls.style.gap = ".5rem";
  controls.append(label, query);
  const status = el("p"); status.setAttribute("role", "status");
  const content = el("div");
  panel.append(el("h2", "저장된 강의"), controls,
    el("p", "영상 재생은 아직 연결되지 않았어요. 시각은 전사 구간의 위치입니다."), status, content);
  let pending: AbortController | null = null, epoch = 0, disposed = false, signature = "";
  let courses: readonly { id: string; name: string }[] = [], cursors: string[] = [];
  const events = new AbortController();
  function clearContent() {
    epoch++; pending?.abort(); pending = null; content.replaceChildren(); status.textContent = "";
    query.disabled = !select.value;
  }
  function clear() {
    clearContent(); courses = []; signature = ""; cursors = [];
    select.replaceChildren(); select.value = ""; nameCourse(); query.disabled = true; panel.hidden = true;
  }
  function setCourses(rows: readonly { id: string; name: string }[], selectedCourseId?: string) {
    if (disposed || doc.hidden) return;
    const next = JSON.stringify(rows.map(row => [row.id, row.name]));
    const selected = rows.some(row => row.id === selectedCourseId) ? selectedCourseId!
      : rows.some(row => row.id === select.value) ? select.value : "";
    if (next === signature && selected === select.value) return;
    clearContent(); courses = rows; signature = next; cursors = [];
    const placeholder = el("option", "과목 선택"); placeholder.value = "";
    select.replaceChildren(placeholder);
    for (const row of rows) { const option = el("option", row.name); option.value = row.id; select.append(option); }
    select.value = selected; nameCourse(); query.disabled = !selected; panel.hidden = !rows.length;
  }
  async function load() {
    const courseId = select.value;
    if (disposed || doc.hidden || !courses.some(row => row.id === courseId)) return;
    clearContent(); const mine = epoch, controller = new AbortController(); pending = controller;
    const current = () => !disposed && !doc.hidden && mine === epoch && pending === controller && select.value === courseId;
    let comparing = false;
    const pageButtons: HTMLButtonElement[] = [];
    const button = (text: string, action: () => void) => {
      const node = el("button", text); node.type = "button";
      node.addEventListener("click", () => { if (current() && !comparing) action(); }); pageButtons.push(node); return node;
    };
    const retry = () => content.append(button("재시도", () => void load()));
    const previous = () => { if (cursors.length) content.append(button("이전 페이지", () => { cursors.pop(); void load(); })); };
    query.disabled = true; status.textContent = "강의 자료를 불러오는 중이에요.";
    const params = new URLSearchParams({ courseId });
    const cursor = cursors.at(-1); if (cursor) params.set("cursor", cursor);
    async function compare(lecture: StudentLecture, message: HTMLElement) {
      if (!current() || comparing || !lecture.transcriptRef) return;
      comparing = true; query.disabled = true;
      for (const control of pageButtons) control.disabled = true;
      message.textContent = "저장된 서면 공지와 날짜를 비교하고 있어요.";
      try {
        const response = await fetcher("/api/student/lecture-notice-comparison", { method: "POST", credentials: "same-origin",
          cache: "no-store", redirect: "error", headers: { "content-type": "application/json", accept: "application/json" },
          body: JSON.stringify({ courseId, transcript: lecture.transcriptRef, ...(cursor ? { cursor } : {}) }),
          signal: AbortSignal.any([controller.signal, AbortSignal.timeout(10_000)]) });
        if (!current()) return;
        if (!response.ok) {
          // DP04.27: an expired session keeps the lecture on screen; the shared block offers 다시 로그인.
          if (isSessionExpired(response)) { message.replaceChildren(expiredBlock(doc)); return; }
          const reason = accessFailure(response.status);
          if (reason) { clearContent(); status.textContent = reason; return; }
          throw new Error("Comparison unavailable");
        }
        const value: unknown = await response.json(); if (!current()) return;
        compared.parse(value);
        doc.dispatchEvent(new Event(LECTURE_COMPARISON_SAVED_EVENT));
        void load();
      } catch {
        if (current()) message.textContent = "날짜를 비교하지 못했어요. 다시 비교해 주세요.";
      } finally {
        if (current()) {
          comparing = false; query.disabled = false;
          for (const control of pageButtons) control.disabled = false;
        }
      }
    }
    try {
      const response = await fetcher("/api/student/lectures?" + params, { method: "GET", credentials: "same-origin",
        cache: "no-store", redirect: "error", headers: { accept: "application/json" },
        signal: AbortSignal.any([controller.signal, AbortSignal.timeout(10_000)]) });
      if (!current()) return;
      if (!response.ok) {
        status.textContent = accessFailure(response.status) ?? "강의 자료를 불러오지 못했어요. 잠시 후 다시 시도해 주세요.";
        if (!accessFailure(response.status)) { previous(); retry(); }
        return;
      }
      const value: unknown = await response.json(); if (!current()) return;
      const found = page.parse(value);
      status.textContent = found.status === "in_progress" ? "강의 자료를 처리 중이에요. 준비된 전사만 표시합니다."
        : !found.lectures.length ? "아직 표시할 강의 자료가 없어요." : "";
      for (const lecture of found.lectures) {
        const article = el("article"); article.style.marginBlock = "1rem";
        article.append(el("h3", lecture.title || "제목 없는 강의"), el("p", states[lecture.status]));
        // U100: the school no longer lists it; what was stored stays readable.
        if (lecture.removed) article.append(el("p", "학교에서 내려간 강의예요 · 저장된 원문과 전사는 그대로 볼 수 있어요."));
        // LV02.1: transcription runs on the student's own key; tell them what to add.
        if (lecture.waiting === "speech_route_required" && lecture.status === "processing")
          article.append(el("p", "강의 전사를 하려면 연결 설정에서 내 OpenRouter 키를 '강의 전사'에 연결해 주세요."));
        // U62: a stopped lecture says why.
        if (lecture.waiting === "speech_key_rejected" && lecture.status === "processing")
          article.append(el("p", "강의 전사에 연결한 OpenRouter 키가 거절됐어요. 설정에서 키를 확인해 주세요."));
        // U99: a passing media fault is retried on a later collection; a lecture whose retries ran out says it tried.
        // U135: the professor replaced the video; the earlier transcript is shown until the new one is ready.
        if (lecture.replacing) article.append(el("p", lecture.replacing === "failed"
          ? "새 영상을 처리하지 못했어요 · 이전 영상의 전사를 보여 드려요." : "새 영상 처리 중 · 이전 영상의 전사를 보여 드려요."));
        if (lecture.waiting === "media_retrying" && lecture.status === "processing")
          article.append(el("p", "영상을 가져오는 중 일시적인 문제가 있어 다음 수집 때 다시 시도해요."));
        if (lecture.stoppedAt && lecture.status === "failed")
          article.append(el("p", lecture.gaveUp ? `${STEP_NAMES[lecture.stoppedAt]} 단계에서 여러 번 시도했지만 멈췄어요.`
            : `${STEP_NAMES[lecture.stoppedAt]} 단계에서 멈췄어요.`));
        const spoken: { startSeconds: number; endSeconds: number; node: HTMLElement }[] = [];
        for (const segment of lecture.segments) {
          const text = el("p", segment.text); text.style.whiteSpace = "pre-wrap";
          spoken.push({ startSeconds: segment.startSeconds, endSeconds: segment.endSeconds, node: text });
          article.append(el("p", `${time(segment.startSeconds)}–${time(segment.endSeconds)} · 전사 원문`), text);
        }
        if (lecture.gaps.length) {
          article.append(el("h4", "전사가 없는 구간"));
          for (const gap of lecture.gaps) article.append(el("p", `${time(gap.startSeconds)}–${time(gap.endSeconds)} · 아직 확인할 수 없는 내용`));
        }
        article.append(el("h4", "하이라이트"));
        if (lecture.highlightStatus !== "ready") article.append(el("p", lecture.transcriptRef
          ? "이 전사에 저장된 하이라이트가 없어요." : "전사가 준비되기 전이라 하이라이트도 없어요."));
        else {
          const list = el("ul"); list.setAttribute("aria-label", "하이라이트 장면");
          list.style.listStyle = "none"; list.style.padding = "0"; list.style.margin = "0";
          for (const frame of lecture.highlights) {
            const { startSeconds, endSeconds } = frame.transcriptRef.anchor, at = time(frame.playbackSeconds);
            const item = el("li"), figure = el("figure"), image = el("img"), missing = el("p", "장면 이미지를 불러오지 못했어요.");
            item.style.marginBlock = ".75rem"; figure.style.margin = "0";
            image.setAttribute("src", "/api/student/lectures?" + new URLSearchParams({ courseId, frame: frame.candidateId,
              transcript: frame.transcriptRef.artifactId, revision: frame.transcriptRef.revisionId }));
            image.setAttribute("alt", `${at} 장면`); image.setAttribute("loading", "lazy");
            image.style.display = "block"; image.style.maxWidth = "100%"; image.style.height = "auto";
            missing.hidden = true;
            image.addEventListener("error", () => { image.hidden = true; missing.hidden = false; }, { once: true });
            const caption = el("figcaption", `${at} 장면 · 선택 이유: ${frame.selectionReason}`); caption.style.whiteSpace = "pre-wrap";
            figure.append(image, missing, caption);
            const evidence = el("button", `전사 근거 ${time(startSeconds)}–${time(endSeconds)}`); evidence.type = "button";
            evidence.addEventListener("click", () => {
              const target = spoken.find(row => row.endSeconds > startSeconds && row.startSeconds < endSeconds)?.node;
              if (!target) return;
              target.setAttribute("tabindex", "-1"); target.scrollIntoView?.({ block: "center" }); target.focus();
            });
            item.append(figure, evidence); list.append(item);
          }
          article.append(list);
        }
        if (lecture.transcriptRef) {
          article.append(el("h4", "서면 공지와 날짜 비교"));
          const notice = lecture.noticeComparison;
          const unresolved = [...new Set((notice?.unresolvedNotices ?? []).map(item => item.quote))];
          if (!notice || notice.status === "not_compared") article.append(el("p", "현재 자료의 저장된 날짜 비교 결과를 확인하지 못했어요."));
          else if (notice.status === "pending") article.append(el("p",
            waiting(notice.pendingReason, unresolved) ?? "날짜 비교 대기 · 공지 수집 범위와 전사 근거를 확인해야 해요."));
          else if (!notice.entries.length) article.append(el("p", "비교할 날짜 후보가 없어요."));
          for (const entry of notice?.entries ?? []) {
            article.append(el("p", entry.status === "video_only_as_of"
              ? `영상에서만 언급된 날짜 · ${entry.asOf} 기준 수집된 서면 공지에서 찾지 못했어요.`
              : entry.status === "matched" ? "서면 공지에 같은 날짜 있음"
              : waiting(entry.pendingReason, unresolved) ?? "날짜 비교 대기 · 서면 공지와 비교할 근거가 아직 부족해요."));
            article.append(el("p", [entry.date ?? "날짜 미확정", entry.startSeconds === null || entry.endSeconds === null
              ? "전사 시각 미확인" : `${time(entry.startSeconds)}–${time(entry.endSeconds)} · 전사 구간`].join(" · ")));
            const quote = el("p", entry.quote); quote.style.whiteSpace = "pre-wrap"; article.append(quote);
          }
          const message = el("p"); message.setAttribute("role", "status");
          article.append(button("서면 공지와 날짜 비교", () => void compare(lecture, message)), message);
        }
        content.append(article);
      }
      previous(); const next = found.cursor;
      if (next) content.append(button("다음 페이지", () => { cursors.push(next); void load(); }));
    } catch {
      if (current()) { content.replaceChildren(); status.textContent = "강의 자료를 불러오지 못했어요. 잠시 후 다시 시도해 주세요."; previous(); retry(); }
    } finally { if (current()) query.disabled = false; }
  }
  select.addEventListener("change", () => { nameCourse(); clearContent(); cursors = []; });
  query.addEventListener("click", () => { if (!query.disabled) { cursors = []; void load(); } });
  doc.addEventListener(LECTURES_INVALIDATED_EVENT, clear, { signal: events.signal });
  doc.addEventListener("visibilitychange", () => { if (doc.hidden) clear(); }, { signal: events.signal });
  doc.defaultView?.addEventListener("pagehide", clear, { signal: events.signal });
  clear();
  return { panel, setCourses, clear, dispose() { disposed = true; events.abort(); clear(); } };
}
