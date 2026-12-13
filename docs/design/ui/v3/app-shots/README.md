---
x-lms-scope: inventory-only
---
# apps/web 옵션 a–d 화면 (2026-11-30 DP03.2 기준)

실제 앱 `apps/web/dist/index.html`을 `apps/web/scripts/check.mjs`로 찍은 화면이다.
- 찍은 조건: deviceScaleFactor 1, `?drop=0`
- 저장 형식: 256색 팔레트 PNG (PIL MEDIANCUT)
- 기준: base `ac732998` 위 DP03.2 작업 트리 (빌드 2,294,063 B, sha256 `5f21b5fa79d02d0b…`)
- 검사 결과: 224/224 깨끗 (미리보기 렌더 96 + 연결 경로 8, live 렌더 120)
- 기본 옵션: c
- live 장면은 DP03.2 2라운드에서 다시 찍었다: 병합 `3d9df096` 위 작업 트리, 빌드 2,331,636 B, sha256 `b00fcb93d95dc794…`, check.mjs 344/344. 눈에 띄게 바뀐 live 그림 19장만 바꿨다 (0.5% 넘는 픽셀이 달라진 것). 그대로 둔 것은 13장이다. c에는 새 상태 awaiting·collected의 오늘 화면 4장을 더했다. 미리보기 그림은 그대로다.
- 이번에 달라진 것:
  - 일반 주소(live) 화면을 더했다. 아래 'live' 표에 있다.
  - 미리보기에는 여섯째 화면 '설정'이 생겼다. 사이드바와 폰 탭바에 '설정'이 들어갔다.

## 미리보기 (`?mode=preview`, 합성 이야기)

| 파일 | 화면 |
|---|---|
| `<옵션>/today-1440.png` … `courses-1440.png`, `settings-1440.png` | 오늘·보드·노트·캘린더·과목·설정, 1440 라이트 |
| `<옵션>/today-390.png`, `notes-390.png` | 오늘·노트, 390 라이트 |
| `<옵션>/today-1440-dark.png`, `notes-1440-dark.png` | 오늘·노트, 1440 다크 |
| `<옵션>/today-*-auth.png`, `calendar-*-auth.png` | `?state=auth` (6과목 인증 대기), 1440·390 |

| 옵션 | 오늘 1440 |
|---|---|
| a 드롭 | ![a](a/today-1440.png) |
| b 스튜디오 | ![b](b/today-1440.png) |
| c 크롬 (기본값) | ![c](c/today-1440.png) |
| d 놀이터 | ![d](d/today-1440.png) |

## live (일반 주소, 실제 학생 데이터 모드)

학생 API는 `page.route`로 흉내 냈다. 실제 게이트웨이나 학생 계정은 쓰지 않았다. 브라우저 시계는 2026-09-15(화) 10:17 KST로 고정했다. 자세한 것은 [`../LIVE.md`](../LIVE.md)에 있다.
- `signed-out`: 학생 계정 연결 전. 연결 화면은 `unconnected`, overview는 401이다. 빈 해시는 설정으로 간다.
- `ready`: 학교 로그인 확인됨, 수집 요청됨. overview에는 시험용 과목 세 개('테스트 과목 A–C')가 있다. 저장된 라운드가 없어서 수집은 '요청됨 · 결과 모름'이고, 필요해요 수는 '—'(계정 할 일 없음 · 나머지는 모름)다.
- `awaiting` (c만): 학교 로그인 확인됨, 수집 전. overview는 `awaiting_collection`(저장된 시간표 없음)이다. 과목 수는 모름이고, 필요해요는 '설정에서 수집 시작' 하나다.
- `collected` (c만): 세 과목 위의 저장된 수집 라운드 partial이다 (A 수집 완료, B 수집 실패, C 로그인 확인 필요). 1/3 일부 수집이고, 새 항목은 여전히 모름이다.
- 오늘과 설정 화면에는 기존 학생 화면(연결·시간표·강의 노트·메모리·녹음)이 그대로 들어 있다. 출처가 없는 영역에는 '아직 연결 전'이나 '모름'을 그렸다.
- 일반 주소는 원격 서체를 받지 않는다. 그래서 각 옵션의 대체 서체로 그려졌다.
- 연결 화면의 '수집이 완료됐어요.' 문구는 다른 레인(BE07)의 것이다. `committed`는 요청을 받았다는 뜻이라서 고쳐야 한다 (LIVE.md §7).

| 파일 | 화면 |
|---|---|
| `<옵션>/live-signed-out-today-1440.png`, `-390.png` | 연결 전 · 오늘 |
| `<옵션>/live-signed-out-settings-1440.png`, `-390.png` | 연결 전 · 설정 (빈 해시의 기본 화면) |
| `<옵션>/live-ready-today-1440.png`, `-390.png` | 준비됨 · 오늘 |
| `<옵션>/live-ready-settings-1440.png`, `-390.png` | 준비됨 · 설정 |
| `c/live-awaiting-today-1440.png`, `-390.png` | 시간표 수집 전 (awaiting_collection) · 오늘 |
| `c/live-collected-today-1440.png`, `-390.png` | 저장된 라운드 partial · 오늘 |

