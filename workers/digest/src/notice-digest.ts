import { readableSpan } from "../../../packages/core/src/html-text.js";
import { artifactRef, refKey, sameTenantRef } from "../../../packages/contracts/src/artifacts.js";
import type { Artifact, ArtifactRef, EvidenceRef } from "../../../packages/contracts/src/artifacts.js";
import type { RawItem } from "../../../packages/contracts/src/collection.js";
import type {
  DateCandidate, DateCandidateFlag, ExtractDateCandidatesInput, ExtractDateCandidatesOutput,
  NoticeDateDigestData,
} from "../../../packages/contracts/src/digest.js";
import type { ActionRegistration } from "../../../packages/contracts/src/gateway.js";
import type { PluginManifest } from "../../../packages/contracts/src/plugin.js";
import type { TranscriptData, TranscriptSegment } from "../../../packages/contracts/src/speech.js";
import { hashValue, revisionIdOf } from "../../../packages/core/src/collection.js";
import { RevisionStoredError, type VaultStore } from "../../../packages/vault/src/vault-store.js";

// Notice and date candidate extraction (F4, unit U43): the F4 chain's
// first unit and the deterministic side of the SPEC §5 boundary. A
// collected notice body or a stitched transcript is scanned by fixed
// rules — regular expressions and a small calendar parser, no model
// call anywhere in this unit — and every date/period expression found
// becomes a candidate in a NoticeDigest artifact, carrying the exact
// span of source text it was read from. The F4 tasks card also names
// model classification and summary for U43; those are the probabilistic
// side of the boundary and stay with a later unit — this unit emits the
// candidates those stages (and U44's calendar apply) consume.
//
// The body is the only evidence (F4-R3): the notice title is never
// scanned. A wrong date here becomes a wrong calendar entry, so one rule
// governs every branch: when the text is ambiguous or unsupported, the
// expression stays an `unresolved` candidate with its span and a reason
// (F4-R9) — never a confidently resolved wrong date. A candidate
// resolves only when the rules anchor it to a calendar date: an absolute
// date (an unstated year is the nearest plausible occurrence around the
// source's reference date), a period, or a relative expression resolved
// against the source's own occurrence time. What a resolved candidate
// still leaves open (a midnight's day, an unreadable time) is carried in
// its `flags`. Text that only looks like a date — a decimal, a version,
// a phone number, a URL path, 오늘날 — is not a candidate at all.

export interface NoticeDigestDeps {
  vault: VaultStore;
  now(): string; release: string;
}

const WEEKDAYS = ["월", "화", "수", "목", "금", "토", "일"] as const; // index 0 = Monday
const WD = "(월|화|수|목|금|토|일)";
const DAY_MS = 86_400_000;
const pad = (n: number): string => String(n).padStart(2, "0");
const sticky = (source: string): RegExp => new RegExp(source, "y");
// Match anchored at `pos` without slicing the text (linear on long inputs).
const matchAt = (re: RegExp, text: string, pos: number): RegExpExecArray | null => {
  re.lastIndex = pos;
  return re.exec(text);
};

interface RefDate { year: number; month: number; day: number }
const daysInMonth = (y: number, m: number): number => new Date(Date.UTC(y, m, 0)).getUTCDate();
const isValidDate = (y: number, m: number, d: number): boolean =>
  m >= 1 && m <= 12 && d >= 1 && d <= daysInMonth(y, m);
const dayNumber = (d: RefDate): number => Date.UTC(d.year, d.month - 1, d.day) / DAY_MS;
const cmpDate = (a: RefDate, b: RefDate): number => dayNumber(a) - dayNumber(b);
const isoDate = (d: RefDate): string => `${d.year}-${pad(d.month)}-${pad(d.day)}`;
// 0 = Monday … 6 = Sunday, matching WEEKDAYS.
const weekdayIndex = (d: RefDate): number =>
  (new Date(Date.UTC(d.year, d.month - 1, d.day)).getUTCDay() + 6) % 7;
