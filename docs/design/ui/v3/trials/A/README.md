---
x-lms-scope: inventory-only
---
# v3 시안 A — 드롭 (streetwear drop)

> v3 방향 탐색 시안입니다. 제품 화면(`ui-library/product/`)이 아니라, 우승 시안을 고르기 위한 인터랙티브 프로토타입입니다. 데이터는 전부 합성입니다.

## 콘셉트

드롭 — 매일 아침 07:30 수집을 '오늘의 드롭' 한 회차로 공개한다. 포스터는 Partial Sans 한 줄, 숫자는 Wanted 1000을 잘라 쓴다.
평소 화면은 조용한 SaaS 작업면(#f6f6f3 캔버스, 잉크, 파스텔)이다. 힙한 건 스티커 태그(LevelUp 이탤릭)와 손글씨 포스트잇이 맡는다.
에이전트 색은 라임 하나뿐이다. 나를 기다리는 일은 왼쪽 주황 줄과 칩으로만 보이고, 화면 맨 위에 한 줄(145px)로 떠 있어 놓칠 수 없다.
오늘 → 보드 → 노트 → 캘린더가 한 손짓으로 이어진다. 받은 것을 B·N으로 보내고, 에이전트 커서가 보드를 정리하면 수락하거나 되돌린다.
모든 판정에는 '원문' 줄이 붙고, 제출 확정은 언제나 학생이 직접 꾹 눌러서 한다.

**타입 디렉터 콘셉트:** Follows the lead art director's reading closely. The canvas is white paper with black ink and a single acid lime. Streetwear energy is kept to three spots: a poster-grade Partial Sans hero and section heads, oversized Wanted Sans 1000 numerals cropped at the bottom edge of a dark panel (the dark room), and skewed italic sticker tags. Wanted Sans does all the work in between, the board and notes stay calm, and sticky notes use a zine-style marker hand.

## 서체 (눈누, 웹·임베딩 허용 확인)

- 디스플레이: 파셜산스 (Partial Sans KR) — https://noonnu.cc/font_page/1186 — Used only for the needs-you hero title (48px), board and section names (22px), and the LMS-BOT wordmark. It is never used for UI text, user content or anything under 22px. Partial Sans covers 2,780 syllables. Course names inside the hero are data, so rare syllables fall back to Wanted Sans 1000 through the stack.
- UI: Wanted Sans Variable — https://noonnu.cc/font_page/1269 — Everything at 12–30px: navigation, buttons, chips, cards, note blocks, source (원문) lines and inline numerals. Digits are tabular by default, so 09:41 and 2:11 never jitter.
- 숫자: Wanted Sans Variable at 1000 (same file) — https://noonnu.cc/font_page/1269 — Shows the big 2:11 / 4/6 / D-1 numerals on a dark #0d0e10 panel, with the one real-deadline cell inverted to paper white. The numerals are cropped at the bottom only, never at the sides, so every digit stays readable.
- 액센트: Sticker tags use 레벨업 Bold Italic (#1994, https://noonnu.cc/font_page/1994), one of the few real Hangul italics. Rule: @font-face { font-family: 'LevelUp-BoldItalic'; src: url('https://cdn.jsdelivr.net/gh/Project-Noonnu/2610132210@levelup-italic/levelup-italic/LevelUp-BoldItalic.woff2') format('woff2'); font-weight: 700; font-display: swap; }. Tags are set at 12px with skewX(-6deg) on 3–4px-radius chips (지금 필요해요, 공지, 수집됨/인증 대기/실패, 에이전트, 파생·근거). The file is 846 KB, but tags are a fixed vocabulary, so a subset is safe. Sticky notes use 낼나 예샘체 (#1522, https://noonnu.cc/font_page/1522): @font-face { font-family: 'Nelna_Yesam-Rg'; src: url('https://cdn.jsdelivr.net/gh/projectnoonnu/2410-2@1.0/Nelna_Yesam-Rg.woff2') format('woff2'); font-weight: normal; font-display: swap; }, at 23px/1.18 on the student's stickies. That file is 3,002 KB and stickies are user content, so it cannot be subset; lazy-load it on 보드 only.

**스케일:** hero PartialSans 48px/1.08 w400 ls -0.01em (phone 30px/1.1) · section PartialSans 22/1.10 ls 0 · numeral-xl Wanted 1000 140/0.80 ls -0.055em tabular, cropped at the bottom · page title Wanted 800 30/1.20 ls -0.025em · card title 700 17/1.35 ls -0.012em · body 400 15/1.62 ls -0.004em (small 14/1.55) · UI/nav/button 600 14/1.20 ls -0.006em · label 500 13/1.35 ls -0.003em · caption 500 12/1.40 ls +0.002em (Korean floor 12) · source/원문 Wanted 500 12/1.45 ls +0.01em tabular · tag LevelUp BoldItalic 700 12/1 ls +0.01em · sticky Nelna 23/1.18 ls +0.005em · inline numerals Wanted 700 tabular. These values were read back with getComputedStyle on a.html (scale table at the bottom of the page). The needs-you card measured 152px tall (limit 160).

## 직접 열어 보기

```bash
cd docs/design/ui/v3/trials/A && python3 -m http.server 8000
```

브라우저에서 `http://localhost:8000/index.html ; server was stopped at the end of this step)`. 웹폰트는 jsDelivr에서 받습니다.

Start: `cd /tmp/claude-0/-home-user-LMS-BOT/2936843b-4442-5ae0-a981-97d7baafa2df/scratchpad/v3/trial-A && python3 -m http.server 8801 --bind 127.0.0.1`. Base URL is http://127.0.0.1:8801/index.html.
VIEWS: `#today` (default), `#board`, `#notes`, `?note=study#notes` (study page), `#calendar` (then the 플랜 tab for the Gantt), `#courses`, `?view=intro` (the 6-step demo path with live ?embed=1 iframes). Keys: G then T/B/N/C to switch views; ⌘K opens the command bar; ⌘J opens the agent panel; / searches.
STATES: `?state=auth` (all 6 courses awaiting auth, stale 12/02 21:40 data, "새로 온 것 모름"), `?state=resumed` (after the hand-off: 5/6, clock 09:43), `?state=empty` (오늘 끝). You can also use the demo bar (the 데모 button at the bottom right; `?demo=1` opens it expanded). It has 기본/인증 대기/재개됨/오늘 끝, 드롭 다시, 모션 줄이기 and 소개.
PARAMS: `?drop=1` forces the morning drop (otherwise it plays once a day; `drop=0` turns it off), `?theme=dark`, `?motion=reduced`, `?play=fleet|arrange|quiz|takeover` autoplays a signature moment, `?embed=1` hides the chrome.
SIGNATURE MOTIONS:
M1 morning drop (`?drop=1`): dark curtain, 「오늘의 드롭」 glyphs rise, lime cropped "05" slams in, clip-wipe, page cascade. Click or press a key to skip.
Strip connector: hover a course chip in the 6-course strip. A line draws to its inbox rows and the rows highlight.
Fleet FLIP: press F or 펼치기. The strip morphs into the Agent Fleet (parent run card, 6 workers, sub-workers, pipe/belt).
M6 hand-off: 로그인 이어받기 opens a sheet with a mock browser that has only labels and no values. Click 로그인 끝났어요 and the steps run 확인 중 → 재개됨. The chip morphs to 수집 중 and then 수집됨, 4/6 reels to 5/6, the needs band morphs to the next item (draft), and a new notice drops into the inbox.
Inbox triage: J/K move, B sends to the board, N sends to a note, E expands 원문, ⌫ marks 봤어요. Each sent item flies to the nav item. On a phone you swipe rows.
M8: tick a todo in the rail (strike + particle burst, never in the alert colour).
Gantt (today rail or 캘린더 → 플랜): drag a bar. It snaps to days with a spring. Its chain highlights and the wires follow. Drag past the LMS ◆ milestone to see the dashed "마감 뒤로 밀림" connector. Then 에이전트 제안 수락 / 처음 배치로.
M2 board: drag a 수집함 tray card onto a 기말 범위 slot (lift, tilt, magnet within 72px, spring settle). V/H/S/T/A/F tools, space-drag pans, ctrl+wheel zooms, marquee select.
M3 agent arrange: on the board click 정리 맡기기 (⌘↵). A lime agent cursor arcs between cards, fills the slots, adds the "현대시 · 쪽지시험" frame, draws ghost arrows with source labels and proposes a ghost sticky. In the review bar, 모두 수락 ↵ / 하나씩 / 되돌리기 Esc.
M7 command bar: ⌘K, type 퀴즈, press ↵. The agent row runs a think chip, the view switches to the board and 3 quiz cards land, with a review bar. Free text (e.g. "기말 범위 요약해 줘" ↵) shows a run preview (where it writes, evidence scope, cost US$0.01, what it will not do) and then 실행 / 취소.
Notes: type / in a block for the slash menu. Space on an empty line opens the agent-ask row. Drag ⋮⋮ to reorder. The AI block streams in place, dashed while proposed, then 수락/거절. Hover a source line to highlight it.
M9 hold: on the study page (`?note=study#notes`) press and hold 꾹 눌러 확인하고 저장 for 900ms (it rewinds on release). The note becomes 확정 and the needs queue advances.
Calendar: drag a 날짜 후보 card from the panel onto a day, or click 12/4(금). It becomes the pin "쪽지시험 · 내가 확정". 휴강 is hatched and struck through; 영상에서만 has a dashed outline.
M10 theme: the moon button, a circular reveal from the button.
Agent panel (⌘J or the 에이전트 pill): 지금, 필요해요 ranked, the mini fleet, an activity log with undo, the 권한 tool map (과제 제출 denied), 자동 규칙, 사용량 US$3.20/5.00, and a composer.
CHECKS: `node tools/check.cjs` runs a screenshot comparison of 8 views (live vs no-CSS vs golden, palette fingerprint, fonts). `--break=css` and `--break=font` are negative controls that must FAIL. `node tools/shot.cjs <name> <suffix> <w> <h> [full]`, `node tools/film.cjs <scenario> [--reduced]`, then `python3 tools/stitch.py film/<name> 4 420`.

## 스크린샷

### `today-1440.png`

![today-1440.png](shots/today-1440.png)

### `today-1440-full.png`

![today-1440-full.png](shots/today-1440-full.png)

### `auth-1440.png`

![auth-1440.png](shots/auth-1440.png)

### `resumed-1440.png`

![resumed-1440.png](shots/resumed-1440.png)

### `empty-1440.png`

![empty-1440.png](shots/empty-1440.png)

### `fleet-1440.png`

![fleet-1440.png](shots/fleet-1440.png)

### `board-1440.png`

![board-1440.png](shots/board-1440.png)

### `notes-1440.png`

![notes-1440.png](shots/notes-1440.png)

### `study-1440.png`

![study-1440.png](shots/study-1440.png)

### `calendar-1440.png`

![calendar-1440.png](shots/calendar-1440.png)

### `plan-1440.png`

![plan-1440.png](shots/plan-1440.png)

### `courses-1440.png`

![courses-1440.png](shots/courses-1440.png)

### `intro-1440.png`

![intro-1440.png](shots/intro-1440.png)

### `panel-1440.png`

![panel-1440.png](shots/panel-1440.png)

### `cmd-1440.png`

![cmd-1440.png](shots/cmd-1440.png)

### `today-dark.png`

![today-dark.png](shots/today-dark.png)

### `today-390.png`

![today-390.png](shots/today-390.png)

### `today-390-full.png`

![today-390-full.png](shots/today-390-full.png)

### `notes-390.png`

![notes-390.png](shots/notes-390.png)

### `board-390.png`

![board-390.png](shots/board-390.png)

### `report.json`

![report.json](check/report.json)

### `report-break-css.json`

![report-break-css.json](check/report-break-css.json)

### `report-break-font.json`

![report-break-font.json](check/report-break-font.json)

## 모션 필름스트립

프레임을 일정 간격으로 찍어 이어 붙인 것입니다. 왼쪽에서 오른쪽(또는 위에서 아래)으로 시간이 흐릅니다.

### `drop.png`

![drop.png](film/drop.png)

### `drop-reduced.png`

![drop-reduced.png](film/drop-reduced.png)

### `strip.png`

![strip.png](film/strip.png)

### `fleet.png`

![fleet.png](film/fleet.png)

### `takeover.png`

![takeover.png](film/takeover.png)

### `takeover-reduced.png`

![takeover-reduced.png](film/takeover-reduced.png)

### `resume.png`

![resume.png](film/resume.png)

### `drag.png`

![drag.png](film/drag.png)

### `agent.png`

![agent.png](film/agent.png)

### `cmd.png`

![cmd.png](film/cmd.png)

### `hold.png`

![hold.png](film/hold.png)

### `ai.png`

![ai.png](film/ai.png)

### `gantt.png`

![gantt.png](film/gantt.png)

### `check.png`

![check.png](film/check.png)

### `theme.png`

![theme.png](film/theme.png)

### `intro.png`

![intro.png](film/intro.png)

## UI 라이브러리 에셋 사용 (제작자 신고, 심사에서 코드와 대조)

| 에셋 | 출처 | 사용 방식 |
|---|---|---|
| css/tokens.css | `/home/user/LMS-BOT/ui-library/css/tokens.css (copied byte-identical to trial-A/lib/tokens.css, sha1 6ef2d1e1)` | @import ... layer(lib); its spacing/radius/motion tokens are aliased by trial tokens (--m-*, springs), and unlayered trial CSS restyles it |
| css/components.css | `/home/user/LMS-BOT/ui-library/css/components.css (copied byte-identical to trial-A/lib/components.css, sha1 7946e308)` | @import ... layer(lib); its class vocabulary is used directly and restyled (entries below) |
| .think/.orb thinking loader | `ui-library/css/components.css` | topbar agent pill plus the think chips in the cmd bar, board and agent panel; the orb breathes only while .working |
| .btn/.btn-ghost/.btn-sm | `ui-library/css/components.css` | all buttons; 8px radius, press scale .97 |
| .hold-btn/.fill + js/demo.js hold logic | `ui-library/css/components.css, ui-library/js/demo.js:90-101` | study-note 꾹 눌러 확인하고 저장 (900ms clip-path fill carrying its own ink label, 220ms rewind) |
| js/demo.js 8px snap drag | `ui-library/js/demo.js:118-119` | the idea behind Gantt bar drag, rebuilt to snap to days with a spring and moving wires |
| .nav-item/.avatar/.tabs/.chip | `ui-library/css/components.css` | sidebar nav with sliding indicator, account chip with session ring, inbox/calendar tabs with indicator, filter chips |
| .ci-chip/.ci-dots/.composer/.send | `ui-library/css/components.css` | run receipt dots (wait = hollow ink, never the alert colour), agent-panel evidence chip and composer (the library .bar collision is reset) |
| .progress/.belt | `ui-library/css/components.css` | study-page progress; the fleet worker pipe belt while running |
| .agent-card/.status/.sub-col (+ react/AgentFleet.tsx data shape) | `ui-library/css/components.css, ui-library/react/AgentFleet.tsx` | Agent Fleet mode of the course strip (parent run card, 6 course workers, sub-workers, needs wire) |
| .gantt/.gantt-head/.gantt-grid/.gantt-lanes/.lane/.group/.gantt-chart/.gantt-days/.bar/.pct/.today (+ react/CourseGantt.tsx shape) | `ui-library/css/components.css, ui-library/react/CourseGantt.tsx` | study-plan Gantt in the today rail and 캘린더 → 플랜: dark room, LMS milestones ◆ fixed, AI-proposed dashed lime bar |
| .week/.hd/.time/.col/.event/.now-line (+ react/CourseSchedule.tsx shape) | `ui-library/css/components.css, ui-library/react/CourseSchedule.tsx` | planner week grid with pastel events, 휴강 hatched, 영상에서만 dashed, now-line with a 09:41 chip |
| .tool-map/.tool(.none) (+ react/ToolAccessMap.tsx) | `ui-library/css/components.css, ui-library/react/ToolAccessMap.tsx` | agent panel 권한 map; 과제 제출 shown as denied |
| .rule/.token/.andor (+ react/RuleBuilder.tsx) | `ui-library/css/components.css, ui-library/react/RuleBuilder.tsx` | agent panel 자동 규칙 rows |
| [popover] styles | `ui-library/css/components.css` | calendar event popover (native Popover API) |
| .course-card | `ui-library/css/components.css` | 과목 view cards with Partial Sans glyph tiles and the pipe4 legend |
| clip-reveal keyframe idea + .flow dot grid | `ui-library/css/components.css` | intro hero clip-path reveal; board dot-grid background |
| references/timing-easing-tables.md | `ui-library/references/timing-easing-tables.md (via v3/motion/motion.css tokens)` | duration ladder 100/120/180/280/350/480/720/900 ms, springs as CSS linear(), distanceScale |
| product screens content (states, copy) | `ui-library/product/screens + states.js` | the course/state vocabulary (수집됨/인증 대기/실패, needs-you) carried into the data model |
| Partial Sans KR (#1186) | `https://cdn.jsdelivr.net/gh/projectnoonnu/noonfonts_2307-1@1.1/PartialSansKR-Regular.woff2` | display only: wordmark, section titles 22px, needs-you hero 48px, drop curtain |
| Wanted Sans Variable (#1269) | `https://cdn.jsdelivr.net/gh/Project-Noonnu/2611030107@font-variable-1269/variable-1269/WantedSansVariable.woff2` | all UI text and the 1000-weight cropped numerals; DropPunct unicode-range rule routes – — · → to it |
| LevelUp Bold Italic (#1994) | `https://cdn.jsdelivr.net/gh/Project-Noonnu/2610132210@levelup-italic/levelup-italic/LevelUp-BoldItalic.woff2 → subset to trial-A/fonts/levelup-tags.woff2 (8 KB, fontTools)` | sticker tags (skewX -6deg) as the LevelUpTag face; the full face is declared but never requested |
| Nelna 예샘체 (#1522) | `https://cdn.jsdelivr.net/gh/projectnoonnu/2410-2@1.0/Nelna_Yesam-Rg.woff2` | handwritten board stickies only, lazily loaded with the board view |

## 브랜드 근거 (awesome-design-md)

- **Streetwear drop mood (owner brief, brand named there)** (`owner brief quoted in the task prompt`): "스투시 같은 20대 특유의 힙함과 세련되고 미적인 최신 현대 프론트엔드 느낌?" → Mood only: a numbered daily 'drop' (No.1203), sticker tags, a cropped poster numeral. The brand is never named in the UI and no logo, script or trade dress is used. The wordmark is the generic 'LMS-BOT'.
- **linear.app** (`/home/user/LMS-BOT/ui-library/awesome-design-md/design-md/linear.app/DESIGN.md:262`): "The single chromatic accent is **Linear lavender-blue** `{colors.primary}` (#5e6ad2) — used on the brand mark, focus rings, and the primary CTA button." → One chromatic accent: lime #d4ff3f is the agent's colour only (cursor, orb, proposals) and is never a gradient
- **linear.app** (`/home/user/LMS-BOT/ui-library/awesome-design-md/design-md/linear.app/DESIGN.md:496`): "Don't introduce a second chromatic accent (orange, pink, green for marketing)." → The need orange #ff4d1a appears only as the needs-band left rule, the label chip and the 인증 대기 badge. shot.cjs reports alertLeak=[] on every view.
- **raycast** (`/home/user/LMS-BOT/ui-library/awesome-design-md/design-md/raycast/DESIGN.md:343`): "Multi-radius card vocabulary: `{rounded.sm}` (6px) for keycaps, `{rounded.md}` (8px) for buttons and small cards, `{rounded.lg}` (10px) for feature cards, `{rounded.xl}` (16px) for hero command-palette mockup containers" → Radius ladder: kbd 5–6, buttons 8, cards 12–14, the ⌘K palette 16–18. The command bar has agent rows and a run preview.
- **raycast** (`/home/user/LMS-BOT/ui-library/awesome-design-md/design-md/raycast/DESIGN.md:345`): "Signature red diagonal-stripe gradient band at the very top of the hero — three angled stripes ... used once per page maximum" → One loud moment per viewport: the 48px Partial Sans needs-you hero is the only display-size block on 오늘, and the rest stays calm
- **nike** (`/home/user/LMS-BOT/ui-library/awesome-design-md/design-md/nike/DESIGN.md:271`): "Pure black/white/single-gray UI palette: `{colors.ink}`, `{colors.canvas}`, and `{colors.soft-cloud}` carry ~95% of the chrome surface area" → The chrome is ink #0d0e10 on canvas #f6f6f3 and white. Pastels are used only for course identity and stickies (the check measured 15–40% canvas pixels per view).
- **nike** (`/home/user/LMS-BOT/ui-library/awesome-design-md/design-md/nike/DESIGN.md:512`): "Use `{component.button-primary}` (`{colors.ink}` pill) as the single primary action per viewport." → One ink primary per viewport (로그인 이어받기 / 확인하러 가기), with a ghost 접기 beside it
- **miro** (`/home/user/LMS-BOT/ui-library/awesome-design-md/design-md/miro/DESIGN.md:448`): "Pastel feature cards (yellow, rose, coral, teal, mint) that echo the actual sticky-note palette" → Board stickies and course swatches use one pastel set (sky/lilac/peach/mint/lemon/rose) in Nelna handwriting with a slight rotation
- **notion** (`/home/user/LMS-BOT/ui-library/awesome-design-md/design-md/notion/DESIGN.md:504`): "**Canvas White** ({colors.canvas}): Page background and primary card surface" → Note pages are white block surfaces with a cover (cropped '08' numeral), a page icon tile, properties row and inline blocks; slash menu and in-place AI block
- **apple** (`/home/user/LMS-BOT/ui-library/awesome-design-md/design-md/apple/DESIGN.md:497 (via v3/motion/MOTION.md:45)`): "Use `transform: scale(0.95)` as the active/press state on every button — it's the system-wide micro-interaction." → Press is a scale on every button, at .97 (calmer on dense UI), 120ms

## 반복 개선 기록

- R1 first full build → 1440 shots: fixed ticker '새로 온05건'; 원문 보기 became an inline underlined link; removed alert-colour leaks (5 places); Gantt widened to 12 days with outside labels for narrow bars; notes clip block broken by the .body class collision (renamed to .cbody); calendar meta text 10px → 12px; Partial Sans no longer set under 22px.
- R2 filmstrips of every signature moment: fleet layout broken by the library .fleet grid (reset); fleet background flash (ran it in parallel with FLIP); film harness crash on a pending evaluate (catch added); drop timing tightened (curtain 700/480ms, cascade t0 640); drag ghost invisible (left/top 0); board review bar overlapped zoom (bottom 84px); quiz drop panned away (cards at y 840 + fit); hold label unreadable mid-hold (clip-path fill carrying a duplicate ink label).
- R3 dark mode, mobile and states: dark pastel mapping for large surfaces; sticky note tree and calendar panel; a 390 receipt overflow hid the tab bar (compact receipt, .wrap overflow-x clip); mobile board zoom 35% → ≥50%, extra tools hidden; intro '06' numeral over the headline (z-index); D-4 deadline contradiction; 'новый null' fixed to 새 0/1.
- R4 font weight: LevelUp 845 KB was still downloaded. Subset to 8 KB (added the space and punctuation ranges, and boot now loads LevelUpTag rather than the full face). Measured on 오늘 at 1440: Wanted 1260 KB + Partial 301 KB + tags 8 KB; Nelna 2932 KB only on 보드.
- R5 command bar and panel: free text in ⌘K ran the plan action, now it shows a run preview (scope, cost, what it will not do). The agent-panel composer still overlapped: the cause was the library gantt .bar {position:absolute} leaking into .composer .bar (found via CDP matched rules), fixed by a reset and by scoping my Gantt rules to .gantt .bar. The demobar covered the send button (it now moves to right 376px while the panel is open).
- R6 consistency pass in this session: plan header range 12/13 → 12/11; resumed/empty clock 09:43 with a reel on resume plus ta chip time 09:43; receipt hides zero counts; phone demo control moved to a 34px icon above the tab bar; re-filmed cmd, resume, intro, drop --reduced and takeover --reduced; wrote tools/check.cjs with golden baselines and negative controls (normal 8/8 PASS; --break=css 8/8 FAIL; --break=font 8/8 FAIL). All shots re-taken: styled, 0 console errors, 0 font errors, no horizontal overflow.

## 알려진 빈틈

- Font licences: Partial Sans and Nelna were taken from noonnu pages and their commercial/embedding terms were not re-verified for a contest deploy. The owner should confirm before shipping.
- Font weight: Wanted Sans Variable is a single 1.26 MB file (no unicode-range split on the noonnu CDN). Nelna is 2.9 MB on the board view, and the first board paint uses the fallback until it loads.
- The LevelUp tag subset is self-hosted (fonts/levelup-tags.woff2). This departs from the CDN-only font rule. Any new tag word needs tools/tagchars.cjs and a re-subset, or its glyphs fall back to the full face.
- Board: no pinch-zoom on touch (only buttons and fit); arrows cannot be re-routed after creation; the frame tool makes fixed-size frames.
- Settings/연결 (LMS connection, vault, notification rules) is not a full view. It exists only as the agent-panel 권한/자동 규칙 sections.
- The course hub (과목) has cards plus 8주차 key segments but no per-course tabs (공지/과제/자료) yet.
- All data is synthetic (one week, 6 courses). The hand-off sheet is a mock browser with placeholder labels only and has no real auth flow.
- Golden baselines in check/golden are machine/font-renderer specific. A different OS will need `node tools/check.cjs --update` once.
- Performance not measured on real low-end devices; motion verified via CDP screencast at 1440 and reduced-motion fallbacks for drop/takeover only filmed (others rely on the shared reduced() gate).
- Calendar all-day pins are truncated in narrow day columns. The full text is in the popover, not in a title tooltip.
- View Transitions are used where they exist. Browsers without them fall back to an instant switch plus a WAAPI fade.
