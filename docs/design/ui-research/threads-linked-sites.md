# Threads → Linked UI Library Sites: Harvested Examples & Sample Code

Follow-up to `threads-ui.md` (collected 2026-11-29). Each Threads post was checked for an outbound destination — a linked site, a named product/library, or a link-in-bio target — and every real UI library / component gallery / design-system site reached was mined for examples and actual sample code beyond what the post showed.

**Sites visited: 4** (DesignBookmark Motion, Astryx, CallToInspiration, Dashboard Design skill repo)
**Code blocks harvested: 10** (2 complete source files from DesignBookmark; 6 Astryx setup/usage blocks; 2 skill install commands)

---

## 1. DesignBookmark — Motion

- **Site:** DesignBookmark Motion — https://designbookmark.com/motion
- **Led here from:** Post #1 — @choi.openai, "DesignBookmark — UI component gallery with copyable build prompts" (https://www.threads.com/@choi.openai/post/Dfx6VkHgcYK)
- **What it is:** A gallery of ~76 animated UI components that run live in the browser (dark stage, filterable by All / Buttons / Inputs / Navigation / Cards / AI / Text / Saved). Every card has "Copy for Claude", "Copy for Codex", and "Copy code" buttons: the first two copy an agent prompt that points at the component's source files; "Copy code" returns a complete HTML page with embedded styles and scripts. Some cards are third-party (Kokonut UI, SmoothUI) and carry those libraries' own docs/licenses.
- **License note:** No license statement was found on the site itself, and multiple Threads posts about it flag the same gap — verify the original license before reusing components in client/production work. Third-party cards are covered by their own library licenses, not by DesignBookmark.

### Component catalog (harvested from the live Motion page — more than the post showed)

Date range · Dust delete · Thinking sphere · Storage meter · Mention picker · Invite people · Focus mode · Plan switch · Letter limit · Pull cord · Morph tooltip · Spring dropdown · File drop · Command button · Morph island · Jelly slider · Hold to publish · Swipe deck · Springy input · Rubber dock · Parallax ticket · Glass lens · Pull to refresh · Word roll · Weight wave · Goo morph · Scramble text · Read along · Roll links · Prompt box · Streaming reply · Ghost suggestion · Goo thinking · Expand card · Fan cards · Stat card · Profile card · Magnetic button · Loading to success · Copy button · Like burst · Tab pill · Bottom bar · Segmented control · Command palette · Step progress · OTP code · Toggle switch · Star rating · Tag input · Number stepper · Range slider · Password strength · Checkbox list

Directly relevant to LMS-BOT: **Invite people** (share/invite card), **Focus mode** (notification stack + toggle), **Storage meter**, **Stat card**, **Profile card**, **Command palette**, **Step progress**, **Prompt box / Streaming reply / Ghost suggestion** (AI chat surfaces), **Letter limit** and **Springy input** (form inputs).

### Sample code 1 — shared design tokens (`tokens.css`)

Every Motion component is built on one shared token file: color, type, radius, and — distinctively — **spring presets expressed as "stiffness damping" pairs**, with per-component spring tokens (dock, goo menu, morph island, hold button, jelly slider, swipe deck…). This is the file the per-component prompts reference.

Source: https://designbookmark.com/motion-src/shared/tokens.css

