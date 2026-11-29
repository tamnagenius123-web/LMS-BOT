import type { DateCandidate } from "../../../packages/contracts/src/digest.js";
import { extractDateCandidates } from "../../../workers/digest/src/notice-digest.js";

export interface MaterialInput {
  course: string;
  title: string;
  kind: "notice" | "transcript";
  body: string;
  /** When the notice was written or the lecture took place, in Seoul. */
  sourceDate?: string;
}

interface Excerpt { text: string; start: number; end: number }
export interface MaterialAnalysis {
  dates: (Excerpt & Pick<DateCandidate, "date" | "endDate" | "time"> & {
    needsReview: boolean;
    reason: string | null;
  })[];
  units: (Excerpt & { id: string })[];
}

function checkText(value: string, label: string, limit: number): void {
  if (typeof value !== "string" || !value.trim()) throw new Error(label + "을 입력해 주세요.");
  if (value.length > limit) throw new Error(label + "은 " + limit.toLocaleString("ko-KR") + "자까지 입력할 수 있습니다.");
}

function reviewReason(candidate: DateCandidate, hasSourceDate: boolean): string | null {
  if (candidate.flags.includes("midnight-day-ambiguous")) return "자정이 어느 날에 속하는지 원문에서 확인해 주세요.";
  if (candidate.flags.includes("time-unresolved")) return "시간 표기가 모호해 원문 확인이 필요합니다.";
  if (candidate.status === "resolved") return null;
  if (!hasSourceDate && /no reference instant/.test(candidate.reason ?? ""))
    return "공지 작성일이나 강의일을 입력하면 기준 날짜를 정할 수 있습니다.";
  if (/stated weekday/.test(candidate.reason ?? "")) return "날짜와 요일이 일치하지 않습니다.";
  if (/not a valid calendar date/.test(candidate.reason ?? "")) return "달력에 없는 날짜입니다.";
  return "원문에서 날짜를 확정할 수 없습니다.";
}

// Keep every non-whitespace character in a citable reading unit. Long
// transcription lines are broken at a sentence or word boundary where possible.
function readingUnits(body: string): MaterialAnalysis["units"] {
  const units: MaterialAnalysis["units"] = [];
  for (const line of body.matchAll(/[^\r\n]+/g)) {
    const value = line[0];
    const trimmedEnd = value.trimEnd().length;
    let cursor = value.length - value.trimStart().length;
    while (cursor < trimmedEnd) {
      let end = Math.min(trimmedEnd, cursor + 480);
      if (end < trimmedEnd) {
        const window = value.slice(cursor, end);
        const sentences = [...window.matchAll(/[.!?。！？](?=\s)/g)];
        const boundary = sentences.at(-1)?.index;
        const space = Math.max(window.lastIndexOf(" "), window.lastIndexOf("\t"));
        if (boundary !== undefined && boundary >= 120) end = cursor + boundary + 1;
        else if (space >= 120) end = cursor + space;
        else if (/[\uD800-\uDBFF]/.test(value.charAt(end - 1))) end--;
      }
      const text = value.slice(cursor, end).trimEnd();
      const start = line.index + cursor;
      units.push({ id: "p" + start, text, start, end: start + text.length });
      cursor = end;
      while (cursor < trimmedEnd && /\s/.test(value.charAt(cursor))) cursor++;
    }
  }
  return units;
}

export function analyzeMaterial(input: MaterialInput): MaterialAnalysis {
  checkText(input.course, "과목명", 100);
  checkText(input.title, "자료 제목", 200);
  checkText(input.body, "본문", 100_000);
  if (input.kind !== "notice" && input.kind !== "transcript") throw new Error("자료 종류를 선택해 주세요.");
  const sourceDate = input.sourceDate || null;
  if (sourceDate !== null) {
    const date = new Date(sourceDate + "T00:00:00Z");
    if (!/^\d{4}-\d{2}-\d{2}$/.test(sourceDate) || !Number.isFinite(date.getTime())
      || date.toISOString().slice(0, 10) !== sourceDate) throw new Error("올바른 작성일을 입력해 주세요.");
  }
  const dates = extractDateCandidates(input.body, sourceDate).map(candidate => {
    const reason = reviewReason(candidate, sourceDate !== null);
    return { text: candidate.text, ...candidate.span, date: candidate.date, endDate: candidate.endDate,
      time: candidate.time, needsReview: reason !== null, reason };
  });
  return { dates, units: readingUnits(input.body) };
}
