# SK03 슬라이드 디자인 토큰

> **Superseded — 2026-11-30:** 토큰의 규범 계약은 [`DESIGN.md`](DESIGN.md)(v0.2.0-draft.1)로 이전됐다. 이 문서는 v0.1.0 기록으로 보존되며, 본문의 컬럼 폭 74.67px는 산수 결함이다(정정: 74px = (1152 − 11×24)/12). The v0.1.0 machine-readable file is preserved byte-for-byte as [`tokens.v0.1.0.json`](tokens.v0.1.0.json) (SK03.4).

- [`tokens.v0.1.0.json`](tokens.v0.1.0.json) is the reproduction pin for v0.1 outputs and the SK03.1/SK03.2 renderers; it is never edited. Since SK03.4, [`tokens.json`](tokens.json) is generated from [`DESIGN.md`](DESIGN.md) through the SK03 profile (`node --import tsx scripts/sk03-tokens.ts`; `--check` and `tests/slide-design.test.ts` refuse a hand edit). Neither JSON file is a source of truth.
- 1차 표면은 HTML이다. 토큰의 원형은 CSS 변수(`--slide-*`)이며, PPTX/Slides 값은 전부 파생 매핑이다 (소유자 지시 2026-11-30 00:26·00:27 KST).

## 네이밍 규약 (출처)

