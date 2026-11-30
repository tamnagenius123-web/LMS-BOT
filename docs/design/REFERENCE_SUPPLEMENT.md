---
type: Supplement
title: "REFERENCE_SUPPLEMENT — 레퍼런스 반영 보강안"
description: "Merged muse/dots supplement filling reference gaps in the GPT-6 Pro design (OpenHuman, OpenBot and other references), with per-reference adoption and exclusion rulings."
tags: [supplement, references]
x-lms-profile: "1"
x-lms-id: lms.design.reference-supplement
x-lms-status: draft
x-lms-relations:
  - {kind: cites, target: lms.design.core}
---
# REFERENCE_SUPPLEMENT — 레퍼런스 반영 보강안 (muse·dots 병합 확정안)

6 Pro 설계(DESIGN.md 등)에 레퍼런스가 비어 있거나 약한 지점을 muse 분석과 dots의 원본 대조로 병합한 보강안이다. 사실관계가 충돌하면 원본을 직접 확인한 dots 대조를 우선한다. 설계 본문에 넣을 때는 이 문서가 아니라 해당 절에 녹여 넣고, 출처 표기는 실제 근거 수준에 맞춘다.

## 1. OpenHuman → DESIGN '기억·출처' 절, F2/F4/F5

- **사실 정정**: OpenHuman 현행 메모리 문서는 출처 인용이 붙은, 범위가 제한된 턴별 pack을 설명하고 Memory Tree·그래프 뷰는 없다고 명시한다. Neocortex·메모리 티어는 구 안내의 내용이라 현행 기능으로 인용하지 않는다.
- **채택**: ① 정보 상태를 셋으로 나눈다 — 원본 / 파생 / 사용자 확정. 파생이 원본인 척하지 않는다. ② 과목·주차로 좁힌 **근거 묶음(pack)** 생성 계약: 캘린더 후보에서 영상 타임코드·공지 revision까지 거슬러 갈 수 있어야 한다. ③ 소스별 동기화 상태(커서·중복 제거 집합·일일 예산)를 둬서 diff 판정과 비용 상한을 모델 판단이 아니라 구조로 만든다.
- **제외**: 외부 메모리 엔진, 벡터 DB, 일반 학습 메모리. 저장소는 확정된 Markdown 볼트 + SQLite 그대로.

## 2. OpenBot → DESIGN 'Gateway·사용자 격리·이벤트' 절, F1/§5/§6

- **채택**: ① 모든 플러그인 실행은 단일 게이트를 거친다 — 매니페스트 권한 검사 + 실행 전 감사 기록(SQLite). 거절도 이유와 함께 기록한다. ② 게이트웨이가 인증 사용자와 작업을 묶고, 워커·저장소 사이에서도 같은 범위를 검증한다. ③ 범위 밖 쓰기는 UI가 아니라 **도구 경계**에서 막는다. ④ takeover·승인 대기·실패·재개 상태를 프론트에 그대로 내보낸다. ⑤ 계정이 하나인 데모라도 합성 사용자 2명으로 교차 접근 차단 1건은 확인한다.
- **제외**: CEL 같은 정책 엔진, Kubernetes, CopilotKit Intelligence, 완전한 AG-UI SDK. 제품의 쓰기 승인과 개발 PR의 CI 게이트는 별개로 둔다.

## 3. Cursor Swarm → DESIGN 'F2 수집 실행 및 합류 계약' 절

- **채택** (swarm 원문의 완료 조건 선행·슬라이스 분할·"누락은 PASS가 아니다" 적용): ① 실행 시작 시 대상 과목을 고정한다. ② 과목마다 수집 성공/인증 대기/실패를 반환한다. ③ 종료 시 스냅샷과 대조한다 — 부분 실패를 전체 성공으로 숨기지 않는다. ④ 재시도는 실패한 과목만, 항목 ID+revision으로 중복을 막는다. ⑤ 동시성은 소스별 상한을 건 결정적 워커로 충분하다.
- **제외**: LLM planner, 모델 대결 구조.
- 제작 쪽 병행 적용: 스터디 페이지 제작은 상위 티어가 개요·조립, 중간 티어 워커가 단위 병렬 작성 (PRODUCTION_PLAN 레인 분할에 반영).

## 4. Harness² → CI_PLAN '오프라인 RSI 회귀' 절

- **채택**: ① 하네스 요소(프롬프트·가드레일·라우팅 기준)는 이름 붙은 파일로 둔다. ② 실패 한 건을 합성 픽스처로 보존하고, 같은 입력·모델에서 기존 하네스와 후보 하네스를 비교해 **실패 감소가 확인된 변경만** PR로 채택한다. 예: 영상 전사에만 있는 불명확한 휴강 날짜가 확정 일정으로 올라가지 않는지. ③ 후보·근거·부작용·되돌릴 조건을 decisions.tsv에 한 줄 남긴다 — 기존 RSI 루프의 증거 요건과 같은 자리다.
- **제외**: 런타임 자기 수정, 재귀 실행 엔진, 8요소 전부 구현.

## 5. 숭실 BAZE 게이트웨이 (설계에 없음 — 소유자 메모 미전달분)

- 설계의 §6-2 판정은 "Jev형 인터페이스 뒤에 일반 저비용 모델"이다. 게이트웨이 자체를 프로바이더로 쓰는 안은 평가된 적이 없다.
- **보강**: 프로바이더 후보로 게이트웨이(모델 카탈로그 + 실제 Jev 결정 엔드포인트)를 같은 추상화 뒤에 등록해 둔다. 제품 내장 가능 여부(개인 키·크레딧의 제품 사용 조건)가 확인되면 어댑터 하나로 교체한다. 확인 전에는 기본 경로를 바꾸지 않는다.

## 적용 순서

1. 감사(CUT/COMPRESS) 반영본을 만들 때 위 1~4를 해당 절에 삽입한다.
2. 5는 DESIGN 프로바이더 절에 "미평가 후보"로 명시한다.
3. 삽입 사실은 decisions.tsv에 행으로 남긴다.
