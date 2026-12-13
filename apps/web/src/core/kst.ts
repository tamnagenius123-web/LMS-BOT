export const pad = (n: number) => String(n).padStart(2, "0");

export function kst(at: Date) {
  const t = new Date(at.getTime() + 9 * 3_600_000);
  return { y: t.getUTCFullYear(), m: t.getUTCMonth() + 1, d: t.getUTCDate(), day: (t.getUTCDay() + 6) % 7, hh: t.getUTCHours(), mi: t.getUTCMinutes() };
}

/** The stored timetable revision's observation time, shared by the timetable and account panel. */
export function timetableReference(iso: string): string {
  const t = kst(new Date(iso));
  return `시간표 기준 ${t.y}-${pad(t.m)}-${pad(t.d)} ${pad(t.hh)}:${pad(t.mi)} KST`;
}
