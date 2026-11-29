# v3 웹 앱 구조 — `apps/web`에 시안 A–D를 옵션으로

상태: **draft** (COLLABORATION 설계 산출물 생애주기). 소유자 지시(2026-11-29): "main으로 올리고 최종화면을 실제 앱으로 붙여줘. 옵션 a,b,c,d로 해서".

이 문서는 실제로 지은 것을 적는다. 기준은 2026-11-30 통합 단위다 (HEAD `d5f1bb1` 위 작업 트리).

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
open apps/web/dist/index.html    # 파일로 바로 열린다. 서버가 필요 없다
```

- 서체는 jsDelivr에서 받는다. 오프라인에서는 시스템 서체로 대체되고, 기능은 그대로다.
- 빌드 결과는 약 1.48 MB다 (2026-11-30 측정, 1,478,771 B).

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

옵션 넷 × 화면 다섯이면 84장이다. 무엇을 검사하는지는 아래 '검증'에 있다. 실패가 하나라도 있으면 종료 코드는 1이다.

## 모듈 배치

```
apps/web/
  index.html            최소 셸: <div id="app">, 공용 대화상자 3개(자료 추가·원문 보기·자료함), 데모 readback 슬롯, 알림·경고 영역
  build.mjs             esbuild 번들 하나. 옵션 CSS는 css-text 플러그인으로 문자열로 묶는다 (@import·woff2는 dataurl, https는 외부)
  scripts/check.mjs     로컬 화면 검사 (CI 밖)
  src/main.ts           부트스트랩만: boot({ fixtures, options: [a, b, c, d], baseCss, readback })
  src/material.ts       그대로 (tests/web-material.test.ts)
  src/demo.ts           수집 시연 렌더러 (ctx.ui.renderReadback)
  src/core/types.ts     계약 타입의 유일한 정의 (OptionUI, AppContext, Actions, ViewModel, BoardOp, NoteOp, Proposal …)
  src/core/fixtures.ts  합성 데모 이야기 (6과목, 인증 대기 1, 실패 1, 휴강, 영상 공지, D-1, 보드·노트·에이전트 대본)
  src/core/model.ts     순수 함수: fixtures + AppState + 자료 분석 + readback → ViewModel. 검토 상태(?state=)도 여기서 만든다
  src/core/store.ts     localStorage 어댑터: 접두사, 이전, 쓰기 실패 경고, 탭 동기화
  src/core/actions.ts   순수 리듀서(보드·노트 op와 역연산, 에이전트 제안 수락/하나씩/거절/턴 되돌리기) + 부수효과 래퍼
  src/core/motion.ts    모션 토큰(EASE, DUR, SPRING, STAGGER), 모션 줄이기, animate/exit/flip 도우미
  src/core/switcher.ts  옵션 호스트(unmount → CSS 교체 → mount)와 A·B·C·D 칩
  src/core/context.ts   store → state → model → AppContext 연결, 해시 라우팅, 공용 대화상자
  src/core/dialogs.ts   자료 추가·원문 보기·자료함 대화상자
  src/core/base.css     옵션 밑에 늘 깔리는 층: 대화상자, 칩, 저장 경고, readback의 중립 모양
  src/options/<id>/     옵션 a–d. index.ts(OptionUI), app.ts(옵션 내부 상태), shell·today·board·notes·calendar(·courses·overlays).ts,
                        kit.ts(DOM·모션 도우미), style.css + css/(fonts·app·today·board·notes·calendar …)
tests/web-model.test.ts, web-store.test.ts, web-actions.test.ts   DOM 없는 core 테스트 (pnpm test)
```

옵션 크기 (TS / CSS 줄 수, 2026-11-30): a 2,951 / 1,553 · b 3,247 / 1,710 · c 3,234 / 1,721 · d 3,819 / 1,797. core TS는 2,145줄이다.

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

**`OptionUI`**: `{ id, name, css, mount(root, ctx), unmount() }`.
- 옵션은 `ctx.model`로만 읽고 `ctx.actions`로만 바꾼다. 옵션끼리는 서로 import하지 않는다.
- `unmount()`는 자기가 단 리스너·타이머·문서 노드를 모두 걷는다.
- core는 옵션이 mount돼 있는 동안만 그 CSS를 `style#lms-option-css`에 넣고, `html[data-option]`을 단다.

**`AppContext`**: `model`(커밋마다 새로 만든다), `subscribe(model, change)`, `route`/`go`/`onRoute`, `actions`, `ui`.
- `change.scopes`는 run, inbox, board, notes, calendar, plan, todos, study, materials, agent, prefs, review 중에서 온다.
- `change.source`는 action, sync(다른 탭), effect(타이머) 중 하나다.
- `ui`는 `announce`, `renderReadback`, `theme`, `reducedMotion`을 준다.

