# AUDIT — CI_PLAN.md (GPT-6 Pro) vs 워크룸 CI 절차 (LMS-BOT 적용본)

- 대상: `design/astra-original/CI_PLAN.md`
- 기준: `reference/WORKROOM_CI_PROCEDURE.md` (LMS-BOT 조정 §5 포함), `SPEC_DRAFT_v2.md` §8
- 감사일: 2026-11-29

## Verdict

절차의 골격 — `ci`+`policy` 2워크플로, 신뢰 base 정책 실행, Tier 전면 삭제, test:affected의 fail-closed 규칙 — 은 충실히 이식됐다. Tier 위반은 0건이다. 다만 세 곳에서 원 절차보다 강하게 나갔다: ① branch protection을 "조건 아님"에서 강제 장치로 전환(CI-03), ② decisions.tsv 행 요구를 `src/` 변경에서 전 단위로 확장(CI-01), ③ 수동 탐지였던 main-green 확인을 CI 내 baseline 잡 + 복구 규칙으로 격상(CI-04). 셋 다 문서가 스스로 "추론/정련"이라 밝힌 편차이며 게이트 종류를 늘리지는 않지만, 소유자 결정과의 정합은 확인이 필요하다. 로드맵 자동 갱신은 전면 누락(계획 작성 후 결정)이라 보충 지점을 명시한다. 데모 기준으로는 provenance·신선도 장치 전반이 두텁다 — 하단 CUT/COMPRESS 8건.

## 1. Fidelity findings

| # | 항목 | 판정 | 근거 |
|---|------|------|------|
| F1 | 워크플로 2개 (`ci`, `policy`)가 유일한 필수 머지 체크 | ✅ 충실 | Said(§0 앞머리), §0 전제 4, §2 파일표. 서브체크는 `ci` 집계 아래로만 존재 |
| F2 | `policy`는 base 브랜치에서 실행 (`pull_request_target`), 토큰 read-only, PR 코드 미실행 | ✅ 충실 (강함) | §4: 검사기는 신뢰 base의 `gate/`에서, blob은 `git show`로만 읽고 스크립트 실행·설치·빌드 금지, 자격증명 미저장 명시 |
| F3 | `policy`는 구조 검사만: Blast radius 섹션 존재 + decisions.tsv 추가 행 | ✅ 충실 (단, 범위 편차 F4) | §4 "two substantive checks". 내용의 옳고그름은 판단하지 않는다고 명시 |
| F4 | decisions.tsv 행 요구 범위 | ⚠️ 편차 | 원 절차·스펙 §8은 `src/`·`migrations/` 변경 시 요구. CI-01(추론 결정)이 인프라·스펙 포함 **전 단위**로 확장. 구조 검사인 것은 맞으나 발동 범위가 기준보다 넓다 — 소유자 확인 항목 |
| F5 | 머지 조건 = ci green + policy green + 충돌 없음 | ✅ 충실 | §3(충돌 시 PR 실행 불가), §7. 비저자 PASS 줄 불요(Said, §1)도 명시 |
| F6 | GitHub 승인 리뷰는 조건 아님 | ✅ 충실 | CI-03이 "Require zero approval reviews"로 명시 |
| F7 | Branch protection은 조건 아님 (에이전트 규칙으로 운용) | ⚠️ 편차 | CI-03이 branch protection으로 필수 체크·최신 브랜치 요구·직접/강제 푸시 금지·관리자 적용까지 **설정 강제**로 전환. 문서는 "기존 두 체크의 집행일 뿐"이라 주장하나, 원 절차 §1·§3은 protection을 조건이 아닌 운용 규칙으로 두고 main-green 수동 확인의 한계(탐지≠장벽)까지 명시했다. 강제 자체가 나쁜 건 아니지만 기준과의 차이는 실재한다 |
| F8 | main-green 확인 | ⚠️ 편차 (격상) | 원 절차: 머지 담당의 수동 확인(탐지). 계획: `baseline` 잡으로 CI 내부에 편입 + 출처 검증(워크플로 ID·이벤트·시각·attempt) + CI-04 복구 규칙(실패한 base에서는 후보가 ALL 실행). 문서가 "deliberate refinement"로 스스로 밝힘. 게이트는 여전히 2개이나 절차 강도가 기준보다 높다 |
| F9 | `ci`의 문서 검사는 경로 해당 시만 + 집계 잡 상시 보고 | ✅ 충실 | §3 docs 잡, `ci` 집계는 `if: always()`, 명시적 N/A 스킵만 허용 |
| F10 | pstack 증거 (전 단위) | ✅ 충실 | §6 evidence manifest. 단 manifest 기계장치 자체는 Thickness T6 참조 |

