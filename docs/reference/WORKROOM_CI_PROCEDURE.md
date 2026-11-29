# 워크룸 CI 간소화 절차 — LMS-BOT 이식용 정리

> **읽기 주의 (2026-11-29):** 이 문서는 워크룸 원본 절차의 이식 요약이다. 본문 앞부분에 서술된 Tier 계산·Tier D/L 판정은 **워크룸 쪽 절차**이며, LMS-BOT은 Tier 제도를 채택하지 않았다 — 머지 조건은 `ci`·`policy` green 단일이다(AGENTS.md 머지 규칙; 이 문서 §5의 비채택 선언). 앞부분만 읽고 Tier를 이 레포의 규칙으로 오인하지 말 것.

> 원본 (Source): Agent Workroom 레포 ① `docs/verification-policy.md`, `docs/specs/ci-affected.md`, `docs/pstack-build-policy.md`, `.github/workflows/ci.yml`·`policy.yml`, `scripts/ci/policy.mjs` / 레포 ②의 대응 파일들. 원본 파일 사본은 `reference/workroom-ci/`에 있다. 이 문서는 내 요약이므로, 수치가 필요하면 원본을 열 것.
> 용도: Astra Pro 설계와 LMS-BOT 레포 규칙의 입력 자료.

## 0. 출발 지시 (사용자 원문, 2026-10-27 t741u)

"지금 만드는 속도보다 검증 속도가 느린 거잖아? 테스트 돌려서 검증하는 CI 구조로 바꾸고 깃허브에 CI 검사 넣어. CI 통과하면 머지하게 해서 결정론적인 검증으로 바꾸고, LLM이 투입되어야 하는 검증의 성격을 나눠서 검증으로 가는 예산과 자원을 줄여."

간소화의 본질: **에이전트 상호 검증(느림)을 결정론 CI 게이트로 대체하고, LLM 판단은 결정론 검사가 닿지 않는 영역에만 남긴다.**

## 1. 게이트 구조 — 워크플로 2개

- **`ci`**: PR과 main push에서 돈다. 문서 검사(마크다운 린트, Speckit 구조, decisions.tsv 형식, 낡은 문구 검사)를 경로 필터로 해당할 때만 돌리고, 집계 잡이 전체 성공을 요구한다. 코드 레포에서는 여기에 빌드+테스트가 붙는다. 체크 이름은 항상 `ci`로 보고된다 (스킵돼서 체크가 영영 안 뜨는 상황을 방지).
- **`policy`**: `pull_request_target`으로 base 브랜치의 검사기를 돌린다 (PR 쪽 코드를 실행하지 않음, 토큰 read-only). 결정론 검사 4가지:
  1. 변경 경로로 요구 Tier를 계산한다.
  2. PR이 `Tier: D`라고 주장하는데 경로가 Tier L을 요구하면 실패.
  3. `src/`·`migrations/` 변경 시 PR 본문의 `## Blast radius` 섹션과 `decisions.tsv` 행이 없으면 실패.
  4. 비저자 PASS 줄은 어떤 Tier에서도 요구하지 않는다.

머지 조건은 **`ci` green + `policy` green + 충돌 없음**이 전부다. GitHub 승인 리뷰·branch protection은 조건이 아니다 (에이전트 규칙으로 운용). 모든 에이전트가 한 GitHub 계정을 공유하는 전제와 맞물린다.

## 2. Tier 제도

- **Tier D (결정론)**: 테스트로 커버되는 코드, 문서, 설정. green이면 저자 포함 누구나 머지하고 브랜치를 지운다.
- **Tier L (판단)**: 보안·인증·권한, 프로덕션 표면, 비밀·외부 전송, 데이터 삭제성 마이그레이션, 돈·지출, 배포 설정, **검증·CI 규칙 자체**, 테스트로 표현 못 하는 스펙 충실도. 머지 조건은 Tier D와 동일하게 ci+policy green — 상호 PASS를 조건으로 걸지 않는 것이 간소화의 핵심이다. LLM 리뷰는 Tier L 중에서도 CI가 못 닿는 판단에만 쓴다 (이 분리를 정식화하는 작업이 워크룸에서 U-VR1로 별도 진행됐음).

