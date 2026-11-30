---
x-lms-scope: inventory-only
---
# v3 시안 C — 크롬 (Y2K digital)

> v3 방향 탐색 시안입니다. 제품 화면(`ui-library/product/`)이 아니라, 우승 시안을 고르기 위한 인터랙티브 프로토타입입니다. 데이터는 전부 합성입니다.

## 콘셉트

은빛 크롬 면 위에 둥근 수트 UI가 조용히 일하고, 숫자·시각·원문 줄은 LCD처럼 픽셀 글자로 박힌다. Y2K는 의상이 아니라 데이터를 보여 주는 방식이다.
기후위기 VF의 YEAR 축으로 히어로가 조각에서 덩어리로 '수신'된다. 이 모션은 실제로 상태가 바뀔 때만 쓴다(아침 수집, 로그인 재개).
강조색은 라임 하나다. 에이전트의 커서·오브·제안과 D-1 칸만 이 색을 입는다. '지금 필요해요' 오렌지는 왼쪽 선과 칩에만 쓴다.
보드·노트·캘린더를 한 손으로 다룬다. 에이전트는 커서로 와서 옮기고 잇지만, 모든 결과는 점선 제안이다. 수락(↵)·거절(Esc)·되돌리기(⌘Z)와 꾹 눌러 확정은 언제나 학생이 한다.
에이전트 룸과 플랜 간트는 어두운 계기판 소재이고, 작업 화면은 밝고 차분하다. 그래서 오래 머물러도 피곤하지 않고, 하루 한 번의 아침 드롭만 크게 움직인다.

**타입 디렉터 콘셉트:** Y2K is used as a way to display data, not as costume. Cool silver panes with a bevel instead of gradients carry a crisp, round SUIT UI. One wide, ultra-black display face 'receives' itself through the YEAR axis, so the hero arrives like a decoded signal. All numbers, timers, tags and stickies are in pixel faces, and the big numerals sit on an LCD-like ink panel. One ultramarine is the accent.

## 서체 (눈누, 웹·임베딩 허용 확인)

