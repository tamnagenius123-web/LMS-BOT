---
x-lms-scope: excluded
---
# LMS-BOT — SK03 Re-Founding and Session-Idea Elevation

**Delta memo · 2026-11-30 KST · proposed revision R5.1**

## §0 Verdict summary

### Principles, authority and evidence

**Said.** Keep the pinned Perplexity Decider, one US$5/user/day reserve→settle counter, full reserve retention for unknown outcomes, `ci + policy` merge governance, append-only `decisions.tsv`, HTML-first authoring, Google Slides collaboration, PPTX export, drafts-only behavior, and the owner's read/understand/independently-reimplement license policy. INORI and the design protoplasm govern; OCG research supplies candidates and failure evidence. No dissent from these decided boundaries is proposed.

**Implied.** A design pass must name the source revision and output surface it covers. A token lint pass cannot establish that an export fits, that a question's answer is correct, or that a live service ran. A Decider choice cannot waive an authorization, source-fidelity or spending gate.

**Inferred design choices.** Adopt one normative `sk03-design/DESIGN.md`, generated target mappings, a role-preserving compatibility migration, smaller acceptance slices, and one real-course learning loop for the demo. Each is reversible. Replace the proposed serialization profile if the actual canonical CLI offers a suitable native role/mode mechanism; reuse existing receipt fields if SR01 already carries them. A full existing implementation or successful target readback could disconfirm the implementation gaps below; neither is embedded.

**Source boundary.** I read the complete attached `METAPROMPT_FINAL.md`. All private-source citations below mean its embedded excerpts. I did not inspect private repositories, the 814-line INORI document, the OCG index/archive, renderer code, or current repository status. Source 7a is the supplied `units.json` board revision 49; Source 7b's survey definitions have no supplied pathname and are cited as such. Calculated color/grid findings are distinguished from unperformed render tests. No code, PR, deployment, paid call or external submission is delivered by this memo.

| Task | Verdict and reason |
|---|---|
| T1 | **Adopt-with-changes:** replace parallel theme literals with INORI raw→role→component ownership; preserve slide-specific vocabulary and adapter names. |
| T1b | **Adopt-with-changes:** write falsifiable checks, retain real partial content, and leave missing deep-layer meaning as OWNER-DECISION. |
| T2 · SK08.1 | **Adopt-with-changes:** preserve the SR01 block model; make localized loss, source binding and parse status explicit. |
| T2 · SK08.2 | **Adopt-with-changes:** split runtime proof and format integrations; TypeScript alone does not establish Worker compatibility. |
| T2 · SK08.3 | **Adopt-with-changes:** compare complete parser paths and retain failures; adoption remains a separate recorded decision. |
| T2 · SK14 | **Adopt-with-changes:** separate new HWPX documents from preservation-sensitive form filling. |
| T2 · SK01 | **Adopt-with-changes:** distinguish paper retrieval, identity, access coverage and evidence qualification. |
| T2 · SK02 | **Adopt-with-changes:** keep deterministic formatting; reject invented metadata and unspecified school styles. |
| T2 · SK03 | **Adopt-with-changes:** make the M-sized survey item an umbrella; prove one HTML template before seven templates and multiple exports. |
| T2 · SK05 | **Adopt-with-changes:** source-grounded practice with validated answer keys and response provenance. |
| T2 · SK06 | **Adopt-with-changes:** recommend a feasible next step first, with an honest cold start. |
| T2 · SK07 | **Adopt-with-changes:** separate observed item errors from provisional weakness hypotheses and confirmed memory. |
| T2 · SK12 | **Adopt-with-changes:** Decider selects typed evidence relations; a separately metered generator writes supported prose. |
| T2 · TF01 | **Adopt-with-changes:** instrument runs, attempts and financial outcomes before building the dashboard. |
| T2 · TF02 | **Adopt-with-changes:** bind feedback to exact output versions and minimize the attached context. |
| T3 | **Adopt-with-changes:** diagnose→recommend→transform is the study loop; collection/freshness and user authorization surround it. |
| T4 | **Adopt-with-changes:** reuse contract discipline, negative fixtures and failure retention; reject wholesale import of the research system. |

The weak structure to replace is **“a catalog of capabilities plus attractive templates implies a coherent service.”** The replacement is an evidence chain: a source revision produces a qualified intermediate artifact; a bounded decision selects an eligible next operation; the resulting draft has a target-specific readback and an honest status.

## §1 T1 — Re-founded token architecture and full DESIGN.md

### 1.1 Ownership and migration decisions

The current `sk03-design/tokens.json` mixes primitive values and semantic roles. `bg`, `textMuted`, `surfaceRaised`, `accentForeground` and `border` express roles, but each embeds an independent value. Numeric type/space/radius ramps, font-family strings, shadow primitives and motion timings are raw material. Template theme/font/radius/shadow/motion bindings are component recipes. This is a definition-level finding, not a claim that unseen component code hardcodes values. [Sources 1–4: `sk03-design/tokens.json`, `sk03-design/TEMPLATES.md`, `output/reports/inori-design-system-wire0/INORI_DESIGN.md`.]

| Existing material | New layer and owner | Reason and concrete change |
|---|---|---|
| Hex colors, font faces, size/weight/leading/tracking presets, spacing/radius values, motion timings | Raw scale / atomic presets in DESIGN.md | Literal values have one owner; templates cannot create competing palettes. Import the used INORI subset, not an unused thousand-token inventory. |
| `bg`, `surface*`, `text*`, `border*` | Functional roles: canvas, canvas-alt, surface-1/2/3, artifact, inverse/on-inverse, ink/strong/muted/subtle, hairline | Adopt the INORI role vocabulary and dark-role remapping. Do not equate “faint” with legitimate citation text. |
| `accent*`, `accent2` | primary/on-primary and brand-mark roles | Canonical pair only in its permitted product roles, source links and separately scoped chart-data marks. Retire arbitrary template accent swaps. `accent2` has no automatic UI migration. |
| `chart.*`, `stat`, image scrim, focal crop, motion patterns | Slide-specific functional roles and artifact constraints | Keep these domains because slide meaning and export need them. They do not establish an extra decorative accent family. |
| Templates, title/source/stat/card/photo/3D slots | Component recipes referencing functional roles only | One dark-mode remap changes the surface without rewriting components. |
| CSS variables, Slides point/color values, PPTX point/inch/color values | Generated target representations | Preserve `--slide-*` as a compatibility API; it is not the canonical authoring store. |

**Migration order:** freeze v0.1.0 and its hashes → add the v0.2.0 draft contract → implement its profile validator/compiler → generate `tokens.json` and target maps → migrate one template and DeckSpec revision with a before/after record → verify the HTML output → verify requested exports → migrate the remaining templates. Never re-render an old DeckSpec under silently replaced tokens.

Generate old `--slide-bg`, `--slide-text`, `--slide-text-muted`, `--slide-border` and corresponding names from the resolved roles during a compatibility window. Change their values only in an explicitly upgraded deck. `--slide-text-faint`, `--slide-accent-2`, generic text styles and `surfaceRaised` require use-site classification; they are not safe blind aliases. A known chart use of `accent2` can move to a chart role, while an ordinary secondary CTA cannot. Record the exact old→new binding, visual change and reason in the migration receipt; append the decision, never rewrite a historical ledger row.

**Serialization choice — Inferred.** Source 5 describes flat `colors: {name: hex}` rather than nested DTCG groups. The file below therefore keeps that core shape and reserves `components.scale`, `components.roles`, and `components.roles-dark` as dictionaries. All *rendering* component groups reference only `components.roles.*`. This is a concrete profile for Muse to implement, not an assertion that the uninspected original CLI already understands theme overlay semantics. Its `broken-ref` checks remain ordinary `{path.to.token}` references. Canonical CLI compatibility is a visible integration blank. [Source 5: `my-llm-wiki/design.md-main/docs/spec.md`.]

### 1.2 The full file: `sk03-design/DESIGN.md`

The complete proposed file follows. It is also supplied separately, byte-for-byte, for filing. It contains declarative tokens and rule text, not an implementation.

````markdown
---
version: "0.2.0-draft.1"
name: "SK03 — INORI Slide System"
description: "HTML-first, source-faithful bilingual slides; Google Slides collaboration and PPTX export. Proposed INORI role profile, 2026-11-30."
colors:
  primary: "#4F46E5"
  on-primary: "#FFFFFF"
  brand: "#1D4ED8"
  neutral-0: "#FFFFFF"
  neutral-50: "#FAFBFC"
  neutral-100: "#F4F5F7"
  neutral-200: "#EBEDF0"
  neutral-300: "#DFE2E6"
  neutral-400: "#C4C9D0"
  neutral-600: "#7A8494"
  neutral-700: "#5C6574"
  neutral-800: "#3B434F"
  neutral-900: "#1A212B"
  neutral-950: "#0D1117"
  dark-50: "#0B0D10"
  dark-100: "#111418"
  dark-200: "#16191E"
  dark-300: "#1C2025"
  dark-600: "#4E545E"
  dark-800: "#89909B"
  dark-900: "#B9BFC7"
  dark-950: "#D9DDE3"
  dark-1000: "#F0F2F5"
typography:
  display-latin: {fontFamily: "Inter, Pretendard, Arial, sans-serif", fontSize: "68px", fontWeight: "800", lineHeight: 1.08, letterSpacing: "normal"}
  display-ko: {fontFamily: "Pretendard, Noto Sans KR, Malgun Gothic, sans-serif", fontSize: "68px", fontWeight: "800", lineHeight: 1.3, letterSpacing: "normal"}
  title-latin: {fontFamily: "Inter, Pretendard, Arial, sans-serif", fontSize: "44px", fontWeight: "700", lineHeight: 1.15, letterSpacing: "normal"}
  title-ko: {fontFamily: "Pretendard, Noto Sans KR, Malgun Gothic, sans-serif", fontSize: "44px", fontWeight: "700", lineHeight: 1.35, letterSpacing: "normal"}
  heading-latin: {fontFamily: "Inter, Pretendard, Arial, sans-serif", fontSize: "32px", fontWeight: "700", lineHeight: 1.25, letterSpacing: "normal"}
  heading-ko: {fontFamily: "Pretendard, Noto Sans KR, Malgun Gothic, sans-serif", fontSize: "32px", fontWeight: "700", lineHeight: 1.4, letterSpacing: "normal"}
  subheading-latin: {fontFamily: "Inter, Pretendard, Arial, sans-serif", fontSize: "24px", fontWeight: "600", lineHeight: 1.35, letterSpacing: "normal"}
  subheading-ko: {fontFamily: "Pretendard, Noto Sans KR, Malgun Gothic, sans-serif", fontSize: "24px", fontWeight: "600", lineHeight: 1.5, letterSpacing: "normal"}
  body-latin: {fontFamily: "Inter, Pretendard, Arial, sans-serif", fontSize: "20px", fontWeight: "400", lineHeight: 1.55, letterSpacing: "normal"}
  body-ko: {fontFamily: "Pretendard, Noto Sans KR, Malgun Gothic, sans-serif", fontSize: "20px", fontWeight: "400", lineHeight: 1.7, letterSpacing: "normal"}
  small-latin: {fontFamily: "Inter, Pretendard, Arial, sans-serif", fontSize: "17px", fontWeight: "400", lineHeight: 1.55, letterSpacing: "normal"}
  small-ko: {fontFamily: "Pretendard, Noto Sans KR, Malgun Gothic, sans-serif", fontSize: "17px", fontWeight: "400", lineHeight: 1.7, letterSpacing: "normal"}
  caption-latin: {fontFamily: "Inter, Pretendard, Arial, sans-serif", fontSize: "14px", fontWeight: "400", lineHeight: 1.45, letterSpacing: "normal"}
  caption-ko: {fontFamily: "Pretendard, Noto Sans KR, Malgun Gothic, sans-serif", fontSize: "14px", fontWeight: "400", lineHeight: 1.7, letterSpacing: "normal"}
  kicker-latin: {fontFamily: "Inter, Pretendard, Arial, sans-serif", fontSize: "13px", fontWeight: "700", lineHeight: 1.3, letterSpacing: "0.14em"}
  kicker-ko: {fontFamily: "Pretendard, Noto Sans KR, Malgun Gothic, sans-serif", fontSize: "13px", fontWeight: "700", lineHeight: 1.7, letterSpacing: "normal"}
  stat-latin: {fontFamily: "Inter, Pretendard, Arial, sans-serif", fontSize: "56px", fontWeight: "800", lineHeight: 1.05, letterSpacing: "normal"}
  stat-ko: {fontFamily: "Pretendard, Noto Sans KR, Malgun Gothic, sans-serif", fontSize: "56px", fontWeight: "800", lineHeight: 1.3, letterSpacing: "normal"}
  numeric: {fontFamily: "JetBrains Mono, Consolas, monospace", fontSize: "20px", fontWeight: "400", lineHeight: 1.55, letterSpacing: "normal"}
