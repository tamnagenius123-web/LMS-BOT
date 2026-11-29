# 「조간」 system reference (v2)

A quick reference for page designers. The brief is `docs/design/ui/ART_DIRECTION.md`. The reasons behind each value are in `tokens.css`, and the asset each piece was ported from is named in `ui.css`. You may **not** edit `tokens.css`, `ui.css`, `shell.js`, `states.js` or the tests. Your page's own layout goes in `css/<page>.css`.

## Page skeleton

```html
<head>
<link rel="stylesheet" href="https://cdn.jsdelivr.net/gh/orioncactus/pretendard@v1.3.9/dist/web/variable/pretendardvariable-dynamic-subset.css">
<link rel="stylesheet" href="https://fonts.googleapis.com/css2?family=JetBrains+Mono:wght@400;500;600;700&family=Noto+Serif+KR:wght@400;600&family=Song+Myung&display=swap">
<link rel="stylesheet" href="../tokens.css"><link rel="stylesheet" href="../ui.css"><link rel="stylesheet" href="../css/<page>.css">
</head>
<body data-page="calendar" data-states="ready:정상 loading:로딩 …">
<a class="skip" href="#main">본문으로 건너뛰기</a>
<header class="mast" data-mast></header>          <!-- optional: created if missing -->
<!-- section.breaking here if the page has a needs-you ticket -->
<section class="wire" data-wire aria-label="수집 시세"></section>  <!-- optional: created after the mast -->
<main id="main"> … <div class="page"> … </div> … </main>
<script src="../states.js"></script><script src="../shell.js"></script>
</body>
```

## Shell API (`shell.js`)

| On `<body>` | Values | Effect |
|---|---|---|
| `data-page` | `home` `calendar` `course` `study` `settings` | Active nav item. Without it there is no shell contract (the wire check is skipped). |
| `data-masthead` | `full` (default on home) · `section` (default elsewhere) · `compact` | `full` is the nameplate with ears. `section` is the inside-page head: a small 조간 linking to 1면, the section name as the page's **h1**, and the edition ear. `compact` is a thin strip with no h1, so the page supplies its own (별책부록). |
| `data-section` | text | Section name. Defaults: 편성표 · `<course> 면` · 별책부록 · 판권. |
| `data-folio` | text | The dateline folio. Defaults to the same names, and 1면 on home. |
| `data-course` | `da` `econ` `fin` `text` `poem` `write` | Marks that course's ticker cell `aria-current` and names the course section. |
| `data-round` | `ready`, or `state:round …` | Pins the round, or maps page states to rounds. Use it when a page state is not a collection state (e.g. study `error:ready draft:ready`). Default: the round with the page state's name, else `ready`. |
| `data-colophon` | `off` | Omits the colophon. |
| `data-state` | set by states.js | The shell re-renders on every change and fires `lms:render` (`detail: {state, round}`) on `document`. |

| Mount point | Rendered from the course/status table |
|---|---|
| `[data-mast]` / `header.mast` | Masthead, edition (조간, or 석간 for a round after 15:00), ears, dateline with run id, and the 야간판 toggle |
| `[data-wire]` / `section.wire` | Wire ticker: six `li.wire-cell[data-course-s]`, sorted needs-you first, plus a `.ci-chip` tally. A failed cell links to the first visible `[data-retry][id]` on the page. An auth cell links to `settings.html?state=takeover`. |
| `[data-press="board"]` | 윤전실 KPI board (`.kpi` ×4, `.bars`) |
| `[data-press="lanes"]` on an `<ol class="gantt">` | One `li.lane[data-course-s]` per course, with labeled `.seg[data-st]` stages, a tail and the now line |
| `[data-press="cards"]` | `.agent-card` for each stopped group (auth / failed) |
| `[data-colophon]` / `footer.colophon` | Colophon (created at the end of `<body>` if missing) |
| `.tabbar` | Phone bottom tabs (created if missing) |
| `#ink-rough` | The SVG filter the stamps use (injected once) |

`window.LMS` exposes `COURSES`, `STAGES`, `TODAY`, `NOW`, `ROUNDS`, `WORD`, `GLYPH`, `round(state)`, `roundName(state)`, `byAttention(round)` and `tally(round)`. Read course data from here. Do not copy it into a page.

