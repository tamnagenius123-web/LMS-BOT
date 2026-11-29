# UI_DESIGN.md — LMS-BOT web UI, v1

Commission: `docs/design/CONTRACT_CLAUDE_UI.md`. Owner of this document: Claude (UI design). Written 2026-11-29 on branch `claude/gifted-pasteur-m6n7id`.

Code: `ui-library/product/` (open `index.html`, no build step). Tokens: `ui-library/product/tokens.css`. Checks: `ui-library/product/tests/`. Case survey appendix: `docs/design/ui/survey/`.

Labels used throughout (contract §6):

- **Said**: a source says it, with file and section.
- **Implied**: follows necessarily from what a source says.
- **Inferred**: my design choice. Each one names the observation that would overturn it.

---

## 1. Rationale

### 1.1 What the product is, in the moment it is used

**Said:**
- SPEC F2/F4: collection is parallel and per course; notices become calendar entries, including cancellations and announcements made only in a video.
- DESIGN §3.1: every collection round ends with a per-course `collected` / `awaiting-auth` / `failed`, and partial success is never reported as full success.
- AGENTS.md domain invariants: judge on the body, not the title. Leave the source traceable. The agent drafts and the user submits.

**Implied:** the core use is a student opening the app before class and needing three answers in about three seconds:

1. Does anything need me?
2. What is today?
3. What changed since I last looked?

Reading lecture reviews and study pages is the second, slower mode. Everything else is supporting detail.

**Inferred — the decision:** LMS-BOT should feel like **a morning briefing with clippings attached**. The agent reports in its own short voice. Next to each claim it pastes a clipping of what the source actually said, so a student can trust a summary without opening the LMS. Machine facts (times, counts, timecodes) are stamped in a different voice again. Color is spent only on state, and only one state is allowed to be loud: *the agent is blocked on you*.

- *Overturned if:* a demo rehearsal shows students skipping the clippings entirely and wanting a denser card grid, or the owner wants a chat-first surface (`qa-chat`) as the home screen.

### 1.2 Five rules the screens follow

| # | Rule | Why | Where it comes from |
|---|---|---|---|
| R1 | **Three voices.** Serif on warm paper = what the source said (`original`). Sans = what the agent says (`derived`). Mono = machine facts (time, timecode, count, hash). A ✓ "확정" stamp = `user-confirmed`. | DESIGN §4.2 requires that "derived content never presents itself as original". Typography makes that visible on every line without extra badges. | Said: DESIGN §4.2. Said: dale-ui sets professor commentary in serif and numbers in JetBrains Mono (ORIGINALS_FIELDS §5). Inferred: extending that to the whole app. |
| R2 | **Color = state, and healthy is quiet.** A collected course is a thin green outline glyph. Amber (solid) is reserved for "needs you": awaiting-auth, takeover, budget wait. Red is for failed or overdue. Blue is for derived, candidate or video-sourced. | A dashboard where everything is green teaches the eye to ignore color. One loud tone means the eye goes straight to the one thing to do. | ui-research `threads-linked-sites.md` §4 (dashboard-design skill: "*Quiet*: grey + one entity hue for healthy data; bright/warm only on what needs attention"). mydealz: "color is reserved for status". |
| R3 | **Actions are ink; violet only marks where you are** (selection, focus ring, links, brand mark). | If the brand color also fills buttons, a button competes with a status. If the brand were green, "collected" would be indistinguishable from "click me". | Cal: "The system is monochrome at the action layer". Wise: "never repurpose Wise green as success indicator since it IS the brand CTA". ui-library `css/tokens.css` already had an ink `--cta` separate from `--accent`. |
| R4 | **No state by color alone.** Every status has a glyph *shape* and a text label: ○✓ collected, padlock = awaiting-auth, ▢✕ failed, arc = running, dotted circle = queued, hourglass = budget, shield = verifying. Cancellation is a hatch pattern plus strikethrough plus an inverted 휴강 stamp. | Students read on phones in sunlight. Course identity colors would otherwise collide with status hues. | dots-seed README ("상태를 텍스트로 구분"). dale-ui: "No marker may carry meaning by color alone." IBM: "status semantics use the documented green / yellow / red". |
| R5 | **Honest completeness.** A partial round says "부분 성공 — 전체 완료 아님". Stale data says "12/02 21:40 기준". An unknown measure gets no percent. "영상에서만" appears only with a complete snapshot and its time, otherwise "대조 보류". | These are contract statements, not style preferences. | Said: DESIGN §3.1, §8, §10 ("none is silently converted to success"). muse-requests `#review` ("알 수 없는 측정치에는 퍼센트를 붙이지 않습니다"). |