rounded:
  none: "0px"
  sm: "6px"
  md: "8px"
  lg: "12px"
spacing:
  step: "4px"
  small: "8px"
  medium: "16px"
  large: "24px"
  wide: "32px"
  inset-x: "64px"
  inset-top: "56px"
  inset-bottom: "48px"
  canvas-width: "1280px"
  canvas-height: "720px"
  content-width: "1152px"
  column-width: "74px"
  footer-y: "672px"
  focus-width: "2px"
  focus-offset: "2px"
  entrance-distance: "12px"
components:
  scale:
    columns: 12
    shadow-none: "none"
    scrim-opacity: 0.44
    duration-fast: "160ms"
    duration-base: "240ms"
    duration-slow: "400ms"
    duration-slower: "640ms"
    duration-zero: "0ms"
    stagger: "60ms"
    ease-standard: "cubic-bezier(0.2, 0, 0, 1)"
    ease-emphasized: "cubic-bezier(0.05, 0.7, 0.1, 1)"
    ease-enter: "cubic-bezier(0, 0, 0.2, 1)"
    ease-linear: "linear"
    motion-none: "none"
    motion-fade: "fade"
    motion-fade-up: "fade-up"
    motion-stagger: "stagger-list"
    motion-count: "count-up"
    motion-chart: "chart-grow"
    motion-photo: "ken-burns"
    motion-parallax: "parallax-lite"
    motion-orbit: "scene-orbit"
  roles:
    canvas: "{colors.neutral-50}"
    canvas-alt: "{colors.neutral-100}"
    surface-1: "{colors.neutral-200}"
    surface-2: "{colors.neutral-300}"
    surface-3: "{colors.neutral-400}"
    artifact: "{colors.neutral-100}"
    inverse: "{colors.neutral-950}"
    on-inverse: "{colors.neutral-0}"
    ink: "{colors.neutral-900}"
    ink-strong: "{colors.neutral-950}"
    ink-muted: "{colors.neutral-800}"
    ink-subtle: "{colors.neutral-700}"
    hairline: "{colors.neutral-600}"
    hairline-strong: "{colors.neutral-700}"
    primary: "{colors.primary}"
    on-primary: "{colors.on-primary}"
    brand-mark: "{colors.brand}"
    chart-1: "{colors.primary}"
    chart-2: "{colors.brand}"
    chart-3: "{colors.neutral-900}"
    chart-4: "{colors.neutral-800}"
    chart-5: "{colors.neutral-700}"
    chart-label: "{colors.neutral-900}"
    photo-band: "{colors.neutral-950}"
    photo-ink: "{colors.neutral-0}"
    scrim-color: "{colors.neutral-950}"
    scrim-opacity: "{components.scale.scrim-opacity}"
    display-latin: "{typography.display-latin}"
    display-ko: "{typography.display-ko}"
    title-latin: "{typography.title-latin}"
    title-ko: "{typography.title-ko}"
    heading-latin: "{typography.heading-latin}"
    heading-ko: "{typography.heading-ko}"
    subheading-latin: "{typography.subheading-latin}"
    subheading-ko: "{typography.subheading-ko}"
    body-latin: "{typography.body-latin}"
    body-ko: "{typography.body-ko}"
    small-latin: "{typography.small-latin}"
    small-ko: "{typography.small-ko}"
    caption-latin: "{typography.caption-latin}"
    caption-ko: "{typography.caption-ko}"
    kicker-latin: "{typography.kicker-latin}"
    kicker-ko: "{typography.kicker-ko}"
    stat-latin: "{typography.stat-latin}"
    stat-ko: "{typography.stat-ko}"
    numeric: "{typography.numeric}"
    radius-none: "{rounded.none}"
    radius-small: "{rounded.sm}"
    radius-card: "{rounded.md}"
    radius-group: "{rounded.lg}"
    rhythm: "{spacing.step}"
    gap-small: "{spacing.small}"
    gap: "{spacing.medium}"
    gutter: "{spacing.large}"
    section-gap: "{spacing.wide}"
    inset-x: "{spacing.inset-x}"
    inset-top: "{spacing.inset-top}"
    inset-bottom: "{spacing.inset-bottom}"
    width: "{spacing.canvas-width}"
    height: "{spacing.canvas-height}"
    content-width: "{spacing.content-width}"
    column-width: "{spacing.column-width}"
    columns: "{components.scale.columns}"
    footer-y: "{spacing.footer-y}"
    focus-width: "{spacing.focus-width}"
    focus-offset: "{spacing.focus-offset}"
    entrance-distance: "{spacing.entrance-distance}"
    shadow: "{components.scale.shadow-none}"
    duration-fast: "{components.scale.duration-fast}"
    duration-base: "{components.scale.duration-base}"
    duration-slow: "{components.scale.duration-slow}"
    duration-slower: "{components.scale.duration-slower}"
    duration-zero: "{components.scale.duration-zero}"
    stagger: "{components.scale.stagger}"
    ease-standard: "{components.scale.ease-standard}"
    ease-emphasized: "{components.scale.ease-emphasized}"
    ease-enter: "{components.scale.ease-enter}"
    ease-linear: "{components.scale.ease-linear}"
    motion-none: "{components.scale.motion-none}"
    motion-fade: "{components.scale.motion-fade}"
    motion-fade-up: "{components.scale.motion-fade-up}"
    motion-stagger: "{components.scale.motion-stagger}"
    motion-count: "{components.scale.motion-count}"
    motion-chart: "{components.scale.motion-chart}"
    motion-photo: "{components.scale.motion-photo}"
    motion-parallax: "{components.scale.motion-parallax}"
    motion-orbit: "{components.scale.motion-orbit}"
  roles-dark:
    canvas: "{colors.dark-50}"
    canvas-alt: "{colors.dark-100}"
    surface-1: "{colors.dark-100}"
    surface-2: "{colors.dark-200}"
    surface-3: "{colors.dark-300}"
    artifact: "{colors.dark-200}"
    inverse: "{colors.neutral-100}"
    on-inverse: "{colors.neutral-950}"
    ink: "{colors.dark-900}"
    ink-strong: "{colors.dark-950}"
    ink-muted: "{colors.dark-800}"
    ink-subtle: "{colors.dark-800}"
    hairline: "{colors.dark-600}"
    hairline-strong: "{colors.dark-800}"
    chart-1: "{colors.dark-950}"
    chart-2: "{colors.dark-900}"
    chart-3: "{colors.dark-800}"
    chart-4: "{colors.neutral-0}"
    chart-5: "{colors.dark-1000}"
    chart-label: "{colors.dark-950}"
  canvas:
    background: "{components.roles.canvas}"
    color: "{components.roles.ink}"
    width: "{components.roles.width}"
    height: "{components.roles.height}"
    inset-x: "{components.roles.inset-x}"
    inset-top: "{components.roles.inset-top}"
    inset-bottom: "{components.roles.inset-bottom}"
    content-width: "{components.roles.content-width}"
    column-width: "{components.roles.column-width}"
    columns: "{components.roles.columns}"
    gutter: "{components.roles.gutter}"
    rhythm: "{components.roles.rhythm}"
  text:
    color: "{components.roles.ink}"
    display-latin: "{components.roles.display-latin}"
    display-ko: "{components.roles.display-ko}"
    title-latin: "{components.roles.title-latin}"
    title-ko: "{components.roles.title-ko}"
    heading-latin: "{components.roles.heading-latin}"
    heading-ko: "{components.roles.heading-ko}"
    subheading-latin: "{components.roles.subheading-latin}"
    subheading-ko: "{components.roles.subheading-ko}"
    body-latin: "{components.roles.body-latin}"
    body-ko: "{components.roles.body-ko}"
    small-latin: "{components.roles.small-latin}"
    small-ko: "{components.roles.small-ko}"
    caption-latin: "{components.roles.caption-latin}"
    caption-ko: "{components.roles.caption-ko}"
    kicker-latin: "{components.roles.kicker-latin}"
    kicker-ko: "{components.roles.kicker-ko}"
  source:
    color: "{components.roles.ink-muted}"
    y: "{components.roles.footer-y}"
    latin: "{components.roles.caption-latin}"
    ko: "{components.roles.caption-ko}"
  stat:
    color: "{components.roles.ink-strong}"
    latin: "{components.roles.stat-latin}"
    ko: "{components.roles.stat-ko}"
  chart:
    background: "{components.roles.canvas}"
    label: "{components.roles.chart-label}"
    series-1: "{components.roles.chart-1}"
    series-2: "{components.roles.chart-2}"
    series-3: "{components.roles.chart-3}"
    series-4: "{components.roles.chart-4}"
    series-5: "{components.roles.chart-5}"
    numeric: "{components.roles.numeric}"
  card:
    background: "{components.roles.surface-1}"
    raised: "{components.roles.surface-2}"
    highest: "{components.roles.surface-3}"
    color: "{components.roles.ink}"
    border: "{components.roles.hairline}"
    shadow: "{components.roles.shadow}"
    gap-small: "{components.roles.gap-small}"
    gap: "{components.roles.gap}"
    section-gap: "{components.roles.section-gap}"
  photo:
    band: "{components.roles.photo-band}"
    text: "{components.roles.photo-ink}"
    scrim: "{components.roles.scrim-color}"
    optional-scrim-opacity: "{components.roles.scrim-opacity}"
  inverse:
    background: "{components.roles.inverse}"
    color: "{components.roles.on-inverse}"
  controls:
    fill: "{components.roles.primary}"
    text: "{components.roles.on-primary}"
    focus: "{components.roles.primary}"
    contrast-surround: "{components.roles.ink-strong}"
    focus-width: "{components.roles.focus-width}"
    focus-offset: "{components.roles.focus-offset}"
    radius: "{components.roles.radius-small}"
    quiet-label: "{components.roles.ink-subtle}"
  identity:
    brand-mark: "{components.roles.brand-mark}"
  artifact:
    background: "{components.roles.artifact}"
    border: "{components.roles.hairline-strong}"
  motion:
    none: "{components.roles.motion-none}"
    fade: "{components.roles.motion-fade}"
    fade-up: "{components.roles.motion-fade-up}"
    stagger-list: "{components.roles.motion-stagger}"
    count-up: "{components.roles.motion-count}"
    chart-grow: "{components.roles.motion-chart}"
    ken-burns: "{components.roles.motion-photo}"
    parallax-lite: "{components.roles.motion-parallax}"
    scene-orbit: "{components.roles.motion-orbit}"
    fast: "{components.roles.duration-fast}"
    base: "{components.roles.duration-base}"
    slow: "{components.roles.duration-slow}"
    slower: "{components.roles.duration-slower}"
    disabled: "{components.roles.duration-zero}"
    stagger: "{components.roles.stagger}"
    standard: "{components.roles.ease-standard}"
    emphasized: "{components.roles.ease-emphasized}"
    enter: "{components.roles.ease-enter}"
    linear: "{components.roles.ease-linear}"
    entrance-distance: "{components.roles.entrance-distance}"
  minimal-report:
    radius: "{components.roles.radius-small}"
  bold-title:
    radius: "{components.roles.radius-none}"
  data-focus:
    radius: "{components.roles.radius-card}"
  photo-cover:
    radius: "{components.roles.radius-none}"
  academic:
    radius: "{components.roles.radius-none}"
  card-grid:
    radius: "{components.roles.radius-group}"
  dark-keynote:
    radius: "{components.roles.radius-card}"
