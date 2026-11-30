---
x-lms-scope: inventory-only
---
# v3 웹 앱 구조 — `apps/web`에 시안 A–D를 옵션으로

상태: **draft** (COLLABORATION 설계 산출물 생애주기). 소유자 지시(2026-11-29): "main으로 올리고 최종화면을 실제 앱으로 붙여줘. 옵션 a,b,c,d로 해서".

이 문서는 실제로 지은 것을 적는다. 기준은 2026-11-30 마스코트·연결 통합 단위다 (HEAD `9b25550` 위 작업 트리). 앞선 통합 단위(HEAD `d5f1bb1`)에서 바뀐 것은 아래 '이번 라운드에 바뀐 것'에 있다.

## 목표

`apps/web`은 오프라인 학생 앱이고, 결과물은 단일 `dist/index.html`이다. 이 앱을 v3 워크스페이스로 바꿨다. 시안 A·B·C·D는 앱 안에서 고르는 **옵션 a–d**로 함께 실었다. 넷 다 동작하며, 최종 선택은 소유자가 한다.

**지켜야 할 기존 기능.** 하나라도 빠지면 회귀다. 아래 기능은 모두 core가 맡고 네 옵션이 같이 쓴다.
- 자료 추가: 공지나 강의노트를 붙여넣으면 `analyzeMaterial`이 날짜 후보와 읽기 단위를 만든다. 확인이 필요한 날짜는 표시한다.
- 원문 보기: 근거 구간을 원문 오프셋대로 강조한다.
- 읽기 진도 표시.
- 자료함 페이지 나눔.
- 수집 시연: 빌드 때 `scripts/export-demo-readback.ts`가 넣는 `DemoReadback`을 보여준다.
- `localStorage` 접두사 `lms-bot.v1.`.
- 옛 접두사의 1회성 멱등 이전.
- 저장 실패 경고.
- 다른 탭과의 `storage` 이벤트 동기화.

## 사용법

```sh
pnpm install
node apps/web/build.mjs          # apps/web/dist/index.html 한 파일 (스크립트, 옵션 CSS 4벌, 수집 시연 readback 인라인)
open apps/web/dist/index.html    # 파일로 열면 워크스페이스 미리보기가 바로 뜬다. 서버가 필요 없다
```

- 진입점은 main의 LIVE-01B를 따른다: 게이트웨이가 서빙하는 일반 주소는 학생 실제 시간표(`src/student-live.ts`)를 열고, 합성 데이터로 도는 이 워크스페이스(옵션 a–d)는 `?mode=preview` 또는 `file:`에서만 뜬다. 합성 데이터를 실제처럼 보이지 않게 하는 진실성 규칙이다 (결정 행 270).

- 서체는 jsDelivr에서 받는다. 오프라인에서는 시스템 서체로 대체되고, 기능은 그대로다.
- 빌드 결과는 약 1.60 MB다 (2026-11-30 04:10 KST 측정, 1,601,250 B). 마스코트 6장(256px WebP, data URL 약 80 KB)이 들어 있다.

**옵션.** 오른쪽 아래 옵션 칩에서 새로고침 없이 바꾼다. C는 데스크톱에서 칩을 사이드바 아래에 둔다.
- 결정 순서는 `?ui=a|b|c|d` → 저장된 선택(`lms-bot.v1.ui`) → 기본값 **c**다.
- 같은 칩 안에 '모션 줄이기'와 '검토 상태' 선택이 있다.

**화면 주소.** 해시로 정한다.

| 해시 | 화면 |
|---|---|
| `#today` | 오늘 (기본) |
| `#board` | 보드 |
| `#notes`, `#notes/<노트 id>` | 노트 (예: `#notes/lec13`, `#notes/study`) |
| `#calendar`, `#calendar/week`, `#calendar/month`, `#calendar/plan` | 캘린더 |
| `#courses` | 과목 |

**검토용 주소 인자.** 이번 로드에만 적용된다.

| 인자 | 값 | 무엇을 바꾸나 |
|---|---|---|
| `?state=` | `auth` | 6과목 모두 인증 대기. 새 항목은 모름, 지난 수집 기준이다 |
| | `empty` | 오늘 끝. 6과목 수집됨, 새 항목 0 |
| | `loading` | 수집 중. 끝난 수집의 시간·비용은 보이지 않는다 |
| | `error` | 6과목 모두 실패. '07:30 수집 — 6과목 모두 못 읽었어요'가 첫 필요 항목이다 |
| `?theme=` | `light`, `dark` | 테마 |
| `?motion=` | `reduced` | 모션 줄이기 |
| `?drop=` | `0`, `1` | 아침 드롭: `0`은 건너뛰기, `1`은 항상 재생 |

예: `dist/index.html?ui=a&state=auth#calendar`

**로컬 화면 검사.** CI 밖에서 돌린다. Playwright와 Chromium이 필요하다.

```sh
NODE_PATH=$(npm root -g) node apps/web/scripts/check.mjs <screenshot-dir> \
  [--options a,b,c,d] [--views today,board,notes,calendar,courses] [--port 8931] [--no-build]
```

