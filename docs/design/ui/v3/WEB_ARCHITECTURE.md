---
x-lms-scope: inventory-only
---
# v3 웹 앱 구조 — `apps/web`에 시안 A–D를 옵션으로

상태: **draft** (COLLABORATION 설계 산출물 생애주기). 소유자 지시(2026-11-29): "main으로 올리고 최종화면을 실제 앱으로 붙여줘. 옵션 a,b,c,d로 해서".

이 문서는 실제로 지은 것을 적는다. 기준은 2026-11-30 마스코트·연결 통합 단위다 (HEAD `9b25550` 위 작업 트리). 앞선 통합 단위(HEAD `d5f1bb1`)에서 바뀐 것은 아래 '이번 라운드에 바뀐 것'에 있다.

**DP03.2 (2026-11-30, base `ac732998` 위 작업 트리).** 일반 주소가 이 워크스페이스를 실제 학생 데이터로 연다 (live 모드). 출처 → ViewModel 매핑, availability, 임베드 훅, 계정 패널 포털, 펜싱, 백엔드 공백은 [`LIVE.md`](LIVE.md)가 정본이다. 이 문서에는 계약·경로·검사에 닿는 것만 적었다 ('DP03.2에서 바뀐 것').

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

- 진입점 (DP03.2): 게이트웨이가 서빙하는 일반 주소는 이 워크스페이스를 **live 모드**로 연다. 실제 출처는 `GET /api/student/overview`와 `GET /api/student/connection`뿐이고, 출처가 없는 영역은 합성 값 대신 정직한 빈·미연결 상태다. 합성 이야기는 `?mode=preview` 또는 `file:`에서만 뜬다 (LIVE-01B, 결정 행 270). 예전 학생 화면(`src/student-live.ts`)은 그대로 계정 패널 안에 있다. 자세한 것은 [`LIVE.md`](LIVE.md)에 있다.

- 서체: c는 자기 서체를 문서에 넣어 둔다. a·b·d는 jsDelivr에서 받고, 오프라인에서는 시스템 서체로 대체되며 기능은 그대로다. 일반 주소(live)는 원격 서체를 빼므로 a·b·d는 대체 서체로 그린다 (아래 '서체').
- 빌드 결과는 약 2.29 MB다 (2026-11-30 DP03.2 작업 트리에서 2,294,063 B. 04:10 KST에는 1,601,250 B였다). 마스코트 6장(256px WebP, data URL 약 80 KB)이 들어 있다.

**옵션.** 오른쪽 아래 옵션 칩에서 새로고침 없이 바꾼다. C는 데스크톱에서 칩을 사이드바 아래에 둔다.
- 결정 순서는 `?ui=a|b|c|d` → 저장된 선택(`lms-bot.v1.ui`) → 기본값 **c**다.
- 같은 칩 안에 '모션 줄이기'와 '검토 상태' 선택이 있다. live에서는 검토 상태 선택이 숨고, '실제 학생 데이터 · 없는 정보는 ‘아직 연결 전’으로 보여요'가 보인다.

**화면 주소.** 해시로 정한다.

| 해시 | 화면 |
|---|---|
| `#today` | 오늘 (기본) |
| `#board` | 보드 |
| `#notes`, `#notes/<노트 id>` | 노트 (예: `#notes/lec13`, `#notes/study`) |
| `#calendar`, `#calendar/week`, `#calendar/month`, `#calendar/plan` | 캘린더 |
| `#courses`, `#courses/<과목 id>` | 과목 (b·d는 과목 허브) |
| `#settings` | 설정: 학생 계정 패널, 화면(테마·모션), live는 데이터 상태 |

- 해시의 첫 `/`(또는 예전 `:`)만 화면과 하위를 가른다. 그래서 실제 과목 id(`2026-2:CSE2010:01`)도 하위 하나다. `ctx.go`는 하위를 퍼센트 인코딩해서 쓰고(`routeHash`), `resolveRoute`는 한 번 디코딩한다.
- live에서 해시가 비었으면 첫 답이 온 뒤 오늘이다 (해시를 쓰지 않는다). 연결 전 학생도 오늘에 선다 (DP03.3, [`ONBOARDING.md`](ONBOARDING.md)).

**검토용 주소 인자.** 이번 로드에만 적용된다.

| 인자 | 값 | 무엇을 바꾸나 |
|---|---|---|
| `?state=` | `auth` | 6과목 모두 인증 대기. 새 항목은 모름, 지난 수집 기준이다. **미리보기에서만** 듣는다. 일반 주소는 무시한다 |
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
  [--options a,b,c,d] [--views today,board,notes,calendar,courses,settings] [--port 8931] [--no-build] \
  [--modes preview,live] [--scenarios signed-out,unverified,ready,checking,awaiting,collected,rollover,late,down,early] \
  [--modes onboarding [--groups main,dark,reduced,exits,drop,gate,needs]]