---

# Overview

This is the proposed portable slide-design contract for SK03. Its principles are source fidelity, INORI role ownership, script-aware legibility, static completeness, and explicit evidence for every claimed pass. HTML is the primary authoring and quality-reference surface; Google Slides is the collaboration target; PPTX is an export adapter. A deck remains a draft for the user to share or submit.

**Authority.** The embedded INORI rules in `output/reports/inori-design-system-wire0/INORI_DESIGN.md`, operative values from `workspace-shell/frontend/src/inori-tokens.css`, the format described in `my-llm-wiki/design.md-main/docs/spec.md`, and the protoplasm rules attributed to `vendor/runtime/kimi_impl/design_protoplasm.py` govern this proposal. These citations refer to the excerpts supplied in `METAPROMPT_FINAL.md`, not independent inspection of the private files.

**Token summary.** YAML values and reference edges are normative. `colors`, `typography`, `rounded`, `spacing`, and reserved `components.scale` hold primitives or atomic presets. Reserved `components.roles` is the functional interface. `components.roles-dark` supplies mode overrides. Every other group under `components` is a rendering recipe and references only `components.roles.*`. Names of raw colors are not permission to use them directly in templates.

This reserved-group serialization is a proposed SK03 profile inside the supplied format's existing groups, not a claim about uninspected CLI behavior. A profile-aware compiler must recognize the three reserved groups. It resolves the complete default role map, overlays `roles-dark` when the mode is `ink`, then resolves the unchanged component recipes. `paper` is the default. Both maps are lint roots. A consumer that cannot interpret this profile must refuse rendering; preserving unknown data is not equivalent to executing it.

`DESIGN.md` owns authoring values. Generated `tokens.json`, CSS, Slides values and PPTX values are derivatives. DeckSpec pins this contract version and content hash, the template revision, source revisions, font profile and override history. This file is ready for source review; canonical CLI execution and renderer verification remain **NOT_RUN** until their implementations are available.

# Colors

INORI's brand indigo and accent indigo remain the sanctioned pair; the accent supplies the primary role. Neutral surfaces carry the deck. Primary is restricted to the canonical product action/focus/link uses, source links in content, and separately scoped chart-data marks. Broader content emphasis is an OWNER-DECISION candidate, unavailable by default. No template replaces primary with vermilion, teal or a new navy. An inverse cover uses the neutral inverse/on-inverse pair. No section or card gets a chromatic decorative fill.

Dark mode rebinds roles to the calibrated dark ladder. It does not invert RGB values or swap the brand pair. On dark raised surfaces, primary is not a body-text role: use legible ink and a non-color cue such as an underline for links. The primary focus ring needs a measured neutral contrast surround where its adjacent surface is too dark to provide sufficient contrast; retaining a canonical color does not excuse a failed visibility check.

Chart roles are a slide-specific data vocabulary, not an additional UI accent palette. This revision uses sanctioned colors and neutral ink, with labels plus shape/dash/pattern distinctions. Dark chart roles use legible neutral values. A chart color never migrates to a card fill. Semantic success/warning/danger families are not generated here because no slide status recipe requires them; add a source-backed role and both-mode checks when one does. Do not use status colors to imply correctness without a label.

The default photograph text treatment is the opaque photo-band/photo-ink pair. The optional 0.44 flat scrim is retained as a candidate primitive, not a contrast guarantee. It may be used only after the actual crop and text area pass the contrast gate. No gradient or opaque-image substitution may silently hide a source label.

Text pairs must meet the workflow's AA thresholds: 4.5:1 for body/small text and 3:1 only for text that qualifies as large. Test actual background and resolved font size/weight; do not infer a threshold from names such as `title`. Decorative hairlines and semantic boundaries have different uses: when a line is required to identify a control or encode data, test that use separately. Every role has a defined use; an available color is not universally contrast-safe.

# Typography

Use Latin or Hangul profiles according to the text block's dominant script, with correct per-run fallback for mixed text. Hangul uses normal tracking and `keep-all` word breaking; body, small and caption profiles use 1.7 leading. Content fitting must add space or split a slide before reducing legibility. The old negative display/title/stat tracking is removed from this revision, including Latin fallback paths that could resolve to Pretendard.

**Recorded canonical conflict:** the operative CSS assigns Hangul −0.01em, while INORI Rule 2 and the hard anti-slop rule prohibit negative tracking on Pretendard. This slide profile follows the explicit rule and hard rejection; it does not silently edit the upstream CSS.

Inter, Pretendard and JetBrains Mono are the canonical type roles. Sizes preserve the draft's slide scale; Hangul leading and normal tracking are deliberate corrections. These sizes are proposed slide-specific vocabulary, not a newly discovered INORI slide scale. A serif academic profile is an unapproved creative-zone extension; the initial academic recipe uses the same per-script roles and gets its formality from composition and citation structure.

Font availability is an input to compilation. HTML records loaded faces; Google Slides and PPTX record their selected replacement faces. In particular, specifying Pretendard in a PPTX is not proof that the recipient has it. Reflow and line breaks must be inspected in the requested target. All source quotations keep their wording; product microcopy rules do not authorize rewriting an instructor's text.

# Layout

Canvas is 1280×720 CSS pixels, with horizontal/top/bottom insets 64/56/48. The 1152px content width has twelve **74px** columns and eleven 24px gutters: 12×74 + 11×24 = 1152. The previous 74.67px value is an arithmetic defect. Footer origin is 672px; footer content must still fit within the canvas.

Use a 4px spacing rhythm and exact column boundaries. The column lattice and spacing lattice are distinct; a 74px column boundary is valid even though it is not an 8px multiple. Typography and canvas aspect ratio are not rounded onto the spacing lattice. Slot bounds and approved intentional overlaps are checked separately. The supplied excerpts omit slot coordinates, so this contract does not invent them or claim they fit.

Source-facing slide types remain cover, section, content, two-column, image, data and closing. Each slide names its purpose, main claim, supporting material and source anchors. A bibliography-only or image-evidence slide can be valid; do not force a gratuitous decorative visual to satisfy a `title + body + visual` formula. Deck continuity is a reviewed relation between slides, not an INORI skill grade.

Store positions in the canonical canvas. PPTX uses the derived size 1280/96 by 720/96 inches and lengths px/96; point sizes are px×0.75. Google Slides uses the actual target page dimensions and an explicit uniform scale from canonical coordinates. If the page dimensions differ, compute the transform and recheck line breaks; do not assume fixed point values fit every presentation. Serialize rounded output values only at the adapter boundary.

# Elevation & Depth

Surface-1/2/3, legible ink and hairlines establish grouping. The initial slide recipes use no supplementary drop shadow, which makes elevation consistent across HTML, Slides and PPTX. This does not ban the INORI shadow vocabulary; it avoids needing shadow fidelity for the first live deck. Any future shadow role must remain supplementary and pass a shadow-disabled comparison.

Dark mode relies on its surface ladder. The source contains a further discrepancy between the navy-tinted-shadow rule and black/white dark-shadow values; this revision's no-shadow recipes avoid choosing one silently. A 3D object may explain spatial structure, but its poster must convey the same required claims, labels and source links. Rotating the object must never reveal the only evidence for a claim.

# Shapes

Use basic shapes, solid fills, token typography, native tables/charts, and `cover` or `contain` images. No aspect-distorting `fill`. Figures in academic decks use `contain`. Crop coordinates and focal subject are recorded; relevant lab/course/product imagery is permitted, decorative stock imagery is not a fallback.

Radius recipes use canonical 0/6/8/12px values through role references. No primary control or CTA uses a pill radius. The absence of a pill token here is intentional. Gradient, clipping-mask, blend-mode and arbitrary-rotation treatments are excluded from default templates. HTML-only enhancements require a declared static replacement and a target-specific loss record; an enhancement still has to satisfy INORI's content and decoration rules.

# Components

The seven template IDs remain stable; their bindings are upgraded with a recorded migration:

| Template | Default mode | Composition retained | Binding change |
|---|---|---|---|
| minimal-report | paper | Whitespace, thin rules, kickers | Canonical roles; small radius; no shadow |
| bold-title | paper | Neutral inverse cover, large title, index numerals | Ink hierarchy and canonical source links; opaque text roles; no vermilion family |
| data-focus | paper | Stats and charts lead, prose interprets | Source-bound data; card radius; surface grouping |
| photo-cover | paper | Full/half-bleed relevant source imagery, recorded focal crop | Safe opaque text band by default; optional tested flat scrim |
| academic | paper | Formal cover, footnotes, citations, references, contained figures | Canonical per-script sans; serif extension remains unapproved |
| card-grid | paper | 3, 2×2 or 3×2 groups when content fits | Neutral ladder and source links; group radius; no teal/blue UI pair |
| dark-keynote | ink | Poster-first spatial explanation with text safe zone | Dark role remap; no shadow; 3D never required for the first live deck |

Motion identifiers remain slide-specific roles. Fade uses base/standard; fade-up uses base/emphasized and the entrance-distance role; stagger-list adds stagger; count-up uses slower/enter; chart-grow uses slow/emphasized; ken-burns uses slower/linear; parallax-lite uses base/standard with displacement bounded by entrance-distance; scene-orbit uses slower/linear. `none` means zero duration. A push transition is a reviewed HTML-only candidate, not a required common-subset capability. Preserve the draft's 1.06 photo-zoom bound as a checked motion-profile parameter when that profile is implemented; its executable registry is outside this token contract.

All enhancement states require a poster. Reduced motion, JavaScript-disabled and WebGL-disabled modes show complete static content immediately. The existing budget targets remain to be measured: at most two simultaneous motions, at most 200KB gzipped additional JS per 3D slide, textures at most 2048px, DPR at most 2 or 1.5 on mobile. No measurement is asserted by this file.

Every interactive HTML control needs keyboard operation, a visible focus state and a named accessible label. Product Korean strings need an i18n entry; learner/source text uses stable, locale-labelled content IDs preserving its original wording, not a forced translation. The editor's action names remain stable across targets. The brand-mark role is for authorized product identity only; it does not add an INORI mark to student slides.

Delivery records bind source/brief/deck/token/template revisions to HTML render evidence and, where requested, target readback. The record distinguishes PASSED, FAILED, NOT_RUN, UNCHECKED and UNREVIEWED. A failed export does not invalidate an already verified HTML artifact, but it cannot be delivered as a verified export. Slides and Figma external edits are captured against a base revision before regeneration; unresolved concurrent edits require an explicit choice.

The INORI Floating Candidate Loop is not inserted into learner decks. The source identifies it as INORI insignia, while the transfer canon forbids transferring insignia. Permission for its use in LMS-BOT authoring chrome is an OWNER-DECISION blank. Likewise, approved semiotic family, audience-specific aesthetic intent and the limits of variation remain owner decisions. Deep layers 5–7 do not auto-pass; unreviewed confidence is capped at 0.5.