## 3. test:affected — PR은 영향 테스트만 (V3-1)

- PR CI: diff 경로를 의존 그래프(`tests/test-deps.json`)에 넣어 **영향받는 테스트만 선택 실행**. main push: 전체 스위트 실행. (실측 배경: 전체 실행이 잡의 대부분 ~400초를 먹어서 PR 중앙값 412초 → 목표 206초)
- 결과 라벨을 정직하게 단다: `ALL` (전체가 돈 경우) / `SELECTED n/N` ("전체 PASS가 아님"을 명시) / `SMOKE` (닿는 테스트 없음).
- **Fail-closed 규칙**: 삭제·이름변경된 경로, 그래프에 없는 미매핑 경로, 도구체인 파일(package.json, ci.yml 자체)은 전부 ALL로 확대한다. diff를 못 구하면 smoke로 폴백하지 않고 실패한다.
- **main 보호**: main push 실행은 concurrency 그룹을 커밋 SHA로 잡아 뒤의 push가 앞 실행을 취소·대체하지 못하게 한다. 머지 담당은 머지 전에 `main-green` 확인(해당 SHA의 최신 main 실행이 success인지, 기록 출처까지 검증)으로 전체 스위트 성공을 확인한다 — 수동 확인이라 장벽이 아니라 탐지라는 한계까지 명시돼 있다 (진짜 장벽은 merge queue 같은 레포 설정).

## 4. pstack 체크리스트 (PSTACK-GOV, 모든 빌드·검증 단위 공통)

| 단계 | 스킬 | 요구 증거 |
|---|---|---|
| 코드 전 | architect | 타입·시그니처·모듈 배치를 PR 본문이나 게시로 먼저 |
| 빌드 | tdd | red 테스트 출력 → green, 둘 다 증거 묶음에 |
| 완료 전 | prove-it-works | 실물 대상으로 돌린 명령과 출력, readback |
| 머지 전 | blast-radius | PR 본문 Blast radius 섹션 + decisions.tsv 행 (둘 다 필수) |
| 전 과정 | show-me-your-work | decisions.tsv에 결정 행 (시각·결정·이유·주체·근거) |
| 다단계 | sequence-verifiable-units | 검증 가능한 단위마다 커밋, 단위 ≤ ~400줄, 각 커밋이 타입체크 green |

- 단계를 건너뛰면 PASS 불가. 단, N/A는 사유 1줄을 PR 본문에 적으면 되고 검증자가 거부할 수 있다.
- 자기검증 기본값은 **영향 테스트(test:affected) + 타입체크 + readback**. 전체 스위트는 레포 전반의 대규모 변경에만.
- **never-block-on-the-human**: 가역 작업은 묻지 않고 진행한다. 멈추는 건 owner-gated 행동(메인 머지 정책상 정해진 것, 배포, 지출, 비밀)뿐.

## 5. LMS-BOT 적용 시 조정할 지점 (정리자 메모 — 설계 판단은 Astra)

- 워크룸은 문서 레포/코드 레포가 분리돼 있었지만 LMS-BOT은 단일 레포라 `ci`·`policy`를 한 레포 안에 합친 형태가 된다.
- Tier 제도는 채택하지 않는다 (2026-11-29 사용자 확정). 워크룸 원본의 Tier 계산·Tier 선언 절차는 가져오지 않고, policy 워크플로는 구조 검사(blast-radius 섹션·decisions.tsv 행)만 수행한다. 머지 조건은 ci·policy green 단일.
- test:affected의 의존 그래프는 스택 확정 후 생성 방식(수동 맵 vs import 추적)을 정해야 한다.
- decisions.tsv 운용(결정 원장)은 그대로 가져올 가치가 있다 — 다중 에이전트 작업의 감사 추적이 된다.