- **shadcn/ui 테밍 규약**을 채택했다 (https://ui.shadcn.com/docs/theming 에서 확인): 의미 토큰(semantic token) + `-foreground` 쌍 (예: `primary`/`primary-foreground`), CSS 변수를 `:root`에 두고 테마는 같은 변수 이름의 값만 교체, radius는 단일 기준값에서 배율로 파생 (`--radius-sm: calc(var(--radius)*0.6)` 방식). SK03은 여기에 `--slide-` 접두사를 붙여 웹앱 자체 토큰과 충돌을 막고, `accent`/`accentForeground`처럼 "면 + 그 위의 글자" 쌍을 유지한다.
- **DESIGN.md 9섹션 포맷** (Google Stitch 발, VoltAgent/awesome-design-md README에서 확인): Visual Theme / Color Palette & Roles / Typography / Component Stylings / Layout Principles / Depth & Elevation / Do's and Don'ts / Responsive / Agent Prompt Guide. 이 문서의 구성(색=역할과 함께, 깊이=그림자 체계, 가드레일 절)이 그 형식을 슬라이드용으로 줄인 것이다.

## 색

테마는 2개: `paper`(기본 라이트), `ink`(다크, dark-keynote 전용). 템플릿은 테마 구조를 바꿀 수 없고 **accent 계열 값만** 자기 팔레트로 교체한다 (TEMPLATES.md의 템플릿별 바인딩 참조).

| 토큰 | 역할 | paper | ink |
|---|---|---|---|
| `--slide-bg` | 슬라이드 바탕 | #FBFBF9 | #0D1017 |
| `--slide-surface` | 카드·패널 면 | #FFFFFF | #161B26 |
| `--slide-surface-raised` | 한 단계 뜬 면 | #F2F3F5 | #1E2534 |
| `--slide-surface-inverse` | 반전 면 (표지 블록 등) | #11151C | #F2F4F8 |
| `--slide-text` | 본문 기본 | #171A21 | #F2F4F8 |
| `--slide-text-muted` | 보조 텍스트 | #5A6372 | #A6AEC0 |
| `--slide-text-faint` | 캡션·페이지번호 | #9AA3B2 | #6B7390 |
| `--slide-accent` | 강조 1 (링크·키커·차트1) | #2456D6 | #6E9BFF |
| `--slide-accent-strong` | 강조 1 진한 값 | #1B41A8 | #9DBBFF |
| `--slide-accent-soft` | 강조 배경 틴트 | #E3EAFC | #1D2A4A |
| `--slide-accent-2` | 강조 2 (차트2와 겸용) | #0E7C86 | #3EC6D3 |
| `--slide-border` / `-strong` | 구분선 | #E2E5EA / #C9CFDA | #262E40 / #3A445C |
| `--slide-chart-1..5` | 차트 범주 팔레트 | tokens.v0.1.0.json 참조 | tokens.v0.1.0.json 참조 |

대비 게이트: `text` on `bg`, `textMuted` on `bg`, `accentForeground` on `accent` 조합은 WCAG AA(본문 4.5:1, 큰 글자 3:1)를 만족해야 하며, 템플릿이 accent를 교체할 때도 같은 검사를 다시 돌린다 (WORKFLOW 3단계).

## 타이포그래피

폰트 스택은 한국어 우선 + PPT 환경 실존 폴백으로 짰다.

| 용도 | 스택 | PPTX face (파생) |
|---|---|---|
| sans (기본) | Pretendard → Noto Sans KR → Apple SD Gothic Neo → Malgun Gothic | `Pretendard` (미설치 시 폴백; 제출 안전값 Malgun Gothic) |
| serif (학술 제목) | Noto Serif KR → Nanum Myeongjo → AppleMyungjo → Batang | `Noto Serif KR` (폴백 Batang) |
| mono (코드·수치) | JetBrains Mono → D2Coding → Consolas → Courier New | `Consolas` (Office 기본 탑재라 export 안전) |

크기 스케일 (캔버스 1280px 기준 px / 파생 pt = px×0.75):

| 토큰 | px | pt | 행간 | 용도 |
|---|---|---|---|---|
| display | 68 | 51 | 1.08 | 표지 제목 |
| title | 44 | 33 | 1.15 | 섹션 제목·강조 표지 |
| h2 | 32 | 24 | 1.25 | 슬라이드 제목 |
| h3 | 24 | 18 | 1.35 | 소제목·카드 제목 |
| body | 20 | 15 | 1.55 | 본문 |
| body-sm | 17 | 12.75 | 1.55 | 보조 본문·표 셀 |
| caption | 14 | 10.5 | 1.45 | 출처·주석 |
| kicker | 13 | 9.75 | 1.3 | 제목 위 라벨 (자간 0.14, 굵게) |
| stat | 56 | 42 | 1.05 | 큰 수치 |

금지: 본문 14pt 미만, 한 슬라이드에 폰트 패밀리 2종 초과, 자간 음수값을 본문에 적용.

## 레이아웃 그리드

- 캔버스 1280×720 (16:9) = 13.333in × 7.5in.
- 좌우 여백 64px, 상단 56px, 하단 48px. 콘텐츠 폭 1152px(=12in).
- 12열, 거터 24px, 열 너비 74.67px. 간격 스케일은 8px 베이스 (`--slide-space-1..24` = 4/8/12/16/24/32/48/64/96px).
- 푸터(과목명·페이지번호) 기준선 y=672px.
- 모든 템플릿 좌표는 이 그리드의 px로 기술하고, PPTX 파생은 in = px/96 로 환산한다.

## 반경·그림자·이미지

- 반경: none 0 / sm 6 / md 10 / lg 16 / xl 24 / pill 999 (px). 템플릿마다 기본 반경 1개를 정해 전 슬라이드에 통일한다 (카드형=lg, 미니멀=sm 같은 식).
- 그림자: `sm`·`md`까지만 공통 부분집합. PPTX에서는 외곽 그림자 프리셋 근사, Slides에서는 그림자를 버리고 `border`로 대체한다. `lg`는 HTML 전용 확장 — 템플릿 기본값 금지.
- 이미지: fit은 cover(기본)/contain만. 사진 위 텍스트는 단색 스크림(`rgba(13,16,23,0.44)`)만 허용하고, 그라데이션 스크림은 export 시 단색으로 강등된다. 원본 해상도는 표시 너비의 1.5배 이상 요구.

## 모션 토큰 (HTML 전용 확장)

- duration 단계: instant 90 / fast 160 / base 240 / slow 400 / slower 640 (ms).
- easing: standard `cubic-bezier(0.2,0,0,1)`, emphasized `cubic-bezier(0.05,0.7,0.1,1)`, enter `cubic-bezier(0,0,0.2,1)`, exit `cubic-bezier(0.4,0,1,1)`.
- 패턴 이름: `fade`, `fade-up`(기본 등장), `stagger-list`(60ms 간격), `count-up`(수치), `chart-grow`(차트), `ken-burns`(사진), `parallax-lite`(표지), `scene-orbit`(3D).
- 슬라이드 전환: `fade`(기본) / `push` / `none`(학술 기본).
- **강등 규칙**: Slides·PPTX export에서 모션은 전부 "최종 정지 프레임"이 된다. 모션이 있어야만 의미가 통하는 슬라이드는 템플릿 스펙 단계에서 금지한다 (WORKFLOW 2단계 게이트).

## 타깃별 파생 요약

| 항목 | HTML (기준) | Google Slides | PPTX export |
|---|---|---|---|
| 색 | CSS 변수 hex | hex 그대로 | hex (# 제거) |
| 크기 | px | pt (파생값) | pt (파생값) |
| 위치 | px 절대좌표 | pt 절대좌표로 환산 | in 절대좌표로 환산 |
| 폰트 | 스택 폴백 | Google Fonts 근사치로 치환될 수 있음 | face 기록 + 수신자 환경 폴백 |
| 그림자 | 토큰 그대로 | 제거 → border 대체 | 프리셋 근사 |
| 모션·3D | 토큰·씬 그대로 | 포스터 프레임 이미지 | 포스터 프레임 이미지 |
