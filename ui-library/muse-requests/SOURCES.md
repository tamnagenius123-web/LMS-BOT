# 출처와 라이선스

이 폴더는 워크룸에서 muse가 요청한 **코드 형태 UI 레퍼런스**를, X 좋아요 수집과 겹치지 않게 로컬로 만든 것입니다. GitHub `tamnagenius123-web/LMS-BOT`에 올리지 않았습니다.

## 출발 코드

- dots 시드 3종: 워크룸 메시지 513c78f9, 425abba4, 320777f1 (2026-11-29 14:18 KST). 복원본은 `../dots-seed/`.
- 토큰(캔버스·잉크·액센트·경고 색, 14px 반경, 시스템 폰트)을 확장 갤러리가 이어 받았습니다. HTML/CSS/JS와 한글 문구는 새로 작성했습니다.

## 패턴 영감 (코드 원문 비포함)

USWDS 컴포넌트 카탈로그: https://designsystem.digital.gov/components/overview/

| 패턴 | 공식 페이지 | 이 폴더의 화면 |
|---|---|---|
| Alert, Site alert | https://designsystem.digital.gov/components/alert/ , https://designsystem.digital.gov/components/site-alert/ | 확정 휴강, 비용 상한, 재인증 |
| Collection, Tag, Button group | https://designsystem.digital.gov/components/collection/ , https://designsystem.digital.gov/components/tag/ , https://designsystem.digital.gov/components/button-group/ | 과제 목록, 캘린더 행, 필터 |
| Process list, Step indicator | https://designsystem.digital.gov/components/process-list/ , https://designsystem.digital.gov/components/step-indicator/ | 복습 단계, 로그인 동선 |
| Accordion | https://designsystem.digital.gov/components/accordion/ | 근거 보기 (`details`) |
| Card | https://designsystem.digital.gov/components/card/ | 출석 대비 카드, 과목 수집 행 |
| Form, Text input, Button | https://designsystem.digital.gov/components/form/ , https://designsystem.digital.gov/components/text-input/ , https://designsystem.digital.gov/components/button/ | 승인 대화상자, 읽음 체크 (학교 로그인 폼은 그리지 않음) |
| Header, In-page navigation | https://designsystem.digital.gov/components/header/ , https://designsystem.digital.gov/components/in-page-navigation/ | 갤러리 헤더·목차 |
| Summary box | https://designsystem.digital.gov/components/summary-box/ | 스터디 한 줄 요약 |

USWDS 자체 라이선스: CC0 및 별도 예외, https://github.com/uswds/uswds/blob/develop/LICENSE.md . 이 폴더는 USWDS 패키지, 클래스명, 로고, 제3자 폰트/아이콘을 포함하지 않습니다.

## 도메인 계약 (문서, 코드 아님)

읽기만 했습니다. 레포를 바꾸지 않았습니다.

- 스펙: `docs/spec/SPEC_DRAFT_v2.md`, `docs/spec/CONTEXT_MAP.md` (main)
- 설계 정본: `docs/design/DESIGN.md` 커밋 `e3cddf4d34e380761c426c114b7a79edd1029784` (§2.4 게이트, §4.2 출처 상태, §6 로그인·인수·출석, §8 캘린더·영상-only, §11 수용 조건)
- `AGENTS.md` 도메인 불변식: 본문 판정, ‘출석’ 표시, 제출은 사용자, 근거 추적
- 워크룸 분석 a8e25917 (dots) / 접수 702c96a2 (muse): 원본·파생·확정 구분, 부분 성공 합류, 타임코드 readback

실계정, 학번, 시간표 원문, 자격증명은 샘플에 넣지 않았습니다.

## 하지 않은 일

- X·Instagram·Threads UI 조사 파일을 여기로 복사하지 않음 (`docs/design/ui-research/` 및 다른 워커의 `css/`·`js/`·`react/`와 분리)
- LMS-BOT 레포 PR, 배포, 결제, 룸 게시 없음