# Do's and Don'ts

- Do resolve every component value through a functional role and record the contract hash. Do not place raw colors, spacing or typography literals into template recipes.
- Do preserve the portable file's unknown fields during read/write. Do not claim a consumer supports an unknown field merely because it preserves it.
- Do use the Decider for in-service choice among eligible template/direction candidates, with a receipt. Do not ask a generator to impersonate it or silently switch its pinned model.
- Do preserve exact source facts and mark material omissions or compressions. Do not turn plausible prose into source evidence.
- Do inspect actual HTML and requested exports. Do not label a structural lint pass as a visual, semantic, font-availability or live-demo pass.
- Do retain the existing `--slide-*` interface as generated role aliases during migration. Do not maintain a second editable CSS or PPTX palette.
- Do keep the complete static deck understandable. Do not accept motion-dependent meaning or a missing poster.
- Do retain draft revision history and record failures. Do not overwrite a legacy deck under a new token version and call it an unchanged reproduction.

**Free zones:** scene composition within validated slots, source-relevant visual selection, narrative order consistent with the confirmed brief, and reversible density adjustments that preserve accessibility and source facts. **Visible blanks:** complete slot geometry, canonical CLI/profile compatibility, loaded/export font profiles, approved deep-layer predicates and examples, identity authorization, and actual target measurements. These blanks are not defaults or passes.
````

### 1.3 Definition audit of all seven templates

**Shared findings.** The shared sans stack starts with Pretendard and omits Inter; the shared display/title/h2/stat profiles have negative tracking; Korean body/bodySm leading would be 1.55. These conflict with INORI's per-script rule if used as specified for Hangul. The original grid also contains an arithmetic error: `(1152 − 11×24)/12 = 74`, not 74.67. The stated 74.67 gives 1160.04px overall, exceeding the intended width by 8.04px. A universal 8px-coordinate rule conflicts with the draft's own 4/12px spacing entries, INORI's 4px ramp and the corrected 74px columns. Use tokenized spacing plus explicit column boundaries, rather than snapping every number to eight. [Sources 1–4: `sk03-design/tokens.json`, `sk03-design/WORKFLOW.md`, `workspace-shell/frontend/src/inori-tokens.css`, INORI Rules 2/5.]

| Template | Concrete definition conflict | Near-miss or unknown — not a proven rendered defect | Required delta |
|---|---|---|---|
| minimal-report | The default `#2456D6` family differs from the canonical pair; inherits the shared typography/grid defects. “Export loss ≈ none” is too broad given its default fade-up and the workflow's font/tracking losses. | No-shadow, whitespace and rules align. A small kicker is not proof of unreadability without its actual use and font. | Canonical roles and per-script styles; preserve composition; replace the blanket export claim with slot-level losses. |
| bold-title | Vermilion `#E4572E`/strong/soft replaces the sanctioned pair; display tracking inherits the Hangul conflict. | An inverse **neutral** cover is allowed. Text opacity 0.72/0.6 creates pair-specific risk, not a demonstrated failure in an unseen slot. The vermilion family is absent from Source 1, but no actual broken reference syntax is shown. | Keep large hierarchy and index numerals; canonical emphasis; opaque or explicitly tested text pairs; no unregistered palette. |
| data-focus | Noncanonical primary and the shared script/grid contract. | A small shadow does not prove shadow-only elevation. Chart colors may be data-illustration vocabulary; they are not automatically forbidden UI accents. Actual series visibility is unverified. | Source-bound values, units and labels; surface grouping; scoped chart roles plus non-color distinctions; no decorative palette leakage. |
| photo-cover | Shared primary/type contract; no embedded admission rule prevents a stock/decorative fallback. | Photography is not inherently stock. The supplied focal coordinates, scrim and resolution rules are strengths. A 0.44 scrim is not a contrast guarantee. | Require source-relevant imagery; default safe text band; verify actual crop and contrast; keep recorded focal point. |
| academic | `#274156` becomes a new accent; shared script/grid contract. | Serif titles are an unratified extension to the supplied canonical profiles, not evidence of a universal serif prohibition. A two-line title limit does not prove fallback fit. | Keep citations, footnotes, references and contain-fit figures; canonical per-script sans first; serif stays a named creative-zone proposal. |
| card-grid | Teal primary with blue `accent2` conflicts with the sanctioned chromatic pair; shared script/grid contract. | “Tinted background” does not establish a chromatic fill. White cards and a shadow do not establish shadow-only grouping. No evidence yet that 3×2 clips. | Neutral surface ladder, canonical emphasis, role radius; test each density with actual content. |
| dark-keynote | The `#6E9BFF` family substitutes a new primary; shared script contract. “Dynamics only” omits target typography losses already admitted by the workflow. | Poster-first and surface elevation align. A 3D explanation is valid when the static poster carries the same spatial information; this is not automatically a motion-dependent-meaning violation. | Canonical pair with placement checks, dark-role ladder, complete static state, and honest font/chart/export loss records. |

All rows are based on `sk03-design/TEMPLATES.md` and the shared definitions, checked against INORI Rules 1–8. No component DOM, screenshot, slot coordinates or font installation was supplied. Therefore actual overflow, missing focus states, missing i18n entries, hardcoded component literals and pill CTAs are **unverified**, not findings.

**Calculated color risks.** Using standard sRGB relative luminance and `(Llighter + 0.05)/(Ldarker + 0.05)`, the embedded pairs give:

| Pair | Ratio | Consequence |
|---|---:|---|
| Paper `textFaint #9AA3B2` on `#FBFBF9` | 2.455:1 | Below even 3:1; cannot serve as visible instructional text on this background. |
| Ink `textFaint #6B7390` on `#0D1017` | 4.060:1 | Below the body's 4.5:1 gate. |
| The same ink text on raised `#1E2534` | 3.272:1 | Still below the body gate. |
| Vermilion `#E4572E` on white | 3.683:1 | Not a compliant small-text pair in either polarity. |
| Canonical accent `#4F46E5` on dark surface-3 `#1C2025` | 2.604:1 | Canonical origin does not guarantee focus/graphical visibility or text contrast on every surface. |

These are arithmetic findings over supplied values, not screenshot measurements. The new contract retains canonical colors and controls where they can be used; it does not fix one canon conflict by silently inventing another palette.

### 1.4 Canonical lint disposition and acceptance evidence

| Source 5 rule | Requirement on the new file | Honest status |
|---|---|---|
| `broken-ref` | All token paths resolve, no cycles, expected types preserved. | Local reference check performed; original CLI NOT_RUN. |
| `contrast-ratio` | Approved foreground/background pairs, both modes, actual target sizes and photo composites. | Selected token-pair calculations performed; screenshot/target checks NOT_RUN. |
| `missing-primary` | Explicit primary entry and role. | Present. |
| `missing-sections` | All eight canonical body sections. | Present. |
| `missing-typography` | Per-script typography groups. | Present. |
| `orphaned-tokens` | Trace raw→role→registered recipe; both mode maps are roots; no unused imported palette. | Local reachability checked under this proposed profile; original visitor semantics unknown. |
| `section-order` | Overview → Colors → Typography → Layout → Elevation & Depth → Shapes → Components → Do's and Don'ts. | Locally checked. |
| `token-summary` | Human-readable summary accurately describes the normative groups and role ownership. | Summary supplied; exact CLI predicate unknown. |

Preserve unknown keys/sections on round-trip; do not silently discard them. The integration fixture must prove this behavior. An uninspected auto-fixer may not rewrite color, script or theme choices without a visible diff. [Source 5 and Source 8: `my-llm-wiki/design.md-main/`.]

## §2 T1b — Seven-layer protoplasm

### 2.1 Content inventory

“Filled” means content exists, not that it is correct, decidable or passed. The supplied expectation of largely empty media and variation layers is too pessimistic.

| Layer | State in Sources 1–3 | What exists and what remains missing |
|---|---|---|
| 1 · tokens | **Filled; inconsistent** | Full color/type/space/radius/motion declarations. Missing canonical ownership and verification are repaired by T1. |
| 2 · composition | **Partial** | Grid, margins, slide types, seven recipes, scene progression, source slots and two-loop critique exist. Complete coordinates exist in the draft but are not supplied here; density examples and a defensible scene predicate are not established by the excerpts. |
| 3 · photo_medium | **Partial, high-loss** | Cover/contain, focal point, resolution, flat scrim, poster, safe zone and runtime degradation are explicit. Art direction and the meaning of acceptable imagery remain open. |
| 4 · voice | **Partial constraints; positive register missing** | Source fidelity and preservation of original edit directions constrain wording; “friendly” appears in a selection situation. No approved authorial voice for professor versus jury is supplied. |
| 5 · semiotic | **Partial descriptors; approved family EMPTY — OWNER-DECISION** | “Swiss-grid editorial,” “formal,” “friendly,” and “keynote” are hints. They do not define a learner identity, cultural signal or negative family examples. |
| 6 · intent | **Partial operationally — OWNER-DECISION for aesthetic strategy** | Purpose/audience/materials/length must be confirmed; source fidelity and static completeness are goals. The strategy the aesthetic serves is not established. |
| 7 · variation_logic | **Substantial partial content — OWNER-DECISION for permitted family range** | Selection matrix, mode bindings, override history, ambiguity candidates, export transforms and external-edit readback exist. What may change while remaining the same family is missing. |

[Sources 1–3: `sk03-design/tokens.json`, `sk03-design/WORKFLOW.md`, `sk03-design/TEMPLATES.md`; Source 6: `vendor/runtime/kimi_impl/design_protoplasm.py`.]

### 2.2 LayerCheck proposals

All actuator names below are **proposed stage contracts**, not claims of existing code. Every check record carries layer, kind, assertion, negative fixture/example, named actuator, source/DeckSpec/contract revisions, output surface, result and evidence reference. Use **UNCHECKED** when the assertion/negative case/actuator is incomplete; **NOT_RUN** when a complete check has no execution; **FAILED** for observed failure; **UNREVIEWED** for missing required human review. None equals PASSED. High-loss layer 3 is flagged. Layers 5–7 remain human-on-loop and never auto-pass at high confidence; unreviewed confidence is at most 0.5. [Source 6.]