```

미리보기·live 렌더는 모두 `?onboarding=0`으로 연다. `--modes onboarding`(스스로 고를 때만)은 첫 실행 무대·게이트·착지를 O1–O18로 잰다 (`scripts/check-onboarding.mjs`, [`ONBOARDING.md`](ONBOARDING.md) §13). 이 모드만 그 모듈을 읽으므로 기본 모드의 동작은 그대로다.

빌드한 뒤 `dist/index.html`을 127.0.0.1에 띄운다. **미리보기**(`?mode=preview`)는 옵션 × 화면마다 다음을 찍는다.
- 1440 라이트, 390 라이트, 1440 다크
- `?state=auth`: 오늘·캘린더 화면, 두 폭 모두
- 모션 줄이기: 오늘·보드 화면

- 옵션마다 오늘 화면에서 연결 입구 경로를 1440·390 두 폭으로 한 번씩 연다.

**live**(일반 주소, DP03.2)는 학생 API를 `page.route`로 흉내 낸 세 상태에서 찍는다. 실제 게이트웨이에는 닿지 않는다.
- signed-out: 연결 화면 `unconnected`, overview 401.
- unverified: 연결됐지만 학교 로그인 확인 `unavailable`(게이트웨이의 차단 사유 그대로), overview 403.
- ready: 확인됨·수집 요청됨, overview에 누가 봐도 시험용인 세 과목('테스트 과목 A–C').
- checking (DP03.2 r2): ready와 같은 답을 6초 붙잡고 2초에 읽는다. live 부팅은 800ms 뒤 첫 답을 기다리지 않고 그리므로, 그 화면은 아무 답도 오지 않은 '확인 중'이다.
- awaiting (r2): 확인됨·수집 전, overview 200 `awaiting_collection` (학교 로그인이 확인된 세션인데 저장된 시간표가 없다).
- collected (r2): 확인됨, 세 시험 과목 위의 저장된 라운드 `collection.result` partial (A 수집 완료, B 실패 source_unavailable, C 로그인 확인 필요 reauth_required). 게이트웨이는 다 모으지 못한 라운드를 collection 'blocked'·reason null로 기록한다. 'committed'에 partial을 붙이면 student-connect 파서가 거절하므로, 그 짝은 페이지가 놓일 수 있는 상태가 아니다.
- 브라우저 시계는 2026-09-15(화) 10:17 KST로 고정한다. 합성 이야기의 날짜·시각이 화면에 나오면 그것은 누수다.
- 상태 × 옵션마다 오늘·설정·과목은 1440·390, 보드·노트·캘린더는 1440, 빈 해시(기본 경로)는 1440이다.

- rollover (r2 감사 수리): 확인됨·committed, 시간표에 없는 지난 학기 과목 하나 위의 collected 라운드, overview는 세 시험 과목. 학기가 바뀐 뒤 연결 화면에 남는 모양이다.
- late (r2 감사 수리): collected와 같은 답인데 overview가 연결보다 300ms 늦게 온다 (실제 네트워크의 보통 순서).
- down (r2 감사 #2 수리): 확인됨·committed, 세 시험 과목 모두 위의 collected 라운드, overview 503.
- early (r2 감사 #2 수리): down과 같은 연결인데 overview(ready, 세 시험 과목)가 6초 늦게 오고 2초에 읽는다 (시간표가 오기 전 첫 그림).

옵션 넷 × 화면 여섯이면 미리보기 렌더 96장에 연결 경로 8개, live 상태 열 × 40 = 400개, 합쳐서 504개다. 무엇을 검사하는지는 아래 '검증'에 있다. 실패가 하나라도 있으면 종료 코드는 1이다.

## 모듈 배치

```
apps/web/
  index.html            최소 셸: <div id="app">, 공용 대화상자 3개(자료 추가·원문 보기·자료함), 연결 대화상자와 떠 있는 '연결' 버튼,
                        데모 readback 슬롯, 알림 영역, 저장 경고(닫기 버튼)
  build.mjs             esbuild 번들 하나. 옵션 CSS는 css-text 플러그인으로 문자열로 묶는다 (@import·woff2는 dataurl, https는 외부)
  scripts/check.mjs     로컬 화면 검사 (CI 밖). 미리보기 + live(학생 API 흉내) 두 모드
  src/main.ts           부트스트랩만: 미리보기는 boot({ mode: "preview", fixtures, options, baseCss, readback }), 일반 주소는 bootLive
  src/live/boot.ts      일반 주소 진입: student-live를 #lms-account에 한 번 mount → connection 첫 답(최대 800ms) → boot({ mode: "live", source })
  src/live/source.ts    LiveSource: overview(student-live 훅으로 받음)·connection 스냅샷, 계정 변경·pagehide 펜싱
  src/material.ts       그대로 (tests/web-material.test.ts)
  src/demo.ts           수집 시연 렌더러 (ctx.ui.renderReadback). 행 클래스는 lms-rb-*
  src/connections.ts    main의 BK05.2 연결 화면 모델·렌더러 (tests/web-connections.test.ts). 클래스는 lms-conn__*
  src/connections-shell.ts(.css)  연결 대화상자를 옵션 호스트 밖에 붙인다. 대화상자의 유일한 주인
  src/core/types.ts     계약 타입의 유일한 정의 (OptionUI, AppContext, Actions, ViewModel, BoardOp, NoteOp, Proposal …)
  src/core/fixtures.ts  합성 데모 이야기 (6과목, 인증 대기 1, 실패 1, 휴강, 영상 공지, D-1, 보드·노트·에이전트 대본)
  src/core/model.ts     순수 함수: fixtures + AppState + 자료 분석 + readback → ViewModel. 검토 상태(?state=)도 여기서 만든다
  src/core/live-model.ts 순수 함수: overview + connection + 시계 + 학생 자신의 AppState → live ViewModel. fixture를 import하지 않는다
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
  src/options/<id>/settings.ts  설정 화면 (DP03.2). c·d는 live 오늘 화면을 today-live.ts로 따로 둔다
tests/web-model.test.ts, web-store.test.ts, web-actions.test.ts, web-mascot.test.ts, web-live-model.test.ts   DOM 없는 core 테스트 (pnpm test)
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
- 필요해요 수를 찍는 요소(사이드바 알약, 폰 탭 배지, ⌘J 패널 제목의 수)는 `data-lms-count="needs"`를 단다 (DP03.2 r2). check.mjs `count` 검사가 이 요소의 글자를 core의 availability와 맞춰 본다.
- 출석은 어느 화면에도 없다.

