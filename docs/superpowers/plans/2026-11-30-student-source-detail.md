# Student Source Detail Implementation Plan

> **For agentic workers:** Use superpowers:subagent-driven-development for the already assigned implementation and independent validation.

**Goal:** Let a student open the exact collected original from a normal notebook search result without a paid call.

**Architecture:** A shared strict DTO feeds a new authenticated gateway handler and inline source-detail view. Reuse the existing notebook/original repositories and deterministic date parser.

**Tech Stack:** TypeScript, Zod, Cloudflare gateway bindings, node:test and local Chromium fixture.

**Spec:** ../specs/2026-11-30-student-source-detail-design.md

## Global constraints

- Work under inherited CA01 ownership; decision 372 is allocated by the coordinator.
- No deployment, real student login, paid call, new resource, or connection/recording edits.
- Strict owner and exact source-set/original pins; no title-only evidence or automatic calendar changes.

## Review focus

Account or grant withdrawal after audit must disclose no body; selected historical pins must remain usable; long/HTML-looking originals must render as text; ambiguous dates must stay uncertain; cancelled or stale requests must not restore private content.

## Tasks

- [x] Define the request/response in packages/contracts/src/student-source-detail.ts before implementation.
- [ ] API agent: add RED tests for actual authorization, exact selected pins and audit-time withdrawal; implement workers/gateway/src/student-source-detail.ts using existing repositories and parser; run focused tests.
- [ ] UI agent: add RED tests for title click, full-body text, close/reopen and late response; implement apps/web/src/memory/source-detail.ts and connect course-search.ts; run focused tests.
- [ ] Independent verifier: exercise real connect-issued session, synthetic authenticated collection, notebook selection, lexical search and detail through gateway and local browser; retain the collection seam limitation.
- [ ] Root: register one gateway route, review combined changes, run actual affected CI/typecheck/build/policy, record decision and deployment acceptance instructions, open PR and merge only after exact-head ci/policy success.