## Course and run state contract

- Any element that shows a course's state carries `data-course-s="collected|auth|failed|running|queued|budget"`, and its text (visible or `.sr`) contains the word: 수집됨 · 인증 대기 · 실패 · 수집 중 (or 전사 중) · 대기 · 한도 대기. This is tested.
- Lane stages use `data-st="done|run|pending|stall|broke|skip"`. These are not course states.

## Tokens (`tokens.css`)

| Group | Custom properties |
|---|---|
| Paper | `--paper` `--stock` (원문 clipping stock) `--screen` (agent tint) `--screen-2` (hatch base, bones) `--paper-out` (page paper seen from inside a dark room) |
| Ink | `--ink` `--ink-2` `--ink-3` `--hair` `--hair-2` `--rule` |
| Live (needs-you only) | `--live` `--on-live` `--live-ink` (text on paper) `--live-press` (text in the dark room) |
| States | `--fail` `--fail-ink` `--fail-bg` `--on-fail` `--fail-press` · `--ok` `--ok-press` · `--video` `--on-video` `--video-bg` `--video-press` |
| Marks | `--hatch` (cancellation) · `--mk-core` (highlighter) · `--mk-vocab` `--mk-evid` `--mk-red` (별책부록 only) |
| Press room | `--press-0…3` `--press-hair` `--press-hair-2` `--on-press` `--on-press-2` |
| Type | `--f-display` (Song Myung) `--f-head` `--f-sans` (Pretendard) `--f-serif` (Noto Serif KR) `--f-mono` (JetBrains Mono) `--f-num` · `--w-head` `--tr-head` `--tr-body` |
| Sizes | `--t-nameplate` `--t-breaking` `--t-lead` `--t-lead-sub` `--t-sec` `--t-eb` `--t-h2` `--t-h3` `--t-h4` `--t-deck` `--t-read` `--t-body` `--t-sm` `--t-meta` `--t-min` (12px floor) · `--lh-tight` `--lh-head` `--lh-body` `--lh-read` `--lh-meta` |
| Space and grid | `--s-2…64` · `--page-max` `--gutter` `--col-gap` `--rail-l` `--rail-r` `--rule-w` `--rule-thick` `--target` `--tabbar-h` |
| Shape | `--r-box` (0) `--r-badge` (2px) `--shadow-overlay` (overlays only) |
| Motion | `--dur-micro` `--dur-button` `--dur-icon` `--dur-card` `--dur-modal` `--dur-page` `--dur-reveal` `--dur-ambient` `--stagger` · `--ease-enter` `--ease-exit` `--ease-move` `--ease-float` |
| 별책부록 stock | `--du-*`: canvas, surface, surface-2, line, line-strong, ink ×3, brand-{app,bg,solid,fg,border}, on-brand, ok/warn/bad/info-{bg,solid,fg,border}, on-warn, paper/paper-line/paper-ink/paper-meta, r-sm/md/lg, toc-w 200, read-max 660, margin-w 300 |

Scopes:
- `[data-theme="dark"]` is the 야간판. It is token-complete; QA your page in it.
- `[data-stock="dale"]` rebinds the paper tokens to dale-ui. It is for 별책부록: shared components then render on that stock, with 8px radius and Pretendard heads.
- `.pressroom` / `.colophon` / `.film` / `[data-room="press"]` form the dark room. Inside them the paper tokens point at the press ladder, so components work unchanged.

## Components (`ui.css`)