빌드한 뒤 `dist/index.html`을 127.0.0.1에 띄운다. 옵션 × 화면마다 다음을 찍는다.
- 1440 라이트, 390 라이트, 1440 다크
- `?state=auth`: 오늘·캘린더 화면, 두 폭 모두
- 모션 줄이기: 오늘·보드 화면

- 옵션마다 오늘 화면에서 연결 입구 경로를 1440·390 두 폭으로 한 번씩 연다.

옵션 넷 × 화면 다섯이면 84장, 연결 경로 8개를 더해 92개 렌더다. 무엇을 검사하는지는 아래 '검증'에 있다. 실패가 하나라도 있으면 종료 코드는 1이다.

## 모듈 배치

```
apps/web/
  index.html            최소 셸: <div id="app">, 공용 대화상자 3개(자료 추가·원문 보기·자료함), 연결 대화상자와 떠 있는 '연결' 버튼,
                        데모 readback 슬롯, 알림 영역, 저장 경고(닫기 버튼)
  build.mjs             esbuild 번들 하나. 옵션 CSS는 css-text 플러그인으로 문자열로 묶는다 (@import·woff2는 dataurl, https는 외부)
  scripts/check.mjs     로컬 화면 검사 (CI 밖)
  src/main.ts           부트스트랩만: boot({ fixtures, options: [a, b, c, d], baseCss, readback })
  src/material.ts       그대로 (tests/web-material.test.ts)
  src/demo.ts           수집 시연 렌더러 (ctx.ui.renderReadback). 행 클래스는 lms-rb-*
  src/connections.ts    main의 BK05.2 연결 화면 모델·렌더러 (tests/web-connections.test.ts). 클래스는 lms-conn__*
  src/connections-shell.ts(.css)  연결 대화상자를 옵션 호스트 밖에 붙인다. 대화상자의 유일한 주인
  src/core/types.ts     계약 타입의 유일한 정의 (OptionUI, AppContext, Actions, ViewModel, BoardOp, NoteOp, Proposal …)
  src/core/fixtures.ts  합성 데모 이야기 (6과목, 인증 대기 1, 실패 1, 휴강, 영상 공지, D-1, 보드·노트·에이전트 대본)
  src/core/model.ts     순수 함수: fixtures + AppState + 자료 분석 + readback → ViewModel. 검토 상태(?state=)도 여기서 만든다
  src/core/store.ts     localStorage 어댑터: 접두사, 이전, 쓰기 실패 경고, 탭 동기화
  src/core/actions.ts   순수 리듀서(보드·노트 op와 역연산, 에이전트 제안 수락/하나씩/거절/턴 되돌리기) + 부수효과 래퍼
  src/core/motion.ts    모션 토큰(EASE, DUR, SPRING, STAGGER), 모션 줄이기, animate/exit/flip 도우미
  src/core/switcher.ts  옵션 호스트(unmount → CSS 교체 → mount)와 A·B·C·D 칩
  src/core/context.ts   store → state → model → AppContext 연결, 해시 라우팅, 공용 대화상자
  src/core/dialogs.ts   자료 추가·원문 보기·자료함 대화상자
  src/core/mascot.ts    마스코트 DOM 도우미: mascotEl(view, size), setMascot(img, view)
  src/core/mascot/      포즈 6장(256px WebP)과 art.ts. art.ts는 context.ts만 import한다 (DOM 없는 모델·테스트는 그림을 읽지 않는다)
  src/core/base.css     옵션 밑에 늘 깔리는 층: 대화상자, 칩, 저장 경고, 마스코트 등장, 연결 버튼 도킹, readback의 중립 모양
  src/options/<id>/     옵션 a–d. index.ts(OptionUI), app.ts(옵션 내부 상태), shell·today·board·notes·calendar(·courses·overlays).ts,
                        kit.ts(DOM·모션 도우미), style.css + css/(fonts·app·today·board·notes·calendar …)
tests/web-model.test.ts, web-store.test.ts, web-actions.test.ts, web-mascot.test.ts   DOM 없는 core 테스트 (pnpm test)
```

옵션 크기 (TS / CSS 줄 수, 2026-11-30 04시): a 3,047 / 1,596 · b 3,336 / 1,775 · c 3,335 / 1,741 · d 3,925 / 1,833. core TS는 2,316줄이다.

## 옵션 a–d

| 옵션 | 이름 | 시안 | 디스플레이 / UI / 숫자 서체 | 심사 평균 (3인) |
|---|---|---|---|---|
| a | 드롭 | A | 파셜산스 / Wanted Sans Variable / Wanted Sans 1000 | 7.5 |
| b | 스튜디오 | B | Y이드스트릿체 / 아스타산스 / 모노플렉스 KR | 6.17 |
| **c** | **크롬 (기본값)** | C | 기후위기-한글 VF / SUIT Variable / DEPARTURE_MONO + 갈무리11(숫자·라틴만) | **7.67** |
| d | 놀이터 | D | 춤추는사람들 VF / Pretendard Variable / 춤추는사람들 DANC 100 | 7.33 |

