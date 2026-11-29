# v3 웹 앱 구조 — `apps/web`에 시안 A–D를 옵션으로

상태: **draft** (COLLABORATION 설계 산출물 생애주기). 소유자 지시(2026-11-29): "main으로 올리고 최종화면을 실제 앱으로 붙여줘. 옵션 a,b,c,d로 해서".

## 목표

`apps/web`(오프라인 학생 앱, 단일 `dist/index.html`)을 v3 워크스페이스로 바꾼다. 시안 A·B·C·D를 앱 안에서 고를 수 있는 **옵션**으로 함께 싣는다. 소유자가 하나를 고르기 전까지 넷 다 동작해야 한다.

**지켜야 할 기존 기능.** 하나라도 빠지면 회귀다.
- 자료 추가: 공지나 강의노트를 붙여넣으면 `analyzeMaterial`로 날짜 후보와 읽기 단위를 만든다. 확인이 필요한 날짜는 표시한다.
- 원문 보기: 근거 구간을 원문 오프셋대로 강조한다.
- 읽기 진도 표시.
- 자료함 페이지 나눔.
- 수집 시연: 빌드 때 `scripts/export-demo-readback.ts`가 넣는 `DemoReadback`을 보여준다.
- `localStorage` 접두사 `lms-bot.v1.`.
- 옛 접두사의 1회성 멱등 이전.
- 저장 실패 경고.
- 다른 탭과의 `storage` 이벤트 동기화.

## 모듈 배치

```
apps/web/
  index.html            최소 셸: <div id="app">, 공용 대화상자 템플릿, 데모 판독 슬롯
  build.mjs             esbuild 번들 하나. 옵션 CSS는 text 로더로 번들에 넣어 런타임에 하나만 주입한다
  src/main.ts           부트스트랩만: 저장소 초기화 → 옵션 결정 → CSS 주입 → mount
  src/material.ts       그대로 둔다 (tests/web-material.test.ts가 덮는다)
  src/demo.ts           수집 시연 렌더러. 옵션이 패널 안에 끼워 쓴다
  src/core/types.ts     계약 타입을 여기서만 정의한다 (ViewModel, AppContext, OptionUI, Board, Note, …)
  src/core/fixtures.ts  합성 데모 이야기 (6과목, 인증 대기 1, 실패 1, 휴강, 영상 공지, D-1). '데모 데이터' 표시 대상
  src/core/model.ts     순수 함수: fixtures + 사용자 자료(분석 결과) + DemoReadback → ViewModel
  src/core/store.ts     localStorage 어댑터: 접두사, 이전, 쓰기 실패 경고, 탭 동기화, 보드·노트·옵션·모션 설정 저장
  src/core/actions.ts   순수 리듀서와 부수효과 래퍼: 자료 추가, 원문 열기, 읽음 표시, 보드(카드·스티키·연결·프레임·이동), 노트(블록), 에이전트 제안(결정론: 제안 → 수락/하나씩/거절, 턴 단위 되돌리기)
  src/core/motion.ts    모션 토큰, prefers-reduced-motion, 앱 안 '모션 줄이기' 토글, FLIP과 스프링 도우미
  src/core/switcher.ts  옵션 전환 UI (A·B·C·D) — 모든 옵션 위에 같은 위치·같은 동작
  src/options/{a,b,c,d}/index.ts   OptionUI 구현 (시안 렌더러 이식)
  src/options/{a,b,c,d}/style.css  옵션 전용 CSS (주입 시 이 옵션만 활성)
tests/web-model.test.ts, tests/web-store.test.ts, tests/web-actions.test.ts   DOM 없는 순수 모듈 테스트 (pnpm test)
```

## 계약

- **`OptionUI`**: `{ id, name, css, mount(root, ctx), unmount() }`.
  - 옵션은 `ctx`로만 데이터를 읽고 `ctx.actions`로만 바꾼다.
  - 옵션끼리는 서로 import하지 않는다.
- **옵션 결정 순서**: `?ui=a|b|c|d` → 저장된 선택 → 기본값.
  - 운영 기본값은 소유자 결정(2026-11-30 KST)에 따라 `c`다. A·B·D는 옵션 전환과 명시적 URL로 계속 사용할 수 있다.
  - 전환은 새로고침 없이 `unmount → CSS 교체 → mount` 순서로 한다.
- **화면 경로**: 해시 `#today | #board | #notes | #calendar | #courses`.
  - `?state=auth|empty|loading|error` 같은 검토용 상태는 core가 ViewModel을 바꿔서 만든다. 옵션은 상태를 직접 꾸며내지 않는다.
- **에이전트 동작은 결정론 데모**다. 백엔드 이벤트(BA10)가 생기면 같은 액션 자리에 연결한다.
  - 오프라인 앱의 '로그인 이어받기'는 설명과 다음 단계만 보여준다.
  - 자격증명 값을 입력받거나 표시하지 않는다.
- **도메인 불변식**:
  - 판정 근거는 본문 원문 줄로 남긴다.
  - 출석은 헤드라인이 아니며 데모에 없다.
  - 과제와 시험은 초안까지만 만들고, 제출은 LMS에서 학생이 한다.
  - 인증 대기·한도 대기·불확실한 결과를 완료처럼 렌더하지 않는다 (BA10 범위 문구).
- **서체**: 눈누 웹폰트 코드(jsDelivr)로 받는다. 오프라인에서는 시스템 서체로 대체된다. 셀프 호스팅은 후속 단위로 남긴다.
- **핫 파일 규칙**:
  - `src/main.ts`, `build.mjs`, `index.html`, `src/core/**`, `tests/web-*.test.ts`는 기반 작성자 한 명만 고친다.
  - 옵션 작성자는 자기 `src/options/<id>/`만 고친다.
  - 코어 변경이 필요하면 요청으로 남긴다.

## 검증

- `pnpm typecheck` (루트 tsconfig가 `apps/**/*.ts`를 포함한다), `pnpm test`, `node apps/web/build.mjs`.
- Playwright 로컬 검사: 옵션 4 × 화면 5 × 1440/390, 다크, `?state=auth`.
  - 콘솔 오류 0.
  - 390px에서 가로 스크롤 없음.
  - **스타일 빠짐 검사**: 옵션 CSS를 뺀 렌더와 비교해 차이가 없으면 실패.
  - 한글 12px 미만 없음.
  - reduced-motion에서 무한 애니메이션 없음.
