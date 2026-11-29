# ART_DIRECTION.md — 「조간」, LMS-BOT v2

Status: art direction for the v2 rebuild, written 2026-11-29 by Claude (UI design, owner-assigned). It supersedes the visual direction of v1 (`UI_DESIGN.md` §1–3). The v1 state contracts (§4), conflicts (§5) and proposals (§6) still hold.

Why v2 exists: the owner judged v1 "구림" (lame). v1 was a safe slate-and-white SaaS dashboard, which is exactly the "safe average" the contract warned against.

How this was chosen:
- Five directions were rendered as working Home screens: 조간, 관제실, 책상, 두 개의 방, 전광판. Their files are in the session scratchpad, not the repo.
- Three independent judges scored them through three lenses: craft, product fit and demo impact. Every direction beat v1 by 3–5 points.
- 조간 won on craft. 전광판 won on fit. 관제실 won on demo impact.
- I chose 조간 as the spine and grafted the strongest ideas from the others. They are listed in §7.

## 1. The idea

Every collection round, LMS-BOT **prints a newspaper for one student**.

- **The paper:** the course reporters (one agent per course) file stories overnight. The front page answers in three seconds: does anything need me, what is today, what changed.
- **The press room (윤전실):** the paper is printed in a dark room where six presses run in parallel. That room is where the product's real power, parallel agents, becomes visible.
- **Where a reader's eye goes:** the masthead says what edition this is. The breaking band (속보) is the one thing to act on. The wire ticker prices every course. The lead story is today's biggest change.

The edition is named by its round. A morning round prints **조간**; a round after 15:00 prints **석간** (evening edition). The nameplate follows the data, not the wall clock. This answers the "what about an evening visit?" objection.

Every screen is a page of this paper:

