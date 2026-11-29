import { artifactRef } from "../../../packages/contracts/src/artifacts.js";
import type { Artifact, ArtifactRef, EvidenceRef } from "../../../packages/contracts/src/artifacts.js";
import type { RawItem } from "../../../packages/contracts/src/collection.js";
import type {
  DateCandidate, ExtractDateCandidatesInput, ExtractDateCandidatesOutput,
  NoticeDateDigestData,
} from "../../../packages/contracts/src/digest.js";
import type { ActionRegistration } from "../../../packages/contracts/src/gateway.js";
import type { PluginManifest } from "../../../packages/contracts/src/plugin.js";
import type { TranscriptData, TranscriptSegment } from "../../../packages/contracts/src/speech.js";
import { hashValue } from "../../../packages/core/src/collection.js";
import type { VaultStore } from "../../../packages/vault/src/vault-store.js";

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
// scanned. A candidate resolves only when the rules anchor it to a
// calendar date: an absolute date (with the year inferred from the
// source's own reference instant when unstated), a period, or a
// relative expression resolved against that same reference instant.
// Anything else — "다음 시간", a bare weekday, a week named without a
// weekday, an impossible calendar date, a stated weekday that
// contradicts the resolved date — stays an unresolved candidate with
// its reason recorded (F4-R9). Nothing here invents an appointment.

export interface NoticeDigestDeps {
  vault: VaultStore;
  now(): string; release: string;
}

const WEEKDAYS = ["월", "화", "수", "목", "금", "토", "일"] as const; // index 0 = Monday
const DAY_MS = 86_400_000;
const pad = (n: number): string => String(n).padStart(2, "0");

interface RefDate { year: number; month: number; day: number }
const daysInMonth = (y: number, m: number): number => new Date(Date.UTC(y, m, 0)).getUTCDate();
const isValidDate = (y: number, m: number, d: number): boolean =>
  m >= 1 && m <= 12 && d >= 1 && d <= daysInMonth(y, m);
const cmpDate = (a: RefDate, b: RefDate): number =>
  a.year - b.year || a.month - b.month || a.day - b.day;
const isoDate = (d: RefDate): string => `${d.year}-${pad(d.month)}-${pad(d.day)}`;
// 0 = Monday … 6 = Sunday, matching WEEKDAYS.
const weekdayIndex = (d: RefDate): number =>
  (new Date(Date.UTC(d.year, d.month - 1, d.day)).getUTCDay() + 6) % 7;
const addDays = (d: RefDate, n: number): RefDate => {
  const t = new Date(Date.UTC(d.year, d.month - 1, d.day) + n * DAY_MS);
  return { year: t.getUTCFullYear(), month: t.getUTCMonth() + 1, day: t.getUTCDate() };
};
// The reference instant read as an Asia/Seoul calendar date.
function referenceDateOf(instant: string | null): RefDate | null {
  if (!instant) return null;
  const epoch = Date.parse(instant);
  if (!Number.isFinite(epoch)) return null;
  const kst = new Date(epoch + 9 * 3_600_000);
  return { year: kst.getUTCFullYear(), month: kst.getUTCMonth() + 1, day: kst.getUTCDate() };
}

// Resolve one stated (year?, month, day) against the reference: a stated
// year is taken as-is; an unstated year is the reference's year, rolling
// forward a year when that date has already passed — the notice is
// talking about the next occurrence. Impossible dates never resolve.
function resolveDateParts(year: number | null, month: number, day: number, ref: RefDate | null):
  { ok: true; date: RefDate; basis: "absolute" | "inferred" } | { ok: false; reason: string } {
  const invalid = { ok: false, reason: `${month}월 ${day}일 is not a valid calendar date` } as const;
  if (month < 1 || month > 12 || day < 1 || day > 31) return invalid;
  if (year !== null) {
    if (!isValidDate(year, month, day)) return invalid;
    return { ok: true, date: { year, month, day }, basis: "absolute" };
  }
  if (!ref) return { ok: false, reason: "the year is not stated and no reference instant is available" };
  let y = ref.year;
  if (!isValidDate(y, month, day)) {
    if (month === 2 && day === 29) y += 1; // leap day: the next year it exists
    else return invalid;
  }
  if (cmpDate({ year: y, month, day }, ref) < 0) y += 1;
  if (!isValidDate(y, month, day)) return invalid;
  return { ok: true, date: { year: y, month, day }, basis: "inferred" };
}