### 1.3 Cases borrowed and rejected (awesome-design-md)

I surveyed all 84 files: three parallel reads, records in `survey/batch-{A,B,C}.md`. For every brand below, the quote was checked against the original `ui-library/awesome-design-md/design-md/<brand>/DESIGN.md`. The survey records are a route map, not evidence.

**Source caveat (observed):** many of these files share one generated template, including identical spacing ladders and identical `ex-*` example components. Their values are third-party analyses of marketing sites, not specifications the brands published. Below I borrow *rules and reasons*, which survive that caveat, and treat no brand hex as authoritative.

**Borrowed**

| Case | What it says (quoted) | What LMS-BOT takes | What it leaves |
|---|---|---|---|
| `ibm` | "IBM Blue is the only chromatic accent; status semantics use the documented green / yellow / red." "Content is dense by design" | The status triad as the only chromatic system, and dense hairline rows (`--row-h` 40px) for the course board and receipts | 14px/1.29 body (too tight for Hangul) and square corners |
| `wise` | "never repurpose Wise green as success indicator since it IS the brand CTA" | The reason the library's green accent `#1b4f47` had to leave the brand slot (R3) | Its 24px radii and weight-900 display type |
| `cal` | "The system is monochrome at the action layer." | Ink primary buttons (`--action`) | Marketing section spacing |
| `linear.app` | the accent "appears on the brand mark, focus rings, and a few intentional CTAs — never decoratively" | Violet appears only for "where you are" | The canvas: "Light mode is not documented" (dark-only), wrong for long Korean reading |
| `cursor` | AI-timeline pills "Used only in product UI — never as system action colors." | Run-state stamps (queued / running / verifying) form their own family, separate from actions | Pastel fills, because pastel course colors would compete with status (R4) |
| `aljazeera` | Live Red is "The color of 'happening now' and nothing else." | The single-meaning loud tone: amber means "needs you" and nothing else | Red as the loud tone. Red already means failed |
| `vercel` | Warning: "Caution / pending status indicator." | Awaiting-auth maps to the warning tone | Success-as-blue (shared with links in their system) |
| `mintlify` | "Keep documentation prose at … 16px with 1.50 line-height — never compress" | The reading measure `--text-read` 17px / 1.75 for clippings, summaries and study bodies (Hangul takes ≥1.7, per dale-ui) | Its thin status set |
| `claude` | cream canvas with serif display | Warm paper and serif, narrowed to one meaning: the source's voice (R1) | Coral `#cc785c` as brand, because it sits next to its own error `#c64545`. A failed course and the brand would read alike |
| `mydealz` | "color is reserved for status" | Feed hierarchy by size and weight, not hue | — |

**Rejected**

| Case | Why it is wrong here |
|---|---|
| `1win` | "a near-black crypto casino and sportsbook". The entertainment register the contract rules out. Semibold-only 14px body. |
| `theverge` | Almost-black canvas "peppered with acid-mint `#3cffd0` and ultraviolet `#5200ff` that behave less like brand colors and more like hazard tape", with a mood of "developer console meets club night meets tech tabloid". Loud everywhere, so nothing can be loud for a reason. |
| `tesla` | "avoids semantic color coding (no green/red/yellow status indicators)". The opposite of a status surface. |
| `vodafone`, `pinterest` | Brand red doubles as error ("The primary red doubles as validation / destructive signal"; Pinterest `primary-pressed` = `error-deep` = `#cc001f`). A failed course would look like the main button. |
| `bugatti`, `lamborghini` | True-black luxury staging. Lamborghini lists "Create busy layouts with many small elements" as a Don't; we need seven courses at a glance. Lamborghini also puts its amber-gold `#FFC000` "exclusively" on primary buttons, where amber here means "needs you". |
| `framer` | "Dark mode is the only mode", and body leading is 1.30. Too dark and too tight for long Korean reading. |
| `runwayml` | "the only color comes from photography". There is no photography here, and state needs color. |

