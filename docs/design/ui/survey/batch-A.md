<!-- Model-generated survey record (batch  of 3), produced 2026-11-29 by a delegated read of ui-library/awesome-design-md/design-md/*/DESIGN.md. Values are quoted from those files; verdicts are the surveying agent's. UI_DESIGN.md cites the original files directly for every claim it relies on — this file is the route map, not the evidence. -->

# Design-language survey, batch A (28 brands)

Source: `/home/user/LMS-BOT/ui-library/awesome-design-md/design-md/<brand>/DESIGN.md` (frontmatter tokens + Colors / Shapes / Layout spacing / status-like Components / Do's and Don'ts / Known Gaps). Read-only survey; values are quoted from the files. Where a file has no such section, the field says so.

Product lens: Korean-language student dashboard for the Soongsil LMS proxy. It needs to scan in seconds (per-course collection status: collected / awaiting-auth / failed; announcements, deadlines, cancellations) and to read long text (transcripts, study pages). It is not a marketing page and not an entertainment UI.

---

### 1win
- **canvas:** dark, `canvas: #141415` (surface `#2e3035`)
- **accent discipline:** 2 accents: primary `#00b24b` (green), secondary `#0075ff` (blue). Rule: "Don't add a third structural accent; the system is green + blue only."
- **semantic/status colors:** none defined (no Semantic section; the blue `pill-badge` doubles as the "status/count badge")
- **radius scale:** xs 4 / sm 6 / md 8 / lg 10 / xl 12 / card 16 / full 999px
- **body / type:** `body` 14px / 1.4 / weight 600; Inter ("there is no Inter 400 here; body copy is semibold")
- **density:** dense. Spacing 2-32px (2,4,8,12,16,20,24,32); "Density is the point — tiles pack close together"; buttons 8x12px padding
- **state communication:** `pill-badge` "the solid blue status/count badge"; `ex-toast` / `ex-empty-state-card` are only listed as "Examples (illustrative)"
- **fit:** reject. It is a casino/sportsbook UI on a near-black canvas with semibold-only 14px text, the entertainment register we explicitly rule out.
- **borrowable:** "Don't rely on drop shadows for elevation; the surface brightness step is the elevation language." (only as a general idea)

### airbnb
- **canvas:** light, `canvas: #ffffff` ("Airbnb does not have a dark mode on the public web")
- **accent discipline:** 1 accent: Rausch `#ff385c` (active `#e00b41`, disabled `#ffd1da`), "The single brand color". Sub-brand Luxe `#460479` and Plus `#92174d` are "sub-product only".
- **semantic/status colors:** error `#c13515` (hover `#b32505`); legal-link `#428bff`. No success/warning/info.
- **radius scale:** none 0 / xs 4 / sm 8 / md 14 / lg 20 / xl 32 / full 9999px
- **body / type:** `body-md` 16px / 1.5 / 400 (`body-sm` 14px / 1.43); Airbnb Cereal VF (Circular fallback)
- **density:** medium. 4px base; section 64px ("tighter than typical SaaS marketing (80–96px)"); cards 16px apart ("open hero, dense marketplace below")
- **state communication:** date picker: "40×40px circular cell… Range states between two selected days carry a `surface-soft` lozenge background". Known Gaps: "Loading states / skeleton screens: not visible"; full input error combination "was not visible".
- **fit:** partial. The white canvas and 16/1.5 body suit reading, but the hot-red brand accent would collide with a "failed" status, and the system is built around photo-first marketplace cards.
- **borrowable:** Error red "Distinct from Rausch — slightly darker, more saturated red" (keep the error color separate from any brand accent).

### airtable
- **canvas:** light, `canvas: #ffffff` (surface-dark `#181d26` bands)
- **accent discipline:** the primary action is near-black `#181d26`; the brand comes from signature card surfaces: coral `#aa2d00`, forest `#0a2e0e`, cream `#f5e9d4`, peach `#fcab79`, mint `#a8d8c4`, yellow `#f4d35e`, mustard `#d9a441`, "never as accents on a small element". Link `#1b61c9`. Rule: "Reserve `button-primary` for one primary action per viewport."
- **semantic/status colors:** info `#254fad` + info-border `#458fff`; success `#006400` + success-border `#39bf45`. No warning/danger (Known Gaps: "error and success states for inputs would need a dedicated form page").
- **radius scale:** xs 2 / sm 6 / md 10 / lg 12 / pill 9999 (pricing only) / full 9999px
- **body / type:** `body-md` 14px / 1.25 / 400; Haas (Haas Groot Disp for display, Inter Display for pricing)
- **density:** airy. Section 96px is the "universal vertical rhythm constant"; card padding 32-48px
- **state communication:** only "Inline info badges and focused-input outline" (info) and "Confirmation states" (success); otherwise not covered
- **fit:** partial. The sober white/dark-ink base and paired fill/border semantic tokens fit, but a 14px / 1.25 body is too tight for long Korean text, and the signature-card pacing is marketing rhythm.
- **borrowable:** Paired semantic tokens: "Info (`#254fad`) and Info Border (`#458fff`): Inline info badges", plus success `#006400` / `#39bf45`.

### aljazeera
- **canvas:** both. The news side is light, `canvas: #ffffff`; the corporate network pages are dark, `network-canvas: #181818`.
- **accent discipline:** orange `#fa9000`, "Identity, never interaction"; live-red `#c31833`, "The color of 'happening now' and nothing else"; network family gold `#dba200`, amber `#ffa000`, select-gold `#ffc500`, rails teal `#00cbca` / crimson `#bc0000`. Rule: "Don't introduce new accent hues; the palette's color budget is spent".
- **semantic/status colors:** "The only semantic signal is `live-red` for live/breaking state. There are no success or warning colors — news chrome stays neutral."
- **radius scale:** xs 2 / sm 4 / md 10 / lg 18 / xl 22 / full 9999px ("bimodal: … badges stay near-square (2-10px) while every control is a capsule")
- **body / type:** `body` 16px / 1.5 / 400 (body-sm 14px / 1.45); Roboto 300-900
- **density:** dense. Spacing 2-30px; "Whitespace is rationed like column inches… separation comes from hairline rules, timestamps, and weight contrast rather than air."
- **state communication:** `live-badge` / `breaking-band` / `live-strip-item`: "`live-red` dots on a `silver` rail beside timestamped `body-sm` items"; `label-black` 14px/900 for "Trending, LIVE, and status labels"; `most-popular-row`. The toast and empty state appear only as illustrative examples.
- **fit:** strong. "What changed today" is a news-feed problem: dense white paper, hairline rules, timestamped timeline strips and one reserved "happening now" color map directly onto announcements and deadlines (success/warning would need to be added).
- **borrowable:** "Reserve `live-red` strictly for live/breaking state… if it isn't live coverage, it isn't red."

### apple
- **canvas:** light, `canvas: #ffffff` / `canvas-parchment: #f5f5f7`, alternating with dark tiles `#272729` (light is dominant)
- **accent discipline:** 1 accent: Action Blue `#0066cc` (focus `#0071e3`, on-dark `#2997ff`). "The single accent is non-negotiable."
- **semantic/status colors:** none defined (Known Gaps: "Form validation and error states were not surfaced")
- **radius scale:** none 0 / xs 5 / sm 8 / md 11 / lg 18 / pill 9999 / full 9999px
- **body / type:** `body` 17px / 1.47 / 400; SF Pro Text (SF Pro Display for headlines)
- **density:** airy. Section 80px; "Every tile begins with at least 64px of air above its headline"; only the footer is "deliberately dense"
- **state communication:** not covered
- **fit:** partial. The 17px / 1.47 body and one-blue discipline suit long study pages, but the gallery-scale whitespace and full-bleed tiles waste the space a scan-in-seconds status dashboard needs, and no status palette is defined.
- **borrowable:** "Don't tighten line-height below 1.47 for body copy — the editorial leading is part of the brand."

### binance
- **canvas:** both. Dark is the marketing default, `canvas-dark: #0b0e11`; light is for transactional pages, `canvas-light: #ffffff`.
- **accent discipline:** 1 accent: yellow `#fcd535` (active `#f0b90b`); turquoise `#2dbdb6` is a "single-product accent". "The system has exactly one accent".
- **semantic/status colors:** trading-up `#0ecb81`, trading-down `#f6465d` (text only, "Never as a button background"); info `#3b82f6`. No warning.
- **radius scale:** xs 2 / sm 4 / md 6 / lg 8 / xl 12 / pill 9999 / full 9999px
- **body / type:** `body-md` 14px / 1.5 / 400; BinanceNova for text, BinancePlex "for every number"
- **density:** dense. "Binance is denser than typical marketing sites"; `markets-row` has "12px vertical padding, hairline divider between rows"; section 80px
- **state communication:** `price-up-cell` / `price-down-cell`: "Always paired with a small triangle arrow indicating direction"; trading colors are "expressed as text color or small badge fill — never as a card surface".
- **fit:** partial. The table rows and the "status as text color plus glyph" rule map well onto per-course status rows, but the dark crypto-yellow default and 14px body suit trading, not long Korean reading.
- **borrowable:** "Don't use trading-up / trading-down as background fills on cards… expressed as text color or small badge fill — never as a card surface."

### bmw
- **canvas:** light, `canvas: #ffffff` (the description says "cream-tinted white", but the token is #ffffff); dark navy hero bands `surface-dark: #1a2129`
- **accent discipline:** 1 accent: BMW Blue `#1c69d4` (active `#0653b6`). The M tricolor `#0066b1` / `#1c69d4` / `#e22718` is "Never as CTA colors". "Don't add a brand color other than blue".
- **semantic/status colors:** success `#22c55e` ("Confirmation messages and 'available' indicators"), warning `#f59e0b` ("Warning callouts"), error `#dc2626` ("Validation errors")
- **radius scale:** none 0 (dominant) / xs 2 / sm 4 / md 8 / lg 12 / pill 9999 / full 9999px ("rectangular for everything, circular only for icon buttons")
- **body / type:** `body-md` 16px / 1.55 / weight 300; BMW Type Next Latin (Inter 700/300 as the substitute)
- **density:** medium. Section 80px ("tighter than BMW M's 96px"); card padding 24px; "more dealership-functional"
- **state communication:** `category-tab-active` gets a "2px ink underline"; Known Gaps: "Form validation states beyond `text-input` focus were not extracted"; on the dealer inventory "UI density rises (filters, tables, prices)". Otherwise not covered.
- **fit:** partial. It has a full success/warning/error triad and 16 / 1.55 leading, but a Light-300 body weight renders thin in Hangul, and the all-0px automotive voice is cold for a student tool.
- **borrowable:** "Success (`#22c55e`): Confirmation messages and 'available' indicators." (a complete triad with stated roles)

### bmw-m
- **canvas:** dark, `canvas: #000000` ("True black")
- **accent discipline:** the primary is white `#ffffff` (outline buttons); the M tricolor `#0066b1` / `#1c69d4` / `#e22718` is "Never as a button fill or surface"; electric-blue `#0653b6` is for EV pages only.
- **semantic/status colors:** warning `#f4b400` ("very sparingly"), success `#0fa336` ("rare on marketing surfaces"). No error/info.
- **radius scale:** none 0 / xs 2 / sm 4 / md 6 / full 9999px ("almost always 0, sometimes circular")
- **body / type:** `body-md` 16px / 1.5 / 300 in body grey `#bbbbbb`; BMWTypeNextLatin Light
- **density:** airy. Section 96px, xl 40px, xxl 64px; photo-led
- **state communication:** not covered (Known Gaps: "Form validation states… not extracted")
- **fit:** reject. A true-black canvas, light-300 grey body and UPPERCASE motorsport display work against both long Korean reading and quick status scanning.
- **borrowable:** -

### bugatti
- **canvas:** dark, `canvas: #000000` ("Pure black")
- **accent discipline:** effectively 0 accents. Primary is white `#ffffff`; the only chromatic token is link `#c3d9f3`, "essentially the entire chromatic vocabulary". "Don't introduce any accent color outside `link`."
- **semantic/status colors:** warning `#d4a017` ("Almost never appears on marketing surfaces"), success `#5fa657` ("Order confirmation states (rare…)"). No error/info.
- **radius scale:** none 0 / pill 9999 / full 9999px ("No 4px, no 8px, no 12px in between")
- **body / type:** `body-md` 16px / 1.5 / 400; Bugatti Text Regular (serif) for body, with Bugatti Display and Bugatti Monospace
- **density:** airy. Section 120px; "Compressing the whitespace to 'fit more content' breaks the brand's fundamental contract"
- **state communication:** `category-tag` + `date-pill`: "No background fill, no border. The 'tag' is the type itself." Known Gaps: "error / success states are inferred from general standards"
- **fit:** reject. A pure-black canvas plus a "never compress whitespace" contract is the opposite of a dashboard read in seconds.
- **borrowable:** "The 'tag' is the type itself." (fill-less metadata labels for dates and categories)

### cal
- **canvas:** light, `canvas: #ffffff` (dark footer `surface-dark: #101010`)
- **accent discipline:** near-monochrome. Primary `#111111`; brand-accent `#3b82f6` "used sparely"; badge pastels orange `#fb923c` / pink `#ec4899` / violet `#8b5cf6` / emerald `#34d399` "never on hero CTAs". Rule: "The system is monochrome at the action layer."
- **semantic/status colors:** success `#10b981` ("Confirmation states, success badges in product UI"), warning `#f59e0b` ("Warning callouts"), error `#ef4444` ("Validation errors")
- **radius scale:** xs 4 / sm 6 / md 8 / lg 12 / xl 16 / pill 9999 / full 9999px ("Don't use rounded radius beyond `rounded.xl` (16px) on cards")
- **body / type:** `body-md` 16px / 1.5 / 400; Inter for body, Cal Sans for display, JetBrains Mono for code
- **density:** airy (marketing). Section 96px, card padding 32px; "never densely packed lists"
- **state communication:** `badge-pill` 13px/500, "padding 4px × 12px"; Known Gaps: validation states "not extracted"; "The actual booking widget surface… out of scope"
- **fit:** strong. It is calendar/scheduling software with a white canvas, a 16 / 1.5 Inter body and a full success/warning/error triad, and its monochrome action layer leaves color free for status (marketing whitespace has to be tightened).
- **borrowable:** "Don't use accent colors… on primary CTAs. The system is monochrome at the action layer."

### claude
- **canvas:** light, warm cream `canvas: #faf9f5` (dark product/footer surfaces `#181715`)
- **accent discipline:** coral `#cc785c` (active `#a9583e`) plus small companions: accent-teal `#5db8a6` ("terminal status indicators, 'active connection' dots") and accent-amber `#e8a55a` ("category badges"). Rule: "The coral is scarce on individual elements and generous only on full-bleed coral callout cards."
- **semantic/status colors:** success `#5db872` ("Green status dots, 'available' indicators"), warning `#d4a017`, error `#c64545`
- **radius scale:** xs 4 / sm 6 / md 8 / lg 12 / xl 16 / pill 9999 / full 9999px
- **body / type:** `body-md` 16px / 1.55 / 400; StyreneB (Inter substitute) for body, Copernicus / Tiempos serif for display, JetBrains Mono for code (14px / 1.6)
- **density:** airy. Section 96px, card padding 32px; "reads like a long-form magazine column"
- **state communication:** `badge-pill`, `badge-coral` for "NEW", "BETA"; status dots via success / accent-teal; Known Gaps: validation states "not extracted", and the claude.ai product surface is out of scope
- **fit:** strong. The warm cream canvas, 16 / 1.55 body and serif display are built for long reading (transcripts, study pages), and a full semantic triad with status dots exists; watch that coral `#cc785c` and error `#c64545` are near in hue.
- **borrowable:** The reading pair `canvas: #faf9f5` + `body: #3d3d3a` at `body-md` 16px / 1.55 ("Tinted cream — warm, deliberately not pure white").

### clay
- **canvas:** light, cream `canvas: #fffaf0`
- **accent discipline:** primary `#0a0a0a`; 7 saturated brand surfaces: pink `#ff4d8b`, teal `#1a3a3a`, lavender `#b8a4ed`, peach `#ffb084`, ochre `#e8b94a`, mint `#a4d4c5`, coral `#ff6b5a`. Rule: "Cycle saturated feature cards across the page"; "Don't use a 7th brand-color card."
- **semantic/status colors:** success `#22c55e`, warning `#f59e0b`, error `#ef4444` (one-word roles only)
- **radius scale:** xs 6 / sm 8 / md 12 / lg 16 / xl 24 / pill 9999 / full 9999px
- **body / type:** `body-md` 16px / 1.55 / 400; Inter for body, Plain Black for display
- **density:** airy. Section 96px, card padding 32px
- **state communication:** `category-tab-active` gets a "cream-card background + ink text"; `badge-pill`; the in-app data tables are "out of scope". Otherwise not covered.
- **fit:** reject. Claymation 3D art and rotating saturated card colors are playful marketing, and the status colors would drown among seven saturated brand surfaces.
- **borrowable:** -

### clickhouse
- **canvas:** dark, `canvas: #0a0a0a` ("Near-pure black")
- **accent discipline:** 1 accent: electric yellow `#faff69` (active `#e6eb52`). "Don't introduce a second brand color. ClickHouse is monochromatic + yellow."
- **semantic/status colors:** accent-emerald / success `#22c55e` ("Success states, 'active' status indicators in product UI"), accent-rose / error `#ef4444` ("Error states, 'down' indicators"), accent-blue `#3b82f6` ("Info states, code-syntax highlighting"), warning `#f59e0b` (token only)
- **radius scale:** xs 4 / sm 6 / md 8 / lg 12 / pill 9999 / full 9999px
- **body / type:** `body-md` 16px / 1.55 / 400 in `#cccccc`; Inter, with JetBrains Mono for code
- **density:** medium. "dense, slightly-compressed whitespace appropriate for a developer-tooling brand", but section 96px and card padding 32px
- **state communication:** `badge-pill` is dark; `badge-yellow` is for "NEW"; Known Gaps: the "query console, monitoring dashboards, table browser" are out of scope
- **fit:** partial. It has a complete status palette with explicit "active"/"down" meanings that fits collection status, but near-black with `#cccccc` body tires the eye over long Korean text, and the yellow brand does not carry over to a light theme.
- **borrowable:** "Accent Emerald (`#22c55e`): Success states, 'active' status indicators… Accent Rose (`#ef4444`): Error states, 'down' indicators." (each status color names the state it means)

### cohere
- **canvas:** light, `canvas: #ffffff` (dark bands deep-green `#003c33`, dark-navy `#071829`)
- **accent discipline:** near-black primary `#17171c`; action-blue `#1863dc` (links, pagination); coral `#ff7759` / coral-soft `#ffad9b` (taxonomy). Rules: "Use coral for editorial taxonomy and small warm accents, not as the main CTA system" and "Do not turn coral or blue into broad decorative surface colors."
- **semantic/status colors:** focus-blue `#4c6ee6`, form-focus `#9b60aa`, error `#b30000` ("associated with validation-like states"). No success/warning.
- **radius scale:** xs 4 / sm 8 / md 16 / lg 22 / xl 30 / pill 32 / full 9999px (`full` for "Round status elements")
- **body / type:** `body` 16px / 1.5 / 400; Unica77 Cohere Web for body/UI, CohereText / CohereMono for display
- **density:** airy overall. Spacing has many one-offs, 2-80px; "Cohere uses whitespace as a trust signal. … Dense content appears only where it serves the information architecture: research paper rows…"
- **state communication:** `research-table`: "Rule-separated publication list with title left, topic pills centered, and date right. Rows are tall, white, and border-driven". The agent console has "small status chips". Known Gaps: "blank testimonial placeholders are documented as placeholder skeleton surfaces"
- **fit:** partial. The rule-separated title/topic/date row is a ready-made announcement list on a white canvas, but there is no success/warning palette, and the 96px hero display with large white gaps is marketing scale.
- **borrowable:** "Do not make every section card-based; Cohere often uses unframed rows, rules, and open space."

### coinbase
- **canvas:** light, `canvas: #ffffff` (dark heroes `surface-dark: #0a0b0d`)
- **accent discipline:** 1 accent: Coinbase Blue `#0052ff` (active `#003ecc`); accent-yellow `#f4b000` is "Illustrative-only, not an action color". "Coinbase Blue is the only action color; trading green/red are semantic-only."
- **semantic/status colors:** semantic-up `#05b169`, semantic-down `#cf202f` ("text color only"). No warning/info.
- **radius scale:** none 0 / xs 4 / sm 8 / md 12 / lg 16 / xl 24 / pill 100 / full 9999px
- **body / type:** `body-md` 16px / 1.5 / 400 in `#5b616e`; Coinbase Sans for body, Coinbase Display for display, Coinbase Mono for numbers
- **density:** airy (marketing). Section 96px; "Density lives behind login walls, not on marketing."
- **state communication:** `asset-row`: "Background transparent, 1px hairline divider… 24h change column"; price cells "Color only — green or red text…, no background fill"; `pricing-tier-featured`: "visual inversion signals 'highlighted choice' without colored ribbons"
- **fit:** partial. The calm white financial-editorial base with text-only semantic cells fits, but it defines only up/down semantics (nothing for "awaiting-auth") and runs a 96px marketing rhythm.
- **borrowable:** `asset-row`: "Background transparent, 1px hairline divider. Layout: 32px circular asset icon left, asset name + ticker, price column…, 24h change column" (a template for per-course rows)

### composio
- **canvas:** dark, `canvas: #0f0f0f` (canvas-deep `#000000` for terminals)
- **accent discipline:** 1 accent: `#0007cd` (glow `#1a26ff`); cyan `#00d4ff` and violet `#7b3aed` are "illustrative-only". "Don't introduce a secondary brand color."
- **semantic/status colors:** success `#33d17a` ("'Online', 'active' indicators"), error `#ff4d4d` ("Validation errors"). No warning/info.
- **radius scale:** none 0 / xs 4 / sm 6 / md 8 / lg 12 / xl 16 / pill 9999 / full 9999px
- **body / type:** `body-md` 16px / 1.5 / 400 in `#a8a8a8`; abcDiatype (Inter substitute), JetBrains Mono for code
- **density:** medium. "whitespace can stay tight without feeling crowded"; section 96px, 24px between cards
- **state communication:** uppercase `badge-pill` only; Known Gaps: "toolkit dashboards, agent playground" are behind login. Otherwise not covered.
- **fit:** reject. It is dev-tool marketing: a near-black canvas, grey `#a8a8a8` body and a spotlight-glow terminal hero, with nothing aimed at reading or status scanning.
- **borrowable:** -

### cursor
- **canvas:** light, warm cream `canvas: #f7f7f4` (cards `#ffffff`)
- **accent discipline:** 1 action accent: Cursor Orange `#f54e00` (active `#d04200`), "Used scarcely". There is a scoped stage palette: thinking `#dfa88f`, grep `#9fc9a2`, read `#9fbbe0`, edit `#c0a8dd`, done `#c08532`, with the rule "Use timeline pastels only inside in-product agent visualizations — never as system action colors."
- **semantic/status colors:** success `#1f8a65` ("Confirmation indicators"), error `#cf2d56` ("Validation errors"). No warning/info.
- **radius scale:** none 0 / xs 4 / sm 6 / md 8 / lg 12 / xl 16 / pill 9999 / full 9999px
- **body / type:** `body-md` 16px / 1.5 / 400 in `#5a5852`; CursorGothic (Inter substitute), JetBrains Mono for code (13px / 1.5)
- **density:** medium. Section 80px; "cards within bands sit close (16-24px gap)"; text-input height 44px
- **state communication:** stage pills `timeline-pill-*`: "Marks 'Thinking' stage… 'Done' stage", 11px / 600 uppercase, `rounded.pill`, "padding 4px × 10px". A per-stage status-pill system.
- **fit:** strong. The warm cream canvas with a 16 / 1.5 body and hairline-only depth reads well, and the scoped stage-pill palette maps directly onto a collection pipeline (collected / awaiting-auth / failed); a warning token would have to be added.
- **borrowable:** "Use timeline pastels only inside in-product agent visualizations — never as system action colors." (a dedicated, scoped status-stage palette kept apart from the action color)

### dell-1996
- **canvas:** light, `canvas: #ffffff` inside a literal black page frame (`frame-ink: #000000`)
- **accent discipline:** Dell red `#e91d2a` (CTA panel + phone only), sticker yellow `#fcc20f`, purple `#6a26a4`, link `#0000ee`, and 8 ribbon tints: olive `#8e8a25`, sage `#b3bd95`, salmon `#d77a7a`, peach `#e6915d`, lime `#c0d4a7`, sky `#9ab6c8`, steel `#a5b8c0`, periwinkle `#8c9ae0`. Rule: "The palette is closed by design."
- **semantic/status colors:** none defined
- **radius scale:** none 0 / full 9999px ("square (everything) and round (decorative seal stickers)")
- **body / type:** `body` 14px / 1.4 / 400; Times New Roman for body, Arial Black for display, Helvetica for UI
- **density:** dense. Spacing 2-48px, section 40px; "Catalog density wins over editorial breath"
- **state communication:** not covered (`ex-toast`, `ex-empty-state-card` only as "Examples (illustrative)")
- **fit:** reject. It is a 1996 catalog pastiche (GIF stickers, a 14px Times body, a black frame): novelty, not a legible Korean dashboard.
- **borrowable:** "pick one per product line and stay with it across the line's marketing surfaces" (a stable per-category tint, which would translate to one tint per course)

### dji
- **canvas:** light, `canvas: #ffffff` (canvas-soft `#f7f9fa`, footer `#272727`)
- **accent discipline:** DJI Blue `#0070d5` (brand site) and store-blue `#0060ef` (store), with tint `#deeafd` and link-blue `#1890ff`; tier-orange `#be4e04` and badge-orange `#fa8c16` for rank labels. Rules: "Don't use more than one blue on the same surface" and "Don't use orange for buttons or large fills; it is reserved for small rank labels and the option badge."
- **semantic/status colors:** error `#f5222d` ("'Out of Stock' on unavailable store options"). Nothing else.
- **radius scale:** none 0 / xs 4 / sm 8 / xl 60 / xxl 64 / pill 100 / full 9999px
- **body / type:** `body` 16px / 1.5 / 400 (`ui` 14px / 1.43); Open Sans. Ink is set by opacity: `ink #262626` "(black at 85%)", `ink-secondary #595959` "(65%)", `ink-tertiary #8c8c8c` "(45%)".
- **density:** medium. Spacing 4-64px, section 64px; tiles separated by 16px gutters
- **state communication:** `option-card` states: default "1px `card-border`"; selected "2px `store-blue` ring"; "unavailable has a 1px dashed `dashed-border` border and a red 'Out of Stock' line". Also `comparison-tab-active` ("ink underline") and `faq-row` ("1px `divider` rule beneath")
- **fit:** partial. The white Open Sans base with ink-opacity steps and a clear default / selected / unavailable card trio fit, but it is a product-photo showroom with pill CTAs and nothing aimed at long reading.
- **borrowable:** "unavailable has a 1px dashed `dashed-border` border and a red 'Out of Stock' line" (state carried by border style plus a text line, not by color alone)

### elevenlabs
- **canvas:** light, off-white `canvas: #f5f5f5` (cards `#ffffff`)
- **accent discipline:** 0 chromatic action accents; the primary is ink `#292524`. The gradient orbs (mint `#a7e5d3`, peach `#f4c5a8`, lavender `#c8b8e0`, sky `#a8c8e8`, rose `#e8b8c4`) are "Never as button fills, never as text colors." "Don't introduce a saturated brand action color."
- **semantic/status colors:** success `#16a34a` ("Confirmation"), error `#dc2626` ("Validation errors"). No warning/info.
- **radius scale:** none 0 / xs 4 / sm 6 / md 8 / lg 12 / xl 16 / xxl 24 / pill 9999 / full 9999px
- **body / type:** `body-md` 16px / 1.5 / 400; Inter for body ("+0.15-0.18px tracking"), Waldenburg Light 300 for display
- **density:** airy. Section 96px; "cards inside bands sit close (16-24px gap)"
- **state communication:** `text-input`: "On focus, border thickens to 2px ink"; `badge-pill`. Otherwise not covered.
- **fit:** partial. The calm off-white editorial base and Inter body suit reading, but only success/error are defined, and the decorative orbs and Light-300 display are atmospheric marketing.
- **borrowable:** "Don't drop body Inter to weight 300 to match Waldenburg — body stays at 400/500 for legibility." (this matters for Hangul)

### expo
- **canvas:** light, `canvas: #ffffff`
- **accent discipline:** the primary is black `#000000`; text-link `#0d74ce` is "Scoped narrowly — never on CTAs"; legal link `#476cff`; bright cyan `#47c2ff` (docs widget). "Don't introduce a saturated brand action color. Black is the only CTA fill."
- **semantic/status colors:** warning `#ab6400` ("Warning text inside docs callouts"), preview `#8145b5` ("'Preview' tag color"), success `#16a34a` ("Confirmation"), error `#eb8e90` ("Validation errors"; a pale pink, weak as text)
- **radius scale:** none 0 / xs 4 / sm 6 / md 8 / lg 12 / xl 16 / xxl 24 / pill 9999 / full 9999px
- **body / type:** `body-md` 16px / 1.5 / 400 in `#60646c`; Inter, with JetBrains Mono for code (13px / 1.5)
- **density:** airy (marketing). Section 96px; "cards inside dense workflow sections sit close (16-24px gap)"
- **state communication:** `badge-pill` (uppercase, `surface-strong`); warning used as "text inside docs callouts"; Known Gaps: "Form validation states beyond focus not visible"
- **fit:** strong. A docs platform on white with Inter 16 / 1.5, black-only CTAs, blue reserved for inline links and a four-way warning/preview/success/error set covers both study pages and status, though the pale error has to be darkened for text.
- **borrowable:** "Pill geometry is reserved for badges, never CTAs." (shape alone separates status chips from actions)

### ferrari
- **canvas:** dark, `canvas: #181818` (white `canvas-light: #ffffff` bands only for preowned listings and pricing)
- **accent discipline:** 1 accent: Rosso Corsa `#da291c` (active `#b01e0a`), "Used scarcely"; Hypersail yellow `#fff200` / `#f6e500` is a sub-brand accent and the focus ring. "Don't introduce a saturated brand color other than Rosso Corsa."
- **semantic/status colors:** info `#4c98b9` ("Info badges, callout backgrounds"), success `#03904a` ("Confirmation"), warning `#f13a2c` ("Validation warnings"; a red). No separate error.
- **radius scale:** none 0 (dominant) / xs 2 / sm 4 / md 6 / lg 8 / xl 12 / full 9999px ("Pill geometry is reserved for badge labels only")
- **body / type:** `body-md` 14px / 1.5 / 400 in `#969696` on dark; FerrariSans (Inter substitute)
- **density:** airy. Section 96px, `super` 128px for the hero; the light bands "carry tighter density"
- **state communication:** `race-calendar-row`: "Hairline-divided row in the F1 race calendar. Layout: date column left, race name + circuit middle, results column right"; `badge-pill` is "The only place pill geometry is used."
- **fit:** reject. A near-black cinematic canvas with a grey 14px body is hard to read at length, and the brand red sits next to the warning red (`#da291c` vs `#f13a2c`), so red cannot cleanly mean "failed".
- **borrowable:** `race-calendar-row`: "date column left, race name + circuit middle, results column right" (a template for deadline and cancellation rows)

### figma
- **canvas:** light, `canvas: #ffffff` (inverse `#000000` for the footer and marquee)
- **accent discipline:** the primary is black; story color blocks are lime `#dceeb1`, lilac `#c5b0f4`, cream `#f4ecd6`, pink `#efd4d4`, mint `#c8e6cd`, coral `#f3c9b6`, navy `#1f1d3d`; magenta `#ff3d8b` is promo only, "Use scarcely". Rule: "Don't combine more than one color block visible inside a single viewport".
- **semantic/status colors:** success `#1ea64a` ("Comparison-table checkmarks… Used as a glyph fill, not a surface"); overlay-scrim `#000000` (~60%). No warning/error ("error treatment is not documented").
- **radius scale:** xs 2 / sm 6 / md 8 / lg 24 / xl 32 / pill 50 / full 9999px
- **body / type:** `body` 18px / 1.45 / 320 (`body-sm` 16px / 1.45 / 330); figmaSans variable, figmaMono for eyebrows only
- **density:** airy. Section 96px; "the panel reads as a poster, not a wall of copy"
- **state communication:** `pricing-tab-selected` ("selected = primary surface"); `comparison-checkmark` "glyph color `semantic-success`, rounded `rounded.full`, size 16px"; "Don't introduce mid-gray text. Body hierarchy comes from figmaSans weight, not from opacity."
- **fit:** partial. The monochrome frame and its selection rule fit, but a 320-weight body is thin for Hangul, the one-color-block-per-viewport poster pacing is the opposite of a multi-status dashboard, and no error/warning is defined.
- **borrowable:** "Don't replace the `pricing-tab-selected` black fill with a colored tab; the brand pattern is 'selected = primary surface'." (keeps color free for status)

### framer
- **canvas:** dark, `canvas: #090909` ("Don't ship a light-mode marketing page. Framer's identity is dark.")
- **accent discipline:** 1 chromatic accent: accent-blue `#0099ff`, "only for hyperlinks, focus rings, and selected indicators. Never as a background or button fill." The gradient cards are magenta `#d44df0`, violet `#6a4cf5`, orange `#ff7a3d`, coral `#ff5577`. "Don't combine more than one chromatic accent."
- **semantic/status colors:** success `#22c55e` ("Pricing comparison-table checkmarks. Glyph fill, not surface."). Nothing else.
- **radius scale:** xs 4 / sm 6 / md 10 / lg 15 / xl 20 / xxl 30 / pill 100 / full 9999px
- **body / type:** `body` 15px / 1.30 / 400; Inter Variable for body, GT Walsheim Medium for display (`display-xxl` 110px / 0.85)
- **density:** airy. 5px base (1, 4, 8, 12, 15, 20, 30, 40), section 96px; "The dark canvas IS the whitespace… long stretches of black"
- **state communication:** `faq-row` and `comparison-row` only; Known Gaps: "Form-field validation / error styling is not visible"
- **fit:** reject. A dark-only builder showcase with a 15px / 1.30 body is far too tight for Korean reading, and its poster-tracked display is marketing theatre.
- **borrowable:** -

### hashicorp
- **canvas:** dark, `canvas: #000000` ("Don't ship a light-mode marketing page.")
- **accent discipline:** per-product identity accents: terraform `#7b42bc` (bright `#911ced`), vault `#ffcf25`, consul `#e62b1e`, waypoint `#14c6cb` (deep `#12b6bb`), vagrant `#1868f2`, nomad `#00ca8e`, boundary `#f24c53`; link accent-blue `#2b89ff`; visited `#a737ff`. Rule: "Don't combine multiple product accents in the same viewport".
- **semantic/status colors:** success `#00ca8e` ("also reused as Nomad green"), warning `#ffcf25` ("also Vault yellow"), error `#e62b1e` ("also Consul red"); amber-100 `#fbeabf`, amber-200 `#bb5a00` ("caution badges")
- **radius scale:** xs 4 / sm 6 / md 8 / lg 12 / xl 16 / xxl 24 / pill 9999 / full 9999px
- **body / type:** `body` 16px / 1.50 / 500 (`body-lg` 18px / 1.69, `body-sm` 14px / 1.71); hashicorpSans only
- **density:** medium. 8px base, section 96px; "`spacing.xl` 32px gaps separate cards; `spacing.lg` 24px separates rows"
- **state communication:** `product-pill` "to label which product a piece of content belongs to" (ink-muted on surface-1, 4px 10px); `ink-subtle #656a76` for "form helper text, timestamps, footnotes"; `comparison-row`; validation "not visible"
- **fit:** partial. Its per-product identity system is the closest model here for labeling content by course, and the relaxed 1.5-1.71 body leading suits reading, but it is dark-only and its status colors double as product colors, which is the collision we must avoid.
- **borrowable:** `product-pill`: "Small product-name chip used above hero headlines and on resource cards to label which product a piece of content belongs to." (as a course chip on every announcement or deadline)

### hp
- **canvas:** light, `canvas: #ffffff` (cloud `#f7f7f7` alternating bands; dark slabs close each page)
- **accent discipline:** 1 accent family: HP Electric Blue `#024ad8` (bright `#296ef9`, deep `#0e3191`, soft `#c9e0fc`). Rule: "Reserve `colors.primary` for the primary CTA, link color, and `chevron-decoration` motif — at most twice per viewport". Scoped extras: bloom-coral `#ff5050` (sale tag) and storm `#8ebdce` / `#7fadbe` / `#356373` (illustration).
- **semantic/status colors:** error is bloom-deep `#b3262b` with bloom-wine `#5a1313` ("error and discount-emphasis colors… reads as 'sale' or 'destructive' depending on placement"); storm-deep `#356373` is a "neutral status accent". No success/warning.
- **radius scale:** none 0 / xs 2 / sm 3 / md 4 / lg 8 / xl 16 / pill 9999 / full 9999px ("buttons stay sharp (4px)… cards and photo frames stay soft (16px)")
- **body / type:** `body-md` 16px / 1.38 / 400 (`body-lg` 18px / 1.33, `caption-md` 14px / 1.5); Forma DJR Micro
- **density:** medium. Section 80px, card padding 16-32px; "generous around hero photography, tight around catalog spec rows"
- **state communication:** `faq-row`, `badge-pill-ink`, `badge-pill-outline`, `badge-sale-coral`, `category-tab-active`; "Don't drop ink text opacity to create hierarchy — switch surface or shift to `charcoal` / `graphite` instead". Otherwise not covered.
- **fit:** partial. The clean white base, single blue and sharp-button/soft-card split suit a dashboard, but 1.38 leading is tight for Korean, there is no success/warning, and the error red doubles as "sale".
- **borrowable:** "Reserve `colors.primary` for the primary CTA, link color… — at most twice per viewport" (a measurable scarcity rule)

### ibm
- **canvas:** light, `canvas: #ffffff` (surface-1 `#f4f4f4`; only the footer inverts to `#161616`)
- **accent discipline:** 1 accent: IBM Blue `#0f62fe` (blue-60 `#0043ce`, blue-80 `#002d9c`, hover `#0050e6`). "Don't introduce a second brand color. IBM Blue is the only chromatic accent; status semantics use the documented green / yellow / red."
- **semantic/status colors:** success `#24a148`, warning `#f1c21b`, error `#da1e28` ("error states; danger button background"), info `#0f62fe` ("Identical to primary — informational badges")
- **radius scale:** none 0 (default) / xs 2 / sm 4 / md 6 / lg 8 / pill 9999 ("Status pills, badges in product UI") / full 9999px
- **body / type:** `body` 16px / 1.50 / 400 (`body-sm` 14px / 1.29), "`letter-spacing: 0.16px` to body sizes"; IBM Plex Sans (display at 300)
- **density:** dense. 4px grid; "Sections separate via thin gray rows… Content is dense by design — IBM's customers expect to see a lot on a page, not a lot of air." (section is still 96px)
- **state communication:** `text-input-error`: "Error state adds 2px `semantic-error` bottom underline"; `button-danger`; pill radius for "Status pills"; `product-tab-selected`; Known Gaps: data tables "live in Carbon's documentation"
- **fit:** strong. This is the only file in the batch with a full four-state status set, an explicit rule that keeps the brand blue apart from status colors, and a dense-by-design stance, on a white canvas with 16 / 1.5 body: the closest match to a status-heavy dashboard (watch the 14 / 1.29 `body-sm` for Korean).
- **borrowable:** "IBM Blue is the only chromatic accent; status semantics use the documented green / yellow / red."

### intercom
- **canvas:** light, cream `canvas: #f5f1ec` (cards lift onto `surface-1: #ffffff`)
- **accent discipline:** the primary is charcoal `#111111`; Fin Orange `#ff5600` is used "ONLY on Fin AI product CTAs and Fin badges"; brand-blue `#0007cb` is for illustrations; the report palette (orange `#fe4c02`, blue `#65b5ff`, green `#0bdf50`, pink `#ff2067`, lime `#b3e01c`, cyan `#03b2cb`) is "INSIDE product UI mockups". "Don't combine charcoal CTAs and Fin Orange CTAs in the same viewport."
- **semantic/status colors:** error `#c41c1c` ("Form validation, destructive states"), success `#0bdf50` ("Positive states"). No warning/info.
- **radius scale:** xs 4 / sm 6 / md 8 / lg 12 / xl 16 / xxl 24 / pill 9999 / full 9999px
- **body / type:** `body` 16px / 1.50 / 400 (`body-lg` 18px / 1.5); Saans (Inter / Söhne / Geist substitutes), SaansMono
- **density:** airy (marketing). Section 96px, card padding 24-48px
- **state communication:** a four-step ink ladder: ink `#111111`, ink-muted `#626260` ("meta info"), ink-subtle `#7b7b78` ("helper text"), ink-tertiary `#9c9fa5` ("disabled, footnotes"); `faq-row`, `pricing-tab-selected`; Known Gaps: "helpdesk / inbox product surfaces show in-product UI states that aren't formal marketing chrome"
- **fit:** partial. The cream-to-white card lift and four-step ink ladder suit dense reading lists, but only error/success are defined (the success `#0bdf50` neon is too light for text), and the voice is screenshot-led marketing.
- **borrowable:** "Don't promote the report palette colors to brand-level surfaces." (keep the data/status palette scoped to data)

---

## Ranking

### Top 5 strong fits
1. **ibm**: the only brand here with a complete success `#24a148` / warning `#f1c21b` / error `#da1e28` / info `#0f62fe` set, plus a written rule that the single brand blue never stands in for status. It is "dense by design" and uses status pills and a 2px error underline. Watch: 0px corners feel austere, and `body-sm` 14 / 1.29 is tight for Hangul.
2. **cal**: calendar software on white with a "monochrome at the action layer" rule, which frees color for status, plus a full success/warning/error triad and Inter 16 / 1.5. Its marketing spacing (96px sections) has to be tightened for the dashboard.
3. **claude**: the best reading surface in the batch (cream `#faf9f5`, body `#3d3d3a`, 16 / 1.55, serif display, code at 14 / 1.6) for transcripts and study pages, with green "status dots" and a triad. Watch: coral `#cc785c` sits near error `#c64545`.
4. **cursor**: a scoped stage-pill palette (thinking / read / edit / done), explicitly never used as action color, which is the closest analogue to collected / awaiting-auth / failed chips. Warm cream canvas, 16 / 1.5 body. No warning token.
5. **aljazeera**: the only system built for "what changed": dense hairline-ruled feed, a timestamped live strip, and one color reserved strictly for "happening now". It has no success/warning, so the status set must come from elsewhere (e.g. ibm).

Runners-up: **expo** (warning / preview / success / error on a docs-style white canvas; the pale error `#eb8e90` needs darkening) and **intercom** / **hashicorp** (an ink ladder, and per-product chips as a model for course labels).

### 5 clearest rejects
1. **1win**: a casino/sportsbook UI on a near-black `#141415` canvas with semibold-only 14px text, exactly the entertainment register the product excludes.
2. **bugatti**: a pure-black canvas, 120px sections and an explicit contract that "Compressing the whitespace… breaks the brand", the opposite of a dashboard read in seconds.
3. **bmw-m**: a true-black canvas with Light-300 grey `#bbbbbb` body and UPPERCASE motorsport display, poor for long Hangul reading and for status scanning.
4. **dell-1996**: a 1996 catalog pastiche with a 14px Times body, a black page frame, GIF stickers and no semantic colors at all.
5. **framer**: dark-only ("Don't ship a light-mode marketing page"), a 15px / 1.30 body far too tight for Korean, and poster-tracked display.

Also rejected: clay (claymation art and seven saturated card colors), composio (dark dev-tool marketing with a grey body), ferrari (near-black canvas where the brand red and the warning red sit side by side).