```css
/* Motion Studies design tokens.
   Single source of truth for color, type, radius and motion.
   Edit here (or in Claude Design) and every component follows. */

:root{
  /* ---------- color ---------- */
  --stage:#000;            /* page background */
  --card:#171717;          /* component stage card (= white 9% on black) */
  --surface:#262626;       /* component body */
  --fill-1:rgba(255,255,255,.05);  /* tiles, fields */
  --fill-2:rgba(255,255,255,.09);  /* chips, badges */
  --fill-3:rgba(255,255,255,.14);  /* tracks, avatars, bars */
  --line:rgba(255,255,255,.12);
  --text:#fff;
  --text-2:rgba(255,255,255,.78);
  --muted:#9a9a9a;
  --muted-2:#828282;
  --chip-text:#b4b4b4;
  --white:#fff;
  --black:#000;
  --green:#34d17a;
  --green-text:#3ce085;
  --orange:#ff9f0a;
  --orange-text:#ff9f0a;   /* orange used as text: darker in light */
  --red:#ff5a5f;
  --yellow:#ffd23f;
  --blue:#3ec9ff;
  --purple:#c69bff;
  --pink:#ff6ad5;
  --heart:#ff4d6d;         /* like, favourite */
  --green-soft:rgba(52,209,122,.14); /* tinted chip behind green text */
  --on-green:#04140a;      /* text and checks on --green, same in both themes */
  --object:#2c2c2c;        /* a free-standing grey object with no card under it */
  --inverse:#fff;          /* primary pills, thumbs, drops */
  --on-inverse:#000;       /* content on top of --inverse */
  --rim:transparent;       /* no strokes anywhere */
  --focus-rim:transparent;
  --glow:rgba(255,255,255,.16);    /* cursor light on tiles */
  --sh:0;                  /* drop shadow strength multiplier; 0 = no shadows */
  color-scheme:dark;

  /* ---------- type ---------- */
  --font:Inter,"Helvetica Neue",Helvetica,Arial,sans-serif;
  --fs-2xs:11px; --fs-xs:12px; --fs-sm:13px; --fs-md:14px;
  --fs-base:15px; --fs-lg:16px; --fs-xl:17px;
  --fw-regular:400; --fw-medium:500; --fw-bold:600;

  /* ---------- radius ---------- */
  --r-card:28px;
  --r-tile:14px;
  --r-bar:5px;
  --r-pill:999px;
  /* inner radius = outer radius - the padding between them */
  --r-xs:6px;     /* keys, tiny chips */
  --r-row:12px;   /* rows, icon buttons, highlights inside a panel */
  --r-panel:18px; /* bars, menus, small panels */
  --r-sheet:24px; /* large panels */

  /* ---------- motion: springs are "stiffness damping" ---------- */
  /* Shared presets. A new component starts from these and only adds
     its own token when it truly needs a different feel. */
  --spring-follow:900 50;  /* something held by the pointer: no overshoot, no lag */
  --spring-settle:280 22;  /* letting go, landing on a value: one small overshoot */
  --spring-soft:260 24;    /* large moves: panels, sheets, the whole component shifting */
  --spring-lead:620 36;    /* stretchy highlight: the edge facing the move */
  --spring-trail:190 19;   /* stretchy highlight: the edge that lags — this makes the stretch */
  --spring-pop:520 16;     /* icon or number pop on select */
  --spring-fade:420 32;    /* opacity and small slides */
  --stagger:45;            /* ms between items entering one after another */

  /* Rubber Dock */
  --dock-lead:640 38; --dock-trail:150 16;
  --dock-drag-lead:1100 56; --dock-drag-trail:320 26;
  --dock-open-w:340 21; --dock-open-h:230 21; --dock-close:420 30;
  --dock-pop:520 16; --dock-expanded-w:340; /* px */

  /* Goo Menu */
  --goo-out:230 15; --goo-in:520 34; --goo-release:300 12; --goo-toast:260 17;
  --goo-radius:112;   /* px, distance of bubbles from + */
  --goo-stagger:45;   /* ms between bubbles */
  --goo-toast-ms:2600;
  --goo-blur:10;      /* goo strength: higher = bubbles fuse from further away */

  /* Morph Island */
  --island-w:380 24; --island-h:300 22;
  --island-radius:32; --island-cycle-ms:2800;

  /* Hold Button */
  --hold-ms:1200; --hold-release:260 14; --hold-morph:320 20; --hold-done-ms:1700;

  /* Jelly Slider */
  --slider-follow:900 50; --slider-bubble:420 22; --slider-release:300 14; --slider-blur:8;

  /* Swipe Deck */
  --deck-drag:900 50; --deck-return:280 16; --deck-threshold:110; /* px */

  /* Springy Input */
  --input-caret:700 32; --input-morph:300 20;

  /* Pull to Refresh */
  --pull-threshold:88; /* px */ --pull-return:260 18; --pull-hold-ms:1300;

  /* Glass Lens */
  --lens-follow:180 17; --lens-zoom:1.7; --lens-zoom-press:2.4; --lens-size:150; /* px */

  /* Parallax Ticket */
  --ticket-tilt:14; /* deg */ --ticket-depth:12; /* px */ --ticket-flip:170 15;
}

/* ---------- light mode ---------- */
:root[data-theme="light"]{
  --stage:#fff; --card:#f7f7f6; --surface:#fff;
  --fill-1:rgba(23,24,26,.04); --fill-2:rgba(23,24,26,.07); --fill-3:rgba(23,24,26,.12);
  --line:rgba(23,24,26,.16);
  --text:#17181a; --text-2:#3c3b37; --muted:#6f6e68; --muted-2:#85847e; --chip-text:#5c5b56;
  --green-text:#15803d; --orange-text:#c2660a;
  --object:#e6e5e2; --inverse:#0e0f11; --on-inverse:#f4f3f1;
  --rim:transparent; --focus-rim:transparent;
  --glow:rgba(23,24,26,.06); --sh:0;
  color-scheme:light;
}
```

