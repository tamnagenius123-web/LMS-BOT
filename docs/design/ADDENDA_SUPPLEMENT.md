# ADDENDA_SUPPLEMENT — 추가 설계 5종 랜딩 보충 노트

GPT-6 Pro 추가 설계 5종(BROWSER_AGENT_DESIGN_ADDENDUM BA-2 · RUNTIME_24X7_ADDENDUM RT-2 · BROWSER_AGENT_ROADMAP_ADDENDUM · PER_USER_RSI_ADDENDUM RSI-1 · LEARNER_MEMORY_ADDENDUM LM-1)을 레포에 랜딩하면서, 감사(ADDENDA_AUDIT, 2026-11-29)에서 확인된 낡은 핀·경로 충돌·재범위화를 이 노트 한 곳에서 정정한다. 추가분 원문은 고치지 않는다 — 원문과 이 노트가 충돌하면 이 노트가 이긴다.

## 0. 핀 갱신

- 추가분 5종의 레포 관찰은 `5ce66f422ba7`(U49 머지 시점) 기준이다. 이 랜딩의 기준 main은 `2ea83d49dc47`이며, 그 사이 데모 경로 15단위 전부(PR #11–#32)와 PR #28·#30·#31·#35(dots 하드닝), #33(units.json), #34(결정·ORIGINALS_FIELDS §8), #38(U38 실형태), #40(CF 배포 준비), 그리고 dots의 후속 정정 PR들이 머지됐다. 이 보충 노트의 정정은 그 전부에 대해 유효하다. 현행 스위트는 266/266이다(이 랜딩 트리에서 로컬 실측).
- 추가분이 인용하는 ORIGINALS_FIELDS는 PR #34 이전 판본(21 resolved / 11 blank)이다. **현행 판본은 23 resolved / 9 blank**이며, 추가분의 수치는 현행 판본으로 읽는다.

## 1. STT — ST01 재범위화 (감사 §3-1, BLOCKER 해소)

- 어댑터는 이미 존재한다: PR #38이 OpenRouter `microsoft/mai-transcribe-2` 어댑터를 B02.6의 `guardedSpeechPort` 뒤에 붙여 머지했고, 실호출 1건이 검증됐다(3.98초 합성 음성 → 전사·단어 타임스탬프 반환, 실비용 $0.000111, 카운터 정산 확인). RT §9와 로드맵 §4A의 "어댑터 신규 작성·live conformance unproved" 서술은 이 머지로 낡았다.
- **ST01의 잔여 범위는 적합성 증거뿐이다**: 600초 청크, 2화자 diarization, 한국어 강의 음성에 대한 적합성 검증. 어댑터 재구현은 ST01의 범위가 아니다.
- 파일명: RT §9의 `openrouter-mai-transcribe.ts`와 로드맵 ST01의 `mai-transcribe.ts` 제안은 둘 다 무효 — **머지된 PR #38의 파일이 정본**이다.
- 청크 예약 상한: RT §9가 열어 둔 "billing rounding 확인"은 PR #38이 이미 답했다. 종단점이 초 단위 올림으로 과금하므로 **상한은 $0.01837(정가 $0.0167 + 10% 헤드룸)** 이 정본이며, RT §9의 $0.0167은 정가 표기로만 읽는다.
- DESIGN §1.2의 음성 프로필·모델 ID 빈칸 행과 "U38 paid dispatch remains configuration-blocked" 문구는 PR #34 결정 + PR #38 구현으로 종결됐다(감사 §2-5).

## 2. 로드맵 — units.json은 이미 있다 (감사 §3-2, BLOCKER 해소)

- `roadmap/units.json`은 PR #33으로 **revision 1이 이미 머지**돼 있다(18단위 merged + PR 번호). 로드맵 추가분 §5의 "레포에 units.json이 없다 / 채택 보류" 전제는 낡았다.
- 로드맵 §5의 스키마 델타(UnitState의 blocked 상태, evidence[] 배열)는 신규 채택이 아니라 **기존 파일의 확장**으로 적용한다. 확장 자체는 이 PR의 범위가 아니며, 감사 권고대로 별도 PR로 나눈다(스키마+BA 가지 / MY·RI·VX 가지).
- 로드맵 §1 증거 표의 정정: U51은 PR #29, U61은 PR #32로 머지 완료됐다. 해당 행의 "잔여 작업" 표기는 무효이며, MY08의 U49/U51 의존성은 이미 충족 가능하다.

## 3. Worker 수 — 5종이 정본, DESIGN에 errata (감사 §2-1)

- 물리 Worker는 **5종(gateway·collector·media·digest·study)** 이며, 추가분 5종의 5-Worker 분할이 규범이다. 실제 레포 스캐폴드와 DEPLOY_PREP의 자산 기록이 이를 뒷받침한다.
- DESIGN §2·§10의 "seven Workers / all seven health checks"는 **errata**다: 지식 서비스(`lms-knowledge`)와 컨테이너 호스트는 패키지 자체가 존재하지 않으며, 논리 소유자는 게이트웨이 모듈로 집계한다. 배포 헬스체크는 5 Worker 기준으로 센다. DESIGN 본문의 해당 문구는 이 노트로 갈음한다.

## 4. 유료 카운터 — 머지된 코드가 정본 (감사 §2-2)

- 유료 카운터의 실제 위치는 **`packages/providers`의 `SqlitePaidCounter`(B02.6)** 다. DESIGN §7의 "UserRuntimeDO 안 카운터"와 RT §8.2의 "`packages/vault/src/paid-counter.ts` 확장"은 경로 수준에서 낡았다.
- UserRuntimeDO는 카운터 상태의 소유자가 아니라, 실행 시점에 스냅샷·튜닝 리비전을 **핀 고정하고 참조하는 주체**로 읽는다. 단일 카운터·직렬 입장·결과 불명 시 전액 유지라는 의미 규격은 전 문서가 일치하므로 그대로다.
- 캡 범위: US$5/사용자/일 상한의 적용 범위가 기존 "모델·STT"에서 **음성(GPT-Live) 사용량과 RSI 평가 지출까지 확장**된다. 금액은 불변이다. decisions.tsv에 범위 확장 행을 남겼다.

## 5. 런타임 seam — PR #31 이후 계약이 출발점 (감사 §3-5)

- BA04(컴퓨터 서비스)·BA05(드라이버)의 디스패처 서명은 PR #31 머지 이후의 **`CommandSandbox {scratchDir, allowedHosts}` 계약** 위에서 시작한다: 명령별 인자 형태 검증, https 전용 fetch, 최소 환경변수, sandbox 객체 주입(`curlDownloadPort(sandbox)` 등). 추가분이 전제하는 PR #31 이전 서명은 무효다.
- 같은 맥락에서 발행 계약의 현행 규격은 PR #30의 `revisionIdOf`(부모 리비전 해시 포함) + `packages/vault`의 `publishRevision`이다. MY02.1의 발행은 이를 재사용한다.

## 6. 배포 순서 — 조건부 (감사 §3-7)

- RT §10의 배포 순서는 **소유자의 별도 배포 승인 이후에만 유효**하다. 현재 상태는 DEPLOY_PREP(PR #40)까지이며, 배포 토큰 경로 결정과 리소스 생성·실제 배포는 승인 전이다. RT §10을 실행 계획으로 읽지 않는다.

## 7. blocked-by-blank 등록 규칙 (감사 §4.3)

- 아래 단위는 ORIGINALS_FIELDS 빈칸(현행 9개)에 닿아 있어, units.json 확장 시 **blocked로 등록**한다. ready로 등록하지 않는다.
  - **BA11**: 실측부(학교 로그인 셀렉터·양성 성공 프로브·쿠키/API 행렬·과목 ID)가 빈칸 그 자체 — 픽스처 골격만 착수 가능하고, 실측은 소유자 로그인 세션이 필요하다. BA11은 빈칸을 *채우는* 단위이지 빈칸이 없는 단위가 아니다.
  - **BA12.1**: 실어댑터 완성 주장은 BA11 산출 이후로 차단. 캡처 응답 기반 테스트까지만 가능.
  - **BA15**: live SSU 증명 부분만 차단. local/deployed synthetic 증명은 가능.
  - **VX03·VX04·VX07**: GPT-Live 생성 전 최대 청구액이 미확인이라 **유료 세션 생성은 명시 차단**. 계약·합성·fake transport까지만 가능하고, 유료 live 증거는 not_run으로 유지한다.
  - BA06·BA09(복원·takeover 실증부), BA13·BA14(CF readback부)도 같은 규칙으로 부분 차단 표기를 단다.

## 8. 세부 표기 정정 (감사 §1·§3의 NOTE 묶음)

- 브라우저 행동 상한 "24"의 셈법은 RT §5 정의로 통일한다: **디스패치 시도 횟수, 재시도 포함**.
- BA §6.3의 Decider 입력 계수 2.5는 Terra 정가가 아니라 레포 가격 프로필의 **예약 상한 계수**다. 산수 자체((24,000×2.5 + 512×5)/1e6 = $0.06256)는 정확하다.
- Terra 계정 가용성은 PR #9의 실호출로 확인됐다. BA §11의 빈칸 표기는 "브라우저 결정 형태의 실호출은 미검증"으로 갈라 읽는다.
- RSI 승격 조건(RSI §4.4)은 "잠정 활성화 → 일반 사용 3회 성공 시 active 승격"으로 읽는다.

## 9. RSI 경계 확인 (감사 §2-3)

- REFERENCE_SUPPLEMENT §4의 Harness^2 "런타임 자기 수정 제외"는, **유저별 설정 표면에 한해** PER_USER_RSI_ADDENDUM의 런타임 평가·활성화로 대체된다(소유자의 2026-11-29 유저별 최적화 지시가 최신). 코드·모델·권한의 자기 수정은 여전히 제외이며, 공유 AGENTS.md 원칙은 RSI의 도달 범위 밖이다. decisions.tsv에 대체 행을 남겼다.
