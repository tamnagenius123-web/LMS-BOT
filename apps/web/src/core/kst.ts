export const pad = (n: number) => String(n).padStart(2, "0");

export function kst(at: Date) {
  const t = new Date(at.getTime() + 9 * 3_600_000);
  return { y: t.getUTCFullYear(), m: t.getUTCMonth() + 1, d: t.getUTCDate(), day: (t.getUTCDay() + 6) % 7, hh: t.getUTCHours(), mi: t.getUTCMinutes() };
}

const WEEKDAY = ["월", "화", "수", "목", "금", "토", "일"] as const;
/** DP04.5 (#962): a stored timestamp in the app's KST wording, 9/14(월) 09:00. Only a full timestamp with a time and
 *  an offset (or Z) is reworded; anything else (a bare date, a school's own wording) is returned as it is. */
export function kstStamp(value: string): string {
  if (!/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(:\d{2}(\.\d+)?)?(Z|[+-]\d{2}:\d{2})$/.test(value)) return value;
  const at = new Date(value);
  if (Number.isNaN(at.getTime())) return value;
  const t = kst(at);
  return `${t.m}/${t.d}(${WEEKDAY[t.day]}) ${pad(t.hh)}:${pad(t.mi)}`;
}

/** The stored timetable revision's observation time, shared by the timetable and account panel. */
export function timetableReference(iso: string): string {
  const t = kst(new Date(iso));
  return `시간표 기준 ${t.y}-${pad(t.m)}-${pad(t.d)} ${pad(t.hh)}:${pad(t.mi)} KST`;
}