const addDays = (d: RefDate, n: number): RefDate => {
  const t = new Date(Date.UTC(d.year, d.month - 1, d.day) + n * DAY_MS);
  return { year: t.getUTCFullYear(), month: t.getUTCMonth() + 1, day: t.getUTCDate() };
};
// The reference instant read as an Asia/Seoul calendar date. Only ISO
// forms are read. With an offset the instant is converted to KST; with
// no offset the wall-clock date is taken as already KST — it is never
// parsed in the machine's own time zone. Anything else is rejected.
const REF_RE = /^(\d{4})-(\d{2})-(\d{2})(?:T\d{2}:\d{2}(?::\d{2}(?:\.\d+)?)?(Z|[+-]\d{2}:\d{2})?)?$/;
function referenceDateOf(instant: string | null): RefDate | null {
  const m = instant ? REF_RE.exec(instant) : null;
  if (!m) return null;
  if (m[4] === undefined) {
    const date = { year: Number(m[1]), month: Number(m[2]), day: Number(m[3]) };
    return isValidDate(date.year, date.month, date.day) ? date : null;
  }
  const epoch = Date.parse(instant!);
  if (!Number.isFinite(epoch)) return null;
  const kst = new Date(epoch + 9 * 3_600_000);
  return { year: kst.getUTCFullYear(), month: kst.getUTCMonth() + 1, day: kst.getUTCDate() };
}

type Resolved = { ok: true; date: RefDate; basis: "absolute" | "inferred" } | { ok: false; reason: string };
const invalidDate = (month: number, day: number): { ok: false; reason: string } =>
  ({ ok: false, reason: `${month}월 ${day}일 is not a valid calendar date` });
// The first of `years` in which the date exists and `accept` holds.
function occurrence(month: number, day: number, years: readonly number[],
  accept: (d: RefDate) => boolean): Resolved {
  for (const year of years) {
    const date = { year, month, day };
    if (isValidDate(year, month, day) && accept(date)) return { ok: true, date, basis: "inferred" };
  }
  return invalidDate(month, day);
}
// A notice talks about its own neighbourhood in time: a date up to this
// many days back is a recent past date, not next year's.
const PAST_PLAUSIBLE_DAYS = 90;
// Resolve one stated (year?, month, day): a stated year is taken as-is;
// an unstated year is the occurrence nearest the reference date, so a
// recent past date stays in its own year and a January date in a
// December post is next year's. When even the nearest occurrence lies
// far in the past, neither year is plausible and nothing is resolved.
function resolveDateParts(year: number | null, month: number, day: number, ref: RefDate | null): Resolved {
  if (month < 1 || month > 12 || day < 1 || day > 31) return invalidDate(month, day);
  if (year !== null)
    return isValidDate(year, month, day) ? { ok: true, date: { year, month, day }, basis: "absolute" }
      : invalidDate(month, day);
  if (!ref) return { ok: false, reason: "the year is not stated and no reference instant is available" };
  let best: RefDate | null = null;
  for (const y of [ref.year + 1, ref.year, ref.year - 1]) {
    const date = { year: y, month, day };
    if (isValidDate(y, month, day) && (!best || Math.abs(cmpDate(date, ref)) < Math.abs(cmpDate(best, ref))))
      best = date;
  }
  if (!best) return invalidDate(month, day);
  if (cmpDate(ref, best) > PAST_PLAUSIBLE_DAYS)
    return { ok: false, reason: `the year is not stated and no plausible year fits: the nearest ${month}월 ${day}일 is `
      + `${cmpDate(ref, best)} days before the reference date and the next one is over half a year ahead` };
  return { ok: true, date: best, basis: "inferred" };
}

// A period is resolved from its END, which is its deadline: an unstated
// start year is the latest occurrence on or before the end (so a window
// that is already open keeps its past start), and an unstated end year
// after a stated start is the first occurrence on or after it.
const MAX_INFERRED_PERIOD_DAYS = 183;
type DateParts = Pick<AbsDate, "year" | "month" | "day">;
function resolvePeriod(a: DateParts, b: DateParts, ref: RefDate | null):
  { ok: true; from: RefDate; to: RefDate } | { ok: false; reason: string } {
  const stated = a.year !== null ? resolveDateParts(a.year, a.month, a.day, ref) : null;
  if (stated && !stated.ok) return stated;
  const to = b.year === null && stated
    ? occurrence(b.month, b.day, [stated.date.year, stated.date.year + 1], d => cmpDate(d, stated.date) >= 0)
    : resolveDateParts(b.year, b.month, b.day, ref);
  if (!to.ok) return to;
  const from = stated ?? occurrence(a.month, a.day, [to.date.year, to.date.year - 1], d => cmpDate(d, to.date) <= 0);
  if (!from.ok) return from;
  const days = cmpDate(to.date, from.date);
  if (days < 0) return { ok: false, reason: "the period's end precedes its start" };
  if (days > MAX_INFERRED_PERIOD_DAYS && (a.year === null || b.year === null))
    return { ok: false, reason: "the period's end precedes its start within one year, or the period is implausibly long" };
  return { ok: true, from: from.date, to: to.date };
}