## 계약

**`OptionUI`**: `{ id, name, css, connectionsEntry?, mount(root, ctx), unmount() }`. `connectionsEntry`는 아래 '연결 입구'에 있다.
- 옵션은 `ctx.model`로만 읽고 `ctx.actions`로만 바꾼다. 옵션끼리는 서로 import하지 않는다.
- `unmount()`는 자기가 단 리스너·타이머·문서 노드를 모두 걷는다.
- core는 옵션이 mount돼 있는 동안만 그 CSS를 `style#lms-option-css`에 넣고, `html[data-option]`을 단다.
- 첫 실행 온보딩 훅 (DP03.3 U6, [`ONBOARDING.md`](ONBOARDING.md) §4·§5). 옵션은 core의 무대·착지·둘러보기가 옵션 마크업을 모른 채 찾도록 속성만 단다: 오늘의 이미 있는 요소에 `data-lms-region`(hero · needs · strip · inbox · classes · deadlines · nav · agent, nav는 사이드와 탭바 둘 다), 과목 칩마다 `data-lms-item`, live 오늘에 다시 그리지 않는 빈 `data-lms-slot="example"` 하나(내용과 표시는 core만 정한다). CSS는 `--lms-ui-*` 토큰 다리(다크는 core와 같은 `:root[data-theme="dark"]`), 설정 '화면' 카드는 [처음 안내 다시 보기](`actions.onboarding.replay`)·[이름표 다시 보기](오늘로 간 뒤 `actions.onboarding.tour`), `shouldDrop()` 첫 줄은 `html[data-lms-onb]`이면 false. core는 옵션 클래스를 읽지 않는다.

**`AppContext`**: `model`(커밋마다 새로 만든다), `subscribe(model, change)`, `route`/`go`/`onRoute`, `actions`, `ui`.
- `change.scopes`는 run, inbox, board, notes, calendar, plan, todos, study, materials, agent, prefs, review, onboarding(DP03.3) 중에서 온다.
- `change.source`는 action, sync(다른 탭), effect(타이머) 중 하나다.
- `ui`는 `announce`, `renderReadback`, `theme`, `reducedMotion`, `openConnections(returnFocus?)`, `openConnect(returnFocus?)`, `accountSlot(el)`을 준다.
  - `openConnections`는 live에서 `go("settings")`다 (live에는 합성 연결 대화상자가 없다).
  - `openConnect`(DP03.3)는 연결 게이트를 그 자리에서 단독 시트로 연다 (`core/onboarding/gate-sheet.ts`, [`ONBOARDING.md`](ONBOARDING.md) §9). live는 계정 패널의 `#live-connection` 구역만 빌려 와 시트에 넣고 닫을 때 돌려준다. preview는 같은 시트에 미리보기 안내를 넣는다. `{kind:"connect"}` 대상(live account needs)이 이것을 부른다.
  - 첫 실행 무대(DP03.3 U3, `core/onboarding/controller.ts`·`stage.ts`)는 `boot()`가 옵션 mount **전에** 정한다. 무대가 떠 있는 동안 `html[data-lms-onb]`이 있고 `#app`은 inert·숨김, 경로는 today다. 옵션의 아침 드롭은 그 속성을 보고 재생하지 않는다 ([`ONBOARDING.md`](ONBOARDING.md) §4, §10 무대 구현). 01–03 박자(U4, `stage-beats.ts`)는 무대 안의 예시 워크스페이스이고, 그 안의 선택(날짜 후보, 보드)은 온보딩 기록에만 쓴다. `ctx.actions`는 부르지 않는다. 04 게이트와 05 착지(U5, `gate.ts`·`landing.ts`)는 같은 `connectSlot`으로 실제 구역을 빌려 쓰고, 착지는 옵션의 `data-lms-region`으로만 옵션을 찾는다. live 오늘의 예시 자리는 `guardAccount`와 함께 core가 채우고 비운다.
  - `accountSlot(el) → park()`는 계정 패널 하나(`#lms-account`)를 `el`로 옮긴다. 다시 mount하지 않는다. 마지막 슬롯만 패널을 가지고, core는 옵션을 바꾸기 전과 슬롯이 문서에서 떨어졌을 때 스스로 park한다. 옵션 관례: 보일 때 `park ??= ctx.ui.accountSlot(slot)`, 떠날 때 `park?.(); park = null`. 패널을 가진 슬롯 위에 park 없이 innerHTML을 쓰지 않는다. 미리보기 패널의 `.lms-account__title`은 옵션 제목과 겹치면 숨겨도 된다 ([`LIVE.md`](LIVE.md) §5).