**From `docs/design/ui-research/` (gaps the cases don't cover):**
- The dashboard-design skill rules ("first glance", "quiet", "honest", every state designed: loading, stale, error, empty).
- The Instagram #13 critique of AI-design tells (purple gradients, glow, emoji). It is the reason violet is flat, never gradient, and why the illustrations are line-only.
- Threads "Strongest patterns" #2: "light for study/reading surfaces, dense for sync/collection status". This is the two-mode density the screens use.

---

## 2. Final tokens

The file is `ui-library/product/tokens.css`. Every changed or added value carries its one-line reason inline, marked `Δ` (changed from `ui-library/css/tokens.css`), `+` (added) or `kept`. The library's own `css/tokens.css` is left unchanged because its demo (`ui-library/index.html`) depends on it.

**Structural decision (Inferred):** adopt the dale-ui token structure for the whole app, not only study pages: six tones × five roles (`app`, `bg`, `solid`, `fg`, `border`), its spacing scale (2–48) and its radii (2 / 4 / 8 / 16 / full). Study pages must follow dale-ui (Said: DESIGN §8, "Frontend styling remains subordinate to the source skill"). One system means the app shell and the study page read as one product.
- *Overturned if:* the recovered study-page-builder skill ships its own token values. Swap the values and keep the structure.

Summary of what changed and why (details inline in the file):

| Group | Change | Reason |
|---|---|---|
| Canvas & neutrals | Warm paper `#f4f1ea` → slate `#f5f6f8`; ink ladder `--ink`/`--ink-2`/`--ink-3` | dale-ui neutral is slate. Warmth is reassigned to the source voice. |
| Brand | `--accent #1b4f47` (green) → `--brand-solid #5b3fd6` (violet), used only for selection, focus and links; `--action` = ink | A green brand collides with "collected" (Wise). dale-ui brand family is violet. Actions are monochrome (Cal). |
| Status tones | `ok` / `warn` / `bad` / `info` × 5 roles; `--warn-solid` carries dark text `--on-warn` | Amber needs dark text for contrast (9.0:1). Status is never a thick bar (dale-ui caps border width at 2px). |
| Provenance | `+ --paper`, `--paper-line`, `--paper-ink`, `--paper-meta` | The only warm surface: "the source said this". |
| Course identity | Pastel fills (`--mint`, `--sky` …) → six `--course-n` hues used only as a 3px stripe or 8px swatch | Fills competed with status tints. |
| Calendar | `+ --cancel-hatch` | Cancellation is shown by pattern, not hue. |
| Study markers | `+ --mk-core` / `--mk-vocab` / `--mk-evid` / `--mk-red` | The study-page-builder marker system, one meaning each. |
| Type | IBM Plex Sans → Pretendard; Korean serif first; JetBrains Mono with Pretendard as the Hangul fallback; a 7-step scale including `--text-read` 17/1.75 | dale-ui faces. Observed bug: Hangul inside mono runs fell back to a CJK monospace font and spread out, fixed by the fallback order. |
| Shape & elevation | Card radius 16 → 8; card shadows → hairlines; shadow only on overlays | A dense status surface. Elevation means "on top", not decoration. |
| Motion | LottieFiles durations kept; reveal, bounce and Apple easing dropped; `+ --dur-status`, `--dur-ambient`; stagger 60 → 40ms | No hero reveals, no bouncing status. Six-to-ten-row lists finish inside 400ms. |

**Contrast, measured, not asserted:** `node ui-library/product/tests/contrast.test.mjs` checks 46 token pairs (light + dark) against 4.5:1 for text and 3:1 for glyphs. The first run failed one pair (dark `--on-brand` on `--brand-solid`, 4.30:1). I fixed the token (`#7b63f0` → `#6a50e6`, now 5.38:1) and also corrected six ratio comments that had been estimates. All 46 now pass. Review follow-up: the marker legend labels sat below 4.5:1 on the marker fills, so the legend now uses `--ink-2`, three fills were adjusted, and the test covers text on marker fills (58 pairs, all pass).

---

## 3. Screens

All five are built as code in `ui-library/product/screens/`. Each page declares its state variants in `body[data-states]`. The dark "상태" bar at the bottom right switches between them, and `?state=` opens a variant directly. That bar is a design-review harness, not product UI.

Shared shell (`shell.js`):
- **Desktop:** a left rail with nav, then the six courses, each with its collection glyph, label and new-item count, then a run receipt. Per-course status is therefore visible from every screen.
- **Phone:** a top bar, a horizontally scrolling course-status strip, and a four-tab bottom bar.
- Assets: `css/base.css` `.app-shell`, `.lib-nav`; `css/components.css` `.dash-side`, `.nav-item`, `.badge`; `react/AgentFleet.tsx` (one worker per course, the "Needs you" label).

### 3.1 Home / 오늘 — `screens/home.html`

**Question it answers:** does anything need me, what is today, what changed?

**Layout, top to bottom:**
1. **Needs-you block.** The only solid-amber element, and only when the agent is blocked on the user.
2. **Date and one-line count** ("수업 2개 · 휴강 1개 · 마감 임박 1개").
3. **Today strip.** Today's classes on a 09–17 axis with a now-line. The cancelled class is hatched, struck through and stamped 휴강. On phones it becomes an agenda list.
4. **Main column.**
   - "오늘의 요약" (derived, labeled with generation time and evidence count, and naming the courses it does *not* cover).
   - "새로 바뀐 것": a feed of items, each with kind stamp, course swatch, one-line agent sentence, a serif clipping of the source with its revision, and actions.
   - A footer line saying which courses the list is based on.
5. **Right rail.**
   - "다가오는 마감": D-day in mono; D-1 in red; stale items say which collection they are from.
   - "수집 영수증": one cell per course, a verdict sentence, retry of failed courses only, and the run id/time.

**Assets:**
- `components.css`: `.week` / `.event` / `.now-line` → `.today`; `.ci-chip` / `.ci-dots` → `.cells`; `.status` → `.st`.
- `react/CourseSchedule.tsx`: the `ScheduleEvent` shape plus a `cancelled` flag.
- `dots-seed/index.html`: the confirmed-cancellation alert and `<details>` evidence.
- `muse-requests/index.html#fanout`: the partial-success wording.
- `assets/empty-quiet-day.png`.

| State | What shows | Contract |
|---|---|---|
| `ready` (partial) | Needs-you for 텍스트 분석. Feed from 4 of 6 courses. Receipt "부분 성공 — 전체 완료 아님", with retry for 금융시장론 only. | DESIGN §3.1, §5 `partial` |
| `running` | Live cells (running / queued); previous feed stays visible | §5 `queued` / `running` |
| `loading` | Skeletons in the shape of each block | — |
| `empty` | Illustration plus "6과목 모두 07:30에 확인했어요" (a quiet day is proven, not assumed) | §3.1, "a missing course is not a pass" |
| `error` | Every course failed (`source_unavailable`); last results kept with "12/02 21:40 기준"; next automatic retry time | §2.3 fault codes, §5 `retry_wait` |
| `auth` | Global session expired; whole-page needs-you; everything below marked stale | §6.2 `reauth_required` |

### 3.2 Calendar — `screens/calendar.html`

**Layout.** A week grid (Mon–Sun, 09–18) with an all-day lane, plus a right rail.

- **Class blocks:** white with a course stripe.
- **Cancellation:** hatch, strikethrough and an inverted 휴강 stamp, applied to that occurrence only. The timetable is untouched.
- **Notice-derived events:** carry a 공지 glyph.
- **Video-derived items:** carry ▶ in the info tone. When a course's notice snapshot is incomplete, the item reads "대조 보류" with a dashed outline.
- **Superseded entries:** struck through, with "12/8로 변경됨".
- **Deadlines:** pins with mono time; red when within a day.
- **Right rail, selected-event evidence:** a clipping with its revision, plus a "근거 따라가기" trail (rev 1 title only → rev 2 body → applied), which proves the judgment was made on the body.
- **Right rail, "날짜 후보" tray:** ambiguous dates never enter the grid. The user picks a date and confirms, which goes through the action gateway.
- **Legend:** explains every mark in words.

**Assets:**
- `components.css`: `.week` / `.event` / `.now-line` / `.chips`.
- `react/CourseSchedule.tsx`.
- `muse-requests/index.html`: `#calendar` (확정 휴강 / 후보 / comparison_pending) and `#evidence` (원본 → 파생 → 사용자 확정).
- `dots-seed` candidate-versus-confirmed split.

| State | What shows | Contract |
|---|---|---|
| `ready` | As above | DESIGN §8 calendar rules; `CalendarEvent` confirmed / proposed / cancelled / superseded |
| `indexing` | Info note: saved (rev 3) but projection trailing; grid shows last projection | §4.1 "readers see `indexing`" |
| `loading` | Skeleton grid | — |
| `empty` | Timetable only; "이번 주엔 공지에서 나온 일정이 없어요 · 6과목 모두 확인" | — |
| `error` | `invalid_output` on digest; last calendar version shown; originals untouched; retry | §2.3, §8 ("A generated summary cannot overrule a contradictory source body") |
| `auth` | Timetable shown, notice-derived events marked stale, takeover link | §6.2 |

Phone: below 760px the week grid scrolls horizontally inside its card; the page itself does not scroll sideways, which the test checks. An agenda list for phones is designed but not built (§6).

### 3.3 Course detail — `screens/course.html`

**Layout.**
1. **Header:** swatch, name, collection stamp, counts. The quiet attendance line sits here: "LMS 출석 표시 ‘출석’ (확인 시각)". It reads the literal marker, never progress percent (AGENTS domain invariant).
2. **Tabs:** 강의 영상 / 공지 / 과제.
3. **Lecture tab:**
   - A pipeline strip: 영상 확보 → 음성 추출 → 전사 (counted in 600s chunks, ORIGINALS_FIELDS §4) → 핵심 구간 → 공지 대조.
   - A frame with the current timecode.
   - A scrubber with shaped markers: ★ exam (red), ★ emphasis (amber), slide change, ▶ notice-like utterance (blue).
   - The transcript in serif. Suggested corrections sit *beside* the original as derived, never replacing it.
   - Highlight cards that bind frame, timecode range, the serif transcript span, and a derived selection reason. The notice-like utterance shows its comparison result with the snapshot time.
4. **Notices tab:** agent line, then `<details>` with the original clipping and revision; calendar-applied and date-candidate stamps.
5. **Assignments tab:** "제출은 LMS에서 직접" (no submission executor, DESIGN §6.4).

**Assets:**
- `components.css`: `.pipeline` / `.belt` → `.pipe`, and `.tabs`.
- `muse-requests/index.html`: `#review` (no percent for unknowns), `#budget`, `#evidence`.
- dale-ui professor-badge tone mapping: exam = danger, emphasis = warning (ORIGINALS_FIELDS §5).

| State | What shows | Contract |
|---|---|---|
| `ready` | Full bundle | DESIGN §8 video review; `HighlightSet` invariant |
| `processing` | Transcription at chunk 3/6 with a moving belt; "완료된 청크는 다시 전사하지 않아요" | ORIGINALS §4 resume rule |
| `budget` | Needs-you block "오늘 사용 한도…" `waiting_budget`; resumes from chunk 4 | §5 `waiting_budget`, §7.4 |
| `loading` | Skeleton | — |
| `empty` | "아직 올라온 강의 영상이 없어요" | — |
| `error` | Chunk 4 empty, so the whole assembly stops ("빈 청크가 하나라도 있으면 전사본을 만들지 않아요"); retry from chunk 4 | ORIGINALS §4 "An empty chunk aborts the whole assembly" |
| `auth` | Stale note and takeover link; last bundle shown | §6.2 |

### 3.4 Study page — `screens/study.html`

**Said, and binding:** the page schema belongs to study-page-builder (ORIGINALS_FIELDS §5). This screen renders it and does not redesign it.
- 200px TOC / 660px body / 300px margin.
- First screen is TOC plus body, with no hero.
- Unit order: header (English scene name + Korean unit name, range on the right, stable id) → cue box → body stream (chunk, paraphrase, margin note aligned to its own chunk) → summary strip (one line, argument chain, exam points) → read check.
- Marker system: yellow = core, pink = vocabulary (bold, plus a tap popover), blue = evidence, red wavy = professor emphasis, red circle = keyword, red star = exam point with a text label.
- Professor commentary is verbatim transcript in serif on paper, which is exactly R1.
- Progress counter = read checks + self-test + checkpoints.
- View modes: 본문+풀이 / 본문만 / 풀이만.
- On phones, margin notes collapse under their chunk, and the ★ stays visible in the collapsed header.
- Generous measure: 17px / 1.75, `keep-all`.

**Assets:**
- `muse-requests/screens/study-unit.html` (skeleton and order).
- `muse-requests/index.html#approvals` (hash-bound approval dialog).
- `components.css` `.progress` → `.meter`.
- `assets/empty-study.png`.

| State | What shows | Contract |
|---|---|---|
| `ready` | Published rev 3; progress 5/16; "공유 사본에는 진도가 따라가지 않아요" | ORIGINALS §5 progress, shared copy |
| `draft` | Warn-tint note: the agent's draft, approval binds `sha256:…`; dialog lists the integrity counts | DESIGN §8 "publish the exact user-confirmed draft hash" |
| `loading` | Skeleton in the 3-column shape | — |
| `empty` | Illustration; "강의 전사가 끝난 주차를 고르면…" | — |
| `error` | Integrity mismatch 598/600 chunks, so not published; shows the missing transcript range | ORIGINALS §5 integrity procedure |

### 3.5 Connection / settings — `screens/settings.html`

**Invariant (contract §4.3):** no credential value is ever rendered, not even masked or last-4. Rows show state, time and available actions only. The screen test fails if a password value or a key-, bearer- or cookie-shaped string reaches the DOM.

**Layout.**
1. **First-run block:** illustration, five connect steps, student-number and password form, "저장 후에는 … 값을 볼 수 없어요". The steps restate `muse-requests/screens/login-takeover.html`:
   - The app account comes first.
   - Login goes only through LMS '통합 로그인'.
   - One automatic attempt is made.
   - The user takes over when smartID stalls.
   - The server verifies login before resuming.
2. **Takeover block:** the same server browser seen through a restricted frame (DESIGN §6.3), then the "로그인 끝났어요" → verifying → resumed sequence. The expiry field shows `--:--` because the value is blank in the sources (ORIGINALS §9), and the screen says so.
3. **School account:** the credential stored as encrypted, with "다시 입력" and **hold-to-delete**. Separate LMS / Canvas / u-Saint session rows (DESIGN §6.1; ORIGINALS §1, the Canvas second login).
4. **Model keys:** stored / none / check failed (401); replace or add. Values are never shown.
5. **Today's usage** against the US$5 test cap (SPEC §6-8).
6. **Course automation toggles.** Attendance sits here as a quiet last row (off; per-course/term consent; judged only by the '출석' marker; link to history). Said: SPEC §6-1 and contract §5, "not a headline feature".
7. **"최근 요청":** the action-gateway log. Every action is recorded before it runs, and a refusal keeps its reason (`permission_denied`). Said: DESIGN §2.4.

**Assets:**
- `muse-requests/screens/login-takeover.html`.
- `muse-requests/index.html#takeover`, `#budget`, `#tenancy` (refusal at the gateway, not the UI).
- `components.css` `.hold-btn` (only for credential deletion: irreversible, overwrites ciphertext and invalidates sessions per DESIGN §6.1), and `.field` with `:user-invalid` (Modern Web Guidance).
- `assets/onboard-connect.png`.

| State | What shows | Contract |
|---|---|---|
| `ready` | Connected; Canvas session expired with a takeover link | §6.1–6.2 |
| `first` (empty) | Onboarding art, steps, form; the sidebar says no courses yet | §6.1 app identity first |
| `takeover` (awaiting-auth) | Needs-you block, bridge frame, expiry blank, "로그인 끝났어요" | §6.3 `waiting_user` |
| `verifying` | "화면의 ‘완료’만으로는 재개하지 않아요"; LMS ✓, Canvas checking | §6.3 "A UI message saying 'finished' is not authentication proof" |
| `resumed` | "멈춘 지점부터 다시 시작했어요"; the gateway log shows the resume; the sidebar shows 텍스트 분석 running | §5 wakeup → `queued` → `running` |
| `loading` | Skeletons | — |
| `error` | The secrets store is unreachable: credentials are safe, status is unknown, collection is paused | §6.1 single ciphertext authority |

### 3.6 Library assets: where each one went

Used:
- `css/tokens.css` (the base of the final tokens; motion kept)
- `css/base.css`, `css/components.css` (`.dash-side`, `.nav-item`, `.week`, `.event`, `.now-line`, `.ci-chip`, `.ci-dots`, `.status`, `.tabs`, `.chips`, `.pipeline`, `.belt`, `.hold-btn`, `.field`, `.progress`, `.flow` / `.node` (flow map))
- `js/demo.js` (hold-to-confirm behavior)
- `react/CourseSchedule.tsx`, `react/AgentFleet.tsx`
- `dots-seed/*`
- `muse-requests/index.html`, `screens/login-takeover.html`, `screens/study-unit.html`
- `references/timing-easing-tables.md`

Not used, and why:

| Asset | Why not |
|---|---|
| Hero, footers, metrics board, dark file library (`index.html` landing sections) | Marketing surfaces. The product has no landing page in the demo path. |
| `react/ChatTranscript.tsx` | `qa-chat` is not on the demo path (PRODUCTION_PLAN §1.2). |
| `react/CourseGantt.tsx` | A semester Gantt implies planning the spec doesn't ask for. |
| `react/ToolAccessMap.tsx` | Exposes internals to a student. |
| `react/RuleBuilder.tsx` | Guardrail configuration is not a user task. Permissions are manifest enums at the gateway (DESIGN §2.4). |

---

## 4. State contract → UI treatment

| Contract (Said) | Value | UI label | Glyph / tone | Where |
|---|---|---|---|---|
| Per-course collection (DESIGN §3.1) | `collected` | 수집됨 · +n | ○✓ · ok (quiet) | sidebar, strip, receipt cells, course header |
| | `awaiting-auth` | 인증 대기 | padlock · warn (solid in receipt) | same, plus the needs-you block |
| | `failed` | 실패 | ▢✕ · bad | same, plus retry of that course only |
| Run state (DESIGN §5) | `queued` | 대기 | dotted circle · info | cells, pipeline |
| | `running` | 수집 중 / 전사 중 | spinning arc · info, belt | cells, pipeline |
| | `waiting_user` | 로그인 이어받기 / 초안 확인 | padlock · warn | needs-you block, study draft note |
| | `waiting_budget` | 한도 대기 | hourglass · warn | course pipeline, needs-you |
| | `retry_wait` | n시에 자동 재시도 | ↻ · neutral | receipt verdict |
| | `succeeded` | 완료 | ○✓ | receipt verdict |
| | `partial` | 부분 성공 — 전체 완료 아님 | mixed cells | receipt verdict, feed footer |
| | `failed` | 실패 + reason code | ▢✕ · bad | receipt, notes |
| | `cancelled` | 취소됨 | ⊘ · neutral | pipeline (steps not run) |
| Transition (not a state) | resume after verified wakeup | 재개됨 | ○✓ in an ok-tinted note | settings `resumed`, gateway log |
| Fault codes (§2.3) | `reauth_required` / `source_unavailable` / `invalid_output` / `waiting_budget` / `permission_denied` | Shown in mono after a Korean sentence; the sentence leads | per tone | notes, log |
| Provenance (§4.2) | `original` / `derived` / `user-confirmed` | serif on paper / sans + 파생 stamp / ✓ 확정 stamp | R1 | everywhere |
| Calendar event (§4) | confirmed / proposed / cancelled / superseded | plain / dashed tray card / hatch + 휴강 / strikethrough + "변경됨" | R4 | calendar |
| Notice comparison (§4) | `matched` / `video_only_as_of` / `comparison_pending` | (no tag) / 영상에서만 · 시각 기준 / 대조 보류 | ▶ info; dashed if pending | feed, calendar, highlights |
| Publication (§4.1) | committed / `indexing` | 게시됨 rev n / 색인 중 | ok / info note | study, calendar |
| Attendance (§6.4) | literal `출석` marker | "LMS 출석 표시 ‘출석’ (확인 시각)" | plain text, no tone | course header, settings (quiet) |

---

## 5. Conflicts returned (not resolved unilaterally)

The contract (§5) says a conflict with the DESIGN state contracts must be returned, marked, with a recommendation. These are those conflicts. None of them changes a backend contract in this PR.

| # | Conflict | Sources | What the UI does now | Recommendation |
|---|---|---|---|---|
| **C1** | The contract lists "resumed" as a run state surfaced to the user. DESIGN §5's run-state enum has no `resumed`; resuming is a transition (authorized wakeup → `queued` → `running`). | CONTRACT §2.4 vs DESIGN §5 | Shows "재개됨" as a transient event (settings `resumed` note, a gateway log row), never as a persistent badge | Keep DESIGN's enum. The BFF should expose the last transition with its time so the UI can render the event. |
| **C2** | The demo path `U18 → U19 → U29 …` does not include U21 (smartID takeover bridge). But the measured login path ends in takeover: automated smartID submit "effectively does not complete and … takeover is the working path". As listed, the demo stalls at login unless a valid session already exists. | PRODUCTION_PLAN §1.2 vs ORIGINALS_FIELDS §1, §9 | Designs the takeover screens fully (settings `takeover` / `verifying` / `resumed`) and marks U21 "경로 밖" on the flow map | Add U21 to the demo path, or rehearse the demo from an already-valid session (U19 reuse) and present takeover as a shown variant. This is the owner's or Muse's call. |
| **C3** | Amber means "needs you" in the app (R2), but in dale-ui's professor-badge mapping "important emphasis = warning" (amber). On the course page both can appear at once. | ORIGINALS §5 vs this design | Different shape and weight: needs-you is a solid amber block with a padlock or hourglass and an action button; emphasis is a tinted stamp with a ★ and a text label inside lecture content | Keep dale-ui's mapping (the source skill governs content) and accept two scopes. Overturned if a rehearsal shows students reading an emphasis stamp as an action item. |
| **C4** | Progress storage: SKILL.md says browser storage, school.md says server DB. DESIGN chose the server (`page_progress`). | ORIGINALS §5 conflict | Copy says "읽음 표시는 서버에 저장돼요 · 공유 사본에는 진도가 따라가지 않아요" | If browser storage wins, change one line of copy and add a "이 기기에서만" qualifier. |
| **C5** | Takeover expiry and browser-idle limit are blank. | DESIGN §1.2, ORIGINALS §9 | Shows "만료 --:--" and says the value is unset | A bounded value must be configured before a live demo. The UI needs nothing else. |

---

## 6. Proposals outside UI scope (not done here)

The contract forbids redesigning the backend, routing or collection logic. These are the backend facts the screens assume, listed for whoever owns those units.

| # | What the UI needs | Why | Nearest unit |
|---|---|---|---|
| P1 | The per-course result carries its `fault.code` and the `capturedAt` of the last *successful* snapshot | For "12/02 21:40 기준" stale labels, and to pick "로그인 필요" versus "실패" copy | U31, U53 |
| P2 | A per-tenant "last viewed" marker | "새로 바뀐 것 · 어제 21:40 이후" is relative to the student's last visit, not the collection cursor in DESIGN §4.2 | lms-web BFF |
| P3 | Today's summary. No plugin in DESIGN §3.1 produces a cross-course daily summary. | Recommend composing it deterministically from the day's items (code transform, still `derived`) rather than adding a model call | U43/U44 or BFF |
| P4 | A provider-key check result (`ok` / `401` / unchecked + `checkedAt`) without any value | The model-key rows | U22 |
| P5 | Usage split (transcription versus generation) for today | The usage meter | U26 |
| P6 | A sanitized, user-readable view of the gateway audit log, refusals included | The "최근 요청" list | DESIGN §2.4 |
| P7 | A run event stream (poll or SSE) with per-course state | The `running` cells and live pipeline | U53 |
| P8 | Path mismatch: README lists `apps/web/`, while DESIGN and PRODUCTION_PLAN list `src/workers/web/ui/*.tsx` (U52/U53) | Builders porting these screens need one location | Muse / Astra |
| P9 | Self-host Pretendard, Noto Serif KR and JetBrains Mono. The prototype loads them from jsDelivr and Google Fonts. | Demo-day network independence | U52/U53 build |

---

## 7. Imagery

Generated with the OpenAI image API on the owner's key (contract §3). Prompts, model, size, token usage and post-processing are recorded in `ui-library/product/assets/PROMPTS.md` and `generation-log.json`.

| Asset | Used in | Why an image here |
|---|---|---|
| `onboard-connect.png` | First run | The demo's first impression |
| `empty-quiet-day.png` | Home empty state | A quiet day should feel finished, not broken |
| `empty-study.png` | Study page empty state | Same reason |

Everything else is CSS or SVG, by choice:
- **Status glyphs:** must recolor and read at 14px.
- **Cancellation hatch:** must tile inside a block of any size.
- **Lecture "screenshots":** a generated slide would contain garbled Korean and could pass for evidence. The real product shows actual frames.

Illustrations appear only where nothing is wrong. An error state shows the action.

One process error, logged: my first post-processing quantized away the violet accent. I regenerated the set from the same prompts. Details are in PROMPTS.md.

---

## 8. Verification and scope

Run from the repository root at the commit this document ships in:

```bash
node ui-library/product/tests/contrast.test.mjs
```

```bash
node ui-library/product/tests/screens.test.mjs --shots
```

- **`contrast.test.mjs`:** 46 token pairs. Observed red (dark `--on-brand` 4.30:1), then green after the fix.
- **`screens.test.mjs`:** opens 5 screens × all 32 declared states plus the flow map in Chromium. It checks:
  - Every state shows its own variant blocks.
  - Every course status has a text label.
  - No credential-shaped value is in the DOM.
  - No page errors or 404s.
  - No horizontal scroll at 390px.

  The 390px check was added after an observed regression: the page was 776px wide because visually-hidden labels escaped the scrolling course strip. I confirmed red with the fix reverted and green with it applied.
- **Screenshots** land in `ui-library/product/screenshots/`. They cover every state at 1440×900, a phone shot per screen at 390×844 @2×, and dark mode for home and study.

**Out of scope, per the contract's demo posture:**
- Accessibility audit (beyond token contrast, labels and focus ring).
- Browser matrix: only Chromium was run, not Safari or Firefox.
- Real devices.
- Screen readers.
- Dark mode QA beyond two screens.
- A built phone agenda for the calendar.
- Live data, real LMS session, real gateway.

All screens use synthetic data; course names come from the existing `muse-requests` / `dots-seed` samples, not the owner's timetable.