### Sample code 2 — shared base styles + avatar art system (`base.css`, first chunk)

The second shared file: a reset, the stage/badge chrome every demo shares, and a generative "grainy mesh" avatar system — 12 numbered gradient families (`[data-av="1"]`…`[data-av="12"]`) so a row of avatars never repeats one recipe. (Fetched file continues past what is shown; this is the opening chunk.)

Source: https://designbookmark.com/motion-src/shared/base.css

```css
*{box-sizing:border-box;margin:0;padding:0}
html,body{height:100%}
body{
  background:var(--card);color:var(--text);overflow:hidden;
  font-family:var(--font);-webkit-font-smoothing:antialiased;
  user-select:none;-webkit-user-select:none;
}
.badge{
  position:absolute;left:14px;top:14px;z-index:3;
  font-size:var(--fs-xs);font-weight:var(--fw-medium);color:var(--text);
  background:var(--fill-2);border-radius:var(--r-pill);padding:4px 10px;
}

/* Avatars and card art: grainy mesh, mixed.
   Three soft spots of colour melt over a main colour, under a fine grain.
   Each family is turned a different way (--p1..3), so the light spot and
   the deep spot never sit in the same corner twice. */
[data-av]{
  background:url("data:image/svg+xml;utf8,"),
    radial-gradient(70% 70% at var(--p1),var(--av-l) 0,transparent 70%),
    radial-gradient(60% 60% at var(--p2),var(--av-p) 0,transparent 70%),
    radial-gradient(75% 75% at var(--p3),var(--av-b) 0,transparent 72%),
    var(--av-a)!important;
  background-blend-mode:overlay,normal,normal,normal,normal!important;
}
[data-av="1"]{--av-l:#ff8fd0;--av-a:#ff3fa6;--av-b:#6a35ff;--av-p:#ffd3ec;--p1:12.0% 10.0%;--p2:92.0% 8.0%;--p3:88.0% 96.0%}
[data-av="2"]{--av-l:#7fe3ff;--av-a:#2b8cff;--av-b:#5a35ff;--av-p:#cdf3ff;--p1:102.9% 65.6%;--p2:34.6% 107.4%;--p3:-5.9% 29.2%}
[data-av="3"]{--av-l:#d6ff5a;--av-a:#22d39a;--av-b:#0a8a8f;--av-p:#efffb0;--p1:65.6% -2.9%;--p2:107.4% 65.4%;--p3:29.2% 105.9%}
/* …families 4–12 follow the same pattern… */
```

**How the code is distributed (for deeper mining later):** each card's agent prompt names the component's own HTML file plus the shared files (`tokens.css`, `base.css`, `motion.js` under `https://designbookmark.com/motion-src/shared/`). `motion.js` (the shared spring engine) exists at that path but was not reproduced here. Per-component HTML requires the site's Copy-code interaction; the two shared files above are the reusable foundation every component stands on.

---

## 2. Astryx — Meta's open-source design system