// A weekday named right after a date — "(월)" or "월요일" — belongs to
// that date's expression and extends its span.
const WD_PAREN = sticky(`\\s*\\(\\s*${WD}(?:요일)?\\s*\\)`);
const WD_PLAIN = sticky(`\\s*${WD}요일`);
function attachWeekday(text: string, end: number): { end: number; weekday: string | null } {
  const m = matchAt(WD_PAREN, text, end) ?? matchAt(WD_PLAIN, text, end);
  return m ? { end: end + m[0].length, weekday: m[1]! } : { end, weekday: null };
}
const weekdayMismatch = (weekday: string | null, date: RefDate): string | null =>
  weekday && WEEKDAYS[weekdayIndex(date)] !== weekday
    ? `stated weekday ${weekday} does not match the resolved date's weekday ${WEEKDAYS[weekdayIndex(date)]}` : null;

// A time expression directly attached to a date expression. It is read
// when the text fixes it: 자정/정오, a day-part word with an hour
// (오후 2:30, 밤 11시 59분), a colon form (23:59), or a 시 form whose
// hour is already 24-hour. Two cases are attached but flagged instead of
// guessed: midnight (자정, 밤 12시, 24:00 — start or end of the stated
// day in Korean usage) reads as 00:00 with "midnight-day-ambiguous", and
// a time that cannot be read (a bare "2시", 02:00 or 14:00) leaves time
// null with "time-unresolved".
interface AttachedTime { end: number; time: string | null; flags: DateCandidateFlag[] }
const LEAD = "\\s*(?:,\\s*)?"; // a single leading whitespace run: two around an optional comma backtrack quadratically
const T_WORD = sticky(`${LEAD}(자정|정오)`);
const T_CLOCK = sticky(`${LEAD}(?:(오전|오후|새벽|아침|낮|저녁|밤)\\s*)?(\\d{1,2})`
  + "(?:(:)(\\d{2})(?!\\d)|\\s*시(?!간)(?:\\s*(\\d{1,2})\\s*분|\\s*(반))?)");
// Day-part word → the 24-hour hour for a stated hour, or null when the
// pair is not a reading the word supports.
const DAY_PARTS: Readonly<Record<string, (h: number) => number | null>> = {
  "오전": h => h === 12 ? 0 : h <= 11 ? h : null,
  "오후": h => h === 12 ? 12 : h >= 1 && h <= 11 ? h + 12 : h >= 13 && h <= 23 ? h : null,
  "새벽": h => h >= 1 && h <= 6 ? h : null,
  "아침": h => h >= 5 && h <= 11 ? h : null,
  "낮": h => h === 12 ? 12 : h >= 1 && h <= 5 ? h + 12 : null,
  "저녁": h => h >= 5 && h <= 11 ? h + 12 : null,
  "밤": h => h >= 6 && h <= 11 ? h + 12 : null,
};
function attachTime(text: string, end: number): AttachedTime {
  const word = matchAt(T_WORD, text, end);
  if (word) return word[1] === "정오" ? { end: end + word[0].length, time: "12:00", flags: [] }
    : { end: end + word[0].length, time: "00:00", flags: ["midnight-day-ambiguous"] };
  const m = matchAt(T_CLOCK, text, end);
  if (!m) return { end, time: null, flags: [] };
  const at = end + m[0].length, part = m[1] ?? null, stated = Number(m[2]);
  const minute = m[4] ? Number(m[4]) : m[5] ? Number(m[5]) : m[6] ? 30 : 0;
  const unread: AttachedTime = { end: at, time: null, flags: ["time-unresolved"] };
  if (minute > 59) return unread;
  if ((part === "밤" && stated === 12) || (part === null && stated === 24 && minute === 0))
    return { end: at, time: `00:${pad(minute)}`, flags: ["midnight-day-ambiguous"] };
  // No day-part word: a colon form is 24-hour notation; a 시 form is
  // only readable when its hour cannot be a 12-hour one.
  const hour = part !== null ? DAY_PARTS[part]!(stated)
    : stated <= 23 && (m[3] !== undefined || stated === 0 || stated >= 13) ? stated : null;
  return hour === null ? unread : { end: at, time: `${pad(hour)}:${pad(minute)}`, flags: [] };
}

