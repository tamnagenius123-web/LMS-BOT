# DP04.37 — Two-student tenant sweep over every /api/student route

- Unit: DP04.37 (board revision 275). Scope source of truth: the card in `docs/design/demo-snippets/roadmap/units.json`.
- Base: main 98789c57. Every claim below is proven by the test named in its row, run through the real gateway handler
  (`workers/gateway/src/index.ts`) over the student collection fixture (`tests/student-collection-fixture.ts`):
  synthetic school, in-memory stores, no live school, Google or model calls.
- Checks:
  1. **Cross-student ids.** Student B, signed in, sends each of A's ids (taken from A's own responses) to every read and
     write that takes one, and gets the same answer as for an id that does not exist; A's data is unchanged.
  2. **No session.** 401 (or the documented pre-login answer) and no store change.
  3. **Cross-origin.** A signed-in student's state-changing request with a foreign `Origin`, or with no `Origin`, is
     refused (403) and changes no store. A browser sets `Origin` itself, so a same-origin `Origin` on a cross-site fetch
     is not a request a page can make and is not tested.
  4. **No-store.** Every answer of a personal route carries `Cache-Control: no-store`: signed in, without a session and
     from a foreign origin, refusals and failures included.
- "No store change" is a snapshot of every object (key and etag) in the fixture bucket and every row of every authority
  database (runtime, identity and secret), taken before and after the request.
- Tests: `G` = `tests/dp04-37-tenant-sweep-gates.test.ts` (checks 2–4, slice 1); `I` = `tests/dp04-37-tenant-sweep-ids.test.ts`
  (check 1, slice 2); `M` = `tests/dp04-37-tenant-sweep-ids-more.test.ts` (check 1 for feedback events, the calendar cursor and the handoff
  cookie, slice 3b, nine synthetic courses); `W` = `tests/dp04-37-tenant-sweep-google.test.ts` (check 1 for the Google-backed ids, slice 3a, over the
  GW06 fixture's fake Google). `D` = `tests/dp04-37-tenant-sweep-drafts.test.ts` (assignment drafts over the source-detail fixture, the model a fake
  RPC) and `Y` = `tests/dp04-37-tenant-sweep-memory.test.ts` (memory decisions over a real MemoryBroker), slice 3c.
  `L` = `tests/dp04-37-tenant-sweep-lectures.test.ts` (lectures fixture with B as another enrolled tenant) and `R` =
  `tests/dp04-37-tenant-sweep-retrieval.test.ts` (protected notebook fixture, real UserKnowledgeMemory), slice 3d.
  `S` = `tests/dp04-37-tenant-sweep-research.test.ts` (a synthetic RESEARCH_SOURCES binding over a real
  ResearchSourceStore, fake paper-search ports), slice 3e; slice 3e also added the frame-image case to `L` and the
  inbox cursor guard to `M`.
  In `I`, `M`, `W`, `D`, `Y`, `L`, `R` and `S`, B's answer to A's id is compared with B's answer to an id of the same shape that does not
  exist (status and body), every pair answered a real refusal (403, 404 or 409, never a 400 for a malformed request), A's
  own reads of the same ids succeed, and A's data reads the same afterwards.
- *pending* in column 1 means the fixture cannot reach that id yet, with the reason in "Not yet exercisable" below.

## Inventory

Legend: ✅ proven by the test; *pending* not yet tested; — not applicable (the route takes no id, or is a read).
"Ids" are parameters that name a student's stored data.

