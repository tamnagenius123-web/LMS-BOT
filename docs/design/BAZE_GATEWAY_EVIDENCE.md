---
type: Evidence
title: "BAZE gateway — measured evidence (2026-11-29)"
description: "Measured console and documentation evidence for the SSU BAZE gateway, taken 2026-11-29: the new connector key, credits and quota, and the pricing facts behind BK05 and BK06."
tags: [baze, evidence]
x-lms-profile: "1"
x-lms-id: lms.design.baze-gateway-evidence
x-lms-status: draft
---
# BAZE gateway — measured evidence (console + docs, 2026-11-29)

Evidence for BK05 (versioned SSU account pricing profile) and BK06
(BAZE admission), measured on 2026-11-29 against the gateway console
(`ssu.factchat.bot`) and the developer documentation
(`docs.mindlogic.ai/docs/ssu/api-gateway/reference/pricing`).
The connector is `custom.ssu-gateway`; the API base is
`https://factchat-cloud.mindlogic.ai/v1/gateway`.

## New API key and connector re-verification

- A new API key named **"LMS-BOT connector"** was created on 2026-11-29
  (no expiry; console detail page `/dashboard/developers/18645`) and
  stored through the secure capture page, replacing the previous
  connector credential — which the owner had personally revoked on
  2026-11-04, so the stored key's 401 "revoked" response was expected,
  not an incident.
- Re-verified live on 2026-11-29 (21:28 KST): the credits call returned
  monthly quota **3,000** / used **1,454.30** / remaining **1,545.7**,
  renewal 2026-12-01. Purchased credits 2,000 are fully used
  (remaining 0). Usage attributed to the new key at check time: 0 calls.

## Product-use permission

- No prohibition on product embedding was found in the console or the
  documentation. The console explicitly frames the gateway as connecting
  the API to "외부 프로그램이나 웹사이트" (external programs or websites).
- Caveats recorded on the same surfaces: unlimited models (SAIT 등) and
  Super Agent are not available through the gateway; keys are org-scoped;
  credits are deducted from the account that created the API key
  ("API 호출 시 크레딧은 API 키를 생성한 계정에서 차감됩니다").

## Pricing (documentation-measured)

- Credits are deducted from the provider's **USD list price converted to
  KRW at a daily-updated exchange rate**. The per-call cost comes from the
  model card pricing (`GET /v1/gateway/models/`), is deducted to 4 decimal
  places, and there is **no minimum charge**; free models deduct 0.
- The billing block carries `cost_usd`, `exchange_rate`,
  `credit_conversion_rate`, `payment_fee_rate`, and `deducted_credit`.
- **Superseded formula**: the workshop-era formula (5 credits base +
  USD×1000 per 1M tokens) does NOT match the current documentation and is
  superseded by this evidence. It must not be hardcoded anywhere; BK05
  needs the versioned account pricing profile built from model-card
  pricing instead.

## Rate limit

- **120 requests / 60 s per member**, confirmed in the developer docs.

## Implication for BK06

BK06's `blocked_source` blank (product-use permission + SSU pricing
profile) is largely answered by this evidence: product use is not
prohibited on the measured surfaces, and the pricing mechanism is now
pinned to documentation rather than the workshop formula. This PR does
**not** change any units.json state — the state change belongs to the
next roadmap sync pass. What remains open for BK05 is the profile build
itself (model-card sampling into a versioned profile), not the pricing
mechanism.