| Layer / check kind | Assertion | Violates: concrete negative case | Actuator and outcome |
|---|---|---|---|
| Tokens · structural | Every recipe resolves via an eligible functional role at the pinned contract revision. | A title references raw hex; a chart-only role colors a card; a reference is dangling or cyclic. | Stage 3 `TokenBindingGate` blocks render admission and identifies the offending path. |
| Tokens · measurement | Resolved Hangul has normal tracking; body leading meets the canonical minimum; allowed color pairs meet the workflow thresholds. | Pretendard at −0.02em; Korean body at 1.55; faint caption below contrast threshold. | Stage 3 `ScriptAndContrastGate`, rechecked at Stages 5/6, blocks affected delivery. |
| Composition · structural/measurement | Slots fit corrected geometry, reading order and content bounds. | 74.67px grid overflow; clipped citation; body extends beyond the safe region. | Stage 3 `GeometryGate` plus Stage 5 `OverflowReadback` rejects the slide, not merely records a warning. |
| Composition · source comparison | Each factual number/claim has a supporting exact source locator or declared derivation; rendered values and units match. | Uncited 37%; denominator silently changes; a chart swaps units. | Stage 1 `EvidenceGate`, repeated at export readback, withholds that claim/slide's verified status. |
| Composition · experiment/review | A brief-specific scene rubric distinguishes a coherent claim/support relation from a distracting or unsupported composition. | A list presented as causal proof; a conclusion not supported by the body. | Stage 1/5 `SceneReview` repairs/rejects within the existing two-loop bound. **UNCHECKED** until the rubric and decoys are supplied; no automatic S/A pass. |
| Photo_medium · structural/measurement | Every enhancement has a pinned poster and all required information survives static, reduced-motion and target views. | WebGL-off hero is blank; rotating axis is the only readable axis; poster omits a stat. | Stage 4 `PosterGate` blocks build; Stage 5/6 `StaticReadback` blocks affected delivery. |
| Photo_medium · measurement | The required subject, labels and aspect ratio survive the crop and resolution transformation. | A required figure label is cropped; `fill` stretches the image; a source photo is replaced with stock decoration. | Stage 5/6 `MediaIntegrityGate` requires contain/reframe/replacement with eligible source material. |
| Voice · string/source comparison | Exact quotations and source numbers stay exact; meaning-changing compression is explicitly disclosed in the confirmed brief. | “May” becomes “will”; a date is silently rounded; instructor prose is rewritten to satisfy UI politeness. | Stage 1 `SourceFidelityGate` blocks outline promotion. Semantic compression still requires review; string equality alone is insufficient. |
| Voice · string/structural | Product action labels are stable, mapped and in the canonical UI register. | Unmapped Korean button; same action renamed between surfaces; unexplained UI register drift. | Stage 3 `ProductCopyGate` rejects product chrome. Course/source prose remains its own content with stable IDs. |
| Semiotic · human review | **Blank:** no approved family assertion or negative examples exist. | **Blank:** descriptors are not falsifiable negative examples. | Stage 0 `DeepLayerReview` records OWNER-DECISION/UNCHECKED; it cannot issue a complete-protoplasm pass. |
| Intent · structural | The current DeckSpec derives from the explicitly confirmed purpose/audience/materials/length revision. | Audience changes after brief lock, while rendering continues from the old lock. | Stage 0 `BriefLock` stops render admission until the brief is current. This proves confirmation lineage, not strategic adequacy. |
| Intent · human review | **Blank:** aesthetic strategy for professor versus jury is not approved. | **Blank:** no approved trade-off/negative scenario. | `DeepLayerReview` records UNREVIEWED and caps confidence; structural brief checks cannot substitute for it. |
| Variation · matrix | Every declared target/state transformation preserves required content and records the exact loss or override. | Motion-only claim; missing export poster; font reflow silently drops a citation. | Stages 2/6 `TargetMatrixGate` blocks the specific target. |
| Variation · structural | Edits record original direction, translation, scope, base revision and readback; no silent token-source changes. | External Slides edit overwritten on regeneration; unknown override scope. | Stage 7 `OverrideGate` stops “reproducible final” status and exposes the conflict. |
| Variation · human review | **Blank:** the approved boundary of family-preserving variation is absent. | **Blank:** incompatible-family examples are missing. | `DeepLayerReview` keeps the deep claim UNREVIEWED even when the mechanical matrix passes. |

**Replace the borrowed deck grades.** Preserve scene completeness, deck continuity and evidence support, but remove S/A/C/F as delivery verdicts. The supplied workflow borrows these from a skill-grade ladder; it does not establish a validated mapping to deck quality. A bibliography slide need not contain a gratuitous visual, and three populated slots do not establish a coherent scene. This change does not rename or modify INORI's actual skill grades. [Source 2: `sk03-design/WORKFLOW.md`.]

### 2.3 Owner decisions and free zones

Do not fill these blanks with an invented brand story:

1. **Semiotic:** What should a student's deck signal about its maker, and what should it never resemble? Supply at least two positive examples for convergent extraction plus concrete negative examples.
2. **Intent:** For a professor and for a contest jury, what should the aesthetic achieve? Which wins when evidence density and immediate impact conflict? What instructor-imposed format constraints are binding?
3. **Variation_logic:** Which changes remain one family—density, serif, media, hierarchy, mode—and which require a new brief/family? How should professor-facing and jury-facing versions differ?
4. **Photo_medium:** Which source-relevant media are appropriate, and what art-direction constraints apply beyond faithful crop and readability?
5. **Voice:** What register should original slide prose use? Product microcopy has a canonical voice; quotations and academic writing must not be silently conformed to it.
6. **Identity scope:** Is LMS-BOT's editor an authorized INORI-family surface for the Floating Candidate Loop? The signature remains absent from student exports pending that answer.

These are design-content blanks, not reasons to stop contracts, migration or non-insignia template work. One concrete demo brief can carry its reviewed purpose, signal and allowed variation without pretending to settle the global family. Reversible composition, whitespace and source-relevant imagery are creative zones inside the fixed source, accessibility and export boundaries. Incompatible reference families trigger elicitation, not a falsely “extracted” intersection. [Source 6.]

### 2.4 Transferability inventory

| Borrowed element | Classification | Transfer consequence |
|---|---|---|
| shadcn foreground/background semantic pairs | **Method** | Retain pairing discipline inside INORI role ownership. |
| CSS-variable convention and `--slide-*` names | **Method / vocabulary instance** | Retain generated interface names; refit meanings and values. No independent CSS truth. |
| Derived radius scale | **Method; numeric stops are vocabulary** | Keep deterministic derivation; use canonical/refitted stops and no pill CTA. |
| Current slide colors, typography metrics, chart/stat/scrim/motion values | **Vocabulary** | Refit and test for script, density, contrast and export; no automatic preservation of a conflicting palette. |
| DESIGN.md frontmatter/body/ref/lint/diff contract | **Method** | Adopt format and order; do not attribute uninspected CLI behavior. |
| Other DESIGN.md instances' colors or cinematic treatments | **Vocabulary candidate, not yet borrowed** | Read before choosing; INORI canon wins over their palettes and decoration. |
| Open Design discovery→lock→generate→critique→refine loop | **Method** | Retain the evidenced stage order, with bounded revisions and receipts. |
| Pinterest patterns | **UNCLASSIFIED** | No board/image/pattern is embedded. Block admission until each actual element has provenance and a classification. |
| slides_maker patterns | **UNCLASSIFIED** | No specific mechanism, asset or source is embedded. Do not assign generic pipeline features to it. |
| MiniMax patterns | **UNCLASSIFIED** | Same; a name does not establish an adoptable method or license. |
| Reference logos, identity assets or signature marks | **Insignia** | Never transfer. No claim that existing SK03 copied any is made. |
| INORI Floating Candidate Loop | **Insignia; scope conflict** | No student-deck stamp. Authorized use within INORI-family product chrome remains the explicit identity question above. |

This registry classifies every borrowed class actually identifiable from the excerpts and leaves the named-but-unspecified references blocked. It cannot certify every undisclosed asset. [Sources 1, 2, 5, 6 and T1b reference names.]

## §3 T2 — Elevation of the session-idea units

### Shared operating contract

The following mechanisms are **proposals**, not claims of implementation. Each accepted artifact binds source revision, producing operation/version, consuming task requirements, gate evidence and status. Code validates eligibility, authorization, spending and postconditions; the pinned Decider chooses among eligible options and emits a receipt. A generator may produce candidate content but is never substituted for the Decider.

Every paid attempt—including search where charged, critique, repair and retry—reserves a known maximum before dispatch. `settled + held + proposed reserve ≤ US$5` for the user/day; route sub-budgets are partitions of that same amount. Unknown outcome retains the full bound. No-cost parsing may still need resource admission. An unavailable route or unknown upper bound produces a visible blocked state, not a free-call assumption. These runtime gates do not add merge approvals: their deterministic fixtures belong in `ci`; structural change evidence belongs in `policy`.

Measurements below are acceptance designs, not measured outcomes. Synthetic regression checks protect failure handling; a keynote-demo acceptance additionally needs real execution with an authorized course/source and readback from the actual consumer. Persist failure metadata without putting source originals or secrets into operational telemetry.

### SK08.1 — Document parsing contracts

**Critique.** Document-wide fidelity flags cannot locate a broken merged cell or distinguish a valid empty document from failed extraction. The actual SR01 block schema is absent, so inventing a second block model would violate the unit's stated boundary. [Source 7a: `units.json`, board 49.]

**Stronger mechanism.** Keep `DocumentParsePort` and SR01 blocks/anchors. Around them, require a receipt binding source hash/revision, detected format/version, parser identity/version/configuration, attempted route, complete/partial/unsupported/failed outcome, and construct-level loss locations or explicit inability to locate them. Keep original bytes, derived Markdown and the structured projection associated. A repeated parse with the same inputs/configuration has stable content identity or an explicit nondeterminism reason. Reuse existing SR01 fields after inspecting them.

**Gate — ParseContractGate.** Assertion: every source locator resolves to that input revision and every “preserved” construct has corresponding evidence. Violates: another document's anchor, silent truncation, an empty failure labelled success, a table flag with no support. Actuator: refuse a usable-parse publication; retain the original and diagnostic receipt.

**Measurement / scope.** Conformance fixtures cover complete, empty-valid, partial, unsupported and failed results; count unresolved locators and mislabelled constructs. Keep contracts-only and predecessor SR01. Split contract and conformance-fixture work if necessary; no parser or product route is adopted here.

### SK08.2 — Parsing integration

**Critique.** The statement “TypeScript-native, so it runs inside the Worker” is an unsupported runtime inference. Bundle format, filesystem/native assumptions, OCR/WASM execution and resource consumption can fail before content fidelity does. Broad HWP/PDF/Office support is too large a single demo claim. [Source 7a: `units.json`.]

**Stronger mechanism.** Format/signature detection → input/resource admission → pinned engine/format/runtime capability matrix → eligible parse path → SR01 adaptation → task-specific fidelity check → persistence/readback. Represent needs-OCR, unsupported construct, too-large, timeout and partial distinctly. PDF fallback has a separate attempt receipt; it cannot upgrade lost tables to faithful status. When multiple eligible routes need a service choice, use the Decider; code rejects ineligible routes. Verify paid/resource bounds before any OCR path. If a necessary format cannot run in Workers, record the measured reason and propose a server-container route separately; do not silently adopt one.

**Gate — RuntimeAndFidelityGate.** Assertion: the route executes on its declared runtime within admission limits and preserves every construct required by the consuming task. Violates: missing API, unbounded archive expansion, OCR unavailable, flattened cells sent to a form-filling task. Actuator: block that route or consumer, preserve the original and offer an explicit supported alternative.

**Measurement / split.** First a Worker capability proof for the pinned adapter, then one actual demo-format course file with anchor/table readback. Record bundle size, duration, memory/resource observations and unsupported constructs. Expand HWP generations, HWPX, Office, PDF fallback and OCR separately. SK08.3 runs independently; it alone does not deploy a backup.

### SK08.3 — Parser evaluation gate

**Critique.** One table score hides wrong row spans, header relationships and cell values. Failed inputs and normalization costs can disappear from the denominator. The entry says the unit adopts nothing itself; preserve that distinction. [Source 7a: `units.json`.]

**Stronger mechanism.** Freeze a synthetic corpus in real school-document shapes, manually specified expected structures, parser versions, adapters and configuration. Compare full paths: kordoc; rhwp including its necessary IR→Markdown work; OpenDocKit offline; normalization where used. Score table topology, header association, cell content and source anchoring separately. Stratify text recall, reading order, formulas, footnotes, unsupported rate, latency and resource cost by format. The relevant task defines required constructs; a form may require a table relation that a text summary does not.

**Gate — EvaluationReportGate.** Assertion: every attempted fixture has a reproducible outcome and symmetric accounting. Violates: removing failures, hiding adapter cost, reporting a mean that conceals required-table loss. Actuator: report incomplete comparison and withhold an adoption recommendation.

**Measurement / scope.** Publish per-format fixture outcomes and loss cases, not just a winner. Keep SK08.1 predecessor. Backup adoption requires an implementing PR and append-only decision; Python product execution would depend on PK02 then, not for this offline evaluation. Absolute accuracy/latency thresholds beyond required-construct preservation remain explicit acceptance choices, not fabricated research findings.

