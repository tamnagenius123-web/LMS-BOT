<!-- Model-generated survey record (batch  of 3), produced 2026-11-29 by a delegated read of ui-library/awesome-design-md/design-md/*/DESIGN.md. Values are quoted from those files; verdicts are the surveying agent's. UI_DESIGN.md cites the original files directly for every claim it relies on — this file is the route map, not the evidence. -->

# Survey C — brand DESIGN.md fit for the LMS-BOT student dashboard

Source: `/home/user/LMS-BOT/ui-library/awesome-design-md/design-md/<brand>/DESIGN.md` (read-only). 28 brands, replicate → zapier.
Method: per brand, read YAML frontmatter (`description`, `colors`, `typography`, `rounded`, `spacing`, status-like `components`) and body sections Semantic, Spacing System, Border Radius Scale, status/badge/table/list components, Do's / Don'ts, Known Gaps. Six files (runwayml, sanity, spotify, starbucks, tesla, theverge) have no YAML frontmatter; for those, values come from the markdown tables/sections. Values are quoted as written; "not stated" means the file does not give it.

Product lens: Korean-language, status-heavy (collected / awaiting-auth / failed per course), reading-heavy (announcements, transcripts, long study pages), not marketing, not entertainment.

---

### replicate
- **canvas**: light — `canvas: #f9f7f3` (cream); `surface-card: #ffffff`; dark code wells `surface-dark: #202020`
- **accent discipline**: 1 chromatic accent — `primary: #ea2804` (deep `#c01f00`). Rule: "Reserve `{colors.primary}` for the primary CTA, the home hero band, and inline links — three roles, nothing else." / "Orange is the only accent; semantic green and focus blue are functional, not decorative."
- **semantic/status**: success `badge-success: #2b9a66` ("inline success badges and 'running' status pills"); focus `ring-focus: rgba(59,130,246,0.5)`. No warning/danger/info defined.
- **radius**: none 0 / xs 4 / sm 6 / md 10 / lg 16 / full 9999px
- **body type**: `body-md` basier-square 16px / 1.5 (body-sm 14px/1.43, caption 12px/1.33); display rb-freigeist-neue; code jetbrains-mono
- **density**: medium inside cards, airy between bands — 4px base; card padding 16px (`model-card`), sections 96px, band 160px. "Inside cards, the system tightens to 16–32px so model thumbnails, statuses, and metadata sit in a compact list-of-cards rhythm."
- **state communication**: `badge-status` (success bg, on-dark text, caption, full radius, `4px 10px`) "status pill … bottom-left" on model cards; `badge-tag` neutral. Only success state exists. Known Gaps: "Dashboard / billing / API key management surfaces are not extracted."
- **fit**: partial — the warm cream reading canvas and one-accent rule suit long study pages, but only a success status exists and the 72–128px display type is marketing-scale.
- **borrowable**: "Orange is the only accent; semantic green and focus blue are functional, not decorative." (brand accent kept separate from status color)

### resend
- **canvas**: dark — `canvas: #000000`; `surface-card: #0a0a0c`, `surface-elevated: #101012`
- **accent discipline**: brand accent is white (`primary: #fcfdff`); 5 atmospheric accents `accent-orange #ff801f`, `accent-yellow #ffc53d`, `accent-blue #3b9eff`, `accent-green #11ff99`, `accent-red #ff2047` with glow variants. Rule: "Use `{colors.accent-*-glow}` tokens as low-opacity radial atmospheric washes — never as solid surfaces." / "White is the brand on black — accents are atmospheric only."
- **semantic/status**: success `accent-green #11ff99` ("success status dots"); error `accent-red #ff2047` ("inline error red"); link/info `accent-blue #3b9eff`; yellow `#ffc53d` is highlight, not warning. No warning defined.
- **radius**: none 0 / xs 4 / sm 6 / md 8 / lg 12 / xl 16 / full 9999px
- **body type**: `body-md` ABC Favorit 16px / 1.5; UI Inter (body-sm 14px/1.43, caption 12px/1.5); display Domaine Display; code Geist Mono 13px/1.6
- **density**: airy — card padding 32px, section 96px, band 128px; input 40px tall
- **state communication**: `status-dot` (accent-green, full, 8px) "Inline indicator next to 'Status: Operational'"; `badge-pill` neutral. Known Gaps: "Logged-in dashboard surfaces (API keys, sending logs, audience management) are out of scope."
- **fit**: reject — pure-black canvas with glow washes and 76–96px serif headlines is a marketing mood, hostile to long Korean reading sessions.
- **borrowable**: `status-dot` — "backgroundColor={colors.accent-green}, rounded={rounded.full}, size=8px" next to a text label (dot + word, not color alone)

### revolut
- **canvas**: both — `canvas-dark: #000000` (storytelling) / `canvas-light: #ffffff` (catalogue); `surface-soft: #f4f4f4`
- **accent discipline**: 1 brand accent `primary: #494fdf` plus 11 illustration accents (`accent-teal #00a87e`, `accent-pink #e61e49`, …). Rule: "Reserve `{colors.primary}` for the featured plan card and the brand wordmark — the cobalt should feel like a deliberate stamp"; "Don't use accent colours … as button surfaces. They live inside illustrations only."
- **semantic/status**: success `accent-light-green #428619` / text `accent-green-text #006400`; caution/pending `accent-yellow #b09000`; warning `accent-warning #ec7e00`; danger `accent-danger #e23b4a` / error text `accent-deep-red #8b0000`; link `#376cd5`.
- **radius**: none 0 / sm 8 / md 12 / lg 20 / xl 28 / full 9999px
- **body type**: Inter `body-md` 16px / 1.5 (body-sm 14px/1.43, caption 13px/1.4); display Aeonik Pro
- **density**: airy — card padding 32px, block 80px, section 88px, band 120px; pill chip 36px
- **state communication**: `badge-feature` ("'New', 'Most popular' badges"), `badge-tag` neutral; "caution / pending state in product mockups" (yellow). No alert/table component; Known Gaps: "Logged-in app surfaces (transactions, transfers, account settings) are out of scope."
- **fit**: partial — it has the fullest semantic ladder in this batch (pending yellow vs warning orange vs danger), but the 80–136px display, 20px cards and black storytelling bands are brochure-grade.
- **borrowable**: separate pending vs. warning tones — `accent-yellow #b09000` "caution / pending state" vs `accent-warning #ec7e00` (maps to awaiting-auth vs failed)

### runwayml (no YAML frontmatter; values from markdown)
- **canvas**: dark — Runway Black `#000000` primary page background; light sections Near White `#fefefe` / Cool Cloud `#e9ecf2`; Dark Surface `#1a1a1a` cards
- **accent discipline**: 0 chromatic accents. Rule: "Don't add decorative colors to the interface — the only color comes from photography"; gradients "None in the interface."
- **semantic/status**: none defined
- **radius**: Sharp 4px (buttons) / Subtle 6px / Comfortable 8px (containers, image cards) / Generous 16px ("Alert-style containers, featured elements"); "Don't use pill-shaped radius"
- **body type**: abcNormal 16px, lh 1.30–1.50 (Body / Button); single family ("Don't use more than one typeface"); "Don't use body line-height above 1.50"
- **density**: medium — 8px base; component gaps 16–24px; section spacing "generous (48–78px)"; "Nearly every size uses line-height 1.0–1.30 — even body text is relatively compressed."
- **state communication**: only "16px for alert-style containers" and elevation row "Bordered (Level 1) | `1px solid #27272a` | Alert containers only". No badges/tables/empty states.
- **fit**: reject — photography-as-UI with zero functional color leaves no channel for collected/awaiting-auth/failed and its tight 1.3 body leading is poor for Korean long-form.
- **borrowable**: "Bordered (Level 1) | `1px solid #27272a` | Alert containers only" (reserve the bordered container for alerts)

### sanity (no YAML frontmatter; values from markdown)
- **canvas**: dark — Sanity Black `#0b0b0b`; Dark Gray `#212121` elevated; Light Gray `#ededed` inverted sections
- **accent discipline**: 2 working accents — Sanity Red `#f36458` (CTA) and Electric Blue `#0052ef` ("The universal hover/active state color"); plus Light Blue `#55beff`/`#afe3ff`, Neon Green, Magenta. Rule: "Don't mix the coral-red CTA with the electric blue interactive color in the same element"; "maintain pure neutral discipline with no warm/cool tinting".
- **semantic/status**: error Error Red `#dd0000` ("Destructive actions, validation errors, and critical warnings"); success Neon Green `color(display-p3 .270588 1 0)` / sRGB `#19d600`; GPC Green `#37cd84` (privacy indicator); focus `#0052ef`. No warning/info distinct from error.
- **radius**: radius-xs 3px / sm 4–5px / md 6px / lg 12px / pill 99999px; "Don't apply border-radius between 13px and 99998px"
- **body type**: waldenburgNormal Body 16px / 1.50 (Body Small 15px/1.50, Caption 13px); code IBM Plex Mono 15px/1.50; CJK fallback `Helvetica, Arial, Hiragino Sans GB, … Microsoft YaHei`
- **density**: medium — 8px base; card internal 24px; within sections 16–32px "creating dense information clusters separated by generous voids"; sections 64–120px
- **state communication**: Badges / Pills: Neutral Subtle (`#ffffff` bg, `#0b0b0b` text, 8px pad, 13px, 99999px) and Neutral Filled. "IBM Plex Mono uppercase for technical labels, tags, and system metadata." No alert/table/empty-state guidance.
- **fit**: partial — structured, achromatic neutral scale and a one-color interactive rule fit, but the near-black canvas and uppercase mono labels don't transfer to Korean reading-heavy pages.
- **borrowable**: "Apply Electric Blue (`#0052ef`) consistently as the universal hover/active state across all interactive elements" (one interaction color, separate from status colors)

### sap
- **canvas**: light — `canvas: #ffffff`; `chrome: #f5f6f7`; `band: #eaecee`, `band-blue: #ebf8ff`, `band-lavender: #f7f4ff`
- **accent discipline**: 1 accent — `primary: #0057d2` (deep `#0040b0`); `navy #022879` and `sky #6bc0ff` scoped. Rule: "Keep `{colors.primary}` for things that act — buttons, inline links, the active tab — and let everything else stay neutral." / "Don't introduce a second accent hue."
- **semantic/status**: none defined (Semantic section lists only `hairline #475e75`)
- **radius**: none 0 / sm 4 / md 8 / lg 12px. "Nothing on this site is a pill."
- **body type**: 72 Brand Variable `body` 18px / 27px (1.5); `list-item` 15px / 21px weight 350; `caption` 14px / 21px; body-lg 20px/30px
- **density**: dense inside bands, airy between — fine sub-steps 2/3/8/9/10/12/15/16px; "Controls sit at the tight end: `button-primary` pads `12px 14px`"; `list-item` height 38; "Within a band the spacing tightens considerably"
- **state communication**: illustrative kit only — `ex-data-table-cell` ("subhead headers over caption cells and hairline row rules", padding 12px 16px), `ex-app-shell-row` ("active state is marked by the same blue the active product tab uses"), `ex-toast` (rounded md, 12px 16px), `ex-empty-state-card` ("An empty-state frame at `{rounded.lg}` with `{spacing.huge}` of room"). No status colors.
- **fit**: strong — an application-frame design (quiet chrome, white canvas, 38px list rows, hairline tables, one action blue) is the closest structural match for a status-and-reading dashboard, though status colors must be added.
- **borrowable**: "`{typography.list-item}` at 350 and `{typography.nav-link}` at 400 are the same size on purpose" / "Set headings in true `{colors.ink}` black and step body copy down into `{colors.ink-body}` slate. The hue shift carries the hierarchy." (hierarchy by weight/hue, not size)

### sentry
- **canvas**: both — `surface-canvas-dark: #1f1633` (marketing) / `surface-canvas-light: #ffffff` ("Pricing, contact, and dense-reference page background")
- **accent discipline**: 2 accents — `accent-lime: #c2ef4e`, `accent-pink: #fa7faa` (plus violets `#6a5fc1`, `#422082`, `#79628c`). Rule: "Reserve `{colors.accent-lime}` for keyword-highlight chips inside display headlines and the footer squiggle divider — never use it as a button background, never as body text."
- **semantic/status**: none defined beyond focus — `ring-focus: #9dc1f5` in YAML (body says `rgba(59,130,246,0.5)`, "the only blue in the system")
- **radius**: xs 4 / sm 6 / md 8 / lg 10 / xl 12 / xxl 18 / full 9999px; xs 4px for "Badges, status pills"
- **body type**: Rubik `body-md` 16px / 1.5 w500 ("Default UI body, table cells, form labels"); `body-lg` 16px / 2.0 (marketing); caption 14px/1.43; `micro-cap` 10px/1.8 "Status labels, badge text"; code Monaco
- **density**: medium — 8px base; card 32px, compact badge groups 16px; section 96px. "hero and feature surfaces are spacious, transactional surfaces are dense."
- **state communication**: `pill-neutral-dark` "small status / category pill" (4px 8px, rounded 4px); no status colors, no alert/table spec beyond "Pricing-table dividers" (`hairline-cloud #e5e7eb`).
- **fit**: partial — the "marketing reads like prose, the product reads like a log" two-leading rule is useful, but mascots, lime/violet and uppercase buttons are personality-first, and despite being an error-monitoring brand it defines no status palette.
- **borrowable**: "Default body line-height to 1.5 on functional UI surfaces and 2.0 on marketing surfaces — the difference is intentional." (separate leading for scan views vs reading views)

### shopify
- **canvas**: both — `canvas-night: #000000` (cinematic marketing) / `canvas-light: #ffffff` and `canvas-cream: #fbfbf5` (transactional)
- **accent discipline**: primary is black (`primary: #000000`); 2 pastel accents `aloe-10: #c1fbd4`, `pistachio-10: #d4f9e0`. Rule: "Reserve `{colors.aloe-10}` and `{colors.pistachio-10}` for the light track only"; "Don't put aloe / pistachio greens behind type — they're surface fills, not text colors."
- **semantic/status**: none defined (aloe/pistachio "signal commerce, growth, transactional success" but are not status tokens)
- **radius**: xs 4 / sm 5 / md 8 / lg 12 / xl 20 / pill 9999px
- **body type**: Inter Variable `body-md` 16px / 1.5 w420 (caption 14px/1.49 w500); display NeueHaasGrotesk Display at weight 330
- **density**: airy on marketing, medium on transactional — "Section padding: 64–128px on cinematic marketing pages … collapses to ~48px on transactional pages where density takes priority"; card 32px
- **state communication**: `pill-tag-mint`, `pill-tag-shade` (category tags, `4px 12px`, pill); `hairline-light #e4e4e7` "table dividers". No status/alert/empty states.
- **fit**: reject — two-track cinematic-black vs cream commerce with thin 330-weight display and pill-only buttons gives no status vocabulary for collection failures.
- **borrowable**: "collapses to ~48px on transactional pages where density takes priority" (tighten section spacing on working views)

### slack
- **canvas**: light — `canvas: #ffffff`; `canvas-cream: #f4ede4`, `canvas-lavender: #f9f0ff`; aubergine band `#4a154b`
- **accent discipline**: 1 brand accent `primary: #4a154b` + link `link-blue: #1264a3`. Rule: "Reserve `{colors.primary}` aubergine for filled CTAs, the featured pricing tier, and the closing aubergine band — it's the brand's chromatic monotheism." / "Don't add a third accent color to the system — the aubergine + blue link combination is exhaustive."
- **semantic/status**: error `semantic-error: #cc4117` ("Form error and destructive-action color"); success `semantic-success: #007a5a` ("Inline success indicators"). No warning/info.
- **radius**: xs 2 / sm 4 / md 8 / lg 12 / xl 16 / xxl 48 / pill 90px; xs 2px "Hairline tags, status pills (rare)"
- **body type**: Salesforce-Sans `body-md` 16px / 1.55 (caption 14px/1.43); display Salesforce-Avant-Garde
- **density**: medium — 8px base, tokens 4–28px; sections 64–96px marketing, "tightens to 48px on transactional pages"; pricing card 32px; buttons padded `14px 28px` ("over-padded")
- **state communication**: elevation level 3 `box-shadow: rgba(0,0,0,0.2) 0 1px 10px 0` for "Toast / notification chrome"; `card-stat` "Holds a single percentage/number with a small caption underneath"; hairline `#e6e6e6` "table dividers". No badge-status spec.
- **fit**: partial — calm white canvas, 1.55 body leading and an explicit success/error pair suit reading and status, but the marketing file stops at pricing pages and the over-padded pills waste dashboard space.
- **borrowable**: `semantic-success: #007a5a` / `semantic-error: #cc4117` — a dark, AA-friendly success/error pair kept separate from the brand aubergine

### spacex
- **canvas**: dark (marketing) — `canvas-night: #000000`; shop/light `canvas-light: #ffffff`, `canvas-cool: #f0f0fa`
- **accent discipline**: 0 chromatic accents. Rule: "Don't introduce brand accent colors — black, white, and photography are the entire palette."
- **semantic/status**: none defined (only `link-blue-fallback: #0000ee`)
- **radius**: xs 4 / sm 8 / md 16 / pill 32 / full 9999px
- **body type**: D-DIN `body-md` 16px / 1.5 (`body-lg` 16px / 1.7, caption 13.008px / 1.5); display D-DIN-Bold uppercase
- **density**: airy — "full-viewport bands on marketing … the photograph IS the section"; shop sections 48–64px; ghost pill padding 18px 24px
- **state communication**: not covered
- **fit**: reject — uppercase-only DIN display, photo-as-section bands and no status color are the opposite of a scan-in-seconds Korean dashboard (uppercase is meaningless for Hangul).
- **borrowable**: -

### spotify (no YAML frontmatter; values from markdown)
- **canvas**: dark — Near Black `#121212`; Dark Surface `#181818`; Mid Dark `#1f1f1f`; cards `#252525`
- **accent discipline**: 1 accent — Spotify Green `#1ed760` (border variant `#1db954`). Rule: "Apply Spotify Green (`#1ed760`) only for play controls, active states, and primary CTAs" / "Don't use Spotify Green decoratively or on backgrounds — it's functional only".
- **semantic/status**: error Negative Red `#f3727f` (`--text-negative`); warning Warning Orange `#ffa42b` (`--text-warning`); info Announcement Blue `#539df5` (`--text-announcement`). No separate success (green is brand).
- **radius**: 2px badges / 4px inputs / 6px cards / 8px sections, dialogs / 10–20px panels / 100px, 500px, 9999px pills / 50% circle
- **body type**: SpotifyMixUI Body 16px / "normal"; Caption 14px; Small Bold 12px/1.50 "Tags, counts"; Badge 10.5px/1.33; fallback stack includes `Hiragino Sans, Hiragino Kaku Gothic ProN, Meiryo`
- **density**: dense — "Spotify packs content densely — playlist grids, track lists, and navigation are all tightly spaced"; "This is an app, not a marketing site."; scale 1–20px
- **state communication**: semantic text tokens for error/warning/info states; badge radius 2px; shadows Heavy `rgba(0,0,0,0.5) 0px 8px 24px` for "Dialogs, menus, elevated panels". No list/table/empty-state spec.
- **fit**: partial — a real dense app with a complete negative/warning/info text triad, but dark-only immersion and "Don't use relaxed line-heights" conflict with long Korean reading.
- **borrowable**: "Announcement Blue (`#539df5`): `--text-announcement`, info states" — a dedicated *announcement* semantic role (maps directly to 공지) alongside `--text-negative` / `--text-warning`

### starbucks (no YAML frontmatter; values from markdown)
- **canvas**: light — Neutral Warm `#f2f0eb` ("primary page canvas") / Ceramic `#edebe9`; cards White `#ffffff`; House Green `#1E3932` bands
- **accent discipline**: 4-tier brand green (`#006241` headings, `#00754A` CTAs, `#1E3932` deep bands, `#2b5148` decorative) + Gold `#cba258`. Rule: "Map the green tiers to their intended surface role"; "Don't use Gold as a general-purpose accent — it's a Rewards signal only".
- **semantic/status**: error Red `#c82014`; warning Yellow `#fbbc05` ("Warning state, legacy brand touch"); valid tint Green Light `#d4e9e2` at 33%; invalid tint Red Tint `hsl(4 82% 43% / 5%)`. No info.
- **radius**: 12px cards/modals (`--cardBorderRadius`) / `12px 12px 0 0` feedback tab / 50px all buttons / 50% circles
- **body type**: SoDoSans Body 16px / 1.5 (24px); Body Large 19px / ~1.75; Small 14px / 1.5; Micro 13px / 1.5; text `rgba(0, 0, 0, 0.87)`
- **density**: medium — rem scale 4–64px; "`1.6rem` (16px) appears across every page as the default outer gutter, card padding baseline"; section-to-section 48px
- **state communication**: Rewards Status Cards ("Numbered 'Level' badge", status title 600); form valid/invalid field tints; Ingredients / Nutrition Table — "label/value rows … separated by a `1px solid #e7e7e7` hairline", "'Not available for this item' placeholder text block". Known Gaps: "Form error-state full styling … not exhaustively extracted".
- **fit**: partial — warm canvas, tinted valid/invalid fields and the label/value table with an explicit "not available" placeholder are useful, but four brand greens would collide with a green "collected" status and the pill/Frap retail chrome is off-domain.
- **borrowable**: Nutrition table pattern — "label (14/400) on the left, value … on the right, separated by a `1px solid #e7e7e7` hairline" with a "'Not available for this item' placeholder" (good for per-course metadata and explicit empty values)

### stripe
- **canvas**: light (marketing) — `canvas: #ffffff`, `canvas-soft: #f6f9fc`, `canvas-cream: #f5e9d4`; "the dashboard track flips polarity to a familiar dark-app shell" (`ink #0d253d` / `brand-dark-900 #1c1e54`)
- **accent discipline**: 1 CTA accent `primary: #533afd`; ruby `#ea2261`, magenta `#f96bee`, lemon `#9b6829` only in gradient mesh / mockup dots. Rule: "Reserve `{colors.primary}` for filled CTAs and inline link emphasis — it should appear sparingly, one filled button per band." / "Don't add new accent colors outside the documented gradient stops".
- **semantic/status**: none defined — "The brand does not use a separate semantic color palette in the marketing system — error / success states live in dashboard-product UI specifically."
- **radius**: xs 4 ("Hairline tags, table chrome") / sm 6 / md 8 ("Compact cards, alerts") / lg 12 / xl 16 / pill 9999px
- **body type**: sohne-var `body-md` 15px / 1.4 w300 (`body-lg` 16px/1.4; `body-tabular` 14px/1.4 with `tnum`; caption 13px/1.4)
- **density**: medium — "Section padding: 64–96px on marketing surfaces; 32–48px on dashboard / product surfaces"; card 32px, dashboard mockup 24px; button `8px 16px`
- **state communication**: `pill-tag-soft` (subdued indigo tag); hairline `#e3e8ee` "1px borders on cards and tables"; `ink-mute #64748d` "table labels"; alerts get `rounded.md` 8px. No status palette.
- **fit**: partial — quiet white canvas, 1px hairline tables and tabular figures suit deadline/count columns, but weight-300 Sohne at 1.4 leading is too thin and tight for Korean body text and no status colors exist.
- **borrowable**: "Use `font-feature-settings: \"tnum\"` on every money / numeric cell." (tabular figures for dates, D-day counts, progress numbers)

### supabase (YAML frontmatter fails to parse; values read from raw text)
- **canvas**: light — `canvas: #ffffff`, `canvas-soft: #fafafa`; `canvas-night: #1c1c1c` for code blocks / mockups / featured tier
- **accent discipline**: 1 accent — `primary: #3ecf8e` (deep `#24b47e`, soft `#4ade80`). Rule: "Reserve `{colors.primary}` emerald for filled CTAs and the wordmark accent — it should appear sparingly." / "Accent Pink / Crimson / Indigo / Tomato: Reserved for integration logos and rare chart highlights, never as system colors."
- **semantic/status**: none defined as semantic; `accent-yellow: #ffdb13` "Chart accent / status indicator only"; `accent-tomato: #ff2201` logos/charts only.
- **radius**: xs 4 / sm 6 (buttons, "the brand's signature button radius") / md 8 ("Compact cards, alerts") / lg 12 / xl 16 (modals) / full 9999px
- **body type**: Circular `body-md` 16px / 1.5 (body-lg 18px/1.55; caption 13px/1.45; micro 12px/1.45); code system mono
- **density**: medium — 8px base; sections 64–96px; card 32px; "dense product UI mockups composited above the hero"
- **state communication**: `pill-tag-green` ("'new' or featured indicators"), `pill-tag-soft` neutral; hairline `#dfdfdf` "1px borders on cards and tables"; "Ink Faint (`#b2b2b2`): Disabled / placeholder text". No alert/empty/error spec.
- **fit**: partial — the near-monochrome white canvas with square-ish 6px controls and a calibrated grey ladder is a clean base, but it defines no status palette and its "new" pill uses the same green as the CTA.
- **borrowable**: "Use `{rounded.sm}` 6px for buttons — square-ish radii, never pill-shaped." (compact controls for a dense dashboard)

### superhuman
- **canvas**: both — dark indigo hero (`primary: #1b1938`) then white body `canvas: #ffffff` / `canvas-soft: #fafaf8`; closing band `surface-teal-deep: #0e3030`
- **accent discipline**: indigo `#1b1938`, violet-soft `#c9b4fa`, teal `#0e3030`/`#155555`. Rule: "Don't introduce additional accent colors beyond indigo, violet-soft, teal, and the off-warm-greys."
- **semantic/status**: none defined
- **radius**: xs 4 / sm 6 / md 8 (buttons, "rounded rectangle, never pill") / lg 12 / xl 16 / full 9999px
- **body type**: Super Sans VF `body-md` 16px / 1.5 w460 (body-lg 18px/1.5 w540; caption 14px/1.4)
- **density**: medium — 8px base; sections 64–96px (teal band 96–128px); card 32px, feature rows 24px; "pricing is sober and dense"
- **state communication**: not covered (only `pill-tab-light` category tabs and `card-feature-row`)
- **fit**: reject — an editorial newsletter-style marketing page (portrait hero, mandatory teal closing band) with no status vocabulary; the warm-grey body ink is the only transferable piece.
- **borrowable**: "Don't render body text in pure black — the warm grey `#292827` is part of the brand." (off-black body ink for long reading)

### tesla (no YAML frontmatter; values from markdown)
- **canvas**: light — White Canvas `#FFFFFF`; Light Ash `#F4F4F4` alternate; Carbon Dark `#171A20` text/overlays
- **accent discipline**: 1 accent — Electric Blue `#3E6AE1`. Rule: "Use Electric Blue (`#3E6AE1`) exclusively for primary CTAs — never for decorative purposes" / "the palette is intentionally monochrome-plus-one".
- **semantic/status**: none — "Tesla's marketing site avoids semantic color coding (no green/red/yellow status indicators). Error, success, and warning states follow standard browser defaults in form contexts"
- **radius**: 0px default / 4px buttons / ~12px category cards / 50% carousel dots
- **body type**: Universal Sans Text Body 14px / 20px (1.43); display Universal Sans Display; "Use text larger than 40px on the web" listed under Don't
- **density**: airy — "each section is a full viewport height … you can only see one 'message' at a time"; 8px base, card gap ~16px
- **state communication**: not covered; only "Below-fold sections use lazy loading, rendering as blank white until scrolled into view"
- **fit**: reject — one-message-per-viewport gallery pacing and an explicit refusal of status colors directly contradict "see what changed today in seconds".
- **borrowable**: - (the only transferable idea is weak: its Don't list says "Add borders to cards or containers — separation is achieved through spacing, not lines")

### theverge (no YAML frontmatter; values from markdown)
- **canvas**: dark only — Canvas Black `#131313` ("There is no light mode."); Surface Slate `#2d2d2d`
- **accent discipline**: 2 "hazard" accents — Jelly Mint `#3cffd0`, Verge Ultraviolet `#5200ff` — plus tile palette (yellow, pink, orange, blue, purple) and link-hover `#3860be`. Rule: mint "applied sparingly to the most important element on screen"; "Don't let mint and ultraviolet appear as background washes — they're hazard accents, not canvas tints."
- **semantic/status**: focus `#1eaedb` ("Keyboard focus only"); pressed Dim Gray `#8c8c8c`; error = ultraviolet — "Error: border turns `#5200ff` (ultraviolet — used as error/alert accent here, not the usual red)". No success/warning.
- **radius**: 2 / 3 / 4 / 20 / 24 / 30 / 40px / 50% — "Eight discrete radius values"
- **body type**: PolySans Body Relaxed 16px / 1.60 w500 ("Long-form reading body"); Body Compact 13px/1.60; serif FK Roman Standard 16px/1.30; display Manuka 60–107px
- **density**: medium — sections 32–64px; "StoryStream items themselves are tighter — 12–16px gaps"; card 20–32px
- **state communication**: StoryStream Rail — "A vertical dashed or solid rule (1px `#3d00bf` or `#ffffff`) runs along the left edge of each item", "Timestamps sit on the left rail in PolySans Mono 11px", entries "separated … by 12–16px vertical gap". Error via ultraviolet border. No badges/alerts/empty states.
- **fit**: reject — a dark-only "club night meets tech tabloid" palette with saturated rave-flyer tiles and uppercase mono kickers is explicitly entertainment-loud; only the timeline structure transfers.
- **borrowable**: StoryStream timeline — "Vertical rail line … Mono timestamp on the left … Stacked vertically with 12–16px gap, the rail continuing between them" (a "today's changes" feed pattern, re-skinned light)

### together.ai
- **canvas**: both — `canvas: #ffffff` (product, pricing, docs) alternating with `canvas-dark: #010120` (hero, research)
- **accent discipline**: primary is black `#000000`; 4 decorative accents `accent-orange #fc4c02`, `accent-magenta #ef2cc1`, `accent-periwinkle #bdbbff` (fixed gradient) + `accent-mint #c8f6f9`. Rule: "Pair the brand gradient … at hero scale only. The gradient is the brand chrome; never shrink to icon size." / "Don't introduce a fifth accent colour."
- **semantic/status**: none defined — "No explicit error red, success green, or warning yellow is documented here — adopting framework defaults is appropriate."
- **radius**: none 0 / xs 3.25 / sm 4 ("The brand's canonical radius — buttons, badges, cards, data-table rows, stat tiles") / md 8 / full 9999px (chat orb only)
- **body type**: The Future `body-md` 16px / 20.8px (1.3); body-lg 18px/23.4px; caption 14px/19.6px; labels PP Neue Montreal Mono 11px uppercase
- **density**: dense in data, airy between bands — section 80px; "Inside pricing data tables, the brand keeps rows tight (`{spacing.md}` 12 px vertical) — the table reads more like a sheet than a marketing component."
- **state communication**: `data-table-row` (`rgba(0, 0, 0, 0.08)` border, padding 12px 16px), `data-table-header` (mono-caps eyebrow), `toggle-pill-group` segmented control, `badge-neutral`, `ex-app-shell-row` ("Active state uses brand primary as a left-edge indicator bar"), `ex-toast`, `ex-empty-state-card` ("Empty-state illustration frame. Generous padding on canvas-soft surface."). Note: YAML `hairline: #959494` but prose says hairline `#ebebeb`.
- **fit**: partial — the sheet-like 12px-row data tables, 4px canonical radius and left-edge active bar suit a status grid, but 1.3 body leading, uppercase mono labels and dark/gradient hero bands don't suit Korean reading pages, and there is no status palette.
- **borrowable**: "Inside pricing data tables, the brand keeps rows tight (`{spacing.md}` 12 px vertical) — the table reads more like a sheet than a marketing component."

### uber
- **canvas**: light — `canvas: #ffffff`, `canvas-soft: #efefef`, `canvas-softer: #f3f3f3`; black promo bands `#000000`
- **accent discipline**: 0 chromatic accents (`primary: #000000`; only `link: #0000ee`, browser default). Rule: "Don't introduce a second brand accent colour (orange, blue, green). The brand's entire UI is black-and-white plus grayscale".
- **semantic/status**: none defined — "The brand does not maintain a separate error / success / warning palette in its public marketing surface."
- **radius**: none 0 / md 8 / lg 12 / xl 16 ("Canonical card radius") / pill 999 / pill-tab 36 / full 9999px
- **body type**: UberMoveText `body-md` 16px / 24px (1.5); body-sm 14px/20px; caption 12px/20px; display UberMove
- **density**: medium-dense — 4px base, tokens 4–32px only; "marketing bands sit at `{spacing.3xl}` 32 px top/bottom on tighter pages"; cards 24px; "the ride-request form uses `{spacing.lg}` 16 px to keep the form compact"
- **state communication**: illustrative kit — `ex-data-table-cell` ("Header uses body-sm-strong 500 weight; body uses body-sm", header bg `canvas-soft`, rowBorder `surface-pressed #e2e2e2`, padding 12px 16px), `ex-app-shell-row` ("Active state uses brand primary as a left-edge indicator bar"), `ex-toast` (rounded xl, Level 2 shadow), `faq-row`. No status colors.
- **fit**: partial — compact 4–32px spacing, 16/24 body and flat black-on-white suit a scan-first dashboard, but "pill on every interactive element" and zero functional color mean all status semantics must be invented.
- **borrowable**: `ex-data-table-cell` — "headerBackground={colors.canvas-soft}, headerTypography={typography.body-sm-strong} … rowBorder={colors.surface-pressed}" (sentence-case table headers, not uppercase mono — fits Hangul)

### vercel
- **canvas**: light — `canvas: #ffffff`, `canvas-soft: #fafafa`, `canvas-soft-2: #f5f5f5`; polarity-flipped `primary: #171717` bands
- **accent discipline**: primary is ink `#171717`; chromatic colors are semantic (`link #0070f3`) plus gradient pairs (`violet #7928ca`, `cyan #50e3c2`, `highlight-pink #ff0080`, develop/preview/ship gradients). Rule: "Use the brand mesh gradient as atmospheric decoration at hero scale only"; "Don't introduce a sixth accent colour."
- **semantic/status**: success `success: #0070f3` ("legacy success indicator doubles as the primary link color"); info `link-bg-soft: #d3e5ff` ("informational badges"); warning `warning: #f5a623` ("Caution / pending status indicator"), `warning-soft: #ffefcf`, `warning-deep: #ab570a`; error `error: #ee0000`, `error-soft: #f7d4d6`, `error-deep: #c50000`.
- **radius**: none 0 / xs 4 / sm 6 (`--geist-radius`, "base UI radius for in-app buttons, form inputs, dropdown menus") / md 8 / lg 12 / xl 16 / pill-sm 64 / pill 100 / full 9999px
- **body type**: Geist `body-md` 16px / 24px (1.5); body-sm 14px/20px; caption 12px/16px; Geist Mono caption-mono 12px/16px, code 13px/20px
- **density**: medium; denser in-app — 4px base (`--geist-space`); template-grid cards `{spacing.md}` 16px "because they sit in a denser grid"; hero up to 192px (marketing only)
- **state communication**: `badge-secondary` ("the small inline metadata pill ('New', 'Beta', 'Live')"); `banner-marketing` ("Introducing X" pill); `ex-data-table-cell` (header `canvas-soft` + caption-mono, padding 8px 12px, hairline rows); `ex-app-shell-row` (left-edge active bar); `ex-toast` (rounded md, Level 4 shadow); `ex-empty-state-card` listed.
- **fit**: strong — the only file in this batch with a complete base/soft/deep ladder for warning ("Caution / pending") and error on a neutral white canvas with 6px in-app radius and 16/24 body; caveat: success is blue and shared with links, so a distinct green must be added for "collected".
- **borrowable**: three-step semantic ladders — `warning #f5a623` / `warning-soft #ffefcf` / `warning-deep #ab570a` and `error #ee0000` / `error-soft #f7d4d6` / `error-deep #c50000` (soft = row/badge background, deep = text), with warning defined as "Caution / pending status indicator" (= awaiting-auth)

### vodafone
- **canvas**: both — `canvas: #ffffff` content bands, `canvas-soft: #f2f2f2`; dark hero / footer in `ink: #25282b`
- **accent discipline**: 1 accent — `primary: #e60000`. Rule: "Reserve `{colors.primary}` Vodafone Red for primary CTAs and the `speechmark-logo-orb`." / "Don't introduce a second accent colour. The brand operates with red + ink + grayscale only."
- **semantic/status**: none defined — "The primary red doubles as validation / destructive signal when needed; success / warning use are reserved for in-product contexts"
- **radius**: none 0 / xs 1 / sm 6 / card 6 / pill-md 32 (badges) / pill-lg 60 (all CTAs) / full 9999px
- **body type**: Vodafone `body-md` 18px / 28px; body-sm 16px/20px; caption 14px/16px; display weight 800 UPPERCASE
- **density**: medium — 4px base, tokens 2–32px; card 16px; content hugs (`8px`) then `32px` between cards
- **state communication**: `badge-chip` (category tags, `canvas-soft`, pill-md); illustrative `ex-data-table-cell` (header `caption-uppercase`, rowBorder `mute #bebebe`), `ex-app-shell-row` (left-edge red active bar), `ex-toast`. No status colors.
- **fit**: reject — the brand red doubles as both CTA and error signal, which would make every "failed" course and every primary action look identical, and the 800-weight uppercase display is meaningless for Hangul.
- **borrowable**: - (cautionary: red as both brand and error is the anti-pattern to avoid)

### voltagent
- **canvas**: dark only — `canvas: #101010`, `canvas-soft: #1a1a1a` ("There is no light-mode rhythm.")
- **accent discipline**: 1 accent — `primary: #00d992` (soft `#2fd6a1`, deep `#10b981`). Rule: "Reserve `{colors.primary}` (`#00d992`) for every primary CTA, the lightning logo glyph, and live-status indicators." / "No second accent."
- **semantic/status**: success = primary green; missing = muted grey — "Validation cues on the marketing surface use the primary green for success and a muted body grey for missing states." Docusaurus palette exists but "reserved for in-product / docs contexts". No warning/error hexes.
- **radius**: none 0 / xs 4 / sm 6 (buttons, inputs) / md 8 (cards) / pill 9999 ("Inline status tags ('Live', 'Beta')") / full 9999px
- **body type**: Inter `body-md` 16px / 26px (1.625); body-sm 14px/20px; caption 12px/16px; code SFMono 13px/18px
- **density**: medium — 4px base; sections 48px; cards 24px; `display-sm` 20px "Card titles in dense grids"
- **state communication**: `button-pill-tag` "inline pill for category tags / status labels" (hairline border); "A 2 px solid `{colors.primary}` green border occasionally marks 'featured' or 'active' status on a card"; illustrative ex-* table/toast/app-shell. 
- **fit**: partial — "documentation site dressed as marketing" with a 16/26 body and 6px buttons reads well, but it is dark-only and brand green = success means "collected" and every CTA share one color.
- **borrowable**: "`{rounded.pill}` 9999 px only for inline status tags" (reserve the pill shape exclusively for status, so shape itself signals state)

### warp
- **canvas**: dark only — `canvas: #2b2622` (warm near-charcoal), `canvas-soft: #383330`, `hairline: #3f3a36`
- **accent discipline**: 0 chromatic accents — `primary: #f7f5f0` off-white. Rule: "Don't introduce a chromatic brand accent. The off-white-on-warm-dark IS the brand's voice."
- **semantic/status**: none defined — "in-product semantic colors live in the terminal application proper"
- **radius**: none 0 / xxs 1 / xs 2 / sm 3 (default button) / md 4 (card, `--radius`) / lg 6 / pill 9999 ("Icon containers, status pills") / full 9999px
- **body type**: Inter `body-md` 16px / 24px; body-sm 14px/20px; caption 12px/16px; code DM Mono 13px/18px; accent Instrument Serif italic
- **density**: medium — 4px base; sections 96px; cards 24px; `press-row` / `job-row` list items padded `16px 0` with hairline
- **state communication**: `press-row` ("the press-coverage list item"), `job-row` ("single row per open role") — hairline-separated list rows; illustrative ex-* table (padding 8px 10px), toast. No status colors.
- **fit**: reject — dark-only with zero chromatic color leaves no way to distinguish collected/awaiting-auth/failed; useful at most as a warm dark-mode reference.
- **borrowable**: "Keep the warm-dark canvas tone — pure black breaks the brand's identity." (if a dark mode is added, use warm charcoal `#2b2622`, not `#000`)

### webflow
- **canvas**: light — `canvas: #ffffff`; dark hero bands in `primary: #080808`
- **accent discipline**: 5 category accents `accent-purple #7a3dff`, `accent-pink #ed52cb`, `accent-blue #3b89ff`, `accent-orange #ff6b00`, `accent-green #00d722` (+ `accent-yellow #ffae13`, `accent-red #ee1d36`, `accent-blue-info #146ef5`). Rule: "Use the five chromatic accents … as full-fill category cards, NOT as button backgrounds." / "Don't introduce a sixth accent colour."
- **semantic/status**: info `accent-blue-info: #146ef5` ("Info badge / notification"); success `accent-green: #00d722`; warning `accent-yellow: #ffae13`; error `accent-red: #ee1d36` ("Validation / destructive").
- **radius**: none 0 / xs 2 / sm 4 ("canonical button + badge + small-element radius") / md 8 (cards) / full 9999px (icons only)
- **body type**: WF Visual Sans Variable `body-md` 16px / 25.6px (1.6); body-sm 14px/22.4px; caption 12.8px/15.36px w550 ("Badge labels"); mono WFVisualSans-Mono 12px/18px
- **density**: medium — 4px base, tokens 2–32px; card 32px; section gutters 32px "with generous vertical spacing"
- **state communication**: `badge-info` (solid `#146ef5`, white text, rounded 4px, `4px 8px`) and `badge-info-soft` (white bg, blue text) — "info badges in solid blue or soft outline"; illustrative ex-* table (hairline `#d8d8d8` rows), toast, app-shell row.
- **fit**: strong — light canvas, a full four-role semantic set, 4px rectangular badges and a 1.6 body leading fit both the status grid and Korean reading; caveat: green/yellow are also product-category fills, so status must not reuse them for categories.
- **borrowable**: `badge-info` / `badge-info-soft` pair — solid vs soft-outline variant of the same semantic hue at `rounded.sm` 4px (solid for "failed/needs action", soft for passive info)

### wired
- **canvas**: light — `canvas: #ffffff`, `canvas-soft: #f5f5f5`
- **accent discipline**: 0 brand accents; only `link: #057dbc`. Rule: "Don't introduce a chromatic brand accent. The link blue is reserved for inline body links inside articles only."
- **semantic/status**: none defined — "no separate error / success / warning palette in its marketing surface. Validation cues on form pages use the ink black + body grey hierarchy."
- **radius**: none 0 ("Every interactive shape — buttons, inputs, cards") / full 9999px (icons only)
- **body type**: long-form BreveText `body-serif-md` 16px / 24px, `body-serif-lg` 19px / 27.93px; UI Apercu `body-md` 17px / 20px, body-sm 14px/18px, caption 12px/16px; display WiredDisplay
- **density**: medium — 4px base, tokens 2–48px; sections 48px; "`{spacing.lg}` 16 px vertical between bylined story rows"
- **state communication**: `story-row` (hairline `#e0e0e0` border, `16px 0`), `byline-row`, `category-eyebrow`; "Render story rows with `{colors.hairline}` 1 px dividers — the brand's only elevation cue." No status states.
- **fit**: partial — the best long-form reading model in this batch (three faces, three roles; 16–19px body at ~1.5) for study pages and transcripts, but it has no status vocabulary at all and square-only geometry.
- **borrowable**: "Pair WiredDisplay (serif display) with BreveText (serif body) and Apercu (sans labels). Three faces, three roles." — separate reading body from UI/metadata face; BreveText "Used at 16 – 19 px line-height 1.45 – 1.50 for comfortable reading density"

### wise
- **canvas**: light — `canvas: #ffffff` cards on `canvas-soft: #e8ebe6` (sage); `hero-band-dark` in ink `#0e0f0c`
- **accent discipline**: 1 brand accent — `primary: #9fe870` (active `#cdffad`, neutral `#c5edab`, pale `#e2f6d5`); `accent-orange #ffc091`, `accent-cyan #38c8ff` minor. Rule: "Use the full semantic palette (positive / warning / negative) for in-product status — never repurpose Wise green as success indicator since it IS the brand CTA."
- **semantic/status**: positive `#2ead4b` / deep `#054d28`; warning `#ffd11a` / deep `#b86700` / content `#4a3b1c` ("Text on warning surfaces"); negative `#d03238` / deep `#a72027` / darkest `#a7000d` / bg `#320707`. No info.
- **radius**: none 0 / sm 8 ("Inline pills, small badges") / md 12 / lg 16 / xl 24 ("canonical button + card radius") / pill 9999 ("Status pills") / full 9999px
- **body type**: Inter `body-md` 16px / 24px; body-lg 20px/30px; body-sm 14px/20px; caption 12px/16px; display Wise Sans weight 900
- **density**: medium — 4px base, tokens 2–48px; sections 48px; cards 24px
- **state communication**: `badge-positive` ("the positive status pill": `primary-pale` bg, `positive-deep` text, body-sm-strong, `4px 12px`, pill) and `badge-negative` (`negative-bg` bg, white text); "each documented with content / hover / active variants for in-product use"; illustrative ex-* table/toast/app-shell.
- **fit**: strong — the most complete positive/warning/negative families (incl. a dedicated text-on-warning color) and an explicit rule to keep brand color out of status map directly onto collected/awaiting-auth/failed; the 24px radius and 900-weight display need toning down.
- **borrowable**: "never repurpose Wise green as success indicator since it IS the brand CTA" + `warning-content: #4a3b1c` ("Text on warning surfaces") for readable awaiting-auth badges

### x.ai
- **canvas**: dark only — `canvas: #0a0a0a`; `canvas-soft: #1a1c20`, `canvas-card: #191919` ("Don't introduce a light-mode counterpart.")
- **accent discipline**: primary is white `#ffffff`; gradient accents `accent-sunset #ff7a17`, `accent-sunset-soft #ffc285`, `accent-dusk #7c3aed`, `accent-twilight #c4b5fd`, `accent-breeze #a0c3ec`, `accent-midnight #0d1726` ("occasional warm sunset / dusk gradient accents"). Rule: "Use `{rounded.pill}` 9999 px on every interactive element. The pill is the brand."
- **semantic/status**: none defined — "Validation cues use the white-on-canvas hierarchy."
- **radius**: none 0 / sm 8 (cards, `--radius`) / pill 9999 (every button) / full 9999px
- **body type**: universalSans `body-md` 16px / 24px; body-sm 14px/20px; GeistMono caption-mono 14px/20px, 12px/16px (UPPERCASE)
- **density**: medium-airy — sections 64px; cards 24px
- **state communication**: not covered (only illustrative ex-* table/toast/app-shell; `eyebrow-mono` for "metric counters")
- **fit**: reject — dark-only, outline-pill-only "engineered-cosmic" mood with no functional color gives a student no fast status read.
- **borrowable**: -

### zapier
- **canvas**: light (warm) — `canvas: #fffefb`, `canvas-soft: #f8f4f0`; ink `#201515`
- **accent discipline**: 1 accent — `primary: #ff4f00`. Rule: "Don't introduce a second chromatic accent. Orange + cream + coffee is the entire palette." (Note: the file says both "Every primary CTA pill" and "Don't render CTAs as pills. The brand's button is 12 px rounded rectangle.")
- **semantic/status**: none defined — "Status / validation cues borrow from the ink + orange hierarchy."
- **radius**: none 0 / sm 6 (inline pills, inputs) / md 12 ("canonical button + card radius") / pill 9999 ("Status pills, badges") / full 9999px
- **body type**: Inter `body-md` 18px / 27px (1.5); body-sm 16px/24px; caption 14px/21px; body-lg 20px/30px; display Degular Display
- **density**: medium-airy — 4px base; sections 64px; cards 24px
- **state communication**: `badge-pill` ("the inline pill for metadata / tag", `canvas-soft` bg); illustrative ex-* table (rowBorder `mute #c5c0b1`), toast. No status colors.
- **fit**: partial — warm cream canvas, coffee ink and an 18/27 body are comfortable for long Korean reading, but a saturated orange CTA would collide with any warning/awaiting-auth tone and there is no status palette.
- **borrowable**: "Don't use pure black ink. The coffee-warmth in `#201515` carries through every text color." with `body-md` 18px / 27px for reading pages

---

## Summary table

| brand | canvas | semantic set | fit |
|---|---|---|---|
| replicate | light cream | success only | partial |
| resend | dark #000 | success, error | reject |
| revolut | both | success, pending, warning, danger | partial |
| runwayml | dark | none | reject |
| sanity | dark | success, error | partial |
| sap | light | none | **strong** |
| sentry | both | none (focus only) | partial |
| shopify | both | none | reject |
| slack | light | success, error | partial |
| spacex | dark | none | reject |
| spotify | dark | error, warning, info | partial |
| starbucks | light cream | error, warning, valid/invalid tints | partial |
| stripe | light | none | partial |
| supabase | light | none | partial |
| superhuman | both | none | reject |
| tesla | light | none (explicitly refused) | reject |
| theverge | dark | error (ultraviolet) | reject |
| together.ai | both | none | partial |
| uber | light | none | partial |
| vercel | light | success(blue), info, warning, error (+soft/deep) | **strong** |
| vodafone | both | none (brand red = error) | reject |
| voltagent | dark | success = brand green | partial |
| warp | dark warm | none | reject |
| webflow | light | info, success, warning, error | **strong** |
| wired | light | none | partial |
| wise | light (sage) | positive, warning, negative (+deep/content/bg) | **strong** |
| x.ai | dark | none | reject |
| zapier | light cream | none | partial |

Counts: strong 4, partial 14, reject 10. Only four files earned "strong"; slot 5 below is the best partial, labelled as such.

## Top 5 fits (ranked)

1. **wise** (strong) — Most complete status families in the batch: positive `#2ead4b`/`#054d28`, warning `#ffd11a`/`#b86700` with `warning-content #4a3b1c` for text, negative `#d03238`/`#a72027`/`#a7000d`, plus ready `badge-positive`/`badge-negative`. It also states the rule we need: "never repurpose Wise green as success indicator since it IS the brand CTA". Tone down `rounded.xl` 24px and the weight-900 display.
2. **vercel** (strong) — Neutral white canvas, 16/24 Geist body, 6px in-app radius (`--geist-radius`), and base/soft/deep ladders for warning ("Caution / pending status indicator", which is our awaiting-auth) and error. Gap: success is blue and shared with links, so "collected" needs its own green.
3. **webflow** (strong) — Light canvas with a four-role semantic set (info `#146ef5`, success `#00d722`, warning `#ffae13`, error `#ee1d36`), 4px rectangular badges with solid and soft variants, and a 1.6 body leading that suits Korean text. Category accents reuse the green and yellow, so those must stay out of course or category coloring.
4. **sap** (strong, structure) — Closest to an application frame: quiet chrome, 38px list rows, hairline data tables, toast and empty-state frames, and one action blue ("Keep `{colors.primary}` for things that act"). Hierarchy comes from weight and hue rather than size. It has no status colors, so pair it with #1–#3.
5. **wired** (partial, reading only) — The best long-form reading model: a serif body at 16–19px with ~1.5 leading, a separate sans for metadata ("Three faces, three roles"), and hairline story rows. Useful for study pages and transcripts. Not for the status grid.

## 5 clearest rejects

1. **theverge** — Dark-only ("There is no light mode"), with saturated rave-flyer tiles and uppercase mono kickers, and ultraviolet used as the error color. Its own description is "club night meets tech tabloid". That is the entertainment loudness we have to avoid.
2. **tesla** — "One message per viewport" gallery pacing, and it explicitly "avoids semantic color coding (no green/red/yellow status indicators)". That is the opposite of scanning today's changes in seconds.
3. **spacex** — Photographs serve as whole sections, display type is uppercase DIN only (meaningless for Hangul), "black, white, and photography are the entire palette", and there are no state tokens.
4. **runwayml** — "The only color comes from photography", there is no semantic palette, and body leading is capped at 1.50 with most text at 1.0–1.30. That leaves no channel for status and no comfort for long reading.
5. **vodafone** — "The primary red doubles as validation / destructive signal". A failed course would look exactly like a primary action. It is the anti-pattern to avoid, plus an 800-weight uppercase display.

Also rejected: resend (pure-black glow-wash marketing), shopify (cinematic dark vs cream commerce tracks), superhuman (newsletter-style marketing, no states), warp (dark with zero chroma), x.ai (dark outline-pill only).

## Cross-cutting rules worth carrying (from the files above)
- Keep brand accent and status colors separate (wise, replicate, vercel). Never let the CTA color also mean success or error (the vodafone and voltagent anti-patterns).
- Give each status a base + soft (background) + deep/content (text) triple (vercel, wise) so badges stay readable.
- Use small rectangular radii (4–6px) for controls and badges in dense views (webflow, supabase, vercel in-app, together.ai). Keep pills for status only, if at all (voltagent).
- Use sheet-like tables with tight rows: 12px vertical cells, hairline row rules, sentence-case headers (together.ai, uber, sap). Uppercase-mono headers don't work for Korean.
- Use separate leading for scan views and reading views: about 1.5 for UI, about 1.6 or more for long-form (sentry's rule, theverge Body Relaxed 1.60, webflow 1.6, wired serif body).
- Use tabular figures for counts and dates (stripe `tnum`).