- `model.source`는 `preview` 또는 `live`이고, CSS 훅은 `html[data-source]`다. `model.availability[area]`는 `{ state: ok|empty|loading|unavailable, reason }`이다. 미리보기는 모두 ok이고, live는 출처가 없는 영역에 한국어 이유를 준다. 옵션은 그 자리에 이유를 그리고, 출처가 없는 값을 0이나 '없음'으로 그리지 않는다 (`LIVE.md` §4).
- `model.needsCount`(`NeedsCount { n, complete, badge, phrase, clear }`)는 필요해요 수를 찍는 유일한 값이다. 옵션은 `needs.length`를 찍지 않는다: 확인 중에는 n이 null('확인 중')이고, live 대기열은 계정 일만 담아 live의 0은 '—' · '계정 할 일 없음 · 나머지는 모름'이다. 초록·숨김·'없어요'는 `clear`일 때만 쓴다 (`LIVE.md` §3).
- `model.run.round`(`{ retained } | null`, DP03.2 r2)는 `run.ratio`·`counts`·과목 낱말 뒤에 잰 라운드가 있는지 말한다. 미리보기는 늘 `{ retained: false }`(이야기의 수집), live는 학교 로그인이 확인된 계정의 저장된 라운드(`collection.result`)가 시간표 과목 위에 있을 때만이다. 없으면 null이고 ratio는 '모름'(과목이 없으면 '—')이다. `retained`는 새 시도가 실패하고 남긴 이전 라운드('이전 n/t'). 옵션은 ratio 글자를 파싱하지 않고 이것을 읽는다.
- `CourseView.detail`(r2)은 캡션에서 상태 낱말과 '새 항목 모름'을 뺀 그 과목 자신의 사유다: 실패 사유, '이전 수집 결과', 결과가 없는 이유('이번 수집 결과에 없어요', '수집이 막혔어요' …). 할 말이 없으면 ''이고, 미리보기는 ''이다. 옵션은 캡션을 자르지 않고 이것을 쓴다.
- `ctx.ui.renderReadback(host)`는 live에서 저장된 라운드를 과목별로(칩과 같은 낱말) 그리거나 없는 이유(`availability.run.reason`)를 그린다 (`live-model.ts` `liveReadback`). 라운드 옆에 '아직 연결 전'을 말하지 않는다.
- `model.study.state`는 `none | draft | confirmed`다 (V-13). 미리보기에서 draft는 복습 노트의 과목이 이번 수집에서 수집됐을 때만이다 (live 이야기, empty, 인계 재개 뒤 auth). auth·loading·error는 none이고, live는 늘 none이다. none이면 `actions.study.confirm`이 false를 내고, 옵션은 확정할 초안 대신 빈 상태를 그린다. 하위 워커 s-ec2는 '복습 노트 만들기', 계획 p1은 '… · 초안 아직 없음'이 되고, 초안 필요 항목은 없다.
- `model.passed`와 `actions.agent.pass(id)`: 학생이 넘긴 옵션 쪽 제안을 영구히 기록한다. 같은 id를 다시 넘겨도 같고, `agent.passed`로 저장되며, 탭 사이에 동기화된다. d의 유령 제안은 id `d.ghost-hint`다. 예전 sessionStorage 키 `lms-bot.v1.d.ghost-passed`는 미리보기에서 한 번만 옮긴다.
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

a·b·d는 눈누 웹폰트 코드(jsDelivr)로 받는다. 오프라인에서는 시스템 서체로 대체된다.
- **c는 자기 서체를 싣는다 (2026-12-19).** 기후위기 KR VF·SUIT Variable·Departure Mono·갈무리11 Bold 원본(모두 OFL 1.1)이 `options/c/fonts/`에 있고, 빌드가 data: URL로 문서에 넣는다. live 필터는 원격 서체만 빼므로 기본값 c는 live에서도 디자인 서체로 그려지고, 다른 출처에는 요청하지 않는다. 출처·sha256·라이선스는 `options/c/fonts/README.md`에 있다. 비용은 문서 gzip 약 +1.19 MB다.
- **일반 주소(live)는 받지 않는다 (DP03.2).** 학생 페이지는 자기 출처 밖으로 요청하지 않는다. core가 live에서 옵션 CSS의 원격 `@font-face`·`@import`를 빼고 넣으므로(`withoutRemoteFonts`), 글자는 각 옵션의 대체 서체 스택으로 그린다. 노트북 E2E(요청 출처가 앱 하나뿐)와 check.mjs `origin` 검사가 지킨다. c는 위처럼 셀프 호스팅으로 돌아왔다. a·b·d는 아직 대체 서체로 그린다.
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

live(일반 주소, DP03.2) 렌더마다 검사하는 것 (흉내 낸 학생 API, 고정 시계 2026-09-15 10:17 KST):

