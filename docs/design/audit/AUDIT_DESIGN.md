# AUDIT — DESIGN.md (GPT-6 Pro) 감사 보고서

- 대상: `design/astra-original/DESIGN.md` (§0–§14)
- 기준: `SPEC_DRAFT_v2.md` (§5·§6·§6-1·§6-2·§8), `design/plugin-and-routing.md` (참고 초안), `research/subscription-auth.md`, `design/reference-additions-muse.md` (Top-5)
- 감사 관점: ① 데모 자세(스펙 §6-0) 대비 두께, ② 레퍼런스 충실도, ③ 확정 결정 준수
- 주: `reference-additions-muse.md` 파일 자체는 §2-1 중간에서 절단된 상태로 저장돼 있어, Top-5 목록은 해당 분석의 보고본 기준으로 대조했다.

## Verdict (요약)

결정 준수와 레퍼런스 충실도는 양호하다 — Tier 시스템 없음, 출석은 조용히 배치, 플러그인 12종·라우팅·Jev 인터페이스·구독 판정이 모두 기준과 일치한다.
그러나 문서 전체가 **실서비스 등급**으로 쓰였다: §0 헌법에 스펙 §6-0의 데모 자세가 아예 없고, 이미지 보존 프로토콜·스테이징 게이트·예약 원장·게시 프로토콜 같은 운영 기계장치가 데모 제작 예산을 잡아먹는다.
권고: CUT 4건, COMPRESS 8건. 레퍼런스 공백 4건 (BAZE 프로바이더 옵션 누락 포함 — 예상된 공백).

## CUT 목록 (삭제 — 데모에 불필요한 실서비스 요구)

### CUT-1. §3 "Executable image-retention contract" — 릴리스 이미지 보존 프로토콜 + 냉시작 증명
- 요구: 비종결 실행이 참조하는 모든 이름 붙은 이미지와 롤백 대상을 배포 집합에 유지, 호환 불가 배포·이미지 삭제 거부, U55a/U56이 **릴리스 2회 변경 뒤 구 이미지 냉시작(cold restart)을 증명**.
- 판정: **CUT.** 데모는 발표자 1인·단일 릴리스 운영이다. 다중 릴리스 테넌트 플릿 관리는 실서비스 요구이며, 증명 의무 하나만으로 별도 프로젝트급 작업이 된다. 대체는 한 줄이면 된다: "배포마다 이미지 1개를 고정하고, 일시정지된 실행은 체크포인트에서 현재 이미지로 재개한다."

### CUT-2. §10 step 4 — 스테이징 배포 + 사전 승인된 SSU 스모크 게이트
- 요구: 합성 사용자로 격리된 스테이징 리소스에 배포해 2-사용자 격리·복구를 검증하고, 실서비스 활성화 전에 **별도 승인된 SSU 스모크**를 스테이징에서 수행·기록.
- 판정: **CUT.** 스테이징 환경과 출시 전 승인 게이트는 프로덕션 출시 거버넌스다. 데모는 main 배포 + 로컬 합성 점검으로 충분하고, SSU 실측은 소유자가 이미 일상적으로 수행하는 경로다.

### CUT-3. §10 step 7 — 파괴적 마이그레이션의 전진 복구/백업 계획 요구
- 요구: "Destructive migrations require a separately reviewed forward-repair/backup plan" 및 데이터 작업별 승인.
- 판정: **CUT.** 데모에는 프로덕션 데이터가 없다. "데모 기간 마이그레이션은 확장 전용" 한 줄로 대체한다.

### CUT-4. §2.2 — 기본 거부 이그레스(egress) + 인터셉트 설치/검증 체제
- 요구: "Start containers with denied general internet egress and install explicit intercepts on every start", 리다이렉트·목적지 주소 검증 체제.
- 판정: **CUT.** 네트워크 이그레스 봉쇄와 인터셉트 인프라는 침투 방어급 하드닝이다. 아키텍처상 호출은 이미 브로커·고정 명령 경유로만 나가므로 이 체제는 중복이다. 단, "학교 쿠키를 새로 만난 CDN으로 기본 전송하지 않는다"는 문장은 자격증명 위생에 가까우므로 유지한다.

## COMPRESS 목록 (데모 수준 한 줄로 축소)

### COMPRESS-1. §7.4 "Hard budget admission" — 예약 원장 기계장치
- 현재: 직렬화된 `UserRuntimeDO` 트랜잭션에서 시도마다 보수적 최대액 예약, 정수 통화 단위·가격 리비전·로컬 일자 버킷, 전역 미결제 한도, 일자 롤오버 시 약정 보존, 불확실 과금의 조정(reconciliation) 의미론.
- 판정: **COMPRESS.** 일일 상한 자체는 스펙 §5가 코드 보장으로 확정한 것이라 유지하되, 기계장치는 "유료 디스패치 전에 사용자별 일일 상한을 사용량 카운터로 확인한다" 한 줄로. 예약·조정·버킷 의미론은 실서비스 과금 정확도 요구다.