// One absolute date with the weekday and time attached to it. `sep` is
// set for the short numeric forms (12/7, 12.7), which are also what a
// fraction, a decimal or a version looks like: such a form is a date
// only when `strong` — a weekday, a time or a deadline word is attached.
interface AbsDate {
  start: number; end: number; year: number | null; month: number; day: number;
  sep: string | null; weekday: string | null; time: string | null;
  flags: DateCandidateFlag[]; strong: boolean;
}
// Numeric forms never start or end inside a longer token (a URL path or
// query, a version, a decimal, an identifier).
const NUM_PRE = "(?<![A-Za-z0-9_/=?&#%.])";
const NUM_POST = "(?!\\d)(?![/=&?])(?!\\.\\d)(?![-.]?[A-Za-z_])";
const ABS_RE = new RegExp(
  "(?<!\\d)(?:(\\d{4}|\\d{2})\\s*년\\s*)?(\\d{1,2})\\s*월\\s*(\\d{1,2})\\s*일"
  + `|${NUM_PRE}(\\d{4})([-./])(\\d{1,2})\\5(\\d{1,2})${NUM_POST}`
  + `|${NUM_PRE}(\\d{1,2})([/.])(\\d{1,2})${NUM_POST}`, "g");
const DEADLINE_BEFORE = /(?:마감|제출|기한|기간|일시|일자|날짜)\s*(?:은|는|이)?\s*[:：]?\s*$/;
const DEADLINE_AFTER = sticky("\\s*(?:까지|마감|제출|부터)");
const RANGE_DAY = sticky("\\s*(?:~|∼|〜|–|—|-|부터)\\s*(\\d{1,2})\\s*일");
const UNTIL = sticky("\\s*까지");
const URL_RE = /(?:https?:\/\/|www\.)\S+/g;
function findAbsolute(text: string): AbsDate[] {
  const found: AbsDate[] = [];
  for (const m of text.matchAll(ABS_RE)) {
    const start = m.index, sep = m[9] ?? null;
    const [y, mo, d] = m[2] !== undefined ? [m[1], m[2], m[3]] : m[4] !== undefined ? [m[4], m[6], m[7]] : [undefined, m[8], m[10]];
    const year = y === undefined ? null : y.length === 2 ? 2000 + Number(y) : Number(y);
    const month = Number(mo), day = Number(d);
    if (sep !== null && (month < 1 || month > 12 || day < 1 || day > 31)) continue;
    const named = attachWeekday(text, start + m[0].length);
    const timed = attachTime(text, named.end);
    const strong = sep === null || named.weekday !== null || timed.end > named.end
      || DEADLINE_BEFORE.test(text.slice(Math.max(0, start - 12), start))
      || matchAt(DEADLINE_AFTER, text, timed.end) !== null;
    found.push({ start, end: timed.end, year, month, day, sep,
      weekday: named.weekday, time: timed.time, flags: timed.flags, strong });
  }
  return found;
}

type CandidateFields = Omit<DateCandidate, "text" | "span" | "segmentIndex">;
const candidate = (text: string, start: number, end: number, fields: CandidateFields): DateCandidate =>
  ({ text: text.slice(start, end), span: { start, end }, segmentIndex: null, ...fields });
const unresolved = (reason: string, weekday: string | null = null): CandidateFields =>
  ({ status: "unresolved", basis: null, date: null, endDate: null, time: null, weekday, reason, flags: [] });

// A relative word must be a whole word in Korean text: not the tail of
// another word, and followed by nothing, a non-Hangul character, or a
// particle / time word — so 오늘날, 그제서야, 내일배움카드 and 다음 주제
// are not date expressions.
const WORD_START = "(?<![가-힣])";
const WORD_END = "(?:(?![가-힣])|(?=까지|부터|에|은|는|이|도|의|을|를|로|과|와|만|중|쯤|자|입니|밤|낮|오전|오후|새벽|아침|저녁|정오))";
const DAY_WORDS: Readonly<Record<string, number>> =
  { "오늘": 0, "내일": 1, "모레": 2, "글피": 3, "어제": -1, "그저께": -2, "그제": -2 };
const DAY_RE = new RegExp(`${WORD_START}(오늘|내일|모레|글피|어제|그저께|그제)${WORD_END}`, "g");
const N_DAYS_RE = new RegExp(`(?<![\\d.])(\\d{1,3})\\s*일\\s*(후|뒤|전)${WORD_END}`, "g");
// "N일 전" counts from the post only when nothing else is named as its
// origin; after a bare noun (시험 3일 전, 시험일로부터 3일 후) it counts
// from that event. A particle-marked word (마감은 3일 후) is the
// sentence's topic, not an origin.
const N_DAYS_ORIGIN = /([가-힣]+)\s*$/;
const FROM_NOW = /^(?:앞으로|지금부터|오늘부터|이제|약|대략|.*[은는이가도을를에로])$/;
const WEEK_OFFSETS: Readonly<Record<string, number>> = { "이번": 0, "금주": 0, "다음": 7, "차주": 7, "다다음": 14 };
const WEEK_RE = new RegExp(`${WORD_START}(?:(다다음|다음|이번)\\s*주|(금주|차주))`
  + `(?:\\s*${WD}(?:요일|(?![가-힣])))?`, "g");
