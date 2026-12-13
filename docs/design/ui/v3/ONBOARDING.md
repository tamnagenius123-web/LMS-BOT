---
x-lms-scope: inventory-only
---
# 첫 실행 온보딩 — 구현 명세 (DP03.3)

상태: **draft**. 보드 단위 DP03.3. 이 문서가 DP03.3 이후 단위(U2–U7)의 설계 정본이다. 원 스펙(onboarding 워크플로의 spec 단계 산출물, 프로토타입 P1·P3와 심사 3명)을 지금 코드에 맞춰 고쳐 옮겼다. 원 스펙과 다르면 이 문서가 이긴다.

- 소유자 피드백: "첫 화면만 봤을 때 무슨 사이트인지 알기 어렵다. 필요한 UI를 그때그때 만들어 보여 주는 인터랙티브 온보딩으로 가야 할 듯."
- 우승안: P1(빌드업 스토리) 뼈대에 P3의 0클릭 증거 카드를 첫 화면에 접목.
- 목표 셋: 첫 5초 안에 '무엇·왜·지금 할 일'을 말과 실물로 보인다. 학교 계정 연결을 설정 화면 우회 없이 한 무대에서 끝낸다. 연결 뒤에는 예시를 모두 치우고 실제로 가진 데이터만 보인다.
- 앱 전체 구조는 [`WEB_ARCHITECTURE.md`](WEB_ARCHITECTURE.md), 일반 주소의 실제 데이터는 [`LIVE.md`](LIVE.md)가 정본이다.

## 1. 원 스펙에서 바뀐 것

| # | 원 스펙 | 지금 정본 | 이유 |
|---|---|---|---|
| D1 | 검증 + `not_started`면 게이트가 `collect()`를 자동으로 1회 부른다. 카피 '연결하면 바로 첫 읽기를 요청해요' | 게이트가 주 버튼 **[첫 읽기 시작]** 을 보이고, 학생이 누를 때만 `handle.collect()`를 부른다. 누르기 전 카피는 '누르면 첫 읽기를 요청해요'. '연결하면 바로 첫 읽기를 요청해요'는 어디에도 쓰지 않는다 | 수집에는 비용이 든다. 지출은 소유자 권한 영역이다 |
| D2 | 기본 토큰값만 c에서 | 디자인 방향 **C 「크롬」이 기본**이다. 무대 기본 토큰은 c 값이고 시각 조정도 c 먼저 한다. a·b·d는 토큰 다리로 바꿔 끼울 수 있어야 한다 | 소유자 방향 |
| D3 | DP03.2 이전 모델 | `ViewModel.needsCount`, 영역별 `availability`, overview `awaiting_collection`, 저장된 수집 라운드(`collection.result`, `RunView.round`, `CourseView.detail`), check.mjs live 10시나리오를 모두 존중한다. check.mjs preview + live 504/504를 깨지 않는다 | DP03.2가 머지된 뒤 시작했다 |
| F1 | 제출 뒤 phase가 unverified·rejected로 간다. 착지 B '로그인 정보는 저장했어요' | 게이트웨이는 검증되지 않거나 거부된 제출에 **세션도 기록도 남기지 않는다**(`workers/gateway/src/student-connection.ts`). 그래서 제출 뒤 phase는 checking → (잠깐) server-unavailable → signed-out으로 돌아간다. 게이트는 phase가 아니라 **이 페이지의 제출 답**(`ConnectionHandle.submission()`)으로 결과를 안다. '저장했어요'는 쓰지 않고 '이번 연결 시도는 저장되지 않았어요'라고 말한다 | 사실이 그렇다. '저장돼 있어요'는 저장된 연결(phase unverified)에서만 참이다 |
| F2 | rejected면 폼이 저절로 다시 열린다(기존 동작) | 구역은 제출 답이 오면 폼을 닫는다. 게이트가 `form: true`인 화면에서 `openForm()`을 부른다 | 기존 동작이 아니었다 |
| F3 | account needs 6가지 | 7가지: `need-account-relogin`(검증됨 + 라운드에 로그인 확인 필요 과목)도 account다. 대상은 connect, 게이트는 폼을 연다 | 코드에 있었다 |
| F4 | Target 처리기 8곳 | 14곳(§8). U1이 타입 오류 4곳과 조용히 무시하던 needs 버튼 6곳을 `ctx.ui.openConnect(el)`로 고쳤다. 남은 곳은 U2, 14번째(d 과목 화면)는 repair 1 | 4곳은 타입체크도 if/else 사슬도 피했다 |
| F5 | `#lms-onboarding`이 `#app` 앞, 무대 칸이 `data-lms-region` 사용 | 무대는 `#app` **뒤**에 둔다. 무대 칸은 `data-lms-region`을 쓰지 않는다 | check.mjs의 needs·count 탐침이 `[data-lms-region]`을 문서 전체에서 읽는다 |
| F6 | 아침 드롭 가드 a·b·c | **a·b·c·d** 넷 모두. a는 일반 주소에서도 드롭을 재생한다. c의 `shouldDrop`은 `c/today.ts`에 있다 | 코드 사실 |
| F7 | 부팅 후 2,500ms | live `boot()`는 이미 최대 800ms 늦게 시작한다. 2,500ms는 `boot()`부터 센다(로드 후 약 3.3초) | `live/boot.ts` |
| F8 | `core/material.ts` | `src/material.ts`(`analyzeMaterial`) | 경로 |
| F9 | c 토큰 `--lime` | c의 강조색은 `--acc`/`--acc-ink`, c 다크는 `[data-theme="dark"]`. b는 다크가 기본(`:root`가 다크) | 코드 사실 |
| F10 | O5 '#live-connection 밖 input 0' | **보이는** 입력칸만 센다. 닫힌 대화상자·계정 패널 다른 면·스위처 체크박스에 input이 있다 | 문자 그대로는 오늘도 거짓이다 |

## 2. 구조

```
<body>
  #app (옵션 a–d)      ← 진짜 '오늘'. 무대가 떠 있는 동안 inert + visibility:hidden
  #lms-account-park    ← 계정 패널(기존). 게이트가 #live-connection 구역만 빌려 간다
  #lms-onboarding      ← core 무대 (도착, 박자 1–3, 게이트, 착지 독). #app 뒤
  .lms-switcher        ← 리뷰용 옵션 고르기 (런타임에 body 끝). 무대가 떠 있는 동안 숨김
```

- **core 무대 하나 + 옵션 영역 태그.** 흐름·상태·무대·독·게이트·착지는 core(`apps/web/src/core/onboarding/`)에 하나만 있다. 옵션은 다섯 가지만 한다: 영역 태그, live 오늘의 예시 자리 하나, 토큰 다리 블록, 설정 화면의 '처음 안내 다시 보기' 링크, 아침 드롭 가드 한 줄.
- 버린 안: 옵션마다 훅(흐름·진실성 규칙이 네 벌로 갈라진다), 예시 ViewModel(예시가 ViewModel을 지나면 '예시' 칩 하나만 빠져도 실제처럼 보이고, 옵션은 mount 때 `model.source`를 고정으로 본다).
- **컨트롤러는 `core/context.ts` `boot()` 안에서 만든다.** ctx에는 phase가 없다. `live`, `state`, `commit`, `go`, `park`가 boot 안에 있다.

| 단위 | 파일 | 내용 |
|---|---|---|
| U1 (완료) | `core/types.ts`, `core/onboarding/flow.ts`, `core/onboarding/example.ts`, `core/store.ts`, `core/actions.ts`, `core/live-model.ts`, `scripts/fixture-markers.mjs` | 계약, 순수 흐름, 예시 말뭉치, 기록 저장, 기본 경로와 needs 대상 |
| U2 (완료) | `student-connect.ts`, `student-live.ts`, `live/boot.ts`, `live/source.ts`, `core/context.ts`, `core/onboarding/gate-sheet.ts`·`onboarding.css`, 옵션 Target 남은 곳 | `ConnectionHandle` 구현과 부착, `connectSlot`, `ui.openConnect` 게이트 단독 시트, 토큰 다리 기본값 |
| U3 (완료) | `core/onboarding/controller.ts`·`stage.ts`·`stage-arrive.ts`·`onboarding.css`, `core/context.ts`, `index.html`, `scripts/check.mjs`(`onboarding=0`) | 판정 → 무대, inert, `html[data-lms-onb]`, 경로 고정, 재개, 저장 동기화, 00 도착과 증거 카드, 독 (§10 무대 구현) |
| U4 (완료) | `core/onboarding/stage-beats.ts`·`stage.ts`·`controller.ts`(예시 선택 명령)·`onboarding.css` | 01–03 예시 워크스페이스, 자라는 내비, 날기 호, 독 문구 (§10 박자 구현) |
| U5 (완료) | `core/onboarding/gate.ts`·`landing.ts`(신규), `stage.ts`·`stage-beats.ts`·`controller.ts`·`onboarding.css`, `core/context.ts` | 무대 안 게이트(04)와 [첫 읽기 시작], 착지(05) A·B·C·나중에, 둘러보기, live 오늘의 예시 자리 (§10 게이트·착지 구현) |
| U6 (완료) | `options/*` | 토큰 다리, 영역 태그, 예시 자리, 다시 보기 링크, 드롭 가드 (§4·§5). check.mjs count 규칙의 region·count 층도 '0이 아니라' 정직한 표현을 셈에서 뺀다 |
| U7 (완료) | `scripts/check.mjs`·`check-onboarding.mjs`, 다른 레인의 브라우저 E2E, 착지 독의 자리(`landing.ts`·`stage.ts`·`onboarding.css` 독 규칙) | `onboarding=0` 옵트아웃, `--modes onboarding` O1–O18과 음성 대조군 9개, O8 모의를 게이트웨이의 실제 모양으로, 1차 감사의 독·착지 독 배치(U1–U6) |

## 3. 계약 (`core/types.ts`에만 정의)

| 이름 | 모양 | 비고 |
|---|---|---|
| `RegionName` | `"hero" \| "needs" \| "strip" \| "inbox" \| "classes" \| "deadlines" \| "nav" \| "agent"` | 옵션 '오늘'의 영역 이름 |
| `OnboardingStep` | `"arrive" \| "body" \| "video" \| "board" \| "gate" \| "done"` | 00 · 01 · 02 · 03 · 04 · 착지 |
| `OnboardingPick` | `"this-week" \| "next-week"` | 예시 안의 날짜 선택 |
| `OnboardingRecord` | `{ v: 1; step; completed; skipped; exit: "connect" \| "later" \| "returning" \| null; example: { pick; boarded }; tour: "pending" \| "done"; updatedAt }` | 연결 결과·아이디·비밀번호는 절대 담지 않는다 |
| `AppState.onboarding` | `OnboardingRecord \| null` | null = 이 브라우저·모드에서 시작한 적 없음. ViewModel에는 없다 |
| `Scope` | `+ "onboarding"` | |
| `Target` | `+ { kind: "connect" }` | live account needs 전용 |
| `Actions.onboarding` | `{ replay(): void; tour(): void }` | 기록을 `"onboarding"` 범위로 커밋. 무대는 그 action 변경을 보고 반응한다 |
| `AppContext.ui.openConnect(returnFocus?)` | 게이트 단독 모드 | U2: `core/onboarding/gate-sheet.ts`. live는 실제 `#live-connection`을 빌린 시트, preview는 같은 시트에 미리보기 안내(§9) |
| `LiveSource.connection` | `ConnectionHandle \| null` | mountStudentLive 뒤에 붙는다 (createLiveSource가 먼저 돈다) |
| `LivePhase` | 8개 phase | `live-model.ts livePhase`가 유일한 매핑 |
| `LiveCapabilities` | `{ timetable; notices; deadlines }` | `LIVE_CAPABILITIES = { timetable: true, notices: false, deadlines: false }` |
| `ConnectionHandle`, `ConnectionSubmission` | `student-connect.ts`에 정의, types.ts가 다시 내보냄 | §9 |

## 4. DOM · 속성 계약

| 속성 | 누가 | 뜻 |
|---|---|---|
| `[data-lms-region="<RegionName>"]` | 옵션 | 이미 있는 '오늘' 요소에 단다. `nav`는 사이드 내비와 탭바 둘 다 달 수 있다(core는 보이는 쪽). 다시 그려지는(innerHTML) 노드라면 그 템플릿 안에 단다. 무대 칸은 이 속성을 쓰지 않는다. b live 오늘의 `inbox`는 `section.inbox`가 아니라 `#doneState`다(그 section에 계정 패널과 내 자료가 함께 있다). d의 `hero`는 `.id-l`, `agent`는 `#d-ms-today`(영역이 겹치지 않게) |
| `[data-lms-item]` | 옵션 | 과목 띠의 실제 과목 칩마다 값 없이 단다(네 옵션 모두 `.cchip[data-course]`에 함께, U6). 착지 A에서 실제 과목 칩이 등장하는 순서는 `#app [data-lms-region="strip"] [data-lms-item]`의 문서 순서다. core는 옵션 클래스(`.cchip`)를 읽지 않는다 |
| `[data-lms-slot="example"]` | 옵션 | live 오늘에 빈 요소 하나. 다시 그려지는 노드 밖에 둔다 (a `.inbox-h`와 `#inbox` 사이, b `section.inbox`의 머리 뒤·`#rows` 앞, c `.inbox-h`와 `#c-rows` 사이, d `#d-inbox` 안 머리 뒤·`#d-inbox-body` 앞). 비어 있으면 옵션 CSS `:empty`로 0px. 내용과 표시 여부는 core만 정한다 |
| `[data-lms-example]` + `.lms-onb-ex` | core | 예시를 그리는 가장 작은 카드·칸. 그 안에 보이는 '예시' 칩. `#lms-onboarding` 또는 `[data-lms-slot="example"]` 안에만 있다 |
| `html[data-lms-onb]` | core | 무대가 떠 있는 동안 있다. 옵션 mount 전에 세운다(`createSwitcher` 앞). live에서 phase가 checking이면 임시값 `"wait"`을 세우고, 무대를 안 열면 지운다 |
| `#lms-onboarding[data-step]` | core | 지금 단계 (`OnboardingStep`) |
| `#lms-onboarding[data-mode]` | core | `"stage"`(첫 실행 무대) 또는 `"gate"`(`openConnect` 단독 게이트) |
| `#lms-onboarding[data-landing]` | core | 착지 중(U5): 오늘을 드러내는 동안 무대가 투명해지고 입력을 받지 않다가 사라진다 |
| `#lms-onb-land` | core | 착지 층(U5, 무대 뒤·단독 게이트 시트 아래): 착지 독, 둘러보기 윤곽선, 마스코트 날기 복제본. 접으면 DOM에서 빠진다 |
| `[data-lms-mascot]` / `[data-lms-mascot-flight]` | core·옵션 | 화면당 보이는 `data-lms-mascot` 정확히 1개. 날아가는 복제본은 `data-lms-mascot-flight`만 단다 |

**아침 드롭 가드** — 네 옵션의 `shouldDrop()` 첫 줄: `if (document.documentElement.dataset.lmsOnb) return false;` (a `a/index.ts`, b `b/index.ts`, c `c/today.ts`, d `d/index.ts`). `drop=1`보다, sessionStorage 키를 쓰기 전보다 먼저 돈다. 무대가 닫힌 뒤 다음 mount·옵션 전환부터는 예전처럼 하루 한 번.

## 5. 토큰 다리

core `base.css`에 기본값(c 라이트)을 두고 옵션 CSS가 라이트·다크 블록에서 덮는다. `var()`로 쓴 값은 다크를 저절로 따라가고, 글자 그대로 쓴 값(`--lms-ui-ink-2`)만 다크 값을 따로 준다.

```css
:root{
  --lms-ui-bg:#e8eaee; --lms-ui-pane:#fff; --lms-ui-field:#f3f4f7;
  --lms-ui-ink:#0a0c12; --lms-ui-ink-2:#5b606d; /* 4.5:1 이상 (캔버스에서 5.22:1) */
  --lms-ui-line:#d9dce3; --lms-ui-accent:#d4ff3f; --lms-ui-on-accent:#0a0c12; --lms-ui-need:#ff5a1f;
  --lms-ui-dock:#0d0f14; --lms-ui-on-dock:#f3f4f7; --lms-ui-on-dock-2:#b9bdc8;
  --lms-ui-radius:14px; --lms-ui-shadow:0 10px 24px -14px rgba(10,12,18,.28);
  --lms-ui-font-display:system-ui,sans-serif; --lms-ui-font-ui:system-ui,sans-serif; --lms-ui-font-num:ui-monospace,monospace;
}
```

U6 다리는 각 옵션 `options/<o>/style.css` 끝 'DP03.3' 절에 있다. core 다크 기본값이 `:root[data-theme="dark"]`(특이도 0,2,0)에 있으므로 옵션 다크 블록도 같은 선택자로 다시 적어야 이긴다.

| 옵션 | 라이트 블록 | 다크 블록 | bg / pane | ink-2 | accent / on-accent | 독 (라이트) | 글꼴 (display) | topbar |
|---|---|---|---|---|---|---|---|---|
| a | `:root` | `:root[data-theme="dark"]` | `--canvas` / `--surface` | `#5f6168` (다크 `--muted`) | `--lime` / `--lime-ink` | 다크룸 `--room` | `'LmsAPartial'`(파셜산스를 굵기 100–1000으로 다시 선언) + Apple SD Gothic Neo·Noto Sans KR | 56 · 폰 52 |
| b | `:root[data-theme="light"]` (독·막만) | `:root, :root[data-theme="dark"]` (다크 기본, var() 전부) | `--canvas` / `--card` | `--ink-soft` | `--lime` / `--lime-ink` | 검정 판 `--ink` | b 글꼴 + Apple SD Gothic Neo·Noto Sans KR | 65 · 폰 52 |
| c | `:root` | `:root[data-theme="dark"]` | `--canvas` / `--pane` | `#5b606d` (다크 `--ink-soft`) | `--acc` / `--acc-ink` | `#0d0f14` | `--f-display` | `--top-h` · 폰 52 |
| d | `:root` | `:root[data-theme="dark"]` | `--canvas` / `--surface` | `--muted` | `--volt` / `--volt-ink` | 에이전트 룸 `#121214` | `--f-ui` (춤추는 얼굴은 줄 상자가 커서 쓰지 않음) | `--top-h` · 폰 52 |

- 공통 이름: `--field`, `--ink`, `--line`, `--need`.
- 일반 주소는 원격 글꼴을 쓰지 않는다(`switcher.ts withoutRemoteFonts`). 무대는 대체 글꼴에서도 버틴다: 자간 -0.02em, 행간 1.12, 두 줄 고정 줄바꿈. 글꼴을 기다리느라 첫 화면을 비워 두는 일은 미리보기에서만, 최대 1,200ms.
- 독은 라이트에서 `--lms-ui-dock`(검정), 다크에서 `--lms-ui-pane`에 1px `--lms-ui-line`.

## 6. 상태와 저장 (`core/store.ts`)

- 키: 미리보기 `lms-bot.v1.onboarding`, 일반 주소 `lms-bot.v1.live.onboarding`. 두 모드는 서로의 기록을 보지 않는다.
- 가드: `flow.ts isOnboardingRecord`. 정확히 §3 필드만, 값은 모두 열거형(자유 글자 없음), `step:"done"`이면 `completed:true`. 모르는 필드(아이디·비밀번호처럼 보이는 것 포함)나 틀린 step은 거부한다. 손상된 기록은 키를 보존하고 경고(`WARN_CORRUPT`) 한 번, `null`로 읽는다. 다음 진짜 기록이 덮어쓸 때까지 그대로 둔다.
- 저장소 단계: localStorage → sessionStorage → 페이지 메모리 (`tieredStorage`). 한 번 예외를 낸 단계는 그 페이지 동안 버린다. 이 폴백은 경고를 내지 않는다(막힌 저장소는 core가 이미 경고한다). 매 방문마다 처음부터 뜨는 것은 받아들인다. 건너뛰기가 늘 보이므로 비용이 작다.
- 동기화: 다른 탭의 쓰기는 `syncFromStorage`가 키를 정확히 맞춰 `"onboarding"` 범위로 알린다(미리보기 탭에는 live 키가 `"live.onboarding"`으로 보이므로 자기 키가 아니다). 다른 탭에서 `completed:true`가 오면 이 탭의 무대는 애니메이션 없이 착지 끝 상태로 닫는다. 다른 탭이 단계나 예시 선택을 바꾸면 이 탭의 무대를 그 기록대로 정적으로 다시 그린다(쓰기 없음): 보이는 단계와 기록의 단계가 늘 같아서 이 탭의 버튼이 움직인다(repair R13).
- **먼저 쓰고 움직인다.** 전이가 시작되는 순간 목표 단계를 기록한다. 애니메이션 도중 새로고침하면 결과 상태에 정적으로 내린다.