| 검사 | 실패 조건 |
|---|---|
| console | 콘솔·페이지 오류가 났다. 또는 흉내 내지 않은 앱 출처 요청이 400 이상으로 답했다. 흉내 낸 401·403·503에 대한 'Failed to load resource'는 세기만 한다 |
| hangul · hscroll | 미리보기와 같다 |
| mascot | 오늘(빈 해시가 오늘로 갈 때 포함)에 정확히 1개가 아니다. 다른 렌더에서 2개 이상이다 |
| overview | 한 번 로드에 `GET /api/student/overview`가 정확히 1번이 아니다 (student-live의 한 번 읽기를 v3가 같이 쓴다) |
| account | 오늘·설정에서 `#lms-account`가 보이지 않거나 실제 `#live-connection`을 담지 않았다. 어디서든 `#live-connection`이 2개 이상이다 |
| leak | 스크립트를 뺀 페이지 글자(숨은 화면 포함)와 title·aria-label·placeholder·alt에 미리보기 fixture 표지가 있다. 표지는 시작할 때 `core/fixtures.ts`를 esbuild로 읽어 만든다: 과목 이름·강의실, 노트 id·제목, 원문 id·제목, 수집 id, 보드 제목, 이야기의 날짜(11–12월)·시각(정각 제외, 캘린더 시간 축이 정각을 눈금으로 쓴다). 여기에 인물 '하린'과 '데모 데이터 · 합성'을 더한다 (94개) |
| origin | 자기 출처 밖으로 요청했다 |
| route | 빈 해시: 어느 시나리오든 해시를 쓰지 않는다 (오늘). DP03.2까지 signed-out은 `#settings`였다 |
| held | (checking) 읽기 전에 붙잡은 답이 하나라도 왔다. 그러면 그 렌더는 확인 중 상태가 아니다 |
| count | (DP03.2 r2, 진실성) 셀 수 없는 영역에 센 0이 그려졌다. 셀 수 있는지는 core가 정한다: 상태의 흉내 답을 페이지와 같은 읽기 함수(student-live `loadStudentOverview`, student-connect `loadStudentConnection`, live/source `toLiveConnection`)와 `buildLiveViewModel`에 시작할 때 넣어 본다 (checking은 둘 다 null). availability가 ok·empty면 셀 수 있다. 단 needs는 `needsCount.clear`일 때만(live의 0은 계정 일만 센 것), run은 잰 라운드(`run.round`)가 있을 때만이다. 보는 곳: 옵션의 수 요소 `[data-lms-count="<영역>"]`와 `[data-lms-region="<영역>"]` 글자 안의 홀로 선 0·00, 그리고 보이는 페이지 글자와 title·aria-label 안의 영역 문구 — 필요해요 0 · 필요해요 없음(needs), 0과목 · 과목 0 · 시간표 0(courses), 새로 온 것 0 · 새 항목 0 · 0건 · 새로 온 것이 없어요(inbox), 마감 0 · 마감 없음(deadlines), 복습 0(study), 0/n(run), $0(usage). '0이 아니라 모름'·'0건이 아니라'는 정직한 말이라 어느 층에서도 세지 않는다 (DP03.3 U6: core의 받은 것 사유가 옵션의 inbox 영역 안에 그대로 보인다) |
| done | (r2 감사 수리, 진실성) core가 시간표 과목을 하나도 모으지 않았다고 하는데(`run.counts.collected` 0, 시작할 때 같은 방법으로 core에 묻는다) 계정 패널(`#lms-account`, 라운드 자체를 말한다) 밖의 보이는 글자·title·aria-label에 '수집 완료'·'수집이 완료'가 있다 |
| settled | (r2 감사 수리) checking 밖의 상태에서 core가 loading인 영역이 없는데 계정 패널 밖에 '확인하고 있어요'가 남아 있다. 첫 그림 뒤에 온 답(late: overview가 연결보다 늦게 옴)이 모든 카드에 닿았는지 본다 |
| scoped | (r2 감사 #2 수리, 진실성) core가 과목이 있는 시간표를 읽지 않았는데(`availability.courses`가 ok가 아님, 시작할 때 core에 묻는다) 계정 패널 밖의 보이는 글자·title·aria-label에 '이 시간표의 과목이 없'이 있다. 읽지 않은 과목에 대한 주장이다 |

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

## DP03.2에서 바뀐 것

일반 주소에서 이 워크스페이스를 실제 학생 데이터로 연다 (live 모드). 설계는 [`LIVE.md`](LIVE.md)에 있다. 기준은 base `ac732998` 위 작업 트리, node v22.23.5, 2026-11-30 KST다.

**core (통합자).** 빨간 테스트를 먼저 남기고 고쳤다.
- 진입: `src/live/boot.ts`·`source.ts`, `boot()`의 preview·live 입력, student-live의 덧붙이기 훅 (`root`·`onOverview`·`onAccount`, `fenceOverview`).
- 모델: `core/live-model.ts`, `ViewModel.source`·`availability`, 과목의 `meetings`, `run.session.reason`, NeedKey `account`.
- 경로: `settings`, `ctx.ui.accountSlot`. 해시의 첫 `/`만 가르고 하위를 인코딩한다 (`routeHash`, d 요청).
- 상태: V-13 `StudyView.state`, `agent.passed`, live 저장 접두사 `lms-bot.v1.live.`.
- live의 run.ratio는 '0/n'이 아니라 '모름'이다 (a 요청).
- live는 원격 서체를 받지 않는다 (`withoutRemoteFonts`). 노트북 E2E가 이 원인을 잡았다.
- check.mjs에 live 모드와 settings 화면을 더했다.

**옵션 (각 작성자).** 네 옵션 모두 다음을 더했다.
- 설정 화면: 학생 계정 슬롯과 화면 설정. live에서는 데이터 상태도 보인다.
- 오늘 화면의 학생 계정 슬롯.
- live 분기: 모든 화면이 `model.source`와 `availability`를 따른다.
- V-13 빈 상태.

d는 유령 제안을 `agent.passed`로 옮겼다. 옵션별로 live에서 지운 합성 문구와 검증은 각 작성자의 보고에 있다.

**결과** (빌드 sha256 `5f21b5fa79d02d0b…`, 2,294,063 B):
- `pnpm typecheck` 깨끗. `pnpm test` 1361/1361 (base `ac732998`에서 1337).
- `check.mjs` 224/224 깨끗.
  - 미리보기: 렌더 96 + 연결 경로 8. 화면 여섯에는 새로 생긴 settings가 들어 있다.
  - live: 120.
    - 세 상태 모두에서 렌더마다 overview 요청은 정확히 1번이다. 오늘·설정의 계정 패널은 네 옵션 모두 보였다.
    - fixture 표지(94개) 0, 다른 출처 요청 0.
    - 빈 해시는 signed-out이면 `#settings`로 갔고, 그 밖은 해시를 쓰지 않았다.
- 음성 대조: 고장 하나를 소스에 넣고 빌드해 해당 부분만 돌렸다. 여섯 다 FAIL이 났고, 복원한 소스의 sha256이 같았으며, 다시 빌드한 결과의 sha256도 같았다.

| 넣은 고장 | 결과 |
|---|---|
| 일반 주소가 미리보기 이야기로 부팅 | console·overview(0번)·account·leak(하린·7f3a·기말 지도 …)·origin FAIL |
| v3가 overview를 한 번 더 읽음 | overview FAIL (2번) |
| live에서 원격 서체 제거를 끔 | origin FAIL (cdn.jsdelivr.net) |
| 계정 패널을 슬롯에 옮기고도 숨김 | account FAIL |
| 연결 전 학생이 오늘에 남음 | route FAIL |
| live 과목 이름 하나를 fixture 이름으로 | leak FAIL ('경제학 기초') |

- 다른 레인의 브라우저 검증은 테스트를 고치지 않고 이 빌드로 돌렸다. Chromium은 root에서 `--no-sandbox` 없이는 뜨지 않아, 그 인자만 덧붙이는 스크래치 래퍼를 썼다.
  - `tests/student-overview-chromium.ts`: PASS. overview 상태는 `[401]`에서 `[401,200]`으로 바뀌었다.
  - `tests/student-notebooks-chromium.mjs`: PASS. `tests/course-notes-browser.mjs`의 `verifyCourseNotes`도 이 안에서 돈다.
    - 처음 돌렸을 때 기능 단계는 모두 통과했지만, 마지막 '요청 출처는 앱 하나' 단언에서 `cdn.jsdelivr.net` 때문에 FAIL이 났다.
    - 원인을 고쳤다: live에서 원격 서체를 뺐다 (위 '서체').
  - `tests/recording-chromium.mjs`: 단언은 여섯 번 모두 PASS였다.
    - 여섯 번 가운데 세 번은 끝정리의 `rmSync`가 Chromium 프로필의 `Default/Network Persistent State` 쓰기와 겹쳐 ENOTEMPTY로 끝났다.
    - DP03.2 전의 일반 주소(student-live만 붙인 스크래치 빌드)도 세 번 가운데 한 번 같은 이유로 끝났다. 그래서 테스트의 끝정리 경합으로 보고 테스트는 고치지 않았다.
- `node workers/gateway/build.mjs` 뒤 `workers/gateway/verify-student-web.mjs`는 그대로 돌리면 `cloudflare:workers` import에서 멈춘다. 이것은 PK02.3(`db977748`)의 Durable Object 이후 생긴 문제이고, DP03.2와 무관하다.
  - `scripts/verify-student-web-bundle.mjs`와 같은 import 스텁(스크래치 `--import`)을 붙이면 PASS다.
  - `scripts/verify-student-web-bundle.mjs`도 PASS다. 영수증의 html sha256은 `5f21b5fa…`다.

## DP03.2 2라운드에서 바뀐 것

1라운드 감사(fail)의 blocker와 main 병합(`309aee15`)에서 온 변화를 흡수했다. 기준은 병합 커밋 `3d9df096` 위 작업 트리, node v22.23.5, 2026-12-01 KST다. 매핑의 정본은 [`LIVE.md`](LIVE.md) §3–§6이다.

**core.**
- overview `awaiting_collection`: main이 이 값을 더하자 `coursesAvailability`의 전수 switch가 undefined를 내서, 네 옵션이 모두 TypeError로 멈췄다 (tsc TS2366). 지금은 unavailable(과목 수 모름)·세션 valid·설정으로 가는 필요해요 하나다. disconnected도 unavailable이다.
- 저장된 라운드 `collection.result`: 과목은 `courseKey === 과목 id`로 맞춘다. 낱말은 계정 패널과 같다 (`assertAgrees`).
- `needsCount`: 필요해요 수는 이것만 찍는다.
- 통합자가 받은 옵션 요청:
  - `RunView.round`·`CourseView.detail`: 네 옵션이 ratio·캡션 글자를 파싱하던 곳을 이것으로 옮겼다.
  - live `renderReadback`은 저장된 라운드를 그린다 (`liveReadback`).
  - run 이유에서 '과목별 결과는 아직 연결 전'을 뺐다.

**옵션.**
- 네 옵션 모두 `needsCount`, awaiting·라운드·확인 중 상태를 각자 그렸다 (각 레인의 보고).
- 통합자는 a·b 오늘 칩과 c 미리보기 칩의 `role="listitem"` 버튼을 `role="group"` 안의 보통 버튼으로 바꿨다. c live는 c 레인이 먼저 바꿨다.
  - 이유: main의 course-notices E2E가 칩과 계정 패널의 과목 줄을 함께 잡았다. 또 스크린 리더에 버튼이라는 사실이 숨었다.
- 필요해요 수 요소에 `data-lms-count="needs"`를 달았다.

**check.mjs.**
- live 상태를 여섯으로 늘렸다 (checking·awaiting·collected 추가).
- `held`·`count` 검사를 더했다. 위 '검증' 표에 있다.

**결과** (빌드 sha256 `b00fcb93d95dc794…`, 2,331,636 B):
- `pnpm typecheck` 깨끗. `pnpm test` 1531/1531 (lane 보고 1528 + 통합자 테스트 3).
- `check.mjs --modes preview,live` (상태 여섯): 344/344 깨끗.
  - 미리보기 렌더 96 + 연결 경로 8, 모두 깨끗.
  - live 240/240 (상태 여섯 × 40). 렌더마다 overview 요청은 정확히 1번이고, fixture 표지(94개)·다른 출처 요청·센 0(count)은 모두 0이다. checking의 held는 40/40이다.
- 첫 전체 실행 (빌드 `c6dcfd9d…`)은 336/344였다. 새 상태 checking에서만 `hangul` FAIL이 8개 났다.
  - a 사이드바 알약의 '확인 중'이 11px이었다 (7렌더).
  - d 보드 레일 알약의 '확인 중'이 10px이었다 (1렌더).
  - 숫자만 담던 칸에 core의 `needsCount.badge` 한글이 들어온 것이 원인이다.
  - 고친 것: a는 12px로 올렸다. d 레일은 12px이면 단추를 넘쳐서, 확인 중일 때 레일에서는 글자를 숨기고 속이 빈 중립 점을 둔다. 알약의 title·aria-label은 그대로 '필요해요 확인 중'이다. 둘 다 미리보기에는 나오지 않는 상태다.
  - 위 최종 전체 실행(344/344)이 이 고침을 포함한다.
- 미리보기 바이트 비교 (통합자 변경 전 빌드 `1a86a49b…` 대 지금, **기준이 잘못됐다**: 그 빌드는 레인 변경 뒤라 d 레인의 유령 ✓/✕ 변경을 보지 못했다. 아래 'r2 감사 수리'에서 origin/main 빌드를 기준으로 다시 쟀다): 글자는 64/64 같다. 바이트가 다른 19건도 check.mjs 문턱(픽셀당 |ΔR|+|ΔG|+|ΔB| > 24)을 넘는 픽셀은 없다. 16건은 전·후 한 쌍에서 0픽셀이고, 3건(b 과목, b·d 오늘 loading)은 같은 빌드를 두 번 찍은 차이 이하다 (애니메이션). 뒤에 바뀐 a·d CSS는 미리보기에 없는 상태(loading·unknown)에만 걸리고, 같은 방법으로 a·d 6장이 같았다. 화면 여섯 × 1440·390, 오늘 × `?state=` 넷이고, 글자와 스크린숏 바이트를 비교했다.
- live 글자 비교 (a–d × ready·awaiting·partial·complete·retained·unverified × 오늘·과목·설정·⌘J 패널 = 96렌더, 같음 61): 바뀐 것은 다음 셋뿐이다.
  - run 이유 문구.
  - b ⌘J 패널의 수집 기록. 이제 저장된 라운드를 과목별로 그린다.
  - a의 이어서 남긴 라운드 캡션. 칩이 이미 보여 주는 '수집 완료'를 한 번 덜 쓴다.
- 음성 대조 (A–L 12/12): 소스에 고장 하나를 넣고 빌드해, 겨냥한 검사만 돌렸다. A–F는 1라운드 것을 이 트리에서 다시 돌렸다. 복원한 소스의 sha256은 같았다.

| 넣은 고장 | 결과 |
|---|---|
| G: a 알약이 `needs.length`를 찍음 | checking에서 count FAIL (`#need-n «0»`, '필요해요 0') |
| H: core 배지가 live 0을 '0'으로 | count FAIL (`#needsCount «0»`) |
| I: c가 없는 시간표를 `0과목`으로 셈 | awaiting에서 count FAIL ('0과목') |
| J: core 캡션이 '새 항목 0' | collected에서 count FAIL (inbox '새 항목 0') |
| K: c가 라운드 없이 `0/3`을 찍음 | count FAIL ('0/3'). 첫 실행에서는 놓쳤다. 홀로 선 0 패턴이 0 바로 뒤의 '/'를 거절하는 조건(lookahead)을 달고 있어 분수의 0을 보지 못했다. run 문구를 따로 쓴 뒤 FAIL이 났다 |
| L: d 필요해요 띠에 맨 0 | count FAIL (region `#d-needs-wrap «0 할 일»`) |

- 옛 빌드 (r2 core 뒤, 옵션 수정 전 `r2-core.html`), `--scenarios checking,awaiting,ready`: count FAIL 84렌더 중 20. 모두 a·b·c의 '필요해요 0'이다. 1라운드 감사 blocker 3과 비차단 1이 이것이다.
- 브라우저 E2E (이 빌드, 테스트는 고치지 않음, `--no-sandbox` 스크래치 래퍼): student-overview, student-notebooks(course-notes-browser 포함), recording, course-notices, first-collection-student-journey, student-connection 모두 PASS·exit 0. 직전 빌드 `c6dcfd9d`에서는 memory-original, protected-notebook-search, student-source-detail, course-notes-editor, student-browser-acceptance도 PASS였다. recording은 그 빌드의 첫 실행에서 단언 PASS 뒤 끝정리 ENOTEMPTY(VX02 경합)였고, 다시 돌린 두 번은 exit 0이었다.
- 게이트웨이:
  - `node workers/gateway/build.mjs`: 성공. 영수증 html sha256은 빌드와 같다.
  - `scripts/verify-student-web-bundle.mjs`는 그대로 돌리면 `cloudflare:workers`에 `WorkerEntrypoint`가 없다며 멈춘다. main의 b59eb5b3이 gateway에 `WorkerEntrypoint`를 들였는데, 스크립트의 스텁은 `DurableObject`만 낸다. 스텁에 `WorkerEntrypoint`를 더한 스크래치 사본은 PASS다 (요청 8, html sha 같음).
  - `workers/gateway/verify-student-web.mjs`도 같은 스텁(스크래치 `--import`)으로 PASS다. 둘 다 게이트웨이 레인의 일이다.

### r2 감사 수리

2라운드 감사(fail)의 blocker 셋을 고쳤다. 기준은 `3d9df096` 위 작업 트리, 빌드 sha256 `e9a410e5ca5f527e…` (2,332,196 B), node v22.23.5.
- **core (진실성):** 시간표 과목을 하나도 덮지 않는 저장된 라운드(학기가 바뀐 뒤의 지난 학기 라운드 등)가 네 옵션에서 '수집 완료 · 0/3'과 done 마스코트로 그려졌다. `roundWords`가 라운드의 성공 낱말을 시간표 과목으로 센다: 수집 완료·complete·done은 시간표 과목을 모두 모았을 때만, 일부·부분 완료는 하나라도 모았을 때만, 하나도 덮지 않으면 round null·ratio 모름·'결과 모름'이다. 실패·로그인 낱말과 세션·필요해요는 계정의 사실이라 그대로다 ([`LIVE.md`](LIVE.md) §3). red 테스트 3개(`tests/web-live-model.test.ts` 끝, 불변식 포함)를 먼저 남겼다.
- **b 오늘:** overview가 연결보다 늦게 오면(실제 네트워크의 보통 순서) '오늘 수업' 카드가 '시간표를 확인하고 있어요'에 머물렀다. `onChange`의 행 FLIP 가지가 자기 목록을 따로 들고 `renderDayline`을 빠뜨렸다. 이제 FLIP 가지와 `renderAll`이 같은 `renderView`를 부른다.
- **d 미리보기 회귀:** r2 d 레인이 유령 제안의 ✓/✕를 데스크톱에도 보이게 한 CSS가 미리보기를 바꿨다 (d 노트 1440 픽셀 1.5%). 되돌렸다. 유령 제안은 live에 나오지 않으므로 live 전용 규칙도 두지 않았다 (죽은 코드). 데스크톱 마우스로 넘기기는 [`LIVE.md`](LIVE.md) §8의 남은 것이다.
- **check.mjs:** live 상태 rollover·late와 검사 `done`·`settled`를 더했다. 수리 전 빌드(`b00fcb93…`)에서 rollover 40/40렌더가 done으로(28렌더는 count의 0/3으로도), late의 b 오늘·기본 3렌더가 settled로 FAIL했다.
- **결과:** `npx tsc --noEmit -p .` 깨끗. `pnpm -s test` 1534/1534. `check.mjs` (미리보기 + live 상태 여덟) 424/424 깨끗 (live 320/320, done 320 · settled 280 · held 40 ok). 브라우저 E2E: student-overview, student-notebooks(course-notes-browser 포함), course-notices, student-connection, first-collection-student-journey PASS·exit 0. recording은 PASS 뒤 Chrome 프로필 rmdir ENOTEMPTY로 한 번 exit 1, 다시 돌려 exit 0 (origin/main 빌드에서도 4번 중 1번 나는 정리 단계 문제).
- **r2 감사 #2 수리 (진실성):** 저장된 라운드가 있고 overview가 아직 안 왔거나(연결이 먼저 오는 보통 순서의 첫 그림) 503·403이면, core가 run 이유로 '저장된 수집 기록에 이 시간표의 과목이 없어 과목별 결과는 모름'이라고 했다. 같은 화면의 패널은 '수집이 완료됐어요'였다. 원인은 `covered`를 `courseViews`(ready가 아니면 `[]`)로 센 것이다. 읽지 않은 시간표와 '읽었는데 라운드가 하나도 덮지 않음'이 같은 상태였다. 이제 `runReason`이 시간표를 아는 만큼만 말한다: 읽는 중 / 읽지 못함 / 저장된 시간표 없음 / 빈 시간표 / 과목 있는 시간표에서만 그 문장. `roundWords`는 overview를 읽기 전 성공 낱말을 '확인 중'으로 둔다 ([`LIVE.md`](LIVE.md) §3). red 테스트 1개와 불변식 한 줄을 먼저 남겼다 (27/29 → 29/29). check.mjs에 live 상태 down·early와 검사 `scoped`를 더했다. 수리 전 빌드(`e9a410e5…`)에서 down·early 80렌더 중 22렌더가 `scoped`로 FAIL했다. 수리 뒤 빌드 `f5cb0a7d…`: `npx tsc --noEmit -p .` 깨끗, `pnpm -s test` 1535/1535, `check.mjs` (미리보기 + live 상태 열) 504/504 깨끗 (live 400/400, scoped 400 ok). 브라우저 E2E는 같다 (recording은 정리 단계 ENOTEMPTY로 한 번 exit 1, 다시 돌려 exit 0).
- **미리보기 대 origin/main** (`ee57d6ad` 빌드 `c2b82d1c…`, a–d × 오늘·보드·노트·캘린더·과목 × 1440·390, 그리고 오늘·노트 × `?state=` 넷): 기본과 `?state=empty`는 글자가 nav의 '설정'·'G S'만 다르고, 바뀐 픽셀도 nav 상자 안이다 (d 노트 1440: 1.537% → 0.118%). `?state=auth·loading·error`는 그 위에 의도한 V-13(초안 없음) 문구만 다르다. a 노트 390의 '초안 준비됨 · 확인 필요'·'0:00' 차이는 같은 빌드끼리 찍어도 나는 시점 차이다.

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
- 보드 시점과 옵션별 UI 상태의 저장. (학생이 넘긴 제안의 영구 기록 `agent.passed`, `settings` 경로, V-13 복습 노트 '초안 없음' 상태는 DP03.2에서 닫혔다.)
- `plan.rejectAgent`, 캘린더 학습 블록 수락·제거.
- 수락한 에이전트 턴을 새로고침 뒤에도 보존하기.
- 과목별 단계 시각과 인계 확인 진행, 세션별 확인 진행 (c 요청: LMS와 강의 영상 서버를 하나씩). BA10 이벤트가 필요하다.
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
