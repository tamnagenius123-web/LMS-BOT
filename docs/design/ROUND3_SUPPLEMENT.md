---
type: Supplement
title: "ROUND3_SUPPLEMENT — Astra Pro 라운드3 랜딩 보충 노트"
description: "Landing supplement for the Round 3 delta: the landing tally of registrations, state transitions and scope replacements that resolve the audit blockers; where it conflicts with the original, this note wins."
tags: [supplement, round-3]
x-lms-profile: "1"
x-lms-id: lms.design.round3-supplement
x-lms-status: draft
x-lms-relations:
  - {kind: cites, target: lms.design.round3-delta}
---
# ROUND3_SUPPLEMENT — Astra Pro 라운드3 랜딩 보충 노트

**일자:** 2026-11-29 (KST). **대상 원본 (불변 보존):** `ASTRA_ROUND3_DELTA.md` (Astra Pro 설계 세션 델타, sha256 `21c9698edd56045179879790a2d172e3788739757e8dd1409fb41b72f7880fc9`). 원본은 고치지 않는다. 이 노트와 원본이 충돌하면 **이 노트가 이긴다.**
**감사:** ROUND3_AUDIT (BLOCKER 2 · FIX 7 · NOTE 7). BLOCKER는 전부 이 노트와 이 랜딩의 units 수술로 해소했다.
**기준선:** 원본의 자체 readback은 units.json revision 16이다. 이 랜딩의 기반 main은 revision 22 (`0de49fed`)이며, 이 랜딩으로 **revision 23 · 134단위**가 된다. 원본 §1.4의 ROADMAP_VERSIONS.md (revision 11 생성본) 지적은 그대로 유효하다.

## 0. 랜딩 집계
- 신규 등록 14개: IG00 (merged) · BK09.1 · BK09.2 · GW01–GW06 (v0.12.0) · HZ01–HZ03 · VS01–VS02 (v0.13.0).
- 상태 전이 5건: BK06 · RAG-03 · VX03 · VX04 · VX07 — blocked_source → unclaimed.
- 범위 교체 7건: VX01–VX07 (§3.2 녹음 · 롤링 MAI 전사).
- 전임자 변경 2건: IG01 ← IG00 추가, BK06 ← BK09.2 추가.
- 종료 기록 1건: VX08 superseded (§3 참조).

## 1. IG00 — 소스 파일은 이미 main에 있다 (B-1)
원본 §1.1의 "INORI_GRADE_SOURCE.md가 main에 없다"는 전제는 낡았다. 파일은 PR #90으로 제출됐고, 머지 트리 결함으로 잠시 유실된 것을 dots가 잡아내 PR #93이 바이트 동일하게 복원했다. 현행 main에 실재한다 (blob `754a420293170076f7fd36602180021916e923ae`). 따라서 IG00은 **merged로 등록**한다 (관측 PR #90, 복원 #93). 원본 §2.5/§2.6의 등급 평가 절차는 IG00의 잔여 범위가 아니라 **IG01 (계약) · IG02 (평가기)** 의 범위이며, IG01에는 원본 지시대로 IG00을 전임자로 추가했다. FM05 · TR03이 IG03 하류라는 §2.8의 확인은 두 단위의 현행 전임자 · 상태로 이미 표현돼 있어 상태 변경이 없다 (F-7).

## 2. hallaon-ocg 블롭 해시 — 검증 완료 (N-1)
원본 §1.1이 인용한 원본 블롭은 실측과 정확히 일치한다: `skill_grade_map.py` `1808c47809009de9420db5e2a2628256e171c65a`, `core_skill_grade.py` `308bfa7de89b14f9749b01c9e9ac0f259416590c` (2026-11-29 23:13 KST, 라이브 레포 대조). 등급 사다리 (S/A/B/C/D/F), R1–R7, B/D 잠정 표기는 제출된 정본 (INORI_GRADE_SOURCE.md)과 동일하며, D등급의 연산 임계는 원본도 발명하지 않았다 — 그 빈칸은 §10 표 그대로 남는다.