**리듀서** `reduceOnboarding(record, event, now)` — 멱등이다. 바뀌는 것이 없으면 같은 객체를 돌려준다(쓰기 없음).

| 사건 | 언제 | 결과 |
|---|---|---|
| `open` | 무대가 열림 | 기록이 없으면 새 기록(arrive), 있으면 그대로 (재개) |
| `advance {to}` | [예시로 먼저 보기] · [다음] · [내 수업으로 채우기] | 한 칸 앞으로만 (arrive→body→video→board→gate) |
| `connect-now` | 00 [바로 학교 계정 연결] | gate, `skipped:true` |
| `pick {pick}` | 02 후보 칩 · [다시 고르기] · [고르지 않고 다음](null) | `example.pick` (video에서만) |
| `board {boarded}` | 03 [휴강 카드 보드에 올려 보기] · 토스트 [되돌리기] | `example.boarded` (board에서만) |
| `submitted` | 게이트 안에서 구역 폼 제출 (버블되는 `submit`) | `exit:"connect"` (성공 여부 아님) |
| `skip` | 00–03 [건너뛰기]·Esc | done, completed, `skipped:true`, `exit:"later"`. 게이트에서는 `later`와 같다 |
| `later` | 게이트 [나중에 연결]·Esc(폼 입력칸 밖) | done, completed, `exit:"later"` (이미 connect면 connect 유지) |
| `land` | 게이트에서 착지 시작 (A·B·C, 새로고침 뒤 정적 착지) | done, completed, `exit` 없으면 later |
| `returning` | 이미 연결된 학생 | done, completed, `exit:"returning"`, `tour:"done"`. 완료된 기록은 그대로 |
| `tour {state}` | 둘러보기 제안·끝 | 완료된 기록에서만 |
| `replay` | 다시 보기 | arrive, `skipped:false`, 예시 선택 비움, `tour:"pending"`. `completed`와 `exit`는 그대로 |

기록이 없을 때 `open`·`replay` 말고 다른 사건은 새 기록을 바꿀 때만 기록을 만든다.

## 7. 첫 실행 판정 (`shouldOnboard`)

URL 파라미터는 이번 로드에만 적용하고 기록을 바꾸지 않는다(`?drop=`과 같은 방식). `onboarding=0`이 이기고, 명시적 `onboarding=1`은 `?state=`보다 이긴다.

| 조건 | 결과 |
|---|---|
| `?onboarding=0` | 띄우지 않음 (검사·리뷰·다른 레인 E2E) |
| `?onboarding=1` | 기록·phase와 상관없이 00부터 (`resume:false`, 기다리지 않음). 끝나도 completed는 그대로 |
| `?state=…` | 띄우지 않음 |
| 기록 `completed` | 띄우지 않음 |
| 미리보기, 기록 없음 / 미완 | 띄움. 미완이면 그 step에서 정적 재개 (`resume:true`) |
| 일반 주소, phase checking (또는 아직 없음) | `boot()`부터 2,500ms까지 기다림 (`{kind:"wait", ms}`). 넘으면 signed-out과 같다. 뒤늦게 연결됨 계열 답이 오면 무대를 닫고 `returning` |
| 일반 주소, signed-out · server-unavailable | 띄움 (없으면 00, 미완이면 그 step 재개) |
| 일반 주소, 그 밖, 기록이 gate + `exit:"connect"` | `land`: 착지를 정적으로 그리고 완료 |
| 일반 주소, 그 밖 | `returning`: 띄우지 않고 기록 |

## 8. 라우팅과 needs 대상

- `liveDefaultView`: 무엇이든 답이 오면 `"today"`, 아직이면 null. signed-out도 오늘이다(해시를 쓰지 않는다). check.mjs `LIVE["signed-out"].defaultHash`는 `""`.
- 무대가 떠 있는 동안 경로는 `#today`로 고정한다. 다른 해시로 바뀌면(뒤로 가기, 직접 입력) 무대를 '건너뛰기'로 닫고 그 경로를 존중한다.
- **needs 대상** (`live-model.ts need()`, 대상을 정하는 유일한 곳): account 키 → `{ kind: "connect" }`, meta '학생 계정', 버튼 말 '…하러 가기'. retry 키 → 설정 화면, meta '설정 · 학생 계정'. DP03.2의 "needs는 항상 설정으로"를 바꾼다.

| phase / 조건 | id | key | 버튼 말 |
|---|---|---|---|
| signed-out | need-account-connect | account | 계정 연결하러 가기 |
| rejected | need-account-rejected | account | 다시 연결하러 가기 |
| needs-user | need-account-action | account | 로그인 확인하러 가기 |
| reauth | need-account-reauth | account | 다시 연결하러 가기 |
| unverified | need-account-verify | account | 로그인 다시 확인하러 가기 |
| verified + 라운드 로그인 확인 필요 | need-account-relogin | account | 로그인 다시 확인하러 가기 |
| verified + not_started | need-account-collect | account | 수집 시작하러 가기 |
| server-unavailable | need-account-unreadable | retry | 설정에서 다시 확인 |
| verified + 막힘 | need-account-blocked | retry | 설정에서 다시 시도 |
| verified + 실패 과목 | need-account-failed | retry | 설정에서 실패한 과목 다시 수집 |
| verified + 요청했는데 시간표 없음 | need-account-timetable | retry | 설정에서 다시 수집 |

**옵션 Target 처리기 14곳** (connect → `ctx.ui.openConnect(el)`):

| # | 자리 | 상태 |
|---|---|---|
| 1 | a `app.ts` `follow()` (needs 띠, ⌘J, 받은 것) | U1 |
| 2 | b `shell.ts` `actNeed()` (`[data-need]`, 알약) | U1 |
| 3 | b `today.ts` 받은 것 CTA | 해당 없음 (미리보기 받은 것만, connect 없음) |
| 4 | c `overlays.ts` ⌘J `[data-q]` | U1 |
| 5 | c `overlays.ts` ⌘K '지금 필요해요' 행: 늘 `go("settings")` | U2 (need의 대상을 따른다) |
| 6 | c `today.ts` `goNeed` (미리보기) | U1 |
| 7 | c `today.ts` 받은 것 동사 | U1 |
| 8 | c `today-live.ts` `#c-n-go` | U1 |
| 9 | d `shell.ts` ⌘J 패널 `data-need` | U1 |
| 10 | d `today.ts` `needAction` | U1 |
| 11 | d `shell.ts` `needWord` (connect면 버튼 말 = `n.primary`) | U1 |
| 12 | c `today-live.ts` 과목 띠 '설정 열기' (needs가 있으면 숨김) | U1 |
| 13 | a `shell.ts` 과목 화면 버튼: 말은 `needs[0].primary`, 대상은 설정 | U2 (`[data-course-need]`가 그 need의 대상을 따른다. need가 없으면 '설정에서 학생 계정 보기') |
| 14 | d `courses.ts` `needLink()` 과목 화면의 첫 need 버튼(전에는 `#settings` 링크) | repair 1 (88b58730: 대상이 connect면 `[data-need-connect]` 버튼이 `ctx.ui.openConnect(el)`로 게이트를 연다. 다른 need는 말과 설정 링크 그대로) |

말만 바꾼 곳(U2): c `overlays.ts` ⌘J 버튼은 connect need면 그 need의 말(`n.primary`), retry면 '설정 열기'. b `today.ts` 로딩 꼬리는 '학생 계정'. 게이트를 연 버튼을 `returnFocus`로 넘기도록 c `today.ts` `goNeed`, d `today.ts` `needAction`도 버튼을 받는다. 닫히는 패널 안의 버튼(c ⌘J·⌘K, d ⌘J)은 넘기지 않는다: 닫을 때 그 버튼이 없거나 숨어 있으면 게이트가 오늘 needs 띠의 버튼에 초점을 둔다.

## 9. 연결 게이트

**손잡이** (`student-connect.ts`, U2 구현):

```ts
interface ConnectionSubmission { pending: boolean; answer: Pick<StudentConnectionView, "state" | "verification"> | null }
interface ConnectionHandle {
  readonly section: HTMLElement;   // #live-connection: 폼과 앱의 유일한 비밀번호 칸
  openForm(options?: { preventScroll?: boolean }): void;  // '계정 연결'과 같다. 아이디 칸에 포커스, 비밀번호는 빈 채. 이미 열린 폼은 그대로 둔다. preventScroll: 무대 게이트가 연 포커스는 스크롤하지 않는다(repair r5, 무대가 게이트를 직접 놓는다)
  closeForm(): void;               // 폼의 '취소'와 같다. 폼을 숨기고 비밀번호 칸과 오류를 비운다. 게이트가 닫힐 때마다 부른다(제출 중에는 다시 입력된 비밀번호만 비우고, 폼의 표시와 오류는 답이 정한다)
  collect(): boolean;              // '수집 시작'과 같다. 구역이 다른 요청 중이면 false(아무것도 안 보냄). [첫 읽기 시작] 클릭에서만 부른다
  collecting(): boolean;           // 구역의 수집 요청이 진행 중인가(구역 자기 [수집 시작]이든 collect()든)
  collectsSent(): number;          // 이 페이지에서 구역이 보낸 수집 요청 수(어느 버튼이든, 나갈 때 센다). 게이트가 날아가는 동안 못 본 요청도 안다(repair r4)
  submission(): ConnectionSubmission | null;  // 이 페이지의 마지막 제출, loginId 없이, 메모리에만. '연결 해제'가 시작되면 다시 null
  reload(): void;                  // 구역의 '다시 확인'과 같다. GET connection을 다시 읽고 구역을 다시 그린다. 구역이 다른 요청 중이면 아무것도 안 한다. 04가 열릴 때 부른다(repair R15)
}
```

- 구역만 빌려 온다: core 내부 `connectSlot(el)`이 `handle.section`을 원래 부모·다음 형제와 함께 기억하고 옮긴다. `accountSlot`과 같은 토큰 규칙(최신 자리만 유효, 자리가 문서를 떠나면 즉시 되돌림). check.mjs `account` 규칙(오늘·설정에서 `#lms-account` 안의 `#live-connection`)은 게이트가 열려 있으면 실패하므로, 게이트가 닫힌 안정 프레임에서만 잰다.
- `.student-live button` 스타일은 옮겨진 구역을 따라오지 않는다. 게이트가 구역 버튼 스타일을 따로 준다(`onboarding.css` `.lms-gate #live-connection …`).
- `submission()`은 제출 순간 `{pending:true}`가 되고(`onChanging` 전), 답이 오면 `onChanged` 전에 `{pending:false, answer}`가 된다. 그래서 게이트는 'changing'과 'changed' 어느 쪽에서 다시 그려도 그 시도를 안다. 돌려주는 값은 매번 복사본이다. '연결 해제'가 시작되면 null로 돌아간다. 그 답이 말하던 계정이 지워지는 중이므로, 지난 '확인했어요'가 현재 상태로 읽히지 않는다.
- 게이트가 닫힐 때(Esc·닫기·나중에·막·경로 변화) `closeForm()`을 불러 입력한 비밀번호를 페이지에 남기지 않는다. 제출이 도는 동안 학생이 비밀번호를 다시 입력했어도 마찬가지다. 다음에 열거나 설정 화면에서 보아도 비밀번호 칸은 비어 있다. 포커스 가둠은 시트의 포커스 가능한 요소만 안으로 치므로, 본문을 클릭해 패널에 포커스가 있을 때 Shift+Tab을 눌러도 페이지 밖으로 나가지 않는다.
- 구역 자기 [수집 시작]으로 보낸 요청도 첫 읽기다. 게이트는 `collecting()`을 보고 '첫 읽기를 요청하고 있어요'라고 말하며, 그동안 동의 문구와 [첫 읽기 시작]을 보이지 않는다. 게이트가 날아가는 동안 그리지 못했어도(제출 확인 답 뒤 연결을 다시 읽는 사이에 눌러 바로 답이 옴, 게이트가 닫힌 채 설정에서 누름) `collectsSent()`가 늘었으므로 다음 live 변화에서 첫 읽기로 친다(repair r4 gate-2). 막힘·실패 과목·라운드 없는 committed에서 구역의 [수집 다시 시도]·[다시 수집]이 도는 동안 게이트는 '다시 읽기를 요청하고 있어요'라고 한다(gate-6). 그 요청은 첫 읽기가 아니라서 답 뒤에는 서버의 상태가 말한다.
- U2 구현 (`core/onboarding/gate-sheet.ts`, DOM 없는 부분은 `tests/web-onboarding-gate.test.ts`):
  - `createSectionSlot(section)` → `{ slot(el) → restore, guard() }`. context.ts `connectSlot`이 감싸고, `guardAccount()`가 커밋·경로·live 변화마다 `guard()`도 부른다.
  - `describeIdField(section, id)` → 되돌리기 (repair r6, UX 재감사): 게이트(무대 04 칸 `TRUST_LINE_ID.stage` = `lms-onb-gate-trust`, 단독 시트 `TRUST_LINE_ID.sheet` = `lms-gate-trust`)가 구역을 빌릴 때 아이디 칸의 `aria-describedby`에 그 게이트의 신뢰 블록 id를 더하고, 구역을 돌려줄 때 그 id만 뺀다. 칸이 원래 가진 `aria-describedby`는 그대로다(더하기만): 게이트 밖 구역 마크업은 바뀌지 않는다. 포커스가 아이디 칸에 내려앉으면 화면 읽기가 신뢰 블록의 첫 두 줄을 함께 읽는다.
  - `trustBlock(doc, text, id)` (repair r7 U4): 두 게이트가 신뢰 블록(`flow.ts TRUST`, 한 줄씩)을 한 블록(`p.lms-gate__trust`)으로 그리되 위의 id는 첫 두 줄(누가 운영하는지, 비밀번호가 어디로 가는지)을 감싼 `<span>`에만 둔다. 그래서 칸의 설명은 199자(세 줄)가 아니라 125자다: 포커스마다 비밀번호를 칠지 정하는 데 필요한 두 줄만 읽는다. 셋째 줄(저장된 비밀번호는 다시 나오지 않고 [연결 해제]로 지운다)은 블록에 그대로 보이고, 읽기 순서에서 폼 앞에 있다.
  - `sheetButtons(view)`: 시트의 버튼은 `gateView`의 `primary`·`exit`뿐이다. 단독 시트에는 착지 무대가 없으므로 `land`와 자동 착지 A(`canLand:"auto"`)는 [오늘로 가기](닫고 `#today`), `later`는 닫기.
  - `shouldOpenForm(prev, next)`: 폼 화면이 처음 보일 때만 `openForm()`. 같은 화면을 다시 그릴 때는 부르지 않는다(입력 중인 값과 오류를 지우지 않는다).
  - `firstReadAfter(state, phase, notStarted)`: [첫 읽기 시작]을 누르고 `collect()`가 true면(또는 첫 읽기가 갈 길인 자리에서 구역이 collect를 보냈으면) `sent`, 답 뒤 구역이 다시 읽을 때(checking) `answering`, 그다음 답이 온 phase에서 `idle`. 그래서 거절된 요청 뒤에 '요청하고 있어요'에 갇히지 않는다. 답이 온 phase가 verified인데 수집이 여전히 not_started면(503·시간 초과) `missed`: 게이트가 '첫 읽기가 시작되지 않았어요'라고 하고 [첫 읽기 시작]을 다시 내민다(학생의 클릭으로만, repair R14). `missed`는 서버가 not_started라고 하는 동안만이고, 그 연결이 끝나면(새 제출, '연결 해제'로 `submission()`이 null, 세션 없는 phase: signed-out·rejected·needs-user·unverified·reauth) `idle`로 돌아간다. 새 계정에는 동의 문구와 함께 '학교 로그인을 확인했어요'가 다시 나온다(repair r4 gate-1). 시트가 닫혀 있어도 live 변화를 따라간다.
  - 다시 그리기는 마이크로태스크로 모은다. 구역은 자기 콜백 직후 폼을 숨기므로(`form.hidden = true`), 그 뒤에 `openForm()`이 돌아야 거절된 시도에서 폼이 다시 열린다.
  - `createGateMemory(live)` (repair r2, r4): 페이지에 하나다. context.ts `boot()`가 live 원천과 함께 한 번 만들고(원천의 다른 리스너보다 먼저 구독) 단독 시트와 무대(`createStage` → `createStageGate`)에 같은 것을 건넨다. 그래서 무대가 보내고 잃은 첫 읽기를 바로 뒤에 연 시트도 안다(gate-3). 기억은 live 원천을 스스로 따라가며 스냅숏마다 연결이 바뀌었는지(새 제출·연결 해제·세션 없는 phase), `collectsSent()`가 늘었는지(늘었고 그 직전 자리가 첫 읽기가 갈 길이었으면 `sent`: verified + not_started, 또는 phase가 따라오는 중인 이 페이지의 확인 답), `firstReadAfter`, `answerSpent`를 돈다. `view()`는 아무것도 바꾸지 않는다(그리기가 상태를 바꾸지 않음, gate-7): 쓰지 않은 제출 답, 첫 읽기 상태, 지금 도는 collect(`collecting()`, 첫 읽기 자리면 첫 읽기, 다른 자리면 `gateView`의 `collecting`)로 `gateView`를 그린다. `firstRead()`는 학생의 클릭에서만 `collect()`를 한 번 부른다. `opened()`는 게이트가 열릴 때 부른다: 열리기 전에 온 답은 그 전 열림의 것이므로 쓴 것으로 치고, 게이트는 지금의 연결 상태를 그린다(code-2: 확인 불가 답 뒤 [오늘로 가기] → 다시 열면 지난 판정이 아니라 폼이 다시 열린다. 구역 자신의 상태 문구는 구역의 것이라 그대로다). 열릴 때 아직 도는 제출은 이번 열림의 것이라 그 답은 보인다. 첫 읽기는 열림이 아니라 연결의 것이라 `opened()`가 지우지 않는다. 구역 자기 버튼을 누르면(슬롯 클릭) 두 게이트 모두 다시 그린다. DOM 없는 시험은 실제 모듈을 돈다(`tests/onboarding-gate-page.ts`).
  - 막(1440): 다시 그리기로 판이 짧아지면(요청이 나가며 동의 문구와 버튼이 빠짐) 600ms 동안 막 클릭으로 닫지 않는다. 그래서 [첫 읽기 시작]을 두 번 눌러도 두 번째가 막에 떨어져 시트가 닫히지 않는다(gate-5, 요청은 여전히 1회).
  - 시트는 `#lms-onboarding`(없으면 `#app` 바로 뒤에 만든다)에 `data-mode="gate"`, `data-step="gate"`로 그린다. 무대(`data-mode="stage"`)가 떠 있으면 열지 않는다. 열려 있는 동안 `#app`과 `.lms-switcher`는 `inert`, 키 입력은 시트가 만들어질 때(옵션이 마운트되기 전) 붙인 window 캡처 리스너가 먼저 받으므로 옵션 단축키로 새지 않고, 포커스가 `<body>`로 떨어져도 Esc와 Tab 가두기가 동작한다, 경로가 바뀌면 닫힌다.
  - 서버 사유(`aux`)는 [자세히] 안에 원문으로만 보인다.

**`gateView(phase, connection, overview, capabilities, { submission, requested, missed, collecting })`** → `{ chip, title, lines, steps, pose, word, next, form, primary, exit, canLand }`. 모든 phase를 빠짐없이 다룬다(switch). `lines[].aux`가 참인 줄만 서버 사유이고 원문 그대로다. 상태 단어로 쓰지 않는다. collection 사유는 `collectReason` 규칙대로 한국어 원문만 보이고 내부 코드는 보이지 않는다.