| Selector | Purpose |
|---|---|
| `.page` | Centered 1440px column with gutters |
| `.stack` `.cluster` (`--gap`) | Vertical / wrapping layout helpers |
| `hr.rule` `hr.rule-double` | 1px rule; 3px + 1px double rule |
| `.meta` `.mono` `time` `.num` `.serif` `.display` `.sr` `.skip` | Text utilities (`time` is mono) |
| `.g .g-{ok,check,auth,fail,x,run,queue,retry,budget,stop,verify,video,doc,due,star,home,cal,book,plug,key,course,arrow,moon}` | Shape glyphs (currentColor) |
| `.mast` `.mast-bar` `.brand` `.mast-nav` `.mast-tools` `.clock` `.ed-toggle` `.mast-title` | Masthead (shell) |
| `.nameplate[data-mode]` `h1.hero-title.np` `.ear .ear-l/.ear-r .ear-k .ear-v .ear-n .ear-u .ear-s` `.np-small` | Nameplate and ears |
| `.dateline` `.folio` `.dl-mid` `.dl-run` | Dateline with folio and double rule |
| `section.breaking > .ticket > .stub + .ticket-body + .ticket-act` | 속보 ticket band (full-bleed). `.stub-k`, `.stub ol li > time + span`, `.stub code` |
| `.breaking.inset` | The same ticket as a box inside a page (e.g. settings takeover) |
| `.live` + `.live-dot` | "속보 · 지금 필요" badge with pulse |
| `.breaking h2` `.brk-deck` `.consequence` | Headline (the largest action text, tested), deck, consequence sentence |
| `.stall > .stall-from + .stall-track > .stall-cap + .stall-to` | Elapsed-wait belt, "2:11 대기". Static: waiting does not move. |
| `.btn-live` | The needs-you button (cream on the band, red elsewhere) |
| `.brk-slim` (inside `.breaking`) | Phone: a sticky slim red bar once the band scrolls away |
| `.wire` `.wire-in[data-all]` `.wire-head` `.wire-k` `.wire-verdict` `.wire-list` `.wire-cell` `.wc-name` `.wc-val` `.wc-act` `.wire-note` | Wire ticker (shell) |
| `.ci-chip` `.ci-dots b[data-course-s]` | Tally chip |
| `.eyebrow` (`.eb-n`, `.eb-s`) | Section eyebrow lockup: 8px bar + Song Myung label |
| `.typo.sec-head` (`h2`, `p`, `.end`) | Big Song Myung section head between double rules |
| `.cols` (`--cols`) | Ruled story columns, 1px ink rules; one column under 720px |
| `.kicker` · `.tag[data-k=cancel|due|video|ok|fail|cand|stale|derived|confirmed]` | Kicker line and its tags |
| `.h-lead` `.h-xl` `.h-l` `.h-m` `.h-s` · `.deck` | Headlines (Pretendard 800, −0.03em) and deck. `.h-lead` steps down under a 속보. |
| `.story` (`.body`, `+ .story`) · `.why` · `.acts` · `.byline .src` | Article block, the agent's reasoning line, action row, byline |
| `.feed .item` | A changed item. **Must** contain `.clip .from` (tested). |
| `.notice` | An LMS notice story. **Must** contain `.clip .from` (tested). Do not use it for other boxes. |
| `blockquote.clip` (`> p`, `.from`) · `.clip-sm` | 원문 clipping: serif on stock, 원문 tab, source byline (source · time · rev · 본문 확인) |
| `blockquote.clip.film` · `.tc` | Video quote on film with sprockets; ▶ timecode chip |
| `mark` | Highlighter on the decisive phrase (what the judgment rests on) |
| `.derived` | Agent-written box on the tint screen (label it 파생) |
| `.stamp` (`.stamp-w`, `.stamp-d`) · `.stamp-sm` · `--stamp-delay` | Ink stamp for 휴강 / 미제출, textured and off-register |
| `.cand` `.cand-stamp` `.cand-t` | 후보: an unconfirmed date in a dashed box |
| `.dday > .dd[data-hot|data-over] > .dd-n (.d .sg .nn) + .dd-t + .ticks (i.on) ` · `.dd-note[data-why]` | 마감 시세. Inverted D-1, hollow overdue numerals, ticks where `.on` = days gone |
| `.corr[data-tone=quiet]` `.corr-h` `.corr-b` `.corr-run` | 알립니다 corrections box (gold = something failed; quiet = notice) |
| `.ednote` `.ed-label` `.ed-meta` `.ed-say` `sup.fn > a` `.ed-gap` | Editor's note with footnotes linked to index items |
| `.index ol > li > a` `.ix-n` `.ix-t` `.ix-k` `.index-foot` | Front index of changes (Song Myung numerals) |
| `figure.photo` `.reveal-wrap` | Photo frame; the clip reveal on load |
| `.week` (`--from` `--span`) `.week-axis span[--h]` `.event[--s --d][data-cancelled|data-proposed]` `.ev-lbl` `.ev-flag[data-src|data-course-s]` `.now-line[--t]` | Day strip (hours across, a list on phones) |
| `.week[data-axis=y]` (`--days` `--hour-h`) `.week-times` `.week-day` | Week grid (hours down) for 편성표 |
| `.pressroom` `.pr-head` `.pr-run` `.pr-log` | 윤전실 section |
| `.board` `.kpi` (`.kpi-k` `.kpi-n` `.kpi-s`, `[data-needs]`) `.bars i[--v|data-unknown]` | Header numbers |
| `.gantt` `.gantt-axis` `.lane[data-course-s]` `.lane-head` `.stages` `.seg[data-st]` `.lane-tail` `.bar[data-st]` `.run` `.today` | Press lanes |
| `.belt` (`[data-cut]` `[data-idle]`) `.orb` `.think` | Running belt, breathing orb, "인쇄 중" pill (moving = working) |
| `.pr-cards` `.agent-card[data-course-s]` `.model` `.status` `.sub-col (.now)` `.pipeline` `.pipe-card[data-st]` | Press cards; step trail; stage pipeline (also usable on paper, e.g. 제작 공정) |
| `.btn` (outline) `.btn-ink` `.btn-quiet` `.btn-sm` `.btn-lg` `[disabled]` `a[aria-disabled]` | Square buttons (12px 20px) |
| `.hold` `.fill` `.hold-label` `[data-done]` | Hold-to-confirm, irreversible actions only (timer in states.js) |
| `.tabs [role=tab][aria-selected]` `.num` | Tabs (pair each with `role=tabpanel` + `aria-labelledby`; tested) |
| `.chips` `.chip[aria-pressed]` | Filter chips |
| `.note[data-tone=fail|ok|video]` `.note[data-needs]` `.grow` | Quiet notices; `data-needs` makes one needs-you |
| `.sk` (`.h` `.xl` `.block` `.w20…w80`) | Skeleton bones |
| `.empty` `img.engraving` | Empty state; the engraving multiplies on paper and inverts at night |
| `dialog` `.acts` · `[popover]` | Overlays (the only shadows) |
| `.field` `label` `input` `.hint` `.error` (`:user-invalid`) | Form field |
| `dl.box > .metric > dt + dd.val` (`--n`) | Box score (52:10 / 6 / 1) |
| `.colophon.footer-editorial` `.top` `.logo-row` `.footer-cols` `.footer-meta` `.v-*` | Colophon (shell) |
| `.tabbar` | Phone tabs (shell) |
| `.review` | Design-review bar (states.js). Not product UI. |

