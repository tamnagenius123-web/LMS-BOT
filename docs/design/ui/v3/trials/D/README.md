---
x-lms-scope: inventory-only
---
# v3 시안 D — 놀이터 (bright playful studio)

> v3 방향 탐색 시안입니다. 제품 화면(`ui-library/product/`)이 아니라, 우승 시안을 고르기 위한 인터랙티브 프로토타입입니다. 데이터는 전부 합성입니다.

## 콘셉트

「놀이터」는 밝은 스튜디오 캔버스 위에 라임 하나만 켜 둔 작업실이에요. 에이전트는 라임 눈동자를 가진 커서이고, 학생은 파란 커서예요.
아침마다 「오늘의 드롭」이 커튼을 열듯 열리고 DANC 축 숫자가 튀어요. 그 아래에는 조용한 첫 화면과 160px 이하의 '지금 필요해요' 띠만 둬요.
공지·영상은 본문을 읽고 판정해요. 휴강은 사선 테이프, 영상에서만 나온 말은 ▶타임코드로 보여 주고, 모든 판정에 원문 줄을 붙여요.
에이전트는 보드 위에 점선 고스트(Heejoy 300)로만 제안해요. 학생이 수락하면 실선과 굵은 손글씨가 되고, 과제는 초안까지만 쓰고 제출은 늘 'LMS에서 제출하기 ↗'로 넘겨요.
오래 머무는 이유는 쓸모와 손맛이에요. 스프링, 쥐었다 놓기, 체크 버스트 같은 손맛은 주되 연속 기록 압박이나 가짜 긴급함은 없어요.

**타입 디렉터 콘셉트:** The second system that follows the AD hypothesis closely: a clean dotted whiteboard canvas, course pastels on stickies and numeral blocks, and calm Pretendard for the work. One loud display face, 춤추는사람들 VF, does the shouting. It stands tall at rest (DANC 72) and bounces through its DANC axis like letters dancing to a beat at the moments that matter. Handwriting appears only on stickies, and its weight encodes authorship.

## 서체 (눈누, 웹·임베딩 허용 확인)