const WEEK_END = sticky(`(?!의\\s*사항)${WORD_END}`);
const NO_REFERENCE = "relative date expression has no reference instant to resolve against";
const NO_OCCURRENCE = "relative date expression: the source's own occurrence time is not recorded, "
  + "and processing time is not a reference instant to resolve against";

// The pure extraction pass: fixed rules over the text. `referenceInstant`
// (an ISO string) fills in unstated years. Relative forms resolve
// against it only when `relativeAnchored` — the caller passes false when
// the instant is merely when the source was processed, not when it was
// posted or spoken. Exported for direct testing; the store below is the
// only production caller.
/** U91: date candidates of a stored notice body, only from text the student can read. A date inside an image's alt
 *  text, an attribute or a hidden element is never proposed; spans stay offsets into the stored body. */
export function readableDateCandidates(body: string, referenceInstant: string | null,
  relativeAnchored = true): DateCandidate[] {
  const shown = readableSpan(body);
  return extractDateCandidates(body, referenceInstant, relativeAnchored).filter(c => shown(c.span.start, c.span.end));
}

export function extractDateCandidates(text: string, referenceInstant: string | null,
  relativeAnchored = true): DateCandidate[] {
  const ref = referenceDateOf(referenceInstant);
  const relRef = relativeAnchored ? ref : null;
  const noRelative = ref && !relativeAnchored ? NO_OCCURRENCE : NO_REFERENCE;
  const found: DateCandidate[] = [];

  // Absolute dates. Two dates joined by ~ / 부터 / - are one period, and
  // so is "12월 1일~7일"; a trailing 까지 belongs to the period. The
  // period's time is the one attached to its end.
  const abs = findAbsolute(text);
  for (let i = 0; i < abs.length; i++) {
    const a = abs[i]!, next = abs[i + 1];
    let b: AbsDate | null = null;
    if (next && /^\s*(?:~|∼|〜|–|—|-|부터)\s*$/.test(text.slice(a.end, next.start))
      && (a.strong || next.strong || (a.sep === "/" && next.sep === "/"))) { b = next; i++; }
    else if (a.sep === null) {
      const m = matchAt(RANGE_DAY, text, a.end);
      if (m) {
        const named = attachWeekday(text, a.end + m[0].length);
        const timed = attachTime(text, named.end);
        b = { ...a, day: Number(m[1]), end: timed.end, weekday: named.weekday, time: timed.time, flags: timed.flags };
      }
    }
    if (b) {
      const end = b.end + (matchAt(UNTIL, text, b.end)?.[0].length ?? 0);
      const period = b.month === a.month && b.year === a.year && b.day < a.day
        ? { ok: false as const, reason: "the period's end day precedes its start day in the same month" }
        : resolvePeriod(a, b, ref);
      const mismatch = period.ok ? weekdayMismatch(a.weekday, period.from) ?? weekdayMismatch(b.weekday, period.to) : null;
      found.push(candidate(text, a.start, end, !period.ok ? unresolved(period.reason)
        : mismatch ? unresolved(mismatch)
        : { status: "resolved", basis: a.year !== null ? "absolute" : "inferred", date: isoDate(period.from),
            endDate: isoDate(period.to), time: b.time, weekday: null, reason: null, flags: b.flags }));
      continue;
    }
    if (!a.strong) continue;
    const resolved = resolveDateParts(a.year, a.month, a.day, ref);
    // A stated weekday that contradicts the resolved date voids the
    // resolution: the expression disagrees with itself, and picking a
    // side would be a guess (F4-R9).
    const mismatch = resolved.ok ? weekdayMismatch(a.weekday, resolved.date) : null;
    found.push(candidate(text, a.start, a.end, !resolved.ok ? unresolved(resolved.reason, a.weekday)
      : mismatch ? unresolved(mismatch, a.weekday)
      : { status: "resolved", basis: resolved.basis, date: isoDate(resolved.date), endDate: null,
          time: a.time, weekday: a.weekday, reason: null, flags: a.flags }));
  }

  // Relative day words and N일 후/전, resolved against the reference.
  const relativeDay = (start: number, end: number, offset: number): void => {
    const timed = attachTime(text, end);
    found.push(candidate(text, start, timed.end, !relRef ? unresolved(noRelative)
      : { status: "resolved", basis: "relative", date: isoDate(addDays(relRef, offset)), endDate: null,
          time: timed.time, weekday: null, reason: null, flags: timed.flags }));
  };
  for (const m of text.matchAll(DAY_RE))
    relativeDay(m.index, m.index + m[0].length, DAY_WORDS[m[1]!]!);
  for (const m of text.matchAll(N_DAYS_RE)) {
    const origin = N_DAYS_ORIGIN.exec(text.slice(Math.max(0, m.index - 12), m.index))?.[1];
    if (origin && !FROM_NOW.test(origin))
      found.push(candidate(text, m.index, m.index + m[0].length, unresolved(
        `${m[0]} counts from the event named before it (${origin}), whose date is not known here`)));
    else relativeDay(m.index, m.index + m[0].length, Number(m[1]) * (m[2] === "전" ? -1 : 1));
  }

  // Week-anchored weekdays (이번 주 월요일, 차주 금요일, 다다음 주 화요일):
  // the named weekday of that week, weeks starting Monday. A week named
  // without a weekday anchors no single date and stays unresolved.
  for (const m of text.matchAll(WEEK_RE)) {
    const start = m.index, end = start + m[0].length, weekday = m[3] ?? null;
    if (weekday === null) {
      if (matchAt(WEEK_END, text, end))
        found.push(candidate(text, start, end,
          unresolved("a week is named without a weekday — no single date is anchored")));
      continue;
    }
    const timed = attachTime(text, end);
    if (!relRef) { found.push(candidate(text, start, timed.end, unresolved(noRelative, weekday))); continue; }
    const monday = addDays(relRef, WEEK_OFFSETS[(m[1] ?? m[2])!]! - weekdayIndex(relRef));
    const date = addDays(monday, WEEKDAYS.indexOf(weekday as typeof WEEKDAYS[number]));
    found.push(candidate(text, start, timed.end, { status: "resolved", basis: "relative",
      date: isoDate(date), endDate: null, time: timed.time, weekday, reason: null, flags: timed.flags }));
  }
  // Expressions with no calendar anchor at all stay unresolved (F4-R9).
  for (const m of text.matchAll(/(다음\s*시간|다음\s*수업|조만간|추후)/g))
    found.push(candidate(text, m.index, m.index + m[0].length,
      unresolved("the expression has no calendar anchor (F4-R9)")));
  for (const m of text.matchAll(/(?<![월화수목금토일])(월|화|수|목|금|토|일)요일/g))
    found.push(candidate(text, m.index, m.index + m[0].length,
      unresolved("a weekday is named without a week or date anchor", m[1]!)));

  // Nothing inside a URL is a date expression of the text.
  const urls = [...text.matchAll(URL_RE)].map(m => ({ start: m.index, end: m.index + m[0].length }));
  let u = 0;
  // Overlap arbitration: earliest start wins, the longer expression
  // wins a tie — so a period swallows its two dates, a week-anchored
  // weekday swallows the bare weekday inside it, and a date's own
  // weekday suffix is never double-counted.
  found.sort((x, y) => x.span.start - y.span.start
    || (y.span.end - y.span.start) - (x.span.end - x.span.start));
  const accepted: DateCandidate[] = [];
  let coveredUntil = -1;
  for (const c of found) {
    while (u < urls.length && urls[u]!.end <= c.span.start) u++;
    if (c.span.start < coveredUntil || (u < urls.length && urls[u]!.start <= c.span.start)) continue;
    accepted.push(c);
    coveredUntil = c.span.end;
  }
  return accepted;
}