### SK14 — HWPX generation and form filling

**Critique.** Markdown→HWPX generation does not establish faithful editing of an existing form. A blank table cell is not necessarily a fillable field; form labels, merged cells, signatures and layout are easy to damage. [Source 7a: `units.json`.]

**Stronger mechanism.** Split two paths. **New document:** approved structured content → independently designed document mapping → permitted kordoc generation path → parse/readback → preview. **Template filling:** SK08.2 source parse → anchor-bound candidate field map (label, type, permitted region, constraints) → confirmation of ambiguous fields → fill only approved regions → reparse → compare protected structure/content and inserted values → open in the intended consumer → downloadable draft. If the engine cannot preserve the required structure, that form is unsupported; screenshot recreation is not a hidden fallback.

Read `hwpx-docs` for format-handling failure cases, validation responsibilities and preview behavior. Independently design the field-binding model, traversal, packaging, validation and user flow; do not copy code, assets or structure-as-code. This is the owner's governing policy, not a claim of blanket legal clearance.

**Gate — FormPreservationGate.** Assertion: only authorized fields change and required protected structure survives. Violates: altered label, lost span, unintended signature insertion, missing required value. Actuator: withhold verified export status and present a repairable draft/unsupported reason.

**Measurement / split.** Exact field-value readback plus protected-region comparison and actual HWPX-consumer opening. Separate field-map contract, new-document generation, template filling and consumer verification. Keep BK01/SK08.2 dependencies. Consumer availability and kordoc's preservation capabilities remain blanks until tested; never infer them from a generation entry point.

### SK01 — Paper search

**Critique.** Research-paper category, filters and highlights do not establish identity, relevance or full-text coverage. Empty results, duplicate works and incomplete metadata need explicit outcomes. The 170-post survey is directional demand evidence, not measured product efficacy. [Source 7b, embedded student-skill survey definitions.]

**Stronger mechanism.** Confirm research scope → Decider selects among typed query/filter candidates → reserve search bound → Exa retrieval → preserve result metadata, highlights and access level → identity deduplication → Decider ranking/selection → source-linked results with reasons. Abstract, highlight and full-text coverage are different states. Missing year/DOI/author stays missing. A no-result query revision gets its own receipt, cost admission and bounded retry.

**Gate — PaperIdentityGate.** Assertion: every displayed paper identity is retrieved and every evidence claim matches available coverage. Violates: generated citation, duplicate counted as another paper, inaccessible full text described as read. Actuator: remove unsupported claims or withhold citation-ready status.

**Measurement / split.** A live course-related query must show filters, retrieved identifiers, coverage, Decider receipt and paid readback; a reviewed relevance set evaluates selection separately. Split query/metadata contract from retrieval/ranking and full-text qualification. Do not make external search a prerequisite for the one-course learning demo.

### SK02 — Citation cleanup

**Critique.** A formatter can make bad metadata look authoritative. Exact APA/MLA/Chicago versions and the school's format are not supplied. [Source 7b.]

**Stronger mechanism.** A retrieved source identity plus verified/missing fields → explicitly versioned style rules → deterministic in-text and bibliography outputs → incomplete-field disclosure and source link. Human selection resolves an ambiguous style; source evidence resolves facts. A text model does not guess publication year, page, author or DOI. A school-specific style remains unavailable until its rule source is supplied.

**Gate — CitationIntegrityGate.** Assertion: factual output fields come from the source record and the style rule pack is known. Violates: invented page range, unknown style alias treated as official, incomplete metadata shown as verified complete. Actuator: reject the style or emit a clearly incomplete draft.

**Measurement / scope.** Exact-output fixtures against inspected style rules and live SK01-record→citation readback. Keep this a small pure TypeScript unit after the shared metadata contract. It formats; it does not certify that a paper supports a claim. Do not bundle every style before demonstrating one.

### SK03 — Slide generation

**Critique.** One M item currently contains design-system replacement, seven templates, HTML, two exports, Figma, motion, 3D and external-edit reconciliation. That scope hides whether any single path actually works. [Sources 1–3 and Source 7b.]

**Stronger mechanism.** Confirmed brief + approved design/protoplasm revision → source-bound outline → Decider template selection → validated DeckSpec → HTML reference render → structural/visual/deep-layer receipts → requested export → actual target readback/loss receipt. External edits attach to an exact base revision; conflicting edits are surfaced before regeneration. Two repair loops remain bounded by the same paid counter; a quality score cannot waive a failed predicate.

**Gate — DeckDeliveryGate.** Assertion: source facts, static completeness and required checks survive the specific surface being delivered. Violates: clipped citation, unreviewed deep layer labelled passed, missing poster, undocumented target reflow. Actuator: stop verified delivery for that surface while preserving the editable draft.

**Measurement / split.** One real course-source→HTML deck using minimal-report, opened and inspected, then one explicitly requested target export opened by its consumer. Split design contract/migration, one-template HTML, evidence/review receipts, Slides, PPTX and remaining templates. Figma, 3D and the full catalog stay outside the minimum live path. Definition-level validation of all seven templates is still required by T1; it is not a claim that all seven render.

### SK05 — Exam-prep set

**Critique.** A summary may omit the exception that makes an answer correct. “Expected questions” must not imply knowledge of the instructor's actual exam. Answer ambiguity and answer leakage can make a polished demo educationally wrong. [Source 7b.]

**Stronger mechanism.** Resolve SK04 summary statements back to exact source anchors → concept/item candidates → Decider selection → separately metered item generation with answer/rubric and evidence → validity/ambiguity review → hidden answer until attempt → append response observation with item/source revisions and hint exposure. Prefer exact-response or small multiple-choice items for the first live loop; preserve accepted alternatives.

**Gate — ItemValidityGate.** Assertion: the item is answerable from declared material and its accepted answers are supported. Violates: two valid choices but one accepted, an omitted source exception, the answer visible before the attempt. Actuator: repair within a reserved bound or reject the item; never score a rejected item as student weakness.

**Measurement / split.** Reviewed question/key/source triples, ambiguity negatives, a real response scored against the exact item revision, then a supported follow-up. Separate item contract/logging, validated generation and response flow. Open-ended grading and Anki interoperability are later slices. SK04's actual contract is a pull dependency, not a shape invented here.

### SK06 — Personalized study plan

**Critique.** Missing history does not justify a weakness ranking. Missing availability is not free time, and stale or conflicting deadlines can generate an impossible plan. [Source 7b.]

**Stronger mechanism.** Snapshot confirmed goals, available time, source coverage, fresh GW05 deadlines and response observations → enumerate feasible next study activities → Decider selects/orders with reason and receipt → user confirms next block → SK05 generates it. Keep the initial product a next-action plan, then add weekly scheduling once the data supports it.

**Cold start.** Say there is not enough evidence for a personal diagnosis. Let the user choose course/topic and time; offer a short diagnostic or source-coverage review. Do not manufacture “weak algebra” because a course contains algebra.

**Gate — FeasiblePlanGate.** Assertion: proposed activities cite available evidence, obey confirmed constraints and disclose unknowns. Violates: a personalized weakness without responses, a plan after a known deadline, fabricated availability. Actuator: withhold personalized-plan status and present the bounded cold-start option or specific conflict.

**Measurement / re-sequence.** Counterfactual fixtures change one deadline, response or availability constraint and inspect candidate feasibility plus the Decider receipt; a live chosen block must produce its promised material. Require the response contract and GW05 freshness semantics. Broad timetable optimization is deferred; next-step planning does not wait for months of history.

### SK07 — Wrong-answer / weakness diagnosis

**Critique.** A wrong response can be an item defect, typo, hint effect or isolated error. It is not automatically a durable fact about the learner. [Source 7b; memory lifecycle premise in the commission.]

**Stronger mechanism.** Response→item→rubric→source binding → item-validity and accepted-alternative checks → Decider classification among candidate explanations → observation and uncertainty → targeted follow-up → provisional session diagnosis. Store ordinary response observations under the existing consent/state rules; a new durable learner claim follows propose→confirm before entering confirmed memory.

**Cold start.** No history means no diagnosis. One response supports “review this item,” not a longitudinal weakness claim. Repeated independent responses may support a provisional topic hypothesis; thresholds are a named calibration experiment, not an asserted scientific constant.

**Gate — DiagnosticEvidenceGate.** Assertion: each hypothesis names its observations and uncertainty and excludes invalid items. Violates: one typo becomes “poor at calculus,” a flawed question counts as weakness, a hinted answer counts as unaided mastery. Actuator: downgrade to item-level feedback or request another observation; the memory gate blocks unconfirmed durable capture.

**Measurement / split.** Distinguish invalid item, wrong answer, accepted alternative, correction and hint use in regression fixtures. Live follow-up must target the reported concept with source support. Split provenance, provisional classification and targeted-generation integration; defer mastery prediction and psychological labeling.

### SK12 — Evidence-synthesis answers

**Critique.** “Decider synthesizes” blurs typed decisions and prose generation. A paper count is not consensus or a probability that a claim is true. [Source 7b.]

**Stronger mechanism.** Qualified SK01 identities/coverage → candidate claim/span extraction → Decider relevance and supports/contradicts/qualifies/not-addressed choices → deterministic claim×source table → separately metered prose generator constrained to accepted relations → citation readback. Preserve disagreement and access limits. State the unit and denominator of a stance distribution; deduplicate works before counting.

**Gate — ClaimEvidenceGate.** Assertion: every substantive cell and synthesis sentence is supported by the available exact span or explicitly labelled uncertainty. Violates: abstract-only access credited with full-text results, a contradiction averaged away, duplicate papers inflate agreement. Actuator: reject/qualify the unsupported row or sentence and refuse an unqualified synthesis.

**Measurement / split.** Reviewed relation fixtures with contradictory, qualified and irrelevant evidence; exact citation lookup; coverage/unknown counts. First ship the table, then prose. Depend on SK01 identity/coverage and a citation-display contract; all citation styles need not block it. Keep this outside the smallest real-course demo.

### TF01 — Failure-rate telemetry

**Critique.** A logical task, a retry and a provider call are different denominators. Unknown paid outcomes cannot be shown as zero failed cost or as settled spend. A successful artifact can still be rated badly. [Source 7b.]

**Stronger mechanism.** Link logical run→attempt→output revision→Decider/provider receipt→reservation/settlement. Preserve the given failure causes, including `unknown_outcome`; append terminal/reconciliation events rather than overwriting earlier attempts. Track technical outcome, evidence/quality status, user cancellation and feedback as separate axes. A successful retry improves run-level completion but does not erase failed-attempt costs. Daily per-user rollups derive from these records.

**Gate — RunAccountingGate.** Assertion: every attempt has an honest outcome, every paid attempt joins its counter record, and rollups reconcile to settled plus still-held amounts. Violates: one retry counted as a new logical task, held reserve released in analytics, duplicate settlement, negative feedback silently changes technical success to provider failure. Actuator: reject the inconsistent rollup and expose unresolved accounting; never dispatch a compensating paid retry merely to tidy a chart.

**Measurement / split.** Regression sequences for success, retry-success, timeout, unknown→reconciled, user abort and technically-successful/negative-feedback. Report technical failure per attempted run and per attempt separately; report feedback-negative fraction among respondents plus response coverage. Split event contract, counter reconciliation/rollups, per-user history and later ops dashboard/alerts. Consent/retention and operator access need explicit policy; raw originals never enter this telemetry.

### TF02 — User feedback

**Critique.** Masked free text is only one privacy control. File names, identifiers and source hashes can still be identifying or linkable; default bug-context attachment needs a precise whitelist. A dislike is evidence, not automatic permission to change behavior. [Source 7b.]

