# ui-library/product — LMS-BOT final UI (v1)

These are the product screens built from this library. The reference demos one level up (`../index.html`, `../css/`, `../react/`) are left unchanged. Rationale, token reasons, screen specs, state matrix and conflicts are in `docs/design/ui/UI_DESIGN.md`.

Open `index.html` (the demo flow map) in a browser. It needs no build step. Fonts load from jsDelivr (Pretendard) and Google Fonts (Noto Serif KR, JetBrains Mono).

| File | What |
|---|---|
| `tokens.css` | Final tokens. Each changed or added value has a one-line reason (`Δ` changed, `+` added, `kept`). |
| `ui.css` | Components. Each block names the library asset it derives from. |
| `shell.js` | Sidebar, mobile course strip and tab bar, rendered from one course/status table so every screen shows the same collection state. |
| `states.js` | Design-review harness: `body[data-states]` lists the variants, `data-when` shows blocks per state, and `?state=`/`?theme=dark` select one. Not product logic. |
| `screens/home.html` | 오늘: needs-you, today strip, what changed, deadlines, run receipt (6 states) |
| `screens/calendar.html` | Week grid: cancellations, video-sourced items, candidate tray, evidence (6 states) |
| `screens/course.html` | Course detail: lecture pipeline, key segments, transcript, notices (7 states) |
| `screens/study.html` | Study page per study-page-builder / dale-ui (5 states) |
| `screens/settings.html` | Connection, takeover, keys (state only), usage, quiet attendance, gateway log (7 states) |
| `assets/` | Three generated spot illustrations; prompts and provenance in `assets/PROMPTS.md` |
| `screenshots/` | Every state at 1440×900, one phone shot per screen at 390 @2×, dark mode for home and study |
| `tests/contrast.test.mjs` | WCAG contrast of 46 token pairs (light + dark) |
| `tests/screens.test.mjs` | Opens every screen × state in Chromium and checks that each variant renders, statuses are labeled, no credential value is in the DOM, there are no errors, and the page fits 390px. `--shots` refreshes the screenshots. |

All data is synthetic. Nothing here connects to an LMS, submits, takes attendance or writes a calendar.