### COMPRESS-2. §4.1 게시 프로토콜 — 조건부 헤드 전진 + 붕괴 지점 테스트 행렬
- 현재: 후보 매니페스트·부모 해시·조건부 R2 헤드 전진·조상 체인 조정, "Test crashes before/after manifest advancement, during indexing, and after indexing before acknowledgement."
- 판정: **COMPRESS.** "불변 리비전을 쓰고 헤드 포인터를 전진시킨다; SQLite 투영은 재구축 가능하다" 수준으로. 붕괴 지점 전수 테스트 행렬은 전수 검증 요구다.

### COMPRESS-3. §5 임대 펜싱 + 효과 영수증 상태기계
- 현재: 실행 임대·갱신 임대·브라우저 변이 임대 각각의 펜싱 세대(generation), 효과별 `prepared → dispatched → confirmed/unknown` 영수증과 재전송 의미론.
- 판정: **COMPRESS.** "실행 임대 1개 + 효과별 멱등 키 + 결과 불명 시 재시도 전에 실물 readback"으로 충분하다. 임대 3종 세대 관리는 동시성 하드닝이다.

### COMPRESS-4. §2.2 실행 승인(execution grant) 검증 체인
- 현재: 모든 호출마다 서명·만료·audience·허용 작업·리소스 소유·**취소 에포크(revocation epoch)**·임대 세대를 전부 검증.
- 판정: **COMPRESS.** "브로커는 오케스트레이터가 발급한 승인과 테넌트 소유권을 확인한다" 한 줄로. 에포크·세대 검사는 내부 서비스 간 신뢰 체제를 실서비스 수준으로 끌어올린 것이다.

### COMPRESS-5. §6.3 smartID takeover 승인 장치
- 현재: 일회용·테넌트/브라우저/시도 바인딩·만료·취소·재연결 상태 기록을 갖춘 takeover grant.
- 판정: **COMPRESS.** "takeover는 앱 세션에 묶이고 만료가 있다" 한 줄로. 시도 단위 바인딩과 재연결 상태 기록은 데모 경로에 필요 없다.

### COMPRESS-6. §6.1 키 회전·취소 에포크 기계장치
- 현재: 버전별 재암호화를 통한 래핑 키 회전, 자격증명 교체 시 미결 임대 일괄 취소, 취소 에포크 관리.
- 판정: **COMPRESS.** 볼트 암호화 저장 자체는 스펙 F1 확정이라 유지. 회전 프로토콜은 빼고 "자격증명 교체 = 암호문 덮어쓰기 + 세션 무효화"로.

### COMPRESS-7. §6.1·D10 패스키 기반 앱 신원
- 현재: 대회용으로도 패스키 백업 계정/세션을 전제하고, 대체 수단은 "동등한 계정/세션 격리를 증명"해야 함 (§0.2).
- 판정: **COMPRESS.** 앱 신원 방식은 스펙이 정하지 않았다. 데모는 가장 단순한 동작 계정/세션으로 가고 패스키는 후순위로 미룬다. 격리 증명 요구도 데모 수준(테넌트 바인딩 확인)으로 낮춘다.

### COMPRESS-8. §2.3 브로커별 완료 증거 fixture 세트
- 현재: 모든 MCP 작업마다 "malformed input, another tenant's reference, stale lease and duplicate-attempt cases" fixture를 완료 증거로 요구.
- 판정: **COMPRESS.** 작업 단위 전수 경계 fixture는 전수 검증이다. 브로커당 스모크 fixture 1개 + 비밀/SSU 브로커만 타 테넌트 참조 케이스를 남긴다.

## Reference gaps (레퍼런스 충실도)

### 확인됨 — 공백 아님
- **플러그인 분해 (§3.1 vs 초안 §1.6)**: 12종 동일 집합. `attendance-check` → `attendance` 개명 1건뿐이며, 실행 능력 확장은 §12에서 소유자 정정 근거로 명시됐다. 초안과의 나머지 차이(다중 입출력 그래프, 빌드타임 레지스트리, `ComputePolicy`)도 §12 표에 이유와 함께 기록돼 있다.
- **라우팅 (§7.2)**: low/medium/high 정확히 3단, 매니페스트 단계 기본값으로 유형 있는 작업은 분류기 없이 라우팅, 2단 판단은 유형 없는 입력만. Jev식 인터페이스 `DecisionPort.choose({state, question:{type:"choice", choices}}) → {choiceId, rationale}` 명시 (§0.1·§7.2). 승격 규칙은 초안(2회 실패 시 자동 승격)과 다르지만 "실패 문장은 지출 허가가 아니다"라는 이유로 §12에 기록된 의도적 교체다.
- **구독 판정 (§7.1·§12)**: "There is no generic subscription slot or Anthropic subscription relay"로 판정 준수. OpenAI는 공식 "Sign in with ChatGPT"의 별도 등록 기능으로만 열어 뒀고, OpenRouter는 키 전용. 초안 §2.4의 범용 구독 슬롯은 §12에서 근거와 함께 제거됐다.
- **Top-5 #5 Harness^2 (§9)**: 8개 편집 가능 구성요소 표 + Propose–Probe–Compose를 합성/리플레이 입력·고정 설정의 오프라인 루프로 한정 + 증거 기반 교훈 원장 + RSI 게이트. 체크리스트와 정합.