**Stronger mechanism.** Per-result accessible feedback controls → reason code plus optional text → immutable feedback event bound to run and output revision → minimized diagnostic context → private per-user history and TF01 joins → a proposed improvement with evidence. Context whitelist: pseudonymous internal run reference, task type, route/model identity, declared input format and relevant failure category; no credential, original bytes, URLs containing secrets or unreviewed free-form logs. Source hashes remain restricted correlators, not anonymized content. Preview any report destined beyond the user's private record; sending remains the user's act.

**Gate — FeedbackContextGate.** Assertion: the exact reviewed result receives the feedback and attached context is within the whitelist. Violates: rating an obsolete output under the new revision, logging the source original, exposing student IDs in an ops view. Actuator: strip/block unsafe fields and withhold external-report readiness. An improvement proposal still goes through the existing promotion/confirmation rules.

**Measurement / scope.** Tests inject synthetic student IDs/secrets and stale result revisions; verify the stored event, masked ops view and correct rollup denominator. Live result→feedback→history readback. Start with private per-result feedback and join semantics; defer dashboard complexity and automatic tuning. Accessible labels accompany 👍/👎; no symbol-only meaning is required.

### 3.1 Roadmap amendment order and evidence

All suffixes below are **proposed child labels**, not claims that they are registered or free in `units.json`. Muse must check collisions and append amendments against board revision 49; retain historical unit text in the ledger. Each child is a verifiable slice intended to remain within approximately 400 changed lines; split again if the actual diff exceeds that scope. This memo supplies design mechanisms, not implementation code.

| Parent / proposed slices | Dependency and completion boundary |
|---|---|
| SK03.D1 contract/profile; D2 compiler/alias migration; H1 one-template HTML; H2 evidence/visual receipts | D1→D2→H1→H2. D1 files DESIGN.md and the explicit profile; D2 proves role/target generation; H1 renders one real DeckSpec; H2 verifies the resulting surface. |
| SK03.E1 Slides; E2 PPTX; C1–C6 remaining template migrations | After H2; each export opens in its own consumer and carries losses. Catalog migrations are independently verifiable. Figma and motion/3D remain later slices. |
| TF01.C1 run/attempt contract; A1 counter joins; R1 rollups; U1 history | C1 precedes new integrations; A1 before a paid live loop; R1/U1 before claiming visible cost/failure readback. Dashboard is a separate later unit. |
| TF02.C1 feedback binding; U1 private result feedback | Depend on TF01.C1 and output-version identity; ops exposure and report export follow a privacy/access policy. |
| SK08.1 contract/conformance | SR01 actual schema first; do not block on every parser implementation. |
| SK08.2.R1 runtime proof; P1 first needed format; P2+ additional format/fallback paths | SK08.1→R1→P1. Further formats each have their own capability/fidelity evidence. |
| SK08.3.B1 corpus/truth; B2 comparison adapters; B3 scored report | SK08.1→B1→B2→B3; engine adapters may need separate ≤400-line slices. Adoption follows a separate decision. |
| SK05.C1 items/responses; G1 supported generation; U1 attempt/reveal | Actual SK04/SR01 contracts→C1→G1→U1; TF01 joins before paid use. |
| SK07.D1 item-level/provisional diagnosis | SK05 response provenance and item validation first. Durable memory integration is a separate confirmation-preserving slice. |
| SK06.N1 cold-start/feasible next action | Confirmed state + GW05 freshness + SK05/SK07 observations. Can start with no longitudinal history. |
| Study-loop integration acceptance | SK05.U1 + SK07.D1 + SK06.N1 + TF01.A1/U1 + TF02.U1; live current source and user key/consent are runtime prerequisites. |
| SK01.Q1 query/identity; S1 retrieval/Decider ranking; SK02.F1 one inspected style | Shared metadata first; keep all three outside the minimum course-only loop. |
| SK12.T1 evidence table; P1 prose synthesis | Qualified SK01 coverage and citation display→T1→P1. |
| SK14.F1 field map; G1 new-document generation; F2 protected fill/diff; V1 consumer readback | BK01/SK08.2 first; F2 only after the engine's required preservation is demonstrated. G1 is not proof of F2. |

**Evidence for every slice:** architect the types/ownership before mutations; demonstrate a negative fixture failing before its fix and passing after; read back what the actual consumer sees; describe blast radius and remaining unsupported paths; append one reasoned `decisions.tsv` row. This is pstack work evidence, not a new merge condition. Integrations must distinguish **synthetic regression passed**, **source/profile lint passed**, **target readback passed** and **live demonstration passed**. None can be substituted for another.

## §4 T3 — 진단→추천→변환 as service architecture

### 4.1 Fit and seams

**Adopt the three-stage study bundle; add explicit source freshness before it and confirmation before any consequential action.** It fits a student asking what to study next. It does not describe all LMS-BOT work: collection, cancellations, timetable changes and reminders must work even with no diagnosis history. The student's authenticated university context is an additional responsibility, not evidence of an unrestricted action mandate. [Source 7b; the product and drafts-only premises of `METAPROMPT_FINAL.md`.]

| Stage | Supplied pieces | Missing connection |
|---|---|---|
| Observe / qualify inputs | LMS source collection, GW05 notices/deadlines, SR01/ SK08 parsed source, learner memory | Exact source revision, freshness and coverage in one task snapshot; unknowns visible. Supplied excerpts do not expose their actual schemas. |
| Diagnose | SK05 response events, SK07 provisional error classification, confirmed learner attributes | Item validity, hint/attempt provenance, uncertainty and separation from durable memory. |
| Recommend | Decider + SK06 next-step plan | Feasible candidate set with source/time/deadline constraints, receipt and cold-start state. |
| Transform | SK05 questions/explanation, study material; SK03 as an optional presentation surface | Generator consumes the chosen action and exact supporting sources, then validates the produced artifact. |
| Read back / learn | TF01, TF02, subsequent responses, proposed memory updates | One run/output lineage; technical, educational and financial outcomes remain distinct. |

The Decider does not turn a rough request into permission to act in an LMS. Code retains authorization and action boundaries. A recommendation becomes new practice material within the confirmed task; sending, submitting and filing stay the student's act. Lack of Decider availability is visible and blocks decision-dependent automation—no silent chat-model imitation.

### 4.2 Smallest credible live demonstration

**Proposed demo slice, not a measured result:** one consenting student, one real current course, one actual source chapter/lecture document and one verified deadline or explicitly absent deadline. Use a pre-agreed course and supported file format so the stage proves the integration rather than an arbitrary-format lottery; still execute the source read, decision and generation live.

1. **Live source readback.** Authenticate under the student's own authority, collect/read the chosen course material and deadline state, and show the source revision plus the actual relevant passage/table. An expired session or unsupported parse is visible; a fixture is not relabelled as the live course.
2. **Bounded diagnosis.** The student confirms topic/time available. Generate a proposed three-item diagnostic from that source, validate it, and have the student answer. Three is a reversible demo scope, not a validated mastery threshold. If there is no error, the next step can consolidate or extend coverage; do not plant a hidden wrong answer to force the storyline.
3. **Receipt-backed recommendation.** Show item-level evidence and uncertainty, eligible next activities and the pinned Decider's selection/reason. The student confirms the next block. No broad “you are weak at this subject” claim is needed.
4. **Fresh transformation.** Generate a short explanation and two follow-up questions for that selected need, with exact citations and checked answer keys. The material must be produced during the run and its citations opened; prebuilt material is only a rehearsal fixture.
5. **Closed-loop readback.** Record a follow-up response and optional feedback. Show the output revision, attempts, settled cost and still-held reserve, plus any proposed memory update awaiting confirmation. An improvement on two items is an observed session outcome, not proof of long-term learning gain.

**Smallest additions:** shared source/task snapshot; item/response provenance; item-validity gate; feasible-next-action/Decider receipt; chosen-action→generation handoff; TF01/TF02 lineage and readback. These connect the supplied pieces without adding a new platform. If an existing contract already provides any part, reuse it.

**Demonstration gate.** Assertion: the new source revision, real student response, live Decider receipt, freshly generated supported material, follow-up event and paid-counter reconciliation form one trace. Violates: cached output presented as live, prerecorded response, broken citation, no actual Decider call, unbounded retry, unknown cost displayed as zero. Actuator: record an incomplete/failed demo path and show the honest recoverable product state. A rehearsal should set the maximum stage duration from measured end-to-end latency; the source provides no valid numerical SLA.

### 4.3 Deliberate exclusions

The minimum loop excludes broad parser bake-offs, OCR, long-form mastery forecasts, weekly optimizer claims, scholarly multi-paper synthesis, official-form filling, Anki, all seven slide templates, Figma, 3D and a full ops dashboard. A separate SK03 live segment can turn the same source into one verified HTML mini-deck; it is not required to prove the learning loop. Google Slides/PPTX readiness requires its own consumer readback even if HTML succeeds.

Collection freshness and cancellations remain outside the diagnosis prerequisite. A student must not have to take a quiz before receiving a class-cancellation notice. This is where the study-app survey pattern stops being a complete architecture for an LMS agent.

## §5 T4 — Reuse from OCG research

### 5.1 Reuse mapping

Every research finding in this table is reported **as embedded in Source 8**, not as a fresh audit of private code. Sizes and counts are provenance facts about that research snapshot, not LMS-BOT validation counts.

| Research artifact / path | Landing point | Change and reason |
|---|---|---|
| `my-llm-wiki/design.md-main/docs/spec.md` and its format repo | SK03 DESIGN.md; Stage 3 | Adopt portable YAML+prose, canonical order, token references and a diffable human contract. |
| Same repo's eight-rule linter and deliberately invalid fixtures | SK03.D2 | Reproduce the negative-test intentions: absent frontmatter, missing/out-of-order sections, broken reference, missing primary/type, unused tokens. A claimed rejection must actually block. Exact fixture filenames and CLI options remain unknown. |
| Same repo's compiled `design_tokens.json` examples (~17KB) | DESIGN.md→generated mapping boundary | Use the existing compilation path as a candidate; prove determinism and unknown-field preservation for SK03 itself. These files prove examples existed, not that this profile already compiles. |
| `my-llm-wiki/_designs/hallaon-DESIGN.md` | Light-default contract review | Reuse the method of documenting a complete semantic system, not its ivory/basalt/bronze palette. |
| `my-llm-wiki/_designs/tamna-DESIGN.md` | Dark-mode completeness | Check role coverage and state differentiation; no palette transplant. |
| Format repo's atmospheric-glass, paws-and-paths and totality-festival examples | Template/protoplasm review | Inspect rationale and family articulation when retrieved. Dark cinematic precedent does not waive INORI's decoration rules. Exact file paths/content were not supplied. |
| `my-llm-wiki/_designs/claude-design-prompts.md` | Stages 0.5/7 design-tool handoff | Carry contract/DeckSpec revisions, token mappings, unresolved overrides and readback. The ten prompts are not reconstructed from a summary. |
| `.claude/plugins/kimi-implementer/` and indexed `design_ir_compiler.py` (~97KB) | Stage 3→4 validation/compilation | Inspect token resolution and error boundaries; adapt around existing DeckSpec, not a second deck truth. No dependency or API adoption is decided without code. |
| Same corpus's transfer contract and workflow surface guards | Reference intake; every gate receipt | Classify borrowed elements; bind each pass to source, HTML or export surface. Exact schemas are still pull items. |
| Same corpus's critic loop, live runners, scorers, swarm and dogfood pipeline (~30 files) | Stage 5, live acceptance | Separate candidate generation from critique and retain the artifact actually seen. Reuse measurement discipline; reject an automatic requirement for a swarm. No evaluator accuracy is established. |
| `design_compile` anti-slop and error fixtures | SK03.D2/H2; document-output gates | Adapt accent-overuse, color-alone status, raw literal, missing-token, duplicate-ID, bad-scheme, missing-alt and contrast failure intentions to the current canon. Do not import uninspected assertions literally. |
| `design_compile` IR→Screen golden pairs | SK03 H1/H2 and export regressions | Pin DeckSpec/token/font inputs and rendered output. Add source/number/read-order assertions so visual similarity cannot conceal factual error. |
| `design_decidability_baseline.json`, frozen 2026-07-27 | Protoplasm status/evidence | Retain the failure: nine pre-existing protoplasms had all seven layers undecidable; five already blocked under earlier rules. This motivates executable negative cases, not a claim about current SK03 quality. |
| `design_decidability_ratchet.py` | v0.1→v0.2 migration | Record counted legacy debt and require decidability of new/changed checks. Do not rewrite past failures or label grandfathered debt demo-ready. |
| `docs/ocgmem/ABSORB_DESIGN.md` | Source intake, supersede records, §6 blanks | Reuse provenance, explicit supersession, anti-patterns and UNKNOWN records. Its absorption trust model is not a merge governance replacement. |
| `research-system/design/astra-source-principles.md` | All unit contracts | Preserve source authority, design→implementation continuity, state ownership and asset reuse: one DeckSpec, one SR01 block model, one normative token contract. |
| `research-system/design/r6-failure-retention-addendum.md` | TF01/TF02, parser benchmark, slide repair loops | Retain failed attempts and link fixes to their originating evidence. Store only authorized/minimized data; retention intervals were not supplied. |
| Most of `research-system/design/` (~70 files in each repo) | Scope control | Reject wholesale adoption: Source 8's embedded summary describes most as the research system's own low-relevance machinery. Pull only a named unresolved mechanism. |