## 3. VX — 녹음 · 롤링 MAI 전사로 재범위 (F-3, F-4)
- 유료 GPT-Live 세션 입장은 원본 §3.1대로 **거절을 유지**한다: 세션 생성 전에 최대 과금 노출을 고정하는 메커니즘이 1차 자료에서 확인되지 않았고, $5 일일 캡은 그 대체재가 아니다.
- VX01–VX07의 제목 · 범위를 §3.2 표로 교체했다. 전사는 이미 랜딩된 `packages/providers/src/openrouter-speech.ts` 어댑터와 기존 유료 카운터를 쓴다. 기존 implementationScope 중 재범위와 모순되지 않는 부분 (VX02의 UI 권위 조정, VX05의 권한 비확장, VX06의 종료 판정 원칙, VX07의 BA15 조건부 전임자 메모)은 보존했다.
- VX03 · VX04 · VX07의 blocked_source는 해제한다: 차단 사유가 GPT-Live 노출 빈칸 하나뿐이었고 재범위화로 그 전제가 사라졌다. VX07의 실계정 증명이 VX06과 v0.5.0 라이브 슬라이스 뒤에 오는 것은 일정 사실이지 소스 빈칸이 아니다.
- **VX08은 §3.2에 따라 닫는다 (superseded).** 보드 상태 어휘에 closed가 없어 상태는 blocked_source로 유지하고 evidence에 종료 근거를 남겼다. 스키마에 종료 상태를 추가할지는 별도 결정 사항이다.

## 4. BK 번호 매핑과 BK06 해제 (B-2, F-6)
원본 §5.2–§5.3 · §9의 가격 단위 표기는 보드의 기존 단위와 충돌하므로 다음과 같이 매핑한다:

| 원본 표기 | 보드 ID | 내용 |
|---|---|---|
| BK05.1 | **BK09.1** | 모델 카드 가격 샘플링 (GET /v1/gateway/models/) |
| BK05.2 | **BK09.2** | 버전형 계정 가격 프로필 (일일 FX · 환산 · 수수료 스냅샷, 실제 청구 영수증 대조) |