## Do not

- Do not reference `var(--live…)` outside a needs-you selector, write the live hex, or alias it in a token (tested §10). Needs-you markers are `.breaking`, `.stall`, `.live`, `.btn-live`, `[data-needs]` and `[data-course-s="auth"|"budget"]`.
- Do not set Korean text under 12px. This includes `::before`/`::after` content (tested §9).
- Do not make any headline larger than the 속보 headline while a 속보 is visible (tested §11).
- Do not write hex in page CSS; use tokens. Do not give courses identity hues: a hue reports a state, never a course.
- Do not use rounded corners on newsprint (badges are 2px), shadows (except dialog and popover), gradients other than hatch, highlighter and stripe patterns, glow, purple (outside the 별책부록 stock), emoji, or decorative English micro-labels.
- Do not put Song Myung on content: it is for nameplates, section heads, day heads, stamps and index numerals only.
- Do not phrase actions or states in the metaphor. Write "직접 로그인 이어받기" and "인증 대기", never "출입증 재발급".
- Do not make attendance a headline. Do not decide from a title: show the body clipping with the decisive phrase in `mark`. The agent drafts; the student submits.
- Do not add scroll-linked motion. All motion must stop under `prefers-reduced-motion` (ui.css does this globally).
- Do not put a second `h1` on the page when the masthead is in `full` or `section` mode.