## 2. Tier violations

**없음 (0건).** 전수 grep 확인:

- "Tier"는 3회 등장, 전부 부정·삭제 맥락이다: Said의 "There is no Tier system", §1의 "Remove every Tier classifier/declaration", §8의 "delete Workroom's Tier calculation rather than retaining dormant classifications".
- 경로 기반 Tier 계산, PR의 Tier 선언 요구, Tier별 머지 조건 차등은 어디에도 없다.
- "governance class"도 3회 모두 부정문이다 (CI-01 "No path computes a governance class", CI-04 "creates no governance class", §9 "without inventing governance categories").
- CI-01·CI-03·CI-04 같은 "추론 결정"이 새 게이트 종류를 만들지 않는지 확인했다 — 셋 다 기존 `ci`/`policy` 내부의 범위·집행 방식 변경이며, 세 번째 필수 체크나 LLM 판정 게이트는 도입되지 않았다.

## 3. test:affected findings (§5, §6)

| 항목 | 판정 | 근거 |
|------|------|------|
| 의존 그래프 기반 선택 | ✅ | TS import 그래프 + 검토된 의미 엣지(`tests/test-deps.json`). 원 절차 §5가 생성 방식을 미결정으로 남겼으므로 이 선택은 재량 범위 안 |
| 정직한 라벨 ALL / SELECTED n/N / SMOKE | ✅ | §6 표에 각 라벨의 "주장 가능/불가"까지 명시. SELECTED를 전체 PASS로 부르지 않음 |
| 삭제·이름변경 → ALL | ✅ | 알고리즘 3단계, 비런타임 제외보다 먼저 적용, 옛 이름·새 이름 모두 보존 |
| 미매핑 경로 → ALL | ✅ | 6단계: 미매핑·미해결 동적 의존·낡은 맵 전부 ALL |
| 도구체인 파일 → ALL | ✅ | 2단계: 워크플로·선택기·락파일·TS/빌드/테스트 설정·배포 바인딩 |
| diff 실패 → 실패 (SMOKE 폴백 금지) | ✅ | 1단계 "A failed diff or failed enumeration is a failed run, never SMOKE" |
| main push = 전체 스위트 | ✅ | §3, §5 2단계 |
| 머지 전 main-green 확인 | ✅ (단 F8 격상 주의) | §7 `main-green.mjs` |
| main push concurrency = SHA 단위 | ✅ | §3 concurrency 그룹, 뒤 push가 앞 실행을 취소·대체 못 함 |

누락·위반 없음. 유일한 유의점은 F8뿐이다.

## 4. Roadmap auto-update — supplement point

**현황: 전면 누락.** "roadmap"은 문서 전체에서 0회 등장한다 (grep 확인). 소유자 결정(스펙 §6-7, 14:37)이 계획 작성 이후에 나와서 예상된 누락이다.

**보충 위치:** §2 파일표에 행을 추가하고, §7 뒤에 새 절(가칭 §7.1 "Roadmap graph regeneration")을 신설하는 것이 맞다. `ci`나 `policy` 내부에 넣으면 안 된다 — 로드맵 재생성은 머지 게이트가 아니라 머지 **이후**의 파생 작업이라, 필수 체크 2개 구조를 건드리면 안 되기 때문이다.

**보충 내용의 골자:**
- 신규 워크플로 `.github/workflows/roadmap.yml`: `workflow_run`(ci 완료) + `pull_request: [closed]`(merged) + `push`(main) 이벤트로 발동.
- 로드맵 데이터 파일(단위·의존성 정본)을 읽고, PR의 단위 ID ↔ CI 결과 ↔ 머지 여부로 단위 상태를 전이시켜 그래프 뷰를 재생성.
- 재생성 결과는 봇 커밋으로 되돌리되 커밋 메시지에 `[skip ci]`를 붙여 무한 루프를 막는다 (스펙 §6-7의 전제 그대로).
- 이 워크플로의 실패는 어떤 머지도 막지 않는다 (비게이트 명시).