- 우선순위: 저장된 phase(rejected · needs-user · reauth · unverified · verified)가 이긴다. 세션이 없는 phase(signed-out · server-unavailable · checking)에서는 이 페이지의 제출 답이 먼저, 그다음 진행 중인 첫 읽기(`requested`), 그다음 phase다. 그래서 제출·수집 직후의 checking과 잠깐의 server-unavailable이 '연결 상태를 확인하지 못했어요'로 깜빡이지 않는다.
- `next`: form(구역 폼) · primary(게이트 주 버튼) · section(구역 자기 버튼) · wait(다음 답) · land(착지 A 자동).
- `exit`: 독의 다른 버튼 하나. 연결 전 [나중에 연결], 연결 뒤(또는 읽을 수 없을 때) [오늘로 가기].
- `canLand`: `"auto"`는 착지 A만. unverified·server-unavailable·제출 결과 확인 불가는 `"button"`이고 버튼은 '오늘로 가기' 하나.

| 상황 | 제목 | 다음 | 포즈 · 칩 |
|---|---|---|---|
| signed-out, 제출 전 | 이제 내 수업으로 채워 볼까요? | 폼(연다) · [나중에 연결] | waiting-you · 나를 기다림 |
| 제출 중 | 학교 로그인을 확인하고 있어요 | 기다림 · [나중에 연결] | reading · 확인 중 |
| 제출 답: 확인 불가 (오늘 모든 실제 제출) | 이번 연결은 아직 확인되지 않았어요 | [오늘로 가기] → 착지 B | oops · 로그인 확인 불가 |
| 제출 답: 거부 | 학교 로그인이 거부됐어요 | 폼(다시 연다) · [나중에 연결] | waiting-you · 나를 기다림 |
| 제출 답: 직접 로그인 필요 | 학교 확인이 한 번 더 필요해요 | [다시 연결하기] | waiting-you · 나를 기다림 |
| 저장된 rejected / reauth | 학교 로그인이 거부됐어요 / LMS 연결이 만료됐어요 · 다시 인증해 주세요 | 폼(연다) | waiting-you · 나를 기다림 |
| 저장된 needs-user | 학교 확인이 한 번 더 필요해요 | [다시 연결하기] | waiting-you · 나를 기다림 |
| 저장된 unverified | 학교 로그인을 아직 확인하지 못했어요 ('로그인 정보는 저장돼 있지만…') | [오늘로 가기] → 착지 B | oops · 로그인 확인 불가 |
| server-unavailable | 서버가 지금 답하지 않아요 | 구역의 [다시 확인] · [오늘로 가기] | oops · 서버 응답 없음 |
| checking | 연결 상태를 확인하고 있어요 | 기다림 | reading · 확인 중 |