// The transcript segment whose text contains a character offset: the
// stitched text is the segment texts joined by a blank line (F3-R6), so
// segment ranges are recomputed from the segments themselves.
function segmentAt(segments: readonly TranscriptSegment[], offset: number): TranscriptSegment | null {
  let cursor = 0;
  for (const segment of segments) {
    const end = cursor + segment.text.length;
    if (offset >= cursor && offset < end) return segment;
    cursor = end + 2;
  }
  return null;
}

export class NoticeDigestStore {
  constructor(private readonly deps: NoticeDigestDeps) {}

  async extract(input: ExtractDateCandidatesInput): Promise<ExtractDateCandidatesOutput> {
    const stored = await this.deps.vault.readRevision(input.source) as Artifact<unknown> | null;
    if (!stored) throw new Error(`referenced source artifact not found: ${input.source.artifactId}/${input.source.revisionId}`);
    if (stored.tenantId !== input.tenantId) throw new Error("referenced source artifact belongs to another tenant");
    if (stored.kind !== "RawItem" && stored.kind !== "Transcript") {
      return { status: "refused",
        reason: `unsupported source kind ${stored.kind} — extraction reads RawItem notice bodies and Transcript texts only` };
    }
    const digestId = `date-candidates/${stored.artifactId}`;
    // U91 keeps this key: a warm read never parses the body, and a stored digest is not republished (its
    // classification is keyed by it). Readable-text filtering applies from each source's next extraction.
    const cacheKey = await hashValue([refKey(stored), "notice-digest.extract", manifest.version,
      "ko-KR/KST-date-parser-v1", "span-and-playback-evidence-v1"]);
    const head = await this.deps.vault.readHead(stored.tenantId, digestId);
    if (head?.kind === "NoticeDigest" && head.producer.pluginId === manifest.id) {
      const detail = head.data as NoticeDateDigestData;
      if (detail.cacheKey === cacheKey && refKey(detail.source) === refKey(stored)
        && await this.deps.vault.headRevision(stored.tenantId, stored.artifactId) === stored.revisionId) {
        return { status: "extracted", digest: artifactRef(head), detail };
      }
    }
    let text: string, itemId: string, courseKey: string;
    let sourceKind: NoticeDateDigestData["sourceKind"];
    let referenceInstant: string | null = null;
    // Relative words ("내일") resolve only against when the source was
    // posted or spoken. The observed time is when it was processed —
    // possibly weeks later — so it only fills in unstated years.
    let relativeAnchored = true;
    let referenceBasis: NoticeDateDigestData["referenceBasis"] = null;
    let segments: readonly TranscriptSegment[] | null = null;
    let sourceStatus: NoticeDateDigestData["sourceStatus"] = "complete";
    if (stored.kind === "RawItem") {
      const data = stored.data as RawItem;
      text = data.body; sourceKind = "notice"; itemId = data.itemId; courseKey = data.courseKey;
      if (stored.sourceOccurredAt) { referenceInstant = stored.sourceOccurredAt; referenceBasis = "source-occurred-at"; }
      else if (data.modifiedAt) { referenceInstant = data.modifiedAt; referenceBasis = "item-modified-at"; }
      else { referenceInstant = stored.observedAt; referenceBasis = "observed-at"; relativeAnchored = false; }
    } else {
      const data = stored.data as TranscriptData;
      text = data.text; sourceKind = "transcript"; itemId = data.itemId; courseKey = data.courseKey;
      segments = data.segments;
      // A transcript with missing chunks is not the whole lecture.
      if (data.status !== "complete" || stored.state !== "complete") sourceStatus = "partial";
      if (stored.sourceOccurredAt) { referenceInstant = stored.sourceOccurredAt; referenceBasis = "source-occurred-at"; }
      else { referenceInstant = stored.observedAt; referenceBasis = "observed-at"; relativeAnchored = false; }
    }
    if (referenceDateOf(referenceInstant) === null) { referenceInstant = null; referenceBasis = null; }
    let candidates = sourceKind === "notice" ? readableDateCandidates(text, referenceInstant, relativeAnchored)
      : extractDateCandidates(text, referenceInstant, relativeAnchored);
    if (segments) {
      const segs = segments;
      candidates = candidates.map(c => {
        const segment = segmentAt(segs, c.span.start);
        return segment ? { ...c, segmentIndex: segment.index } : c;
      });
    }
    const data: NoticeDateDigestData = { source: artifactRef(input.source), sourceKind, sourceStatus,
      itemId, courseKey, referenceInstant, referenceBasis, candidates };
    return this.publish(input, stored, data, segments, cacheKey);
  }

