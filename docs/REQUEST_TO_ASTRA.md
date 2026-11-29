# Production Request — LMS-BOT Work Foundation

You are Astra Pro, the design authority for this project. The owner (Minsung) has assigned: Muse organizes the spec; **you own the design**. This request asks you to produce the full work foundation — SpecKit setup, architecture design, multi-agent production plan, and CI procedure — as files.

## Product in one paragraph

LMS-BOT is a Soongsil University (only) LMS agent service, built for a university vibe-coding competition. It logs into the Soongsil LMS (Canvas/LearningX) and the u-Saint portal on the student's behalf using vault-stored credentials, syncs the timetable from u-Saint, collects new announcements/assignments with parallel workers (session-cookie + API first, browser fallback), extracts and transcribes lecture videos, screenshots key playback segments for low-fatigue review, summarizes announcements into an in-service calendar (including class cancellations and announcements made only inside videos), transcribes offline lecture recordings and maps them 1:1 to course materials, and generates study pages. It productizes a workflow the owner has already run manually for two months; the measured rules from that workflow are the behavioral source of truth.

## Read these first (local files, in this order)

1. `SPEC_DRAFT_v2.md` — the compiled spec. §1 is the owner's own requirements (Said); later corrections win. §6/§6-1 are confirmed decisions and provider/subscription verdicts. §8 is the development/verification method.
2. `CONTEXT_MAP.md` — every source with its role. Read sources it points to when a detail matters; do not treat any summary (including this request) as a substitute for a source.
3. `reference/WORKROOM_CI_PROCEDURE.md` — the Workroom CI simplification being transplanted (originals in `reference/workroom-ci/`).
4. `design/plugin-and-routing.md` — a reference draft only (plugin decomposition, routing table, Jev analysis). It is input, not the design.
5. `research/subscription-auth.md` — subscription-auth verdicts with policy sources.
6. Repo `tamnagenius123-web/LMS-BOT` (public): `AGENTS.md` is the work manual already in force (pstack checklist, CI merge gate, RSI loop for principle changes); `decisions.tsv` is the decision ledger.

## Confirmed decisions (do not relitigate)

- Scope: Soongsil University only. No multi-school abstraction.
- Execution: server-side, per-user isolated environments.
- Knowledge store: Markdown vault + SQLite index.
- Attendance: status check + reminders + direct online attendance execution are all in scope, but attendance must NOT be a headline/front-facing feature.
- Submissions: the agent drafts; the user submits. No submission proxying.
- Providers: OpenAI API / Anthropic API / OpenRouter keys are the primary path. Anthropic subscription relay is policy-prohibited (see research). OpenAI "Sign in with ChatGPT" is optional-later, open-source registration path only.
- Reasoning effort: low / medium / high only, dynamically routed by task type (daily chat = low, study-page production = high).
- Merge gate: deterministic CI only (`ci` + `policy` green). **No Tier system.** No inter-agent PASS as a merge condition.
- Deployment: GitHub → Cloudflare. The site is split via MCP into multiple Cloudflare Workers.
- AGENTS.md changes only through the RSI loop and only for true first principles.
- Stack direction from the owner: LangGraph execution core + LangChain abstraction; knowledge as an Obsidian-like network graph; plugin-extensible harness in the spirit of the DeepSeek harness; Google's Harness^2 (google-research/harness2) as a harness reference — its eight editable components (system prompt, guardrails, memory, tool guidance, subagents, skills, scripts, plugins) and its two recursion loops.

## Deliverables (write as files under `astra-design/`)

1. **DESIGN.md** — the architecture: plugin harness (plugin contract, registry/discovery, core artifact schemas, scheduler mediation), provider abstraction (one interface over OpenAI/Anthropic/OpenRouter, vault key handling, fallback rules that never silently escalate tier), dynamic routing (deterministic rules first; a Jev-style decision interface — state + choice question → choice + rationale — for untyped inputs; the routing table), session/credential architecture for SSU login (unified-login path, smartID takeover interrupt, session-cookie-first collection, Canvas API), MCP-based split into Cloudflare Workers (which worker owns what, how they call each other), GitHub→Cloudflare deployment flow, and the vault+SQLite knowledge graph.
2. **SPECKIT_PLAN.md** — how SpecKit is set up in this repo: constitution derived from AGENTS.md principles, the `.specify/` layout, and how SPEC_DRAFT_v2's F1–F5 become per-feature spec directories (spec.md / plan.md / tasks.md flow), including which existing files seed each feature spec.
3. **PRODUCTION_PLAN.md** — the multi-agent build plan: verifiable work units (≤ ~400 changed lines each), their dependency order, suggested lane split across agents, and the pstack checklist evidence each unit must produce (architect types first, red→green, prove-it-works readback, blast-radius + decisions.tsv row).
4. **CI_PLAN.md** — the concrete CI procedure for this stack: the `ci` and `policy` workflows (policy = structural checks only: blast-radius section, decisions.tsv row; no tier computation), test:affected selection approach for this codebase, main-branch protection (per-SHA concurrency, main-green check), and what "green" honestly means per label (ALL / SELECTED / SMOKE).

## Rules for your output

- Separate what the owner decided (Said), what the context implies (Implied), and what you are inferring (Inferred). Label inferences; state what would disconfirm each important one.
- Where the reference draft and your judgment disagree, say so and why — do not silently inherit it.
- Keep the open items from spec §6-2 visible: decide them if the evidence suffices, otherwise list them as owner questions with your recommendation.
- Do not design a Tier system, a multi-school adapter layer, or a subscription-relay path. They were considered and rejected.
- Write in English. Be concrete: names, interfaces, file paths, and orderings over generalities.