**기본값 c.** 운영 기본값 c는 소유자 결정이다 (`decisions.tsv` 2026-11-30 00:41 KST 행, PR #160). 계약이 정한 심사 결과도 같은 답을 냈다. A·B·D는 옵션 칩과 `?ui=`로 계속 쓸 수 있다.
- 3인 평균 overall은 C 7.67 (7.5 · 7.5 · 8), A 7.5 (8 · 7 · 7.5), D 7.33 (7 · 8 · 7), B 6.17 (6.5 · 6.5 · 5.5)이다. 원문은 [`JUDGING.md`](JUDGING.md)에 있다.
- JUDGING.md는 C를 기본값으로 쓸 조건을 달았다: 픽셀 서체는 숫자와 LCD 패널에만 둔다. 통합 단위에서 이 조건을 맞췄다.
  - c의 갈무리11 `@font-face`에 `unicode-range`(라틴·숫자·기호)를 걸었다. 그래서 한글은 같은 서체 스택의 다음 서체인 SUIT로 그려진다.
  - 렌더된 DOM을 CDP `getPlatformFontsForNode`로 다시 읽었다. 갈무리11이 그리는 글자는 공백·숫자·라틴·기호뿐이다.

**네 옵션이 같이 따르는 것.**
- 보드는 첫 프레임에서 100%로 연다. 전체 맞춤은 학생이 고를 때만 한다 (`1` 키, 맞춤 버튼).
- 오늘 화면의 '지금 필요해요' 띠는 `data-lms-region="needs"`를 달고, 높이는 160px 이하다.
- 출석은 어느 화면에도 없다.

## 계약

**`OptionUI`**: `{ id, name, css, connectionsEntry?, mount(root, ctx), unmount() }`. `connectionsEntry`는 아래 '연결 입구'에 있다.
- 옵션은 `ctx.model`로만 읽고 `ctx.actions`로만 바꾼다. 옵션끼리는 서로 import하지 않는다.
- `unmount()`는 자기가 단 리스너·타이머·문서 노드를 모두 걷는다.
- core는 옵션이 mount돼 있는 동안만 그 CSS를 `style#lms-option-css`에 넣고, `html[data-option]`을 단다.

**`AppContext`**: `model`(커밋마다 새로 만든다), `subscribe(model, change)`, `route`/`go`/`onRoute`, `actions`, `ui`.
- `change.scopes`는 run, inbox, board, notes, calendar, plan, todos, study, materials, agent, prefs, review 중에서 온다.
- `change.source`는 action, sync(다른 탭), effect(타이머) 중 하나다.
- `ui`는 `announce`, `renderReadback`, `theme`, `reducedMotion`, `openConnections(returnFocus?)`를 준다.
- `model.mascot`은 `{ pose, src, word }`다. 아래 '마스코트'에 있다.

**검토 상태.** core가 ViewModel을 바꿔서 만든다. 옵션은 상태를 꾸며내지 않는다.
- `error`: `NeedKey`에 `retry`가 있다. 6과목이 다 실패하면 그것이 첫 필요 항목이 되고, 목적지는 과목 화면이다. 전부 실패했는데 '필요해요 0'이 나오던 v1의 '거꾸로 된 심각도'를 막는다.
- 끝난 수집의 수치는 끝난 이야기(live·empty)에만 있다.
  - `auth`·`error`·`loading`: `run.window`는 시작 시각만(`07:30:12–`), `run.duration`은 '—'(loading은 '진행 중'), `run.cost`는 '$—'다.
  - 과목도 같다. 이번 수집이 끝내지 않은 과목(인증 대기·대기·수집 중, live 밖의 실패)의 `collectedAt`은 '', `cost`는 '$—'다. live 이야기 자체의 멈춤(텍스트 분석 07:30:58, 금융시장론 07:31:40)은 남는다.
- 활동 기록은 검토 상태가 실제로 한 일만 적는다. live는 이야기의 기록을 쓰고, auth는 '학교 세션 만료 → … 6과목 인증 대기', error는 '학교 서버 응답 없음', loading은 '수집 시작', empty는 '완료 6/6'이다. 인계가 재개되면 '로그인 이어받기 → 재개 · 수집 n/6' 줄이 맨 위에 붙는다.
- 하위 워커(`fleet.subWorkers`)는 자기 과목 상태를 넘지 않는다. 대기·실패·인증 대기 과목의 워커는 '완료'가 아니고, 액션도 없다. 멈춰 둔 워커는 이야기의 설명('10:00 자동 재시도 예약')을 버리고 '과목 {상태} · 시작 전'이라고 쓴다.
- `run.session`은 학교 세션 상태다: `valid`(유효) · `expired`(로그인 필요) · `checking`(확인 중) · `unknown`(모름). 유효는 이번 수집이 한 과목이라도 새로 읽었을 때만이다. 인계 대기는 expired, 인계 확인·수집 중은 checking, 학교 서버가 응답하지 않으면 unknown이다. 옵션은 이 값을 자기 말로만 옮기고 스스로 셈하지 않는다 (a `sessionLine`, b `sessionLine`·`sessionOk`, c `lmsSession`, d `session`이 모두 `run.session`을 switch한다).

**에이전트 동작은 결정론 데모**다. BA10 이벤트가 생기면 같은 액션 자리에 연결한다.
- 제안은 `model.proposals`로 보인다. 아직 결정되지 않은 단계는 보드 항목과 노트 블록에 `pending`으로 투영된다.
- 수락은 한꺼번에 하거나 단계별로 하고, 거절도 같다. 되돌리기는 턴 단위다.
- 일부만 수락한 턴은 활동 기록에 '… 일부 수락 · n/m단계 · 거절 k'로 남는다. 전체 요약을 주장하지 않는다.
- 열린 제안 안에서 턴을 되돌린 뒤 다시 수락한 단계는 같은 턴 번호의 새 기록이 된다 (`TurnRecord.stepIds`). 그래서 다음 되돌리기가 그 단계만 정확히 되돌리고, 되돌린 단계는 n에 세지 않는다.
- 오프라인 앱의 '로그인 이어받기'는 설명과 다음 단계만 보여준다. 자격증명 값은 입력받지도 표시하지도 않는다.

**옵션 칩.**
- 색은 `--lms-switcher-bg` / `--lms-switcher-fg` 토큰에서 온다. 기본값은 `--lms-fg` / `--lms-bg`다.
- '옵션' 글자는 두 테마 모두 inherit + 투명도 .7이다. 밝은 칩 위에 라임 글자가 오는 일이 없다 (소유자 결정 6).
- 탭바가 있는 옵션은 `--lms-switcher-lift`로 칩을 올린다.
- 옵션 CSS가 칩 위치를 옮길 수 있다. c는 데스크톱에서 칩을 사이드바 아래에 두고, 좁은 레일 모드에서는 원래 자리로 돌려놓는다.

**도메인 불변식.**
- 판정 근거는 본문 원문 줄로 남는다 (`sourceId`, `openSource`).
- 출석은 데모에 없다.
- 과제와 시험은 초안까지만 만든다. 제출은 LMS에서 학생이 한다.
- 인증 대기·한도 대기·불확실한 결과를 완료처럼 렌더하지 않는다 (BA10 범위 문구).

## 마스코트

새싹 봇 스티커 6장은 core 자산이다 (`src/core/mascot/*.webp`, 256px, 빌드에 data URL로 인라인). 원본과 규칙은 [`mascot/README.md`](mascot/README.md)에 있다.

**포즈는 core가 정한다.** `model.ts`의 순수 함수 `mascotPose`가 run·인계·필요 항목·과목·받은 수로 고르고, `ViewModel.mascot = { pose, src, word }`로 내보낸다. `word`는 마스코트 옆 상태 칩의 글자다. 위에서부터 먼저 맞는 줄이 이긴다.

| 순서 | 조건 | 포즈 | 칩 글자 |
|---|---|---|---|
| 1 | 6과목이 모두 실패 (`?state=error`) | oops | 오류 |
| 2 | 불러오는 중, 수집 중, 또는 인계를 서버가 확인하는 중 (학생 몫은 끝남) | reading | 작업 중 |
| 3 | 맨 앞 필요 항목이 학생 몫 (로그인 이어받기 · 초안 확인 · 날짜 확정) | waiting-you | 나를 기다림 |
| 4 | 어느 과목을 다시 읽는 중 (재시도) | reading | 작업 중 |
| 5 | 6과목 모두 수집, 필요 항목 없음: 새 항목 0이면 sleepy, 있으면 done | sleepy · done | 완료 |
| 6 | 실패한 과목이 있거나 하나도 못 읽음. '모름'을 솔직하게, 축하하지 않는다 | oops | 부분 완료 (0과목이면 오류) |
| 7 | 그 밖 (맨 앞 항목이 에이전트나 학교를 기다림, 예: 한도) | idle-wave | 완료 · 부분 완료 |

- 검토 상태: live·auth는 waiting-you, empty는 sleepy, loading은 reading, error는 oops, error에서 한 과목 재시도 중은 reading이다.
- live 이야기: 시작 waiting-you(로그인) → '로그인 끝났어요' reading(확인 중) → 재개 waiting-you(초안이 맨 앞) → 초안·날짜 확정 oops '부분 완료'(금융시장론 실패) → 그 과목 재시도 reading.
- 제안이 '재생 중'인 단계는 모델에 없다. 대기 중인 제안은 필요 항목이 아니라서 포즈를 바꾸지 않는다.
- done은 6과목이 모두 수집돼야 나온다. 데모 이야기에서는 금융시장론이 늘 실패하므로 보이지 않는다 (드문 축하 규칙과 맞다).

**도우미** (`src/core/mascot.ts`).
- `mascotEl(view, size, { className })`: `<img class="lms-mascot" data-lms-mascot alt="" aria-hidden="true" data-pose>`를 만든다. 그림은 장식이다.
- `setMascot(img, view)`: 같은 포즈면 아무것도 하지 않는다. 새 포즈면 그림을 바꾸고 등장을 한 번 재생한다.
- 등장은 포즈가 바뀔 때 한 번뿐이다 (스냅 스프링 380ms, 모션 줄이기에서는 150ms 페이드). 다시 그리거나 다른 자리로 옮겨도 다시 재생하지 않는다. 무한 애니메이션은 없다.

**옵션이 지킬 것.**
- 화면당 하나. 오늘 화면(기본·`?state=auth`)에는 정확히 하나, 다른 화면에는 많아야 하나다. check.mjs가 센다.
- `mascot.word`(또는 같은 뜻의 옵션 상태 칩)를 보이는 글자로 옆에 둔다. 마스코트는 상태를 대신하지 않는다.
- 루프·자체 애니메이션을 붙이지 않는다. 그림은 256px라 2배 화면에서 128 CSS px까지 선명하다.

| 옵션 | 자리 (1440) | 자리 (390) | 크기 |
|---|---|---|---|
| a | 상단 에이전트 알약 위 스티커. 조용한 오늘(새 항목·필요 없음)은 '오늘 끝' 빈 상태로 옮긴다 | 오늘: 영수증 줄 + 상태 태그. 다른 화면은 없음 | 40px (빈 상태 96px) · 44px |
| b | 상단 에이전트 상태 칩 (#agentStatus, ⌘J) | 같은 칩 | 28px · 26px |
| c | 상단 에이전트 알약 (#c-think) 왼쪽 끝 | 같은 알약 | 34px · 30px |
| d | 오늘: 히어로 오른쪽 + '에이전트' 캡션과 상태 칩. 다른 화면: 상단 바 | 오늘: 히어로 위 한 줄. 다른 화면은 없음 | 64px · 28px · 40px |

## 연결 입구

main의 BK05.2 연결 대화상자(`src/connections-shell.ts`)는 옵션 호스트 밖에 있고, 그 대화상자의 주인은 셸 하나다. 옵션은 자기 UI 안에 입구를 둔다.

- `OptionUI.connectionsEntry: true`인 옵션이 mount돼 있는 동안 core는 `html[data-connections="docked"]`를 달고, 떠 있는 '연결' 버튼을 숨긴다. 이 표시가 없는 옵션에서는 버튼이 그대로 보인다. 지금은 넷 다 도킹한다.
- 입구는 `ctx.ui.openConnections(returnFocus?)`를 부른다. core는 셸의 버튼을 눌러 대화상자를 연다 (버튼이 숨어 있어도 된다). 닫으면 초점은 `returnFocus`로, 없으면 부를 때 초점이 있던 컨트롤로 돌아간다. ⌘K처럼 부르기 전에 사라지는 컨트롤은 `returnFocus`를 넘긴다.
- 검사용 표시: 입구 컨트롤은 `data-lms-connections`를 단다. 폰 패널처럼 입구가 화면에 없을 때 그것을 여는 컨트롤은 `data-lms-connections-via`를 단다.
- 대화상자 안의 클래스는 `lms-conn__*`뿐이다. 라이브러리의 `.event{position:absolute}`와 옵션의 `.panel` 규칙이 행을 겹쳐 쌓던 문제(V-05, V-F01)를 이름으로 끊었다. 수집 시연 행도 같은 이유로 `lms-rb-*`다 (V-F05).

| 옵션 | 1440 입구 | 390 경로 |
|---|---|---|
| a | 사이드바 계정 줄 (#acct, '연결 ›'). ⌘K '연결', 에이전트 패널 머리, 과목 머리에도 있다 | 상단 에이전트 버튼 (#agent-btn) → 패널 머리 '연결' |
| b | 사이드바 계정 줄 (button.account, '연결' 칩). 보드 레일에서는 아이콘 버튼. ⌘K에도 있다 | 상단 상태 칩 (#agentStatus) → 패널 '연결 열기' |
| c | 사이드바 계정 줄 (#c-acct). 보드 레일에서는 아바타 + '연결' 캡션. ⌘K, 설정 패널에도 있다 | 상단 에이전트 알약 (#c-think) → ⌘J 패널 머리 '연결' |
| d | 사이드바 계정 줄 (#d-acct, 셰브런). ⌘K에도 있다 | 상단 에이전트 버튼 (#d-think) → 패널 '연결 열기' |

## 서체

눈누 웹폰트 코드(jsDelivr)로만 받는다. 오프라인에서는 시스템 서체로 대체된다.
- a는 시안의 LevelUp 태그 셀프 호스팅 서브셋(8 KB)을 뺐고, jsDelivr 원본(845 KB)을 쓴다.
- c는 Moneygraphy-Pixel(라이선스에 '저작권자 확인' 단서)을 갈무리11 Bold(OFL)로 바꿨다. 갈무리11은 위에 적었듯 숫자·라틴·기호만 그린다.
- 서브셋과 셀프 호스팅은 후속 단위로 남긴다. 대상은 Nelna 2.9 MB, Wanted Sans 1.26 MB, D의 Pretendard·Dance VF다.
- 파셜산스·넬나·LevelUp 라이선스는 대회 배포 전에 소유자가 확인한다.

## 핫 파일 규칙

- `src/main.ts`, `build.mjs`, `index.html`, `src/core/**`, `scripts/check.mjs`, `tests/web-*.test.ts`는 한 번에 한 작성자만 고친다. 기반 단계에서는 기반 작성자가, 통합 단계에서는 통합자가 맡았다.
- 옵션 호스트 밖의 공용 층 `src/demo.ts`, `src/connections.ts`, `src/connections-shell.ts(.css)`도 같은 규칙을 따른다. 이번 단위에서는 통합자가 클래스 이름만 바꿨다.
- 옵션 작성자는 자기 `src/options/<id>/`만 고친다. 코어 변경이 필요하면 요청으로 남긴다. 통합자는 여러 옵션에 걸친 검사 실패를 고칠 때만 옵션 폴더를 작게 고친다 (이번 단위: 입구 검사 속성, 죽은 대화상자 보호 규칙 삭제).
- 계약 타입은 `src/core/types.ts` 한 곳에서만 정의한다.

## 검증

명령:
- `pnpm typecheck` (루트 tsconfig가 `apps/**/*.ts`를 포함한다)
- `pnpm test`
- `node apps/web/build.mjs`

CI(`.github/workflows/ci.yml`)도 이 세 가지를 돌린다.

`scripts/check.mjs`가 렌더마다 검사하는 것:

| 검사 | 실패 조건 |
|---|---|
| console | 콘솔 오류나 페이지 오류가 났다 |
| hangul | 보이는 한글이 12px보다 작게 그려진다. 계산된 글자 크기에 화면 배율을 곱해서 잰다: 조상들의 `transform`·`scale`·`zoom`, SVG는 screen CTM |
| hscroll | 1440과 390 모두에서 `scrollWidth > innerWidth` |
| needs | 오늘 화면(기본·`?state=auth`)에 `[data-lms-region="needs"]`가 없거나 160px보다 높다 |
| css | 옵션 CSS를 끈 화면과 픽셀 차이가 2%에 못 미친다 |
| motion | 모션 줄이기에서 무한 애니메이션이 아직 돈다 |
| mascot | 오늘 화면(기본·`?state=auth`)에 보이는 `[data-lms-mascot]`가 정확히 1개가 아니다. 다른 렌더에서는 2개 이상이다 |

옵션마다 오늘 화면, 1440·390에서 새 페이지로 한 번씩 검사하는 것:

| 검사 | 실패 조건 |
|---|---|
| connections | 도킹한 옵션(`html[data-connections="docked"]`)에서 떠 있는 '연결' 버튼이 보인다. 또는 `[data-lms-connections]` 입구(화면에 없으면 `[data-lms-connections-via]`를 먼저 누른다)를 실제 마우스로 눌러도 `#lms-connections-dialog`가 열리지 않는다 (Playwright 실행 가능성: 보이고, 덮이지 않음). 또는 대화상자 안 글자 조각이 겹치거나, 버튼 중심을 hit-test하면 다른 요소가 잡히거나, Esc로 닫히지 않는다. 도킹하지 않은 옵션은 떠 있는 버튼이 보이고 같은 일을 해야 한다 |

2026-11-30 마스코트·연결 통합 결과 (HEAD `9b25550` 위 작업 트리, node v22.23.5, 04:10 KST 무렵):
- `pnpm typecheck` 깨끗, `pnpm test` 573/573 (이번 단계 전 567), 빌드 1,601,250 B.
- `check.mjs` 92/92 깨끗 (렌더 84 + 연결 경로 8).
  - 마스코트: 오늘은 네 옵션 모두 1440·390, 기본·auth·다크·모션 줄이기에서 1개다. b·c는 모든 렌더에서 1개, a·d는 390의 보드·노트·캘린더·과목에서 0개(상단 바에 자리가 없음)다.
  - 연결: 네 옵션 모두 도킹했고 떠 있는 버튼은 숨었다. 1440은 사이드바 계정 줄, 390은 상단 에이전트 컨트롤을 거쳐 패널 안 입구로 연다. 대화상자 글자 겹침 0, 버튼 hit-test 실패 0.
- 필요해요 띠 높이 (변화 없음):

| 옵션 | 1440 | 390 |
|---|---|---|
| a | 149px | 147px |
| b | 112px | 124–126px |
| c | 144px | 106px |
| d | 100–102px | 66px |

- 음성 대조: 빌드 결과(`dist/index.html`, git 밖)에 고장을 하나씩 넣고 `--options c --views today --no-build`로 돌렸다. 다섯 다 FAIL이 났고, 다시 빌드해 sha256이 같은 것을 확인했다.

| 넣은 고장 | 결과 |
|---|---|
| 마스코트 숨김 | 오늘 4렌더 mascot:FAIL (0개) |
| 마스코트 하나 더 | 6렌더 mascot:FAIL (2개) |
| 도킹 중 떠 있는 버튼 보임 | 연결 2경로 FAIL (floating true) |
| 입구 클릭 삼킴 | 연결 2경로 FAIL (대화상자 안 열림) |
| 대화상자 행을 absolute로 | 연결 2경로 FAIL (겹침 93·101, hit-test 실패 1) |

- 시연 경로 투어 (1440, 실제 클릭, 확인은 `lms-bot.v1.*` 저장값으로): 오늘 → 원문 보기(근거 구간 강조) → 로그인 이어받기 (마스코트 waiting-you → reading → waiting-you, '재개됨') → 받은 항목을 노트로 (`clip-i6` ← `n-ta-room`) → 보드 정리 맡기기 → 모두 수락(프레임 fa, 화살표 ag1·ag2) → 되돌리기(b2.x 64로 정확히 복원) → 정리 맡기기 → 하나씩 한 단계만 남기고 나머지 거절 → 노트에서 클립 확인. 네 옵션 8단계 모두 통과, 콘솔 오류 0.
- core 수정의 실제 브라우저 확인: 옛 접두사 키 40개가 첫 로드에서 모두 옮겨졌다 (남은 것 0). 수집 시연 행은 `position: static`, 옵션 a 과목 화면에서 겹침 0. 저장 경고는 390에서 358px 폭이고 닫을 수 있으며, 닫은 뒤 상단 바 컨트롤(a 자료 추가, b·c·d 에이전트 컨트롤)이 눌린다. auth·loading·error의 에이전트 방에 '1분 36초'·'$0.22'·'07:31:48'이 없다.

앞선 통합 단위(HEAD `d5f1bb1`, 2026-11-30 00시대): typecheck 깨끗, `pnpm test` 307/307, 빌드 1,478,771 B, `check.mjs` 84/84. 그때 검사를 강화하자 a·b·c 보드가 61–91%로 열려 실패했고, 세 옵션 모두 100%로 열도록 고쳤다.

최종 스크린숏은 [`app-shots/<옵션>/`](app-shots/)에 있다 (이번 단위로 다시 찍었다).
- 다섯 화면 모두 1440
- 오늘·노트는 390과 1440 다크도
- 오늘·캘린더는 `?state=auth` 두 폭
- 팔레트 압축 PNG

## 이번 라운드에 바뀐 것

검증 에이전트의 발견(V-·V-F·V-DEF 번호)을 옵션 작성자와 통합자가 나눠 고쳤다. 근거는 `decisions.tsv` 2026-11-30 04시 행에 있다.

**마스코트.** core 자산·포즈 함수·도우미를 core 작성자가 만들고, 네 옵션이 각자 상태 칩 옆 한 자리에 붙였다 (위 '마스코트'). check.mjs가 화면당 개수를 센다.

**연결 입구.** 네 옵션 모두 `connectionsEntry: true`로 떠 있는 버튼을 걷고 자기 입구를 둔다 (위 '연결 입구'). 떠 있는 버튼이 사이드바 계정 줄과 본문을 덮던 문제(V-F04, V-DEF-12, V-06)가 함께 사라졌다.

**core (통합자).** 모델·액션 수정은 빨간 테스트를 먼저 남기고 고쳤다.
- 옛 접두사 이전이 Chromium에서 키를 건너뛰고 읽음 진도를 잃던 문제 (V-F03): 쓰기 전에 키 목록을 한 번 읽는다. 쓰기마다 순서가 바뀌는 가짜 저장소 테스트가 40개 중 38개만 옮기는 것을 잡았다.
- 열린 제안 안에서 턴을 되돌린 뒤 수락한 단계가 되돌린 턴에 붙어 다시 되돌릴 수 없던 문제 (V-11).
- auth·error·loading·empty의 활동 기록이 '6과목 수집 · 부분 성공 4/6'을 말하던 문제 (V-07).
- 끝나지 않은 수집에 끝난 수집의 시간·비용이 붙던 문제 (V-08).
- 멈춘 하위 워커가 '10:00 자동 재시도 예약'을 계속 말하던 문제 (d 요청).
- 학교 세션 상태 `run.session` (a·b·c·d 요청, V-15).
- 연결 대화상자와 수집 시연 행의 클래스 이름을 `lms-conn__*`·`lms-rb-*`로 바꿨다 (V-05, V-F01, V-F05). a·b·c가 각자 넣었던 대화상자 보호 규칙은 죽은 코드가 되어 지웠다.
- 저장 경고를 폭 전체로 펴고 닫기 버튼을 달았다 (V-F06).
- `openConnections(returnFocus?)` (a·c 요청).
- core 대화상자·칩의 초점 링을 라임에서 글자색으로 바꿨다 (c 요청, 소유자 결정 6).
- 각 옵션 입구에 검사용 `data-lms-connections`·`data-lms-connections-via`를 달았다 (마크업 속성만).

**옵션 (각 작성자).**
- a: 포커스된 '되돌리기'에서 Enter가 제안 전체를 수락하던 문제 (V-01), 폰 검토 바가 화면 밖으로 나가던 문제 (V-DEF-02), 학생이 누른 뒤 에이전트가 2.3초 더 움직이던 문제 (V-DEF-04), error에서 '세션 유효' (V-15).
- b: 포커스된 '거절'에서 Enter가 수락하던 문제 (V-02), 1100px 이하에서 데모 표시가 숨던 문제 (V-12), '예약됨' 표기 (V-14), '세션 모두 유효' (V-15), 커서가 순간이동하던 문제와 정리 4.5초 예산 (V-DEF-03), 반투명 상단 바 (V-DEF-08), 하나씩의 단계 버튼이 화면 밖 (V-DEF-09), '정리 완료' 오표기 (V-DEF-10), 계획 라벨 겹침 (V-DEF-11), 11.5px 태그 (V-DEF-14).
- c: 다크에서 밝은 칩 위 라임 글자 (V-04, V-DEF-07), 칩이 연결 버튼을 덮던 문제 (V-06), 인계 확인 전에 '확인됨'을 보이던 문제 (V-09), error의 '세션 유효' (V-15), 누른 뒤 1.85초 더 움직이던 문제 (V-DEF-05), 연결 라벨이 카드를 덮던 문제 (V-DEF-06).
- d: 포커스된 '거절'·'✕'에서 Enter가 수락하던 문제 (V-03), 에이전트 방의 실행 중 단계 표시 (V-10), '예약됨' (V-14), 보드를 100%로 열기 (V-F07, V-DEF-15), 수락 뒤 라벨 겹침 (V-DEF-13), 넘긴 유령 글자가 새로고침 뒤 돌아오던 문제 (V-DEF-15).

## 남은 것

core 요청 가운데 이번 통합에 넣지 않은 것이다. 근거는 `decisions.tsv` 2026-11-30 행에 있다.

**후속 단위.** 저장 스키마, 계약, 제품 결정 가운데 하나 이상이 필요하다.
- `notes.create`와 페이지 단위 NoteOp. 지금 store는 fixture 노트 id만 읽는다. c의 '새 페이지'와 d의 '+'가 이것을 기다린다.
- 보드 시점과 옵션별 UI 상태의 저장. 학생이 넘긴 에이전트 제안의 영구 기록(d 요청 `agent.passed`)도 여기에 든다. 지금 d는 탭 단위 sessionStorage에 둔다.
- `settings` 경로 (D의 설정 화면 이식). 세 심사위원이 모두 요청했다. 연결 대화상자는 이제 네 옵션 안의 입구에서 열린다.
- `plan.rejectAgent`, 캘린더 학습 블록 수락·제거.
- 수락한 에이전트 턴을 새로고침 뒤에도 보존하기.
- 과목별 단계 시각과 인계 확인 진행, 세션별 확인 진행 (c 요청: LMS와 강의 영상 서버를 하나씩). BA10 이벤트가 필요하다.
- 복습 노트 초안의 '아직 없음' 상태 (V-13). loading·auth·error에서도 07:32 초안이 확정할 수 있는 초안으로 보인다. core가 '이번 수집에서 초안이 만들어졌는가'를 내고 네 옵션이 빈 상태를 그려야 닫힌다. 한쪽만 고치면 화면은 그대로다.
- 새 제안 종류 (board-link·board-summarize).
- 월 보기 데이터.
- `BoardItemView` 크기와 `Block.body`.
- 사용자 자료의 날짜를 캘린더 후보로 투영하기.

**거절.**
- `?state=auth`에서 인계 시트를 자동으로 연다: 필요해요 띠와 '지난 수집 기준' 표시를 가린다.
- 옵션 칩 도킹 API: 호출자가 하나뿐이고 CSS 훅으로 충분하다.
- `agent.propose()` 알림 지연: a·b·c가 동기 반영에 기댄다.
- `WeekEventView.note`, `RunView.since`: `ClassView.note`와 `run.label`·`staleAt`로 이미 있다.
- 대기 시간 틱: 결정론 데모 시계와 어긋난다.
- `inbox.sendToCalendar`: 영상에서만 나온 항목은 이미 날짜 후보 `c1`로 캘린더에 있다.
- base.css 초점 링의 라임 후광 (c 요청의 절반): core는 글자색 링만 둔다. 후광은 옵션의 목소리라 c가 자기 CSS에 둔다.

**관찰만 하고 넘긴 것.**
- 칩 낱말: `mascot.word`는 마스코트 README의 '부분 완료', `run.verdict`는 '부분 성공'이다. 한 옵션 안에서 둘을 나란히 두지 않는다. 낱말을 하나로 맞출지는 소유자가 정한다.
- done 포즈는 데모 이야기에서 나오지 않는다 (금융시장론이 늘 실패). 테스트에서만 닿는다.
- 옵션 a의 인계 시트는 core가 확인 중일 때 'LMS ✓'를 먼저 보인다 (투어 스크린숏). c가 V-09로 고친 것과 같은 종류라 a 단위로 넘긴다.
- 옵션이 mount 중에 `openConnections()`를 부르면 셸이 아직 없어 콘솔 오류가 난다 (main.ts가 boot 뒤에 셸을 붙인다). 입구는 클릭 처리기에서만 부른다.

**옵션별로 남은 것.**
- c: 계획 작업을 하나씩 거절하는 기능 (C15). `plan.rejectAgent`를 기다린다.
- c: 오늘 '오늘 끝' 빈 상태에 큰 sleepy 마스코트를 둘지 (README는 빈 상태에서만 크게를 허용). 화면당 하나 규칙 때문에 알약 마스코트를 숨겨야 해서 소유자·디자인 결정으로 넘긴다.
- d: 서체 서브셋과 preload (D16). 서체 단위로 넘긴다.
- 넷 다: 390에서 떠 있는 옵션 칩이 본문 일부를 덮는다. 소유자가 옵션을 고르면 칩을 걷는다.