// A weekday named right after a date — "(월)" or "월요일" — belongs to
// that date's expression and extends its span.
function attachWeekday(text: string, end: number): { end: number; weekday: string | null } {
  const rest = text.slice(end);
  const paren = /^\s*\(\s*(월|화|수|목|금|토|일)(?:요일)?\s*\)/.exec(rest);
  if (paren) return { end: end + paren[0].length, weekday: paren[1]! };
  const plain = /^\s*(월|화|수|목|금|토|일)요일/.exec(rest);
  if (plain) return { end: end + plain[0].length, weekday: plain[1]! };
  return { end, weekday: null };
}

// A time expression directly attached to a date expression. Only
// unambiguous forms attach: a meridiem form (오후 11시 59분), a colon
// form (14:00), or a 시 form whose hour is already 24-hour (13–23). A
// bare "2시" could be 02:00 or 14:00, so it is left out of the span
// rather than guessed into the candidate.
function attachTime(text: string, end: number): { end: number; time: string | null } {
  const rest = text.slice(end);
  const meridiem = /^\s*,?\s*(오전|오후)\s*(\d{1,2})\s*시(?:\s*(\d{1,2})\s*분)?/.exec(rest);
  if (meridiem) {
    let hour = Number(meridiem[2]);
    const minute = meridiem[3] ? Number(meridiem[3]) : 0;
    if (hour < 1 || hour > 12 || minute > 59) return { end, time: null };
    if (meridiem[1] === "오후" && hour !== 12) hour += 12;
    if (meridiem[1] === "오전" && hour === 12) hour = 0;
    return { end: end + meridiem[0].length, time: `${pad(hour)}:${pad(minute)}` };
  }
  const colon = /^\s*,?\s*(\d{1,2}):(\d{2})/.exec(rest);
  if (colon) {
    const hour = Number(colon[1]), minute = Number(colon[2]);
    if (hour > 23 || minute > 59) return { end, time: null };
    return { end: end + colon[0].length, time: `${pad(hour)}:${pad(minute)}` };
  }
  const bare = /^\s*,?\s*(\d{1,2})\s*시(?:\s*(\d{1,2})\s*분)?/.exec(rest);
  if (bare) {
    const hour = Number(bare[1]), minute = bare[2] ? Number(bare[2]) : 0;
    if (hour >= 13 && hour <= 23 && minute <= 59)
      return { end: end + bare[0].length, time: `${pad(hour)}:${pad(minute)}` };
  }
  return { end, time: null };
}

interface AbsDate { start: number; end: number; year: number | null; month: number; day: number }
const ABS_RE = /(?:(\d{4})\s*년\s*)?(\d{1,2})\s*월\s*(\d{1,2})\s*일|(\d{4})[-.\/](\d{1,2})[-.\/](\d{1,2})/g;
function findAbsolute(text: string): AbsDate[] {
  const found: AbsDate[] = [];
  for (const m of text.matchAll(ABS_RE)) {
    if (m[2] !== undefined)
      found.push({ start: m.index, end: m.index + m[0].length,
        year: m[1] ? Number(m[1]) : null, month: Number(m[2]), day: Number(m[3]) });
    else
      found.push({ start: m.index, end: m.index + m[0].length,
        year: Number(m[4]), month: Number(m[5]), day: Number(m[6]) });
  }
  return found;
}

const candidate = (text: string, start: number, end: number,
  fields: Omit<DateCandidate, "text" | "span" | "segmentIndex">): DateCandidate =>
  ({ text: text.slice(start, end), span: { start, end }, segmentIndex: null, ...fields });
const unresolved = (reason: string, weekday: string | null = null):
  Omit<DateCandidate, "text" | "span" | "segmentIndex"> =>
  ({ status: "unresolved", basis: null, date: null, endDate: null, time: null, weekday, reason, flags: [] });

