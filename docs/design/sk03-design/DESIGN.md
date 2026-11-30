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