| Screen | Page of the paper | What makes it that page |
|---|---|---|
| `home.html` | **1면** (front page) | Masthead with ears and double rule; 속보 band; wire ticker; front index of changes; lead story with the timetable as its "photo"; 마감 시세 box; 알립니다 corrections box; stories below the fold; 윤전실 press-room section; colophon |
| `calendar.html` | **편성표** (the week's listings page) | Days as ruled columns with Song Myung day heads; classes as listing boxes; cancellation as hatch + strike + ink stamp; unconfirmed date candidates as **제보 (unconfirmed tips)** in a dashed box; selected event shows its 원문 clipping |
| `course.html` | **과목 면** (a section page, e.g. "경제학 기초 면") | Section nameplate; tabs as the section index; lecture review as **현장 기록** (a film strip of key-segment frames with sprockets and a timecode ruler with ★ marks); transcript as **속기록** (verbatim, serif, mono timecodes); notices as stories with clippings; processing as a **제작 공정** strip with library belts |
| `study.html` | **별책부록** (a supplement printed on different paper) | The one place the newsprint gives way: it is printed on the **dale-ui stock** the study-page-builder skill mandates (cool white, slate ink, violet brand, Pretendard, 200/660/300). A thin newspaper strip frames it as an insert ("별책부록 · 경제학 기초 8주차"). This keeps the source skill binding (DESIGN §8) and makes the switch of stock part of the story. |
| `settings.html` | **판권** (the imprint box: what makes this paper) | **취재 출입증**: school account and sessions. **취재망**: the agent's tool access map (LMS, Canvas, u-Saint, model providers), with access state, never values. **용지·잉크**: usage against the daily cap. **편집 원칙**: automation rules as rule rows, with attendance as the quiet last rule. **편집국 일지**: the action gateway log. The first run is **창간 준비호** (the founding issue). |
| `index.html` | **이 신문이 만들어지는 과정** | The demo path drawn on the library's dotted flow canvas, with page thumbnails |

Metaphor rule: **the metaphor lives in the furniture (layout, section names, rules, stamps). Actions and states speak plain Korean.**
- A button says "직접 로그인 이어받기", never "출입증 재발급".
- A state says "인증 대기", never "탑승 대기".

## 2. Voices and type

The v1 rule of three voices survives. Newspaper typography makes it stronger.

| Voice | Face | Where |
|---|---|---|
| 지면 가구 (the paper's own furniture) | **Song Myung** | Nameplate, section heads, day heads, stamps, index numerals. Never content. |
| 견출 (headlines the agent writes) | **Pretendard 800–900**, tracking about −0.03em | Story headlines, lead headline, 속보 headline. Headlines are derived: the agent wrote them. |
| 원문 (what the LMS or professor actually said) | **Noto Serif KR** 400/600 on clipping stock, with a 원문 tab and a byline (source · time · rev) | Notice clippings, transcript (속기록), quoted utterances. Highlighter marks the decisive phrase the agent's judgment rests on. |
| 에이전트 본문 (the agent's sentences and UI) | **Pretendard** 400–600 | Summaries, explanations, controls |
| 기계 (machine facts) | **JetBrains Mono**, tabular | Times, timecodes, counts, run ids, fault codes, hashes |

- At most five families. Instrument Serif is dropped: judges read the Latin "D" in finance style.
- Big numerals use Pretendard 800 or Song Myung, whichever reads better at the size. Choose once and use it everywhere.
- Minimum Korean size is **12px**, enforced by test. Body leading ≥ 1.6; reading leading 1.75; `word-break: keep-all` everywhere.
- Hierarchy rule (the judges' main craft note): **the 속보 headline is the largest action text on the page.** The lead story headline may be bigger in display size only when there is no 속보. When 속보 exists, the lead headline steps down to about 48px.

## 3. Color

The palette is newsprint plus one live color. Hex values come from the awesome-design-md files named, adjusted only for contrast. Each value's reason is written next to it in `tokens.css`.

| Token role | Value | Source |
|---|---|---|
| Paper (page) | `#f5f0e8` | claude `surface-soft` |
| Clipping stock (원문) | `#faf9f5` | claude `canvas` |
| Screen tint (agent-written boxes) | `#efe9de` | claude `surface-card` |
| Ink / body / muted | `#141413` / `#3d3d3a` / about `#5f5d57` | claude `ink` / `body`; muted darkened toward aljazeera slate `#595959` for ≥ 5:1 |
| Hairline | about `#d6cfc2` | aljazeera hairline `#d8d8d8`, warmed for newsprint |
| **Live red: needs you, and nothing else** | `#c31833` | aljazeera live-red: "The color of 'happening now' and nothing else." |
| Failed (gold) | `#dba200` fill, `#7a5200` text | aljazeera gold |
| Collected (quiet green) | `#006642` | nerdwallet `primary-deep` |
| Video-sourced | `#3860be` | theverge Deep Link Blue |
| Press room (윤전실) | warm black `#181715` with an elevation ladder, hairline about `#2a2826`, text `#faf9f5` / `#a09d96` | claude `surface-dark` / `on-dark` / `on-dark-soft`; ladder discipline from linear.app (`surface-1…4`, hairline steps) |
| Highlighter | `--mk-core` yellow | study-page marker "core sentence"; the same meaning in the paper |

Rules:
- **Live red appears only for needs-you:** awaiting-auth, takeover, budget wait. If it appears anywhere else, that is a bug.
- **Failed** is gold, with a ✕ glyph and a word.
- **Overdue** is hollow-outline numerals plus a 미제출 stamp, in ink.
- **Cancellation has no hue:** hatch, strikethrough and an ink stamp.
- **Video** is blue with a ▶ glyph, a timecode and a film frame.
- **Collected** is the quietest state: a thin green ○✓ and +n.
- Corners are 0 (wired `rounded.none`); badges are 2px. Buttons are square, padding 12px 20px (wired). No shadows except overlays.
- **야간판** (dark theme): warm-black paper and cream ink, and live red stays live red. It must be token-complete; QA two pages.

## 4. Grid and furniture

- A 12-column page with 40px side gutters on desktop.
- 1px ink column rules between story columns. A double rule (3px + 1px) under the masthead.
- Section heads use the aljazeera eyebrow lockup (an 8px bar plus a Song Myung label).
- The masthead consists of:
  - the nameplate between two ears (left: today's classes; right: the edition's completeness);
  - a dateline with folio (1면), date and run id.
- The 속보 band is full-bleed and sits under the masthead. It is a **ticket**:
  - a perforated stub on the left holds the machine facts in mono (`07:30:41 세션 만료 · 자동 로그인 1회 · 응답 없음 · reauth_required`);
  - the human ask and the button are on the right;
  - the elapsed wait is drawn as a hatched bar ending in "2:11 대기";
  - the consequence is stated: "로그인을 이어받아야 15:00 수업 공지를 확인할 수 있어요".
  - On mobile it collapses to a sticky slim red bar while scrolling.
- The wire ticker has one cell per course. The awaiting-auth cell must outweigh the failed cell; the judges caught an inversion in the trial direction.
- The colophon is dark, with a real imprint: what this edition contains, how to read the voices, and promises ("제출은 늘 직접 해요"). **No sand dunes.**

## 5. Library assets that must be visibly used

Port these, and name them in comments. The trial direction used 15 shallow classes; v2 must go deeper.

| Asset | Where |
|---|---|
| `css/base.css` `h1.hero-title`, `.kicker`; `components.css` `.typo` | Nameplate, kickers, quiet section heads |
| `components.css` clip-path reveal (`.reveal-wrap`, `@keyframes clip-reveal`) | The lead "photo" (timetable) opens on load |
| `components.css` `.week` / `.event` / `.now-line`; `react/CourseSchedule.tsx` | Lead-photo timetable; 편성표 week |
| `components.css` `.gantt` / `.bar` / `.today`; `react/CourseGantt.tsx` | 윤전실 lanes: one lane per course, stage segments, now line, stall belt |
| `components.css` `.agent-card` / `.status` / `.sub-col`; `react/AgentFleet.tsx` ("Needs you") | 윤전실 press cards; the stalled press says "사람 필요" |
| `components.css` `.pipeline` / `.belt` | 윤전실 stage connectors; course 제작 공정 strip |
| `components.css` `.think` / `.orb` | A running press; "인쇄 중" |
| `components.css` `.ci-chip` / `.ci-dots` | Wire ticker head tally |
| `components.css` `.board` / `.kpi` / `.bars` | 윤전실 header numbers (stories filed, presses, wait) |
| `components.css` `.library` (`.rail`, `.tree`, `.folder`, `.file-table`) | 과목 면 자료실 tab |
| `components.css` `.tool-map`; `react/ToolAccessMap.tsx` | 판권 → 취재망 |
| `components.css` `.rules` / `.rule` / `.token` / `.andor`; `react/RuleBuilder.tsx` | 판권 → 편집 원칙 |
| `components.css` `.field` + `:user-invalid` + `[popover]` (Modern Web Guidance) | 창간 준비호 connect form |
| `components.css` `.hold-btn`; `js/demo.js` | Credential deletion only (irreversible) |
| `components.css` `.flow` / `.node` / `.vbar` | `index.html` production flow |
| `components.css` `.footer-editorial` / `.footer-cols` / `.footer-meta` / `.logo-row` | Colophon and 취재원 credits, without dunes |
| `components.css` `.course-card` / `.progress`; `.metric .val` | 별책부록 list and progress; 마감 시세 numerals |
| `references/timing-easing-tables.md` | All motion |

## 6. Motion

- On load, the lead photo opens with the clip reveal: 900ms, ease-enter.
- The 속보 live dot pulses in the ambient band.
- Press belts run, and the running orb breathes.
- Optionally, wire cells split-flap in with a 40ms stagger.
- `prefers-reduced-motion` turns all of it off.
- No scroll-linked motion. Study pages forbid it.

## 7. Grafts from the losing directions (judge-sourced)

| From | Graft |
|---|---|
| 관제실 | Waiting drawn as elapsed time: a hatched stall bar to the now line, "2:11 대기". The press-room lanes with labeled stages (로그인 › 목록 › 본문 › 요약), never hue-only. |
| 두 개의 방 | The perforated hand-off ticket: machine facts on the stub, the human ask on the body. Superscript footnotes ¹–⁵ on every sentence of the editor's note, linked to the index items. |
| 책상 | A real ink texture on the 휴강 stamp (rough edge, slight misregistration). Highlighter on the decisive phrase in originals ("휴강합니다", "다음 주 금요일"). |
| 전광판 | The consequence sentence for 속보. Hollow-outline numerals for overdue (D+5). A segmented countdown bar under each D-n. Zero Korean under 12px. "이 과목의 새 항목은 0이 아니라 모름이에요" for the failed course. |

## 8. Prohibitions

- No sand dunes or other landscape decoration.
- No emoji.
- No gradients except hatch and highlighter.
- No glow and no purple.
- No decorative English micro-labels. Real terms such as run ids and fault codes are fine.
- No airline or stage-jargon on actions.
- No identical card grids.
- No hover-only information.
- Five font families at most.

## 9. Test contract

`ui-library/product/tests/*.mjs` is the contract. Everything currently checked keeps passing:
- per-state visibility with no leaks
- links resolve
- tabs are paired with panels
- every feed item and notice has a source line
- no credential-shaped string in source or DOM
- no page or console errors
- no horizontal scroll at 390px in any state
- the demo-path clicks, with the same IDs and labels

v2 adds:
- No Hangul text node under 12px computed size, desktop and mobile.
- Every course-status element (`[data-course-s]`) carries a text label. The selector is generalized from `.side .crs`.
- No live-red pixel role outside needs-you, checked at token level: the `--live` token is referenced only by the needs-you components.
