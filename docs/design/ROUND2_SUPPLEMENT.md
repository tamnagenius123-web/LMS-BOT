---
type: Supplement
title: "ROUND2_SUPPLEMENT — Astra Pro 라운드2 랜딩 보충 노트"
description: "Landing supplement for the Round 2 originals: the paid counter's canonical home in the vault, the units.json source path, and the BA07 split-as-replacement; where it conflicts with an original, this note wins."
tags: [supplement, round-2]
x-lms-profile: "1"
x-lms-id: lms.design.round2-supplement
x-lms-status: draft
x-lms-relations:
  - {kind: cites, target: lms.design.byok-decider-memo}
  - {kind: cites, target: lms.design.prime-foundry-feedback}
  - {kind: cites, target: lms.design.lean-inori-sparse-memory}
  - {kind: cites, target: lms.design.round2-response}
---
# ROUND2_SUPPLEMENT — Astra Pro 라운드2 랜딩 보충 노트

**일자:** 2026-11-29 (KST). **대상 원본 (불변 보존):** `LMS_BOT_DELTA_BYOK_DECIDER_MEMO.md` (DELTA), `LMS_BOT_PRIME_FOUNDRY_FEEDBACK_RESEARCH.md` (PRIME), `LMS_BOT_LEAN_INORI_SPARSE_MEMORY_RESEARCH.md` (LEAN), `ASTRA_ROUND2_CONSOLIDATED_RESPONSE.md` (요약 전사본 — 메모 파일이 정본이며 전사본이 다르면 메모가 이긴다).
**감사:** ROUND2_AUDIT (BLOCKER 3 · FIX 10 · NOTE 6). 원본은 고치지 않는다. 이 노트와 원본이 충돌하면 **이 노트가 이긴다.**
**기준선:** 원본의 검사 핀은 `82f3f4b9`다. 현행 main은 `ab105a5e`이며, 아래 정정은 전부 현행 코드·원장 실측 기준이다.

