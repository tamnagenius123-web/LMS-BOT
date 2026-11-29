<!-- Model-generated survey record (batch  of 3), produced 2026-11-29 by a delegated read of ui-library/awesome-design-md/design-md/*/DESIGN.md. Values are quoted from those files; verdicts are the surveying agent's. UI_DESIGN.md cites the original files directly for every claim it relies on — this file is the route map, not the evidence. -->

# Design-language survey — batch B (28 brands)

Source: `/home/user/LMS-BOT/ui-library/awesome-design-md/design-md/<brand>/DESIGN.md` (read 2026-11-29, read-only).
Product lens: Soongsil LMS proxy — Korean-language, status-heavy dashboard (collected / awaiting-auth / failed per course), announcements, deadlines, cancellations, transcripts, long-form study pages. Not marketing, not entertainment.

Notes on method: values are quoted from each file's YAML frontmatter or prose. Older-format files (no frontmatter: kraken, lamborghini, lovable, ...) have tokens only in prose tables; that is noted. "none defined" means the file names no token for that role.

---

## jobright
- **canvas**: light — `canvas: "#ffffff"`; dominant band `canvas-mint: "#ecffe0"` ("the system's dominant surface").
- **accent discipline**: 1 chromatic accent, `primary: "#00f0a0"`. Rule: "Reserve `{colors.primary}` for the logo, links, the signature green pill, and highlights — the one electric accent". Also "Don't fill a primary CTA with `{colors.primary}` green as the default — the everyday primary is the black pill".
- **semantic/status colors**: none defined (file explicitly says "Don't introduce the product-UI tag/score palette (Ant-style pastels) as brand chrome").
- **radius scale**: none 0px, sm 12px, md 16px, lg 24px, xl 28px, pill-nav 18px, pill 36px, card 40px, full 9999px.
- **body / type**: body-md Inter 16px / 1.6 (w500); body-lg Inter 18px/1.6 w300; display Titillium Web.
- **density**: airy — spacing 4/8/12/16/24/32/48, `section: 96px`; "Whitespace is generous and band-driven".
- **state communication**: example components only — `ex-data-table-cell` ("Header uses caption eyebrow typography; body uses body-sm", `rowBorder: {colors.hairline}`), `ex-empty-state-card`, `ex-toast`, `ex-app-shell-row` ("Active state uses brand primary as the indicator"). No status colors.
- **fit**: reject — a high-energy marketing-site system (36–40px pills/cards, mint bands) with no status palette; nothing in it helps a student scan collected/failed states.
- **borrowable**: `ex-data-table-cell`: caption-typography header, body-sm cells, `cellPadding: {spacing.sm} {spacing.md}` (12px 16px), hairline row border.

## kraken
- **canvas**: light — White `#ffffff` "Primary surface" (no frontmatter; prose tokens only).
- **accent discipline**: 1 brand hue in 3 steps — Kraken Purple `#7132f5`, Purple Dark `#5741d8`, Purple Deep `#5b1ecf` — plus green for success. Rule: "Use Kraken Purple (#7132f5) for CTAs and links"; "Don't use other purples outside the defined scale".
- **semantic/status colors**: success only — Green `#149e61` ("Success/positive at 16% opacity for badges"), Green Dark `#026b3f` ("Badge text"). No warning/danger/info.
- **radius scale**: 3px, 6px, 8px, 10px, 12px, 16px, 9999px, 50% (buttons fixed at 12px; "Don't use pill buttons").
- **body / type**: Body Kraken-Product 16px / 1.38; Caption 14px / 1.43–1.71. Fallbacks IBM Plex Sans (display) / Helvetica Neue (UI).
- **density**: medium — fine-grained spacing list 1–25px (1,2,3,4,5,6,8,10,12,13,15,16,20,24,25), no large section token; thin spec.
- **state communication**: "Badges — Success: `rgba(20,158,97,0.16)` bg, `#026b3f` text, 6px radius; Neutral: `rgba(104,107,130,0.12)` bg, `#484b5e` text, 8px radius". No alerts/tables/empty states.
- **fit**: partial — the tinted-badge recipe (16% fill + dark same-hue text) is exactly what a per-course status chip needs, but the spec is a 125-line stub with only a success state.
- **borrowable**: "Success: `rgba(20,158,97,0.16)` bg, `#026b3f` text, 6px radius" — the 16%-tint + dark-text badge pattern, extendable to warning/danger.

## lamborghini
- **canvas**: dark — Absolute Black `#000000` ("never dark gray as a substitute"); prose tokens only.
- **accent discipline**: 1 sacred accent, Lamborghini Gold `#FFC000` (hover `#917300`, text `#FFCE3E`); plus incidental Cyan Pulse `#29ABE2`, Link Blue `#3860BE`, Teal Action `#1EAEDB`. Rule: "Apply Lamborghini Gold (`#FFC000`) exclusively for primary CTA buttons — never for decorative purposes"; "the monochrome-plus-gold system is sacred".
- **semantic/status colors**: no success/warning/danger; "Semantic & Accent" lists only Cyan Pulse `#29ABE2` ("informational highlights"), Link Blue `#3860BE`, Teal Action `#1EAEDB`.
- **radius scale**: 0px (default for everything), 1px, 2px (badges), 20px (toggle switches only).
- **body / type**: Body / UI LamboType 16px / 1.50; Body Large 18px / 1.56. Display all-uppercase 120px / 0.92.
- **density**: airy-theatrical — base 8px, section padding 48–56px; "Create busy layouts with many small elements" is a Don't.
- **state communication**: only "Badge/Tag: bg `#969696`, text white, padding 8px, fontSize 10px, borderRadius 2px". Nothing on alerts/tables/empty/loading.
- **fit**: reject — a cinematic true-black, all-caps luxury stage that explicitly forbids "many small elements", the opposite of a scan-in-seconds status dashboard.
- **borrowable**: "Keep the gray palette achromatic — all neutrals are pure gray without color tinting" (marginal).

## linear.app
- **canvas**: dark only — `canvas: "#010102"`; surface ladder `#0f1011` / `#141516` / `#18191a` / `#191a1b`; inverse canvas `#ffffff` exists but "Don't ship a light-mode marketing page".
- **accent discipline**: 1 accent, `primary: "#5e6ad2"` (hover `#828fff`, focus `#5e69d1`). Rule: "Use `{colors.primary}` lavender ONLY for: brand mark, primary CTA, focus ring, link emphasis"; "Don't introduce a second chromatic accent".
- **semantic/status colors**: success only — `semantic-success: "#27a644"` ("Status pills, success indicators. The only semantic color on marketing"); `semantic-overlay: "#000000"`. Known Gaps: "the in-product ... richer color-tag palette (red, orange, yellow, green, blue, purple) for issue priorities" is not documented.
- **radius scale**: xs 4px, sm 6px, md 8px, lg 12px, xl 16px, xxl 24px, pill 9999px, full 9999px.
- **body / type**: body Linear Text 16px / 1.50 (ls -0.05px); body-sm 14px/1.50; caption 12px/1.40 "Captions, meta, status"; Linear Mono 13px "for status / ID tokens". SF Pro Display fallback.
- **density**: medium-dense — 4px base, "dense, technical"; buttons "8px vertical · 14px horizontal — Linear's compact button spec"; inputs 8px/12px; but `section: 96px`.
- **state communication**: `status-badge` — "Background `{colors.surface-2}`, text `{colors.ink-muted}`, type `{typography.caption}`, rounded `{rounded.pill}`, padding 2px 8px"; `changelog-row` — "listing version, date, and changes ... 1px `{colors.hairline}` bottom rule". Known Gaps: "Form-field error and validation styling is not visible".
- **fit**: partial — the hairline/surface-ladder hierarchy, compact controls and changelog-row list are a close structural match for "what changed today", but it is dark-only, forbids light mode, and defines just one semantic color.
- **borrowable**: `changelog-row` (date + changes per row, body type, 24px vertical padding, 1px hairline bottom rule) as the pattern for a per-day change feed.

## lovable
- **canvas**: light — Cream `#f7f4ed` ("Don't use pure white (`#ffffff`) as a page background"); prose tokens only.
- **accent discipline**: 0 chromatic accents. "Don't introduce saturated accent colors — the palette is intentionally warm-neutral". Only Ring Blue `#3b82f6` at 50% as Tailwind focus ring.
- **semantic/status colors**: none defined.
- **radius scale**: 4px, 6px, 8px, 12px, 16px, 9999px ("Full Pill ... only for action pills and icon buttons").
- **body / type**: Body Camera Plain Variable 16px / 1.50 ("Standard reading text"); fallbacks `ui-sans-serif, system-ui`; weights 400/600 only ("600 is the maximum").
- **density**: airy — scale 8…208px, "sections use 80px–208px vertical spacing"; card internals 12–24px.
- **state communication**: not covered.
- **fit**: partial — the warm paper canvas, opacity-derived grays and border-not-shadow containment suit long study pages, but there is no status palette and the section rhythm is editorial-airy.
- **borrowable**: "Don't mix border styles — `#eceae4` for passive, `rgba(28,28,28,0.4)` for interactive".

## mastercard
- **canvas**: light — Canvas Cream `#F3F0EE` ("never pure white"); Lifted Cream `#FCFBFA`; footer Ink `#141413`. Prose tokens only.
- **accent discipline**: 1 working accent, Signal Orange `#CF4500` ("the page's single aggressive color and must be used sparingly"), plus Light Signal Orange `#F37338` and Clay Brown `#9A3A0A`; brand Red `#EB001B` / Yellow `#F79E1B` "used only in the brand logo, never as a UI color". Rule: "Use Signal Orange only on consent, legal, or compliance actions".
- **semantic/status colors**: only Link Blue `#3860BE` ("inline links and informational callouts"). No success/warning/danger.
- **radius scale**: 3–6px, 20px, 24px, 40px, 50%, 99px / 999px / 1000px — "The middle ground of 8–12 is absent".
- **body / type**: Body paragraph MarkForMC 16px / 22.4px (1.4), weight 450.
- **density**: airy — sections ~96–128px; "This deliberate emptiness tells the eye 'slow down, read one thing at a time' — the opposite of dense dashboard UIs."
- **state communication**: only loading — "soft blur-up transition from a cream-tinted placeholder"; Dust Taupe `#D1CDC7` for "placeholder-like empty state labels".
- **fit**: reject — it declares itself the opposite of a dense dashboard (orbiting circular portraits, asymmetric placement, 40px–pill radii).
- **borrowable**: "Use Signal Orange only on consent, legal, or compliance actions" — the idea of locking one color to one job (we could lock one hue to "awaiting-auth").

## mercury
- **canvas**: both — light `canvas: "#fbfcfd"` (product/pricing pages), dark `night: "#171721"` (homepage, nav, footer on every page).
- **accent discipline**: 1 saturated accent, `primary: "#5266eb"` (+ `periwinkle: "#9cb4e8"` used at 20% as a pill fill). Rule: "Don't use more than one solid `{colors.primary}` button in a group. Everything else stays translucent."
- **semantic/status colors**: none defined — "Don't introduce status greens or oranges into the chrome. They belong to product mockups, not the interface."
- **radius scale**: none 0px, xs 4px, sm 8px, md 12px, lg 16px, xl 32px, pill 40px, full 9999px.
- **body / type**: body arcadia 16px / 1.4 (w400); body-lg 18px/1.35 w360; arcadiaDisplay headings at w480 ("The brand never goes above 500").
- **density**: airy — `section: 80px`, `section-lg: 128px`, cards pad 32px; "calm, gallery-like pace".
- **state communication**: example tokens only — `ex-data-table-cell` (eyebrow header, `rowBorder: "{colors.fog}"`), `accordion-row` (`padding: "10px 0px"`, 1px fog rules), `ex-empty-state-card` (`padding: "{spacing.huge}"`), `ex-toast`. No status colors.
- **fit**: partial — the calm light world with tonal (fill, not border) card separation reads well, but it explicitly bans status colors from the interface, which our product cannot do.
- **borrowable**: "Use `{colors.primary}` for the single most important action on a view" + "Don't use more than one solid `{colors.primary}` button in a group."

## meta
- **canvas**: light — `canvas: "#ffffff"`, `surface-soft: "#f1f4f7"`.
- **accent discipline**: cobalt family `primary: "#0064e0"` / `primary-deep: "#0457cb"` / `primary-soft: "#0091ff"`, plus `fb-blue: "#1876f2"`, `meta-link: "#385898"`, `oculus-purple: "#a121ce"`. Rule: "Reserve `{colors.primary}` (cobalt) for buy-now CTAs only"; "Don't introduce additional accent colors beyond cobalt + Oculus purple."
- **semantic/status colors**: `success: "#31a24c"` (`success-bg: "#24e400"`), `attention: "#f2a918"` ("Mid-priority alerts and timed callouts"), `warning: "#f7b928"` (`warning-bg: "#ffe200"`, "Promotional banners"), `critical: "#e41e3f"` ("Validation errors, destructive feedback"), `critical-strong: "#f0284a"`; info = `primary-soft` "at 15% alpha" for "informational callouts".
- **radius scale**: xs 2px, sm 4px, md 6px, lg 8px, xl 16px, xxl 24px, xxxl 32px, feature 40px, full 100px, circle 9999px.
- **body / type**: body-md Optimistic VF 16px / 1.50 (ls -0.16px); body-sm 14px/1.43; caption-bold 12px/1.33 for "Badge labels, timestamps". "Don't reduce `{typography.body-md}` line-height below 1.50".
- **density**: medium — 4px base; marketing sections 80px, but "the buy-now panel is information-dense, with `{spacing.base}` to `{spacing.lg}` rhythm".
- **state communication**: "Badges & Status" subsection — `badge-success` ("In stock", "Verified"), `badge-attention` ("Almost gone"), `badge-critical` ("Out of stock", "error chips"), `badge-promo-yellow`: solid fill, white text, caption-bold, `rounded.full`, `4px 10px`. `text-input-error`: "Border switches to `1px solid {colors.critical-strong}`; error label below in `{colors.critical-strong}`". `tech-specs-table` two-column key/value.
- **fit**: partial — it has the most complete status vocabulary in this batch (success / attention / warning / critical + info tint) and a real error-input spec, but it is photography-first commerce with 32–40px cards and sales-urgency badges.
- **borrowable**: the three-level split "Success … Attention (Mid-priority alerts) … Critical (Validation errors, destructive feedback)", i.e. collected / awaiting-auth / failed, with `caption-bold` 12px badge labels.

## minimax
- **canvas**: light — `canvas: "#ffffff"`, `surface: "#f7f8fa"`; dark only for `footer-bg: "#0a0a0a"` and promo banner.
- **accent discipline**: many product-identity hues — `brand-coral: "#ff5530"`, `brand-magenta: "#ea5ec1"`, `brand-blue: "#1456f0"`, `brand-blue-deep: "#1d4ed8"`, `brand-cyan: "#3daeff"`, `brand-purple: "#a855f7"` (+ blue-mid/700/200); primary CTA is black `#0a0a0a`. Rule: "Reserve product brand colors ... ONLY for product-identity moments — never for general buttons or text."
- **semantic/status colors**: `success-bg: "#e8ffea"` / `success-text: "#1ba673"`; error `#d45656` "(not extracted as a top-level system token)"; info via `badge-beta` (`brand-blue-200` `#bfdbfe` bg / `brand-blue-deep` text, "informational pill"). No warning.
- **radius scale**: xs 4px, sm 6px, md 8px, lg 12px, xl 16px, xxl 20px, xxxl 24px, hero 32px, full 9999px.
- **body / type**: body-md DM Sans 16px / 1.50; body-sm 14px/1.50 "table cells"; caption-bold 13px "Badge labels, table-header text". Inter fallback.
- **density**: medium (dual) — marketing 80–96px sections; "Inside documentation, whitespace tightens dramatically: section gaps drop to 32px, table rows pack down to 16px, and the sidebar nav uses 8px vertical rhythm."
- **state communication**: "Badges & Status" — `badge-success` ("Available", "Active"; tinted bg + dark text, pill, `4px 10px`), `badge-new`, `badge-beta`, `badge-code`; `data-table` / `data-table-header` (`surface` bg, `steel` caption-bold) / `data-table-row` (`padding: {spacing.md}`, `0 0 1px {colors.hairline-soft}`); `text-input-error` "Border switches to `1px solid #d45656`". Gap: "Form validation success state is not explicitly captured".
- **fit**: partial — its documentation half (3-column sidebar/prose/TOC, flat hairline tables, tinted success badge) fits our study pages and status lists, but the marketing half is gradient product cards and pill-everything.
- **borrowable**: the mode switch — "Inside documentation, whitespace tightens dramatically: section gaps drop to `{spacing.xxl}` (32px), table rows pack down to `{spacing.md}` (16px)".

## mintlify
- **canvas**: light — `canvas: "#ffffff"`; `canvas-dark: "#0a0a0a"` for promo banner / code wrappers; gradient heroes only on homepage + startups.
- **accent discipline**: 1 signature accent `brand-green: "#00d4a4"` (deep `#00b48a`, soft `#7cebcb`), plus functional `brand-tag: "#3772cf"`, `brand-error: "#d45656"`, `testimonial-orange: "#f55a3c"`. Rule: "Reserve `{colors.brand-green}` ... for accent CTAs and active state indicators only — even one accent button per viewport carries weight"; "Don't introduce additional accent colors beyond mint, tag-blue, error-red, and the testimonial orange".
- **semantic/status colors**: success `brand-green-soft: "#7cebcb"` ("Subtle background tint for success states") / `brand-annotate: "#1ba673"`; warning `brand-warn: "#c37d0d"` ("deprecated, caution"); danger `brand-error: "#d45656"`; info/tag `brand-tag: "#3772cf"` (badge at `rgba(55, 114, 207, 0.15)`).
- **radius scale**: xs 4px, sm 6px, md 8px, lg 12px, xl 16px, xxl 24px, full 9999px ("rectangular cards use `{rounded.lg}` (12px) consistently").
- **body / type**: body-md Inter 16px / 1.50; body-sm 14px/1.50 "table cells, navigation"; Geist Mono 13–14px for code.
- **density**: dense on docs / airy on marketing — "Documentation tightens dramatically: section gaps drop to 32px, table rows pack to 16px, sidebar nav compresses to 8px vertical rhythm"; marketing 96–120px.
- **state communication**: "Badges & Status" — `badge-required` (red, micro-uppercase, 6px radius), `badge-type`, `badge-tag` (15% tint), `badge-discount`; `property-row` (`padding: {spacing.md} 0`, hairline-soft bottom); `feature-comparison-table/row`; `sidebar-nav-item-active` + `doc-toc-item-active`. Gap: "Form validation success state is not explicitly captured".
- **fit**: strong — a documentation-first system (3-column sidebar/prose/TOC, flat hairline tables, active-state indicators) whose reading rules map directly onto our long-form study pages and per-course lists.
- **borrowable**: "Keep documentation prose at `{typography.body-md}` (16px) with 1.50 line-height — never compress" (paired with "Don't reduce documentation line-height below 1.50 — long-form readability suffers").

## miro
- **canvas**: light — `canvas: "#ffffff"`, `surface: "#f7f8fa"`; dark `footer-bg: "#1c1c1e"`.
- **accent discipline**: many — `brand-yellow: "#ffd02f"` (signature), `brand-blue: "#4262ff"`, `brand-coral: "#ff9999"`, `brand-rose: "#ffd8f4"`, `brand-teal: "#0fbcb0"`, `brand-orange-light: "#ffe6cd"` plus light/dark pairs; CTAs are black `primary: "#1c1c1e"`. Rule: "Reserve `{colors.brand-yellow}` for the wordmark, top promo banner, and 'yellow tag' chips"; "Don't introduce additional accent colors beyond yellow + brand pastels".
- **semantic/status colors**: `success-accent: "#00b473"`; `brand-red: "#fbd4d4"` ("Soft red for error backgrounds"), `brand-red-dark: "#e3c5c5"` ("Stronger red for error borders"). No warning/info.
- **radius scale**: xs 4px, sm 6px, md 8px, lg 12px, xl 16px, xxl 20px, xxxl 28px, feature 32px, full 9999px.
- **body / type**: body-md Roobert PRO 16px / 1.50; body-sm 14px/1.50 "table cells"; caption-bold 13px "Badge labels, tag chips".
- **density**: medium-airy — marketing `section-lg: 96px` / `hero: 120px`; "Pricing surfaces tighten dramatically" (64px); cards 24–32px.
- **state communication**: "Badges & Status" — tinted tag chips (`badge-tag-yellow` `surface-yellow`/`yellow-dark`, `badge-tag-coral` `coral-light`/`coral-dark`, `badge-tag-purple`), solid `badge-success`; "Apply `{rounded.full}` to ... every status badge"; `comparison-table/row` with hairline-soft row rules. Gap: "Form validation success state not explicitly captured".
- **fit**: partial — the light-bg/dark-text pastel tag pairs could encode courses, but it is a playful marketing system whose error tokens are too faint (`#e3c5c5`) and it has no warning state.
- **borrowable**: paired tag tints, e.g. "`badge-tag-coral`: backgroundColor `{colors.coral-light}` (#ffc6c6), textColor `{colors.coral-dark}` (#600000)" — one pale fill + one deep same-hue ink per category.

## mistral.ai
- **canvas**: light — `canvas: "#ffffff"` with warm `cream: "#fff8e0"` surfaces (form panels, feature cards, footer).
- **accent discipline**: 1 primary `primary: "#fa520f"` (`primary-deep: "#cc3a05"`) inside a whole sunset spectrum (`sunshine-300` `#ffd06a` … `sunshine-900` `#ff8a00`, `yellow-saturated: "#ffd900"`). Rule: "Reserve `{colors.primary}` (saturated orange) for primary CTAs and active states only"; "Don't introduce additional accent colors beyond the orange/yellow/cream sunset palette".
- **semantic/status colors**: none defined beyond `link: "#fa520f"` (Semantic section lists only Link).
- **radius scale**: xs 4px, sm 6px, md 8px, lg 12px, xl 16px, xxl 20px, full 9999px — "`{rounded.full}` reserved for badges and the rare pill tab".
- **body / type**: body-md Inter 16px / 1.55; display PP Editorial Old (near-serif); JetBrains Mono for code.
- **density**: airy — `section-lg: 96px`, `hero: 120px`; content pages 64px; "Form pages tighten dramatically ... fields stack on 16px gap".
- **state communication**: only `badge-orange` / `badge-cream` / `badge-dark` ("Dark/black status badge"); "Form validation success state not explicitly captured".
- **fit**: reject — an all-orange/yellow sunset identity would make any warning or deadline color indistinguishable from the brand accent, and it defines no status tokens.
- **borrowable**: "Mistral does NOT use pill buttons. `{rounded.md}` (8px) for buttons, `{rounded.lg}` (12px) for cards, `{rounded.full}` reserved for badges" — pill shape as a status-only signal.

## mongodb
- **canvas**: both — light `canvas: "#ffffff"` (docs, pricing, University), dark `canvas-dark: "#001e2b"` / `brand-teal-deep` hero bands ("Don't replace deep teal hero bands with white hero bands").
- **accent discipline**: 1 brand green `brand-green: "#00ed64"` (deep `#00b545`, pressed `#008c34`, dark `#00684a`, soft `#c3f0d2`) + a separate category palette `accent-purple: "#7b3ff2"`, `accent-orange: "#fa6e39"`, `accent-pink: "#f06bb8"`, `accent-blue: "#3d4f9f"`. Rule: "Use category accent colors (purple, orange, green, teal) ONLY for course tags"; "Don't use the bright green for body text or large surfaces".
- **semantic/status colors**: success via `brand-green-soft: "#c3f0d2"` ("Pale-mint background tint for success badges"); warning `semantic-warning-bg: "#fff8e0"` / `semantic-warning-text: "#946f3f"`. No danger/info.
- **radius scale**: xs 4px, sm 6px, md 8px, lg 12px, xl 16px, xxl 24px, full 9999px.
- **body / type**: body-md Euclid Circular A 16px / 1.55; body-sm 14px/1.50 "table cells"; Source Code Pro for code.
- **density**: medium-airy — marketing `section-lg: 96px`, hero 120px; "Pricing/learn surfaces tighten dramatically" (64px).
- **state communication**: "Badges & Status" — `badge-green-soft` ("Pale-mint pill for success/free indicators", `c3f0d2`/`00684a`), `badge-purple` / `badge-orange` ("course category tag", 6px radius); `card-course` ("Top: colored category tag. Below: title heading-5, description body-sm, 'Get Started →' link"); `comparison-table/row`. Gap: "Form validation success state not explicitly captured".
- **fit**: partial — MongoDB University's course-tile pattern (category tag → title → body-sm description) and the "category colors only for course tags" rule map directly onto per-course cards, but the brand runs on dark-teal hero bands and lacks a danger token.
- **borrowable**: "Use category accent colors (purple, orange, green, teal) ONLY for course tags" — keep course-identity colors separate from status colors.

## mydealz
- **canvas**: light — cool-gray `canvas: "#f3f5f7"` behind white `surface: "#ffffff"` cards.
- **accent discipline**: 1 brand green `primary: "#30a83c"` (`green-strong: "#197e25"`) + functional `hot: "#ce1736"`, `cold: "#034eb1"`, `warm: "#fb6001"`, `premium: "#7457dd"`. Rules: "Reserve `{colors.primary}` green for actions and prices"; "Don't let `{colors.warm}` orange or `{colors.premium}` violet drift into decorative use; they are functional status colors."
- **semantic/status colors**: warning `warning-surface: "#faf9ca"` / `warning-text: "#9f5c0c"` ("expiring / caution deal states"); positive `discount-surface: "#defde4"` + `green-strong`; hot red `#ce1736` / cold blue `#034eb1` (vote semantics, not error). No explicit error/danger token.
- **radius scale**: xs 2px, sm 4px, md 8px, full 540px, circle 9999px.
- **body / type**: body Averta CY 16px / 1.5 (w500); ui 14px/1.3 w700; caption 12px/1.3; only weights 500/700.
- **density**: dense — spacing 2/4/8/12/16/24/40 (no section token); "card rows stack with `{spacing.sm}`–`{spacing.md}` gaps for maximum density"; "Whitespace is rationed — this is an information product, not a marketing page."
- **state communication**: `warning-badge` (expiring), `discount-badge`, `badge-neutral-subtle` / `badge-filled` ("status chips"), `timestamp-pill` ("'Gepostet vor …' marker ... pinned top-right on a card"), `deal-card` ("the feed's atom", hairline, 8px, 16px padding); `ex-data-table-cell`, `ex-empty-state-card`, `ex-toast`. "The dense feed leans on size and weight, never on color, for text hierarchy (color is reserved for status)."
- **fit**: strong — a scannable feed of hairline white cards on a gray canvas with a small, strictly functional status vocabulary and a relative-time pill is very close to a "what changed today" course feed (drop the hot/cold vote and 540px pills).
- **borrowable**: "The dense feed leans on size and weight, never on color, for text hierarchy (color is reserved for status)."

## nerdwallet
- **canvas**: light — `canvas: "#ffffff"`; `canvas-soft: "#f7f7f7"` ("the page tint behind long comparison pages"); green gradient only in the opening `hero-band`.
- **accent discipline**: 1 action green `primary: "#008254"` (`primary-deep: "#006642"`, `forest: "#00482f"`) + a lime emphasis family (`lime-hero: "#9ae600"`, `lime-panel: "#e8fdac"`, `lime-accent: "#ddfa88"`, `lime-ribbon: "#a8ea4c"`, `logo-lime: "#8dc63f"`) + mint ladder `#effcf8` / `#e3faf2` / `#b7ecda`. Rules: "Spend `{colors.primary}` on actions and active states only"; "Don't introduce a warm accent. The palette runs green through mint with blue as the only outside hue."
- **semantic/status colors**: `link: "#005fb9"`, `info: "#4b99e6"` ("supporting informational marks"), `error: "#de2828"` ("reserved for form errors and removal actions"). No success (green is the brand) or warning.
- **radius scale**: none 0px, xxs 1px, xs 2px, sm 4px, md 6px, lg 8px, xl 10px, xxl 12px, xxxl 16px, tooltip 20px, full 9999px — "Controls live at `{rounded.xs}`, cards at `{rounded.lg}`".
- **body / type**: body-md Gotham 16px / 1.5 at weight 300; body-sm 14px/1.5 "Table copy"; ui-sm 13px "Dense interface text".
- **density**: dense-medium — largest spacing token `section: 40px`; "Whitespace is tight inside components and generous between them. Table rows sit close together with only a hairline separating them".
- **state communication**: comparison tables — "Separate table rows with a single `{colors.hairline}` rule and no vertical dividers"; "Give every comparison figure a `{typography.caption}` label above it in `{colors.body}`, never inline"; `comparison-row`, `spec-cell`, `stat-chip-light`, `accordion-row`; `ex-data-table-cell` (eyebrow header on `canvas-soft`), `ex-empty-state-card`, `ex-toast`.
- **fit**: strong — a near-shadowless, hairline-and-wash system built for dense comparison tables plus editorial reading is a close match for per-course status lists and study pages (weight-300 body would need raising for Korean, and green-as-brand collides with "collected").
- **borrowable**: "Separate table rows with a single `{colors.hairline}` rule and no vertical dividers." (with the mint ladder "is the system's substitute for elevation").

## nike
- **canvas**: light — `canvas: "#ffffff"`, `soft-cloud: "#f5f5f5"` ("The most-used non-white surface").
- **accent discipline**: 0 brand chroma — "Nike Black (`#111111`): The brand's only 'color.'" Semantic and category hues only. Rule (description): "every chromatic moment is reserved for editorial photography or pricing signal, never decorative chrome"; "Use `{colors.sale}` only on price rows — never on backgrounds, badges, or chrome."
- **semantic/status colors**: `sale: "#d30005"` (`sale-deep: "#780700"`), `success: "#007d48"` ("Confirmation messages, in-stock indicators"; `success-bright: "#1eaa52"`), `info: "#1151ff"` (`info-deep: "#0034e3"`). Category accents `accent-pink: "#ed1aa0"`, `accent-teal: "#0a7281"`, etc. ("never used as text or primary CTA color"). No warning.
- **radius scale**: none 0px, sm 18px, md 24px, lg 30px, full 9999px — containers 0px, CTAs 30px pills.
- **body / type**: body-md Helvetica Now Text 16px / 1.5; caption-sm 12px/1.5 "badge text"; display Nike Futura ND 96px/0.9 (campaign only).
- **density**: medium-dense — spacing 2/4/8/12/18/24/30, `section: 48px`; "Whitespace is a tool for separation, not for breath"; PLP gutters 8px.
- **state communication**: `badge-promo` ("Just In", "Coming Soon"), `badge-sale-text` ("Inline price-row text in `{colors.sale}` with no background — the only 'badge' in the system that has no container"), `filter-chip` / `filter-chip-active` (ink fill), `pdp-disclosure-row` (24px 0, hairline). No alert/empty/loading.
- **fit**: partial — its black/white/gray chrome with color spent only on signal is the right discipline for a status dashboard, but the system itself is photography-first retail with 30px pills and zero-padding image cards.
- **borrowable**: "every chromatic moment is reserved for ... pricing signal, never decorative chrome" — i.e. in our UI, color appears only on status.

## nintendo-2001
- **canvas**: mid-tone metallic — `canvas: "#7a8aba"` ("Periwinkle metallic — primary interface body"); content surfaces `platinum: "#dedede"` / `surface: "#ffffff"`; command layer `carbon: "#21242e"`.
- **accent discipline**: 4 warm signal hues — `primary: "#e60012"` (brand + alert), `signal: "#f68d1f"`, `amber: "#ecab37"`, `nav-gold: "#e48600"` — plus per-page hero tints. Rules: "Reserve warm color for **wayfinding only**"; "Don't let `{colors.signal}` and `{colors.amber}` bleed into decorative use; ... warm color must always mean 'act here.'"
- **semantic/status colors**: `error: "#e60012"` ("validation / destructive (shares brand red)"). No success/warning/info.
- **radius scale**: none 0px, xs 2px, sm 4px, md 6px, lg 10px, full 9999px (+ chamfered 45° corners).
- **body / type**: body Arial 12px / 1.4; ui-label Arial 11px uppercase bold; display Arial Black 44px.
- **density**: dense — spacing 2…48px; "Panels carry 12px interior padding"; "a packed control panel where everything is one click away"; fixed ~780–830px canvas, "Horizontal scroll (no reflow)" below 780px.
- **state communication**: `news-row` (platinum list rows), `calendar-widget` ("Month calendar ... highlighted event dates"), `esrb-badge`, `ex-data-table-cell`, `ex-empty-state-card`, `ex-toast`. No status colors.
- **fit**: reject — a Y2K beveled-faceplate pastiche with 12px Arial body and a fixed, non-reflowing 780px canvas fails both phone use and comfortable Korean reading.
- **borrowable**: "warm color must always mean 'act here.'" (rationing one hue family to a single meaning).

## notion
(Note: this file analyses notion.com marketing pages, not the Notion editor itself.)
- **canvas**: light — `canvas: "#ffffff"`, `surface: "#f6f5f4"`; dark `brand-navy: "#0a1530"` hero band.
- **accent discipline**: 1 CTA accent `primary: "#5645d4"` (pressed `#4534b3`, deep `#3a2a99`) + `link-blue: "#0075de"` + a wide brand spectrum (`brand-orange: "#dd5b00"`, `brand-pink: "#ff64c8"`, `brand-purple: "#7b3ff2"`, `brand-teal: "#2a9d99"`, `brand-green: "#1aae39"`, `brand-yellow: "#f5d75e"`, `brand-brown: "#523410"`) and nine `card-tint-*` pastels. Rules: purple "Reserved for the dominant CTA only"; "Don't mix link-blue (`{colors.link-blue}`) with primary-purple (`{colors.primary}`) — they have distinct roles".
- **semantic/status colors**: `semantic-success: "#1aae39"` ("Confirmation green"), `semantic-warning: "#dd5b00"` ("Mid-priority alerts (orange)"), `semantic-error: "#e03131"` ("Validation errors (red)"). No info.
- **radius scale**: xs 4px, sm 6px, md 8px, lg 12px, xl 16px, xxl 20px, xxxl 24px, full 9999px ("Status badges, pill tabs (NOT regular buttons)").
- **body / type**: body-md Notion Sans (Inter-based) 16px / 1.55; body-sm 14px/1.50; ink `#1a1a1a`, "Notion's signature warm-charcoal" `charcoal: "#37352f"`.
- **density**: airy (marketing) — `section-lg: 96px`, `hero: 120px`; pricing 64px.
- **state communication**: "Badges & Status" — solid `badge-purple` ("Purple status badge"), `badge-pink`, `badge-orange`; tinted tags `badge-tag-purple` (`card-tint-lavender` / `brand-purple-800`), `badge-tag-orange` (`card-tint-peach` / `brand-orange-deep`), `badge-tag-green` (`card-tint-mint` / `brand-green`), 6px radius, `2px 8px`; `comparison-table/row`. Gap: "Form validation success state not explicitly captured".
- **fit**: partial — the full success/warning/error triplet, warm-charcoal ink, sober 8px buttons and database-property-style tag pairs suit us, but the documented surface is a pastel, illustration-heavy marketing site rather than the reading editor.
- **borrowable**: "`badge-tag-orange`: backgroundColor `{colors.card-tint-peach}` (#ffe8d4), textColor `{colors.brand-orange-deep}` (#793400), rounded `{rounded.sm}`, padding 2px 8px" — tint + deep-ink tags at 6px (rectangular, not pill).

## nvidia
- **canvas**: both — light `canvas: "#ffffff"` for body content, dark `surface-dark: "#000000"` for hero/footer "chapters".
- **accent discipline**: 1 accent `primary: "#76b900"` (`primary-dark: "#5a8d00"`); editorial accents (`accent-purple: "#952fc6"`, `accent-purple-pale: "#f9d4ff"`, `accent-yellow-pale: "#feeeb2"`, `accent-green-pale: "#bff230"`) "used sparingly inside long-form content". Rules: "Reserve `{colors.primary}` for primary CTAs, active states, decorative corner squares, and the NVIDIA wordmark itself. Treat it as a precious resource."; "Don't add a second accent color for variety. The system is intentionally one-color."
- **semantic/status colors**: `error: "#e52020"` (`error-deep: "#650b0b"`), `warning: "#df6500"` ("caution callouts, deprecated documentation banners"; `warning-bright: "#ef9100"`), `success-deep: "#3f8500"` ("positive confirmation where NVIDIA Green's saturation would clash"); `link-blue: "#0046a4"` ("reserved for prose-embedded hyperlinks"); tip fill `accent-yellow-pale` ("documentation tip / soft callout fill").
- **radius scale**: none 0px, xs 1px, sm 2px, full 9999px — "no element exceeds 2px radius".
- **body / type**: body-md NVIDIA-EMEA 16px / 1.5; body-sm 15px/1.67; weights 400/700 only.
- **density**: medium — spacing 2…32px, `section: 64px`, 24px card gutters; "Whitespace is structural, not atmospheric."
- **state communication**: `badge-tag` (`surface-soft` bg, `body` text, caption-md, 2px, `4px 10px`, used as "document-type label"); hairline "table cells, comparison panels"; `surface-soft` for "alternating row backgrounds"; warning banners for deprecated docs. No empty/loading states.
- **fit**: partial — it has a complete error/warning/success set with status green deliberately separated from brand green, and hierarchy by weight not color, but the black-chapter marketing frame and 2px engineering harshness are not a student reading UI.
- **borrowable**: "Success Deep (`#3f8500`): positive confirmation where NVIDIA Green's saturation would clash" — keep the status-green distinct from any brand green; plus "Build hierarchy from font weight (400 vs 700) and size, not from color tinting."

## ollama
- **canvas**: light — `canvas: "#ffffff"` "end-to-end with no surface alternation"; single inverted `surface-dark: "#171717"` once per page.
- **accent discipline**: 0 chromatic accents — `primary: "#000000"`. "Don't add brand colors. The system is `{colors.primary}` (black) on `{colors.canvas}` (white) with `{colors.body}` (gray) text. That is it." Only blue is `focus-ring: "rgba(59,130,246,0.5)"`.
- **semantic/status colors**: none defined — "The system has effectively no error/success/warning palette"; `terminal-red: "#ff5f56"`, `terminal-yellow: "#ffbd2e"`, `terminal-green: "#27c93f"` appear "only inside `{component.terminal-card}`".
- **radius scale**: none 0px, sm 6px, md 8px, lg 12px, full 9999px ("pills ... for everything interactive and 12px ... for the few cards").
- **body / type**: body-md `ui-sans-serif` 16px / 1.5 (system-ui); body text color `#737373`; display SF Pro Rounded 36px.
- **density**: airy — `section: 88px` "used liberally"; "Whitespace is the entire layout."
- **state communication**: not covered (no validation, banners or empty states; only `faq-row` 16px 0 with hairline dividers).
- **fit**: partial — the "page as a Markdown document" reading column on system fonts suits long-form study pages, but there is no status vocabulary at all for the dashboard half.
- **borrowable**: "Treat the page like a Markdown document: single reading column, plenty of `{spacing.section}` air between sections, no decorative dividers." (and keep `ui-sans-serif`/system-ui body, which renders Korean natively).

## opencode.ai
- **canvas**: light — warm cream `canvas: "#fdfcfc"` ("the only body background"); `surface-dark: "#201d1d"` only for the hero TUI mockup.
- **accent discipline**: 0 chromatic accents in chrome — ink `#201d1d` is "the brand's only 'color.'" Rule: "Reserve `{colors.accent}` (Apple Blue) and the rest of the semantic ramp for in-TUI states; marketing chrome stays monochrome."
- **semantic/status colors**: full 3-step ramps — info/accent `#007aff` / `#0056b3` / `#004085`; warning `#ff9f0a` / `#cc7f08` / `#995f06` ("caution callouts"); danger `#ff3b30` / `#d70015` / `#a50011` ("destructive confirmation, error state"); `success: "#30d158"` ("positive confirmation").
- **radius scale**: none 0px, sm 4px, full 9999px — "4px for interactive elements and 0px for everything else".
- **body / type**: body-md Berkeley Mono 16px / 1.5 — "100% Berkeley Mono typography across every text role".
- **density**: medium — `section: 96px` between sections, but "List rows sit at 8px vertical; FAQ rows at 12px" and "Don't pad cards with 24px+ internal padding."
- **state communication**: `list-row` (`padding: 8px 0px`), `faq-row`, `badge-news`, ASCII markers "`[+]`, `[-]`, `[x]`" as bullets/toggles. Gaps: "Form validation state styling (success / error inline messages) not present"; in-product TUI "status bar ... not documented here".
- **fit**: partial — monochrome chrome plus a complete info/warning/danger/success ramp and tight 8px list rows suit status lists, but an all-monospace Latin face cannot carry Korean long-form reading.
- **borrowable**: "Don't use the semantic accent ramp (`{colors.accent}`, `{colors.warning}`, `{colors.danger}`, `{colors.success}`) on marketing CTAs. They belong to the in-product [state]" — semantic hues never double as action colors.

## oracle
- **canvas**: light — `canvas: "#ffffff"` on a warm neutral ladder `canvas-soft: "#fbf9f8"` → `canvas-tint: "#f5f4f2"` → `canvas-warm: "#f1efed"` → `hairline: "#e4e1dd"` → `ink-deep: "#211e1c"`.
- **accent discipline**: 0 action chroma — every action is charcoal `primary: "#312d2a"`; `brand-mark: "#c74634"` "the wordmark, and only the wordmark"; one ornament `accent-gold: "#f0cc71"`; band colours `band-teal: "#d6e5e5"`, `band-forest: "#33553c"`. Rule: "Chromatic colour enters the system only as a full section band, never as a control, a card or a border."
- **semantic/status colors**: `error: "#d63b25"` ("validation messaging and error field text"), `focus: "#227e9e"` ("declared once and applied identically on light and dark surfaces"), `disabled-ink: "#aea8a2"`; `link: "#006b8f"`. No success/warning/info.
- **radius scale**: none 0px, xs 4px, sm 6px, md 8px, lg 12px, xl 15px, full 9999px — "4, 6 and 8 all in active use and each assigned to a different control family — buttons, fields, cards".
- **body / type**: body Oracle Sans 16px / 22.4px (1.4); body-loose 16px/24px w350; Georgia serif display on product pages; "Inter" named as closest open substitute.
- **density**: medium — uniform `section: 48px`; "Button padding is a fixed `10px 16px` everywhere"; "content is packed into a 1600px column with 32px gutters and relatively tight card[s]".
- **state communication**: `ex-data-table-cell` ("The header sits one rung up the ladder and rows are divided by a hairline"), `ex-empty-state-card` ("one rung up the ladder, padded to the section rhythm"), `ex-toast` ("bounded by a hairline instead of an elevation"); disabled = `disabled-ink` + `canvas-soft` fill + `hairline` border.
- **fit**: partial — the shadowless warm-neutral ladder with charcoal-only actions is a calm frame in which status hues would be the only chroma, but it defines no success/warning and its "never on a control, a card" chroma rule would have to be broken for status chips.
- **borrowable**: "Build page structure from the neutral ladder. Moving a section one rung is the system's way of saying 'new region'." (with tables whose header "sits one rung up the ladder").

## oura
- **canvas**: light — warm paper `canvas: "#f7f1e8"` ("Don't default backgrounds to white"); black `ink-band: "#000000"` news/footer band; `silver: "#cccac7"` product stage.
- **accent discipline**: 1 action hue `primary: "#2a72de"` + earth ramps (gold `#af751b` / ochre `#bc924c` / gold-deep `#684d07`; clay `#6b443d`, espresso `#39221e`; forest `#224228` / olive `#5c6f5d` / sage `#849671`). Rules: "Reserve `{colors.primary}` strictly for the primary conversion CTA — one blue moment per view, maximum."; "Don't put the mustard/olive accent colors on buttons — they are surfaces and illustration, never actions."
- **semantic/status colors**: `error: "#e33a22"` only ("validation and focus-error state on form fields").
- **radius scale**: none 0px, xs 4px, sm 8px, md 12px, lg 24px, xl 40px, full 9999px.
- **body / type**: body AkkuratLL 18px / 1.5; body-sm 16px/1.5 ("Dense body, links, form text"); display Editorial New serif at weight 300 (100 for lead).
- **density**: airy — spacing tops out at 32px but "Section-to-section rhythm is deliberately large"; "Don't crowd sections — compressing the vertical rhythm collapses the calm, editorial pacing".
- **state communication**: `text-input-focused` ("a `{colors.error}` border for the validation-error state"), circular `stat-badge`, earth ramps for "score data-visualisation"; `ex-data-table-cell`, `ex-empty-state-card`, `ex-toast`.
- **fit**: reject — a photography-led wellness storefront that explicitly forbids dense sections and offers only an error color, the opposite of a scan-in-seconds status board.
- **borrowable**: "one blue moment per view, maximum" (single-CTA budget).

## pinterest
- **canvas**: light — `canvas: "#ffffff"`, `surface-soft: "#fbfbf9"`, warm-cream `surface-card: "#f6f6f3"`.
- **accent discipline**: 1 saturated accent `primary: "#e60023"` (`primary-pressed: "#cc001f"`); editorial accents `accent-pressed-blue: "#617bff"`, `accent-purple: "#7e238b"`, `accent-purple-deep: "#6845ab"` "used sparingly". Rule: "Reserve `{colors.primary}` (Pinterest Red) for primary CTAs, the active-tab indicator, and the brand wordmark only. It is never decorative."
- **semantic/status colors**: `error: "#9e0a0a"`, `error-deep: "#cc001f"` ("matches the primary-pressed value"), `success-deep: "#103c25"` / `success-pale: "#c7f0da"` ("pale success-pill background"), focus `focus-outer: "#435ee5"` + `focus-inner: "#ffffff"`. No warning/info.
- **radius scale**: none 0px, sm 8px, md 16px, lg 32px, full 9999px.
- **body / type**: body-md Pin Sans 16px / 1.4; fallback stack `-apple-system` → `system-ui` → `Segoe UI` → `Roboto`.
- **density**: medium — `section: 64px`; "Pin grids use `{spacing.sm}` (8px) gutters"; modals 32px padding.
- **state communication**: `filter-chip` / `filter-chip-active` (ink fill); success pill bg; body-sm-strong "Search-result count label, table-header text". Gap: "Form validation states (success / error inline messages) not documented".
- **fit**: reject — a masonry photo-discovery system whose brand red is literally the error-deep value, so "failed" and "primary action" would be the same color.
- **borrowable**: the focus stack — `focus-outer: "#435ee5"` "appears as a 2px outer outline around focused inputs and buttons" with `focus-inner: "#ffffff"` "white inner gap".

## playstation
- **canvas**: both (three modes) — `canvas-dark: "#000000"`, `canvas-light: "#ffffff"`, and `primary: "#0070d1"` blue chapters alternating down the page.
- **accent discipline**: 2 CTA hues — `primary: "#0070d1"` (pressed `#0064b7`, active `#004d8d`) and `commerce: "#d53b00"` — plus the PS Plus gold gradient `#ffce21` → `#f5a623` → `#ee8e00` and a page-only `marathon-yellow: "#deff20"`. Rules: "The blue band is precious — at most one full-bleed blue band per page."; "Reserve `{colors.commerce}` (orange) for store/buy/pre-order CTAs only."
- **semantic/status colors**: `warning: "#c81b3a"` ("validation errors and destructive confirmation copy" — a red named warning); `link-light: "#0064b7"`, `link-dark: "#53b1ff"`; `badge-info` filled with primary blue. No success.
- **radius scale**: none 0px, sm 4px, md 8px, lg 16px, full 9999px.
- **body / type**: body-md PlayStation SST 18px / 1.5; body-sm 16px/1.5; display at weight 300; default paragraph color `rgba(0,0,0,0.6)`.
- **density**: airy — `section: 96px`; "Hero band padding: 96px vertical / 48px horizontal"; imagery "60-90% of the band's vertical height".
- **state communication**: `badge-info` (primary fill, caption-sm, pill, `4px 10px`), `support-row` (`16px 0px`); "the support page uses the light-canvas mode exclusively". Gaps: Store "dense data-table layout that this document does not describe"; "Form validation states ... not present ... beyond the `{colors.warning}` color token".
- **fit**: reject — a launch-trailer system of full-bleed black/white/blue chapters dominated by key art, with no success state and an error red mislabeled "warning".
- **borrowable**: "the support page uses the light-canvas mode exclusively while marketing pages alternate" — utility screens drop the brand theatrics.

## posthog
- **canvas**: light — warm cream `canvas: "#eeefe9"` ("Never substitute pure white as the canvas"); white cards `surface-card: "#ffffff"`; doc body `surface-doc: "#fcfcfa"`.
- **accent discipline**: 1 loud accent `primary: "#f7a501"` (pressed `#dd9001`, active `#b17816`). Rules: "Reserve `{colors.primary}` (yellow-orange) for the primary CTA pill only"; "Don't add a second saturated chromatic CTA. Yellow-orange is the only loud color in the system."
- **semantic/status colors**: four callout pairs — info `accent-blue: "#2c84e0"` / `accent-blue-soft: "#dceaf6"` ("Tip / Info"); warning `accent-red: "#cd4239"` / `accent-red-soft: "#f7d6d3"` ("Warning / Caution"); success `accent-green: "#2c8c66"` / `accent-green-soft: "#d9eddf"` ("Success / Positive"); note `accent-purple: "#7c44a6"` / `accent-purple-soft: "#e7d8ee"` ("Note / Reference"). Links `#1d4ed8`, `#1078a3`.
- **radius scale**: none 0px, xs 2px, sm 4px, md 6px, lg 8px, full 9999px — "clusters around 4–6px for nearly everything".
- **body / type**: body-md IBM Plex Sans Variable 16px / 1.5; body-sm 15px/1.71; caption-xs 12px "Inline badge label". (Outside the file: IBM Plex has a Korean sibling, IBM Plex Sans KR.)
- **density**: medium — `section: 80px` on marketing; "doc articles tighten internal spacing to `{spacing.md}` (12px) between paragraphs to maximize information density"; sticky 240px `doc-sidebar`; cards 24px ("Don't pad cards with 32px+").
- **state communication**: "Callout Banners" — `banner-tip-blue/-green/-red/-purple` (soft bg, ink text, body-md, 6px, `16px 20px`, emoji prefix 💡 ✅ ⚠️ 📘): "The four-color callout family is the brand's information-architecture vocabulary for inline tips/warnings/info inside long-form documentation." Also `badge-uppercase`, `badge-promo`, `product-tab-active`.
- **fit**: strong — a docs-first system with a complete four-state callout vocabulary, a sticky doc sidebar, tight paragraph rhythm for long reading and a single loud accent maps well onto both our status cards and study pages (drop the hedgehogs).
- **borrowable**: the callout family: "`banner-tip-green` — backgroundColor `{colors.accent-green-soft}`, textColor `{colors.ink}`, rounded `{rounded.md}`, padding 16px 20px" (+ blue/red/purple), kept "only inside doc article body".

## raycast
- **canvas**: dark only — `canvas: "#07080a"` with ladder `surface: "#0d0d0d"` → `surface-elevated: "#101111"` → `surface-card: "#121212"`. "Don't introduce a light mode. The system is dark-only by design."
- **accent discipline**: 0 chromatic chrome accents — primary CTA is white `primary: "#ffffff"`; four category accents live only in illustrations. Rule: "Use saturated category accents (`{colors.accent-yellow}`, `{colors.accent-red}`, `{colors.accent-green}`, `{colors.accent-blue}`) only inside extension and feature illustrations — never on chrome buttons or text."
- **semantic/status colors**: info `accent-blue: "#57c1ff"` / `rgba(87,193,255,0.15)`; error `accent-red: "#ff6161"` / `rgba(255,97,97,0.15)` ("destructive/error indicator"); success `accent-green: "#59d499"` / `rgba(89,212,153,0.15)`; warning `accent-yellow: "#ffc533"` / `rgba(255,197,51,0.15)`.
- **radius scale**: none 0px, xs 4px, sm 6px, md 8px, lg 10px, xl 16px, full 9999px ("most chrome at 6–10px").
- **body / type**: body-md Inter 16px / 1.6 with `"calt", "kern", "liga", "ss03"`; body-sm 14px/1.6; body-sm-strong "table-header text".
- **density**: medium — `section: 96px`, but "The system runs tight at 16–24px in-card padding"; `command-palette-row` padding `6px 10px`.
- **state communication**: `command-palette-row` / `command-palette-row-active` (active = `surface-card` fill), `badge-info-soft` (`accent-blue-soft` bg, `accent-blue` text, 4px, `2px 8px`), `badge-pro`; comparison table rows separated by `hairline-strong`. No empty/loading.
- **fit**: partial — the command-palette list rows and the 15%-tint semantic chip recipe fit a keyboard-scannable course list, but the system is dark-only by rule and bars semantic hues from text and chrome.
- **borrowable**: "`badge-info-soft`: backgroundColor `{colors.accent-blue-soft}` (rgba(87,193,255,0.15)), textColor `{colors.accent-blue}`, rounded 4px, padding 2px 8px" — one 15%-soft + full-hue pair per status.

## renault
- **canvas**: both — light `canvas: "#ffffff"` ("for browsing"), dark `surface-dark: "#000000"` ("for storytelling") in full-bleed bands.
- **accent discipline**: 1 accent `primary: "#ffed00"` (`primary-deep: "#e6d200"`). Rules: "Reserve `{colors.primary}` exclusively for primary CTAs, 'yeni'/'NEW' badges, and at most one accent promo tile per band"; "Yellow + white is forbidden."; "Don't introduce a secondary accent colour".
- **semantic/status colors**: `error: "#be6464"` ("muted desaturated red ... for inline form errors"), `warning: "#f0ad4e"` ("amber alert"), `success: "#8dc572"` ("muted green confirmation"), `info: "#337ab7"` ("informational chips"); "semantic colours ... are functional, not decorative". `link: "#0000ee"` fallback only.
- **radius scale**: none 0px, xs 2px, sm 3px, md 4px, pill 46px, full 9999px.
- **body / type**: body-md NouvelR 16px / 1.4; body-sm 14px/1.57; body-lg 18px/1.5; weights 400/700 only.
- **density**: medium — `section: 80px` (40px mobile); `configurator-row` `padding: 24px 0` with hairline; "padding is generous but never airy — the brand is mass-market, so density is acceptable".
- **state communication**: `configurator-row` (hairline-divided rows), `badge-new` (yellow pill); semantic tokens are defined but no alert/badge/empty component uses them.
- **fit**: partial — a complete four-state semantic set and catalogue-style hairline rows help, but it is photography-first automotive whose yellow accent would sit next to the amber warning and whose muted success green is weak as text.
- **borrowable**: "Don't pair light grey text on white. Body text steps through `{colors.body}`, `{colors.charcoal}`, `{colors.mute}` — `{colors.ash}` and `{colors.stone}` are reserved for placeholders and disabled states."

---

## Ranking

Tally (28 brands): strong 4 (mintlify, mydealz, nerdwallet, posthog) · partial 16 · reject 8 (jobright, lamborghini, mastercard, mistral.ai, nintendo-2001, oura, pinterest, playstation).

### Top 5 fits
Only four files earned "strong"; slot 5 is the best partial.

1. **posthog** (strong) — The only file in this batch that is docs-first *and* has a full four-state callout set: info/warning/success/note soft-tint banners "inside long-form documentation". It also has a sticky doc sidebar, 12px paragraph rhythm and one loud accent. It covers both the status cards and the study pages.
2. **mintlify** (strong) — A 3-column documentation layout (sidebar / prose / TOC), flat hairline tables, active-state indicators, and the rule "never compress" body below 16px/1.50. It is the best template for long-form study and transcript pages. Its status set is thinner (success tint, warn, error, tag).
3. **mydealz** (strong) — The closest analogue to "what changed today": a feed of white hairline cards on a gray canvas, a relative-time `timestamp-pill`, an "expiring" `warning-badge`, and "color is reserved for status". Drop the hot/cold vote and the 540px pills.
4. **nerdwallet** (strong) — Dense comparison tables ("single hairline rule and no vertical dividers"), a 40px maximum section gap, mint washes instead of shadows, and square 2px controls. Weak points: the weight-300 body must be raised for Hangul, and its only semantic colors are error and info.
5. **meta** (best partial) — The clearest three-level status vocabulary: success ("In stock"), attention ("Mid-priority alerts"), critical ("Validation errors"). That maps onto collected / awaiting-auth / failed, and it comes with a real error-input spec. The commerce photography and 32–40px cards are not borrowable.

### 5 clearest rejects
1. **lamborghini** — True-black, all-caps cinematic stage that lists "busy layouts with many small elements" as a Don't. It has no status colors.
2. **mastercard** — Calls itself "the opposite of dense dashboard UIs". It is built on orbiting circular portraits and asymmetric placement.
3. **nintendo-2001** — 12px Arial body on a fixed 780px canvas with "Horizontal scroll (no reflow)". That fails on phones and for Korean reading.
4. **playstation** — Full-bleed black/white/blue launch-trailer chapters with key art filling 60–90% of each band. It has no success state, and its "warning" token is an error red.
5. **pinterest** — A masonry photo-discovery system. Its brand red is literally the `error-deep` value (`#cc001f`), so "failed" and "primary action" would look the same.

(Also rejected, less clear-cut: jobright (mint marketing pills, no status colors), mistral.ai (all-orange sunset palette leaves no distinct warning hue), oura (wellness storefront that forbids crowding).)

### Caveats for whoever uses this
- Many frontmatter files share one generated template. mintlify, miro, mistral.ai, mongodb and notion all have the identical spacing ladder 4px…`hero: 120px` (minimax is the same except `hero: 96px`), a "Badges & Status" subsection, and a "Form validation success state not explicitly captured" line. Read their tokens as extractions, not brand-published specs.
- The `ex-*` components (`ex-data-table-cell`, `ex-empty-state-card`, `ex-toast`, `ex-app-shell-row`) are template boilerplate that is injected identically across brands. Some copies still say "Header uses mono-caps eyebrow typography" while pointing at a non-mono token. Don't count them as evidence that a brand designed empty states or tables.
- Dark-only systems (linear.app, raycast) and all-mono systems (opencode.ai) were held to "partial": their status structure is good, but a Korean long-form reading product needs a light canvas and a Hangul-capable sans.
