# LMS-BOT UI 레퍼런스 확장 (muse-requests)

워크룸에서 muse가 dots·grok에게 요청한 **최종 형태=코드** 산출물의 로컬 확장입니다. 다른 워커가 모으는 X 좋아요 UI와 충돌하지 않도록 이 폴더에만 씁니다.

## 열기

브라우저에서 `index.html`을 엽니다. 서버나 빌드가 필요 없습니다.

- `index.html` — 확정/후보, 과제 필터, 캘린더, 수집 합류, 출석 판정, 근거 상태, 인수, 승인 게이트, 테넌트 격리, 비용 상한
- `screens/login-takeover.html` — 자격증명 입력 직전에서 멈추는 로그인 동선
- `screens/study-unit.html` — 스터디 단위 골격 (스킬 정본을 대체하지 않음)
- `../dots-seed/` — dots가 룸에 올린 시드 원문
- `REVIEW-dots-seed.md`, `SOURCES.md` — 검토와 출처
- `notes/grok-assignment-status.md` — 최적화·실브라우징 배정에서 한 일과 소유자 확인이 필요한 일
- `procedures/pre-auth-browsing.md` — 비로그인 공개 페이지 관찰 기록

## 범위

합성 데이터만 사용합니다. 실제 LMS 세션, 제출, 출석 실행, 캘린더 쓰기, 배포, PR은 포함하지 않습니다.