### 5.2 Explicit conflicts and dispositions

Items 1–4 are potential conflicts if the uninspected fixture predicates are transplanted as blanket rules; their names alone do not establish that the original tests actually conflict with canon. Items 5–7 are integration/scope boundaries, not observed defects in the research code. The remaining entries identify supplied contradictions or design gaps.

1. **Potential conflict — predicate uninspected: OCG `default-indigo` fixture ↔ canonical indigo pair.** Source 8 names the fixture; INORI Rule 1 fixes `#1D4ED8`/`#4F46E5`. Follow canon; test ungoverned/excessive accents instead of banning its chosen colors. [`.claude/plugins/kimi-implementer/`; `output/reports/inori-design-system-wire0/INORI_DESIGN.md`.]
2. **Potential conflict — predicate uninspected: “too many font families” fixture ↔ per-script roles.** Do not reject Inter/Pretendard/JetBrains merely because there are three families. Test unauthorized families and role misuse. [Same research corpus; INORI Rule 2.]
3. **Potential conflict — predicate uninspected: `emoji literals` fixture ↔ TF02 👍/👎 controls.** The named fixture does not establish a blanket ban on functional symbols. Use mapped, accessible feedback controls with text labels; retain a distinct rule against unjustified decoration only when its predicate is available. [Source 8; Source 7b TF02.]
4. **Potential conflict — predicate uninspected: `animate-spin` fixture ↔ permitted motion.** A fixture name is not a universal animation policy. Static completeness, reduced motion and bounded named patterns govern; an endless decorative spinner cannot masquerade as progress evidence. [Source 8; `sk03-design/WORKFLOW.md`.]
5. **Integration risk — no replacement requirement observed: research IR/compiler ↔ DeckSpec.** Adopt validation methods without replacing the established format-neutral DeckSpec with an independent state model. [Source 8; `sk03-design/WORKFLOW.md`.]
6. **Integration boundary: absorption verifier approval ↔ merge governance.** A review receipt can qualify design content; it cannot become an extra PR merge condition beyond the decided `ci + policy`. [ `docs/ocgmem/ABSORB_DESIGN.md`; decided boundary 3.]
7. **Scope boundary: decidability ratchet ↔ new live-demo acceptance.** Grandfathering preserves historical debt, not a pass. New or changed outputs cannot bypass missing/never-run checks through a legacy exemption. [Named baseline/ratchet; `sk03-design/WORKFLOW.md` Stage 5.]
8. **Canonical Hangul CSS ↔ canonical Rule 2/hard gate.** CSS has −0.01em; the explicit rule says normal and bans negative Pretendard tracking. SK03 follows the rule and records the CSS conflict. [ `workspace-shell/frontend/src/inori-tokens.css`; INORI Rule 2/anti-slop.]
9. **Contrast “soft warning” ↔ canonical Rule 8 and workflow hard AA gate.** Use a blocking delivery gate; advisory diagnostics do not authorize shipment below the required contrast. [INORI anti-slop list/Rule 8; `sk03-design/WORKFLOW.md` Stages 3/5.]
10. **Navy-only shadow rule ↔ black/white dark shadow CSS.** Preserve the discrepancy; initial slide recipes use no supplementary shadow, so neither conflicting value family is silently declared canonically correct. [INORI Rule 3; `workspace-shell/frontend/src/inori-tokens.css`.]
11. **Floating Candidate Loop signature ↔ no-insignia-transfer rule.** Keep it out of student outputs and leave editor-family authorization explicit. [INORI Rule 9; `vendor/runtime/kimi_impl/design_protoplasm.py`.]
12. **SK03 skill-grade scene rubric ↔ falsifiable layer checks.** Replace grade labels with scene/deck predicates and actual review evidence; three filled slots do not prove semantic composition. [ `sk03-design/WORKFLOW.md`; protoplasm canon; historical decidability failure.]
13. **SK03 template color substitutions ↔ INORI vocabulary.** Keep the seven composition IDs, replace their competing UI palettes; chart-data exceptions need explicit scoped rules. [ `sk03-design/TEMPLATES.md`; INORI Rules 1/5.]
14. **“Pattern reference only” in SK14 ↔ later owner license policy.** The later directive permits reading/understanding format handling; independent implementation and no copying remain absolute. Amend the scope wording, do not silently keep the narrower restriction. [Source 7a `units.json`; decided boundary 6.]

### 5.3 Follow-up pulls for Muse — paths only

- `SOURCES/ocg-research-index.md`
- `my-llm-wiki/design.md-main/docs/spec.md`
- `my-llm-wiki/design.md-main/`
- `my-llm-wiki/_designs/hallaon-DESIGN.md`
- `my-llm-wiki/_designs/tamna-DESIGN.md`
- `my-llm-wiki/_designs/claude-design-prompts.md`
- `.claude/plugins/kimi-implementer/`
- `output/reports/inori-design-system-wire0/INORI_DESIGN.md`
- `vendor/runtime/kimi_impl/design_protoplasm.py`
- `docs/ocgmem/ABSORB_DESIGN.md`
- `research-system/design/astra-source-principles.md`
- `research-system/design/r6-failure-retention-addendum.md`
- `sk03-design/TEMPLATES.md`
- `units.json`

## §6 Blanks and filing boundaries

### 6.1 Blanks that remain visible

| Blank | What it prevents; next concrete evidence |
|---|---|
| Exact canonical DESIGN.md schema/parser/lint visitors, compiler and command interface | Cannot claim original CLI green or native mode-profile compatibility. Pull the format repo, inspect its parser and run the proposed file and negative fixtures. |
| Complete INORI document and the magazine `DESIGN-PROTOPLASM.md` instance | No invented extra rules or magazine content. Use only the supplied seven-layer model until retrieved. The magazine instance's repository-relative path was not supplied. |
| Approved semiotic family, aesthetic intent, variation bounds and deep-layer negative examples | Complete protoplasm acceptance remains UNCHECKED/UNREVIEWED. A specific demo brief can settle a narrow reviewed instance. |
| Floating Candidate Loop identity authorization for LMS-BOT chrome | Signature use remains blocked; non-insignia design work proceeds. |
| Pinterest, slides_maker and MiniMax concrete elements and provenance | Transfer remains UNCLASSIFIED; no claim about their mechanisms or licenses. |
| Exact OCG index and paths of named compiler/baseline/ratchet/fixture files | The full corpus was not read. Muse resolves exact paths through `SOURCES/ocg-research-index.md`; this memo does not invent nested locations. |
| Template slot coordinates, component sources, DOM, screenshots, real source assets and loaded fonts | No overflow, focus, i18n, crop, orphan-use or renderer pass is asserted. Read and execute the actual template/renderer path. |
| Google Slides/PPTX page-size, font and chart consumer behavior | Target readiness remains NOT_RUN. Resolve actual page transform and open generated outputs; static arithmetic is insufficient. |
| Current SR01, SK04, GW05, learner-memory and receipt schemas | Reuse is required but exact field additions/dependencies remain unverified. Inspect before adding a parallel schema. |
| Parser engine/API versions, real Worker bundle/resource behavior, OCR route and admission bounds | SK08.2 capability matrix and live route are unverified; TypeScript language is insufficient evidence. |
| Benchmark ground truth and agreed format/task-specific acceptance thresholds | No parser winner or backup adoption is claimed. Build the synthetic corpus and report every attempt. |
| HWPX preserved-template capabilities, editable-field semantics and intended viewer | SK14 new-document generation cannot imply faithful filling; require structure comparison and consumer readback. |
| Citation style editions and exact school-format rules | Unsupported styles remain unavailable/incomplete, not approximated as official. |
| Search/model retry prices and reservable bounds for the actual routes | No live paid operation is admitted without a bound; no new price or service entitlement is assumed. |
| Longitudinal response data and validated weakness/mastery thresholds | Cold-start and provisional item feedback only; no longitudinal learning claim. |
| Telemetry retention/access policy and feedback sharing consent details | Private minimized events can be designed; operator-visible/free-text/report export scope requires policy before activation. |
| Current roadmap registration/status beyond supplied board 49 | Proposed child labels need collision/status checks; none is represented as already landed. |
| Observed stage latency and a rehearsal time budget | No fabricated p95 or readiness result. Measure the complete live trace before agreeing the stage envelope. |

### 6.2 Exact intended document deltas

- **Add `sk03-design/DESIGN.md`** using §1.2, with profile/mode semantics explicit and status draft until canonical CLI and renderer checks run.
- **Regenerate `sk03-design/tokens.json`** from it; preserve v0.1.0 as a pinned legacy artifact. Remove hand-maintained PPTX/Slides truth and record migration aliases/losses.
- **Amend `sk03-design/TEMPLATES.md`**: corrected 74px columns, canonical role bindings, per-script typography, scoped media/chart admission, no shadow dependence, conditional export claims and source-specific template checks. Do not invent omitted slot coordinates.
- **Amend `sk03-design/WORKFLOW.md`**: source/version receipts; profile-aware Stage 3 checks; scene/deck predicates in place of skill-grade verdicts; exact target readback and status separation; explicit deep-layer review; stateful external-edit conflict handling. Existing intent lock, HTML reference, bounded repair and export ordering remain.
- **Amend `units.json` through new recorded revisions**: retain the four registered unit identities and their history, split implementations as §3.1 proposes, and register survey definitions with the stronger acceptance mechanisms. Check actual status and ID collisions first.
- **Append `decisions.tsv` rows** for the token authority/migration, internal-canon conflict dispositions, scoped unit changes and source-absorption decisions. No historical row is rewritten.

**Validation statement.** The accompanying DESIGN.md was locally parsed; reference closure, cycles, actual-component role references, canonical section order, primitive reachability and the corrected grid were checked. Selected contrast pairs were calculated from the embedded values. These are limited design-artifact checks. The original eight-rule CLI, HTML rendering, target exports, parser integrations, paid service flow and live demonstration have not been run and are not claimed green.