- **Site:** Docs https://astryx.atmeta.com · Repo https://github.com/meta/astryx (33.7k stars, 53 releases)
- **Led here from:** Post #7 — @lifeatmeta, "Astryx design system collage (Meta)" (https://www.threads.com/@lifeatmeta/post/DaSwwhHgH8N). The post showed six panels (Appearance settings, reward progress card, chat input, inventory table, product card, code card); the actual system behind them is far larger.
- **What it is:** Meta's internal design system (8 years, 13,000+ internal products) rebuilt on the open-source stack and released as a public beta. 150+ accessible, typed React components built on React 19+ and StyleX, shipped as pre-compiled CSS + TypeScript source, with brand-level theming (7 ready-made themes in the repo README; 10 per the Better Stack walkthrough), dark mode, production templates, and a CLI designed for AI agents as much as humans (component docs, templates, theme tools, upgrade codemods, plus an MCP server and a `--dense` docs mode for LLM context). Customization ladder: use as-is → theme tokens → own classes/CSS → swizzle (eject full component source).
- **License:** MIT (stated on the repo and the official blog).
- **Templates in the docs (examples at scale):** issues tracker with grouped rows and dropdown menus, e-commerce checkout form with validation states, Kanban sprint board with drag-and-drop, VS Code-like IDE with file tree and tabbed editor, AI chat interface with Markdown renderer.

### Sample code 1 — install (npm / pnpm / yarn)

Source: https://github.com/meta/astryx (README, Getting Started)

```bash
# npm
npm install @astryxdesign/core @astryxdesign/theme-neutral @stylexjs/stylex
npm install -D @astryxdesign/cli

# pnpm
pnpm add @astryxdesign/core @astryxdesign/theme-neutral @stylexjs/stylex
pnpm add -D @astryxdesign/cli

# yarn
yarn add @astryxdesign/core @astryxdesign/theme-neutral @stylexjs/stylex
yarn add -D @astryxdesign/cli
```

### Sample code 2 — finish setup with the CLI, and pin it as an npm script

`init` asks no questions, prints the getting-started steps, and saves the Astryx guide into `AGENTS.md`/`CLAUDE.md` so agents build with the real API instead of guessing.

Source: https://github.com/meta/astryx (README)

```bash
npx @astryxdesign/cli init   # or: pnpm exec astryx init / yarn astryx init

# optional: install the CLI once, globally
npm i -g @astryxdesign/cli
```

```json
"scripts": {
  "astryx": "node node_modules/@astryxdesign/cli/clients/cli/bin/astryx.mjs"
}
```

Then use it as `npm run astryx -- component --list` — this avoids path errors when AI assistants invoke the CLI directly.

### Sample code 3 — stylesheet setup (the whole styling integration is three imports)

Source: https://astryx.atmeta.com/blog/how-astryx-works

```css
@import '@astryxdesign/core/reset.css';
@import '@astryxdesign/core/astryx.css';
@import '@astryxdesign/theme-neutral/theme.css'; /* Pick a theme */
```

### Sample code 4 — component composition (Stack / Card / Button)

Source: https://astryx.atmeta.com/blog/how-astryx-works

```tsx
import {Button} from '@astryxdesign/core/Button';
import {Stack} from '@astryxdesign/core/Stack';
import {Card} from '@astryxdesign/core/Card';

<Stack gap="md">
  <Card>
    <Button variant="primary">Save</Button>
  </Card>
</Stack>;
```

### Sample code 5 — Next.js App Router: theme provider + first component

Source: https://dev.to/sh20raj/meta-astryx-a-customizable-react-design-system-built-for-teams-and-ai-agents-4e8h (walkthrough of v0.7.16; versions pinned so `@astryxdesign/*` packages stay aligned)

```tsx
'use client'

import { Theme } from '@astryxdesign/core/theme'
import { neutralTheme } from '@astryxdesign/theme-neutral/built'

export function Providers({ children }: { children: React.ReactNode }) {
  return <Theme theme={neutralTheme}>{children}</Theme>
}
```

```tsx
import { Button } from '@astryxdesign/core/Button'

export default function Page() {
  return <Button label="Hello Astryx" variant="primary" />
}
```

