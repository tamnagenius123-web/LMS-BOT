export const pad = (n: number) => String(n).padStart(2, "0");

export function kst(at: Date) {
  const t = new Date(at.getTime() + 9 * 3_600_000);
  return { y: t.getUTCFullYear(), m: t.getUTCMonth() + 1, d: t.getUTCDate(), day: (t.getUTCDay() + 6) % 7, hh: t.getUTCHours(), mi: t.getUTCMinutes() };
}

const WEEKDAY = ["월", "화", "수", "목", "금", "토", "일"] as const;
/** DP04.5 (#962): a stored timestamp in the app's KST wording, 9/14(월) 09:00. Only a full timestamp with a time and
 *  an offset (or Z) is reworded; anything else (a bare date, a school's own wording) is returned as it is. */
export function kstStamp(value: string): string {
  const t = instant(value);
  return t ? `${t.m}/${t.d}(${WEEKDAY[t.day]}) ${pad(t.hh)}:${pad(t.mi)}` : value;
}

/** DP04.23: the KST fields of a full timestamp with an offset (or Z), or null. A timestamp without an offset is never
 *  read in the browser's own zone (an exchange student's or a travelling student's clock would shift it). */
function instant(value: string): ReturnType<typeof kst> | null {
  if (!/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(:\d{2}(\.\d+)?)?(Z|[+-]\d{2}:\d{2})$/.test(value)) return null;
  const at = new Date(value);
  return Number.isNaN(at.getTime()) ? null : kst(at);
}
/** A stored timestamp's KST day with the year, 2026년 9월 14일(월); anything else is returned as it is. */
export function kstDay(value: string): string {
  const t = instant(value);
  return t ? `${t.y}년 ${t.m}월 ${t.d}일(${WEEKDAY[t.day]})` : value;
}
/** U87: a stored timestamp's KST calendar day as YYYY-MM-DD (an instant before 09:00 KST is still that KST day, never
 *  the UTC one); anything else, such as a bare date or a timestamp without an offset, is returned as it is. */
export function kstDate(value: string): string {
  const t = instant(value);
  return t ? `${t.y}-${pad(t.m)}-${pad(t.d)}` : value;
}
/** A stored timestamp's KST day and time, 2026년 9월 14일(월) 00:01 KST; anything else is returned as it is. */
export function kstTime(value: string): string {
  const t = instant(value);
  return t ? `${kstDay(value)} ${pad(t.hh)}:${pad(t.mi)} KST` : value;
}

/** The stored timetable revision's observation time, shared by the timetable and account panel. */
export function timetableReference(iso: string): string {
  const t = kst(new Date(iso));
  return `시간표 기준 ${t.y}-${pad(t.m)}-${pad(t.d)} ${pad(t.hh)}:${pad(t.mi)} KST`;
}