**검토 상태.** core가 ViewModel을 바꿔서 만든다. 옵션은 상태를 꾸며내지 않는다.
- `error`: `NeedKey`에 `retry`가 있다. 6과목이 다 실패하면 그것이 첫 필요 항목이 되고, 목적지는 과목 화면이다. 전부 실패했는데 '필요해요 0'이 나오던 v1의 '거꾸로 된 심각도'를 막는다.
- `loading`: `run.duration`은 '진행 중', `run.cost`는 '$—'다.
- 하위 워커(`fleet.subWorkers`)는 자기 과목 상태를 넘지 않는다. 대기·실패·인증 대기 과목의 워커는 '완료'가 아니고, 액션도 없다.

**에이전트 동작은 결정론 데모**다. BA10 이벤트가 생기면 같은 액션 자리에 연결한다.
- 제안은 `model.proposals`로 보인다. 아직 결정되지 않은 단계는 보드 항목과 노트 블록에 `pending`으로 투영된다.
- 수락은 한꺼번에 하거나 단계별로 하고, 거절도 같다. 되돌리기는 턴 단위다.
- 일부만 수락한 턴은 활동 기록에 '… 일부 수락 · n/m단계 · 거절 k'로 남는다. 전체 요약을 주장하지 않는다.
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

## 서체

눈누 웹폰트 코드(jsDelivr)로만 받는다. 오프라인에서는 시스템 서체로 대체된다.
- a는 시안의 LevelUp 태그 셀프 호스팅 서브셋(8 KB)을 뺐고, jsDelivr 원본(845 KB)을 쓴다.
- c는 Moneygraphy-Pixel(라이선스에 '저작권자 확인' 단서)을 갈무리11 Bold(OFL)로 바꿨다. 갈무리11은 위에 적었듯 숫자·라틴·기호만 그린다.
- 서브셋과 셀프 호스팅은 후속 단위로 남긴다. 대상은 Nelna 2.9 MB, Wanted Sans 1.26 MB, D의 Pretendard·Dance VF다.
- 파셜산스·넬나·LevelUp 라이선스는 대회 배포 전에 소유자가 확인한다.

## 핫 파일 규칙

- `src/main.ts`, `build.mjs`, `index.html`, `src/core/**`, `scripts/check.mjs`, `tests/web-*.test.ts`는 한 번에 한 작성자만 고친다. 기반 단계에서는 기반 작성자가, 통합 단계에서는 통합자가 맡았다.
- 옵션 작성자는 자기 `src/options/<id>/`만 고친다. 코어 변경이 필요하면 요청으로 남긴다.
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

2026-11-30 통합 결과 (node v22):
- typecheck 깨끗, `pnpm test` 307/307, 빌드 1,478,771 B.
- `check.mjs` 84/84 깨끗.
- 필요해요 띠 높이:

| 옵션 | 1440 | 390 |
|---|---|---|
| a | 149px | 147px |
| b | 112px | 124–126px |
| c | 144px | 106px |
| d | 100–102px | 66px |

- 검사를 강화하자 a·b·c 보드가 실패했다. 61–91%로 열려서 9.1–11.8px 글자를 그리고 있었다. 세 옵션 모두 보드를 100%로 열도록 고쳤다.
- `?state=error|loading|empty`는 따로 확인했다. 넷 다 콘솔 오류가 없다. error의 첫 필요 항목 버튼은 넷 다 `#courses`로 간다. loading에서는 어느 옵션도 '1분 36초'나 'US$0.22'를 보이지 않는다.

최종 스크린숏은 [`app-shots/<옵션>/`](app-shots/)에 있다.
- 다섯 화면 모두 1440
- 오늘·노트는 390과 1440 다크도
- 오늘·캘린더는 `?state=auth` 두 폭
- 팔레트 압축 PNG

## 남은 것

core 요청 가운데 이번 통합에 넣지 않은 것이다. 근거는 `decisions.tsv` 2026-11-30 행에 있다.

**후속 단위.** 저장 스키마, 계약, 제품 결정 가운데 하나 이상이 필요하다.
- `notes.create`와 페이지 단위 NoteOp. 지금 store는 fixture 노트 id만 읽는다. c의 '새 페이지'와 d의 '+'가 이것을 기다린다.
- 보드 시점과 옵션별 UI 상태의 저장.
- `settings` 경로 (D의 설정 화면 이식). 세 심사위원이 모두 요청했다. 연결 화면은 main의 BK05.2 Connections 대화상자(`src/connections-shell.ts`, 옵션 호스트 밖에서 `index.html`의 '연결' 버튼으로 연다)가 이미 맡는다. 옵션 안의 설정 화면이 생기면 이 대화상자를 거기서 열게 한다.
- `plan.rejectAgent`, 캘린더 학습 블록 수락·제거.
- 수락한 에이전트 턴을 새로고침 뒤에도 보존하기.
- 과목별 단계 시각과 인계 확인 진행 (BA10 이벤트가 필요하다).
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

**옵션별로 남은 것.**
- c: 계획 작업을 하나씩 거절하는 기능 (C15). `plan.rejectAgent`를 기다린다.
- d: 서체 서브셋과 preload (D16). 서체 단위로 넘긴다.
- 넷 다: 390에서 떠 있는 옵션 칩이 본문 일부를 덮는다. 소유자가 옵션을 고르면 칩을 걷는다.