| Route | Method · operation | Ids | 1 ids | 2 no session | 3 cross-origin | 4 no-store |
|---|---|---|---|---|---|---|
| ai-key | GET status | — | — | ✅ 401 G | — (read) | ✅ G |
| ai-key | POST connect | — | — | ✅ 401 G | ✅ G | ✅ G |
| ai-key/disconnect | POST | — | — | ✅ 401 G | ✅ G | ✅ G |
| usage | GET | — | — | ✅ 401 G | — | ✅ G |
| runs | GET | — | — | ✅ 401 G | — | ✅ G |
| tasks | GET | — | — | ✅ 401 G | — | ✅ G |
| overview | GET | — | — | ✅ 401 G | — | ✅ G |
| connection | GET | — | — | ✅ 200 unconnected (pre-login) G | — | ✅ G |
| connect | POST | — | — | ✅ 200 (login form, pre-login) G | ✅ G | ✅ G |
| disconnect | POST | — | — | ✅ 401 G | ✅ G | ✅ G |
| collect | POST | — | — | ✅ 401 G | ✅ G | ✅ G |
| login-handoff | POST open · GET status | handoff cookie | ✅ A's handoff cookie with B's session M | ✅ 200 (pre-login) G | ✅ G | ✅ G |
| login-handoff/resume · /cancel | POST | handoff cookie | ✅ cancel with A's handoff cookie M | ✅ 404 no handoff G | ✅ G | ✅ G |
| sign-out | POST | — | — | ✅ 200 signed out (idempotent) G | ✅ G | ✅ G |
| feedback | POST status · list · preference · exposure · reset · delete · rate | eventId, runId | ✅ rate (runId) I; delete (eventId), summary (exposureId), reset (binding) M | ✅ 401 G | ✅ G | ✅ G |
| recordings | POST upload | — | — | ✅ 401 G | ✅ G | ✅ G |
| recordings/status | GET | — | — | ✅ 401 G | — | ✅ G |
| recordings/transcribe | POST | recording pin | ✅ I | ✅ 401 G | ✅ G | ✅ G |
| recordings/alignment | GET | recording, cursor | ✅ recording I | ✅ 401 G | — | ✅ G |
| recordings/attribute | POST | recording pin | ✅ I | ✅ 401 G | ✅ G | ✅ G |
| lecture-notice-comparison | POST | transcript pin, cursor | ✅ transcript pin in A's tenant (refused before any read) L | ✅ 401 G | ✅ G | ✅ G |
| lectures | GET list · frame | courseId, cursor, frame/transcript | ✅ sealed cursor, transcript id and revision, a real frame image L | ✅ 401 G | — | ✅ G |
| assignment-drafts | POST generate · /read · /confirm · /refine | assignment pin, draftHash, draft pin | ✅ assignment pin, draft hash and pin, on generate, read, confirm, refine D | ✅ 401 G | ✅ G | ✅ G |
| agent/proposals | POST | sourceId (note or notice pin) | ✅ note and notice I | ✅ 401 G | ✅ G | ✅ G |
| course-notes | POST list · read · create · save | noteId, context, cursor | ✅ read, save, context I | ✅ 401 G | ✅ G | ✅ G |
| research-sources | POST | notebookId | ✅ notebook id, shared tenant and another tenant S | ✅ 401 G | ✅ G | ✅ G |
| course-search | POST search · prepare | notebookId, sourceSetRevisionId | ✅ notebook id and revision, search and prepare, shared tenant and another tenant R | ✅ 401 G | ✅ G | ✅ G |
| notebooks | POST list-notebooks · list-sources · read · select | notebookId, sources, cursor | ✅ read, select, sources I | ✅ 401 G | ✅ G | ✅ G |
| source-detail | POST | notebookId, source pin | ✅ I | ✅ 401 G | ✅ G | ✅ G |
| study-drafts | POST list · confirm | draft pin, cursor | ✅ confirm I | ✅ 401 G | ✅ G | ✅ G |
| study-deck | POST | draft pin | ✅ I | ✅ 401 G | ✅ G | ✅ G |
| course-notices | POST list · read | courseKey, notice pin, cursor | ✅ read, cursor I | ✅ 401 G | ✅ G | ✅ G |
| inbox | POST | cursors | ✅ cursor guard (a foreign scope gets one 409) M; no real second page exists to aim | ✅ 401 G | ✅ G | ✅ G |
| calendar | POST list | cursors | ✅ second-page cursor M | ✅ 401 G | ✅ G | ✅ G |
| memory/decisions | POST keep · not-now · dont-remember · edit-and-keep · delete | operationId, artifact pin | ✅ operation and entry ids on every decision, B in the shared tenant and in another tenant Y | ✅ 401 G | ✅ G | ✅ G (fixed in slice 1) |
| workspace-proof | GET | — | — | ✅ 401 G | — | ✅ G |
| workspace/connect | GET (navigation) | — | — | ✅ 303 sign_in_required G | ✅ 403/303, no store change G | ✅ G |
| workspace/oauth/callback | GET (navigation from Google) | state, code | ✅ A's pending state W | ✅ 303 sign_in_required G | ✅ 403/303, no store change G | ✅ G |
| workspace/disconnect | POST | — | — | ✅ 401 G | ✅ G | ✅ G |
| workspace/proof/gmail-read · professor-draft · drive-upload · calendar-event | POST | threadId, revisionId, eventKey | ✅ cited message, recording revision, event key W | ✅ 401 G | ✅ G | ✅ G |
| workspace/pick/threads · folders · recordings | GET; POST folders | — | — | ✅ 401 G | ✅ G (POST) | ✅ G |