- 디스플레이: 춤추는사람들 VF (Dancing Peoples) — https://noonnu.cc/font_page/1974 — Hero (48px), board names (22px) and the big numerals. It reads fine down to about 15px at DANC 50, but D keeps it at 22px and above. DANC changes the advance width, so animate it only inside frozen glyph boxes (implemented: each glyph's width is fixed at its rest width).
- UI: 프리텐다드 Variable (Pretendard) — https://noonnu.cc/font_page/694 — All interface text at 12–30px. It is the best 13–16px renderer on noonnu. On its own it is generic, which is exactly why it suits the support role under a loud display face.
- 숫자: 춤추는사람들 VF at DANC 100 (tabular digits) — https://noonnu.cc/font_page/1974 — Tall, condensed jersey-style numerals on pastel blocks (lilac 2:11, mint 4/6, peach D-1). The digits are tabular, so odometers do not jitter. I tried 리아체 (#1510) here first and dropped it, because its open '4' read as 'Ч' in 4/6. Inline numerals use Pretendard 650 tabular.
- 액센트: Sticky handwriting uses 히조이 (#2003, https://noonnu.cc/font_page/2003), a cool felt pen rather than a diary-cute hand, and the only handwriting on noonnu with nine weights: @font-face { font-family: 'Heejoy'; src: url('https://cdn.jsdelivr.net/gh/Project-Noonnu/2611080015@heejoy-thin/heejoy-thin/HEEJOY-SemiBold.woff2') format('woff2'); font-weight: 600; font-display: swap; } and @font-face { font-family: 'Heejoy'; src: url('https://cdn.jsdelivr.net/gh/Project-Noonnu/2611080015@heejoy-thin/heejoy-thin/HEEJOY-Light.woff2') format('woff2'); font-weight: 300; font-display: swap; }. Weight carries authorship: the student's stickies are 600 at 22px/1.22, and agent-suggested (ghost) stickies are 300 until accepted. SemiBold is 2,331 KB, so lazy-load it on 보드 and keep it to two weights.

**스케일:** hero DancingPeoples VF DANC 72 48px/1.16 ls -0.012em (phone 30px/1.2) · section DP DANC 60 22/1.20 · numeral-xl DP DANC 100 124/1.36 ls -0.02em tabular · page title Pretendard 760 30/1.22 ls -0.028em · card title 680 16/1.38 ls -0.012em · body 420 15/1.62 ls -0.006em (small 14/1.55) · UI 560 14/1.20 ls -0.008em · label 520 13/1.35 ls -0.004em · caption 500 12/1.40 · source 520 12/1.45 ls +0.005em tabular · tag Pretendard 700 12/1 ls -0.002em · sticky Heejoy 600 22/1.22 ls -0.01em (agent ghost 300) · inline numerals Pretendard 650 tabular. These values were read back with getComputedStyle on d.html. The needs-you card measured 156px (closest to the 160 limit; do not raise the hero size).

## 직접 열어 보기

```bash
cd docs/design/ui/v3/trials/D && python3 -m http.server 8000
```

브라우저에서 `http://localhost:8000/index.html`. 웹폰트는 jsDelivr에서 받습니다.

Serve: cd trial-D && python3 -m http.server 8804 --bind 127.0.0.1, then open http://127.0.0.1:8804/index.html. The page has no framework and no external scripts; the only remote assets are the noonnu webfonts on jsdelivr. Views switch through ?view= or #hash and the browser back button works.

오늘
- ?view=today plays the 「오늘의 드롭」 morning drop (M1). Add &drop=0 to skip it; the 모닝 드롭 button replays it.
- ?view=today&state=auth opens the login-handover sheet. Click 로그인 끝났어요 → LMS, Canvas and 유세인트 are verified one by one → the sheet closes → the 텍스트 분석 chip morphs into 수집됨, its new items fly in and the hero count beats 5→7 (M6). &step=verify jumps straight to verification.
- Other states: &state=handoff | resumed | done.
- &fleet=1, or press F / the 펼치기 button, morphs the course chips into the dark agent room (fleet cards plus a pipeline gantt with a scrub slider).
- Hover or focus a course chip to draw a connector to its rows; click to filter.
- Row keys: J/K move, X select, B to board, N to note, E 원문 popover, C confirm, ⌫ seen. Clicking 보드에 or 노트에 makes the row fly to the sidebar.
- Ticking 내 할 일 gives a burst and an odometer count.
- At 390 the course strip scrolls sideways and rows swipe.

보드: ?view=board (&board=reset re-seeds, &board=empty shows the empty state)
- Drag a 수집함 card onto a frame (tilt, frame highlight, snap).
- Tools: V H S T A F. With S, click to drop a Heejoy sticky that writes itself on.
- Wheel or pinch to zoom, space or H to pan, double-click to edit, ⌘Z to undo.
- Click 정리 맡기 (or ⌘↵) to run the agent cursor (M3). It moves 2 cards along an arc, draws 2 dashed ghost links with 원문 labels and writes a ghost sticky at Heejoy 300. Your pointer makes it yield.
- The review bar offers 모두 수락 ↵ (dashed turns solid, 300 turns 600), 하나씩, or 거절 Esc.

노트: ?view=notes
- Type / for the slash menu.
- Space on an empty line starts an AI block that streams in, with 수락 or 거절.
- The inline ghost suggestion takes Tab to accept and Esc to reject.
- ⋮⋮ drag reorders blocks; hovering 근거 highlights the sources.
- Click the 8주차 복습 노트 page card to see it morph into the study note (M5).
- ?view=notes&note=study opens the study note: TOC, read checks, check questions, and 확인하고 저장. That button is hold-to-confirm: 900ms ring, rewinds if released early.

캘린더: ?view=calendar
- Week view with now-line; 휴강 is shown as a hatched, struck-through event with a tape label.
- Video-only events carry a ▶ timecode.
- The 쪽지시험 candidate is confirmed by dragging it onto Fri or next week, or with one click on 12/4 / 12/11.
- &cal=plan shows the dark plan gantt: drag a bar (the chain highlights, connectors break when a milestone slips, spring snap); arrow keys also move it.
- &cal=month shows the month view.

More views
- ?view=courses lists the courses; &course=econ opens the hub (player with ★ markers, synced transcript with a correction proposal, and an assignment draft whose only action is 'LMS에서 제출하기 ↗').
- ?view=settings: sessions, keys shown as 값 표시하지 않음, usage, tool-access map, rules, log.
- ?view=intro is the landing page (embedded live 오늘, three acts, 6-step demo path).

Global controls
- ⌘K or / opens the command bar; typing 퀴즈 shows a run preview with cost, and Enter makes the agent run on the board.
- ⌘J opens the agent panel.
- G then T/B/N/C/K jumps between views.
- [ toggles the rail.
- &theme=dark switches theme; the sun button does a circle reveal.
- &motion=reduced (or the OS setting) gives 120ms fades only.
- ?reset=1 clears localStorage.
- &bar=1 expands the demo bar; &bar=0 hides it.

Tools
- node tools/shot.cjs [name]
- node tools/film.cjs drop|handoff|resume|verify|agent|sticky|strip|plan|cmd|check|hold|beat|ai|page|theme|fleet [--reduced] [--dark], then python3 tools/stitch.py film/<name> 4 0.5
- node tools/check.cjs: the unstyled-page and invariant check plus a self-test. The latest run's output is in tools/check-output.txt.

## 스크린샷

### `today-1440.png`

![today-1440.png](shots/today-1440.png)

### `today-1440-full.png`

![today-1440-full.png](shots/today-1440-full.png)

### `today-auth-1440.png`

![today-auth-1440.png](shots/today-auth-1440.png)

### `today-fleet-1440.png`

![today-fleet-1440.png](shots/today-fleet-1440.png)

### `today-resumed-1440.png`

![today-resumed-1440.png](shots/today-resumed-1440.png)

### `today-done-1440.png`

![today-done-1440.png](shots/today-done-1440.png)

### `today-dark-1440.png`

![today-dark-1440.png](shots/today-dark-1440.png)

### `today-390.png`

![today-390.png](shots/today-390.png)

### `today-390-full.png`

![today-390-full.png](shots/today-390-full.png)

### `board-1440.png`

![board-1440.png](shots/board-1440.png)

### `board-agent-1440.png`

![board-agent-1440.png](shots/board-agent-1440.png)

### `board-dark-1440.png`

![board-dark-1440.png](shots/board-dark-1440.png)

### `board-390.png`

![board-390.png](shots/board-390.png)

### `notes-1440.png`

![notes-1440.png](shots/notes-1440.png)

### `notes-study-1440.png`

![notes-study-1440.png](shots/notes-study-1440.png)

### `notes-390.png`

![notes-390.png](shots/notes-390.png)

### `calendar-1440.png`

![calendar-1440.png](shots/calendar-1440.png)

### `calendar-plan-1440.png`

![calendar-plan-1440.png](shots/calendar-plan-1440.png)

### `calendar-390.png`

![calendar-390.png](shots/calendar-390.png)

### `courses-1440.png`

![courses-1440.png](shots/courses-1440.png)

### `course-hub-1440.png`

![course-hub-1440.png](shots/course-hub-1440.png)

### `settings-1440.png`

![settings-1440.png](shots/settings-1440.png)

### `intro-1440.png`

![intro-1440.png](shots/intro-1440.png)

### `intro-1440-full.png`

![intro-1440-full.png](shots/intro-1440-full.png)

### `cmd-1440.png`

![cmd-1440.png](shots/cmd-1440.png)

### `panel-1440.png`

![panel-1440.png](shots/panel-1440.png)

## 모션 필름스트립

프레임을 일정 간격으로 찍어 이어 붙인 것입니다. 왼쪽에서 오른쪽(또는 위에서 아래)으로 시간이 흐릅니다.

### `drop.png`

![drop.png](film/drop.png)

### `drop-reduced.png`

![drop-reduced.png](film/drop-reduced.png)

### `agent.png`

![agent.png](film/agent.png)

### `resume.png`

![resume.png](film/resume.png)

### `handoff.png`

![handoff.png](film/handoff.png)

### `verify.png`

![verify.png](film/verify.png)

### `sticky.png`

![sticky.png](film/sticky.png)

### `strip.png`

![strip.png](film/strip.png)

### `plan.png`

![plan.png](film/plan.png)

### `cmd.png`

![cmd.png](film/cmd.png)

### `check.png`

![check.png](film/check.png)

### `hold.png`

![hold.png](film/hold.png)

### `beat.png`

![beat.png](film/beat.png)

### `ai.png`

![ai.png](film/ai.png)

### `page.png`

![page.png](film/page.png)

### `theme.png`

![theme.png](film/theme.png)

### `fleet.png`

![fleet.png](film/fleet.png)

## UI 라이브러리 에셋 사용 (제작자 신고, 심사에서 코드와 대조)

| 에셋 | 출처 | 사용 방식 |
|---|---|---|
| ui-library/css/tokens.css | `/home/user/LMS-BOT/ui-library/css/tokens.css (sha1 6ef2d1e1, copied byte-identical to trial-D/lib/tokens.css)` | Loaded first; its variables are the fallback layer under trial D tokens in css/d.css. |
| ui-library/css/components.css | `/home/user/LMS-BOT/ui-library/css/components.css (sha1 7946e308, copied byte-identical to trial-D/lib/components.css)` | Loaded second; the class vocabulary is used as-is and restyled in css/d.css and css/views.css (list in the d.css header). |
| .btn / .chip / .status | `ui-library components.css` | .btn appears 62× (10px rectangles, press scale .97); .chip for course and source chips; .status is the single severity component (st-ok, st-fail, st-run, st-wait, st-auth, st-draft) on the course strip, fleet cards and panel. |
| .think + .orb (thinking loader) | `ui-library components.css` | Top-bar think pill with shimmer and elapsed timer while the agent works; the orb is restyled as the lime agent eye with an ink pupil that looks toward its target (brand mark, agent cursor, AI blocks). |
| .agent-card + AgentFleet status model | `/home/user/LMS-BOT/ui-library/react/AgentFleet.tsx` | Ported to vanilla in the 오늘 agent room: one parent card for the run, one per course, and sub-agents for transcription and notes. Status is collected / awaiting-auth / failed with retry. |
| .gantt / .bar / .today (gantt now-line) + CourseGantt drag | `/home/user/LMS-BOT/ui-library/react/CourseGantt.tsx` | Two gantts: the agent-room pipeline (scrubbable) and the calendar plan with draggable bars, 8px snap, chain highlight, milestone connectors that break when late, undo. |
| .week / .event / .now-line + CourseSchedule time→position | `/home/user/LMS-BOT/ui-library/react/CourseSchedule.tsx` | Calendar week grid places events with top = (h - 9) × 54px. Shows the now-line, hatched 휴강, ▶ video-only events and the ghost candidate; 오늘 has a mini timetable. |
| .tool-map / .tool / .center-agent + ToolAccessMap states | `/home/user/LMS-BOT/ui-library/react/ToolAccessMap.tsx` | Settings → 에이전트 권한 지도: read / suggest-only / never states with drawn wires. 과제 제출 is a locked, denied node. |
| .rules / .rule / .token / .andor + RuleBuilder when→then | `/home/user/LMS-BOT/ui-library/react/RuleBuilder.tsx` | Settings rules: when→then rows with token chips, AND/OR toggles and a token input that adds chips. |
| .ci-chip / .composer / .send + ChatTranscript | `/home/user/LMS-BOT/ui-library/react/ChatTranscript.tsx` | ⌘K run preview carries a ci-chip line (what is touched, cost, evidence range). The agent panel composer reuses .composer/.send with the 'agent never submits' placeholder; library .bar is reset inside it. |
| hold-to-confirm (.hold-btn) + gantt snap + reveal replay + token add | `/home/user/LMS-BOT/ui-library/js/demo.js` | Hold-to-confirm drives the study-note 확인하고 저장 ring and settings 꾹 눌러 삭제. The 8px snap is reused in the plan gantt; reveal replay is the intro's 다시 펼치기; token add is the rules token input. |
| .tabs | `ui-library components.css` | Course hub tabs with a sliding indicator. |
| MOTION tokens (springs, easings, durations) | `/tmp/claude-0/-home-user-LMS-BOT/2936843b-4442-5ae0-a981-97d7baafa2df/scratchpad/v3/motion/MOTION.md` | --spring-settle / snap / success as linear() easings; ease-out, ease-io, sheet and reveal curves; 120 / 280 / 350 / 480 / 900ms durations in L.E and L.anim. The reduced-motion path collapses to 120ms opacity. |
| noonnu webfonts: DancingPeoples-Dance-VF (DANC axis), PretendardVariable, HEEJOY Light/SemiBold | `cdn.jsdelivr.net/gh/Project-Noonnu/* (tag-pinned URLs in css/fonts.css)` | Dance VF for hero, sections and numerals: DANC 72/60/100, odometer squash, beat wave. Pretendard for UI. Heejoy 600 for the student's stickies and 300 for agent ghost stickies. |

## 브랜드 근거 (awesome-design-md)

- **notion** (`/home/user/LMS-BOT/ui-library/awesome-design-md/design-md/notion/DESIGN.md:452`): "Buttons are `{rounded.md}` (8px) rectangles, NOT pills" → .btn is a 10px-radius rectangle and pills are kept only for status chips (trial-D/css/d.css:121-140). Mood reference only; the name never appears in the UI.
- **notion** (`/home/user/LMS-BOT/ui-library/awesome-design-md/design-md/notion/DESIGN.md:762`): "Use pastel feature card tints (peach, rose, mint, lavender, sky, yellow) generously" → Six course pastels sky/lilac/peach/mint/lemon/rose, each with an -ink pair for text contrast (css/d.css:29-31), used for course chips, note covers and calendar events.
- **notion** (`/home/user/LMS-BOT/ui-library/awesome-design-md/design-md/notion/DESIGN.md:647`): "**`card-agent-tile`** — Agent assistant tile." → Agent suggestion tile in the note margin and the AI block, marked with the lime orb on a soft volt tint.
- **miro** (`/home/user/LMS-BOT/ui-library/awesome-design-md/design-md/miro/DESIGN.md:448`): "Pastel feature cards (yellow, rose, coral, teal, mint) that echo the actual sticky-note palette" → Board stickies reuse the course pastels with tape and a slight --rot tilt (css/board.css:59-62). In dark mode they stay paper-bright.
- **miro** (`/home/user/LMS-BOT/ui-library/awesome-design-md/design-md/miro/DESIGN.md:775`): "Don't apply heavy shadows on flat documentation cards; reserve elevation for whiteboard mockups" → Only lifted or dragged objects and overlays carry shadow; resting cards are flat (css/d.css:37 elevation block).
- **linear.app** (`/home/user/LMS-BOT/ui-library/awesome-design-md/design-md/linear.app/DESIGN.md:496`): "Don't introduce a second chromatic accent (orange, pink, green for marketing)." → One lime accent (--volt #d4ff3f), always filled with black text or on dark; type system D's hot pink was dropped. The need-orange is confined to the needs-you parts, which tools/check.cjs enforces.
- **raycast** (`/home/user/LMS-BOT/ui-library/awesome-design-md/design-md/raycast/DESIGN.md:538`): "Each row contains a small app-icon tile + label + optional keycap shortcut at the right edge." → ⌘K rows: 28px icon tile + label + sub + keycaps on the right; the agent row tile is lime (css/views.css:279-282).
- **raycast** (`/home/user/LMS-BOT/ui-library/awesome-design-md/design-md/raycast/DESIGN.md:453`): "**Keycap glyphs** — subtle gradient-filled rounded keycap glyphs used inline to indicate keyboard shortcuts (e.g., `⌘ K`)" → kbd keycaps with a 2px bottom border used everywhere: J/K/X/B/N/E hints, ⌘K, F, ↵/Esc on the review bar (css/d.css:145-150).
- **cal.com** (`/home/user/LMS-BOT/ui-library/awesome-design-md/design-md/cal/DESIGN.md:489`): "Don't use rounded radius beyond `{rounded.xl}` (16px) on cards." → Radius scale capped at --r-lg 16px for cards (css/d.css:44); the 20px room clip only appears during the reveal motion.
- **cal.com** (`/home/user/LMS-BOT/ui-library/awesome-design-md/design-md/cal/DESIGN.md:377`): "every band has a single h1 + h2 + sup" → Each 오늘 band has one DANC heading plus one caption line (새로 온 것 + 기준 line; 오늘 수업 + 출처), and the intro uses one heading per act.
- **figma** (`/home/user/LMS-BOT/ui-library/awesome-design-md/design-md/figma/DESIGN.md:279`): "the monochrome chrome makes the color blocks feel intentional rather than decorative" → Shell, sidebar, toolbars and buttons stay ink-and-paper monochrome so course pastels and the single lime read as meaning.
- **superhuman** (`/home/user/LMS-BOT/ui-library/awesome-design-md/design-md/superhuman/DESIGN.md:230`): "Off-warm-grey body ink (`#292827`) — never pure black" → --ink #17171a and --ink-soft #3d3d43 instead of #000; the canvas is #fbfbfa, not pure white (css/d.css:17).
- **apple** (`/home/user/LMS-BOT/ui-library/awesome-design-md/design-md/apple/DESIGN.md:497`): "Use `transform: scale(0.95)` as the active/press state on every button" → Every .btn presses to scale(.97) over 120ms (css/d.css:130); chips, rows and the hold ring have their own pressed states.

## 반복 개선 기록

- Round 1 (first screenshots): library global classes collided with mine (.today, .rail, .dash) and collapsed layouts; renamed to .td-wrap, .is-rail, .lg-dash, .is-today. Same fix for my own clashes: .cand-btns, .ms-cand, .use-n, .in-act. Added the rotated lime '5건' sticker for punch, keyboard-only row selection, moved the demo bar to bottom-right and made it collapsible, fixed timeline spacing.
- Round 2 (full-page and state shots): agent-room lanes did not line up with the gantt; fixed with alignLanes(), a ticks wrapper and taller cards. Calendar event titles were clipped; fixed with flex-shrink 0 and role=button divs. Widened plan bars and hid the side panel in plan mode. Fixed the settings usage overlap and the note icon overlap (h1 margin collapse → flow-root). The intro full-page shot had hidden sections, so scroll-driven reveals now arm only after the first real scroll. The sidebar stripe now runs the full page height.
- Round 3 (filmstrips drop and agent): fixed elements showed through the drop and the slit used % of the tall page. Now the app background is opaque, insets are viewport pixels, html.dropping hides the bar and toasts, and the slit starts closed (re-filmed, clean). The agent was slow and cards overlapped: cursor timing formula reduced, frames and seed positions enlarged.
- Round 4 (all filmstrips reviewed): the fleet open showed ~200ms of empty canvas → reveal easing changed to ease-out 520ms (re-filmed). Theme toggle cross-faded the main region under the circle → main's view-transition-name is dropped during the theme VT, so it is one clean circle. Page morph M5 landed mid-page → scroll to top inside the VT update.
- Round 5 (final art-direction pass on shots): on the agent board the ghost link label sat on the student's sticky handwriting and then on the quiz card. Re-seeded so s1 is left and c2 right in frame 1, shortened the label, bumped storage to board:v5. The panel composer was broken by the library .bar (absolute gantt bar) → reset inside .composer. Calendar at 390 hid today's column (Thu, 휴강) → it auto-scrolls to today with a sticky time gutter. Row text bled through the 390 tab bar → blurred translucent bar. Thumbnails regenerated from final shots.
- Round 6 (verification): wrote tools/check.cjs, an unstyled-page and invariant check. It covers stylesheets, --canvas, the body font, the .app grid and font status. It also checks needs-you ≤160px, the need colour only on allowed parts, Korean ≥12px, no horizontal overflow, the mobile strip scrolling, no credential-like text, submit only as an <a> 'LMS에서 제출하기 ↗', no attendance and console errors. Its self-test blocks all CSS and must fail. First run caught a false negative in my own strip test (the scroller is .strip-scroll); after fixing that: 18/18 pass, minKoPx 12 on every page (tools/check-output.txt).

## 알려진 빈틈

- Palette conflict: type system D's palette_hint gave the agent hot pink #ff4d9d. I used lime #d4ff3f under owner decision 6 (one lime accent, filled with black text or on dark only). The board agent cursor is lime, not pink.
- Attendance is not shown anywhere (owner decision 5); check.cjs fails if 출석률, 출석체크 or 출석현황 appear. Because of that, the domain rule to judge attendance by the '출석' mark is not demonstrated.
- Collection history is scrub-only in the agent room, which shows one run. The draggable gantt is the calendar plan, not a multi-day history view.
- Fonts are heavy (~8MB for DANC VF + Pretendard VF + 2 Heejoy weights) and load from jsdelivr with no subsetting, so a cold load flashes fallback text briefly.
- The login mock inside the takeover sheet uses its own navy button on purpose to read as the school's page, not ours. Its fields are always empty and nothing is ever filled or shown.
- Lighter mocks: the month view, course-hub tabs other than video and 과제, 새 노트 (not persisted), and the activity undo, which only removes the row.
- The full agent board run takes ~6.4s (cursor travel + three ghost steps) against ~4.3s in MOTION.md. The pointer yields instantly, but the demo is slower than spec.
- CDP screencast filmstrips capture View Transition frames imperfectly. The page-morph strip shows one frame where the old snapshot appears at the top; real browser playback was not frame-verified beyond this.
- Reduced motion was filmed only for the drop; the other motions were checked by code path, not filmed. The reduced path in L.anim collapses everything to 120ms opacity, and VTs fall back to a 120ms fade.
- The intro kicker names the university as plain text ('숭실대 LMS 대리 에이전트'); there is no emblem or logo. Brand names appear only in CSS/JS code comments that cite DESIGN.md lines, never in the UI.
- The 'LMS에서 제출하기 ↗' links are href='#' placeholders, with no real LMS URL so as not to point at a real organisation's site. check.cjs only confirms the submit action is an <a> with that label; no page in the check list shows it by default.
