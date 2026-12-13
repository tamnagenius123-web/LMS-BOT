---
type: Supplement
title: "RAG_SUPPLEMENT — RAG/임베딩 연구 메모 랜딩 보충 노트"
description: "Landing supplement for the RAG/embeddings memo: the Decider pin correction (the :free listing is not a design basis), paid-counter stage scope and deployment boundaries; where it conflicts with the memo, this note wins."
tags: [supplement, rag]
x-lms-profile: "1"
x-lms-id: lms.design.rag-supplement
x-lms-status: draft
x-lms-relations:
  - {kind: cites, target: lms.design.rag-embeddings-memo}
  - {kind: cites, target: lms.design.decider-skill}
  - {kind: cites, target: lms.design.addenda-supplement}
---
# RAG_SUPPLEMENT — RAG/임베딩 연구 메모 랜딩 보충 노트

Astra Pro RAG/임베딩 연구 메모(`RAG_EMBEDDINGS_RESEARCH_MEMO.md`, Revision RAG-1)를 레포에 랜딩하면서, 감사(RAG_AUDIT, 2026-11-29)에서 확인된 프레이밍 오류·범위 확장·배포 경계를 이 노트 한 곳에서 정정한다. 메모 원문은 고치지 않는다 — 원문과 이 노트가 충돌하면 이 노트가 이긴다.