## Not yet exercisable (check 1)

| Ids | Why the collection fixture cannot reach them yet |
|---|---|
| inbox cursors | a page holds 16 items and the synthetic school has one notice per course (at most nine courses), so no real cursor exists to aim. The guard itself is tested through the route (M): the cursor's scope hashes its owner, connection, receipt and round (`student-inbox.ts`, `decodeCursor` and `cursorScope`), and any foreign scope gets the same 409 |

## Findings

| # | Route | Finding | Check | Status |
|---|---|---|---|---|
| T1 | memory/decisions (`handleMemoryProposal`, memory-broker.ts) | Every refusal and failure (400, 401, 403, 409, 503) carried no `Cache-Control`; only the success set `private, no-store`. Red: 15 cases in G. | 4 | Fixed in slice 1: one private-response helper for every answer of the handler |
| T2 | gateway fallthrough (index.ts `not_found`) | A wrong method on a student path (e.g. GET `/api/student/feedback`) gets a 404 without `Cache-Control`. It carries no student data. | 4 | Recorded; index.ts is a hot file |
| T3 | study-drafts list · confirm, study-deck | Lookups are keyed by tenant only (`listHeadRefsPage(tenantId, "study-page/")`, `readHead(tenantId, …)`). Safe because an app tenant is exactly one student; see "One student per app tenant" below. The routes refuse non-app tenants (`isAppTenant`). | 1 | Proven, no change (slice 3a) |
| T4 | recordings/alignment, study-drafts, calendar, notebooks | Cursors are raw store cursors (bounded by an owner or tenant prefix), not sealed like the lectures cursor; the calendar cursor even names the tenant. Another student's cursor only moves the start of the caller's own listing: B with A's calendar cursor gets the same answer as with a forged one (M), never A's events. | 1 | Proven safe (slice 3b); sealing recorded as hardening, not a leak |
| T5 | ai-key connect, sign-out, lecture-notice-comparison, lectures, recordings/alignment, workspace proofs, slides-export | A malformed body or query is answered 400 before the session is read; a well-formed one without a session is 401. Nothing is read or stored either way. | 2 | Recorded (ordering only) |

## One student per app tenant

The tenant-only lookups (T3) are a cross-student path only if two students can share an app tenant. They cannot:

- Only `issueSession` (`workers/gateway/src/student-connection.ts:143`) mints a session; it is called only from
  `handleStudentConnect` (`:221`), which `login-handoff/resume` also reaches.
- `handleStudentConnect` takes the tenant from the existing session, or mints a fresh `app:<uuid>` with `userId = tenantId`
  (`:183-184`). An app session therefore always has `userId === tenantId`, by induction from the only minting path.
- A second login id on an existing app session is refused with `identity_mapping_required` (409, `:186-189`), so one app
  tenant never holds two school accounts.
- The shared legacy tenant (`ssu`) can hold several users, but study-drafts and study-deck refuse it (`isAppTenant`).
- Open owner decision (cited, not changed here): DP04.38 found that a connect without a cookie mints a new app tenant every
  time, so one person can end up holding several tenants (one per fresh connect). That keeps "one student per app tenant"
  true, which is what these lookups rely on; whether one person should map to one tenant is an application-identity
  decision left with the owner.
- Proven in practice by `I` (B, a different app tenant, gets the missing-id answer for A's draft pin) and by the existing
  BE05 Scenario G (`tests/be05-scenario-fgh.test.ts`: two connects give two tenants).