The gate's title never repeats the borrowed section's headline (DP04.7, #858; check group `dup`, rule DUP1). In the unverified-answer, needs-user and server-unavailable states the section's headline already states the action ('지금은 학교 로그인을 확인할 수 없어요.', '학교 로그인을 직접 마쳐 주세요.' where #861 puts focus, '연결 상태를 확인하지 못했어요.'), so the gate's h2 names the situation instead. Neither line is hidden; a screen reader reads both, in order.

| verified + not_started | 학교 로그인을 확인했어요 ('누르면 첫 읽기를 요청해요') | **[첫 읽기 시작]** · [오늘로 가기] | waiting-you · 나를 기다림 |
| 첫 읽기 요청 중 (제출 확인 답 뒤 phase가 따라오는 중에 구역 [수집 시작]을 눌렀을 때도) | 첫 읽기를 요청하고 있어요 | 기다림 · [오늘로 가기] | reading · 작업 중 |
| 첫 읽기가 전달되지 않음 (답은 왔는데 여전히 not_started: 503·시간 초과) | 첫 읽기가 시작되지 않았어요 ('다시 누르면 첫 읽기를 요청해요') | **[첫 읽기 시작]**(다시, 학생의 클릭) · [오늘로 가기] | oops · 오류 |
| verified + overview 읽는 중 | 학교 로그인을 확인했어요 | 기다림 | reading · 작업 중 |
| verified + committed, 저장된 라운드 없음 (#843 이전 기록) | 이전 읽기 결과를 확인할 수 없어요 ('아래 연결 구역의 [다시 수집]') | 구역의 [다시 수집] · [오늘로 가기] | waiting-you · 나를 기다림 |
| verified + 라운드 있는 committed, 시간표 없음 | 읽기를 요청했어요 | [오늘로 가기] | reading · 작업 중 |
| verified + 라운드 있는 committed, ready | 내 시간표를 찾았어요 ('시간표에서 n과목을 찾았어요') | **착지 A (자동)** | done · 완료 |
| verified + 막힘 | 읽기가 막혔어요 | [오늘로 가기] (다시 시도는 구역에서 직접) | oops · 오류 |
| 막힘 · 실패 과목 · 라운드 없는 committed에서 구역의 다시 수집이 도는 중 (`collecting`) | 다시 읽기를 요청하고 있어요 | 기다림 · [오늘로 가기] | reading · 작업 중 |
| verified + 라운드 로그인 확인 필요 | 학교 로그인을 다시 확인해 주세요 | 폼(연다) · [오늘로 가기] | waiting-you · 나를 기다림 |
| verified + 실패 과목 | 읽지 못한 과목이 있어요 / 읽기를 마치지 못했어요 | [오늘로 가기] | oops · 오류 |
| verified + overview 읽을 수 없음 | 시간표를 읽지 못했어요 | [오늘로 가기] | oops · 오류 |

- **단계 표시줄** ①학교 로그인 확인 → ②시간표에서 과목 찾기 → ③공지 본문 읽기. 칸은 실제 답이 올 때만 바뀐다(가짜 타이머·퍼센트 없음). ③은 `LIVE_CAPABILITIES.notices`가 false인 동안 '준비 중'. 과목 수는 '모름'이거나 'n과목'이고, 과목 없는 시간표는 '과목 없음'이라고 말로 쓴다(맨 0 없음).
- **라운드 없는 committed** (repair R17): #843 이후 수집 응답은 늘 그 라운드(`collection.result`)를 함께 저장하므로(게이트웨이 `handleStudentCollect`), 라운드 없는 `committed`는 그 전에 저장된 기록이다. 구역은 '이전 수집 결과를 확인할 수 없어요. 다시 수집해 주세요.'라고 하고 게이트도 같은 뜻만 말한다. 완료·done 포즈·작업 중을 쓰지 않고 스스로 착지하지 않는다. '읽기를 요청했어요'와 '내 시간표를 찾았어요'는 라운드가 있는 `committed`만이다.
- **제출 전 카피** (live, signed-out, repair r3 D8로 세 줄): '연결은 학교 로그인만 확인해요 · 연결한 뒤 [첫 읽기 시작]을 누르기 전에는 읽지 않아요 · 과제 제출은 하지 않아요', '첫 읽기로 보이는 것 · 내 시간표(과목·요일·교시)', '준비 중 · 공지 본문 읽기 · 마감 읽기'. 뒤 둘은 `LIVE_CAPABILITIES`에서 나온다. '준비 중'에는 때를 말하는 낱말('곧' 등)을 붙이지 않는다(r3 D6: 뒷받침하는 일정이 없다).
- **거부 카피** (제출 답 거부·저장된 rejected, r3 D5): '학교가 이 아이디와 비밀번호로는 로그인을 받지 않았어요 · 아이디와 비밀번호를 다시 확인해 주세요' + '이번 시도는 저장되지 않았어요'(제출 답) / '다시 연결하기 전에는 아무것도 읽지 않아요'(저장된 상태). 학교의 사유는 옆의 구역이 제 문구로 보이므로 게이트는 되풀이하지 않고 자세히에도 두지 않는다. 게이트 안(무대 칸·단독 시트)에서는 구역의 거부 헤드라인('학교 로그인이 거부되어 연결에 실패했어요.')과 사유가 없을 때의 폴백('거부 사유가 전달되지 않았어요.')을 보이지 않는다: 게이트 제목과 첫 줄이 같은 뜻을 더 쉬운 말로 하고, 폴백은 시스템 고장처럼 읽혔다(repair r5 M2, 심사 3/3). 학교가 사유를 주면(`rejected-reason`) 그 줄은 남는다.
- **구역 상태의 이름표** (repair r5 M2, BE07 구역 마크업의 좁은 예외): `student-connect.ts render`가 상태 요소(`#live-connection [role="status"]`)에 `data-presentation`을 단다 — `unconnected`·`unverified-attempt`·`rejected`(사유 없음)·`rejected-reason`·`needs-user`·`unverified`·`verified`·`round`·`round-blocked`·`sign-in-required`·`verification-required`·`identity-mapping-required`·`unavailable`, 요청 중이면 `checking`·`connecting`·`collecting`·`disconnecting`(`ConnectionPresentation.kind`). 보이지 않는 속성 하나를 더할 뿐 구역의 문구·구조·설정 화면은 그대로다(U2 행의 '마크업 변경 없음'에 대한 좁은 예외, 결정 행 초안 참고). `onboarding.css`는 `:is(.lms-gate, .lms-onb-gate)` 안에서만 게이트가 이미 하는 말 — `rejected`의 줄 전부, `rejected-reason`의 헤드라인, `unconnected`의 둘째 줄('LMS 계정을 연결하면 시간표 수집을 시작할 수 있어요.': 게이트의 '첫 읽기'와 섞인 '수집', r3 D7이 이 훅이 없어 미뤘던 것) — 을 숨긴다. 수집 중·오류·복구·학교의 사유 등 게이트가 되풀이하지 않는 줄은 숨기지 않는다.
- **신뢰 블록** (repair R2, `flow.ts TRUST`): 폼이 다음 단계인 모든 뷰(폼이 열리거나 [다시 연결하기]가 여는 뷰)에서 폼 옆에 한 덩어리로 둔다. 단독 시트와 무대 게이트가 같은 `gateView` 줄(`trust: true`)을 그린다. 문장마다 근거가 코드에 있다: '바이브코딩 대회 출품작 · 숭실대 공식 서비스가 아니에요'(README.md:3), '이 사이트 서버로 보내 학교 로그인을 확인'(student-connect.ts `submitStudentConnection`, 게이트웨이 `handleStudentConnect`), '확인되면 서버의 키로 암호화해 보관, 확인되지 않으면 아무것도 저장하지 않아요'(게이트웨이 student-connection.ts 197–210, packages/vault/src/credentials.ts `CredentialVault.store` AES-256-GCM 봉투), '화면이나 응답에 다시 나오지 않아요'(durable/student-connection.ts 머리말, `connectionView`는 loginId만), '연결한 뒤에는 설정 · 학생 계정의 [연결 해제]로 지울 수 있어요'(`handleStudentDisconnect` → `StudentConnectionStore.disconnect` → `CredentialVault.revoke` DELETE; 연결 전·무대·시트에는 설정 · 학생 계정 항목이 없어서 '연결한 뒤에는', r3 D3). 어느 학교 호스트에 로그인하는지는 쓰지 않는다: `LMS_VERIFY`가 아직 묶여 있지 않다. 서버가 언제 비밀번호를 푸는지도 쓰지 않는다: 그걸 하는 코드가 아직 묶여 있지 않다(수집기의 `STUDENT_COLLECTION_SOURCE`는 구현이 없는 선택 포트, r3 D4).
- **미리보기 게이트** (`previewGateView`): 폼 자리에 미리보기 안내 한 단락(`context.ts previewNotice`, 버튼 없음). 설정 패널의 합성 대화상자 버튼은 게이트에 두지 않는다: 그 대화상자는 개발자용 경로 선택(OpenRouter · API 키 / ChatGPT 로그인)이지 학생 연결 화면이 아니다(r3 D1). 주 버튼 [예시 워크스페이스로 계속] → 착지 C. '연결됨' 흉내는 없다.
- **게이트 단독 모드** (`ctx.ui.openConnect`, `data-mode="gate"`): 온보딩 뒤 needs 버튼·예시 자리·다시 보기가 연다. 1440은 위 막대 아래로 내려오는 판(최대 720px) + 반투명 막, 390은 아래 시트(`max-height: calc(100dvh - 24px)`, `visualViewport`에 맞춰 들어 올림, 입력칸 포커스 때 `scrollIntoView({block:"center"})`). `role="dialog" aria-modal="true"`, 포커스 가둠, Esc·닫기면 연 버튼으로 포커스. 마스코트 없음(옵션 알약의 마스코트가 이미 하나).
- **제출 감지**: 게이트는 구역 폼의 `submit`(버블)을 보면 `submitted` 사건을 기록한다. 아이디·비밀번호는 읽지 않는다.

## 10. 단계 (화면과 카피)

공통: 위 막대(1440 56px, 390 52px; 왼쪽 '오늘'과 '예시 화면' 칩, 박자 1부터 오른쪽에 '다음 수업' 칩), 자라는 내비(1440 왼쪽 220px, 390 아래 56px 탭바; 박자 1에 '오늘' 하나), 독(유일한 내레이터, 마스코트 하나, 단계 칩 · 상태 칩 · 제목 · 설명 · 주 버튼 하나 · [건너뛰기] · 위 가장자리 4칸 막대 — 예시 세 칸(칩의 n/3)과 넷째 칸 낱말 '연결', live·미리보기 같음(repair r3 C2)). 상태 칩은 작업 중 · 나를 기다림 · 완료 · 확인 중 · 오류만 쓴다. '대기'는 쓰지 않는다.

**00 도착** (첫 5초). 1440 가운데 880px 단: 워드마크 `LMS-BOT` + '숭실대 LMS를 대신 읽는 에이전트', 오른쪽 위 [안내 건너뛰기](무엇을 건너뛰는지 말한다, repair r3 C3); 마스코트 idle-wave 104px; 눈썹 줄 검은 칩 `숭실대 LMS` + '대신 읽어 주는 에이전트'; H1 두 줄 60px(UI 글꼴) **학교 LMS는 에이전트가 읽고, / 너는 고르기만** ('고르기만'에 강조색); 부제 18px **공지·과제·강의 영상을 제목 말고 본문까지 읽고, 꼭 볼 것만 '오늘' 한 화면에 모아요.**(에이전트가 하도록 만든 일); 그 바로 아래 **지금 되는 것** 한 줄 '지금 읽을 수 있는 것은 내 시간표예요 · 공지 본문·마감·강의 영상은 준비 중이에요'(`arriveToday(LIVE_CAPABILITIES)`, 강의 영상은 능력 플래그가 없어 늘 준비 중); 증거 카드 600px; 버튼 [예시 3장면 보기 · 그다음 연결](주) [바로 학교 계정 연결](보조); 바닥 줄 '과제 제출과 날짜 확정은 언제나 직접 해요.'. 390: H1 34px 세 줄(`<br>`), 마스코트 64px 옆에 눈썹 줄 전체 '숭실대 LMS · 대신 읽어 주는 에이전트'(학교 공식 화면이 아니라 에이전트라는 것이 390에서도 보인다, repair r3 C1; 밀도 ≤ 24는 증거 카드의 [공지] 태그를 숨기고 ↻를 아이콘만으로 그려 지킨다 — 출처 줄이 '학교 LMS 공지'라고 이미 말하고, 버튼 이름은 '다시 보기' 그대로), 버튼은 아래 고정 띠(주 52px 전체 폭, 보조 44px 텍스트 버튼). 글자와 두 버튼은 첫 프레임에 다 그려져 있고 움직이는 것은 증거 카드 하나다(글꼴 대기 없음).
- **원 스펙과의 충돌 (repair R1)**: 원 스펙의 00은 부제만으로 공지·과제·강의 영상 읽기를 현재형으로 약속했다. 일반 주소에서 그 능력은 아직 없다(`LIVE_CAPABILITIES` = 시간표만). 진실성(소유자 결정 3)이 이기므로 '지금 되는 것' 줄을 더했고, 이 판단은 소유자 확인 대상이다(§14).
- 증거 카드(예시, 클릭 없이 한 번, 로드 후 3.0초 안에 끝): `자료구조` · '오늘 · 목요일' · [공지] · [예시] / **목요일 수업 안내** / '제목만 보면 평범한 공지예요' → 훑기 → 본문 한 줄(근거 구간 형광) → [휴강] 도장, 제목이 **자료구조, 오늘 3-4교시 휴강**으로, 취소선 '원래 제목 · 목요일 수업 안내', '에이전트 판단 · 제목엔 없고 본문에 있었어요', '원문 · 학교 LMS 공지 · 예시' → 끝에 '↻ 다시 보기'(카드 윗줄 오른쪽 끝; 390은 '원래 제목 ·' 라벨을 지키고 ↻는 낱말 없이 같은 줄에 남아 줄바꿈하지 않는다, repair r3 C4). 재생은 페이지 수명당 한 번, 재개·재방문은 끝 상태 정적.
- 밀도: 보이는 글자 요소 1440 ≤ 30, 390 ≤ 24, 대상 ≤ 6. 포커스는 빼앗지 않는다.

**01 제목 말고 본문 (1/3)**. 증거 카드가 같은 요소인 채로 '새로 온 것' 첫 자리로 이동. 오늘 수업 판(예시: 자료구조 3-4교시 · 현대소설의 이해 5-6교시 · 통계학 입문 7-8교시)에서 자료구조 행에 빗금·취소선·[휴강]. 위 막대 칩 '다음 수업 · 5-6교시 현대소설의 이해 · 예시'. 독 제목 **본문에서 찾은 휴강은 '오늘 수업'에서 바로 지워요**, 설명 '제목만 봤다면 놓쳤을 공지예요. 근거가 된 원문 줄은 늘 같이 남겨요.', [다음]. 카드 안에는 버튼이 없다.

**02 영상에서만 나온 말 (2/3)**. 두 번째 카드 `현대소설의 이해` · [▶ 영상에서만] · [예시], **쪽지시험 예고 — 날짜는 직접 골라요**, 전사 '▶ 24:16 "다음 주 금요일에 쪽지시험 있어요"', 후보 칩 [다음 주 금 · 오늘 기준] [이번 주 금(내일) · 강의한 주 기준](같은 모양, 인용된 말 그대로의 읽기가 먼저 — repair R3). 마감 판 '쪽지시험 · 후보 2개 · 예시'. 독 **날짜가 모호하면 후보까지만 올려요**, '둘 중 하나를 골라 보세요. 고른 날짜만 마감에 올라가요.', [고르지 않고 다음](조용한 버튼: 주 행동은 카드의 칩). 고르면 칩 복제본이 마감 행(390: 새 '캘린더' 탭)으로, 행이 'D-1 · 쪽지시험 · 이번 주 금 · 직접 고름', 카드 안에 '이번 주 금으로 정했어요 · 다시 고르기', 내비에 캘린더 + 배지 1, 독 **고른 것만 확정돼요** '고른 날짜만 마감에 올라가요. 예시라서 실제 캘린더에는 쓰지 않았어요.' [다음].

**03 너는 고르기만 (3/3)**. 요약 띠(예시): '예시 · 아침에 읽은 것' / **오늘 새로 온 2건 · 휴강 1** / '에이전트가 공지 본문과 강의 영상을 읽고 골랐어요. 확정과 제출은 직접 해요.' / LCD `2` 새로 온 것 · `1` 휴강 · D-1/D-8/후보(숫자 칸은 0 채움 없이 한 가지로, D-n의 'D-'는 UI 글꼴로 그려 숫자 글꼴의 D가 0으로 읽히지 않게 — 마감 배지도 같다, repair r3 C6). 카드에 행 동작(카드1 [보드에]·[봤어요], 카드2 [봤어요]). 독 **모으는 건 에이전트, 고르고 옮기는 건 직접**, [휴강 카드 보드에 올려 보기](카드1 [보드에]와 같다) → 복제본이 새 보드 내비로, 토스트 '보드에 올렸어요 · 예시 [되돌리기]'(단계가 넘어가면 즉시 사라짐; 640px 초과에서는 독 안의 한 줄이라 장면 글자와 02의 고른 날짜 칩을 덮지 않고, 보드 버튼이 보이는 한 그 칩도 독 위에 남게 스크롤한다 — 390은 독 위, repair r3 C5), 주 버튼이 [내 수업으로 채우기 →], 설명 '예시라서 실제 보드에는 아무것도 쓰지 않았어요.'.

**04 게이트**. 무대의 '필요해요' 칸이 요약 띠 아래에 열린다. 칩 '학교 계정 연결 · 한 번만', §9. 열릴 때 live는 `LiveSource.refresh()`로 연결·구역·시간표를 다시 읽는다(스냅숏을 먼저 비워 '확인하고 있어요', 01–03 사이에 다른 탭에서 연결했으면 그 상태로, repair R15). 독 '연결', 들어올 때(①이 아직 todo) 제목 '학교 계정 연결'·설명 '예시는 여기까지예요. 연결하면 예시를 모두 치우고 내 수업만 보여 줘요.', 답이 게이트를 바꾼 뒤에는 게이트의 제목이 화면(위 막대와 독 사이)에 있는 동안 단계 이름('학교 계정 연결')만 말하고 설명은 비운다 — 같은 말을 두 번 하지 않는다(repair r5 M2: 1440에서 독이 '학교 로그인이 거부됐어요'와 첫 줄을 되풀이했다). 제목이 화면 밖일 때(390, 폼까지 내려간 뒤)만 게이트의 제목과 첫 줄로 요약한다(R10). 무대가 스크롤할 때마다 한 프레임에 한 번 다시 잰다(`gateDockWords(v, mode, titleSeen)`). 버튼은 `exit` 하나. 390에서 게이트 입력칸에 포커스가 있으면 예시 탭바가 비키고(독은 제자리: 칸의 포커스를 푸는 누름이 독 버튼에 떨어지므로 독이 움직이면 그 클릭을 잃는다), 키보드가 열려 `visualViewport`가 줄면 포커스된 칸을 가운데로 다시 올린다(R9).

**05 착지** (`done`이 되는 순간): 예시 먼저 퇴장(유령 복제 후 페이드, '예시는 모두 치웠어요') → `#app` inert·숨김 해제 → 무대 칸이 같은 이름의 `[data-lms-region]`으로 이동만 하는 FLIP → 무대 퇴장 → 마스코트가 보이는 `#app [data-lms-mascot]` 자리로 날아가 사라지고 옵션 마스코트가 나타남.
- A (검증됨): 실제 과목 칩이 `[data-lms-item]` 순서로 하나씩 등장(실제 항목의 등장일 뿐 가짜 진행이 아니다). 독 **이제 내 '오늘'이에요**, 영수증 줄은 게이트 `steps`에서 ('학교 로그인 확인 ✓ · 시간표에서 n과목 ✓ · 공지 본문 읽기 · 준비 중'). [설명 접고 시작] [이 화면 둘러보기 · 3곳].
- B (확인 불가): 옵션 오늘은 live 모델의 정직한 상태 그대로. 제출 뒤라면(세션 없음) needs는 '학생 계정을 연결해 주세요'(connect), 저장된 unverified라면 '학교 로그인을 아직 확인하지 못했어요'(connect). 독 제목 **아직 아무것도 읽지 않았어요**, 설명 '학교 로그인을 확인할 수 있게 되면 맨 위 '필요해요'에서 이어서 할 수 있어요.' ('로그인 정보는 저장했어요'는 쓰지 않는다.)
- C (미리보기): 이야기 워크스페이스. 독 **여기부터는 예시 워크스페이스예요**, '과목·공지는 모두 예시예요. 실제 연결은 일반 주소에서 해요.'
- 둘러보기(학생이 원할 때만, 한 번에 1곳, 최대 3곳): needs '지금 내가 할 일이 있을 때만 여기 하나 떠요' → strip '시간표에서 찾은 과목이에요. 못 읽은 건 0이 아니라 '모름'이에요' → inbox '공지·과제를 본문까지 읽으면 여기 쌓여요'. 영역 바깥 4px 점선 윤곽선(pointer-events none, ResizeObserver). 설명은 독에, 영역 위에 글자를 얹지 않는다. 타이머로 넘기지 않는다. 끝나면 `tour:"done"`.

**건너뛰기·나중에·재개·다시 보기**
- 건너뛰기/Esc(00–03): `skip`. '나중에' 착지로, 둘러보기는 제안만.
- 나중에 연결(게이트): `later`. live 오늘은 signed-out의 정직한 상태(needs '학생 계정을 연결해 주세요' → connect). 예시 자리를 core가 signed-out인 동안만 채운다: 점선 틀, 칩 '예시 · 연결하면 이렇게 보여요', 증거 카드(끝 상태) 1장, [학교 계정 연결] → `openConnect`, [공지 하나 붙여 넣어 보기 · 간이 판독] → `ctx.actions.materials.openAdd()`('간이 판독 · 에이전트 판단 아님', 결과는 학생 자신의 자료로 이 브라우저에만), [예시 다시 보기] → `actions.onboarding.replay()`. phase가 signed-out을 벗어나면 비우고 다시 채우지 않는다.
- 재개(미완 + 새로고침): 그 단계 끝 상태를 정적으로, 토스트 '지난번 보던 곳부터 이어서 보여 줘요 [처음부터]'(→ `replay`), 단계가 넘어가면 사라짐.
- 다시 보기 진입점: 각 옵션 설정 화면 '화면' 카드의 '처음 안내 다시 보기'(a `settings.ts`, b, c, d), 예시 자리 [예시 다시 보기], `?onboarding=1`, c·d ⌘K '처음 안내 다시 보기'. 이미 연결된 학생이면 04는 실제 phase대로(verified + ready면 바로 착지 A). 폼은 `gateView.form`일 때만 연다. 아이디는 구역이 직접 말한다.

**무대 구현 (U3)** — U4·U5가 이 위에 그린다.
- 세 층. `controller.ts createOnboardingFlow(deps)`는 DOM이 없다: `shouldOnboard`로 정하고, `reduceOnboarding`으로 **먼저 쓰고**, `StageHost`(`show(step, {resume, from})`, `close("static"|"exit")`, `toast(on)`)를 움직인다. `stage.ts createStage`가 그 DOM이고, `stage-arrive.ts`가 00이다. context.ts `boot()`가 셋을 잇는다: `flow.start()`는 `createSwitcher` **앞**(판정, `html[data-lms-onb]`, `#today` 고정), `flow.mounted()`는 뒤(그리기).
- 명령(`StageCommand`): `advance`(한 칸 앞), `connect-now`, `skip`(건너뛰기·Esc), `restart`(재개 토스트의 [처음부터]), 그리고 U4의 예시 선택 `pick-this-week`·`pick-next-week`·`unpick`·`board`·`unboard`(기록만 쓰고 단계를 옮기지 않는다). 버튼은 `data-command`와 함께 `stage.ts run(c)` → `deps.command(c)`를 부른다.
- 라우팅: 무대가 떠 있는 동안 `#today`(replaceState라 hashchange 없음, 빈 해시는 그대로). 다른 해시가 오면 `skip`을 쓰고 정적으로 닫고 그 경로를 따른다. live가 아직 기다리는 중(`wait`)에 학생이 다른 화면으로 가면 이번 로드는 무대를 열지 않는다.
- 동기화: 기록 쓰기는 `commit(…, ["onboarding"], "effect")`. 흐름은 effect에 반응하지 않는다. `sync`에서 `completed`면 정적으로 닫고, 단계나 예시가 이 탭이 그린 것과 다르면 그 기록대로 정적으로 다시 그린다(R13). `action`에서 step이 arrive면(`actions.onboarding.replay`) 00부터 연다. 무대가 게이트에 있으면 늦게 온 연결 답으로 닫지 않는다(게이트가 그 연결을 보여 준다, R15).
- live 대기: phase가 checking이면 `html[data-lms-onb="wait"]`(옵션은 보이고 쓸 수 있다)로 `LIVE_WAIT_MS`까지 기다린다. 마감에 연 무대는 늦게 온 연결 답(`returning`)에 정적으로 닫힌다.
- 게이트 단계: U5부터 무대 안 '필요해요' 칸이다(아래 게이트·착지 구현). U3의 단독 시트 대역은 없어졌고, 그 대역이 쓰던 `gate-sheet.ts open`의 `closed` 인자도 지웠다(repair r4).
- DOM: `#lms-onboarding[data-mode="stage"][data-step][role="region"][aria-label="LMS-BOT 처음 안내"]` > `.lms-onb__scene`(한 칸 grid, 떠나는 단계는 `.is-leaving`으로 새 단계 위에서 퇴장) + `.lms-onb__dockwrap`(fixed, 재개 토스트 `.lms-onb-toast` + 독 `.lms-onb-dock`). 독 높이는 `--lms-onb-dock-h`(ResizeObserver)로 장면 아래에 예약한다. 독 제목 `h2#lms-onb-step-title[tabindex=-1]`이 01–03의 단계 h2다.
- 단계 뷰(`StepView`): `{ el, heading, title, leave() }`. 학생이 옮긴 단계(`from !== null`)만 `heading`에 포커스하고 `title`을 알린다. 00 첫 열기는 아무것도 빼앗지 않는다. 00의 `StepView`는 `card`(증거 카드)와 `mascot`도 건넨다(01로 넘어갈 때 쓴다). 01–03은 아래 박자 구현.
- 모션: `createStageMotion()`의 `later`(모션 줄이기면 지연 ×0.35)·`play`·`settle`만 쓴다. 활성화 입력(무대 click capture, window keydown capture의 Enter·Space·Esc)이 `cut()`을 불러 실행 중 애니메이션을 끝내고 타이머를 지우고 각 단계의 `settle`(끝 상태)을 돌린다. 스크롤로는 끊지 않는다. 증거 카드는 `PROOF` 시간표(무대 첫 프레임부터: 시작 550, 본문 820, 판정 1240, 제목 1380, 끝 1760, ↻ 1960ms)로 페이지 수명당 한 번 재생한다.
- 키 (repair r2, R1-stage-keys-leak): 무대가 만들어질 때(`createStage`, boot()가 `createSwitcher`로 옵션을 마운트하기 전) window에 capture keydown 리스너 하나를 붙인다. 옵션 a·c·d는 마운트 때 단축키를 window·document의 capture 단계에 붙이는데, 같은 대상·단계의 리스너는 붙인 순서로 돌므로 무대의 것이 먼저 돈다(게이트 시트와 같은 방식). 무대가 떠 있는 동안 키는 포커스가 어디 있든(00은 `<body>`에 둔다) 모두 `stopImmediatePropagation()`으로 멈춘다(열린 `<dialog>` 안은 제외) — 옵션 단축키(⌘K, /, ⌘J, g 화음, [)가 보지 않는다. 브라우저의 기본 동작(게이트 입력칸에 글자 입력, Enter로 폼 제출, 버튼의 Enter·Space, Tab)은 그대로다. Esc는 00–03 `skip`, 게이트 단계에서는 '나중에 연결'(흐름이 skip을 later로 읽는다)이고, 폼 입력칸에 포커스가 있으면 아무것도 하지 않는다(U5). Enter·Space는 모션을 끊는다. 예전의 document capture 리스너(무대가 열릴 때 붙음)는 옵션보다 늦게 붙어 a·c의 window capture와 d의 먼저 붙은 document capture 뒤에 돌았다: 지웠다. 착지(`land()`)는 무대를 넘겨받아 `open`이 내려가지만, 착지가 오늘을 드러낼 때까지(`LAND.reveal`, 약 0.3초 — 착지 A 포함) 무대는 화면에 있고 `#app`은 inert다. 그동안에도 같은 리스너가 키를 `stopImmediatePropagation()`으로만 멈추고(건너뛰기·끊기 없음: 착지는 그대로 재생) 드러내는 순간 옵션에 돌려준다. 다시 보기가 착지 위로 무대를 열면 새 무대가 키를 맡는다(repair r6, keys-landing-window: 전에는 그 프레임 동안 `g c`가 숨은 옵션을 `#calendar`로 옮기고 Ctrl+K가 inert `#app` 안에 팔레트를 열었다).
- 글꼴: 기본 토큰이 c의 글꼴 이름(`ClimateCrisisKRVF`, `SuitVariable`, `DepartureMono`)과 대체 글꼴이다. 무대는 `--lms-ui-font-display`의 첫 글꼴이 실제로 로드됐을 때만 `data-display-face`(→ `font-synthesis: none`, 한 굵기 글꼴을 가짜 굵게 하지 않음)를 단다. 일반 주소는 원격 글꼴이 없어 대체 글꼴이 800으로 그린다. 00은 어느 모드에서도 글꼴을 기다리지 않는다: 글자와 버튼은 첫 프레임에 있고 증거 카드만 움직인다(repair R6).
- 숨김: `html[data-lms-onb="stage"]`이면 `#app { visibility: hidden }`(배치는 남아 착지가 잴 수 있다)과 `inert`(옵션 교체 뒤에도 `guard()`가 다시 건다), `.lms-switcher`·`#lms-open-connections` 숨김, 문서 스크롤 잠금.

**박자 구현 (U4)** — `stage-beats.ts`. U5는 이 워크스페이스 위(요약 띠 아래)에 '필요해요' 칸(게이트)을 끼운다.
- 예시 워크스페이스 하나(`section.lms-onb-ws`)가 01→03 동안 남아 박자마다 칸이 자란다. 모양은 c의 오늘이다: 1440은 미니 사이드바 220(`nav.lms-onb-nav`: 워드마크, 오늘 → 캘린더 → 보드) + 본문(위 막대 56 · 요약 띠 · 새로 온 것 ‖ 레일 320의 오늘 수업 · 마감), 390은 한 단(CSS `order`: 요약 → 새로 온 것 → 카드1 → 오늘 수업 → 카드2 → 마감)이고 같은 `nav`가 56px 탭바가 된다.
- 끝 상태는 멱등인 `paint(step, record.example)` 하나가 그린다. 모션은 그 위에 얹는다(`cue`: 애니메이션을 바로 만들고 `fill: backwards`, 지연은 모션 줄이기면 ×0.35). 그래서 `cut()`이 끝내면 그 자리가 곧 끝 상태다. 재개는 paint만 한다(02는 고르는 칸이 보이게 한 번 스크롤).
- 00 → 01: 증거 카드가 **같은 요소**로 `.lms-onb-slot`에 옮겨지고, 이동만 하는 FLIP(넓어진 폭은 clip-path로 드러냄)으로 온다. 00의 ↻는 무대 안에서 숨는다. 마스코트는 복제본(`data-lms-mascot-flight`, `[data-lms-mascot]` 없음)이 호를 그리며 독으로 날고, 독의 마스코트는 착지할 때까지 보이지 않는다. 그다음 `BEAT.body`(ms): 오늘 수업 판 200 → (1440만) 형광 줄에서 자료구조 행까지 선 560, 1580에 퇴장 → 빗금 1100 → 취소선 1260 → [휴강] 1440 → 다음 수업 칩 1720 → 독 '작업 중' → '완료' 2100.
- 02: 카드2가 LMS 알약 사각형에서 펼쳐지고(390: 아래에서), 마감 판, 전사 형광, 후보 칩 둘(`button`, `aria-pressed`)이 차례로 온다. 칩을 누르면 `pick-this-week`/`pick-next-week` → 흐름이 `example.pick`을 쓰고(02에서만), 칩 복제본이 마감 행(390: 새 캘린더 탭, 화면 밖으로 날리지 않는다)으로 날아간다. [다시 고르기]는 `unpick`이고 포커스는 첫 칩으로 간다.
- 03: 요약 띠가 맨 위에 끼고 나머지는 이동만 하는 FLIP으로 내려간다. LCD 셋째 칸은 고른 날짜(D-1·D-8) 또는 '후보'. [보드에]와 독의 주 버튼은 `board`, 토스트의 [되돌리기]는 `unboard`(포커스는 독 주 버튼으로) → `example.boarded`. 보드에 올린 뒤 카드의 버튼은 [보드에 올렸어요](같은 `aria-pressed` 토글, 다시 누르면 내린다; repair r5 o2: 독과 토스트가 '올렸어요'라고 하는데 카드만 '보드에'라고 했다). 예시 메뉴의 배지는 '예시 1'(1440은 보이게, 390 탭바는 자리가 없어 '예시'는 보조기기용, 위 막대의 '예시 화면' 칩이 보인다; repair r5 o3: '캘린더 1'·'보드 1'이 실제 개수로 읽혔다). 메뉴 이름과 배지 사이에는 보조기기용 ' · '(`.lms-sr`, `BEATS.navSep`)가 있어 '캘린더 · 예시 1'로 읽힌다(repair r7 U3: 이름과 배지가 붙어 '캘린더예시 1'로 읽혔다). 보이는 모습은 그대로다. 작은 카드 복제본('자료구조 · 오늘 휴강' + 예시 칩)이 새 보드 내비로 날아간다. [봤어요]는 이 페이지 안의 눌림 표시일 뿐 어디에도 쓰지 않는다.
- 예시 선택은 기록(`example`)만 쓰고 `ctx.actions`를 부르지 않는다. `stage.ts run()`이 기록이 바뀌었을 때만 워크스페이스(`chose`)와 독을 다시 그린다. 같은 선택을 두 번 해도 쓰지 않는다(리듀서가 같은 객체를 돌려준다).
- 독 문구는 `dockWords(step, example, working)`. 토스트는 한 번에 하나(재개 또는 보드)이고, 단계가 바뀌면 사라진다.
- 독 자리: 1440은 사이드바를 피해 본문 가운데이고 마스코트는 독 안에 있다(위로 튀어나와 본문 글자를 덮지 않는다). 390은 글자가 전체 폭(칩 줄 · 제목 · 설명 최대 2줄)이고 마스코트가 44px 버튼 줄 옆이라 136px 안에 든다. 본문 아래 여백은 `--lms-onb-dock-h` + 52px(390: + 탭바 56 + 32px).
- 예시 표시: 카드1·카드2·오늘 수업·마감·요약 띠·다음 수업 칩·날아가는 카드가 각각 `[data-lms-example]` + 보이는 '예시' 칩. 위 막대 '예시 화면'은 01부터. 내비 배지('1')는 '예시 화면' 안의 숫자다.
- 날기 호(`arcFrames`, `flyArc`)는 온보딩 전용이다(두 번째 호출자가 없어서 `core/motion.ts`에 올리지 않았다). 모션 줄이기면 날지 않고 결과만 페이드로 나타난다. 선(wire)도 그리지 않는다.

**게이트·착지 구현 (U5)** — `gate.ts`, `landing.ts`.
- 04: `stage-beats.ts`의 워크스페이스가 요약 띠 아래에 '필요해요' 칸(`section.lms-onb-needs`, `gate.ts createStageGate`)을 끼우고 나머지를 이동만 하는 FLIP으로 내린다(바로 연결이면 증거 카드가 같은 요소로 옮겨 오고 워크스페이스가 한 번에 선다). 칸은 단독 시트와 같은 기억(페이지에 하나인 `createGateMemory`, context.ts가 `StageDeps.gateMemory`로 건넴)의 `view()` 하나로만 그린다(그 안은 `gateView(livePhase(snapshot), …, { submission, requested, missed, collecting })`). 단독 시트의 부품 클래스(`.lms-gate__title`·`__lines`·`__why`·`__steps`·`__slot`)를 같이 쓴다. DOM 그리기(칸 대 시트)는 아직 따로다.
- 구역: `connectSlot`으로 실제 `#live-connection`을 빌려 오고 무대가 떠날 때 돌려준다. 폼은 `gateView.form`이 처음 보일 때만 `openForm({ preventScroll: true })`(아이디 칸 포커스, 스크롤 없음). 무대가 게이트를 직접 놓는다(아래 '도착과 답'). 학생이 칸을 누르면 그 칸을 가운데로. 구역 자신의 [계정 연결] 줄은 폼이 열려 있는 동안 게이트 안에서만 숨긴다(CSS). 구역 상태 줄 중 게이트가 이미 하는 말은 게이트 안에서만 숨긴다(§9 '구역 상태의 이름표', repair r5 M2).
- 버튼 자리(`stageGateButtons`): 게이트 몸통에는 [첫 읽기 시작]·[다시 연결하기]만, 독에는 정확히 하나 — 연결 전 [나중에 연결](조용한 버튼, 주 행동은 폼의 [연결하기]), 착지로 가는 길이면 [오늘로 가기]·[예시 워크스페이스로 계속](주 버튼). 그래서 '나중에 연결'은 언제나 1개 이하다. 독 칩은 '연결', 제목 '학교 계정 연결', 상태 칩과 포즈는 `gateView`의 것, [건너뛰기]는 숨긴다. 390에서 게이트 입력칸에 포커스가 있으면 독은 버튼 줄만 남고 재개 토스트도 접힌다.
- 첫 읽기: [첫 읽기 시작]을 누를 때만 `handle.collect()`(구역이 바쁘면 보내지 않음). 상태와 제출 답은 단독 시트와 같은 기억(페이지에 하나, repair r2·r4)이 들고 있다: 구역 자기 [수집 시작]도 첫 읽기로 보아 그동안 동의 문구와 [첫 읽기 시작]을 보이지 않고(`collecting()`·`collectsSent()`, 구역 버튼 클릭 뒤 다시 그림), 지난 확인 답은 저장된 phase가 답한 뒤에는 쓰지 않는다(`answerSpent`: 첫 읽기가 503이고 그 뒤 읽기도 503이면 '연결 상태를 확인하지 못했어요'). 04가 열릴 때 `opened()`로 그 전에 온 답은 쓴 것으로 친다(단독 시트에서 온 확인 불가 판정 뒤 다시 보기 → 04는 폼, check-onboarding `gate4` g4). 제출은 문서 submit capture → `flow.submitted()` → 기록 `exit:"connect"`(결과는 쓰지 않는다).
- **도착과 답** (repair r5 M1, 심사 3/3: 들어오면 입력칸까지 내려가 있어 1440은 칩·제목·안내 세 줄·신뢰 블록이 화면 위로 넘어가고 'LMS 아이디'가 위 막대에 반쯤 깔렸고, 390은 신뢰 블록 중간부터 보였다. 학생은 비밀번호를 칠지 정하는 그 순간에 누가 운영하고 비밀번호가 어디로 가는지 보아야 한다). 04가 들어올 때(단계 이동, 새로고침, 04 열림 다시 읽기(R15) 뒤 첫 답)와 답마다(제목이 바뀌면, 학생이 칸에 입력 중이면 그대로) 무대가 `placeGate`로 게이트를 놓는다. 게이트가 폼을 열면 놓기는 폼이 열리고 아이디 칸에 포커스가 간 **뒤**(마이크로태스크)에 한다. 무엇을 보일지는 순수 함수 `gatePlacement(parts, band, {arrive}, gap)`가 정한다: 위 막대와 독(390: 보이는 탭바, 키보드 가장자리) 사이 띠에 들어가는 첫 창을 가장 가까운 쪽으로 — 폼이 열려 있으면 칩 → [연결하기] 줄, 제목 → [연결하기] 줄, (도착, 640px 넘을 때) 신뢰 블록 첫 줄 → [연결하기] 줄(repair r8: 1280 720처럼 제목과 버튼 줄이 함께 들어가지 않으면 버튼 줄이 처음부터 보이고 제목은 위 막대 아래로 다 숨는다 — 학생의 첫 키에 137px 뛰던 자리), 칩 → 아이디 칸 줄(라벨과 칸), 제목 → 그 줄, (도착, 너비와 상관없이) 신뢰 블록 첫 줄 → 그 줄(안내 줄과 제목보다 신뢰 블록과 아이디 칸이 이긴다: 제목은 위로 갈 수 있다), (도착) 아이디 칸 줄만, (답) 제목 → 첫 줄(r5의 '(도착, 아이디 줄도 안 들어갈 때만) 제목 → 신뢰 블록 첫 줄' 창은 r8에서 뺐다: r7 뒤로는 아이디 줄만 창이 늘 먼저이고 그보다 길어서 닿지 않았다); 폼이 없으면 칸 전체, 제목 → 첫 줄. 위 12px·아래 16px 여백까지 들어가면 그 안에, 여백 없이만 들어가면 띠 가운데에 둔다(게이트가 더 보이는 쪽이 여백보다 이긴다). [연결하기] 줄이 든 창은 그 줄이 독 위로 keepForm의 12px(keepForm 자신의 1px 여유를 빼고)을 남길 때만 들어간 것으로 보고, 가운데에 둘 때도 그만큼은 남긴다(repair r8: 1366 768은 칩 → 버튼 줄 586px이 띠 586px에 여백 0으로 가운데 놓였고, 학생의 첫 키·첫 누름에 keepForm이 15px 끌어올려 칩이 위 막대에 걸쳤다 — 이제 놓인 자리가 keepForm을 이미 만족해 첫 손길에 아무것도 움직이지 않는다). 도착 때 창 위에 남은 칩·제목·첫 줄·신뢰 블록 첫 줄은 위 막대 가장자리에 걸치지 않는다: 창이 띠 안에 남는 한(창 윗부분이 위 여백 안으로 들어가도) 가장 가까운 쪽으로 조금 더 움직여 그것이 띠 안에 다 서거나 위 막대 아래로 다 숨는다(글자 일부만 비치지 않게; r7은 제목만, 그것도 창이 위 여백 밖에 남을 때만 했다 — 1366 768의 칩 때문에 넓혔다). 답 뒤의 창은 칩이나 제목에서 시작한다. 놓기의 부드러운 이동이 도는 중에 다시 놓으면(첫 보기 '연결 상태를 확인하고 있어요' 바로 뒤 폼이 열린 보기) 지금 자리가 아니라 그 이동이 끝날 자리에서 잰다(r8: 중간에서 재면 다음 창이 이미 보이는 듯해 앞 목표가 남았고, 1280 720 주 경로는 [연결하기]가 독 아래였다). 04에서는 무대가 스크롤을 스스로 놓으므로 무대 뿌리의 Chrome 스크롤 앵커링을 끈다(`[data-step="gate"]`의 `overflow-anchor: none`; r8: 03 → 04 1366 768에서 API 없이 218 → 489 뒤 166으로 되돌아왔고, 360 740 거부 답 뒤 568 → 826 → 252, 390 844 확인 답 뒤 535 → 635 → 242). 04로 옮길 때 show()는 제목을 scrollIntoView하지 않는다(placeGate가 이미 놓았다). 이 예외는 앵커링을 끈 뒤에도 닿는다: 학생이 03을 끝까지 내려 두었으면 04의 칸이 화면 위에서 열려 show() 때 제목이 화면 위에 있고(1366 768 −84, 1280 720 −155, 390 844 −611, 360 740 −760), 그 즉시 스크롤은 부드러운 놓기보다 먼저 무대를 한 프레임에 뛰게 했다(03 끝에서 1366 768 84px, 1280 720 155px — 끝 자리는 같다; 390 844는 03을 600px 내린 자리에서 302px 뛰고 부드러운 놓기를 끊어, 도착이 첫 줄을 위 막대에 걸친 채 끝났다). 새로고침은 옮기는 길이 아니고, 모션 줄이기는 놓기가 이미 끝나 제목이 띠 안이며, 바로 연결은 장면을 맨 위에서 새로 열어 닿지 않는다(repair r10, r8 검토 r8rev-4: 그래서 빼지 않고 남기며 R8E가 지킨다). 03의 보드 토스트는 단계가 바뀌면 640px 넘을 때 흐려지지 않고 바로 빠진다(독의 한 줄이라, 160ms 흐려지는 동안 독이 52px 높은 채로 placeGate가 띠를 쟀다). 640px 이하에서는 독 위에 서므로 전처럼 160ms 흐려진다(repair r10, r8 검토 r8rev-2: r8은 모든 너비에서 바로 뺐고, 390에서는 놓는 자리는 그대로인 채 흐려짐만 없앴다). 되돌리기는 그대로 흐려진다. 도착하면 게이트가 아이디 칸에 포커스를 두므로(O13) 그 칸과 라벨은 언제나 띠 안이다(repair r7 U1, WCAG 2.2 2.4.11: 360 740에서는 제목 → 아이디 줄(567px)이 띠(559px)에 들어가지 않아 제목 → 신뢰 블록 첫 줄 창이 골라졌고, 포커스된 칸과 'LMS 아이디'가 독 아래(801–866)에 있었다 — 하드웨어 키보드·화면 읽기 사용자는 보이지 않는 칸에 입력했다. 전에는 신뢰 블록 → 아이디 줄 창이 640px 넘을 때만 있었다). 위치는 `offsetTop`으로 잰 배치 자리라 아직 도는 올라오기 모션이 목표를 밀지 않는다. 그래서 1440 900은 칩부터 [연결하기]까지(주 경로는 03에서 놓인 자리 그대로 — r8 전에는 빠지는 토스트 높이로 25px 더 내려갔다), 1366 768은 제목부터 [연결하기]까지(칩은 위 막대 아래로 다 숨는다), 1280 720은 첫 줄 · 신뢰 블록 · 아이디 칸 · [연결하기]까지(제목과 칩은 다 숨는다), 390 844는 제목 · 안내 · 신뢰 블록 · 아이디 칸이(버튼은 접힌 독 아래 — 학생이 폼을 건드리면 올라온다), 360 740은 안내 줄 일부 · 신뢰 블록 · 아이디 칸이(제목은 위 막대 아래로 다 숨는다), 거부 답 뒤에는 두 너비 모두 새 제목 · 첫 줄 · 아이디 칸이(390은 [연결하기]까지) 보인다. 어떤 칸이나 라벨도 위 막대에 반쯤 깔리지 않는다: 경계는 입력칸이 아니라 라벨과 칸의 줄이다.
- `stage.ts keepForm`(r3 D2의 보장, 학생의 포커스에만): 학생이 폼을 건드린 뒤(칸을 누름 · 버튼 · 키(무대의 키 리스너가 표시) · 입력: `engaged`) 또는 viewport·visualViewport가 바뀔 때(화면 키보드) 폼의 [연결하기]·[취소] 줄을 독·390 탭바·키보드 위 가장자리 위로 올린다. 그 뒤 폼 아래 레이아웃이 바뀌면(독이 버튼 줄로 접힘, 칸 사이 포커스 이동) 다시 돈다. 게이트 자신의 첫 포커스와 그 뒤의 크기 변화, 학생 자신의 스크롤로는 돌지 않는다(r5 이전에는 이 첫 포커스에 돌아 제목과 신뢰 블록을 밀어냈다). `placeGate`가 놓을 때마다 `engaged`는 다시 거짓이 된다. 1440의 왼쪽 사이드바(`.lms-onb-nav`)는 아래 경계가 아니다(r5 이전에는 그 top 0을 탭바로 읽어 폼을 맨 위로 끌어올렸다). 이동은 칩이나 제목을 위 막대에 반쯤 걸쳐 두지 않는다: 포커스된 칸의 줄이 위 막대 아래 12px에 남는 한 그것들이 다 숨을 때까지 더 가고, 아니면 그것들이 띠 안에 다 서는 데서 멈춘다(repair r8 `formKeep`: 1280 720 첫 키가 제목을 30–60에 걸쳐 두었다; 1px 이하는 움직임이 아니다). 더 가기가 허락되면 언제나 더 간다: 그래야 [연결하기] 줄이 독 위 12px을 지킨다(repair r10, r8 검토 r8rev-3: r8 코드는 더 가기와 멈추기 중 온전한 이동에 가까운 쪽을 골라, 학생이 도착 뒤 스크롤을 올리고 친 키에 [연결하기]가 1280×732에서 독 아래 2px, 1280×740·1536×738에서 독 위 6·4px에 섰다 — R8D). 둘 다 들어가지 않으면 포커스된 칸의 줄(라벨 포함)이 우선이다(check-onboarding `gate3`: 390 보통·모션 줄이기에서 학생이 아이디 칸을 누른 뒤, 새로고침 뒤 누른 뒤, 키보드 508에서 버튼과 칸이 위 막대와 독 사이). `canLand:"auto"`(내 시간표를 찾았어요)면 1,400ms 뒤 스스로 착지 A, 활성화 입력이나 독의 [오늘로 가기]가 앞당긴다.
- 착지(`landing.ts play`): 기록은 done을 먼저 쓰고(착지 독이 둘러보기를 제안하므로 `tour:"done"`도 함께) 무대가 넘긴다. ① 무대의 예시 칸(`[data-lms-example]`, '예시 화면' 칩)이 50ms 간격 190ms로 먼저 나간다. ② 300ms에 무대 칸·마스코트 자리를 잰 뒤 오늘을 드러낸다(`html[data-lms-onb]` 제거, `#app` inert 해제, 무대 `data-landing` 투명). ③ 같은 이름의 옵션 영역(요약 → hero, 필요해요 → needs, 새로 온 것·00의 카드 → inbox, 오늘 수업 → classes, 마감 → deadlines, 내비 → nav)이 무대 칸 자리에서 이동만 하며 420ms로 들어오고 무대는 160ms에 흐려져 빠진다(구역은 그때 집으로). ④ 마스코트 복제본(`data-lms-mascot-flight`)이 무대에서 옵션 마스코트(`agent` 영역 안, 없으면 보이는 `#app [data-lms-mascot]`)로 520ms 날고 옵션 마스코트는 착지할 때까지 보이지 않는다. ⑤ A면 실제 과목 칩(`.cchip[data-course]`)이 40ms 간격(≤460)으로 올라온다. 모션 줄이기·새로고침 뒤 착지는 끝 상태만.
- 착지 종류(`landingKind`): verified → A '이제 내 '오늘'이에요'(영수증 줄은 게이트 단계 표시줄에서: '학교 로그인 확인 ✓ · 시간표에서 과목 찾기(n과목) ✓ · 공지 본문 읽기 · 준비 중'), 이 페이지 제출이 확인 불가로 끝났거나 저장된 unverified → B '아직 아무것도 읽지 않았어요', 미리보기 → C '여기부터는 예시 워크스페이스예요', 그 밖(나중에 연결, 건너뛰기, 거부된 시도) → '연결은 나중에 해도 돼요'. '예시는 모두 치웠어요'는 A·B에서만 말한다(나중에는 예시 자리가 예시를 하나 보이고, 미리보기는 모두 예시다).
- 착지 독(`#lms-onb-land .lms-onb-landdock`, 마스코트 없음): [설명 접고 시작] [이 화면 둘러보기 · n곳](n = 보이는 needs·strip·inbox 영역 수, 0이면 버튼 없음). 둘러보기는 한 번에 한 곳, 영역 바깥 4px 점선 윤곽선(ResizeObserver·스크롤로 따라감), 설명은 독에, [다음]·[다 봤어요]·[설명 접고 시작]으로만 넘어간다. Esc·접기·다른 화면으로 가면 층이 빠진다. 포커스는 착지 뒤 옵션 오늘의 h1.
- 착지 독이 비켜 서기 (repair r7 U2, `landing.ts cover`): 층은 `#app` 위에 떠 있어서, 착지 뒤 옵션이 연 것이 독 아래 깔렸다(a·c·d의 Ctrl+K 팔레트: 독이 가운데에서 찍히고 버튼이 모달 뒤에서 눌리고 포커스를 받았다; 390 에이전트 패널(아래 시트)의 입력칸을 독이 덮었다). 이제 층 밖에 보이는 모달(`[aria-modal="true"]`, 열린 `<dialog>` — 옵션 팔레트·시트, core 대화상자)이 있거나, `#app`의 열린 패널(`<aside>`·`[role=complementary]`, `aria-hidden`·`inert`가 아님 — 옵션 에이전트 패널) 중 `position: fixed`이거나 이 독이 떠 있는 동안 자기 `hidden`·`aria-hidden`·`inert`로 닫혔던 것이 다시 열린 것(repair r9: b의 패널은 1440에서 그리드 셋째 칸, 흐름 안에 있다)의 상자가 독 상자와 겹치는 동안 층에 `data-under`와 `inert`가 붙고 독과 둘러보기 윤곽선은 `visibility: hidden`이다. 닫히면 돌아온다. 옵션별 선택자는 없다. 다시 보는 때(모두 `coverSoon`을 거쳐 한 프레임에 한 번, requestAnimationFrame): `body` 아래 노드와 `hidden`·`open`·`class`·`inert`·`aria-hidden`·`aria-modal` 변화(MutationObserver), 창 크기, 문서와 모든 스크롤 칸의 스크롤, `transitionend`, 미끄러져 들어오는 패널은 그 애니메이션이 끝날 때. 스크롤(repair r9b): `document`에 capture·passive로 듣는다(scroll은 버블되지 않는다). b의 패널은 1440에서 `.app` 안의 `position: sticky`이고 착지가 문서 끝에 여백을 더하므로(아래 U7), 문서가 스크롤되면 노드가 하나도 바뀌지 않은 채 패널 상자가 움직인다: 문서 끝에서는 패널(1072–1432, 위 −125–아래 759)이 독(783–880)과 겹치지 않아 독이 떠 있고, 300px 되돌아가면 다시 겹쳐 비켜 선다. 스크롤을 듣지 않던 r9에서는 끝에서 독이 숨고 inert인 채 남았고, 다른 계기(팔레트 열고 닫기)로 독이 돌아온 뒤 되돌아가면 패널 아래에서 독이 가운데에서 찍히고 두 버튼이 포커스를 받았다. 1440에서 a의 패널(독 오른쪽 끝에 닿기만 함)과 c의 패널(흐름 안 칸, 1080부터)은 독과 겹치지 않아 독이 그대로 있고, b의 패널(흐름 안 셋째 칸, 1072부터 8px 겹침; repair r9)·d의 패널(12px 겹침)과 390의 네 패널에서는 비켜 선다. 1440보다 좁은 창에서는 c의 패널(흐름 안 그리드 칸, 닫히면 `inert`)도 독과 겹친다(1366×768: 패널 1006–1366, 독 323–1043, 37px; 1024×768: 패널 664–1024, 독 152–872, 208px): repair r9부터 c의 패널이 열린 동안 독이 비켜 선다. r9 전에는 독이 그 패널의 아랫부분 위에 떠 있었다. R7B에 맞는 변화다(겹치면 비켜 선다; `r7-land-c-1366`이 판정, repair r9b). 닫혔다 열리지 않는 페이지의 늘 있는 부분(사이드바, 오늘의 레일 — b의 `t-rail`은 1440 착지 때 독과 겹친다)은 세지 않는다: 세면 오늘이 떠 있는 내내 독이 보이지 않는다. 독이 오르기 전부터 열려 있던 흐름 안 패널(패널을 연 채 설정의 '이 화면 둘러보기')도 세지 않아 독이 보이고, 닫았다 다시 열면 비켜 선다. b의 패널 열림은 저장되지 않아 페이지를 열면 늘 닫혀 있고, 착지 중에는 Ctrl+J가 옵션에 닿지 않는다(K1): 착지 독이 오를 때(착지, 새로고침 뒤 그려지는 착지) b의 패널은 열려 있을 수 없다. 착지를 마친 뒤 새로고침하면 착지 독은 다시 오르지 않는다(둘러보기 제안을 착지가 썼다). 포커스는 옮기지 않는다: 팔레트를 닫은 뒤 포커스는 옵션이 보내는 곳이다(a·c·d는 `<body>` — 옵션의 몫, §14).
- 착지 독의 자리(U7): 독이 떠 있는 동안 오늘의 스크롤러(`#app` 안 창 높이 40% 이상의 세로 스크롤 칸, 없거나 문서가 스크롤되면 문서) 끝에 독 높이 + 아래 띄움 + 16px를 `padding-bottom`으로 더한다. 그래서 오늘의 마지막 줄(b '수집 기록', c '이어서 · 복습 노트'·'자료 추가', d '내 보드'·'녹음 기능 미연결')을 독 위로 올려 볼 수 있다. 높이는 독의 ResizeObserver·창 크기·`guard()`(옵션이 오늘을 다시 그릴 때)마다 다시 재고, 층이 빠지면 옵션 자신의 값으로 돌려놓는다. 독은 transform이 아니라 inset과 auto 여백으로 가운데에 둔다(오르는 동안 transform이 가운데 맞춤을 덮어 오른쪽 절반에 있다가 끝에 튀던 문제).
- 무대 게이트가 구역을 돌려줄 때(U7, U1+U2 수리 병합): 단계를 되돌리든, 나중에 연결·Esc·착지·경로 변경이든 `stage.ts release()`가 먼저 `handle.closeForm()`(폼의 취소와 같다)을 부른다. 단독 시트가 닫힐 때 하는 일과 같아서, 04에서 입력한 비밀번호가 오늘의 계정 패널로 돌아간 폼에 남지 않는다(U1+U2 리뷰 security-1이 무대 게이트에는 아직 없었다).
- 03의 선택 뒤(U7): 날짜를 고르거나 보드에 올리면 무대가 그 컨트롤(고른 후보 칩, 카드1의 [보드에])을 독과 토스트 위로 올려 보인다(`beats.reveal`). 390에서 보드 토스트가 방금 누른 카드 버튼을 덮던 문제.
- `tour`: 착지 독이 제안하므로 착지할 때 done. `actions.onboarding.tour`(설정 '이름표 다시 보기')가 pending으로 다시 요청하면 흐름이 오늘로 고정하고 둘러보기를 바로 열고 요청을 done으로 쓴다(새로고침해도 요청이 묶여 남지 않는다).
- 예시 자리(`landing.guard`, `guardAccount`가 커밋·경로·live 변화마다 부른다): live이고, 기록이 done·`exit:"later"`(나중에 연결·건너뛰기)이고, phase가 signed-out일 때만 `[data-lms-slot="example"]`에 점선 틀 + 칩 '예시 · 연결하면 이렇게 보여요' + 증거 카드(끝 상태) + [학교 계정 연결](단독 게이트) [공지 하나 붙여 넣어 보기 · 간이 판독](`actions.materials.openAdd`) [예시 다시 보기](`actions.onboarding.replay`) + '간이 판독 · 에이전트 판단 아님 · 붙여 넣은 공지는 이 브라우저에만 저장돼요'. 연결이 있는 phase(verified·unverified·rejected·needs-user·reauth)를 한 번이라도 보면 그 페이지에서는 비우고 다시 채우지 않는다. checking과 서버 무응답은 답이 아니라서(제출이 그 둘을 지나 signed-out으로 돌아온다) 숨기기만 한다.
- 무대가 다시 열리면(다시 보기) 착지 층은 쓰지 않고 치운다(`landing.close`).

## 11. 예시 규칙 (`core/onboarding/example.ts`)

- 예시는 이 모듈 하나에만 있다. 미리보기 픽스처(`core/fixtures.ts`)와 공유하지 않는다. 일반 주소 leak 규칙이 픽스처 문자열을 누출로 잡기 때문이다.
- 말뭉치 × 픽스처 표지 = 0건 (`scripts/fixture-markers.mjs`를 check.mjs와 단위 테스트가 같이 쓴다; U1 기준 표지 94개). 표지에는 ASCII 단어(`study`, `lect` …)와 이야기의 시각(07:30, 09:41 …)이 있어서 보이는 영어 낱말(collect, select, lecture)이나 그런 시각을 무대에 쓰면 leak FAIL이다.
- '어느 목요일 아침': 절대 날짜·시각 없이 교시만. 분:초는 강의 영상 위치(23:50, 24:16, 24:40)뿐이다.
- 표시: 예시를 그리는 가장 작은 칸마다 `[data-lms-example]` + 보이는 '예시' 칩. 무대 위 막대에는 박자 1부터 착지 직전까지 '예시 화면' 칩.
- 예시 안의 선택(날짜, 보드)은 `ctx.actions`를 부르지 않는다. 실제 캘린더·보드에 아무것도 쓰지 않는다.
- 도메인 불변식은 예시에도: 판정은 본문 근거(제목에는 '휴강'이 없다)와 원문 줄, 날짜는 후보 둘, 제출 없음.

## 12. 레이아웃 · 모션 · 접근성 (요점)

- 레이아웃: 무대 골격 1440은 미니 사이드바 220 + 본문(최대 1120, 1fr + 레일 320), 390은 한 단 + 탭바 56. 칸 순서 요약 → 필요해요 → [새로 온 것 ‖ 오늘 수업 · 마감](390: 카드1 → 오늘 수업 → 카드2 → 마감, CSS `order`). 독 1440 아래 20px 띄워 가운데 `min(760px, 100vw - 사이드바 - 48px)`, 390 전체 폭 최대 136px(게이트 입력칸 포커스 동안 56px 막대). 본문 `padding-bottom`은 `--lms-onb-dock-h`(ResizeObserver) + 32px(390: + 탭바 + 16px). 착지 독 1440 아래 20px 띄워 가운데 `min(720px, 100vw - 48px)`, 390 좌우 8px·아래 72px(옵션 탭바 위). 무대 루트 `overflow-x: clip`, 화면 밖 대기 요소 없음. 대상 1440 ≥ 32px, 390 ≥ 44px(가로·세로 둘 다, 독의 조용한 버튼과 [자세히]도).
- 모션: `core/motion.ts`의 `animate`·`exit`·`flip`·`isReduced`만 쓴다(`flip`은 이미 있다). 들어올 때 `EASE.out`, 나갈 때 70% 시간. 에이전트 동작 하나 ≤ 560ms, 시퀀스 ≤ 2.6s, 입력을 막지 않는다. 활성화 입력(click, Enter/Space/Esc)이 오면 무대의 실행 중 애니메이션을 모두 `finish()`하고 대기 타이머를 취소한다. 스크롤로는 끊지 않는다. 위치 변화는 이동만 하는 FLIP, 날아가는 복제본만 scale. 루프 없음. 모션 줄이기면 이동·크기 키프레임을 버리고 150ms 불투명도만, 지연 ×0.35, 내용·순서는 같다.
- 접근성: 무대 루트 `role="region" aria-label="LMS-BOT 처음 안내"`, 뒤의 `#app`은 `inert`(옵션 전환으로 새로 만들어지면 다시 건다). 단계가 바뀌면 그 단계 h2(`tabindex="-1"`)에 `focus({preventScroll:true})`; 게이트는 아이디 칸(`openForm()`), 착지 뒤는 옵션 오늘의 h1. `#lms-announce`에 단계 제목 한 줄만. Esc: 00–03 건너뛰기, 04 무대 안 나중에 연결(폼 입력칸에 포커스가 있으면 아무것도 안 함), 게이트 단독 닫기. 무대의 18px 미만 글자 4.5:1 이상. 마스코트 `alt=""`, `aria-hidden`.

## 13. 수용 기준

**단위 테스트 (U1, 통과)**: `tests/web-onboarding-flow.test.ts`(판정 표와 URL 파라미터, 리듀서 전이와 멱등성, gateView 전 phase × collection × overview × 제출 행렬과 서버 사유 격리, 명시적 첫 읽기, 기록 가드, 말뭉치 × 표지 = 0과 음성 대조), `tests/web-live-model.test.ts`(signed-out → today, account → connect·retry → settings, `LIVE_CAPABILITIES`), `tests/web-store.test.ts`(키 두 개, 손상 보존, 동기화, 폴백). U2 (통과): `tests/web-student-connect.test.ts`에 손잡이(`openForm`이 폼을 열고 비밀번호는 빈 채 아이디 칸에 초점, 열린 폼은 그대로, `collect()`가 POST 1회·진행 중이면 false, `submission()`에 loginId 없음·콜백 전에 갱신), `tests/web-onboarding-gate.test.ts`(구역 빌리기의 토큰·되돌림·guard, 시트 버튼, 폼 여는 시점, 첫 읽기 상태, live source 부착). 브라우저: 네 옵션 × 1440·390 × signed-out·unverified에서 오늘 needs 버튼을 실제로 눌러 게이트가 열리고 `#live-connection`이 그 안에 있고 경로가 `#settings`가 아니고 Esc가 초점을 돌려주는지 (U2 검증 스크립트, PR 본문).

**check.mjs** (U7): 기존 렌더(`run`, `connections`, `liveRun`) 쿼리에 `onboarding=0`. 새 `--modes onboarding`(옵션 a–d × 1440·390, 미리보기와 live signed-out 모의)에서 안정 프레임마다:

| 규칙 | 통과 조건 |
|---|---|
| O1 첫 방문 | `#lms-onboarding[data-step="arrive"]`가 보이고 `#app`은 inert, 보이는 글자 0 |
| O2 첫 5초 | 글자 요소 1440 ≤ 30, 390 ≤ 24, 대상 ≤ 6, 16px 이상 글자에 '숭실'과 'LMS', 3.0초 안에 카드 제목 '자료구조, 오늘 3-4교시 휴강' |
| O3 예시 표시 | 보이는 `[data-lms-example]`마다 보이는 '예시' 칩. 01–04 '예시 화면' 칩 |
| O4 예시 격리 (live) | `[data-lms-example]`는 무대나 예시 자리 안에만. leak 규칙이 모든 단계에서 통과. 시작 때 말뭉치 × 표지 = 0 단언 |
| O5 자격증명 | `#live-connection` 밖의 **보이는** `input`·`textarea` 0, `input[type=password]` ≤ 1. 모든 local/sessionStorage 값에 `test-student`와 입력한 비밀번호 문자열 없음. 무대 게이트에서 아이디·비밀번호를 입력하고 나중에 연결로 떠나면 집으로 돌아간 구역의 비밀번호 칸이 비어 있음 |
| O6 경로 | 주 경로 클릭 6번 이하로 게이트. 00 건너뛰기·00 Esc·나중에 연결이 각각 `#today`·무대 없음·`completed:true`. 00 바로 연결 → `data-step="gate"`. 02에서 고른 뒤 새로고침하면 같은 단계 끝 상태와 재개 토스트, 로드 300ms 뒤 실행 중 transform 애니메이션 0. 완료 뒤 새로고침하면 무대 없음 |
| O7 저장 | 키 두 개, 값이 가드를 통과, §3 필드뿐 |
| O8 게이트 결과 (live 모의, 게이트웨이의 실제 모양) | (a) verified + not_started: **클릭 전 POST `/api/student/collect` 0회, [첫 읽기 시작] 클릭 뒤 정확히 1회**(답은 저장된 라운드가 있는 committed 화면), 착지 A의 과목 칩 글자 = `TEST_COURSES` 이름. (b) POST `/connect`가 확인 불가 제출의 답(`state:"unconnected"`, `credential:"absent"`, `BLOCKED_REASON`: 아무것도 저장하지 않았다)을 주고 그 뒤 읽기는 세션 없는 방문자의 것(GET connection 200 미연결, overview 401): 게이트가 '이번 연결은 아직 확인되지 않았어요' (the section beside it: '지금은 학교 로그인을 확인할 수 없어요.'), [오늘로 가기] → 착지 B, collect POST 0회, '저장했어요' 없음. (c) POST `/connect`가 거부 답(`state:"failed"`, `credential:"absent"`) + 세션 없음: 게이트에 머물고 사유가 보이고 비밀번호 칸이 비어 있음. (repair r2, 묶음 gate2) (d) 무대 게이트에서 구역 자기 [수집 시작]의 collect를 붙잡아 둔 동안 동의 문구('누르기 전에는 …')도 켜진 [첫 읽기 시작]도 없음, collect POST는 클릭 전 0회·모두 1회. (e) 확인 답 뒤 [첫 읽기 시작]이 503이고 그 뒤 읽기도 모두 503: POST 0회 → 1회, 클릭 1.5초 뒤부터 제목이 '학교 로그인을 확인했어요'도 ① '확인됨'도 아님. (f) 단독 시트(오늘의 필요해요, `onboarding=0`)에서 확인 불가 답 → [오늘로 가기] → 다시 열기: 지난 판정이 아니라 지금 연결 상태(폼이 열리고 비밀번호 칸이 비어 있음), collect 0회. (repair r4, 묶음 gate4) (g1) 무대 게이트에서 첫 읽기 503(읽기는 정상) → '첫 읽기가 시작되지 않았어요' → 구역 [다시 확인]·[연결 해제] → 다른 계정의 확인 답: '학교 로그인을 확인했어요' + 동의 문구 + 켜진 [첫 읽기 시작], collect 모두 1회. (g2) 시트에서 확인 답 뒤 연결 읽기를 2.5초 붙잡은 사이 구역 [수집 시작], 503 즉답: 가라앉은 뒤 '첫 읽기가 시작되지 않았어요', 동의 문구 없음, 1회. (g3) 무대의 첫 읽기 503 → [오늘로 가기] → 오늘의 필요해요로 연 시트도 '첫 읽기가 시작되지 않았어요', 동의 문구 없음 → 시트 닫기 → 설정 '처음 안내 다시 보기' → 00 바로 연결 → 새 04 칸도 같은 말, 모두 1회. (g4) 04 나중에 연결 → 예시 자리 [학교 계정 연결] 시트에서 확인 불가 답 → 닫기 → [예시 다시 보기] → 00 바로 연결 → 04는 폼(지난 판정 아님), 0회. (g5) 시트의 [첫 읽기 시작] 두 번 누르기(collect 1.5초 붙잡음): 시트가 열려 있고 1회. (g6) 첫 읽기 답이 게이트웨이의 막힘 화면 → 구역 [수집 다시 시도]를 붙잡은 동안 '다시 읽기를 요청하고 있어요', '다시 시도는 아래' 없음, ② 막힘 아님, 모두 2회 |
| O9 마스코트 | 보이는 `[data-lms-mascot]` 정확히 1개, 복제본은 `data-lms-mascot-flight` |
| O10 위생 | 콘솔 오류 0, hscroll 0, 12px 미만 한글 0 (건너뛰기, 게이트 단독 시트, `?theme=dark` 포함) |
| O11 모션 줄이기 | transform·translate 키프레임 0, 무한 애니메이션 0, 마지막 화면 글자가 줄이지 않은 경로와 같음 |
| O12 가림 없음 | 단계 핵심 요소 중심을 `elementFromPoint`로 찍으면 자기 자신. 마스코트 사각형이 글자 사각형과 겹치지 않음. 무대를 끝까지 내리면 장면 글자가 독 아래에 없음. 예시 선택(02 고르기, 03 보드) 뒤 고른 컨트롤과 토스트 버튼이 스크롤 없이 그 자리에서 자기 자신. core 층 안에 구역 폼이 열려 있으면 폼의 보이는 칸과 버튼이 모두 스크롤 없이 그 자리에서 자기 자신(독·위 막대 아래나 화면 밖이면 FAIL). 단 무대 게이트가 들어오거나 답한 프레임(학생이 폼을 건드리기 전)에서는 폼 전체가 제목 아래 띠에 들어갈 때만 전체를, 아니면 게이트가 포커스한 칸만 찍는다(repair r5 M1: 390에서는 제목과 신뢰 블록이 먼저 — 버튼은 학생이 폼을 건드리면 올라오고 `gate3`가 잰다; 1440 900은 폼 전체가 들어가므로 그대로 전체). 착지 독이 떠 있는 동안 오늘의 스크롤러를 끝까지 내리면 `#app` 글자가 착지 독 아래에 없음. 착지 독은 오르는 동안 옆으로 움직이지 않음 |
| O13 포커스 | 전이 뒤 `activeElement`가 그 단계 h2 또는 지정 요소. 390 게이트 시트에서 Tab이 시트 밖으로 안 나감. 게이트(무대 04·단독 시트)가 구역을 빌린 동안 아이디 칸의 접근 가능한 설명(Chromium이 계산한 값, CDP Accessibility)에 신뢰 블록 첫 문장이 있고, 돌려준 뒤 그 칸의 `aria-describedby`는 빌리기 전과 같다 (repair r6: `gate` 묶음 O8 a·b·c, `gate2` (f)). 그 설명은 신뢰 블록의 첫 두 줄이다 (repair r7 U4: R7D) |
| O14 하나만 | 게이트의 '나중에 연결' 1개 이하, 단계가 넘어간 뒤 토스트 0 |
| O15 드롭 | 첫 방문 무대가 떠 있는 동안 옵션 a·b·c·d의 아침 드롭 커튼 없음 |
| O16 대비 | 무대의 18px 미만 글자 4.5:1 이상 |
| O17 needs → 게이트 | live signed-out·unverified에서 `onboarding=0`으로 연 오늘의 needs 버튼을 실제 마우스로 누르면 `#lms-onboarding[data-mode="gate"]`가 열리고 그 안에 `#live-connection`, 경로는 `#settings`로 바뀌지 않음. a–d × 1440·390 |
| O18 대상 크기 (§12) | core 층(무대, 게이트, 착지 층, live 예시 자리)의 보이는 대상(`button`, `summary`, `a[href]`, `[role=button]`, `select`, 글자 입력칸)이 가로·세로 모두 640px 넘으면 32px, 640px 이하면 44px 이상 |
| overview 요청 수 (live, exits 묶음, repair r8) | 새 로드에서 00 → 바로 학교 계정 연결: 04 전 GET `/api/student/overview` 1회, 04가 열린 뒤 모두 정확히 2회([`LIVE.md`](LIVE.md) §5의 한 로드 한 번에 대한 유일한 예외, `LiveSource.refresh` R15). 음성 대조군(옵션 c, 되돌려 sha256 같음): `gate.ts` 04 열림의 `live?.refresh()` 빼기 → FAIL(1440·390, 04 뒤 ×1), 0.2초 뒤 한 번 더 읽기 → FAIL(×3) |

음성 대조군 (U7, 옵션 c, 한 번에 하나씩 바꾸고 되돌려(`git checkout`, 통합 실행은 바꾸기 전 사본) sha256이 같은지 확인): 예시 칩 하나 빼기 → O3 FAIL, 말뭉치에 '데이터 분석 입문' → 시작 단언·O4 FAIL, 무대 밖 보이는 input 하나 → O5 FAIL, 독 여백 예약 끄기 → O12 FAIL(390, 03), 무대 게이트가 클릭 없이 collect → O8(a) FAIL, 착지 독 자리 예약 끄기 → O12 FAIL(착지, 끝까지 내림), 착지 독을 transform으로 가운데 두기 → O12 FAIL(오르며 옆으로 움직임), 선택 뒤 보이기 끄기 → O12 FAIL(390, 03 그 자리), 390 독 버튼 44px 규칙 빼기 → O18 FAIL, (통합) 1440 [자세히] 32px 규칙 빼기 → O18 FAIL(게이트 묶음), (통합) 무대 보이기의 폼 지키기(`keep`) 빼기 → O12 FAIL(폼이 그 자리에 없음). (repair r8 checks-4) 폼 지키기는 r5부터 `stage.ts keepForm`이고, 그 scrollBy를 빼는 대조군은 main 묶음이 아니라 gate3 묶음이 잡는다: 1916df26에서 옵션 c main,gate3 → main 넷은 모두 통과, gate3-c-390과 gate3-c-390-reduced가 O12 FAIL(아이디 칸을 누른 뒤 [연결하기]·[취소] 796–840이 띠 52–715 밖). 통합 때의 집계(neg2: main 0행, gate3 2행 FAIL)와 같다.

**구현** (U7-pre, `apps/web/scripts/check-onboarding.mjs`; check.mjs는 `--modes onboarding`일 때만 이 모듈을 읽으므로 기본 모드는 그대로다). 규칙은 §4의 DOM 계약과 §9–§10의 말로만 찾는다. 그래서 단독 게이트 시트(U2·U3)와 무대 안 게이트(U5)를 같은 규칙으로 잰다. 판정 세부:
- 묶음(`--groups`): main(00 → 01 → 02 고름 → 03 보드에 → 04 → 나중에 연결 / 예시 워크스페이스로 계속 → 새로고침), dark, reduced, exits(00 건너뛰기·Esc·바로 연결, 02 재개; live의 바로 연결에서 GET `/api/student/overview`가 04 전 1회, 04가 열린 뒤 모두 2회 — `overview` 판정, [`LIVE.md`](LIVE.md) §5의 예외(R15), repair r8 merge-1), drop, gate(O8 a·b·c, O13 무대 게이트의 아이디 칸 설명 r6), gate2(O8 d·e·f, repair r2; (f)에 O13 시트의 아이디 칸 설명 r6), needs(O17), keys(K1, repair r2·r6), connected(K2, repair r2), gate3(repair r3 D: 390 보통·모션 줄이기에서 폼이 열린 뒤·게이트 새로고침 뒤 학생이 아이디 칸을 누르면(repair r5: 그 전에는 제목과 신뢰 블록이 먼저), 그리고 viewport 508에서 무대 게이트의 [연결하기]·[취소]와 포커스된 칸이 스스로 찍히고 위 막대와 독 사이에 있음(O12; r5에서 '독 사이'를 더했다: 칸에 포커스가 있으면 탭바가 비켜 접힌 독 **아래**의 버튼도 찍혔다), 미리보기 게이트에 개발자 연결 대화상자를 여는 버튼이 없음(O3)), r3c(repair r3 C: R3C1 00 정체 줄과 첫 프레임, R3C2 독 칸 수와 n/3·'연결', R3C3 00 건너뛰기가 무엇을 건너뛰는지, R3C4 증거 카드 '원래 제목'과 ↻ 줄, R3C5 1440 보드 토스트가 장면 글자·독 내용·고른 칩을 덮지 않음, R3C6 LCD 0 채움과 D-n의 D 글꼴), gate4(O8 g1–g6, repair r4: 페이지에 하나인 게이트 기억, 음성 대조군 6개 — 연결 바뀜 초기화 빼기 → g1, `collectsSent` 알아채기 빼기 → g2, 04 칸마다 따로 만든 기억(r2의 배선) → g3(다시 연 04), 무대 `opened()` 빼기 → g4, 막 조용한 시간 빼기 → g5(1440), 막힘 칸의 다시 읽기 화면 빼기 → g6, 각각 FAIL), r5(repair r5, 아래), r7(repair r7, 아래; 360×740도 연다), r8(repair r8 A, 아래; 1366×768·1280×720·1280×732·1536×738·390×560·360×740·390×844). 시작할 때 말뭉치(`exampleStrings`·`arriveStrings`·`beatStrings`·`stageStrings`) × 표지 = 0 (`onb-corpus`).
- 안정 프레임 = 0.1초 간격 5번 연속 조용한 때: 날기 복제본이 없고, `#app` 밖(무대·게이트·착지 층)과 옵션의 마스코트·`[data-lms-region]` 칸(착지가 옮기는 것)에 실행 중인 유한 애니메이션이 없다. 옵션 자신의 뒤쪽 움직임은 기다리지 않는다. 시간이 아니라 횟수로 센다(live는 `page.clock`이 페이지 시계를 고정한다).
- O2 시간은 load 이벤트 뒤 Node 쪽 시계로 잰다(live는 `page.clock`이 페이지 시계를 가짜로 바꾼다).
- O3 '예시' 칩은 `[data-lms-example]` 안의 보이는 '예시'로 시작하는 글자. '예시 화면'은 01–03 프레임과, 예시를 거쳐 닿은 04에서 요구한다. 04는 무대 안 게이트(`data-mode="stage"`)여야 한다. needs 띠의 단독 게이트에는 요구하지 않는다.
- O5 입력칸은 무대·게이트가 떠 있는 프레임에서 보이고 `[inert]` 밖인 것만 센다.
- O12 hit-test는 그 단계의 핵심 요소만이다: 00 증거 카드 제목, 01 카드 제목, 02 + 후보 칩, 03 + 보드 버튼, 04 h2와 폼 제출 버튼. 그 단계가 inert로 둔 것(게이트 뒤 워크스페이스)은 빼고 본다.
- O12 겹침은 그 점에서 마스코트와 글자가 둘 다 그려질 때만이다(불투명 층이 하나를 덮으면 겹침이 아니다: 스크롤된 장면 위의 독, 옵션 마스코트 위의 게이트 시트). 독 아래 가림은 무대를 끝까지 내린 상태에서 장면 글자가 독 상자와 겹치는지로 본다.
- O12 착지 독: 독이 보이는 프레임마다 문서와 `#app`의 세로 스크롤 칸을 모두 끝까지 내리고, 독을 잠시 숨긴 채 독 상자와 겹치는 `#app` 글자 중 그 점에서 맨 위에 그려지는 것(옵션의 불투명 층이 덮은 것은 빼고)을 센다. 스크롤은 되돌린다. 오르기는 착지를 부르는 클릭 직전부터 다음 안정 프레임까지 매 애니메이션 프레임에 독의 왼쪽·오른쪽 끝을 적고(불투명도 0.05 넘을 때만) 2px 넘게 움직이면 FAIL.
- O12 그 자리: 02 고르기와 03 보드 프레임에서 고른 컨트롤(`[data-pick]`, 카드1의 `.lms-onb-act--board`)과 보이는 토스트 버튼의 중심을 스크롤 없이 찍는다. 화면 밖이면 FAIL. 무대·게이트 시트 안에 `#live-connection` 폼이 열린 모든 프레임에서 폼의 보이는 `input`·`button`도 같은 방식으로 찍는다(`formInPlaceProbe`, 통합). 무대 게이트가 들어오거나 답한 프레임(`expect.arrival`: main·exits·gate·keys·r3c·r5의 게이트 프레임)은 위 O12 행의 r5 예외대로 찍는다.
- O18은 모든 안정 프레임에서 잰다. 1차 감사 때 390 독의 [나중에 연결]·[고르지 않고 다음]·[오늘로 가기]가 40px이었다(U7에서 고침). 게이트의 [자세히](`summary`, 53×28)는 390에서 수리 R18이 44px로, 1440에서 통합이 32px로(`min-height`·`line-height` 20 + 위아래 6) 고쳤다.
- 모의는 게이트웨이(`workers/gateway/src/student-connection.ts`)의 실제 모양이다: 첫 방문자의 GET connection은 401이 아니라 200 미연결이고, 확인 불가·거부 제출의 답은 `credential:"absent"`이며 세션을 만들지 않는다.
- O11은 `#app` 밖(무대·게이트·착지, core의 몫)의 움직이는 키프레임만 판정한다. 옵션 자신의 움직임은 메모로만 남긴다(옵션 규칙은 check.mjs `motion`).
- O16 배경은 글자에서 위로 올라가며 겹친 반투명 층을 합성해 처음 만나는 불투명 배경이다. 그라디언트로 그린 강조(판정 근거 구간의 형광)는 그 첫 색을 배경으로 본다.
- O15는 옵션 커튼 표지(a `#drop-curtain`, b `#curtain` 불투명, c·d `.dropping`, d `#d-curtain`)로 본다. 대조군(`?drop=1&onboarding=0`, 미리보기)이 커튼을 보지 못하면 규칙 자체가 FAIL이다.
- 착지 말(A·B·C)은 무대 밖 core 층에 있어도 되도록 페이지 전체 글자에서 찾는다.

**다른 레인의 브라우저 E2E**: 첫 로드 URL에 `?onboarding=0`만 더하고 단언은 바꾸지 않는다(U7, 9개 파일: `course-notices`·`memory-original`·`protected-notebook-search`·`recording`·`student-connection`·`student-notebooks`·`student-source-detail`의 `-chromium.mjs`, `student-overview-chromium.ts`, `first-collection-student-journey.mjs`). 막히는 것은 `tests/student-connection-chromium.mjs`(goto, U1+U2 수리 병합 뒤 `/?onboarding=0#settings`)와 `tests/first-collection-student-journey.mjs`(goto)다. 나머지는 검증된 세션이거나 CDP 클릭이라 막히지 않는다(넣어도 무방). `course-notes-editor-chromium.mjs`·`student-browser-acceptance-chromium.mjs`는 앱을 띄우지 않고 `course-notes-browser.mjs`는 새로고침만 하는 도우미라 그대로다. 12개 모두 `LMS_E2E_HTML=apps/web/dist/index.html`로 통과(`recording-chromium.mjs`의 ENOTEMPTY는 임시 프로필 정리 경쟁이라 한 번 다시 돌린다).

**게이트의 첫인상** (repair r5, `check-onboarding.mjs` 끝의 자기 블록, `--groups r5`, live, 옵션은 `--options`):
- R5A 도착(00 바로 학교 계정 연결, 주 경로 03 → 04, 게이트에서 새로고침; 1440·390, 보통·모션 줄이기): 게이트 제목과 신뢰 블록 첫 줄이 위 막대와 독(390: 보이는 탭바) 사이 띠 안, 아이디 칸의 줄(라벨과 칸)은 위 막대 아래로 들어가지 않음. 640px 넘으면 아이디 줄도 띠 안이고, 칩 → [연결하기] 줄이 띠에 들어가면 [연결하기] 줄도 띠 안.
- R5B 거부 답 뒤(게이트웨이의 실제 답: 200, `state:"failed"`, `verification:{status:"rejected", reason:null}`): 새 제목과 첫 줄이 띠 안, 제목 → 아이디 줄이 들어가면 아이디 줄도.
- R5C 같은 말 두 번 없음: 게이트 안(무대 칸, 단독 시트)의 구역 상태에 'LMS 계정을 연결하면 시간표 수집을 시작할 수 있어요.'(미연결)도, '학교 로그인이 거부되어 연결에 실패했어요.'·'거부 사유가 전달되지 않았어요.'(거부)도 보이지 않음. 게이트 제목이 띠 안에 있는 동안 독의 글자에 게이트 제목과 첫 줄이 없음. 게이트 밖(설정 · 학생 계정, `onboarding=0#settings`)에서는 구역이 그 줄들을 그대로 보임(대조).
- R5D 03에서 독의 보드에 뒤 카드의 보드 버튼이 '보드에 올렸어요'이고 눌린 상태(o2). R5E 03 보드에 뒤와 04에서 예시 메뉴의 보이는 배지 글자가 '예시 n'이고, 640px 넘으면 '예시'가 보임(1px보다 큰 상자의 글자만 셈; o3).
- 수리 전(fe425922 + T) R5A·R5B·R5C는 무대와 시트의 모든 여정에서 FAIL(설정 대조는 통과), R5D·R5E는 FAIL. 음성 대조군(옵션 c, 한 번에 하나, `git checkout`으로 되돌려 sha256 같음): keepForm의 `engaged` 문을 빼기 → R5A FAIL(390 넷); 여기에 1440 사이드바를 아래 경계로 세기 → R5A FAIL(1440·390 여덟); 답 뒤 `placeGate` 끄기 → R5B FAIL(390 둘); 게이트 범위 CSS 빼기 → R5C FAIL(무대·시트 열); 독이 늘 `titleSeen=false` → R5C FAIL(1440 거부 둘); CSS 범위를 게이트 밖으로 풀기 → R5C FAIL(설정 둘); 학생의 누름이 keepForm을 깨우지 않게 → gate3 O12 FAIL(390 둘); 보드 버튼 글자 그대로 → R5D FAIL(넷); 배지 '1' → R5E FAIL(넷); 1440에서도 '예시'를 1px로 숨기기 → R5E FAIL(1440 둘). 단위: `tests/web-onboarding-repair5.test.ts`(`gatePlacement`의 창 순서·여백·가운데 두기, `gateDockWords`의 `titleSeen`), `tests/web-student-connect.test.ts`(`data-presentation`이 모든 상태와 요청 중에 붙음, `openForm({preventScroll})`).

**재감사의 남은 것** (repair r7, da0955f3의 마지막 UX/접근성 재감사에서 막지 않은 네 가지; `check-onboarding.mjs` 끝의 자기 블록, `--groups r7`, live, 옵션은 `--options`):
- R7A (U1, WCAG 2.2 2.4.11) 무대 게이트 도착(00 바로 학교 계정 연결, 주 경로 03 → 04, 각각 게이트에서 새로고침; 360×740·390×844, 보통·모션 줄이기): 포커스가 아이디 칸이고(O13) 그 칸의 줄(라벨과 칸)과 신뢰 블록 첫 줄이 위 막대와 독(보이는 탭바) 사이 띠 안. 게이트 제목은 띠 안이거나 위 막대 아래로 다 숨었다(가장자리에 걸치지 않음). 390×844는 제목도 띠 안(R5A의 390 모습 그대로).
- R7B (U2) 착지 뒤(00 바로 연결 → 나중에 연결; 1440·390, c는 1366×768도 — `r7-land-c-1366`, repair r9b: c의 흐름 안 패널이 독과 37px 겹치는 너비): Ctrl+K 팔레트가 열리면 착지 독이 그 가운데에서 찍히지 않고 독의 버튼 어느 것도 포커스를 받지 못한다. Ctrl+J 에이전트 패널('에이전트 패널')은 그 상자가 독 상자와 겹치면 같은 판정이고, 겹치지 않으면 독은 떠 있다. 각각 그 옵션 자신의 닫기 동작으로 닫으면 독이 돌아오고(가운데에서 찍힘) 포커스는 독 안으로 끌려오지 않는다. 닫기 동작: 팔레트는 모든 옵션에서 Esc, 패널은 a·c·d에서 Esc, b에서는 연 키 그대로 Ctrl+J(✕도 같다). b의 패널은 1440에서 그리드 셋째 칸으로 붙은, 모달이 아닌 열이고 b의 Esc는 팔레트와 넘겨받기 시트만 닫는다(repair r9: Esc로 닫던 때 b의 줄은 독이 아니라 닫히지 않은 패널을 판정했다). 닫은 뒤의 판정은 모든 옵션에서 같다. 390에서 b의 패널은 화면 대부분을 덮는 고정 시트인데 Esc로도 닫히지 않는다: R7B가 아니라 옵션 b의 접근성 후속이다. 대조: 착지 직후 독이 가운데에서 찍힌다. 스크롤(`r7-scroll-b-1440`, repair r9b): b의 패널을 연 채(맨 위에서 독과 겹침: 비켜 섬) 실제 휠(`page.mouse.wheel`, 움직이지 않는 포인터)로 문서 끝까지 — 패널이 독과 겹치지 않으니 독이 떠 있고 가운데에서 찍히며 버튼이 모두 포커스를 받는다; 거기서 팔레트를 열고 닫은 뒤(Ctrl+K, Esc: 스크롤이 아닌 계기로 독을 먼저 올려 두어, 되돌아가는 스크롤이 혼자서 FAIL할 수 있다) 300px 되돌아가면 — 패널이 다시 겹치니 독이 찍히지 않고 버튼 어느 것도 포커스를 받지 못한다. 각 스크롤은 scrollTop이 멈출 때까지(100ms 간격 세 번 같음) 기다린 뒤 판정하고, 그동안 착지 층 밖에서 일어난 덮개 판정의 다른 계기(그 MutationObserver가 듣는 변화, `transitionend`, `animationend`)를 세어 함께 남긴다. 맨 위까지 되돌아가지 않는다: r9 회귀 검증에서 1440의 b는 맨 위까지 되돌아가는 스크롤에 DOM을 바꾼 적이 있고(늘은 아니고, 3–4번), 그것만으로 덮개 판정이 다시 돌아 스크롤 계기가 없는 것을 가린다.
- R7C (U3) 예시 메뉴의 배지 있는 항목의 글자(DOM 순서, 화면 읽기가 읽는 대로)가 '캘린더 · 예시 1'·'보드 · 예시 1'이고, 이름과 배지 사이에 1px보다 큰 상자나 글자가 그려지지 않는다(03 보드에 뒤: 360·390·1440, 1440은 04에서도).
- R7D (U4) 게이트(무대 04 칸, 단독 시트)가 구역을 빌린 동안 아이디 칸의 계산된 설명(CDP)에 신뢰 블록 첫 두 줄이 있고 셋째 줄은 없으며, 블록은 세 줄을 모두 보인다.
- 수리 전(90e9e383: r7 검사만 더한 커밋, src와 빌드는 da0955f3과 같음, sha256 d97f2cb7) a·c·d의 r7 여정 39개가 모두 FAIL: R7A 360 열둘(포커스된 칸 801–866이 띠 52–611 밖; O12 '열린 폼 제자리'도), R7B 여섯(팔레트 아래 독이 찍히고 두 버튼이 포커스를 받음; 1440 d와 390의 패널도), R7C 열다섯('캘린더예시 1'), R7D 서른(설명 199자에 셋째 줄). 수리 뒤(420c77d7) 40/40. 음성 대조군(옵션 c, 한 번에 하나, `git checkout`으로 되돌려 sha256이 HEAD와 같음): 도착 창에서 신뢰 블록 첫 줄 → 아이디 줄과 아이디 줄만을 빼기 → R7A FAIL(360 넷, O12도); 제목 가장자리 여유 `TITLE_EDGE` 0 → R7A FAIL(360 넷: 제목 28–53이 위 막대 52에 걸침); 모달 신호 빼기 → R7B FAIL(1440·390 팔레트 둘); 패널 신호 빼기 → R7B FAIL(390 패널 하나); 구분자 빼기 → R7C FAIL(다섯); 구분자를 보이게(`.lms-sr` 빼기) → R7C FAIL(다섯, 그려진 ' · '); 설명 줄 수 3 → R7D FAIL(무대 여덟·시트 둘). 단위: `tests/web-onboarding-repair7.test.ts`(360·390 실측 배치, 띠가 짧을 때 아이디 줄만, 제목 가장자리, `trustBlock`), `tests/web-onboarding-repair5.test.ts`(짧은 390 띠는 이제 포커스된 아이디 줄).
- repair r9 (R7B on b; r8-B가 찾음 — r7 레인은 b로 착지 여정을 돌린 적이 없었다): 9378470d와 48dccc57에서 `r7-land-b-1440`·`r7-land-b-390`이 FAIL. 1440: b의 패널은 그리드 셋째 칸(흐름 안, 1072–1432)이라 `position: fixed`만 세던 덮개 판정이 지나쳤고, 패널이 독(360–1080)과 8px 겹치는데 독이 가운데에서 찍히고 두 버튼이 포커스를 받았다. 두 너비 모두 닫는 단계의 Esc가 b의 패널을 닫지 않았다(b의 Esc는 팔레트와 넘겨받기 시트만 닫는다; 390에서 독은 고정 아래 시트 밑에서 이미 비켜 서 있었다). 고침: 검사는 b의 패널을 연 키 Ctrl+J로 닫는다(checks-1 ec72a487, 닫은 뒤의 판정은 그대로) — 이 커밋만으로 390은 통과, 1440은 여는 단계에서 여전히 FAIL. core는 이 독이 떠 있는 동안 자기 `hidden`·`aria-hidden`·`inert`로 닫혔다 열린 흐름 안 패널도 센다(U1 fd32bb24). 뒤: b r7 14/14, a·c·d r7 40/40, b main·keys·exits 11/11. 음성 대조군(옵션 b, r7, 한 번에 하나, `git checkout`으로 되돌려 sha256이 HEAD와 같음, 다시 빌드한 dist도 같음): landing.ts를 고치기 전으로(검사는 그대로) → R7B FAIL(1440 하나: 패널이 열려도 독이 찍힘, 390 통과); 독이 한 번 비켜 서면 돌아오지 않게 → R7B FAIL(1440·390, '패널 닫힘 (Control+j)'과 '팔레트 닫힘 (Escape)'); 흐름 안의 열린 aside를 모두 세기 → R7B FAIL(1440 '착지': 착지하자마자 b의 `t-rail`이 독과 겹쳐 독이 보이지 않음). 단위 시험은 없다: 덮개 판정은 배치(상자·`position`)에 달렸고 `tests/web-onboarding-landing.test.ts`는 DOM이 없다; 빨강은 검사 줄과 그 로그다.
- repair r9b (R7B와 스크롤; r9의 회귀 검증이 찾음): r9로 흐름 안 패널을 세게 되자, 덮개 판정이 스크롤에 다시 돌지 않는 것이 드러났다. b의 패널(1440, `.app` 안의 `position: sticky`)은 문서가 스크롤되면 노드 변화 없이 움직이는데 어느 R7B 줄도 페이지를 스크롤하지 않았다. 빨강(checks-1 efa8587c, src와 빌드는 fa1d3aac와 같음, dist sha256 3ca282b9): 새 줄 `r7-scroll-b-1440`이 두 판정 모두 FAIL — 문서 끝(scrollTop 1694/1694, 패널 위 −125–아래 759가 독과 겹치지 않음)에서 독이 가운데에서 찍히지 않고 두 버튼 어느 것도 포커스를 받지 못함(독이 숨고 inert인 채 남음); 팔레트를 열고 닫아 독을 올린 뒤 300px 되돌아가면(1394, 패널이 다시 겹침) 독이 찍히고 두 버튼이 포커스를 받음. 두 스크롤 동안 층 밖의 변화·`transitionend`·`animationend`는 0이었다(검사가 계기를 만들지 않았다). b r7 14/15. 새 줄 `r7-land-c-1366`은 그때 이미 통과(c r7 15/15). 고침(U1 b9e6386e): `watchCover`가 `document`의 scroll을 capture·passive로 듣는다(문서와 모든 스크롤 칸; `coverSoon`으로 한 프레임에 한 번), 층과 함께 뺀다. 그 밖은 그대로. 뒤(b9e6386e, dist c0dd3179): b r7 15/15, a·c·d r7 41/41, b main·keys·exits 11/11(첫 실행은 백그라운드 시간 제한으로 exits-live-b-390 도중 멈춰 다시 돌림), `tsc --noEmit` 0, `pnpm test` 1802/1802. 음성 대조군(옵션 b, r7, `git checkout`으로 되돌려 sha256이 HEAD와 같음, 다시 빌드한 dist도 green과 같음): scroll 리스너 한 줄만 빼기(검사 그대로) → R7B FAIL(`r7-scroll-b-1440` 두 판정, 빨강과 같은 값); `r7-land-b-1440`·`r7-land-b-390`은 통과 — 스크롤 계기를 가르는 것은 새 줄뿐이다. c의 1440 밑 변화(막지 않음, 기록): r9부터 c의 패널(흐름 안 그리드 칸, 닫히면 `inert`)이 1366×768(37px)과 1024×768(208px)에서 독과 겹쳐 열린 동안 독이 비켜 선다(r9 전에는 패널 위에 떠 있었다). R7B에 맞고, `r7-land-c-1366`이 판정한다. 단위 시험은 없다(r9와 같은 이유).

**도착 자리와 되튐** (repair r8 A, 최종 감사(7241cdc4)의 막지 않은 arrival-2·arrival-3·checks-2, 9378470d에서 다시 잼; `check-onboarding.mjs` 끝의 자기 블록, `--groups r8`, live, 옵션은 `--options`):
- R8A 무대 게이트 도착(00 바로 학교 계정 연결 뒤 게이트에서 새로고침, 주 경로 03 → 04; 1366×768·1280×720(1280 바로 연결은 모션 줄이기도)·390×560): 포커스가 아이디 칸이고 그 줄(라벨과 칸)이 위 막대와 독(보이는 탭바) 사이 띠 안. 신뢰 블록 첫 줄 → 그 줄이 띠에 들어가면 신뢰 블록 첫 줄도 띠 안. 칩·제목·첫 줄·신뢰 블록 첫 줄은 저마다 띠 안이거나 위 막대 아래로 다 숨었다(가장자리에 걸치지 않음). 640px 넘으면 신뢰 블록 첫 줄 → [연결하기] 줄(+12)이 띠에 들어갈 때 [연결하기] 줄이 띠 안이고 독 위로 12px(±1)을 남기며, 제목(칩) → 그 줄(+12)이 들어가면 제목(칩)도 띠 안.
- R8B 그 도착 뒤 학생의 첫 손길(640px 넘을 때; 바로 연결 경로는 포커스된 아이디 칸에 친 첫 키, 새로고침 뒤와 주 경로는 그 칸의 첫 누름): 다음 800ms 동안 무대 스크롤이 4px 넘게 움직이지 않고, 그 뒤 칩과 제목이 띠 안이거나 위 막대 아래로 다 숨었다.
- R8C 게이트가 들어오는 동안(04를 여는 클릭부터 2.5초, 매 애니메이션 프레임: 바로 연결은 장면이 바뀌므로 04 첫 프레임부터, 03 → 04는 같은 워크스페이스라 03 마지막 프레임부터)과 답하는 동안(제출하는 Enter부터 2.6초: 360×740 거부, 390×844 확인) 무대 스크롤이 전체 방향을 거슬러 4px 넘게 되돌아가지 않는다.
- R8D 학생이 스크롤을 되돌린 뒤의 keepForm(repair r10, r8 검토 r8rev-3; 00 바로 학교 계정 연결, 1280×732·1536×738): 도착 뒤 휠로 무대를 200px 올려 [연결하기] 줄이 독 아래로 간 다음 포커스된 아이디 칸에 키 하나를 치면, 포커스된 줄은 띠 안이고 칩과 제목은 띠 안이거나 위 막대 아래로 다 숨었으며, 아이디 줄과 [연결하기] 줄이 저마다 12px을 두고 띠에 들어가고 제목을 지나 더 가도 아이디 줄이 위 막대 아래 12px에 남으면 [연결하기] 줄이 띠 안에서 독 위로 12px(±1)을 남긴다. 휠 뒤 [연결하기]가 독 위 12px 선 아래에 있지 않으면(keepForm이 할 일이 없으면) 그 자체로 FAIL이다: 판정이 비어 통과하지 않는다.
- R8E 03 → 04는 모션 보통에서 미끄러지기만 한다(repair r10, r8 검토 r8rev-4; 주 경로 1366×768·1280×720은 03이 놓인 자리 그대로와 03을 휠로 끝까지 내린 뒤, 390×844는 03을 600px 내린 뒤 — 03 끝에서는 04의 배치가 클릭 안에서 스크롤 호출 없이 무대를 6px 당긴다): 04를 여는 클릭의 처리기가 다 돈 때 무대 스크롤이 클릭 때 자리 그대로다(±4px) — placeGate의 부드러운 놓기만 움직인다. 이 줄이 show()의 '게이트에서는 제목 scrollIntoView를 하지 않는다'를 지키는 유일한 행이다.
- 수리 전(c72edefa: r8 검사만 더한 커밋, src는 da321d85(시그니처만)과 같고 빌드 sha256 f4778ccf) a–d의 r8 여정 32개 중 28개 FAIL: R8A·R8B 데스크톱 스무 줄 모두(1366 연결 줄이 독 아래 3px·첫 키에 15px, 1280 연결 줄 독 아래 125px·첫 키에 137px), R8C 1366 03 → 04(71px) 넷, 360 거부(258px) 넷, 390 확인(100px) 넷. 390×560 넷은 통과(checks-2의 자리: r7 뒤로 포커스된 아이디 줄이 이긴다). 수리 뒤(90e233af, 빌드 3842adbb) 32/32. 음성 대조군(옵션 c, 한 번에 하나, `git checkout`으로 되돌려 sha256이 HEAD와 같음): 넓은 도착의 신뢰 블록 첫 줄 → [연결하기] 창 빼기 → R8A·R8B FAIL(데스크톱 다섯 중 넷: 1366 바로 연결은 새로고침 뒤 재개 토스트가 독을 키운 자리에서); 도착 때 걸침 막기(`unslice`) 끄기 → R8A·R8B FAIL(다섯); keepForm만 독 위 32px을 요구 → R8B만 FAIL(다섯); 게이트의 `overflow-anchor: none` 빼기 → R8C FAIL(1366·1280 주 경로, 두 답), R8A FAIL(1280 모션 줄이기). 단위: `tests/web-onboarding-repair8.test.ts`(9378470d 실측 배치: 1366·1280에서 놓은 자리 뒤 keepForm의 첫 이동이 ≤1px, 390·1440은 r8 전과 같은 스크롤, 가운데 놓기의 12px, keepForm의 걸침 막기, checks-2의 짧은 390), `tests/web-onboarding-repair7.test.ts`의 빠듯한 경우는 이제 제목을 다 숨긴다(40; r7은 7px 걸친 31이었다 — R7A가 브라우저에서 FAIL로 보는 그 걸침).
- repair r10(2a3fcf20에 대한 r8 검토의 막지 않은 다섯): 수리 전(a0860ef5: R8D와 단위만 더한 커밋, src는 2a3fcf20과 같고 빌드 3842adbb) r8 a–d 41줄 중 R8D 여덟 줄만 FAIL([연결하기] 568–608이 띠 56–606 아래 2px, 1536×738은 독 위 4px), 단위는 r8rev-3 경우 FAIL(44에서 멈춰 독 아래 2px)과 훑기(1280×732 띠에서 [연결하기]가 keepForm 몫인 226 자리 중 214, 1280×740에서 218 중 214가 12px 미만). 수리 뒤(e0b8edeb, 빌드 cc02bc75; 그 뒤 커밋은 주석과 문서뿐) 옵션 a–d의 r8·r5·gate3·main 133/133(r8 52: R8D 8, R8E 20), 단위 1811/1811. 음성 대조군(옵션 c, 한 번에 하나, `git checkout`으로 되돌려 sha256이 HEAD와 같음): formKeep만 r8의 '가까운 쪽'으로 → R8D FAIL(둘)·단위 FAIL; show()의 게이트 예외 빼기 → R8E FAIL(03을 내린 셋: 373 → 289, 444 → 289, 661 → 359)·R8A FAIL(390×844). 03 토스트의 흐려짐(r8rev-2)은 검사 행이 아니라 탐침으로 본다(review bin/toast.mjs: 03 → 04 클릭 뒤 토스트가 보인 프레임 390 1 → 13, 1440 1 → 1; run1.mjs 390 주 경로 a–d 48 자리가 r8과 같음).
- 매트릭스 크기(repair r10에서 고침, r8 검토 r8rev-1: 전에는 바로 연결이 두 너비 모두 그대로라고 썼다): 390×844는 바로 연결(도착·첫 누름·키·Tab·키보드·새로고침·거부·확인 불가)과 주 경로가 보통·모션 줄이기 모두 수리 전과 같은 자리다(새로고침은 수리 전에도 실행마다 203·206·209로 흔들린다). 1440×900에서 바뀐 자리는 둘이다. ① 주 경로의 04 scrollTop 111 → 86(보통·모션 줄이기, 90e233af): 수리 전에는 빠지는 보드 토스트 때문에 띠 아래가 722로 재어져 25px 더 내려갔다. ② 바로 연결의 모션 줄이기 도착 66 → 59(a–d, d3964a79의 `overflow-anchor: none`): 수리 전에는 placeGate의 scrollBy(59) 뒤 Chrome 스크롤 앵커링이 API 호출 없이 7px 더 옮겼다(칩 169–193 → 176–200, [연결하기] 715–755 → 722–762). 59는 두 빌드의 보통 모션 자리와 같다: 모션 줄이기가 보통 모션과 같은 자리에 온다. 1440×900 바로 연결의 보통 모션은 그대로다. 90e233af만 되돌리면 ①만 돌아오고 ②는 59로 남는다. 둘 다 수리 전 프레임으로 돌리려면 두 커밋을 함께 되돌려야 하고, 그러면 R8A(1366 주 경로)와 R8A·R8C(1280 모션 줄이기, lane A 대조군)가 다시 FAIL한다. ②를 찍은 app-shot은 없다. 모션은 하나 바뀐다: 03의 보드 토스트가 r8에서는 모든 너비에서 160ms 흐려짐 없이 바로 빠졌고(03 → 04 클릭 뒤 토스트가 보인 프레임 13 → 1–2), repair r10(r8rev-2)부터는 640px 이하에서 다시 toast(false)로 빠진다(1440×900은 1–2프레임 그대로). 다만 03 → 04에서는 게이트 칸에 포커스가 가는 순간(약 128ms) 640px 이하의 `:has(… :focus)` 규칙이 토스트를 display:none으로 숨겨, 흐려지는 값은 그려지지 않고 처음 3프레임(불투명도 1)만 보인다. 수리 전(9378470d)에도 같은 규칙이 있어 보이는 모습은 수리 전과 같다(r10 검증 v10-1, `r10/verify/logs/toast2-c-*.log`). 그 경로로 찍은 `app-shots/onboarding/*-gate-1440.png` 넷(a–d)은 r8 통합 빌드(3842adbb)의 매트릭스 프레임으로 다시 찍었다: 무대 내용이 정확히 25px 아래로 옮겨진 것 말고는 같다. 다른 app-shot은 그대로 둔다(원본 프레임 차이는 c-video-390 1px, c-board-1440 2px, c-done-1440 제목 '연결이' 글자 가장자리뿐이고 배치는 같다).
- 390 844(§13 매트릭스 안, 주인 결정 '390 게이트는 화면보다 길다'): 포커스가 아이디 칸에 있으면 독이 버튼 줄로 접히고 '비밀번호' 라벨(711–776)이 독 위 가장자리(715)에 걸치며 비밀번호 칸은 독 아래로 찍힌다. [연결하기]·[취소](796–840)는 탭바가 비킨 자리, 독 아래에 보인다. r8은 바꾸지 않았다(재설계 아님; 학생이 폼을 건드리면 keepForm이 올린다).

**키·연결된 학생** (repair r2, `check-onboarding.mjs` 끝의 자기 블록, `--groups keys,connected`, 1440):
- K1 키 (`keys`, 미리보기·live × a–d): 00과 무대 게이트에서 `<body>`에 포커스를 두고 Ctrl+K, `/`, Ctrl+J, `g c`, `[`를 하나씩 누를 때마다 무대가 같은 단계로 떠 있고 해시와 기록 단계가 그대로이며 완료되지 않는다. 착지한 뒤 `#app`에 옵션 팔레트·패널(d의 고정 레일, `[`로 접히는 b의 사이드바 `#b-app.rail-mode` 포함 — repair r8 checks-1: 전에는 b에서 `[`가 새어도 K1이 볼 수 없었다)이 열려 있지 않다. 무대 자신의 키는 산다: 00에서 `<body>`의 Enter·Space(↻ 다시 보기 뒤)가 증거 카드를 끝 상태로 자른다. live 게이트 아이디 칸에 친 글자(단축키 글자 포함)가 칸에 들어가고, 칸 안의 Esc는 게이트를 지키고(착지가 오늘을 드러냈을 시간이 지난 약 0.6초 뒤에 읽고, 무대가 게이트에 있고 기록도 gate·미완료여야 한다 — repair r6 checks-1: 전에는 0.12초 뒤 무대만 읽어 그 Esc가 착지했어도 아직 무대가 보여 혼자서는 FAIL할 수 없었다), 비밀번호 칸의 Enter가 제출한다(POST `/connect` 1회, 틀린 비밀번호 답). 폼 밖 Esc는 나중에 연결(착지). 착지(00 Esc, 게이트 Esc)가 시작되고 약 0.1초 뒤 `g c`와 Ctrl+K를 눌러도(누른 직후 `html[data-lms-onb]`=stage·`#app` inert·무대가 떠 있음을 함께 본다: 키가 그 창 안에서 눌렸다는 증거) 착지 뒤 해시는 오늘이고 `#app`에 팔레트가 없다. 착지 뒤에는 `g c`가 옵션의 달력(`#calendar`)으로 간다: 키가 옵션에 돌아왔다(repair r6).
- K2 연결된 학생 기본 주소 (`connected`, live × a–d): verified·저장된 라운드·ready overview 학생이 `?onboarding` 없이(빈 저장소, `drop=0`은 옵션 아침 커튼만 뺀다) 열면 이동 직후부터 0.1초마다 본 40번 모두 무대가 없고 `#app`이 inert가 아니며 해시가 `''`다. 기록은 completed, exit `returning`. `wait` 시간은 재지 않는다.
- 수리 전(f34813c8) K1은 a·c·d에서 FAIL(b 통과), K2는 통과. 음성 대조군(한 번에 하나, 되돌려 sha256 같음): 무대의 키 리스너를 열릴 때 붙는 document capture로 되돌리기 → K1 FAIL(a·c·d), 연결된 학생의 판정 `returning`을 무대 열기로 바꾸기(`controller.ts`) → K2 FAIL(a–d). (r6) 착지 중 가드 빼기 → K1 FAIL(a·c·d × 미리보기·live: 착지 뒤 `#calendar`, 팔레트 열림 — 735ac5a7도 같다), 드러낸 뒤에도 가드 유지 → K1 FAIL(착지 뒤 `g c`의 해시 ''). 칸 안의 Esc를 나중에 연결로(`stage.ts keys()`의 폼 칸 예외 빼기) → K1 FAIL(live a·c·d, 그 칸의 판정: 무대 닫힘·기록 done/later — 735ac5a7의 K1은 다음 판정인 비밀번호 Enter에서야 FAIL했다). 단위: `tests/web-onboarding-stage-keys.test.ts`(무대를 만들자마자 window capture keydown 리스너 하나, document에는 없음, 닫힌 무대는 키를 건드리지 않음).

## 14. 열린 질문 (소유자 확인 ★)

1. ★ relogin need의 대상: U1은 account 규칙대로 connect(게이트가 폼을 연다)로 했다. 설정 화면이 낫다면 `need()` 한 줄이다.
2. 본문 읽기는 아직 일반 주소에서 안 된다(`MISSING.inbox`). 게이트가 '준비 중'이라고 말한다. 서버 기능이 붙으면 `LIVE_CAPABILITIES` 한 값을 바꾼다.
3. 오늘 실제 제출은 모두 확인 불가로 끝난다(BA12.1). 실제 학생이 보는 착지는 B다. A는 서버가 풀리면 열린다. 대회 시연은 미리보기(착지 C).
4. 첫 수집에 걸리는 시간은 잰 적 없다. 카피에 시간을 적지 않는다.
5. 일반 주소는 원격 글꼴이 없다. 디스플레이 글꼴 자체 호스팅은 소유자 판단.
6. 옵션 `--muted` 대비 미달(c 라이트 `#6f7482`는 캔버스에서 3.88:1). 온보딩은 `--lms-ui-ink-2`로 피했다. 옵션 토큰 수정은 후속.
7. 네 옵션 모두 live 오늘에 계정 패널 전체가 있다. 착지 뒤 연결 UI가 needs 띠와 패널 두 곳에 있다. 패널을 설정으로만 보낼지는 후속.
8. 서버 쪽 온보딩 진행 저장, 사람 대상 첫인상 테스트(5초 테스트, 게이트까지 시간, 진실성 질문)는 아직 없다.
9. ★ (repair R1) 00의 '지금 되는 것' 줄은 원 스펙 §10의 00 카피에 없던 것이다. 진실성(소유자 결정 3)이 스펙 문구를 이긴다고 판단해 더했다. 부제의 약속을 줄일지, 이 줄로 충분한지는 소유자 판단.
10. ★ (repair R2) 신뢰 블록의 '숭실대 공식 서비스가 아니에요'는 코드가 아니라 README.md:3('바이브코딩 대회 출품작')에서 나온 사실이다. 운영 주체 문구는 소유자 확인.
11. H1 '너는 고르기만'은 반말이고 나머지 카피는 해요체다. 스펙 카피라 그대로 두었다(repair R12 메모).
12. (repair R16) 연결이 있는 학생의 실행이 끝나면 기록의 exit는 'returning'이다('later'가 아니다). 다시 보기로 본 연결된 학생도 'returning'이 되므로 그 값의 뜻은 '끝날 때 연결이 있었음'으로 넓어졌다.
13. (repair r7 U2) 옵션 a·c·d의 팔레트(Ctrl+K)는 Esc로 닫힌 뒤 포커스를 연 곳(오늘의 h1 등)으로 돌려주지 않아 `<body>`로 떨어진다(WCAG 2.4.3). 착지 독과 상관없이 옵션 자신의 동작이고, core는 옵션의 포커스를 옮기지 않는다(독은 비켜 섰다 돌아올 뿐). 옵션 쪽 후속.
14. (repair r9) 옵션 b의 에이전트 패널은 Esc로 닫히지 않는다(b의 Esc는 팔레트와 넘겨받기 시트만 닫는다; 닫기는 Ctrl/⌘+J와 ✕). 1440에서는 그리드 셋째 칸으로 붙은, 모달이 아닌 열이라 변호할 수 있다. 760px 이하(390)에서는 같은 패널이 화면 아래 78vh(390×844에서 위 186px부터 바닥까지)를 덮는 고정 시트이고 가림막도 Esc도 없다. a·c·d는 패널을 Esc로 닫는다(c는 1440의 붙은 열도). 키보드 함정은 아니다(Ctrl+J, Tab으로 닿는 ✕). 덮는 시트를 Esc로 닫을지는 옵션 b 쪽 접근성 후속이고, R7B는 b의 패널을 b 자신의 동작으로 닫는다.
