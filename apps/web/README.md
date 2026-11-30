# apps/web — LMS-BOT 학생 워크스페이스 (데모 · 합성 데이터)

설계 정본은 [`docs/design/ui/v3/WEB_ARCHITECTURE.md`](../../docs/design/ui/v3/WEB_ARCHITECTURE.md)다. 이 문서는 길 안내만 한다.

## 구조

- `src/core/` — 데이터·상태·저장·모션·옵션 전환. 계약 타입은 `src/core/types.ts` 한 곳에서만 정의한다.
- `src/options/<id>/` — 화면 옵션 a–d. 옵션은 `ctx.model`을 읽고 `ctx.actions`로만 상태를 바꾼다. 옵션 작성자는 자기 폴더만 고친다.
  - a 「드롭」, b 「스튜디오」, c 「크롬」, d 「놀이터」: 시안 A·B·C·D 이식. 기본값 c는 소유자 결정(PR #160)이고 심사 평균 1위와도 같다 (WEB_ARCHITECTURE.md '옵션 a–d')
- `index.html`, `build.mjs`, `src/main.ts`, `src/core/**`, `scripts/check.mjs`는 한 번에 한 작성자만 고친다 (AGENTS.md의 핫 파일 규칙).

워크스페이스(옵션 a–d)는 합성 데이터 미리보기라 `?mode=preview`(또는 `file:`로 열 때)에서만 뜬다. 일반 주소는 학생 계정의 실제 시간표 화면(`src/student-live.ts`, LIVE-01B)을 연다.

옵션은 이 순서로 정해진다: `?ui=a|b|c|d` → 저장된 선택(`lms-bot.v1.ui`) → 기본값 `c`. 오른쪽 아래 옵션 칩에서 새로고침 없이 바꿀 수 있고, 같은 칩에 '모션 줄이기'와 '검토 상태'도 있다.

검토용 주소 인자 (이번 로드에만 적용):

| 인자 | 값 |
|---|---|
| `?state=` | `auth`, `empty`, `loading`, `error` |
| `?theme=` | `light`, `dark` |
| `?motion=` | `reduced` |
| `?drop=` | `0` (아침 드롭 건너뛰기), `1` (항상 재생) |

화면 주소는 해시로 정한다: `#today`, `#board`, `#notes[/<노트 id>]` (예: `#notes/study`, `#notes/lec13`), `#calendar[/week|/month|/plan]`, `#courses`.

## 명령

```sh
pnpm typecheck                 # 루트 tsconfig가 apps/**/*.ts를 포함한다
pnpm test                      # tests/web-model·web-store·web-actions 포함, DOM 없이 돈다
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
  [--options a,b,c,d] [--views today,board,notes,calendar,courses] [--port 8931] [--no-build]
```

이 스크립트는 빌드한 뒤 `dist/index.html`을 127.0.0.1에 띄운다. 옵션 × 화면마다 다음 렌더를 찍는다.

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

결과 파일:

- 스크린숏: `<dir>/<옵션>-<화면>-<폭>[-dark|-auth|-reduced].png`
- CSS를 끈 비교본: 같은 이름에 `-nocss.png`
- 요약: `<dir>/report.json`

실패한 렌더가 하나라도 있으면 종료 코드는 1이다.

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
