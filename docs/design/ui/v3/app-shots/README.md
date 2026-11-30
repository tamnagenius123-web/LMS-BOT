---
x-lms-scope: inventory-only
---
# apps/web 옵션 a–d 화면 (2026-11-30 마스코트·연결 통합 기준)

실제 앱 `apps/web/dist/index.html`을 `apps/web/scripts/check.mjs`로 찍은 화면이다.
- 찍은 조건: deviceScaleFactor 1, `?drop=0`
- 검사 결과: 92/92 깨끗 (렌더 84 + 옵션별 연결 경로 8)
- 저장 형식: 256색 팔레트 PNG (PIL MEDIANCUT)
- 기준: HEAD `9b25550` 위 마스코트·연결 통합 작업 트리 (빌드 1,601,250 B)
- 기본 옵션: c
- 이번에 달라진 것: 네 옵션 모두 에이전트 상태 칩 옆에 마스코트가 하나 있고 (오늘 화면에는 정확히 하나), 떠 있는 '연결' 버튼 대신 사이드바 계정 줄(1440)이나 에이전트 패널(390) 안에 연결 입구가 있다.

| 파일 | 화면 |
|---|---|
| `<옵션>/today-1440.png` … `courses-1440.png` | 오늘·보드·노트·캘린더·과목, 1440 라이트 |
| `<옵션>/today-390.png`, `notes-390.png` | 오늘·노트, 390 라이트 |
| `<옵션>/today-1440-dark.png`, `notes-1440-dark.png` | 오늘·노트, 1440 다크 |
| `<옵션>/today-*-auth.png`, `calendar-*-auth.png` | `?state=auth` (6과목 인증 대기), 1440·390 |

| 옵션 | 오늘 1440 |
|---|---|
| a 드롭 | ![a](a/today-1440.png) |
| b 스튜디오 | ![b](b/today-1440.png) |
| c 크롬 (기본값) | ![c](c/today-1440.png) |
| d 놀이터 | ![d](d/today-1440.png) |

다시 찍으려면 다음을 돌린다. 사용법 전체는 [`../WEB_ARCHITECTURE.md`](../WEB_ARCHITECTURE.md) '사용법'에 있다.

```sh
NODE_PATH=$(npm root -g) node apps/web/scripts/check.mjs <dir>
```
