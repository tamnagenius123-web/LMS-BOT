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
- `ready`: 학교 로그인 확인됨, 수집 요청됨. overview에는 시험용 과목 세 개('테스트 과목 A–C')가 있다.
- 오늘과 설정 화면에는 기존 학생 화면(연결·시간표·강의 노트·메모리·녹음)이 그대로 들어 있다. 출처가 없는 영역에는 '아직 연결 전'이나 '모름'을 그렸다.
- 일반 주소는 원격 서체를 받지 않는다. 그래서 각 옵션의 대체 서체로 그려졌다.
- 연결 화면의 '수집이 완료됐어요.' 문구는 다른 레인(BE07)의 것이다. `committed`는 요청을 받았다는 뜻이라서 고쳐야 한다 (LIVE.md §7).

| 파일 | 화면 |
|---|---|
| `<옵션>/live-signed-out-today-1440.png`, `-390.png` | 연결 전 · 오늘 |
| `<옵션>/live-signed-out-settings-1440.png`, `-390.png` | 연결 전 · 설정 (빈 해시의 기본 화면) |
| `<옵션>/live-ready-today-1440.png`, `-390.png` | 준비됨 · 오늘 |
| `<옵션>/live-ready-settings-1440.png`, `-390.png` | 준비됨 · 설정 |

| 옵션 | 준비됨 · 오늘 1440 | 연결 전 · 설정 1440 |
|---|---|---|
| a 드롭 | ![a live](a/live-ready-today-1440.png) | ![a settings](a/live-signed-out-settings-1440.png) |
| b 스튜디오 | ![b live](b/live-ready-today-1440.png) | ![b settings](b/live-signed-out-settings-1440.png) |
| c 크롬 (기본값) | ![c live](c/live-ready-today-1440.png) | ![c settings](c/live-signed-out-settings-1440.png) |
| d 놀이터 | ![d live](d/live-ready-today-1440.png) | ![d settings](d/live-signed-out-settings-1440.png) |

다시 찍으려면 다음을 돌린다. 사용법 전체는 [`../WEB_ARCHITECTURE.md`](../WEB_ARCHITECTURE.md)의 '사용법'에 있다.

```sh
NODE_PATH=$(npm root -g) node apps/web/scripts/check.mjs <dir>
```
