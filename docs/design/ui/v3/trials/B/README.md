---
x-lms-scope: inventory-only
---
# v3 시안 B — 스튜디오 (dark studio)

> v3 방향 탐색 시안입니다. 제품 화면(`ui-library/product/`)이 아니라, 우승 시안을 고르기 위한 인터랙티브 프로토타입입니다. 데이터는 전부 합성입니다.

## 콘셉트

밤에 공부하는 20대를 위한 다크 스튜디오. 흑연 단계 표면에 1px 헤어라인을 긋고, 표정은 무게가 아니라 절제에서 나온다. 와이드 라이트 Y이드스트릿 히어로와 Monoplex 헤어라인 숫자를 쓴다.
라임 하나만 쓴다. 이 색은 에이전트와 화면에서 단 하나 불 켜진 숫자(D-1)만 입는다. 주황은 '지금 필요해요'의 왼쪽 선과 칩에만 쓴다.
아침에는 에이전트가 본문을 읽고 찾은 휴강부터 연다. 원문 줄과 ▶타임코드가 함께 보이고, 그다음 보드와 노트로 이어진다. 화이트보드와 노트 사이를 에이전트가 오가며 제안만 놓고, 확정은 학생이 한다.
손맛은 모션에 둔다. 찢은 테이프 띠지, 이름표 달린 에이전트 커서, 자석처럼 붙는 슬롯, 꾹 눌러 확정, 원형으로 번지는 테마 전환. 에이전트 모션은 800ms를 넘지 않고, 입력을 막지 않는다.

**타입 디렉터 콘셉트:** Deliberately challenges the light-canvas hypothesis, with a reason: the persona 서윤 (dark mode, shortcuts, 29CM taste) and late-night study sessions want a dark-first workspace. The surfaces are a graphite ladder with 1px hairlines, and the quietness is Linear/Raycast-grade. A wide, light Y이드스트릿 hero carries the attitude by restraint rather than weight. Asta Sans runs the interface, Monoplex KR supplies hairline-thin numerals and mono digits, and a single signal yellow is worn by the agent and the one lit object on screen.

## 서체 (눈누, 웹·임베딩 허용 확인)