- 원본: 전용 RAG 세션(https://chatgpt.com/c/6b0c09d2-cc58-83e8-b040-ee15ef6f631f)의 파일 다운로드본, 69,541 bytes, sha256 `6cd727227020dfd16032428dcdb22470f55db879ccd9b9de16cb0ccdad4f8369`. 감사 총계: **BLOCKER 0 · FIX-IN-SUPPLEMENT 6 · NOTE 10**.
- 메모가 읽은 기준 문서는 ARCHITECTURE·LM-1·RT-2·RSI-1·CI_PLAN 스냅샷과 회부 지시문이다. **DECIDER_SKILL(PR #54)과 ADDENDA_SUPPLEMENT(PR #49)는 메모 작성 시점에 읽히지 않았다.** 메모와 DECIDER_SKILL·decisions.tsv·ADDENDA_SUPPLEMENT가 충돌하면 후자가 이긴다 (감사 §3-3).

## 1. Decider 핀 정정 — `:free` 리스팅은 설계 기준이 아니다 (감사 §1-1)

- Decider의 고정 모델 ID는 **`perplexity/pplx-decider-v1.3`** 이며 호출은 OpenRouter Decisions API로 한다 (DECIDER_SKILL §0, decisions.tsv 2026-11-29 20:17 KST 행). 메모 §2.5가 "current OpenRouter lists perplexity/pplx-decider-v1.3:free"로 적은 `:free` 리스팅은 프로모션 창구이며, **설계·예산·폴백의 기준으로 쓰지 않는다**.
- 메모 §4.3의 일일 예시에서 "OR free Decider" 행(재순위 비용 0)은 무효다. 모든 Decider 비용은 핀한 비-`:free` 라우트의 **실제 사용량 가격**으로 계산한다. 같은 절의 직접 제공자 가격($0.02/M)은 예시 민감도일 뿐 OR 청구의 기준이 아니다 — 메모 스스로도 이 구분을 적고 있으나, 이 노트가 청구 기준으로 확정한다.
- 메모 §6의 "Free endpoint as a guaranteed fallback — Reject"와 §2.5의 용도 규정(모호한 의도 판별, 코드가 만든 계획 중 선택, 소수 후보 점수; 점수는 사실 증명이 아님)은 정정 없이 유효하다. RAG-06의 Decider 실험은 이 핀을 전제로 한다.

## 2. 유료 카운터 — 단계 범위 확장 (감사 §2-1)

- US$5/사용자/일(Asia/Seoul) 단일 카운터의 단계 범위를, 기존(모델·STT·음성·RSI 평가)에 더해 **임베딩·호스팅 재순위·질의 재작성/Decider·근거 검증**까지 확장한다. 메모 §4.5의 제안을 채택한 것이며 decisions.tsv에 확장 행을 남겼다.
- 카운터의 물리 위치는 머지된 코드가 정본이다: **`packages/providers`의 `SqlitePaidCounter`**. 보수 사전차감·활성 마커·사용량 대사·결과 불명 시 차감 유지라는 의미 규격은 기존과 동일하고, 단계 귀속은 별도 한도가 아니라 **영수증 기록**으로 남긴다. 금액과 카운터 단일성은 불변이다.
- Cloudflare 인프라 비용(Vectorize 질의·저장 차원 비용 등, 메모 §4.4)은 기존과 같이 이 카운터 **밖**이다.

## 3. Vectorize — 설계 채택과 리소스 생성 승인은 별개 (감사 §3-1)

- 메모 §3.1·§3.2의 Vectorize 채택은 **설계 결정**으로 랜딩된다. 그러나 이 PR은 어떤 Cloudflare 리소스도 만들지 않는다.
- Vectorize 인덱스는 현행 DEPLOY_PREP의 생성 리소스 목록에 없는 **신규 리소스 종류**다. 2026-11-29 첫 배포 승인은 Worker 5종(health 범위)에 한했고, 현재 배포 전용 토큰도 Workers Scripts 범위로 좁혀져 있어 인덱스를 만들 수 없다.
- RAG-04 착수 시점에 **DEPLOY_PREP 갱신 + 소유자의 별도 배포 승인**이 먼저다. 그 전까지 RAG-04의 생애주기 증거는 고정 목 벡터로만 만든다 (BA13 선례 — RAG-04 implementationScope에 명시).

## 4. 테넌트 격리 — dense 투영은 논리 격리 (감사 §3-2)

- 메모 §3.2의 공유 물리 인덱스 + 테넌트 네임스페이스 구성은, **파생 투영에 한해** 논리 격리로 읽는다. 권위 데이터(증거 vault·Neural Wiki·에피소드)는 유저별 저장소에 그대로 남고, Vectorize에는 재구축 가능한 투영만 올라간다.
- 네임스페이스는 인증이 아니다(메모 §3.2의 문장 그대로). 게이트웨이가 검증된 세션에서 네임스페이스를 도출하고, 텍스트 수화 전에 소유권·매니페스트 적격성을 재검증하는 것이 격리의 실체다. `IndexLocator`가 테넌트별 물리 인덱스 전환을 열어 두므로, 물리 분리가 제품 요건이 되면 그때 단위와 결정 행으로 전환한다.

## 5. RSI 경계 확인 (감사 §2-2)

- 메모 §5.4·§8의 RSI 금지 목록(모델/프로필, 제공자/지불자, 가격/캡, 출처 적격성, 삭제, 근거 규칙 변경 불가)은 랜딩된 RSI 경계와 일치한다.
- 메모가 다시 적지 않은 수치 경계는 그대로 유효하다: **RSI 평가 지출은 평가당 US$0.25 이하, 일 2회까지, $5 캡 내부** (RSI-1 §6). §2의 카운터 단계 확장은 이 경계를 바꾸지 않는다.

## 6. 단위 등록 (units.json revision 4)

- 메모 §8의 RAG-01..RAG-08을 revision 4로 등록했다. 이 델타는 revision 3 위에 **순수 추가**다(기존 단위 무변경).
- **RAG-03은 blocked_source로 등록한다.** 근거 빈칸 2건: ① 선택한 OpenRouter Qwen3-Embedding-8B 엔드포인트가 1,024차원 출력과 의도한 질의/문서 전처리를 실제로 따르는지 미검증(메모 §9), ② 대학 게이트웨이의 임베딩 능력(모델 정체·사용량·지불 계약) 미검증(메모 §3.3 — 능력 검증 항목이지 결정이 아니다). 두 빈칸이 이 단위의 완료 증거 자체이므로 ready로 등록하지 않는다 (ADDENDA_SUPPLEMENT §7 규칙).
- RAG-04는 §3의 배포 경계를 implementationScope에 명시해 unclaimed로 등록한다.

## 7. 이 랜딩이 적용하지 않은 것

- 메모 §7의 문서 델타(LM-1 §2 문장 교체, ARCHITECTURE 포트 추가, RT-2·RSI-1·CI_PLAN 개정 등)는 전부 **제안**이며 이 PR은 적용하지 않는다. LEARNER_MEMORY_ADDENDUM의 "no vector database" 문장은 RAG-01이 랜딩으로 개정하기 전까지 유효하다.
- 메모의 모든 벤치마크·가격 수치는 2026-11-29 retrieved 스냅샷이다. 감사에서 Vectorize 한계와 Qwen 라우트 가격은 출처와 직접 대조해 일치를 확인했고(감사 §4), 나머지는 인용이 붙은 외부 결과로 취급한다 — LMS-BOT의 실측 결과는 RAG-07이 처음 만든다.
- STT는 이 메모의 범위가 아니다. `microsoft/mai-transcribe-2` 핀과 청크 예약 상한 $0.01837은 ADDENDA_SUPPLEMENT §1이 정본이며 이 노트는 건드리지 않는다.

## 8. 캐시 무효화와 학기 사전계산 (Round 4 보충, 2026-11-30)

- Astra Round 4 델타 §4.4·§7.3의 보충이다. 캐시는 테넌트 범위로만 둔다. 캐시 키는 tenant + sourceRevision + taskType + skillVersion + model/profileRevision + policyRevision을 포함하고, 무효화는 대응하는 원본 리비전이 바뀔 때 일어난다 (source-revision-aware invalidation).
- 사전계산 대상: 과목 인벤토리와 소스 매니페스트, 공지 본문·분류·날짜 후보, 전사 청크 인덱스와 타임스탬프 맵, 버전이 붙은 임베딩, 스터디 페이지 개요와 단위 매핑, 하우스 포맷 템플릿, 검증된 과제 스킬 번들, 확정된 선호의 Neural Wiki 투영, 연구 소스의 해시와 검색 메타데이터.
- 테넌트 경계: 개인 과목 증거·개인 노트·유저 스타일 프로파일은 테넌트를 넘는 캐시에 넣지 않는다. 공유 가능한 것은 불변 스킬 번들 자체뿐이다. 이 보충은 메모의 근거·검색 보장을 약화하지 않는다 — 캐시는 원본 리비전에 결박된 파생물이며, 리비전이 어긋나면 쓰지 않는다.
- 대응 단위는 CA01(semester precomputation and cache lifecycle)이다 (Round 4 §7.2).
