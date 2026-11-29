# dots 시드 검토

검토 시각: 2026-11-29, Asia/Seoul. 대상: `/workspace/lms-bot-ui-library/dots-seed/`에 복원한 3파일. 실 LMS 연동 없음.

## 잘된 점

- 서버·폰트 없이 열리는 정적 HTML/CSS/JS라 레퍼런스 시드로 쓰기 쉽다.
- 토큰이 `:root`에 모여 있어 테마만 옮겨 갈 수 있다.
- 휴강 공지는 확정, 영상 속 “다음 주 금요일”은 후보로 분리되어 있다. 도메인 불변식(제목이 아니라 본문, 미확인을 일정으로 승격하지 않기)과 맞다.
- 과제 필터는 색과 함께 `aria-pressed`를 쓴다. 상태 문구는 `role="status"`다.
- 터치 영역 44px, `:focus-visible` 윤곽선, 좁은 화면에서 1열, `lang="ko"`, 시각은 KST와 `datetime`을 같이 쓴다.
- USWDS 출발점과 CC0/예외 라이선스 링크를 README에 남겼고, USWDS 원문·상표·제3자 폰트를 넣지 않았다고 밝혔다.
- QA 한계(Chromium 미실행, 실 스크린리더 미확인)를 완료로 적지 않았다.

## 구멍과 주의

1. **필터가 `id="submitted"` 하나에 묶여 있다.** 제출함 항목이 늘어나면 미제출 필터가 나머지를 숨기지 못한다. 확장 갤러리는 `data-status`로 바꿨다.
2. **필터 버튼이 키보드 화살표로 움직이지 않는다.** 버튼 그룹 패턴으로는 부족하다. 클릭과 탭은 된다.
3. **진행률 60%는 합성 값이다.** README가 “알 수 없는 측정치에 퍼센트를 붙이지 말 것”이라고 했는데, 시드 화면만 보면 그 주의가 잘 안 보인다. 확장 갤러리에 ‘진행률을 모름’ 패널을 나란히 두었다.
4. **과목·문구가 합성이다.** 실제 시간표를 넣지 않은 것은 맞다. 라이브러리에 실데이터·학번·계정명을 복사하지 말아야 한다.
5. **색 대비는 계산만 했다.** `--ink #132d2a` on `--canvas #f2f6f5`, `--accent #125647` on white, `--warning #703500` on `--warm #fff1d5`는 대략 WCAG AA 본문 대비를 넘는다. `--muted #425955` on canvas도 AA에 가깝다. 실기기 렌더·색각 확인은 남아 있다.
6. **dots가 말한 Node VM 8개 필터 검사는 이 박스에 재현 파일이 없다.** 아래 로컬 검사로 왕복 상태만 다시 돌렸다.

## 로컬 재검사 (이 박스)

- 정적 마크업: `index.html`이 `ui.css`를 참조하고, 필터 스크립트가 `#all` / `#pending` / `#submitted` / `#filter-status`에 연결된다.
- 동작 검사는 `muse-requests/tests/`와 Chromium 스크린샷을 참조.

- 이 박스에는 Chromium이 있어, 2026-11-29 15:07 KST에 데스크톱(1280)과 모바일(390) 스크린샷을 찍었다. 파일은 `muse-requests/screenshots/seed-desktop.png`, `seed-mobile.png`. 2열이 390 폭에서 1열로 접히는 것을 확인했다. 키보드·스크린리더 실사용은 여전히 남아 있다.
- `muse-requests/tests/seed-filter.test.mjs`: 초기·미제출·전체 왕복 5상태 통과.
- `muse-requests/tests/gallery-filter.test.mjs`: 전체 3 / 미제출 2 / 기한 지남 1 통과.