### GAP-1. Top-5 #2 OpenHuman 소스별 동기화 상태 — 부분 반영 (Partial)
- §4 `CollectionSnapshot`(발견 ID·본문 수집 커버리지·페이지네이션 완료)과 §6.2의 `(source item ID, modification version)` + 본문 해시 diff는 있으나, 체크리스트가 요구하는 **lms-watch의 명시적 상태 필드로서의 cursor + 본 항목 dedup 집합**은 이름 붙어 있지 않다. 소스별 일일 예산은 없지만 전역 상한(§7.4)이 데모에서는 대체 가능하다.
- 보강 권고: §3.1 `lms-watch` 행과 §4 `CollectionSnapshot`에 cursor·seen-ID 집합 두 필드만 명시 추가. 소스별 예산은 추가하지 않는다.

### GAP-2. Top-5 #3 OpenHuman 점수화 2단 요약 트리 — 부재 (Absent)
- §4에 그래프 노드/간선과 FTS는 있으나, 과목 요약(상위) → 원본 항목(잎)의 **요약 트리, 휴리스틱 점수, 드릴다운 기반 컨텍스트 조립**이 없다. qa-chat·study-page-builder가 어떤 예산으로 볼트를 읽는지가 비어 있다.
- 보강 권고: §4에 요약 노드 타입 1종과 점수 필드(최근성 × 유형 가중치)만 추가. 임베딩 파이프라인은 체크리스트도 권하지 않는다.

### GAP-3. Top-5 #4 cursor swarm done-predicate + planner/worker 분리 — 부재 (Absent)
- 과목별 팬아웃 자체는 있다(§3.1 "bounded fanout by core", §5 동시 읽기 3개). 그러나 워커가 반환하는 **스키마 검증 가능한 완료 구조(done-predicate)**가 없어 라운드 완료가 run 상태로만 표현되고, 스터디 페이지 제작의 planner(high)/worker(medium) 분리도 없다(study-page-builder 단일 high).
- 보강 권고: 데모에서는 `lms-watch` 출력에 라운드 결과 구조(시도/성공/실패 과목 + 스냅샷 참조) 1개만 추가. planner/worker 분리는 보강하지 않는다 — 단일 high 경로로 데모가 돈다.

### GAP-4. BAZE 게이트웨이의 프로바이더 옵션 — 부재 (Absent, 예상된 공백)
- 확인: 문서 전체에 BAZE/factchat/mindlogic 언급이 없다. §7.2·D02는 Jev **인터페이스 패턴**만 채택하고 "the school gateway is not a release dependency"로 닫았을 뿐, 스펙 §6-2에서 소유자가 명시한 "숭실대 게이트웨이 API 자체를 프로바이더 선택지로 검토"는 평가되지 않았다.
- 보강 권고: §7.1에 `baze-gateway`를 동일 `ModelPort`/`DecisionPort` 뒤의 선택적 어댑터 후보로 한 단락 등록. 제품 내장 허용 확인이 선행 조건이라는 D02의 disconfirmer를 그대로 연결한다. 게이트웨이는 워크숍에서 모델 카탈로그·Jev 판단으로 이미 써 본 경로라 데모 신뢰도가 높다.

### 참고 — Top-5 #1 OpenBot 단일 액션 게이트웨이: 부분 반영 (Partial, 보강 불요)
- 단일 게이트웨이 1개가 아니라 7개 브로커에 능력 검사가 분산돼 있고, §5의 `prepared` 상태 효과 영수증이 "행동 전 기록" 역할을 한다. 체크리스트의 데모 형태(권한 enum + SQLite 기록)보다 이미 무거운 구현이라, 공백이 아니라 과잉 쪽이다. 보강 권고 없음.

## Decision violations (결정 위반)

**위반 없음.** 대조 결과:

- **Tier D/L 시스템**: 없음. "Tier" 언급은 §0 전제의 "no Tier system"과 §12의 초안 `default_tier` 교체 기록뿐이다.
- **출석 부각 금지**: 준수. §6.4 "Do not use it as hero copy or a headline demo claim", §0 전제 "quiet course-automation surface". 실행 능력(옵트인·readback 포함)은 §3.1·§6.4에 확정대로 존재한다.
- **서버측 사용자별 격리 실행**: 준수. 테넌트별 Node 컨테이너, 모든 리소스의 테넌트 바인딩 (§2·§5).
- **Markdown 볼트 + SQLite**: 준수 (§4.1). 별도 그래프 DB를 도입하지 않았다.
- **숭실대 전용 범위**: 준수. §0 전제와 §6.2가 SSU 전용이며, D05는 자격증명 분리 시에도 "without adding a multi-school abstraction"을 명시한다.

참고: 스펙 §6-7(로드맵 CI 연동 그래프)은 제작 운영 방식이라 DESIGN의 범위 밖으로 보는 것이 타당하며, 위반으로 세지 않았다.
