---
type: Evidence
title: "BAZE gateway — BK11 live settlement measurements (2026-12-13)"
description: "Live chat-completions measurements on the owner's SSU BAZE key: the real response shape, the credit settlement rule, the masking charge and max_tokens behavior per pinned model."
tags: [baze, evidence, bk11]
x-lms-profile: "1"
x-lms-id: lms.design.baze-bk11-live-evidence
x-lms-status: draft
---
# BAZE gateway — BK11 live settlement measurements (2026-12-13)

Owner-approved paid calls (BK11 lane), taken 2026-12-13 13:28–13:31Z
against `https://factchat-cloud.mindlogic.ai/v1/gateway` with the owner's
key injected by the session proxy (no key value appears here). Every call
sent `reasoning_effort: "high"`. The credit delta is the change in
`GET /credits/` `monthly_allocated.used` read just before and 5 s after
the call.

| # | model | request cap | prompt | completion (reasoning) | finish | card USD | credit delta |
|---|---|---|---|---|---|---|---|
| 1 | deepseek-v4.1-flash | max_tokens 3000 | 55 | 573 (89) | stop | 0.0007041 | 5.7041 |
| 2 | glm-5.3-flash | max_tokens 40 | 26 | 536 (40) | stop | 0.0002719 | 5.2719 |
| 3 | glm-5.3-flash | max_completion_tokens 40 | 26 | 562 (561) | stop | 0.0002849 | 5.2849 |
| 4 | deepseek-v4.1-flash | max_tokens 40 | 42 | 40 (40) | length, empty content | 0.0000606 | 5.0606 |

Card prices (`GET /models/{id}/`, USD per 1M tokens): deepseek-v4.1-flash
0.3 in / 1.2 out (max_output_tokens 384000); glm-5.3-flash 0.15 in /
0.5 out (max_output_tokens 131072).

## Findings

- **No billing block.** The response top-level keys are `id, choices,
  created, model, object, metadata, moderation, service_tier,
  system_fingerprint, usage`. The pricing page
  (`docs.mindlogic.ai/docs/ssu/api-gateway/reference/pricing`) states that
  only accounts with a registered credit unit price receive a `billing`
  block; this account has none.
- **Settlement rule.** All four deltas equal
  `round4(1000 × card USD) + 5` exactly, with card USD =
  `prompt_tokens × input + completion_tokens × output`. So one credit is
  US$0.001 on this account, and reasoning tokens bill as completion
  tokens (`completion_tokens` already includes `reasoning_tokens`).
- **Masking charge.** `GET /usage/` lists a row `mindlogic-masking` with
  `masking_count` equal to the call count and 5.0 credits per call. It is
  independent of tokens and dominates the cost of short calls. The
  pricing page does not mention it; the masking reference page was not
  reachable (404 on the linked paths), so whether it is set per key or per
  request is **not established**. It was left enabled: it may be the
  gateway's personal-data masking, which matters for student data.
- **max_tokens.** deepseek-v4.1-flash honors `max_tokens` as a cap on
  completion tokens including reasoning (call 4 stopped at 40 with empty
  content and was still charged). glm-5.3-flash ignored both `max_tokens`
  and `max_completion_tokens` (calls 2–3), so its admission bound must use
  the card `max_output_tokens`.
- **Budget arithmetic.** At ~5 credits per call the monthly allocation of
  10,000 credits admits roughly 1,900–2,000 calls.

## Not measured

The error responses for exhausted credits, a revoked key and the
120 req / 60 s limit were not provoked. The adapter maps 401 to
`reauth_required` and 402 / 429 to `budget_wait`, all settled at zero.

## Acceptance on a student's own key (2026-12-13 13:52Z)

Owner scope change (2026-12-13): every student uses their own key, so
acceptance runs the student path. `LMS_BOT_LIVE_PAID=1
NODE_USE_ENV_PROXY=1 node --import tsx tests/live-baze-check.ts` makes one
paid call; the proxy supplies the key and the "typed" value is the
placeholder `proxy-injected`:

1. `UserSecretAuthority.studentAiKeyConnect`: a free `/credits/` probe,
   then the vault envelope and generation route `student-ssu-baze`. View:
   `connected`, credits remaining 9953.44 / quota 12000, renews 2027-01-01.
2. `generateStudentProposal` (summary-notes, caller budget 900 tokens),
   with no operator policy registered: deepseek-v4.1-flash, prompt 123,
   completion 309 (**reasoning 105**, text 203), `max_tokens` sent
   900 + 4096. Receipt settled at **5.4077 credits** on connection
   `student-ssu-baze`, admission bound US$0.011161. The 4-place `/credits/`
   delta was **5.4077: exact match**.
3. View afterwards: `connected`, remaining 9948.03.

Reasoning share on this realistic summary prompt: 105 of 309 completion
tokens (34%). Combined with the earlier probes (89/573, 102/112, 26/29),
reasoning stayed under about 110 tokens except when it was truncated. The
4096-token headroom is therefore generous, and it costs only admission
bound, never actual spend.

Lane total so far: 7 paid calls.