## 5. Thickness — CUT / COMPRESS (데모 프로토타입 기준)

| # | 대상 절 | 처분 | 사유 |
|---|--------|------|------|
| T1 | §2.1 Builder contracts + "visible blanks" 표 | COMPRESS | 컴포넌트마다 입출력 계약 + 스키마 버전 + 미확정값 표까지 갖춘 manifest 의식은 데모 초과. 계약 자체는 남기고 산출물 manifest 요구는 §6 하나로 합친다 |
| T2 | §3·§7 baseline 상태기계 (MAIN_GREEN / RECOVERY_ALL_REQUIRED / BLOCKED / NOT_APPLICABLE_MAIN / BOOTSTRAP_NOT_ESTABLISHED + 소비 측 조건 검증) | COMPRESS | 5개 상태와 "지원되지 않는 스키마 거부" 규칙은 과하다. main-green 판정 + 실패 시 ALL 복구, 두 가지만으로 같은 안전을 얻는다 |
| T3 | §4 policy 보고서 신선도 장치 (body hash, run/attempt 무효화 규칙, "새 pending attempt가 이전 성공을 무효화") | CUT | 원 절차에 없는 정밀 기계. "최신 실행이 결정한다 + 메타데이터 재조회" 한 줄로 충분 |
| T4 | §7 `main-green.mjs` 출처 검증 (워크플로 ID/경로·이벤트·타임스탬프·run ID·attempt 의미론 전수 검증) | COMPRESS | 원 절차가 스스로 "수동 확인은 탐지일 뿐"이라 밝힌 지점. SHA + 최신 실행 success 확인까지로 줄인다 |
| T5 | §7 엄격 보호 일괄 (up-to-date 강제, 단일 머지 레인, 머지 후 다음 머지 전 전체 실행 대기, 배포 SHA·다이제스트 검증 단락) | CUT/COMPRESS | 데모 협업 규모에 비해 프로세스 기계가 무겁다. F7 편차와도 연결 — protection 강제 자체를 소유자 확인 전까지 보류하면 함께 사라진다 |
| T6 | §6 단위별 `docs/evidence/<unit>/manifest.json` + 스키마 검증 | COMPRESS | 스펙 §8의 pstack 증거 요구는 PR 본문으로 충족 가능하다. 별도 manifest 파일·스키마 검증은 CI가 "연대기·정직성"을 증명하지 못한다고 문서 스스로 인정하는 지점에 기계를 더한 것 |
| T7 | §5 선택기 수용 테스트 11종 + 실행기 대조 (TODO/disabled 회계까지) | COMPRESS | 핵심 음성 케이스(삭제·미매핑·diff 실패·워크플로 수정) 4종만 남긴다. 나머지는 데모 이후 과제 |
| T8 | §8 부트스트랩 수용 시연 10개 항목 + §3 bootstrap 단계별 static N/A 규칙 | COMPRESS | B1/B2 2단계 설치 자체는 신뢰 base의 닭-달걀 문제 때문에 필요하다. 단 시연 목록은 핵심 4개(정상 통과, 빈 blast 실패, 행 누락 실패, 신뢰 검사기 불변)로 줄인다 |

유지해야 할 두께(과잉 아님): §4의 PR 코드 미실행 규칙, §5의 fail-closed 확대 규칙, §6의 라벨 정직성 표. 이 셋은 간소화 절차의 본질이라 데모에서도 비용 대비 가치가 있다.

## 6. 요약 수치

- Fidelity: 충실 7건 (F1·F2·F3·F5·F6·F9·F10), 편차 3건 (F4·F7·F8 — 전부 문서가 스스로 밝힌 추론/정련)
- Tier violations: **0건**
- test:affected: 9개 점검 항목 전부 통과
- Roadmap: 누락 확정, 보충 위치 = §2 파일표 + §7 뒤 새 절, 신규 `roadmap.yml` (비게이트)
- Thickness: CUT/COMPRESS 8건 (T1–T8)