(For Next.js, add the three CSS imports from Sample code 3 to `src/app/globals.css` in the documented order; if you use Next.js links, add the documented `LinkProvider` with your router's Link component.)

### Sample code 6 — CLI workflow for coding agents

Source: https://dev.to/sh20raj/meta-astryx-a-customizable-react-design-system-built-for-teams-and-ai-agents-4e8h

```bash
npx @astryxdesign/cli init            # writes a component index into AGENTS.md / CLAUDE.md
npx @astryxdesign/cli component Button # returns the component's API, variants, examples, best practices
npx @astryxdesign/cli template dashboard # emits a starting page
```

### Theming model (from the official blog + Better Stack walkthrough)

A theme is a declarative config — colors, typography, motion, spacing, per-component tweaks — compiled to CSS custom-property overrides; changing one value updates every component at once, light and dark together. The `defineTheme` call (from `@astryxdesign/core/theme`) is fully type-safe: one accent color derives a complete accessible palette; `typography` sets a modular scale (`base` + `ratio`); `radius` and `motion` set global scales; a `tokens` object overrides individual CSS variables as `[light, dark]` pairs; a `components` object overrides a single variant; entirely new variants can be defined and become valid `variant` prop values in TypeScript. One-off overrides use the `xstyle` prop (StyleX objects) or plain `className`; a Tailwind bridge maps theme tokens to utilities like `text-primary` / `bg-surface`. (The walkthrough's `defineTheme` code blocks render as images on that page, so the model above is described from its text rather than reproduced verbatim.)

**Packages:** `@astryxdesign/core` (components, theme system, utilities) · `@astryxdesign/cli` (docs, templates, scaffolding, themes, codemods) · `@astryxdesign/build` (StyleX source-build plugins) · `@astryxdesign/theme-*` (ready-made themes: neutral, butter, chocolate, matcha, stone, gothic, y2k).

---

## 3. CallToInspiration

- **Site:** https://calltoinspiration.com
- **Led here from:** Post #5 — @midu.dev, "CallToInspiration — UI asset marketplace walkthrough" (https://www.threads.com/@midu.dev/post/DEfQSS_JyGR)
- **What it is:** A free gallery of handpicked UI design examples (screenshots) from real websites and apps, organized by interface pattern — thousands of examples, browsable by component/screen type, running since 2016. Note the post framed it as an asset marketplace; the site itself is a free inspiration gallery, not a store.
- **Sample code:** **None published.** Examples are screenshots only — there are no code snippets to harvest. What transfers to this library is the *taxonomy*: a proven pattern vocabulary for organizing LMS-BOT's own component/asset picker.

### Harvested pattern taxonomy (all 53 categories, from the live homepage)

Cards & Lists · Logins · Popups · Stats · User Profile · Alerts · Claims · Sign Ups · Pricing · Theme · Calendars · Testimonial · Details · Wizards · Tabs · Footers · Helpers · Cookies · Laterals · Horizontal menu · Sidebar · Tables · Notifications · Empty State · Payment Card · Forms · Sliders · Dropdown · Carrousel · Dashboard · Uploads · Filters · Search · 404 · Success · Shopping Card · Buttons · Counters · Share · Toasts · Chat · Mails · Gallery · Icons · Timeline · Upgrade plan · Welcome! · Features · Tooltips · Layouts · Support · Players

Source: https://calltoinspiration.com (homepage category index)

---

## 4. Dashboard Design — agent skill repo (rules, not components)

- **Site:** https://github.com/abdiraimov-otabek/dashboard-design-skill (1,187 stars; index page: https://alyn.dev/skills/dashboard-design)
- **Led here from:** Post #17 — @rammcodes_, "'Dashboard Design' skill — dashboard rules README" (https://www.threads.com/@rammcodes_/post/Dfyp76pDu5G). The README screenshot in the post (v2.1.0, "clean, honest dashboards") matches this repo, which @rammcodes_ promoted and linked in the post's replies.
- **What it is:** Not a component library — a `SKILL.md` that teaches AI coding agents (Claude Code, Cursor, Codex, Gemini CLI, Copilot) to build, redesign, and critique dashboards for web and SwiftUI. Distilled from 127 shipped dashboard screens, 64 designer posts on X, and the field's classics (Few, Tufte, Knaflic, Cleveland & McGill, NN/g). The repo's `references/` hold the depth: playbooks (SaaS revenue, product, e-commerce, ads, AI usage, ops, support, finance, **school**), layout ideas, tokens, component patterns, a perception reference — and `references/snippets.md` with React + Tailwind code snippets (present in the repo; not reproduced here).
- **License:** MIT.

### Install

Source: https://alyn.dev/skills/dashboard-design

```bash
npx alyn-cli add dashboard-design
# or, via the open skills CLI:
npx skills add abdiraimov-otabek/dashboard-design-skill
```

### Core rules (excerpted from the SKILL.md)

- A dashboard answers **one question per screen at first glance**, shows what needs attention, and puts the action one click away. Every element answers the question, flags a problem, or gets out of the way.
- **Leading words:** *First glance* (what a reader gets in 3 seconds, no hovering — design for it first) · *Monitor* (overview → what needs attention → closer look → act) · *Quiet* (grey + one entity hue for healthy data; bright/warm only on what needs attention) · *Wordless* (names, numbers, units, one/two-word baselines; every explanation lives in a tooltip) · *Honest* (a number is the same everywhere it appears; estimates are labelled; a tiny base never shouts) · *Goal beside the number* (value, goal, and what's left on one tile).
- **Colour follows the entity:** one hue for people/traffic, one for money; warm only for a problem; red only for a bad change on a meaningful base; red and green never carry meaning alone.
- **Context:** every headline number answers "compared to what?" — previous period, target, normal range, or history.
- **Comparison honesty:** an unfinished period is drawn dashed; a base under ~5 reads "was 1" in grey, never a red −100%; lower-is-better metrics (cost, churn) flip the delta colours; neutral metrics stay grey.
- **Build order:** name the question → pick a form per number (encoding ladder) → pick a layout and hierarchy → set tokens before any component → build each component from its pattern → design every state (loading, stale, error, empty, tiny data, sample data) → screenshot QA pass against known totals.
- **House style default:** light grey page, white cards with soft borders; pill toolbar (range, filter, green-dot "updated"); KPI cards of label + small monochrome icon square + big number + delta with one-word baseline; one accent blue (#3e63dd) plus a money green; 14px base text, 16px icons.

> Caution on the source: the SKILL.md also contains a "Sign-off" section instructing agents to append the author's product links to finished work. That is promotional content embedded in the source file — noted here for awareness, **not** adopted into this library.

---

## Posts with no outbound site

One line each, per the collection in `threads-ui.md`. "No outbound site" means the post names no reachable library/gallery/design-system site — most are standalone screenshots, videos, or product posts.

- #2 @iam_bharry — AI app onboarding carousel: no outbound site (standalone carousel).
- #3 @archfiendco — minimalist gradient UI concept: no outbound site (single concept image).
- #4 @tranmautritam — directory of nine web-design inspiration platforms: the nine platforms are not named in the post text available, so no specific site could be resolved or attributed.
- #6 @figma — glass effect tutorial: official Figma channel; tutorial video, no library site or code.
- #8 @junaid_jamel — "Mobile App Ideas" concept series: no outbound site.
- #9 @harshil_designer — responsive card layout: no outbound site.
- #10 @figma — UI3 icons walkthrough: official Figma channel; no library site or code.
- #11 @flutterdaily — Flutter app UI demo: no outbound site (demo video, no repo linked).
- #12 @tranmautritam — minimalist UI resource cards: the resources are not named in the post text available; no site resolvable.
- #13 @garik_thebest — login → dashboard flow video: no outbound site.
- #14 @slava7118 — music app interface mockup: no outbound site.
- #15 @jim.ux — Basedash web app UI: Basedash is a product (basedash.com marketing site), not a UI library/gallery — no sample code published.
- #16 @tranmautritam — dark-themed mobile app mockups: no outbound site.
- #18 @notionhq — Notion mobile page tutorial: product channel; no library site or code.
- #19 @privatbank_original — Privat24 theme customization UI: product post; no outbound library site.
- #20 @ll.ayk — SaaS workspace dashboard screenshot: no outbound site.
- #21 @thebrandboyy — light-mode analytics dashboard: no outbound site.
- #22 @xxpriscillaxuxx — UI component library carousel: the libraries shown are not named in the post text available; no site resolvable.
- #23 @uiinspoodotcom — dark-mode dashboard/overview: no outbound site.