  private async publish(input: ExtractDateCandidatesInput, source: Artifact<unknown>,
    originalData: NoticeDateDigestData, segments: readonly TranscriptSegment[] | null,
    cacheKey: string): Promise<ExtractDateCandidatesOutput> {
    const data = { ...originalData, cacheKey };
    const sourceRef = artifactRef(input.source);
    const evidenceRefs: EvidenceRef[] = [];
    for (const c of data.candidates) {
      evidenceRefs.push({ ...sourceRef, anchor: { kind: "span", start: c.span.start, end: c.span.end } });
      if (segments && c.segmentIndex !== null) {
        const segment = segments.find(s => s.index === c.segmentIndex);
        if (!segment) continue;
        // The narrowest range the index offers: the words whose text span
        // overlaps the expression, else the whole segment.
        const words = segment.words.filter(w => w.span && w.span.start < c.span.end && w.span.end > c.span.start);
        const from = words[0]?.start ?? segment.startSeconds;
        const to = words.length > 0 ? Math.max(...words.map(w => w.end)) : segment.endSeconds;
        evidenceRefs.push({ ...sourceRef, anchor: to > from
          ? { kind: "time", startSeconds: from, endSeconds: to }
          : { kind: "time", startSeconds: segment.startSeconds, endSeconds: segment.endSeconds } });
      }
    }
    const contentHash = await hashValue(data);
    const digestId = `date-candidates/${source.artifactId}`;
    const draft = { schemaVersion: "1", kind: "NoticeDigest",
      courseKey: data.courseKey, ...(source.weekKey ? { weekKey: source.weekKey } : {}),
      observedAt: this.deps.now(), contentHash,
      provenance: { state: "derived", method: "deterministic date candidate extraction (SPEC §5; F4-R1, F4-R9)" },
      state: data.sourceStatus,
      producer: { pluginId: manifest.id, version: manifest.version, runId: input.runId, release: this.deps.release },
      inputRefs: [sourceRef], evidenceRefs, data } as const;
    const vault = this.deps.vault;
    for (let attempt = 0; attempt < 3; attempt++) {
      // Capture the digest predecessor before checking the source. A delayed writer cannot
      // rebase a stale extraction over an intervening publication.
      const head = await vault.readHead(source.tenantId, digestId);
      const parent = head?.revisionId ?? null;
      const sourceHead = await vault.headRevision(source.tenantId, source.artifactId);
      if (!sourceHead) return { status: "refused", reason: "source is no longer published" };
      if (sourceHead !== source.revisionId) {
        const historical = await vault.readRevisionByContent(source.tenantId, digestId, [contentHash, await hashValue(originalData)]);
        if (historical?.kind === "NoticeDigest" && historical.producer.pluginId === manifest.id)
          return { status: "extracted", digest: artifactRef(historical), detail: historical.data as NoticeDateDigestData };
        return { status: "refused", reason: "historical source has no committed digest for this extraction" };
      }
      if (head?.contentHash === contentHash) return { status: "extracted", digest: artifactRef(head), detail: data };
      const ref = { tenantId: source.tenantId, artifactId: digestId, revisionId: await revisionIdOf(parent, contentHash) };
      try { await vault.putArtifact({ ...draft, ...ref }); }
      catch (error) {
        if (!(error instanceof RevisionStoredError) || error.storedContentHash !== contentHash) throw error;
      }
      const result = await vault.commitHead(ref, parent);
      if (result.status !== "conflict") {
        if (await vault.headRevision(source.tenantId, source.artifactId) !== source.revisionId)
          return { status: "refused", reason: "source changed during digest publication" };
        return { status: "extracted", digest: result.ref, detail: data };
      }
    }
    throw new Error(`notice digest publish conflict: ${digestId}`);
  }
}