// The pure extraction pass: fixed rules over the text, relative forms
// resolved against the reference instant (an ISO string) when one is
// given. Exported for direct testing; the store below is the only
// production caller.
export function extractDateCandidates(text: string, referenceInstant: string | null,
  relativeAnchored = true): DateCandidate[] {
  const ref = referenceDateOf(referenceInstant);
  const found: DateCandidate[] = [];

  // Absolute dates, with adjacent pairs joined by ~ / 부터 / - merged
  // into one period candidate (a trailing 까지 belongs to the period).
  const abs = findAbsolute(text);
  const consumed = new Set<number>();
  for (let i = 0; i < abs.length; i++) {
    if (consumed.has(i)) continue;
    const a = abs[i]!;
    const b = abs[i + 1];
    if (b && /^\s*(?:~|부터|–|—|-)\s*$/.test(text.slice(a.end, b.start))) {
      consumed.add(i); consumed.add(i + 1);
      let end = b.end;
      const tail = /^\s*까지/.exec(text.slice(end));
      if (tail) end += tail[0].length;
      const from = resolveDateParts(a.year, a.month, a.day, ref);
      const to = resolveDateParts(b.year, b.month, b.day, ref);
      if (!from.ok) found.push(candidate(text, a.start, end, unresolved(from.reason)));
      else if (!to.ok) found.push(candidate(text, a.start, end, unresolved(to.reason)));
      else if (cmpDate(to.date, from.date) < 0)
        found.push(candidate(text, a.start, end, unresolved("the period's end precedes its start")));
      else found.push(candidate(text, a.start, end, { status: "resolved",
        basis: a.year !== null ? "absolute" : "inferred",
        date: isoDate(from.date), endDate: isoDate(to.date), time: null, weekday: null, reason: null, flags: [] }));
      continue;
    }
    consumed.add(i);
    const named = attachWeekday(text, a.end);
    const timed = attachTime(text, named.end);
    const resolved = resolveDateParts(a.year, a.month, a.day, ref);
    if (!resolved.ok) {
      found.push(candidate(text, a.start, timed.end, unresolved(resolved.reason, named.weekday)));
      continue;
    }
    // A stated weekday that contradicts the resolved date voids the
    // resolution: the expression disagrees with itself, and picking a
    // side would be a guess (F4-R9).
    if (named.weekday && WEEKDAYS[weekdayIndex(resolved.date)] !== named.weekday) {
      found.push(candidate(text, a.start, timed.end, unresolved(
        `stated weekday ${named.weekday} does not match the resolved date's weekday ${WEEKDAYS[weekdayIndex(resolved.date)]}`,
        named.weekday)));
      continue;
    }
    found.push(candidate(text, a.start, timed.end, { status: "resolved", basis: resolved.basis,
      date: isoDate(resolved.date), endDate: null, time: timed.time, weekday: named.weekday, reason: null, flags: [] }));
  }

  // Relative day words and N일 후/전, resolved against the reference.
  const relativeDay = (start: number, end: number, offset: number): void => {
    const timed = attachTime(text, end);
    if (!ref) {
      found.push(candidate(text, start, timed.end,
        unresolved("relative date expression has no reference instant to resolve against")));
      return;
    }
    found.push(candidate(text, start, timed.end, { status: "resolved", basis: "relative",
      date: isoDate(addDays(ref, offset)), endDate: null, time: timed.time, weekday: null, reason: null, flags: [] }));
  };
  const DAY_WORDS: Readonly<Record<string, number>> =
    { "오늘": 0, "내일": 1, "모레": 2, "글피": 3, "어제": -1, "그저께": -2, "그제": -2 };
  for (const m of text.matchAll(/(오늘|내일|모레|글피|어제|그저께|그제)/g))
    relativeDay(m.index, m.index + m[0].length, DAY_WORDS[m[1]!]!);
  for (const m of text.matchAll(/(\d{1,3})\s*일\s*(후|뒤|전)/g))
    relativeDay(m.index, m.index + m[0].length, Number(m[1]) * (m[2] === "전" ? -1 : 1));

  // Week-anchored weekdays (이번 주 월요일, 다음 주 수요일): the named
  // weekday of this or next week, weeks starting Monday.
  for (const m of text.matchAll(/(이번|다음|차주)\s*주\s*(월|화|수|목|금|토|일)(?:요일)?/g)) {
    const start = m.index, end = start + m[0].length;
    const timed = attachTime(text, end);
    if (!ref) {
      found.push(candidate(text, start, timed.end,
        unresolved("relative date expression has no reference instant to resolve against", m[2]!)));
      continue;
    }
    const monday = addDays(ref, -weekdayIndex(ref));
    const base = m[1] === "이번" ? monday : addDays(monday, 7);
    const date = addDays(base, WEEKDAYS.indexOf(m[2]! as typeof WEEKDAYS[number]));
    found.push(candidate(text, start, timed.end, { status: "resolved", basis: "relative",
      date: isoDate(date), endDate: null, time: timed.time, weekday: m[2]!, reason: null, flags: [] }));
  }
  // A week named without a weekday, and expressions with no calendar
  // anchor at all, stay unresolved candidates (F4-R9).
  for (const m of text.matchAll(/(이번|다음)\s*주(?!\s*[월화수목금토일])/g))
    found.push(candidate(text, m.index, m.index + m[0].length,
      unresolved("a week is named without a weekday — no single date is anchored")));
  for (const m of text.matchAll(/(다음\s*시간|다음\s*수업|조만간|추후)/g))
    found.push(candidate(text, m.index, m.index + m[0].length,
      unresolved("the expression has no calendar anchor (F4-R9)")));
  for (const m of text.matchAll(/(?<![월화수목금토일])(월|화|수|목|금|토|일)요일/g))
    found.push(candidate(text, m.index, m.index + m[0].length,
      unresolved("a weekday is named without a week or date anchor", m[1]!)));

  // Overlap arbitration: earliest start wins, the longer expression
  // wins a tie — so a period swallows its two dates, a week-anchored
  // weekday swallows the bare weekday inside it, and a date's own
  // weekday suffix is never double-counted.
  found.sort((x, y) => x.span.start - y.span.start
    || (y.span.end - y.span.start) - (x.span.end - x.span.start));
  const accepted: DateCandidate[] = [];
  let coveredUntil = -1;
  for (const c of found) {
    if (c.span.start < coveredUntil) continue;
    accepted.push(c);
    coveredUntil = c.span.end;
  }
  return accepted.sort((x, y) => x.span.start - y.span.start);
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
    let text: string, itemId: string, courseKey: string;
    let sourceKind: NoticeDateDigestData["sourceKind"];
    let referenceInstant: string | null = null;
    let referenceBasis: NoticeDateDigestData["referenceBasis"] = null;
    let segments: readonly TranscriptSegment[] | null = null;
    if (stored.kind === "RawItem") {
      const data = stored.data as RawItem;
      text = data.body; sourceKind = "notice"; itemId = data.itemId; courseKey = data.courseKey;
      if (stored.sourceOccurredAt) { referenceInstant = stored.sourceOccurredAt; referenceBasis = "source-occurred-at"; }
      else if (data.modifiedAt) { referenceInstant = data.modifiedAt; referenceBasis = "item-modified-at"; }
      else { referenceInstant = stored.observedAt; referenceBasis = "observed-at"; }
    } else if (stored.kind === "Transcript") {
      const data = stored.data as TranscriptData;
      text = data.text; sourceKind = "transcript"; itemId = data.itemId; courseKey = data.courseKey;
      segments = data.segments;
      if (stored.sourceOccurredAt) { referenceInstant = stored.sourceOccurredAt; referenceBasis = "source-occurred-at"; }
      else { referenceInstant = stored.observedAt; referenceBasis = "observed-at"; }
    } else {
      return { status: "refused",
        reason: `unsupported source kind ${stored.kind} — extraction reads RawItem notice bodies and Transcript texts only` };
    }
    if (referenceDateOf(referenceInstant) === null) { referenceInstant = null; referenceBasis = null; }
    let candidates = extractDateCandidates(text, referenceInstant);
    if (segments) {
      const segs = segments;
      candidates = candidates.map(c => {
        const segment = segmentAt(segs, c.span.start);
        return segment ? { ...c, segmentIndex: segment.index } : c;
      });
    }
    const data: NoticeDateDigestData = { source: artifactRef(input.source), sourceKind,
      itemId, courseKey, referenceInstant, referenceBasis, candidates };
    const ref = await this.publish(input, stored, data, segments);
    return { status: "extracted", digest: ref, detail: data };
  }

  // Same publication rules as U35–U39: revisionId is the content hash
  // (the data names the exact source revision it was extracted from),
  // so re-extracting an unchanged source is a no-op returning the
  // committed ref, and a changed source advances the head on the chain.
  private async publish(input: ExtractDateCandidatesInput, source: Artifact<unknown>,
    data: NoticeDateDigestData, segments: readonly TranscriptSegment[] | null): Promise<ArtifactRef> {
    const sourceRef = artifactRef(input.source);
    const evidenceRefs: EvidenceRef[] = [];
    for (const c of data.candidates) {
      evidenceRefs.push({ ...sourceRef, anchor: { kind: "span", start: c.span.start, end: c.span.end } });
      if (segments && c.segmentIndex !== null) {
        const segment = segments.find(s => s.index === c.segmentIndex);
        if (segment) evidenceRefs.push({ ...sourceRef,
          anchor: { kind: "time", startSeconds: segment.startSeconds, endSeconds: segment.endSeconds } });
      }
    }
    const contentHash = await hashValue(data);
    const ref: ArtifactRef = { tenantId: input.tenantId,
      artifactId: `date-candidates/${input.source.artifactId}`, revisionId: contentHash };
    const head = await this.deps.vault.readHeadEntry(input.tenantId, ref.artifactId);
    if (head?.artifact.revisionId === contentHash) return ref;
    const artifact: Artifact<unknown> = { schemaVersion: "1", ...ref, kind: "NoticeDigest",
      courseKey: data.courseKey, ...(source.weekKey ? { weekKey: source.weekKey } : {}),
      observedAt: this.deps.now(), contentHash,
      provenance: { state: "derived", method: "deterministic date candidate extraction (SPEC §5; F4-R1, F4-R9)" },
      state: "complete",
      producer: { pluginId: "notice-digest", version: "0.1.0", runId: input.runId, release: this.deps.release },
      inputRefs: [sourceRef], evidenceRefs, data };
    try { await this.deps.vault.putArtifact(artifact); }
    catch { /* the revision is already stored (an earlier attempt stopped after the write); commitHead decides */ }
    for (let attempt = 0; attempt < 3; attempt++) {
      const current = await this.deps.vault.readHeadEntry(input.tenantId, ref.artifactId);
      if (current?.artifact.revisionId === contentHash) return ref;
      const result = await this.deps.vault.commitHead(ref, current?.artifact.revisionId ?? null);
      if (result.status !== "conflict") return result.ref;
    }
    throw new Error(`notice digest publish conflict: ${ref.artifactId}`);
  }
}