- 디스플레이: 기후위기-한글 VF (Climate Crisis KR VF) — https://noonnu.cc/font_page/1066 — Used only for the hero, at 38px with YEAR 1979. It is unusable at 20px or below, so board names use the pixel accent instead. Because the axis means 'climate melt', it animates only on a real state change (data received or collected → solid) and never as decorative urgency.
- UI: 수트 Variable (SUIT) — https://noonnu.cc/font_page/845 — All interface text. Its round geometric shapes suit Y2K without being kitsch. The variable file lacks — (it falls back per glyph through the stack, so it renders), and its digits are proportional, so numbers always go to the numeric face.
- 숫자: DEPARTURE_MONO — https://noonnu.cc/font_page/1487 — Big numerals at 132px (a multiple of the 11px grid, so edges stay sharp) in pale ice #dfe6ff on an ink LCD panel, with the D-1 cell lit in ultramarine. Also used for inline numerals, the 09:41 clock, run 7f3a and 원문 lines at 12px. It is tabular with a dotted zero, so D and 0 stay distinct.
- 액센트: Pixel accents in two OFL-or-caveat faces. Stickies and board names use 머니그라피-픽셀 (#1538, https://noonnu.cc/font_page/1538): @font-face { font-family: 'Moneygraphy-Pixel'; src: url('https://cdn.jsdelivr.net/gh/projectnoonnu/2411-2@1.0/Moneygraphy-Pixel.woff2') format('woff2'); font-weight: normal; font-display: swap; }, at 20px/1.32 for stickies and 22px for board names. It has all 11,172 syllables in 166 KB, the most expensive-looking pixel face on noonnu, and reads almost like a clean sans at 20px. Tags, badges and the agent's name tag use 갈무리11 Bold (#801, https://noonnu.cc/font_page/801): @font-face { font-family: 'Galmuri11'; src: url('https://cdn.jsdelivr.net/gh/projectnoonnu/2506-1@1.0/Galmuri11-Bold.woff2') format('woff2'); font-weight: 700; font-display: swap; }, at 12px (on its 12px grid), 167 KB. This matches the motion director's choice of Galmuri11 for the agent tag.

**스케일:** hero ClimateCrisisKRVF YEAR 1979 38px/1.14 ls 0 (phone 24px/1.2; only about 14 syllables fit per line at 38px on 1440) · section Moneygraphy-Pixel 22/1.20 · numeral-xl DepartureMono 132/0.86 ls -0.02em (keep multiples of 11) · page title SUIT 800 28/1.22 ls -0.025em · card title 700 16/1.38 ls -0.012em · body 420 15/1.65 ls -0.004em (small 14/1.55) · UI 600 14/1.20 ls -0.008em · label 550 13/1.35 ls -0.004em · caption 500 12/1.40 ls 0 · source/mono DepartureMono + Galmuri11 700 12/1.50 · tag Galmuri11 700 12/1 · sticky Moneygraphy-Pixel 20/1.32. These values were read back with getComputedStyle on c.html. The needs-you card measured 144px.

## 직접 열어 보기

```bash
cd docs/design/ui/v3/trials/C && python3 -m http.server 8000
```

브라우저에서 `http://localhost:8000/index.html`. 웹폰트는 jsDelivr에서 받습니다.

Serve the folder: cd /tmp/claude-0/-home-user-LMS-BOT/2936843b-4442-5ae0-a981-97d7baafa2df/scratchpad/v3/trial-C && python3 -m http.server 8803 --bind 127.0.0.1. Then open http://127.0.0.1:8803/index.html. All other URLs below take the same base.

VIEWS (?view= or #hash; keyboard G then T/B/N/C/K; the sidebar slides an active pill between views):
- ?view=today is 오늘. The morning drop (M1) plays on the first open of the day. Force it with ?drop=1, skip it with ?drop=0. Any click or key skips to the end.
- ?view=board is 보드, a pan/zoom whiteboard. Add &reset=1 to restore the seed board.
- ?view=notes is 노트. Pages: &page=w8 (복습 note), &page=memo, &page=hw2 (assignment draft).
- ?view=calendar is 캘린더. Add &mode=plan to open the 플랜 Gantt.
- ?view=courses is 과목.
- ?view=intro is the showcase landing.

STATES:
- Default 오늘 already shows the needs-you band.
- ?state=auth opens the 이어받기 sheet over 오늘.
- ?state=resumed plays the post-login resolution.
- ?state=done shows the empty 오늘 끝 state.
- &room=1 opens the agents room (Fleet tree and collection-run Gantt).
- &panel=1 opens the ⌘J agent panel.
- &cmdk=1 opens ⌘K.
- &theme=dark switches to dark.
- &motion=reduce (or the wave button in the sidebar) turns motion down.
- &full=1 gives full-page capture mode.

SIGNATURE MOTIONS AND CLICKS:
1. M1 morning drop: ?view=today&drop=1. The clip slit opens on an LCD curtain, the hero is "received" through the YEAR axis (2050 → 2030 → 1979), the odometer rolls 00 → 05, the chips rise, the cards drop with ±2° tilt, and the needs chip pops in steps(6) and pulses once.
2. M6 login hand-off: click 로그인 이어받기 (or ?state=auth), then 로그인 끝났어요. You see 확인 중 (LMS ✓, then Canvas probe) → 재개됨 toast. The 텍스트 분석 chip morphs 인증 대기 → 확인 중 → 수집 중 → 수집됨. The band FLIPs to the next queue item (초안 확인). A new row flies in from the chip. The LCD rolls 05 → 06 and 4/6 → 5/6, and the hero re-receives.
3. Hover a course chip in the strip: an SVG connector draws to that course's rows and the other rows dim. If a course has no rows, the line ends in a pill (로그인 후 확인 / 새 항목 모름). Click a chip to filter.
4. 펼치기 or F: the chips FLIP into the dark agents room. It shows the parent run → 6 workers with connectors, one lit lime sub-worker (전사 4/6) with a running belt, and 이어받기 / 이 과목만 다시 actions. Below it is the run Gantt: hover a stage to light its preceding and following stages, and drag the lime scrubber to replay status at a past time.
5. Inbox actions: 보드에/노트에/캘린더/원문/봤어요, or the keys J/K, X, B/N/C/E/⌫. Rows fly to the sidebar destination and the siblings FLIP up, with an undo toast (⌘Z). On a phone, swipe right to save and left for 봤어요.
6. M8 check-off: tick a row in 내 할 일 (rail). The box pops, the check draws, the row strikes through, particles fly, the row exits, siblings FLIP, the tickers roll, and an undo toast appears.
7. M3 agent tidy: on ?view=board&reset=1, click 정리 맡기기 (or ⌘↵, or ?agent=1). The lime agent cursor arcs in, click-rings, lifts and carries three cards with mid-flight tilt, and drops them on a spring. Frame 기말 계산 문제 clip-reveals and two dashed arrows draw with reason labels. A ghost sticky lands. The review bar offers 모두 수락 ↵, 거절 Esc (FLIP back) and 하나씩 (✓/✕ on each label or card), and it collapses with ▾. Clicking the board while the agent works makes it yield.
8. M2 tray → board: drag any 수집함 card onto the canvas. It follows 1:1 with velocity tilt and lift. Near a free frame slot it is pulled magnetically and the slot lights up; release snaps it in on a spring and the frame label nods. Elsewhere it lands on the 8px grid; over the tray it FLIPs home. The 원문 line travels with the card.
9. Board tools: V/H/S/T/A/F (sticky, text, arrow by clicking two cards, frame by dragging), space-drag or wheel to pan, ⌘±/wheel+⌘ to zoom, 1 to fit, 2 to zoom to selection. Below 55% zoom the view switches semantically (title chips, bigger frame titles). Box-select or shift-click opens the floating selection bar (에이전트에게 묻기·요약·연결 찾기·주제별 묶기·노트로·퀴즈·날짜 제안·색). Stickies drag with a 2° tilt and are editable. Board state persists in localStorage.
10. M7 ⌘K: press ⌘K/Ctrl+K (opacity-only open in 120ms) or click the sidebar search (grows from the button). Type 퀴즈 and rows FLIP. ⌘↵ turns the agent row into an in-place thinking pill, then the bar closes and 3 agent quiz cards drop onto the board as a fanned stack waiting for accept.
11. M9 notes: on ?view=notes, click 만들기 in the AI block. You get a thinking pill → words stream (22ms per word) → 원문 source chips (hover one to highlight its source block) → 수락 ↵ / 거절 Esc. Press and hold 꾹 눌러 확인하고 저장 for 0.9s: the ring fills, an early release rewinds it, and on completion the page becomes 확정 and 오늘's queue advances. Type / for the slash menu, space on an empty line for an AI block, ⋮⋮ to drag-reorder (FLIP). Checking 읽음 확인 rolls the LCD progress. The hw2 page shows only 'LMS에서 제출하기 ↗'.
12. Calendar: drag the 쪽지시험 candidate from the tray onto Friday (the column lights up) or click 12/4로 / 12/11로 확정. Click events for a popover with 원문 and 보드에 올리기, and accept or reject the dashed agent study block. On 플랜, drag bars to highlight predecessors and followers and their connectors; pushing a bar past its locked ◆ milestone gives a broken dashed connector and '마감 뒤로 밀림' (never the alert colour). The ghost bar is accepted with 수락.
13. M10 theme: the sun button in the sidebar footer spreads the new theme as a circle from the button (View Transition).

CHECKS:
- node tools/check.cjs (server running): style and screenshot check over 6 views × 2 widths. Last run (current files): PASS 12/12, needs-you band 144px at 1440 and 106px at 390.
- node tools/film.cjs <drop|handoff|chip|agent|drag|cmd|hold|stream|check|theme|wire|fleet|gantt|cand> [--reduced] [--dark], then python3 tools/stitch.py film/<name> 5 300 [range] [crop].

## 스크린샷

### `today-1440.png`

![today-1440.png](shots/today-1440.png)

### `today-1440-full.png`

![today-1440-full.png](shots/today-1440-full.png)

### `auth-1440.png`

![auth-1440.png](shots/auth-1440.png)

### `resumed-1440.png`

![resumed-1440.png](shots/resumed-1440.png)

### `room-1440.png`

![room-1440.png](shots/room-1440.png)

### `panel-1440.png`

![panel-1440.png](shots/panel-1440.png)

### `cmdk-1440.png`

![cmdk-1440.png](shots/cmdk-1440.png)

### `board-1440.png`

![board-1440.png](shots/board-1440.png)

### `board-agent-1440.png`

![board-agent-1440.png](shots/board-agent-1440.png)

### `notes-1440.png`

![notes-1440.png](shots/notes-1440.png)

### `calendar-1440.png`

![calendar-1440.png](shots/calendar-1440.png)

### `plan-1440.png`

![plan-1440.png](shots/plan-1440.png)

### `courses-1440.png`

![courses-1440.png](shots/courses-1440.png)

### `intro-1440.png`

![intro-1440.png](shots/intro-1440.png)

### `today-390.png`

![today-390.png](shots/today-390.png)

### `notes-390.png`

![notes-390.png](shots/notes-390.png)

### `board-390.png`

![board-390.png](shots/board-390.png)

### `today-dark-1440.png`

![today-dark-1440.png](shots/today-dark-1440.png)

### `board-dark-1440.png`

![board-dark-1440.png](shots/board-dark-1440.png)

### `notes-dark-1440.png`

![notes-dark-1440.png](shots/notes-dark-1440.png)

## 모션 필름스트립

프레임을 일정 간격으로 찍어 이어 붙인 것입니다. 왼쪽에서 오른쪽(또는 위에서 아래)으로 시간이 흐릅니다.

### `drop.png`

![drop.png](film/drop.png)

### `drop-reduced.png`

![drop-reduced.png](film/drop-reduced.png)

### `handoff.png`

![handoff.png](film/handoff.png)

### `chip.png`

![chip.png](film/chip.png)

### `agent.png`

![agent.png](film/agent.png)

### `drag.png`

![drag.png](film/drag.png)

### `cmd.png`

![cmd.png](film/cmd.png)

### `hold.png`

![hold.png](film/hold.png)

### `stream.png`

![stream.png](film/stream.png)

### `check.png`

![check.png](film/check.png)

### `theme.png`

![theme.png](film/theme.png)

### `wire.png`

![wire.png](film/wire.png)

### `fleet.png`

![fleet.png](film/fleet.png)

### `gantt.png`

![gantt.png](film/gantt.png)

### `cand.png`

![cand.png](film/cand.png)

## UI 라이브러리 에셋 사용 (제작자 신고, 심사에서 코드와 대조)

| 에셋 | 출처 | 사용 방식 |
|---|---|---|
| css/tokens.css | `/home/user/LMS-BOT/ui-library/css/tokens.css (byte-identical copy at trial-C/css/lib/tokens.css, sha1 6ef2d1e1)` | Loaded unmodified into @layer lib (css/layers.css). Its motion tokens --dur-micro/--dur-card/--dur-modal, --ease-enter/--ease-exit/--ease-move and --stagger are aliased by the v3 motion tokens in app.css (--m-micro, --m-card, --m-panel, --ease-out/in/io). |
| css/components.css | `/home/user/LMS-BOT/ui-library/css/components.css (byte-identical copy at trial-C/css/lib/components.css, sha1 7946e308)` | Loaded unmodified into @layer lib; the unlayered C styles restyle its structures, with each restyle commented in the CSS. Used: .btn/.btn-ghost/.btn-sm (pill → 10px rect), .think + .orb (top-bar thinking pill, ⌘K/AI-block pills; the orb breathes only while working), .agent-card/.status/.sub-col (agents room Fleet on LCD), .gantt/.gantt-head/.gantt-grid/.gantt-lanes/.gantt-chart/.gantt-days/.bar/.pct/.today (플랜 Gantt), .hold-btn/.fill (hold-to-confirm, ring added), .chips/.chip[aria-pressed] (calendar course filters), .week/.col/.event/.now-line (planner week grid), .ci-chip/.ci-dots (run-preview chip in ⌘K, AI block and composer), .composer/.send (⌘J composer), .belt (transcription belt that runs only while a chunk is on it), .progress (continue card), .tool-map/.tool-col/.tool/.tool.none (agent permission map, 과제 제출 locked), .rules/.rule/.token/.andor (automation rules), .reveal-wrap + the clip-reveal keyframe idea (intro clip-path reveal of the live 오늘). |
| js/demo.js | `/home/user/LMS-BOT/ui-library/js/demo.js:118 (8px snap), :90 (hold-to-confirm), replay-reveal handler` | Its 8px snap (`Math.round((startLeft + dx) / 8) * 8`) is reused for board drops and plan-bar drag (half-day grid). The hold-to-confirm pattern is rebuilt as a 900ms ring with a 220ms rewind. Its replay-reveal handler became the intro's 리빌 다시 보기. |
| react/AgentFleet.tsx | `/home/user/LMS-BOT/ui-library/react/AgentFleet.tsx` | Its FleetAgent shape (parent → children, status queued/running/waiting/done/failed, 'Needs you' + Answer) is ported to vanilla as the agents room: run 7f3a → 6 course workers → sub-workers. Answer becomes '이어받기' and Needs you becomes '필요해요'. |
| react/CourseGantt.tsx | `/home/user/LMS-BOT/ui-library/react/CourseGantt.tsx` | Its GanttItem {start, span, progress} model drives the plan bars (fractional days, % fill). The bars are draggable and add dependency connectors and locked ◆ milestones. |
| react/ToolAccessMap.tsx + react/RuleBuilder.tsx | `/home/user/LMS-BOT/ui-library/react/` | Their structure appears in the ⌘J 연결 mode (account chip): a can-read / can-propose / never (과제 제출 · 잠김) map and two when → then rules. Styling comes from the library's .tool-map/.rules CSS. |
| references/timing-easing-tables.md (via v3 MOTION.md) | `/home/user/LMS-BOT/ui-library/references/timing-easing-tables.md:25,28,44-48` | Distance scale for agent-cursor travel (300ms × distanceScale ≤1.6×), exits at 70% of entrance, energetic vs premium tempo (student vs agent), spring overshoot budgets (settle 1.4%, snap 3.4%, success 9.5%, alert 0%). |
| product/screens/home.html (content only) | `/home/user/LMS-BOT/ui-library/product/screens/home.html` | Synthetic content and states: the 휴강 notice body, the 퀴즈 3 body, 영상에서만 ▶ 18:42, 8주차 ▶ 31:05 quote, run 7f3a 07:30:12–07:31:48, the auth trace 07:30:41/42/58, deadlines D-1/D-4/D-7, and 모름 not 0. None of its look was reused. |

## 브랜드 근거 (awesome-design-md)

- **linear.app** (`/home/user/LMS-BOT/ui-library/awesome-design-md/design-md/linear.app/DESIGN.md:496`): "- Don't introduce a second chromatic accent (orange, pink, green for marketing)." → One lime accent only (agent, AI chips, lit D-1 cell, accept buttons). The needs-you orange is confined to the 3px rule, chip and badges, and tools/check.cjs asserts it.
- **vercel** (`/home/user/LMS-BOT/ui-library/awesome-design-md/design-md/vercel/DESIGN.md:404`): "- Every section eyebrow and small label uses the monospace face `{typography.caption-mono}` or `{typography.code}`; everything else is in the geometric sans." → DepartureMono is used for stamps, timecodes, run ids and 원문 lines. Kickers and traces use a Departure → SUIT stack so Hangul never renders in a mono face; everything else is SUIT.
- **notion** (`/home/user/LMS-BOT/ui-library/awesome-design-md/design-md/notion/DESIGN.md:452`): "Buttons are `{rounded.md}` (8px) rectangles, NOT pills — distinguishing Notion's sober rectangular geometry from competitors that use pills universally." → The library's pill .btn becomes a 10px bevelled rectangle; cards use 12–16px radii; pixel tags use 3px.
- **raycast** (`/home/user/LMS-BOT/ui-library/awesome-design-md/design-md/raycast/DESIGN.md:343`): "- Multi-radius card vocabulary: `{rounded.sm}` (6px) for keycaps, `{rounded.md}` (8px) for buttons and small cards" → 6px keycaps on every ⌘K row and every inbox verb (B/N/C/E/⌫), plus the command-bar row vocabulary (icon tile + label + right keycap).
- **superhuman** (`/home/user/LMS-BOT/ui-library/awesome-design-md/design-md/superhuman/DESIGN.md:227`): "- Single CTA per band; the marketing pages never crowd actions." → Each band has one filled ink button (needs-you: 로그인 이어받기; inbox row: 보드에). Other actions are ghost or quiet verbs.
- **miro** (`/home/user/LMS-BOT/ui-library/awesome-design-md/design-md/miro/DESIGN.md:4`): "colorful pastel feature tints (rose, teal, coral, orange, mint) that echo the actual sticky-note color palette used on the live whiteboard" → Six pastels (sky, lilac, peach, mint, lemon, rose) are shared by course colours, stickies and calendar events. State is always glyph + word, never colour alone.
- **cal** (`/home/user/LMS-BOT/ui-library/awesome-design-md/design-md/cal/DESIGN.md:280`): "Cal.com doesn't paint marketing illustrations of the product; it shows the actual product chrome at small scale embedded in the marketing flow." → The intro hero and the five view cards are live, scaled iframes of the real app (?embed=1), not illustrations.

## 반복 개선 기록

- It0 — First build of shell, 오늘, board, notes, calendar, courses, intro and overlays. The first renders broke because the library classes .today/.rail/.dash/.bar collided with C names (2px-wide page, board grid flex-column, 280px-tall tag, absolute composer bar). Renamed to .tday/.is-rail/.tag.dashed/.bbar and reset .composer .bar.
- It1 — 오늘 critique: Hangul inside mono lines read heavy, so kicker, trace and stamp use a Departure → SUIT stack. Long course names were truncated, so the count moved to the bottom row and the pipeline became a 4-segment underline. Verb columns made rows 185px tall, so verbs moved into one footer line next to 원문. Non-primary verbs looked disabled, so they are now muted text.
- It2 — The drop filmstrip showed the slit centred on the whole scroll height and the page going dark after 720ms. Fixed by clipping the visible view box over an LCD curtain and resetting it when the clip ends; re-filmed and OK.
- It3 — Board agent tidy screenshot: labels were squeezed by the zero-width world, the arrow label covered the note card and c3 overlapped c2. Fixed with max-content labels, an arc-over-the-top route for the lecture ↔ notice link, a taller frame and the ghost sticky moved right of the frame.
- It4 — The ⌘K filmstrip exposed ⌘↵ leaking to the board, so the agent tidy ran behind the command bar. Board keys now ignore events while an overlay is open, and quiz cards land as a fanned 3-card stack in view.
- It5 — Plan Gantt: a wrong day mapping made every bar 'late' and the Today label wrapped vertically. Corrected the mapping, made the label nowrap and turned the agent proposal into a dashed lime bar with 수락. Agents room: links were missing when opened by URL and buttons stretched; both fixed.
- It6 — Added tools/check.cjs (screenshot plus style check, as the critique asked). The first run was 0/12: Korean text under 12px (tray 원문, mini-month, pipeline labels, tabbar), 390px overflow (AI ask row, calendar header, courses meta) and phone needs-you at 193px. After fixes the last run, on the current files, was 12/12 PASS.
- It7 — Dark mode: lime text sat on light chips (agent chip, avatar, now chips), so they moved onto LCD ink. With the ⌘J panel open the hero overlapped the LCD, fixed with a container query on .views scoped to ≥700px (a first version also hit the phone and was caught by the check).

## 알려진 빈틈

- Accent conflict, needs an owner decision. The binding owner decision 6 in research/builder_brief.txt says 'ONE lime-family accent', while type system C's palette_hint names ultramarine #2b3bff. I followed the owner decision: lime #d4ff3f, only as a fill with ink text or on dark. The binding faces are unchanged.
- Pixel face licence. Moneygraphy-Pixel carries the '저작권자 확인' caveat and its name never appears in the UI. The swap path is Mona12 (#1792, OFL) or Galmuri11.
- Agent tidy (M3) runs about 6.0s against the about 4.3s in MOTION.md (3 card moves at 300ms × distanceScale plus frame, arrows and sticky). It yields to a pointerdown, but the tempo is not tuned.
- M4 (merge/rebase lanes) and M5 (note block → study page view-transition morph) are not implemented. The six-plus implemented moments are M1, M2, M3, M6, M7, M8, M9 and M10, plus the YEAR 'receive', the wire hover, the Fleet FLIP and the Gantt drag.
- Theme switch (M10) shows about 50ms frames in headless software rendering (rAF avg 50ms over 15 frames). Every other filmstrip ran at about 16.7ms with 0–11 frames over 25ms.
- The 월 (month) calendar view only shows a toast. The courses hub is built for 경제학 기초 only, and its lecture player and transcript sync are a mock.
- Board on phone: pan, drag, view and accept work; pinch-zoom and long-press-to-arrow are not implemented (use the zoom buttons). Semantic zoom is a single CSS threshold (<55%).
- At 1440 with the tray open, board fit lands at about 78% zoom, so card body text is about 10–11px effective. check.cjs measures computed font-size and does not see the scale.
- Notes math is a hand-set HTML fraction, not KaTeX. The study template is approximated: TOC and evidence in the margin, read checks as blocks.
- The intro embeds six live iframes of the app (lazy). This is heavy, and they share localStorage with the main tab.
- Persistence of board, notes, theme and reduce settings is localStorage only (demo); 'reset=1' restores the seeds. The takeover browser frame is an abstract skeleton: no real school page and no credential fields with values.