| c 크롬 (기본값) | 1440 | 390 |
|---|---|---|
| 시간표 수집 전 | ![c awaiting](c/live-awaiting-today-1440.png) | ![c awaiting 390](c/live-awaiting-today-390.png) |
| 저장된 라운드 | ![c collected](c/live-collected-today-1440.png) | ![c collected 390](c/live-collected-today-390.png) |

| 옵션 | 준비됨 · 오늘 1440 | 연결 전 · 설정 1440 |
|---|---|---|
| a 드롭 | ![a live](a/live-ready-today-1440.png) | ![a settings](a/live-signed-out-settings-1440.png) |
| b 스튜디오 | ![b live](b/live-ready-today-1440.png) | ![b settings](b/live-signed-out-settings-1440.png) |
| c 크롬 (기본값) | ![c live](c/live-ready-today-1440.png) | ![c settings](c/live-signed-out-settings-1440.png) |
| d 놀이터 | ![d live](d/live-ready-today-1440.png) | ![d settings](d/live-signed-out-settings-1440.png) |

## 첫 실행 안내 (DP03.3 온보딩, `onboarding/`)

이 브라우저에서 처음 여는 학생에게 뜨는 core 무대다. 규칙과 카피는 [`../ONBOARDING.md`](../ONBOARDING.md)에 있다.
- 찍은 것: `check.mjs --modes onboarding`의 main 여정(일반 주소, live signed-out 흉내, 빈 저장소의 새 컨텍스트)에서 각 단계의 안정 프레임. 연결 전 학생이라 04는 폼이 열린 게이트이고, 착지는 [나중에 연결] 뒤의 오늘이다(예시 자리 하나, 착지 독).
- 기준: DP03.3 통합 작업 트리(수리 1라운드 병합 `0d350ca7` 위), 빌드 2,483,735 B, sha256 `6296cb05b48e7d37…`. 그 빌드의 검사 608/608 깨끗(미리보기 104, live 400, onboarding 104).
- 저장 형식: 256색 팔레트 PNG (PIL MEDIANCUT), 한 장 70 KB 이하. deviceScaleFactor 1.
- 일반 주소는 원격 서체를 받지 않으므로 대체 서체로 그려졌다. 예시 칸마다 보이는 '예시' 칩이 있고, 01–04 위 막대에 '예시 화면' 칩이 있다.

| 파일 | 단계 |
|---|---|
| `onboarding/<옵션>-arrive-<폭>.png` | 00 도착: 증거 카드(예시)가 한 번 재생된 끝 상태, '지금 되는 것' 줄 |
| `onboarding/c-body-<폭>.png` | 01 제목 말고 본문 (1/3) |
| `onboarding/c-video-<폭>.png` | 02 영상에서만 나온 말: 날짜 후보 둘, 아직 고르기 전 (2/3) |
| `onboarding/c-board-<폭>.png` | 03 너는 고르기만: 요약 띠와 [보드에] (3/3) |
| `onboarding/<옵션>-gate-<폭>.png` | 04 게이트: 신뢰 블록, ①②③, 실제 `#live-connection` 폼(아이디 칸에 포커스), 독의 [나중에 연결] |
| `onboarding/c-done-<폭>.png` | 착지(나중에 연결): 오늘의 정직한 signed-out 상태, 예시 자리, 착지 독 |

| c 크롬 (기본값) | 1440 | 390 |
|---|---|---|
| 00 도착 | ![c arrive](onboarding/c-arrive-1440.png) | ![c arrive 390](onboarding/c-arrive-390.png) |
| 01 본문 | ![c body](onboarding/c-body-1440.png) | ![c body 390](onboarding/c-body-390.png) |
| 02 영상 | ![c video](onboarding/c-video-1440.png) | ![c video 390](onboarding/c-video-390.png) |
| 03 보드 | ![c board](onboarding/c-board-1440.png) | ![c board 390](onboarding/c-board-390.png) |
| 04 게이트 | ![c gate](onboarding/c-gate-1440.png) | ![c gate 390](onboarding/c-gate-390.png) |
| 착지 | ![c done](onboarding/c-done-1440.png) | ![c done 390](onboarding/c-done-390.png) |

| 옵션 | 00 도착 1440 | 04 게이트 1440 |
|---|---|---|
| a 드롭 | ![a arrive](onboarding/a-arrive-1440.png) | ![a gate](onboarding/a-gate-1440.png) |
| b 스튜디오 | ![b arrive](onboarding/b-arrive-1440.png) | ![b gate](onboarding/b-gate-1440.png) |
| d 놀이터 | ![d arrive](onboarding/d-arrive-1440.png) | ![d gate](onboarding/d-gate-1440.png) |

무대는 core 층이라 a·b·d도 같은 무대를 그린다. 다른 것은 토큰 다리로 옵션이 다시 매핑한 값(배경·선·포커스 테두리 등)뿐이라 c와 거의 같아 보인다. 다시 찍으려면 `node apps/web/scripts/check.mjs <dir> --modes onboarding --groups main`을 돌리고 `onb-live-<옵션>-<폭>-NN-<프레임>.png`을 고른다.

다시 찍으려면 다음을 돌린다. 사용법 전체는 [`../WEB_ARCHITECTURE.md`](../WEB_ARCHITECTURE.md)의 '사용법'에 있다.

```sh
NODE_PATH=$(npm root -g) node apps/web/scripts/check.mjs <dir>
```