- 디스플레이: Y이드스트릿체 L/B — https://noonnu.cc/font_page/771 — 300 is used for the hero (44px) only. 700 is used at 15px with +0.04em tracking for board names and the LMS-BOT wordmark (15px, +0.06em). It sets about 1.25× wider than a normal sans, so it is never used for running copy.
- UI: 아스타산스 Variable (Asta Sans) — https://noonnu.cc/font_page/1595 — All interface text at 12–28px. It has an engineered, slightly squared tone that is fresher than Pretendard (35K views versus 5.27M), with tabular digits and a clear 1/I/l split.
- 숫자: 모노플렉스 KR (Monoplex KR) — https://noonnu.cc/font_page/973 — Big numerals use weight 200 at 128px with -0.07em tracking (a thin, expensive dashboard number). Source lines (원문 · LMS 공지 · 12/01 09:00 · rev 2), run 7f3a, timestamps in the top bar and next-class chip, and the agent name tag all go through the StudioMono split.
- 액센트: Sticky notes use Kcalli가을기록고딕 (#1987, https://noonnu.cc/font_page/1987): @font-face { font-family: 'KcalliAutumnGothic'; src: url('https://cdn.jsdelivr.net/gh/Project-Noonnu/2610102356@kcalli/kcalli/KcalliAutumnGothic.woff2') format('woff2'); font-weight: 400; font-display: swap; }, at 19px/1.36 on a pale mint sticky (#cdebd9). It is a neat monoline memo hand, 324 KB with all 11,172 syllables, so it is safe for user-typed stickies. It is the only handwriting in the system and appears nowhere else.

**스케일:** hero Yidstreet 300 44px/1.12 ls -0.015em (phone 28px/1.15) · section Yidstreet 700 15/1.20 ls +0.04em · numeral-xl Monoplex 200 128/0.90 ls -0.07em · page title Asta 700 28/1.22 ls -0.022em · card title 600 16/1.38 ls -0.01em · body 400 15/1.62 ls -0.005em (small 14/1.55) · UI 500 14/1.20 ls -0.005em (active nav 600) · label 500 13/1.35 ls -0.002em · caption 400 12/1.40 ls +0.005em · source/mono StudioMono+Asta 400 12/1.50 ls -0.01em · tag Asta 650 12/1 ls +0.01em · sticky Kcalli 400 19/1.36 · inline numerals StudioMono 500 ls -0.01em. These values were read back with getComputedStyle on b.html. The needs-you card measured 150px.

## 직접 열어 보기

```bash
cd docs/design/ui/v3/trials/B && python3 -m http.server 8000
```

브라우저에서 `http://localhost:8000/index.html`. 웹폰트는 jsDelivr에서 받습니다.

SERVE: cd /tmp/claude-0/-home-user-LMS-BOT/2936843b-4442-5ae0-a981-97d7baafa2df/scratchpad/v3/trial-B && python3 -m http.server 8802 --bind 127.0.0.1, then open http://127.0.0.1:8802/index.html. The page uses no build step and no external JS. Fonts load from cdn.jsdelivr.net (noonnu).

PARAMETERS (combinable):
- ?reset=1 clears every lmsb:* localStorage key.
- ?drop=0 skips the opening morning-drop animation.
- ?state=auth|resumed|done|empty
- ?theme=light
- ?motion=reduced
- ?view=board|notes|calendar|courses. Hash routes do the same: #board, #notes, #notes/study, #calendar, #calendar/plan, #courses, #courses/econ.

VIEWS:
- 오늘: index.html?reset=1. The M1 morning drop plays, then the hero reads 새로 온 5건, 휴강 1. The first inbox row is the 휴강 found in the notice body (torn-tape 휴강 label plus its 원문 line). The second row is the 영상에서만 notice with a ▶ 22:10 timecode.
- 보드: http://127.0.0.1:8802/index.html?drop=0&reset=1#board
- 노트: #notes. The 복습 page is at #notes/study.
- 캘린더: #calendar (week planner). The plan Gantt is at #calendar/plan.
- 과목: #courses, and #courses/econ for the course hub.
- Phone: open any of these URLs at 390×844. Use the bottom tab bar.

STATES:
- ?state=auth: the 텍스트 분석 chip re-sorts with a keyed FLIP and shows the 인증 대기 outline. The needs card reads 학교 로그인을 이어받아 주세요.
- ?state=resumed: the run has resumed after the hand-off.
- ?state=done: everything collected.
- ?state=empty: no new items.

SIGNATURE MOTIONS AND CLICKS:
- M1 morning drop: load ?reset=1, or run LMSB.play.drop() in the console.
- Connector (critique #4): on 오늘, hover any chip in the 과목별 수집 strip. A line draws to that course's inbox row. If the row is off-screen, the line follows the left gutter to a ↓ n건 pill.
- Needs collapse: click the ^ at the top right of the needs card (view-transition collapse to 48px). Click it again to expand.
- M6 takeover: click 로그인 이어받기. A sheet opens; credential values are never shown. Click its done button. The wait ticker stops, the chip morphs from 인증 대기 to 수집됨, and new rows drop into the inbox. Console: LMSB.play.takeover() then LMSB.play.takeoverDone().
- Agent Fleet: on 오늘, press F or click 펼치기. The strip FLIPs into the fleet tree and the wires draw. Scrub the 수집 기록 run Gantt; hovering a bar shows the stages before and after it.
- Inbox keys:
  - J/K move between rows; X selects a row.
  - B sends the row to 보드 and N sends it to 노트 (fly-to-nav).
  - E opens the 원문 line.
  - ⌫ marks the row as seen. An undo toast appears; ⌘Z also undoes.
  - On touch, swipe the row instead.
- M8 check-off: tick a 마감 todo in the right rail. Particles appear, plus an undo toast.
- M2 tray drop: on #board, drag a 수집함 card onto the canvas. Magnetic slots pull it in. Dragged cards tilt and lift, and snap to an 8px grid.
- Board tools: V select, H pan, S sticky, T text, A wire, F frame.
- M3 agent tidy: click 정리 맡기기 or press ⌘↵. A named agent cursor moves the cards, draws the wires and drops a ghost sticky. The review bar offers 모두 수락 (↵), 하나씩, or 거절 (Esc); ⌘Z undoes.
- M7 ⌘K: press ⌘K or /, or click 찾기·실행 in the sidebar. Type 퀴즈, press ↓ to reach the agent row, and its run preview chip appears. Press ↵: the thinking pill runs, then the view switches to 보드 with 3 proposed cards.
- M9 notes AI: on #notes, type / in an empty block to open the slash menu, or press Space on an empty line to start an AI block. The answer streams in as a proposal; ↵ accepts and Esc rejects. Hovering 근거 highlights the source blocks.
- Hold to confirm: on #notes/study, press and hold 꾹 눌러 확정 for 900ms. The hold is bound to 초안 a3f9 only; confirming removes it from the needs list.
- Calendar:
  - On #calendar, drag the 날짜 후보 · 쪽지시험 card onto Thu 12/4 (drop column lights, spring snap), or click 12/4로 확정.
  - Click an event to open its popover.
  - On #calendar/plan, drag bars (half-day snap) or use ←→ on a focused bar. Hover shows the stages before and after. Pushing past a deadline draws a red dashed link with 마감 뒤로 밀림.
- Course: on #courses/econ, click the ★ markers or scrub the player. The transcript stays in sync. Use 보드에 / 노트에 on the segment cards.
- M10 theme: click the sun icon at the top right for a circle reveal into light mode, or use ⌘K → 테마 바꾸기.
- Agent panel: ⌘J or the panel icon. It holds the needs queue, the fleet, the tool-map, the rules and the meter.
- G-chords: G then T/B/N/C/K jumps to a view.
- Reduced motion: use ?motion=reduced, the OS setting, or ⌘K → 모션 줄이기. The motions become opacity-only or instant.
- Console API: LMSB.go(view), LMSB.play.{drop,handoff,takeover,takeoverDone,fleet,cmdk,theme,timer,needsCollapse,conn}, LMSB.board.{tidy,dropQuizCards,state,reset}, LMSB.notes.runAI(), LMSB.toggleFleet(), LMSB.openCmd().

TESTS (need the server running):
- node tools/smoke.cjs: every interaction, 0 errors.
- node tools/persist.cjs: board, inbox and notes survive a reload.
- node tools/stylecheck.cjs: catches an unstyled page.
- node tools/shoot.cjs tools/final.json: screenshots plus metrics.
- node tools/film.cjs tools/scenarios.json <name>: filmstrips.
- node tools/perf.cjs: frame gaps.

## 스크린샷

### `01-today-1440.png`

![01-today-1440.png](shots/01-today-1440.png)

### `02-today-1440-full.png`

![02-today-1440-full.png](shots/02-today-1440-full.png)

### `03-auth-1440.png`

![03-auth-1440.png](shots/03-auth-1440.png)

### `04-board-1440.png`

![04-board-1440.png](shots/04-board-1440.png)

### `05-board-agent-1440.png`

![05-board-agent-1440.png](shots/05-board-agent-1440.png)

### `06-notes-1440.png`

![06-notes-1440.png](shots/06-notes-1440.png)

### `07-study-1440.png`

![07-study-1440.png](shots/07-study-1440.png)

### `08-calendar-1440.png`

![08-calendar-1440.png](shots/08-calendar-1440.png)

### `09-plan-1440.png`

![09-plan-1440.png](shots/09-plan-1440.png)

### `10-courses-1440.png`

![10-courses-1440.png](shots/10-courses-1440.png)

### `11-fleet-1440.png`

![11-fleet-1440.png](shots/11-fleet-1440.png)

### `12-panel-1440.png`

![12-panel-1440.png](shots/12-panel-1440.png)

### `13-cmdk-1440.png`

![13-cmdk-1440.png](shots/13-cmdk-1440.png)

### `14-takeover-1440.png`

![14-takeover-1440.png](shots/14-takeover-1440.png)

### `15-today-light-1440.png`

![15-today-light-1440.png](shots/15-today-light-1440.png)

### `16-board-light-1440.png`

![16-board-light-1440.png](shots/16-board-light-1440.png)

### `20-today-390.png`

![20-today-390.png](shots/20-today-390.png)

### `21-notes-390.png`

![21-notes-390.png](shots/21-notes-390.png)

### `22-board-390.png`

![22-board-390.png](shots/22-board-390.png)

### `23-today-390-collapsed.png`

![23-today-390-collapsed.png](shots/23-today-390-collapsed.png)

### `24-calendar-390.png`

![24-calendar-390.png](shots/24-calendar-390.png)

### `25-courses-390.png`

![25-courses-390.png](shots/25-courses-390.png)

## 모션 필름스트립

프레임을 일정 간격으로 찍어 이어 붙인 것입니다. 왼쪽에서 오른쪽(또는 위에서 아래)으로 시간이 흐릅니다.

### `m1-drop.png`

![m1-drop.png](film/m1-drop.png)

### `m2-drag.png`

![m2-drag.png](film/m2-drag.png)

### `m3-agent.png`

![m3-agent.png](film/m3-agent.png)

### `m3-agent-reduced.png`

![m3-agent-reduced.png](film/m3-agent-reduced.png)

### `m6-takeover.png`

![m6-takeover.png](film/m6-takeover.png)

### `m6-auth-entrance.png`

![m6-auth-entrance.png](film/m6-auth-entrance.png)

### `m7-cmdk.png`

![m7-cmdk.png](film/m7-cmdk.png)

### `m8-hold.png`

![m8-hold.png](film/m8-hold.png)

### `m9-ai.png`

![m9-ai.png](film/m9-ai.png)

### `m10-theme.png`

![m10-theme.png](film/m10-theme.png)

### `v1-conn.png`

![v1-conn.png](film/v1-conn.png)

### `v2-gantt.png`

![v2-gantt.png](film/v2-gantt.png)

### `fleet.png`

![fleet.png](film/fleet.png)

### `cand.png`

![cand.png](film/cand.png)

## UI 라이브러리 에셋 사용 (제작자 신고, 심사에서 코드와 대조)

| 에셋 | 출처 | 사용 방식 |
|---|---|---|
| css/tokens.css | `/home/user/LMS-BOT/ui-library/css/tokens.css (sha1 6ef2d1e1)` | Loaded byte-identical from trial-B/vendor/ui-library/css/tokens.css. The studio palette in trial-B/css/tokens.css re-points the library's own variables (--surface, --ink, --accent, --cta, --line…) instead of inventing new names, so library classes render in graphite and lime. |
| css/components.css | `/home/user/LMS-BOT/ui-library/css/components.css (sha1 7946e308)` | Loaded byte-identical from trial-B/vendor/ui-library/css/components.css. Its classes are used directly, as listed below. Classes that collided were renamed on my side (.hero→.t-hero, .today→.md.is-today) rather than editing the library file. |
| .hold-btn / .fill + hold logic | `components.css:17-25; js/demo.js:83-101` | Hold-to-confirm on the 복습 page (900ms, bound to 초안 a3f9 only), re-skinned as a white plate with a darker fill sweep (views.css:321, notes.js:306-318). |
| .nav-item | `components.css:166-174` | Sidebar navigation, re-tuned with a sliding indicator and a weight morph (app.css:179). |
| .chip[aria-pressed] | `components.css:173` | Course filter chips in the calendar side column. |
| .week / .col / .event / .now-line | `components.css:174-199; react/CourseSchedule.tsx shapes` | The calendar week planner: 휴강 hatched, the 인증 대기 outline, my own events, a candidate ghost on Friday, and a 09:41 now line (calendar.js:2). |
| .progress | `components.css:199-202` | Study-page reading progress and course-card meters. |
| .tree | `components.css:220-225` | The notes page tree; it is hidden in study mode. |
| .ci-chip / .ci-dots / .composer / .send | `components.css:259-278` | The agent panel composer, and the ⌘K run-preview chip (건드리는 것 · 예상 US$ · 근거). |
| .think / .orb | `components.css:285-294` | Thinking pill in motion.js:141, used by ⌘K agent rows, notes AI blocks and the board agent (app.css:127). |
| .gantt / .gantt-grid / .bar / .pct + CourseGantt types | `components.css:297-310; react/CourseGantt.tsx:3-10` | The plan Gantt at #calendar/plan: draggable bars, half-day snap, dependency links, milestones. Also the run Gantt in the 오늘 fleet room and the course hub, where the scrub line replays worker states. |
| .fleet-bar / .agent-card / .status / .sub-col + AgentFleet types | `components.css:315-328; react/AgentFleet.tsx:1-8` | Agent Fleet room on 오늘 (press F): a lead card with sub-agent columns and wires. .status done/wait/fail is the single status component on the strip, the course cards and the fleet. |
| .tool-map / .tool / .center-agent | `components.css:331-343` | Agent panel connection map. The settings (연결) surface lives here. |
| .tabs | `components.css:344` | Course hub tabs. |
| .rules / .rule / .token / .andor | `components.css (rules block)` | Agent panel automation rules (when / and-or tokens). |
| .pipeline / .pipe-card / .belt | `components.css:375-390` | The course hub pipeline belt (영상 확보 → 음성 → 전사 6/6), animated while live; the animation stops under reduced motion (courses.js:2). |
| [popover] | `components.css popover rules` | Calendar event popover using the native Popover API. |
| js/demo.js | `/home/user/LMS-BOT/ui-library/js/demo.js:13-207 (sha1 96920a0c, vendored byte-identical)` | The theme toggle, Gantt drag and hold logic were ported into app.js, calendar.js and notes.js. demo.js itself is vendored but not executed. |
| references/timing-easing-tables.md | `/home/user/LMS-BOT/ui-library/references/timing-easing-tables.md:25 and :39` | The distance scale (50px=0.8x … full=1.8-2.0x) drives the AgentCursor duration (capped at 800ms). 'Drag start <50ms' sets the tilt/lift response. |
| v3 MOTION.md (M1–M10) | `/tmp/claude-0/-home-user-LMS-BOT/2936843b-4442-5ae0-a981-97d7baafa2df/scratchpad/v3/motion/MOTION.md` | Durations, linear() springs (--spring-settle, --spring-snap, --spring-success) and the reduced-motion fallbacks in css/tokens.css and js/motion.js. |

## 브랜드 근거 (awesome-design-md)

- **Raycast** (`/home/user/LMS-BOT/ui-library/awesome-design-md/design-md/raycast/DESIGN.md:4`): "treats the marketing page like an extended product screenshot — pure-near-black background, command-palette mockups as the hero" → A graphite ladder (#08090b canvas, #0e0f12 panel, #15161a card) with 1px hairlines, and ⌘K as a first-class surface with a run preview. Each screen has a single white-plate primary CTA (로그인 이어받기).
- **Raycast** (`/home/user/LMS-BOT/ui-library/awesome-design-md/design-md/raycast/DESIGN.md:384`): "the small key-glyph background uses a subtle linear-gradient from `{colors.key-bg-start}` (`#121212`) to `{colors.key-bg-end}` (`#0d0d0d`)" → kbd keycaps in the inbox verb hints (J K X B N E ⌫), the ⌘K rows, the toolbar tool letters and the 펼치기 F button.
- **Linear** (`/home/user/LMS-BOT/ui-library/awesome-design-md/design-md/linear.app/DESIGN.md:4`): "the signature Linear lavender-blue (#5e6ad2) used as the single chromatic accent" → One lime (#d4ff3f) accent, worn only by the agent (status dot, cursor, AI가 배치함 tags, 정리 맡기기) and by the single lit D-1 numeral. In light theme the lime is a fill with black text.
- **Linear** (`/home/user/LMS-BOT/ui-library/awesome-design-md/design-md/linear.app/DESIGN.md:496`): "Don't introduce a second chromatic accent (orange, pink, green for marketing)." → The alert orange is confined to the needs card's left rule, the 지금 필요해요 chip and the 인증 대기 outline. Pipe segments and receipt dots that had leaked it were changed to outlines.
- **Linear** (`/home/user/LMS-BOT/ui-library/awesome-design-md/design-md/linear.app/DESIGN.md:497`): "Don't add atmospheric gradients or spotlight cards." → Flat graphite surfaces only: no glow orbs or purple gradients. The thinking orb was restyled as a flat lime dot, and depth comes from the surface ladder and hairlines.
- **Miro** (`/home/user/LMS-BOT/ui-library/awesome-design-md/design-md/miro/DESIGN.md:4`): "broken open by colorful pastel feature tints (rose, teal, coral, orange, mint)" → Pastel tints (mint, peach, lilac, sky) appear only on board stickies, in KcalliAutumnGothic handwriting with a slight tilt. Pastels never appear on UI chrome. No brand name or trade dress is used anywhere in the UI.

## 반복 개선 기록

- R1, first full shoot at 1440 (looked at all views). Library class collisions: the library .hero made a 640px beige block (renamed .t-hero), my .slash boxed the fraction slash (renamed .fr-sl), and .today hit the mini-month cell (renamed .md.is-today). The board was empty because app.js booted before board.js registered; boot now waits for DOMContentLoaded. The #courses hash scrolled to id=courses; renamed to crsRoot.
- R2, board and fleet. The board fit was computed during the rail-mode transition (58% zoom, cards collapsed); fixed with a ResizeObserver refit and a zoom cap of 1. Wire labels were one character wide; fixed with width:max-content. The agent arrow crossed a card; fixed with route:'top' and side labels on vertical wires. Fleet wires were drawn from mid-FLIP rects; they are now computed from offsets.
- R3, calendar, notes and panel. The plan Gantt showed false broken links and unreadable labels; fixed through the data, COLW 48, half-day snap, a milestone 'at' time, .short/.nopct and a ghost label pill. The study page was too narrow; the tree is now hidden in study mode. The page with the panel open was cramped; added panel-open rules and set the composer to flex:none.
- R4, phone 390 and the external critique. The tab bar was hidden by cascade order; fixed with a min-width media query. The board viewport was 0 wide; fixed with a single-column grid and zoom 0.62. Strip chip names were truncated; moved to a 3-row chip grid. Row actions reserved width; they are now an overlay. Alert orange leaked into pipe segments and receipt dots; both are now outlines. Calendar text overflowed and some Hangul was 11px; fixed with nowrap and a 12px floor. The needs title read '확인하고 저장'; added a head field. The connector to a hidden row crossed row text; it now runs along the gutter to a '↓ n건' pill.
- R5, states, theme and checks. Under ?state=auth the chip stayed unsorted; added a keyed FLIP re-sort. The needs card greyed out during the theme view transition; its VT name is now set only during the collapse. The stylecheck flagged Times on ε; 'Cambria Math' now comes first. The sticky tool lost focus when the click landed on an existing sticky; fixed with preventDefault (smoke2: n0=4 → n1=5, active element st-text).
- R6, this pass (every image re-viewed). The m7-cmdk filmstrip had run the note row; added ArrowDown, and it now shows run preview → thinking pill → 3 proposed cards plus the review bar. The cand filmstrip ended before the snap; extended to 18 frames, showing the snap and the toast. The default sticky s1 covered the clip card's 원문 line; moved y 312→348. The AI가 배치함 tag collided with a wire label; moved the tag to the left. On phone, the course hub header squeezed the title into a one-word column; the header now stacks (shot 25). The phone slide formula sat under the controls; content is now top-aligned above the control bar. Re-shot all 22 screenshots: 0 console errors, 0 font errors, 9/9 FontFaces, needs card 112/120/48px, no horizontal overflow, 0 Hangul under 12px. smoke.cjs, smoke2.cjs, persist.cjs and stylecheck all pass ('styled').

## 알려진 빈틈

- Frame pacing. Measured with tools/perf.cjs in headless Chromium (software rendering, 1440×900, DSF 1), on the files as of 11:47, before the final layout-only sticky-position and tag-side edits. Average frame gap: drop 17.2ms (4/87 frames over 25ms), fleet 16.7ms (0/54), takeover 16.7ms (0/288). The board agent tidy averaged 19.3ms with a max of 83ms (41/321 frames over 25ms), and the theme circle reveal averaged 22.2ms (11/36 over 25ms). Not measured on a GPU device.
- No showcase landing or index page; the entry is the app itself. D2 (cross-state contradictions) and D15 were not audited for every state combination.
- Course hub tabs (개요, 공지, 과제, 수집 기록) are visual only. Only the 강의 영상 tab has content.
- Calendar 월 (month) view is disabled; the week and plan views work.
- Settings (연결) is not a full view. It exists only as the agent panel's tool-map, rules and meter.
- The agent is simulated: scripted timings and synthetic data, no backend or real LMS.
- Font payload is about 2.5MB (Yidstreet 2 weights, Asta Sans variable, Monoplex 3 weights, Kcalli) from jsdelivr noonnu. The free-use licence terms for Yidstreet and Kcalli should be confirmed by the owner before shipping.
- The stylecheck (unstyled-page catcher) and the smoke/persist tests live in trial-B/tools and are not wired into the repo CI.
- The last phone-only fixes (≤760px course hub header, slide padding) were verified at 390. The 1440 courses shot was not retaken, because those rules apply only at ≤760px.
- Stitched filmstrip titles are ASCII only, because the PIL default font lacks Hangul. Hangul inside the frames renders correctly.