const fields = (value: unknown): Record<string, unknown> | null =>
  typeof value === "object" && value !== null && !Array.isArray(value) ? value as Record<string, unknown> : null;
const text = (value: unknown): value is string => typeof value === "string" && value.length > 0;
const hasShape = (value: unknown, keys: ReadonlySet<string>): Record<string, unknown> | null => {
  const input = fields(value);
  return input && Object.keys(input).every(key => keys.has(key)) ? input : null;
};
// Exact shape only, like every registration: an unknown key is a refusal.
// The named ref must belong to the input's own tenant — a ref naming
// another tenant is a shape failure here, before any read.
const isOwnRef = (value: unknown, tenantId: unknown): value is ArtifactRef => {
  const ref = hasShape(value, new Set(["tenantId", "artifactId", "revisionId"]));
  return !!ref && text(ref.artifactId) && text(ref.revisionId) && ref.tenantId === tenantId;
};
export function isExtractDateCandidatesInput(value: unknown): value is ExtractDateCandidatesInput {
  const input = hasShape(value, new Set(["tenantId", "userId", "runId", "source"]));
  return !!input && text(input.tenantId) && text(input.userId) && text(input.runId)
    && isOwnRef(input.source, input.tenantId);
}

const manifest: PluginManifest = {
  id: "notice-digest", version: "0.1.0", contractVersion: "1",
  inputs: ["RawItem", "Transcript"], outputs: ["NoticeDigest"],
  capabilities: ["read-source", "write-internal"],
  stages: { extract: { kind: "code" } },
};
export function noticeDigestAction(store: NoticeDigestStore): ActionRegistration<ExtractDateCandidatesInput, ExtractDateCandidatesOutput> {
  return { id: "notice-digest.extract", manifest, capabilities: manifest.capabilities,
    validateInput: isExtractDateCandidatesInput, inputTenant: input => input.tenantId,
    execute: input => store.extract(input) };
}