## 0. 유료 카운터 정본 위치 — vault (BLOCKER B-1)
현행 정본은 **`packages/vault/src/paid-counter.ts`의 `SqlitePaidCounter`** 다. ADDENDA_SUPPLEMENT §4와 decisions.tsv 2026-11-29 20:07 KST 행의 "packages/providers" 표기는 그 시점 코드 기준이었으나 이후 코드가 vault로 이동해 낡았다. DELTA §6의 readback 신고가 현행 코드와 일치한다. BK04는 vault의 기존 카운터를 확장한다. **두 번째 카운터를 만들지 않는다.** (대기 중이던 RAG 랜딩 PR #62의 원장 행이 providers로 표기한 부분도 이 노트가 덮는다.)

## 1. units.json 정본 경로와 등록 방식 (BLOCKER B-2)
로드맵 정본은 루트가 아니라 **`docs/design/demo-snippets/roadmap/units.json`** 이며, 이 랜딩으로 revision 6 · 118단위가 된다 (RAG 가지 revision 5가 먼저 머지돼 원장 수술로 재기반했다). DELTA §6의 "root roadmap/units.json 404"는 경로 차이에서 온 낡은 관찰이다. 신규 단위는 기존 파일의 확장으로 등록했고, 완료된 단위 이력은 초기화하지 않았다.

## 2. BA07 분할은 교체다 (BLOCKER B-3)
기존 BA07(unclaimed) 항목을 BA07.1·BA07.2로 교체했다. 기존 전임자 참조 3건(BA08·MY05.2·VX05)은 전부 BA07.2로 재지정했다. BA07이라는 ID의 단위는 더 이상 존재하지 않으므로, 문서·코드에서 BA07을 지목하면 BA07.1(어댑터·핀)/BA07.2(파사드·통합) 중 해당하는 쪽으로 읽는다.

## 3. Decider `:free` 관찰 처분 (F-1)
DELTA §2가 기록한 무접미사 페이지의 `:free` 리다이렉트는 관찰 사실로만 보존한다. **핀은 `perplexity/pplx-decider-v1.3` 무접미사 그대로**이며, `:free` 자격을 추론하거나 설계 근거로 쓰지 않는다. $0.02/M 입력·출력 무료 표기 프로필은 소유자 공급값으로 보존하되, 정확 경로 적합성(exact-route conformance)이 확인될 때까지 잠정 프로필이다. 이 처분은 RAG 라운드의 동일 관찰 처분과 같은 방식이다. BA07.1·BA07.2는 이 적합성 빈칸 때문에 blocked_source로 등록했다.

## 4. 델타표 중 이미 이행된 것 (F-2)
- DECIDER_SKILL.md는 PR #54로 이미 랜딩돼 있다. 메모의 핀 전제는 신규 결정이 아니라 기존 원장의 재확인이다.
- TerraDecisionAdapter 제거는 PR #61(「조간」 폐기 스윕)에서 이미 이행됐다. DELTA §6의 해당 델타 행은 실행 대상이 아니다.
- units.json revision 4 반영(「조간」 스윕)도 완료분이다.

## 5. $5 캡 — 범위 일치, "사용자 하향"은 추론 (F-3)
캡 US$5/사용자/일(Asia/Seoul), 단일 카운터, 적용 범위(generation·Decider·STT·voice·RSI)는 원장 확정분과 일치한다. DELTA §4의 "users may lower it"은 [Inferred] 설계로 보존하되 **소유자 확정 정책이 아니며**, 하향 조정 기능을 구현하려면 별도 소유자 결정이 먼저다.

## 6. BAZE — 공식은 조건부 프로필, 제품 호출은 증거 대기 (F-4)
DELTA §4의 크레딧 공식(`5 + 1000×(pᵢTᵢ+pₒTₒ)/1e6`, "$5 = 5,000 credits")은 소유자 공급 워크숍 프로필이며, 메모가 스스로 신고한 대로 현행 Mindlogic 가격 문서(최소 청구 없음·계정/FX 환산)와 어긋날 수 있어 **보편 환산으로 쓰지 않는다**. 120 req/60s/member 한도도 게이트웨이 문서 인용이지 SSU 계정 실측이 아니다. BK06은 BAZE 제품 사용 권한·계정 가격 증거가 확인될 때까지 blocked_source다. 어댑터와 fake-transport 테스트 구축 자체는 차단하지 않는다 — 단, 제품 호출 입장은 증거 확인 후 별도 결정으로 연다. Jev는 Decider가 아니며 대체재로 쓰지 않는다 (DELTA §1.4 확정, 원장 20:17 행과 일치).

## 7. ProviderId 확장 확인 (F-5)
`packages/contracts/src/model.ts:2`의 `ProviderId = "openai" | "anthropic" | "openrouter"` 실측 확인. BAZE additive identity 값과 ChatGPT 전용 connection kind는 BK01의 범위에 포함된다. BAZE 호출을 직접 OpenAI 호출로 위장 표기하지 않는다.

## 8. 전임자 표기 규칙 (F-6)
BK01의 U22/U22a, BK04의 U26은 PRODUCTION_PLAN 번호이지 등록 단위가 아니므로, units.json에서는 implementationScope의 조건으로만 남기고 전임자 배열에는 등록 단위만 넣었다 (revision 3의 조건형 전임자 처리와 같은 규칙).

## 9. RSI 범위 변경 (F-7) — 원장 행으로 기록됨
기존 "설정 전용" RSI 범위는 PRIME §0·§4의 최신 지시로 대체된다: **유저별 Python 도구 아티팩트와 결합된 스킬 문서**가 평가·활성화 가능한 refinable 대상이고, 트리거는 명시 피드백 전용에서 최소화된 암시 피드백으로 넓어진다. 신뢰 코드(Worker·브라우저 컴퓨터·보호 픽스처·SOUL.md·AGENTS.md·자격증명·권한·모델/핀·캡) 편집 금지는 그대로다. RSI 봉투(평가당 $0.25·일 2회·유료 8회, $5 캡 내부)는 불변. 이 변경은 이 랜딩의 decisions.tsv 행으로 남긴다.

## 10. 조건부·미검증 단위의 blocked 등록 (F-8, N-2)
- FC01: facets 일반 제공(GA) 미검증 → blocked_source.
- VX08: 독립 자막 요구 미성립 → blocked_source.
- IG01–IG04: INORI 정본 자료(등급 카탈로그) 빈칸 → blocked_source. 등급 표시는 **"Ungraded — INORI definition pending"** 이 유일한 허용 표기이며 어떤 G-등급 체계도 발명하지 않는다. IG03에 닿는 FM05·TR03도 같은 이유로 blocked_source다.
- BK07.1·BK07.2: 공식 ChatGPT 연동의 프로그램 등록·검증 계약 미확인 → blocked_source.

## 11. Lean 핀과 위임 (F-9)
FM01.1의 Lean 프로젝트 핀은 원장 2026-11-29 20:29 KST 행의 **v4.19.0**이며, 실행 위임(dhkim0066)도 그 행 그대로다. 이 랜딩은 핀·위임을 바꾸지 않는다.

## 12. Honcho·Foundry 기록의 지위 (F-10, N-4)
Honcho ADAPT는 신규 단위가 아니라 MY03.1·MY05.2의 범위 확장으로 기록한다 (실행 메커니즘은 SR 가지). PRIME §9.2의 미검사 컬렉션 처분은 Said/unverified 추적 기록이며 설계 근거로 인용하지 않는다. §9.1의 검사 완료 4개 레포 처분만 근거 지위를 갖는다.

## 13. 다섯 Worker 불변 (N-3)
PRIME의 Python 컨테이너는 실행 attachment이지 6번째 Worker가 아니다. 물리 Worker는 gateway·collector·media·digest·study 5종이 정본이다.