const fields = (value: unknown): Record<string, unknown> | null =>
  typeof value === "object" && value !== null && !Array.isArray(value) ? value as Record<string, unknown> : null;
const text = (value: unknown): value is string => typeof value === "string" && value.length > 0;
const hasShape = (value: unknown, keys: ReadonlySet<string>): Record<string, unknown> | null => {
  const input = fields(value);
  return input && Object.keys(input).every(key => keys.has(key)) ? input : null;
};
export function isExtractDateCandidatesInput(value: unknown): value is ExtractDateCandidatesInput {
  const input = hasShape(value, new Set(["tenantId", "userId", "runId", "source"]));
  return !!input && text(input.tenantId) && text(input.userId) && text(input.runId)
    && sameTenantRef(input.source, input.tenantId);
}

const manifest: PluginManifest = {
  id: "notice-digest", version: "0.1.0", contractVersion: "1",
  inputs: ["RawItem", "Transcript"], outputs: ["NoticeDigest"],
  capabilities: ["read-source", "write-internal"],
  stages: { extract: { kind: "code" } },
};
export function noticeDigestAction(store: NoticeDigestStore): ActionRegistration<ExtractDateCandidatesInput, ExtractDateCandidatesOutput> {
  return { id: "notice-digest.extract", manifest, capabilities: manifest.capabilities,
    secretResult: ["detail"],
    validateInput: isExtractDateCandidatesInput, inputTenant: input => input.tenantId,
    execute: input => store.extract(input) };
}
