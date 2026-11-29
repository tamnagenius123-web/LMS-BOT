# LMS-BOT UI reference seed
index.html을 브라우저로 열면 서버, 설치, 웹폰트 없이 실행된다. ui.css의 토큰만 바꿔 앱의 테마에 옮길 수 있다. 합성 화면 1개, 컴포넌트 패턴 3개. 실제 연동이나 최종 디자인 결정은 아니다.

## 원본 → 코드 예시 → 이 샘플
출발점: USWDS 공식 컴포넌트 카탈로그 https://designsystem.digital.gov/components/overview/
- Alert → https://designsystem.digital.gov/components/alert/ → 휴강 공지(확정)와 접을 수 있는 근거. 원본 변형 중 정보/경고를 비교. 영상 속 미확인 문장은 별도의 후보로 표시하고 확정 일정으로 승격하지 않는다.
- Collection → https://designsystem.digital.gov/components/collection/ → 기한과 상태가 있는 과제 목록. 전체/미제출 버튼은 색뿐 아니라 aria-pressed로 선택 상태를 표시한다.
- Process list → https://designsystem.digital.gov/components/process-list/ → 자료 확인/전사/복습 상태. 전사의 수치만 native progress로 표시한다. 실제 연결 시 알 수 없는 측정치에 퍼센트를 붙이지 말 것.

각 공식 페이지는 프리뷰, HTML 코드 샘플, 변형을 제공한다. 이 묶음의 HTML/CSS/JS, 한글 문구, 토큰과 합성 데이터는 새로 작성했다. USWDS 코드 원문, 상표, 3자 폰트/아이콘은 포함하지 않았다. upstream 자체의 CC0 및 별도 라이선스 예외: https://github.com/uswds/uswds/blob/develop/LICENSE.md . 새 샘플로 옮길 때 이 출처 기록을 같이 보존한다.

## QA 범위
데스크톱은 과제/복습 2열, 모바일은 1열. 상태를 텍스트로 구분한다. hover는 밑줄, 키보드 포커스는 별도 윤곽선. Node VM DOM 대역에서 필터 왕복 상태 8개 검증 및 정적 마크업/스타일 검사 통과. Chromium 실행 파일 누락으로 실제 모바일 렌더링·키보드·스크린리더 확인은 남아 있다. 실데이터와 앱 통합은 검증 범위가 아니다.
