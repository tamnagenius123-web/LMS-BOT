# apps/web — LMS-BOT 학생 워크스페이스

설계 정본은 [`docs/design/ui/v3/WEB_ARCHITECTURE.md`](../../docs/design/ui/v3/WEB_ARCHITECTURE.md)이고, 일반 주소(실제 학생 데이터)는 [`docs/design/ui/v3/LIVE.md`](../../docs/design/ui/v3/LIVE.md)다. 이 문서는 길 안내만 한다.

## 구조

- `src/core/` — 데이터·상태·저장·모션·옵션 전환. 계약 타입은 `src/core/types.ts` 한 곳에서만 정의한다. 미리보기 모델은 `model.ts`, 일반 주소 모델은 `live-model.ts`(fixture를 읽지 않는다)다.
- `src/live/` — 일반 주소 진입(`boot.ts`)과 실제 데이터 소스(`source.ts`).
- `src/options/<id>/` — 화면 옵션 a–d. 옵션은 `ctx.model`을 읽고 `ctx.actions`로만 상태를 바꾼다. 옵션 작성자는 자기 폴더만 고친다.
  - a 「드롭」, b 「스튜디오」, c 「크롬」, d 「놀이터」: 시안 A·B·C·D 이식. 기본값 c는 소유자 결정(PR #160)이고 심사 평균 1위와도 같다 (WEB_ARCHITECTURE.md '옵션 a–d')
- `index.html`, `build.mjs`, `src/main.ts`, `src/core/**`, `src/live/**`, `scripts/check.mjs`는 한 번에 한 작성자만 고친다 (AGENTS.md의 핫 파일 규칙).

주소에 따라 두 모드로 뜬다.

| 주소 | 모드 |
|---|---|
| 일반 주소 (게이트웨이가 서빙하는 `/`) | **live**. 옵션 a–d 워크스페이스를 학생의 실제 데이터로 연다. 시간표와 연결 상태는 `GET /api/student/overview`와 `GET /api/student/connection`에서 읽는다. 검증된 학생의 시간표가 준비되면 `POST /api/student/course-notices`의 `dates`로 과목별 후보를 읽고, 학생이 후보를 누르면 `date-source`로 같은 리비전의 본문 구간을 연다. 출처가 없는 영역은 '아직 연결 전'·'모름'으로 그리고, 합성 값은 쓰지 않는다. 기존 학생 화면(`src/student-live.ts`: 연결·시간표·강의 노트·노트북·메모리·녹음)은 그대로 계정 패널에 있다. 옵션의 설정 화면(`#settings`)과 오늘 화면이 그 패널을 보인다. 다른 출처(원격 서체 포함)로는 요청하지 않는다 |
| `?mode=preview`, `file:` | **미리보기**. 합성 이야기 (6과목, 인증 대기, 휴강, 영상 공지, 대본 에이전트) |

live에서 해시가 비었으면 무엇이든 답이 온 뒤 오늘을 연다. 연결 전 학생도 오늘에 서고, 첫 방문이면 그 위에 첫 실행 무대가 뜬다(아래 '첫 실행 온보딩'). DP03.2까지는 연결 전이면 `#settings`였다. 학생 데이터는 `lms-bot.v1.live.*`에 저장하고, 옵션·테마·모션 선택은 두 모드가 함께 쓴다.

옵션은 이 순서로 정해진다: `?ui=a|b|c|d` → 저장된 선택(`lms-bot.v1.ui`) → 기본값 `c`. 오른쪽 아래 옵션 칩에서 새로고침 없이 바꿀 수 있고, 같은 칩에 '모션 줄이기'와 '검토 상태'(미리보기만)도 있다.

검토용 주소 인자 (이번 로드에만 적용. `?state=`는 미리보기에서만 듣는다):

| 인자 | 값 |
|---|---|
| `?state=` | `auth`, `empty`, `loading`, `error` |
| `?theme=` | `light`, `dark` |
| `?motion=` | `reduced` |
| `?drop=` | `0` (아침 드롭 건너뛰기), `1` (항상 재생) |
| `?onboarding=` | `0` (첫 실행 무대를 띄우지 않음: 검사·리뷰·다른 레인 E2E), `1` (기록과 상관없이 00부터. 완료 기록은 그대로) |

화면 주소는 해시로 정한다: `#today`, `#board`, `#notes[/<노트 id>]` (예: `#notes/study`, `#notes/lec13`), `#calendar[/week|/month|/plan]`, `#courses[/<과목 id>]`, `#settings`. 첫 `/`만 화면과 하위를 가르므로 `2026-2:CSE2010:01` 같은 실제 과목 id도 하위 하나다 (`ctx.go`가 인코딩한다).

## 첫 실행 온보딩 (DP03.3)

설계 정본은 [`docs/design/ui/v3/ONBOARDING.md`](../../docs/design/ui/v3/ONBOARDING.md)다.

- 이 브라우저·모드에서 처음이면 `#app` 위에 core 무대 `#lms-onboarding`이 뜬다: 00 도착(증거 카드), 01–03 예시 워크스페이스, 04 연결 게이트, 착지. 무대가 떠 있는 동안 `#app`은 inert·숨김이고 `html[data-lms-onb]`이 있다. 흐름·무대·게이트는 `src/core/onboarding/`에만 있다.
- 기록: 미리보기 `lms-bot.v1.onboarding`, 일반 주소 `lms-bot.v1.live.onboarding`. 단계와 예시 선택만 담고 아이디·비밀번호·연결 결과는 담지 않는다.
- 예시는 `src/core/onboarding/example.ts` 하나에만 있고 ViewModel에 들어가지 않는다. 예시를 그린 칸마다 `[data-lms-example]`과 보이는 '예시' 칩이 있다.
- 일반 주소의 연결은 오늘 위에서 한다: 필요해요 띠의 account 일(`{kind:"connect"}`)이 게이트 시트를 열고, 계정 패널의 `#live-connection` 구역을 빌려 온다. 첫 수집은 자동으로 하지 않는다. 게이트의 [첫 읽기 시작]을 학생이 누를 때만 `POST /api/student/collect`를 한 번 보낸다.
- 옵션은 여섯 가지만 한다: 오늘 요소의 `data-lms-region` 태그와 과목 칩의 `data-lms-item`, live 오늘의 빈 `data-lms-slot="example"` 하나, `--lms-ui-*` 토큰 다리, 설정 '화면' 카드의 [처음 안내 다시 보기]·[이름표 다시 보기], `shouldDrop()` 첫 줄의 `html[data-lms-onb]` 가드, 그리고 needs의 connect 대상(`{kind:"connect"}`)을 받는 처리기가 설정으로 가지 않고 `ctx.ui.openConnect(el)`로 게이트를 여는 것(ONBOARDING.md §8의 14곳. 마지막은 d `courses.ts` `needLink()`의 `[data-need-connect]` 버튼, repair 1: 전에는 `#settings` 링크였다).
- 앱을 띄우는 다른 레인의 브라우저 E2E는 첫 로드 주소에 `?onboarding=0`을 단다. 새로고침은 그 주소를 그대로 쓴다.

## 명령

```sh
pnpm typecheck                 # 루트 tsconfig가 apps/**/*.ts를 포함한다
pnpm test                      # tests/web-model·web-live-model·web-store·web-actions 포함, DOM 없이 돈다
node apps/web/build.mjs        # dist/index.html 한 파일 (스크립트·옵션 CSS·readback 인라인)
```

## 로컬 화면 검사 (CI 밖)

Playwright와 Chromium이 필요해서 CI에는 넣지 않았다.

학생은 노트북에 저장한 공지와 과제 본문을 한국어로 검색할 수 있다. 결과에는 자료 제목과 일치한 단락의 발췌가 나온다. 자료 선택을 바꾸면 선택을 저장하거나 노트북을 다시 열 때까지 검색 결과가 지워진다.

검색 결과 제목을 누르면 수집한 전체 원문과 날짜 근거를 무료로 읽는다. [원문 열기 동선과 운영 인수 범위](source-detail.md)를 참고한다.

일반 학생 화면의 강의 노트에서는 수집된 시간표의 과목을 선택해 제목과 본문을 저장한다. 새로고침 후 같은 계정에서 과목을 선택하고 목록의 제목을 열면 저장한 본문을 읽고 수정할 수 있다. 아래 브라우저 검증은 두 합성 학생이 같은 과목을 수강해도 서로의 노트가 보이지 않는지 확인한다.

다음 명령은 선택·저장·재열기·본문 검색, 원본 삭제 후 재선택, 같은 학교 안의 계정 전환을 검증한다. 브라우저 요청은 합성 출처에서 모두 가로채며 노트북 API와 저장소는 실제 앱 코드를 실행한다. 시스템 Chromium을 사용하려면 `LMS_CHROMIUM_BIN`에 실행 파일 경로를 지정한다.

```sh
node workers/gateway/build.mjs
NODE_PATH=$(npm root -g) node --import tsx tests/student-notebooks-chromium.mjs
```

```sh
NODE_PATH=$(npm root -g) node apps/web/scripts/check.mjs <screenshot-dir> \
  [--options a,b,c,d] [--views today,board,notes,calendar,courses,settings] [--port 8931] [--no-build] \
  [--modes preview,live] [--scenarios signed-out,unverified,ready,checking,awaiting,collected,rollover,late,down,early] \
  [--modes onboarding [--groups main,dark,reduced,exits,drop,gate,needs]]
```

이 스크립트는 빌드한 뒤 `dist/index.html`을 127.0.0.1에 띄운다. **미리보기**는 옵션 × 화면마다 다음 렌더를 찍는다.

- 1440 라이트, 390 라이트, 1440 다크
- `?state=auth`: 오늘·캘린더 화면, 두 폭 모두
- 모션 줄이기: 오늘·보드 화면

렌더마다 다음을 검사한다.

| 검사 | 실패 조건 |
|---|---|
| console | 콘솔 오류나 페이지 오류가 났다 |
| hangul | 보이는 한글이 화면에서 12px보다 작게 그려진다 (계산된 글자 크기 × 조상 transform·scale·zoom 배율, SVG는 screen CTM. 축소된 보드도 잡는다) |
| hscroll | 1440이나 390 폭에서 가로 스크롤이 생긴다 |
| needs | 오늘 화면(기본·`?state=auth`)에 `[data-lms-region="needs"]` 띠가 없거나 160px보다 높다 |
| css | 옵션 CSS를 끈 화면과 픽셀이 2%도 차이 나지 않는다 (CSS가 실제로 적용됐는지 본다) |
| motion | 모션 줄이기 상태에서 무한 애니메이션이 아직 돈다 |

**live**(일반 주소)는 학생 API를 `page.route`로 흉내 낸 열 상태에서 찍는다. 실제 게이트웨이나 계정은 쓰지 않는다.
- signed-out: 연결 전, overview 401.
- unverified: 연결됐지만 학교 로그인 확인 불가, overview 403.
- ready: 확인됨·수집 요청됨, '테스트 과목 A–C' 세 과목.
- checking: ready와 같은 답을 6초 붙잡고 2초에 읽는다 (아무 답도 오지 않은 '확인 중' 화면).
- awaiting: 확인됨·수집 전, overview `awaiting_collection` (저장된 시간표 없음).
- collected: 확인됨, 세 과목 위의 저장된 수집 라운드 partial (수집 완료 · 실패 · 로그인 확인 필요). 게이트웨이처럼 collection은 'blocked'·reason null이다.
- rollover: 확인됨·committed, 시간표에 없는 지난 학기 과목 하나 위의 collected 라운드, overview는 세 과목 (학기가 바뀐 뒤의 모양).
- late: collected와 같은 답인데 overview가 연결보다 300ms 늦게 온다.
- down: 확인됨·committed, 세 과목 모두 위의 collected 라운드, overview 503 (시간표를 읽지 못함).
- early: down과 같은 연결인데 overview(ready, 세 과목)가 6초 늦게 오고 2초에 읽는다 (시간표가 오기 전 첫 그림).

브라우저 시계는 2026-09-15 10:17 KST로 고정한다. 상태 × 옵션마다 오늘·설정·과목은 1440·390, 보드·노트·캘린더는 1440, 빈 해시는 1440이다. live 렌더마다 다음을 검사한다.

| 검사 | 실패 조건 |
|---|---|
| console | 콘솔·페이지 오류, 또는 흉내 내지 않은 요청이 400 이상으로 답했다 (흉내 낸 401·403·503에 대한 브라우저의 'Failed to load resource'는 세기만 한다) |
| hangul · hscroll | 미리보기와 같다 |
| mascot | 오늘에 마스코트가 정확히 1개가 아니다. 다른 화면에서는 2개 이상이다 |
| overview | 한 번 로드에 `GET /api/student/overview`가 정확히 1번이 아니다 |
| account | 오늘·설정에서 계정 패널(`#lms-account`)이 안 보이거나 실제 `#live-connection`이 없다. 어디서든 `#live-connection`이 2개 이상이다 |
| leak | 페이지 글자(스크립트 제외)나 title·aria-label·placeholder·alt에 미리보기 fixture 표지가 있다. 표지는 `src/core/fixtures.ts`에서 읽는다: 과목 이름·강의실, 노트 id·제목, 원문 id·제목, 수집 id, 보드 제목, 이야기의 날짜·시각(정각 제외). 여기에 인물 '하린'과 미리보기 표시를 더한다 |
| origin | 페이지가 자기 출처 밖으로 요청했다 (원격 서체 포함) |
| route | 빈 해시: 어느 상태든 해시를 쓰지 않는다 (오늘). DP03.2까지 signed-out은 `#settings`였다 |
| held | checking: 읽기 전에 붙잡은 답이 왔다 |
| count | 셀 수 없는 영역에 센 0이 보인다 (진실성). 셀 수 있는지는 core가 정한다: 상태의 흉내 답을 페이지와 같은 읽기 함수와 `buildLiveViewModel`에 넣어 availability가 ok·empty인 영역만 (needs는 `needsCount.clear`, run은 `run.round`일 때만). `[data-lms-count]`·`[data-lms-region]` 글자의 홀로 선 0, 그리고 '필요해요 0' · '0과목' · '새 항목 0' · '0건' · '마감 없음' · '0/n' 같은 영역 문구를 본다. '0이 아니라 모름'·'0건이 아니라'는 어느 층에서도 세지 않는다 (core의 받은 것 사유가 옵션의 inbox 영역 안에 그대로 보인다) |
| done | core가 시간표 과목을 하나도 모으지 않았다고 하는데(`run.counts.collected` 0) 계정 패널(`#lms-account`) 밖의 보이는 글자·title·aria-label에 '수집 완료'·'수집이 완료'가 있다 (진실성) |
| settled | checking 밖에서 core가 loading인 영역이 없는데 계정 패널 밖에 '확인하고 있어요'가 남아 있다 (늦게 온 답이 카드에 닿지 않았다) |
| scoped | core가 과목이 있는 시간표를 읽지 않았는데(`availability.courses`가 ok가 아님) 계정 패널 밖의 보이는 글자·title·aria-label에 '이 시간표의 과목이 없'이 있다 (읽지 않은 과목에 대한 주장, 진실성) |

결과 파일:

- 스크린숏: `<dir>/<옵션>-<화면>-<폭>[-dark|-auth|-reduced].png`, live는 `<dir>/live-<상태>-<옵션>-<화면>-<폭>.png` (빈 해시는 화면 `default`)
- CSS를 끈 비교본: 같은 이름에 `-nocss.png`
- 요약: `<dir>/report.json`

실패한 렌더가 하나라도 있으면 종료 코드는 1이다.

미리보기와 live 렌더는 모두 `?onboarding=0`으로 연다. **onboarding**(`--modes onboarding`, 스스로 고를 때만)은 첫 실행 무대를 따로 잰다. 규칙은 `scripts/check-onboarding.mjs` 머리말과 [`ONBOARDING.md`](../../docs/design/ui/v3/ONBOARDING.md) §13의 O1–O18이다. 옵션 a–d × 1440·390, 미리보기와 live signed-out 흉내에서 저장소를 비운 새 컨텍스트로 걷는다.

| 묶음 (`--groups`) | 걷는 것 |
|---|---|
| main | 00 → 01 → 02(날짜 고름) → 03(보드에) → 04 게이트 → 나중에 연결(live) / 예시 워크스페이스로 계속(미리보기) → 새로고침. 안정 프레임마다 O3·O4·O5·O7·O9·O10·O12·O14·O16·O18, 00에서 O1·O2·O15, 전이마다 O13, 클릭 수 O6, 02·03 선택 뒤와 core 층에 열린 연결 폼의 그 자리 가림(스크롤 없이 칸·버튼이 자기 자신), 착지 독(끝까지 내림, 오르며 옆으로 안 움직임) O12 |
| dark · reduced | main을 1440 `?theme=dark`, 모션 줄이기로 (O10, O11: 움직이는 키프레임 0 · 게이트 글자가 main과 같음) |
| exits | 00 건너뛰기, 00 Esc, 00 바로 연결, 02 고른 뒤 새로고침(재개) (O6, O13, 착지 독 O12) |
| drop | `?drop=1` 첫 방문에 아침 드롭 커튼 없음, `?drop=1&onboarding=0` 대조군은 커튼을 봐야 한다 (O15) |
| gate | live 게이트 안 제출, 게이트웨이의 실제 답 모양으로: (a) 확인됨·수집 전 → 클릭 전 collect POST 0, [첫 읽기 시작] 뒤 1(답은 저장된 라운드가 있는 committed), 착지 A 칩 = 시험 과목 이름 (b) 확인 불가(`credential: absent`, 그 뒤 세션 없음) → 착지 B (c) 거부 → 게이트에 머묾, 비밀번호 빈 칸 (O8) |
| needs | live signed-out·unverified를 `?onboarding=0`으로 열고 필요해요 버튼을 실제 마우스로 눌러 게이트 (O17), 390에서 Tab 가둠 (O13) |

시작할 때 무대 말뭉치(예시·00·박자·무대 낱말) × fixture 표지 = 0을 단언한다 (`onb-corpus`). 행은 같은 `report.json`에 `mode: "onboarding"`으로, 스크린숏은 `onb-<여정>-<번호>-<프레임>.png`로 남는다.

## 녹음 통합 (VX02)

일반 학생 화면은 녹음 영역도 표시한다. `mountStudentLive(document, { recording })`의
`RecordingPorts`에 캡처와 전사 transport가 명시적으로 연결된 경우에만 동의 후 시작할 수 있다.
기본 앱에는 이 포트가 없으므로 미연결 상태를 표시하고 마이크나 전사 요청을 시작하지 않는다.
기존 `recording-view.ts`와 VX02.1 캡처 상태 함수는 그대로 사용한다.

`recording-coordinator.ts`는 같은 tenant의 확정된 녹음 revision을 직렬 전송하고,
중지·일시중지 뒤 대기 중인 전송과 늦게 도착한 표시를 차단한다. 캡처 해제를 확인할 수 없으면
같은 포트로 다시 시작하지 않는다. 계정 변경이나 페이지 이탈은
기존 포트를 폐기한다. 이미 시작된 서버 전사의 취소·종료를 확인한 것으로 표시하지 않는다.
현재 rolling API는 한 배치의 모든 창이 완료된 후 결과를 반환하므로 처리 중 상태와 완료 결과를
구분한다. 창별 실시간 스트리밍, 실제 마이크 어댑터, 업로드, durable drain 완료는 이 연결의 증거가 아니다.

```sh
node --import tsx --test tests/recording-coordinator.test.ts tests/recording-mount.test.ts
node apps/web/build.mjs
LMS_E2E_HTML=apps/web/dist/index.html LMS_CHROMIUM_BIN=/path/to/chromium node --import tsx tests/recording-chromium.mjs
```

브라우저 검사는 정상 학생 마운트에 합성 캡처를 주입하고 loopback transport에서 기존 guarded
rolling 전사와 SQLite 공용 비용 계수기를 실행한다. 실제 오디오·유료 STT·학생 계정은 사용하지 않는다.
VX02의 부모 완료 조건인 VX02.1·VX02.2 병합은 별도로 유지한다.