보드의 BK05.1은 병합된 연결 · 상태 API (PR #97), BK05.2는 Connections UI다. 2026-11-29 23:00 KST 원장 행의 "가격 프로필은 BK06의 몫"이라는 약식은 이 분할로 대체된다. 전임자: BK09.1 ← [BK03, BK04], BK09.2 ← [BK09.1], BK06 ← [BK03, BK04, BK09.2].
BK06은 blocked_source → unclaimed로 해제한다 (제품 사용 · 가격 메커니즘 빈칸은 PR #85의 BAZE_GATEWAY_EVIDENCE가 해소). 원본 §5.2의 산술 빈칸 (credit_conversion_rate · payment_fee_rate의 정확한 적용 순서)은 차단이 아니라 범위 메모다: 해소 전까지 프로필 · 어댑터는 청구 필드를 기록할 뿐 독립적인 로컬 정산 동등성을 주장하지 않으며, 정본은 게이트웨이가 보고하는 `deducted_credit`이다. 워크숍 공식 (기본 5크레딧 + USD×1000/1M)은 계속 거절한다.

## 5. RAG-03 — §4.7 대체 채택과 프로브 결과 (F-5)
- 원본 §4.7의 대체를 채택한다: RAG-03의 첫 적합성 대상은 **OpenRouter 경유 Qwen3-Embedding-8B만**이며, BAZE 임베딩은 별도로 미검증인 선택 프로필로 남고 이 단위의 차단 사유가 아니다.
- §4 합성 프로브가 실행됐다 (probe `rag03-probe-2026-11-29-01`, 2026-11-29 23:14 KST, 정확히 1회 요청): 벡터 6개 전부 정확히 1,024차원 · 유한 · 단위 정규화, D1 1위 (코사인 0.8916; 순서 D1 > D2 > D4 > D3 > D5), 정산 US$0.00000499 / 보고 토큰 499개 ($0.01/M 프로필과 정확히 일치), 요청 ID `gen-emb-1795961665-7bexOyJeOWmaBXzo6Wa2`. **차원 · 의미 적합성 모두 PASS**이므로 RAG-03을 unclaimed로 전이한다.
- 편차는 지우지 않는다: ① 제공자 핀이 적용되지 않아 Nebius가 서빙했다 (요율은 프로필과 정확히 일치함을 사후 확인). ② 프로브가 제품 카운터 밖에서 실행돼 §4.5의 예약 정산 조건은 구조상 N/A다 (영수증 counterNote). 영수증은 수확 원본 폴더에 보존하고 원시 응답은 레포에 넣지 않는다.
- 이 프로브는 합성 입력에 대한 단일 프로필의 적합성 확인일 뿐, RAG 품질 벤치마크도 실강의 증거도 아니다. RAG-03의 낡은 범위 문구에 남아 있던 카운터 위치 표기 (packages/providers)는 정본 (packages/vault, ROUND2_SUPPLEMENT §0)에 맞춰 바로잡았다.

## 6. GW02의 전임자 U40 (F-2)
원본 §6.5가 GW02의 전임자로 든 U40은 등록 단위가 아니다 (보드의 U 단위는 데모 경로 15개뿐). ROUND2_SUPPLEMENT §8의 규칙대로 전임자 배열에는 등록 단위만 넣고, U40은 GW02의 implementationScope에 조건으로 남긴다. 나머지 §6.5 전임자 (BK01 · BA01 · U43 · U44 · U49 · MY01 · VX04와 신규 단위 상호 참조)는 전부 실재를 확인했다. GW06의 "GW02–GW05"는 네 단위 ID로 풀어 등록했다.

## 7. §7 라이브 검증 계측은 단위가 아니다 (N-3)
Stage · Intervention · Cost · Outcome 네 영수증 패밀리는 v0.5.0 게이트 작업 항목 (사이트 통합 · 배포 2단계 · 실계정 라이브 슬라이스 · U61 대체/통합)에 붙는 계측 요구다. 신규 단위를 만들지 않았으며, RSI 검증 훅 (§7.4 — 제안 부재도 `no_proposal`로 기록, 승격 조건 미달은 실패)도 같은 지위다.

## 8. §8 RSI — SIM · Dream-RSI · 하니스 방어의 지위 (N-4)
세 연구의 처분 (SIM 구조 ADAPT 채택, Dream-RSI 재생 아날로그 ADAPT, 하니스 3방어 ADOPT)은 설계 지침으로 채택하되, 원본이 단위 ID를 부여하지 않았으므로 단위를 만들지 않는다. SIM 이력은 기존 Neural Wiki 튜닝 네임스페이스에 두며 두 번째 RSI 저장소를 만들지 않는다. 승격 문턱 (검증 예시 3건 · 서로 다른 실행 2회 · 명시 피드백 1건)과 수치 한도 (평가당 $0.25 · 일 2회 · 유료 8회 · $5 캡 내부)는 불변이다. 재생 (replay)은 실계정 부수효과를 수행하지 않으며, 관측되지 않은 전이는 `out_of_support`/`unknown`으로 남긴다.

## 9. FM v1.0 의무와 §10 빈칸 (N-5)
원본 §9의 형식 검증 의무 8건 (등급 계산 대 선언, 등급 정책 교집합, 녹음 동의 · 청크 생애주기, Gmail 초안 전용 권한, Calendar/Drive 멱등성, RSI 평가자 불변성, 후보 재생 비확장, SIM 기록 출처 · 승격 결속)과 §10의 빈칸 표는 기록으로 남긴다. FM 단위 상태는 바꾸지 않는다 — Lean 레인은 기여자 위임 (이슈 #59)의 몫이며 이 랜딩이 재배정하지 않는다. 어떤 증명도 이 설계로 주장되지 않는다.

## 10. 나머지 기록 (N-2, N-6, N-7)
- 원본 §0 표의 "probe defined in §3"은 §4의 오기다. 설계 영향 없음.
- §2.5/§2.6의 평가 절차는 원본이 스스로 "adaptation"이라 표기한 일반화이며, 구현은 IG01 · IG02의 범위다. 다섯 Worker 불변 · $5 캡 · RSI 한도 · Decider 핀 (`perplexity/pplx-decider-v1.3`) · 초안 전용 원칙은 현행 원장과 충돌이 없다.
- 신규 단위 14개의 그래프는 §6.5를 쓴 그대로 유지했다 (HZ02 ← VS02, VS01 ← VX04 포함). 이 랜딩 종료 시점에 dangling 참조는 없다.
