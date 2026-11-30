---
type: Contract
title: "Work contract — LMS-BOT UI design (to Claude)"
description: "The owner's work contract commissioning the LMS-BOT web UI design: read-first pointers into the design library and baseline, and full design judgment delegated within stated boundaries."
tags: [ui, contract]
x-lms-profile: "1"
x-lms-id: lms.design.claude-ui-contract
x-lms-status: draft
x-lms-relations:
  - {kind: cites, target: lms.design.core}
  - {kind: cites, target: lms.design.production-plan}
---
# Work Contract — LMS-BOT UI Design (To: Claude)

From: the owner (drafted and relayed by Muse). This document is a metaprompt: it does not summarize the source materials for you. Read the files at the pointers below and design on top of them.

## 1. The commission

Design the web UI for **LMS-BOT**, a Soongsil University LMS proxy service built as a vibe-coding competition demo: it collects course announcements, lecture videos with transcripts and key-segment screenshots, deadlines and cancellations into one calendar, and generates study pages. Backend and architecture belong to GPT-6 Pro; optimization of the existing workflow logic and live browsing tests belong to grok. **UI design is yours.**

The owner is explicit about one thing: **exercise your design judgment to the fullest.** Within the boundaries in §5, the visual direction is your call — composition, density, color, typography, motion. Do not produce a safe average of the references. Decide what this service should feel like, and make the references serve that decision.

## 2. Read first (pointers, in order)

Repository: https://github.com/tamnagenius123-web/LMS-BOT (main)

1. `ui-library/awesome-design-md/` — a vendored copy of **VoltAgent/awesome-design-md** (MIT; also at https://github.com/VoltAgent/awesome-design-md): 84 brand DESIGN.md files, each a structured design-language spec — colors, typography scales, corner radii, spacing, component rules — analyzed from real products (Linear-style tools, Airbnb, Apple, Notion-class products, and more). **Study the token discipline in these files and reason from the cases**: which brands' density, hierarchy, and state communication fit a status-heavy student dashboard, and which would be wrong here (this is not a marketing page and not a casino-dark entertainment UI). Your deliverables must show this reasoning, not just the result.
2. `ui-library/` — the project's own reference library: design tokens (`css/tokens.css`), base and component CSS, six React components, the dots seed, restored sample screens (login-takeover, study-unit) with screenshots, and source notes. This is your material base — build from these assets and name the ones you use.
3. `docs/design/ui-research/` — UI references collected from Threads and Instagram, plus real code harvested from linked library sites (token CSS, component sources). Use it to fill gaps the library does not cover.
4. `docs/design/DESIGN.md` — the architecture baseline, for the parts the front end faces: run states surfaced to the user (waiting, awaiting-auth, failed, resumed), the single action gateway, and the per-course collection contract (collected / awaiting-auth / failed). Screen state design follows these contracts.
5. `docs/design/PRODUCTION_PLAN.md` §1.2 — the demo path. Design the screens in the order the demo actually flows.
6. `docs/spec/SPEC_DRAFT_v2.md` — the feature requirements (F2 collection, F4 notices/calendar, F5 study pages) and the confirmed decisions.

## 3. Design assets

Where the design needs imagery — empty-state illustrations, onboarding art, textures, spot illustrations, icon-style assets — **generate them with the image model on the OpenAI API** (the owner will arrange API access; the test setup already runs on his OpenAI key with the Terra tier for text). Record the prompt next to every generated asset and commit the assets with the design files. Never write any API key into a file, a commit, or this deliverable. If a screen works better with pure CSS/SVG than with a generated image, say so and do that instead — generated imagery is a tool, not a quota.

## 4. Deliverables

1. **A design rationale, short**: what composition fits this service and why — argued from the awesome-design-md cases (name the brands/files you borrowed from and the ones you rejected, with reasons) and from what the product actually is: a student checking, in seconds, what changed in their courses today.
2. **Final design tokens** — starting from `ui-library/css/tokens.css` and the token discipline of the DESIGN.md files you studied. Every changed or added value carries a one-line reason.
3. **Screen designs** — at minimum:
   - Home / dashboard: per-course collection status (success, awaiting-auth, failed visible at a glance), today's summary
   - Calendar: announcement summaries, assignment deadlines, **cancellations shown distinctly**, items sourced from in-video announcements distinguishable from LMS posts
   - Course detail: announcement list; lecture videos with transcript highlights and key-segment screenshots
   - Study page view: note-style unit list with reading progress — respect the existing study-archive standard (readability first, generous spacing and line height)
   - Connection / settings: LMS account connection state, provider key state — never design a screen that exposes credential values
   For each screen: layout, **which library assets (file names) compose it**, and every state variant (loading, empty, error, awaiting-auth).
4. **Code for the core screens** — at least 2–3 screens as working HTML/CSS or React snippets, composed from the library assets and your final tokens. The owner's standing rule: the final form is code, not pictures or prose alone.
5. **Demo flow map** — one view of how the screens connect along the demo path.

## 5. Boundaries and invariants

- **Attendance is not a headline feature** (confirmed decision, SPEC §6). It appears, if at all, as a quiet item in settings or detail views.
- If your design conflicts with the state contracts in DESIGN.md, do not resolve it unilaterally — return the conflict, marked, with your recommendation.
- Do not redesign the backend, the routing, or the collection logic. If something there seems needed for the UI to work, list it as a separate proposal.
- Demo posture: this is a competition demo. Full accessibility audits and exhaustive browser matrices are out of scope — note them as such rather than designing for them.
- Visual detail inside the token system — spacing, emphasis color variants, card density, motion — is your free zone. That freedom is the point of this contract; use it, and leave a one-line reason for each significant choice.

## 6. How to answer

- Keep **Said** (what the sources say) / **Implied** (what they entail) / **Inferred** (your estimate) apart. Every inference carries the condition that would overturn it.
- Leave blanks blank. Do not fill gaps with plausible inventions.
- Deliver as a repository PR or as work files returned to Muse, who reviews and lands them. Done means: every demo-path screen is traceable to named library assets, no state variant is missing, the token file is final, and the rationale in deliverable 1 could be defended against the awesome-design-md cases it cites.
