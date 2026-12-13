# SK03 디자인 워크플로우 시스템

SK03 덱의 제작 절차다. 토큰 규범은 [`DESIGN.md`](DESIGN.md), 템플릿은 [`TEMPLATES.md`](TEMPLATES.md)를 따른다. [`TOKENS.md`](TOKENS.md) and [`tokens.v0.1.0.json`](tokens.v0.1.0.json) reproduce v0.1 outputs only. [`tokens.json`](tokens.json) is generated from DESIGN.md (SK03.4); it is a derivative, not a norm, and its compile is not evidence of a rendered or exported pass.

## 출력 전략 (소유자 지시 2026-11-30 00:26·00:27 KST)

- **주 제작 캔버스 = HTML 슬라이드.** 웹앱/Workers와 같은 스택, 토큰은 CSS 역할 변수로 적용한다. 실제 브라우저에서 열린 HTML의 스크린샷과 DOM 읽기 결과가 제작 기준이며, HTML 문자열 생성만으로 시각 검증을 통과하지 않는다.
- **Google Slides = 협업/공유 타깃.** Slides API로 생성한다 (GW01 Google 연결 재사용). 공동 편집·댓글·공유가 필요할 때만 변환한다.
- **PPTX = export 어댑터.** 교수 제출 등 .pptx가 요구될 때만, 같은 템플릿 스펙에서 PptxGenJS로 뽑는다. 제작 포맷이 아니다.
- 중간 표현은 **DeckSpec** (포맷 중립 JSON): 슬라이드 배열·슬롯·템플릿 개정 및 원자료 개정, DESIGN 계약 버전·내용 해시, 폰트 프로파일, 오버라이드 이력을 고정한다. 세 렌더러(HTML/Slides/PPTX)와 Figma 경로는 전부 DeckSpec에서 출발한다.
- **공통 부분집합 원칙**: 템플릿은 세 타깃 공통으로 안전한 표현만 기본값으로 쓴다 (TEMPLATES.md 공통 제약). 모션·3D는 HTML 전용 확장(Progressive Enhancement)이며 export에서는 포스터 프레임으로 자동 강등된다.

## 단계 개요

| 단계 | 이름 | 산출물 | 게이트 |
|---|---|---|---|
| 0 | 브리프·의도 잠금 | Brief (목적·청중·자료·분량) | 의도 확인 없이 진행 금지 |
| 0.5 | Figma 와이어프레임 (선택) | DeckSpec 초안 | 변수·구조 정합 검사 |
| 1 | 콘텐츠 아웃라인 | DeckSpec v1 (텍스트만) | INORI 장면 게이트 |
| 2 | 템플릿 선택 | 템플릿 id + 사유 | 모션 의존 슬라이드 금지 |
| 3 | 토큰 적용 | 테마 바인딩 + 오버라이드안 | 대비·폰트 검사 |
| 4 | HTML 렌더 | HTML 덱 + 포스터 자산 | 빌드 성공 + 포스터 전 슬롯 생성 |
| 5 | 시각 검증 루프 | 스크린샷 + 비평 리포트 | 체크리스트 전항목 (최대 2회 수정 루프) |
| 6 | 타깃 변환 (요청 시) | Slides 링크 / PPTX 파일 / Figma 파일 | 변환 손실 리포트 첨부 |
| 7 | 납품 + 편집 디렉션 루프 | 최종본 + override 로그 | 디렉션은 전부 로그에 남아야 재현 가능 |

---

### 0단계 — 브리프·의도 잠금

- 입력: 원자료 (SK04 요약·스터디 페이지·논문·사용자 메모), 발표 목적, 청중, 제한 시간, 제출 형식 요구 (.pptx 제출 공지가 있으면 6단계 export를 처음부터 예고한다).
- Open Design의 원칙 "discovery before pixels"(nexu-io/open-design README·소개에서 확인한 작업 순서: brief → 방향 잠금 → 아티팩트 생성 → 비평 → 다듬기)을 따라, 브리프가 잠기기 전에는 렌더를 시작하지 않는다.
- INORI의 진의 보존 원칙: 원자료의 표현·수치를 임의로 바꾸지 않는다. 슬라이드 문구로 압축할 때 의미가 달라지는 지점은 Brief에 "압축 주의"로 표시한다.

### 0.5단계 — Figma 와이어프레임 경로 (선택)

사용자가 Figma에서 먼저 구조를 잡고 싶어 하면 이 경로를 쓴다. Figma 커넥터(`/opt/hatch/connectors/figma/CONNECTOR.md`, 공식 MCP) 기준으로 가능한 것만 설계한다.

- **읽기 (가능)**: `get_design_context`(노드 구조·레이아웃), `get_variable_defs`(Figma 변수 = 색·간격 값), `get_metadata`, `get_screenshot`, `search_design_system`/`get_libraries`(컴포넌트·스타일), `get_motion_context`(애니메이션 정보).
- **변환 규칙**: Figma 프레임(1280×720) 1개 = 슬라이드 1장. 프레임 이름 접두사(`cover/`, `content/` 등)를 슬라이드 타입으로 해석하고, 프레임 안 요소의 절대좌표를 DeckSpec 슬롯 좌표로 가져온다. Figma 변수는 이름이 토큰과 일치하면 바인딩하고, 일치하지 않는 값은 3단계 오버라이드 후보로 넘긴다 (임의로 토큰을 만들지 않는다).
- **한계 (안 되는 것)**: Figma의 오토레이아웃·제약조건은 DeckSpec의 절대좌표 모델로 무손실 변환되지 않는다 — 가져온 스펙은 "좌표 초안"이며 2단계에서 템플릿 슬롯에 스냅하는 정리를 거친다. Figma 프로토타입의 인터랙션은 모션 패턴 이름으로만 근사 매핑한다.

### 1단계 — 콘텐츠 아웃라인 (DeckSpec v1)

- 슬라이드당 주장 1개. 제목은 결론형으로 쓴다 ("실험 방법"이 아니라 "방법 X가 정확도를 12% 올렸다").
- 분량 게이트: 발표 시간 1분 ≈ 슬라이드 1장을 기본으로, 초과 시 섹션을 합치거나 부록으로 뺀다.
- **INORI 장면 게이트**: INORI 등급 사다리(S=여러 장면을 보여주는 다차원 프리즘, A=한 장면을 보여주는 퍼즐, C=무엇인지 알아볼 수 있는 조각, F=퍼즐 한 조각 — 정본은 LMS-BOT `docs/design/INORI_GRADE_SOURCE.md`, 원출처 hallaon-ocg 코드)를 덱 품질 루브릭으로 전용한다.
  - 슬라이드 단위: 제목+본문+시각 요소가 하나의 장면으로 닫히면 A, 요소 나열에 그치면 C 이하로 보고 다시 쓴다.
  - 덱 단위: 표지(상황)—본론(전개)—데이터(근거)—마무리(귀결)의 장면이 이어져야 S를 노릴 수 있다. 근거 없는 주장은 INORI 구성 규칙 R4의 전용으로 "검증 불가한 주장은 캡(cap)을 건다" — 출처 슬롯이 없는 수치는 슬라이드에 올리지 않는다.
- 이 단계 산출물은 텍스트뿐인 DeckSpec이다. 디자인 판단은 아직 하지 않는다.

### 2단계 — 템플릿 선택

- TEMPLATES.md의 선택 매트릭스로 1순위를 정하고, 사유를 DeckSpec 메타에 기록한다 (나중에 "왜 이 템플릿인가"를 재현하기 위해).
- 결정 질문 순서: ① 제출 형식이 정해져 있나 (학술·제출 → academic/minimal) ② 사진이 주인공인가 (photo-cover) ③ 데이터가 주인공인가 (data-focus) ④ 인상이 목적인가 (bold-title/dark-keynote) ⑤ 그 외 기본값 minimal-report, 친근한 톤이면 card-grid.
- **게이트**: 모션이나 3D가 없으면 의미가 통하지 않는 슬라이드 구성이면 이 단계에서 반려한다. 모션·3D는 장식과 강조까지만 허용하고, 정보는 정지 상태에서도 완결돼야 한다.

### 3단계 — 토큰 적용

- 템플릿의 `bind`를 DeckSpec에 적용한다 (테마, accent 교체, 폰트, 반경, 전환).
- 검사: ① 텍스트/배경 조합 대비 WCAG AA (본문 4.5:1, 큰 글자 3:1) — accent를 교체한 템플릿은 재검사 필수. ② 폰트 폴백 체인 확인 (제출용이면 Malgun Gothic 폴백에서도 줄바꿈이 깨지지 않는지 제목 길이 점검). ③ 사용자 지정 색·폰트가 있으면 토큰 교체가 아니라 **오버라이드**로 기록한다 (7단계 방식과 동일).
- 게이트: 대비 미달 조합이 있으면 accentStrong 쪽으로 자동 이동하거나, 사용자에게 알리고 진행한다 (조용히 통과 금지).

### 4단계 — HTML 렌더 (기준 표면)

- DeckSpec → 슬라이드별 1280×720 섹션. 토큰은 CSS 변수로 주입하고, 차트는 인라인 SVG로 그린다 (데이터·종류·팔레트는 스펙 그대로).
- **3D 슬롯 규칙**:
  - 슬롯 종류: `hero-3d`(표지 배경), `data-3d`(3D 데이터 시각화), `object-3d`(제품·공간 뷰). 전부 `poster` 필수.
  - 로딩: 포스터를 먼저 배경으로 깔고(레이아웃 이동 방지), Three.js는 해당 슬라이드가 뷰포트에 근접할 때 lazy-load한다. 씬 준비 완료 전에는 포스터가 최종 화면이어도 무방하게 설계한다.
  - 성능 예산: 3D 포함 슬라이드의 추가 JS는 Three.js 코어 포함 200KB gz 이내 (빌드 구성에 따라 120–190KB gz — 실측 비교표 근거는 아래 라이브러리 절), 텍스처 2048px 이하, DPR 상한 2 (모바일 1.5). 저사양 폴백 사다리: DPR 하향 → 그림자/후처리 끄기 → 포스터 고정. `prefers-reduced-motion`이면 처음부터 포스터 + 모션 없음.
  - 캔버스 크기: hero-3d는 전폭 1280×720이되 텍스트 안전지대를 스펙에 명시하고 그 안에 고대비 씬 요소를 두지 않는다. data-3d는 슬라이드 면적의 60%를 넘지 않는다. object-3d는 슬롯 박스를 그대로 쓴다.
  - 포스터 생성: 빌드 시점에 헤드리스 렌더로 대표 프레임 1장을 뽑아 슬롯 자산으로 저장한다. 포스터 구도 = 모션 최종 프레임 = export 대체 이미지, 셋이 같아야 한다.
- **모션 규칙**: 패턴과 레시피는 DESIGN.md가 허용하고 현재 프로파일이 해석할 수 있는 것만 쓴다. v0.1 JSON의 이름을 새 계약으로 승계하지 않는다. 기본은 CSS transition/animation으로 구현하고, 타임라인 합성이 필요한 복합 시퀀스만 GSAP를 쓴다. 정적 상태와 reduced-motion에서도 핵심 뜻이 남아야 한다. 실제 포스터 자산이 없으면 변환 통과로 기록하지 않는다.

### 5단계 — 시각 검증 루프 (품질 게이트)

기준 표면은 HTML 스크린샷이다. Workers 안에서는 스크린샷을 찍을 수 없으므로, 렌더·촬영은 브라우저를 돌릴 수 있는 실행 레인(컨테이너/브라우저 서비스)에서 수행하고 결과 이미지만 파이프라인으로 돌려받는다.

체크리스트 (전항목 통과해야 6단계로 간다): 소스 사실, 열린 HTML, 요청된 변환 산출물의 검증 결과는 따로 기록한다. 토큰 구조 검사 결과로 시각 검증을 대체하지 않는다.
1. 텍스트 넘침·잘림 없음 (슬롯 경계 기준 자동 측정 + 육안).
2. 그리드 정렬: 요소 좌표가 8px 스케일과 열에 스냅돼 있는가.
3. 대비: 3단계 검사를 스크린샷 픽셀로 재확인 (특히 사진 위 텍스트, 스크림 영역).
4. 이미지: 비율 왜곡 없음, 해상도 하한 충족, focal point가 export 크롭에서도 유지되는 위치인가.
5. 차트: 축·범례가 토큰 폰트/팔레트로 렌더됐는가, 수치가 원자료와 일치하는가.
6. **3D/모션 폴백: 3D 씬은 포스터 프레임이 생성돼 있고, JS·WebGL을 끈 상태에서도 포스터 정적 이미지로 대체돼 정보 손실이 없는지 검증한다.** 모션도 최종 프레임에서 같은 검사를 한다.
7. 장면 게이트 재평가: 슬라이드별 A 이상, 덱 전체의 장면 연결 (1단계 루브릭).
8. 비평 패스: Open Design의 비평 루프를 본떠, 생성과 분리된 비평 패스가 스크린샷을 보고 "위계·여백·일관성·가독성·독창성" 축으로 지적을 남긴다 (slides_maker의 "independent critic review before delivery" 패턴과 같은 자리). 지적은 7단계와 같은 오버라이드/수정 지시로 변환해 반영한다.

수정 루프는 최대 2회. 2회를 넘기면 템플릿을 바꾸거나(2단계로 회귀) 사용자에게 스크린샷과 함께 판단을 넘긴다.

### 6단계 — 타깃 변환 (요청 시에만)

**Google Slides** (협업/공유):
- Slides API `batchUpdate`로 DeckSpec을 절대배치 요소로 변환 (좌표 pt 환산). GW01 연결·토큰 리스를 재사용한다.
- 잃는 것: 모션·3D (포스터 대체), CSS급 자간·행간 미세 조정, 웹폰트 (Google Fonts 근사로 치환), 그림자 (제거→border).
- 얻는 것: 공동 편집, 댓글, 공유 링크, 발표자 노트 직접 편집, Google 드라이브 안에서 버전 관리.
- 변환 후 Slides 쪽 스크린샷으로 5단계 체크리스트 중 1·3·4를 다시 돌린다 (줄바꿈이 달라지는 경우가 가장 흔하다).

**PPTX export** (제출):
- PptxGenJS `defineSlideMaster`로 템플릿 레이아웃을 마스터 등록 후 생성. SK03 설문 §3에서 확인했듯 공식 README가 Cloudflare Workers 실행을 명시한 유일한 편집 가능 .pptx 경로다.
- 잃는 것: 그라데이션 (템플릿 기본값에 없음), 블러 그림자 (프리셋 근사), 폰트 자간 미세 조정, 모션·3D (포스터 대체), opacity 텍스트 (근사 알파/혼합색).
- 얻는 것: 제출 가능한 파일, 오프라인 발표, PowerPoint 직접 편집.
- export 파일에는 변환 손실 리포트를 함께 남긴다 (어떤 슬롯이 무엇으로 강등됐는지 목록).

**Figma 파일로 내보내기** (사용자가 Figma에서 직접 만지고 싶을 때):
- 가능한 경로: 커넥터의 쓰기 도구로 새 Figma 파일을 만들고, 슬라이드를 1280×720 프레임으로, 슬롯을 노드로 생성한다. 색·간격은 Figma 변수로 등록해 토큰과 이름을 맞춘다 (`get_variable_defs`로 기존 파일 변수를 읽어 정합 확인). 쓰기 작업은 건마다 사용자 승인이 필요하고, 플랜·시트별 MCP 사용량 한도가 있다 (커넥터 문서의 Limits).
- 한계: 노드 단위 생성이라 HTML 렌더와 픽셀 단위 일치는 보장하지 않는다 — "편집 가능한 근사본"이다. 차트는 이미지로 들어가고, 모션 정보는 `get_motion_context`로 읽을 수 있는 형태의 프로토타입 애니메이션으로 옮기지 않는다 (정지 프레임 기준).
- 그래서 Figma 내보내기의 용도는 "사용자가 손으로 다듬는 출발점"이며, 정본은 계속 DeckSpec + HTML이다. Figma에서 사용자가 고친 뒤 되가져오려면 0.5단계 읽기 경로로 다시 읽어 차분을 오버라이드로 기록한다.

### 7단계 — 납품 + 편집 디렉션 루프

- 납품물: HTML 덱 (기본), 요청된 타깃 산출물, DeckSpec + override 로그 (재현 소스), 5단계 비평 리포트.
- **편집 디렉션**: 사용자가 자연어로 수정을 지시하면 ("표지를 더 미니멀하게", "이 차트 강조해줘", "전체적으로 차분하게") 다음 절차로 처리한다.
  1. 디렉션을 해석해 **토큰 오버라이드** 또는 **슬롯 변경**으로 번역한다. 예: "표지를 더 미니멀하게" → cover의 subtitle 슬롯 제거 + title 크기 display→title + accent 사용처를 kicker만으로 축소. "이 차트 강조" → 해당 chart 슬롯 확대(열 재배치) + 강조 계열을 chart-1로 단일화 + takeaway를 accentStrong으로. "차분하게" → accent 채도를 낮춘 오버라이드 값 제안 + 모션 기본값을 fade로.
  2. 번역 결과가 모호하면 임의로 정하지 않고 후보 2개를 제시한다 (디렉션 해석의 재현성 때문).
  3. 적용 내역은 DeckSpec의 `overrides[]`에 {시각, 원문 디렉션, 번역된 변경, 적용 범위}로 append한다. 덱 편집은 override에만 남긴다. DESIGN.md나 파생 tokens.json을 덱 수정의 부작용으로 변경하지 않는다.
  4. 재렌더 후 5단계 체크리스트의 해당 항목만 재검증한다 (전체 루프를 다시 돌리지 않는다). 스크린샷 전후 비교를 사용자에게 보여준다.
  5. 사용자가 Figma/Slides에서 직접 고친 경우: 되읽기(0.5단계/Slides 조회)로 차분을 뽑아 같은 override 로그에 "외부 편집"으로 기록한다. 기록되지 않은 외부 편집은 다음 재생성 때 사라질 수 있음을 납품 시 알린다.
- 이 구조는 Open Design의 작업 방식(같은 프로젝트 안에서 지시→재생성→비평을 반복하고, 디자인 시스템 파일 자체가 사람이 읽고 고칠 수 있는 계약 문서인 형태 — nexu-io/open-design에서 확인)을 SK03의 DeckSpec + 토큰 체계로 옮긴 것이다. DeckSpec과 해당 DESIGN 계약·템플릿·폰트 리비전을 함께 고정해야 재현을 시도할 수 있다. 프로파일 컴파일, 실제 폰트 로드 및 타깃별 재현은 각 표면에서 읽기 결과로 검증하기 전까지 미확인으로 둔다.

---

## 라이브러리 채택안 (모션·3D)

번들 크기는 jsDelivr 실측 비교 자료(selfishprimate/plain 애니메이션 라이브러리 글로서리, ridelink0/ultimate-frontend-skills 실측표 — 검색으로 확인)의 gz 기준이다. Workers 서빙 관점: 전부 정적 자산으로 R2/Assets에 올려 슬라이드 단위로 lazy-load하며, Worker 코드 번들에는 포함하지 않는다.

| 라이브러리 | 크기 (gz) | 채택 | 근거 |
|---|---|---|---|
| CSS transition/animation | 0KB | **기본 채택** | fade, fade-up, ken-burns 등 단순 패턴은 전부 커버. 비용 0, 실패 모드 없음 |
| GSAP (core) | ~28KB | **조건부 채택** | stagger·count-up·chart-grow 같은 타임라인 합성만. 2025년부터 전 플러그인 무료(상업 포함). ScrollTrigger는 슬라이드에 불필요해 제외 |
| Three.js | ~120–190KB (빌드 구성 의존) | **3D 기본 채택** | WebGL 씬의 사실상 표준. ESM + importmap으로 minified core 구성을 쓰고, 3D 슬롯이 있는 덱에서만 로드. 예산 상한은 4단계 규칙 참조 |
| Lottie (lottie-web) | ~77KB | **제한 채택** | 아이콘급 마이크로 애니메이션 전용. 플레이어 비용이 커서 슬라이드 전폭 배경·장식 용도는 금지. dotLottie(~50KB) 우선 검토 |
| anime.js 등 기타 | ~10–40KB | 미채택 | GSAP와 역할이 겹치고, 둘을 섞으면 모션 문법이 갈라진다. 하나로 통일 |

## INORI DS 조사 결과 (솔직한 기록)

"이노리의 DS"로 부를 수 있는 **시각 디자인 시스템(색·폰트·컴포넌트 토큰)은 찾지 못했다.** 찾은 곳:

- 로컬 `~/workspace/workroom-standup01/inori-tree/` — INORI 연구 시스템의 컴포넌트/설계 문서 트리. "디자인 토큰·디자인 시스템" grep 결과 해당 없음 (연구 방법론 문서들이다).
- 로컬 메모리 `~/memory/topics/research.md` — INORI × Socratic/ERDA 연구 체계 기록. 시각 DS 언급 없음.
- GitHub API로 `tamnagenius123-web/hallaon-ocg` 조회 — 비공개 레포라 미인증 접근 404. 로컬 체크아웃도 워크스페이스에 없다 (maxdepth 탐색으로 확인).
- 확보한 유일한 정본: LMS-BOT 레포에 filing된 `docs/design/INORI_GRADE_SOURCE.md` (hallaon-ocg의 `.claude/plugins/kimi-implementer/kimi_impl/skill_grade_map.py`·`core_skill_grade.py`에서 전사된 것). 이것은 시각 DS가 아니라 **스킬 등급 체계**다.

그래서 이 워크플로우가 INORI에서 실제로 가져온 것은 등급 체계의 미학·규칙뿐이며, 지어낸 토큰은 없다:

1. **등급 사다리의 장면 은유** (의장 판정으로 확정된 정의): S=여러 장면을 보여주는 다차원 프리즘, A=한 장면을 보여주는 퍼즐, C=무엇인지 알아볼 수 있는 조각, F=퍼즐 한 조각 → 1단계·5단계의 "장면 게이트" 루브릭으로 전용. B·D의 정의는 원전에서도 잠정(seat interpolation)이라 루브릭에 쓰지 않았다.
2. **구성 규칙 R4** (검증에 닿지 않는 active는 C로 캡) → "출처 없는 수치는 슬라이드에 올리지 않는다"는 근거 게이트로 전용.
3. **구성 규칙 R7** (선언된 등급은 측정된 증거로 계산한 등급을 넘을 수 없다, fail-closed) → 5단계에서 "비평 패스의 측정 결과보다 좋게 자기 평가하지 않는다"는 검증 태도로 전용.
4. **진의 보존** (사용자의 연구 체계 전반 원칙) → 0단계의 원자료 표현·수치 불변 규칙.

시각 토큰의 실제 출처는 INORI가 아니라 shadcn/ui 테밍 규약과 DESIGN.md 포맷(awesome-design-md)이며, 이 문서와 TOKENS.md에 그렇게 명시했다. 소유자가 hallaon-ocg 안의 특정 DS 파일을 가리키는 것이면, 파일 경로를 알려주면 그 기준으로 토큰을 다시 맞춘다.

## 참고 출처

- INORI 등급 정본: LMS-BOT `docs/design/INORI_GRADE_SOURCE.md` (원출처 tamnagenius123-web/hallaon-ocg, 비공개 — 직접 열람 불가, filing본으로 확인).
- 토큰 규약: shadcn/ui Theming 문서 (https://ui.shadcn.com/docs/theming) — 의미 토큰 쌍, CSS 변수, radius 파생 스케일.
- DESIGN.md 포맷: VoltAgent/awesome-design-md (로컬 사본 `~/workspace/awesome-design-md` 및 GitHub) — 9섹션 구성, "token·rule·rationale을 같은 파일에" 원칙.
- Open Design: nexu-io/open-design (GitHub README, open-design.ai) — brief→방향 잠금→생성→비평→다듬기 루프, DESIGN.md를 휴대 가능한 디자인 계약으로 쓰는 방식, MCP/스킬로 외부 에이전트·도구를 연결하는 구조, 덱을 아티팩트 타입으로 포함하고 HTML/PDF/PPTX로 내보내는 점.
- PPT 스킬 패턴: anthropics/skills pptx (PptxGenJS 생성 + 시각 QA), MiniMax pptx-generator (스타일 레시피 4종 + 페이지 타입 5종), addsumtech/slides_maker (템플릿 30종 × 팔레트 2 × 페이지 타입 7종, 납품 전 독립 비평 리뷰, LibreOffice 렌더 프리뷰) — skillselion/powerpoint.md/open-design.ai 가이드와 각 레포 README에서 확인.
- PptxGenJS: SK03 설문(`~/workspace/lms-agent-service/skill-survey/STUDENT_SKILL_LISTUP.md` §3) — MIT, 공식 README가 Cloudflare Workers를 명시, `defineSlideMaster` 기반.
- Figma: `/opt/hatch/connectors/figma/CONNECTOR.md` — 공식 MCP, 읽기(get_design_context·get_variable_defs·get_screenshot 등)/쓰기(파일 생성·편집, 건별 승인), 플랜별 사용량 한도.
- 번들 크기: selfishprimate/plain glossary, ridelink0/ultimate-frontend-skills 실측표, Shuvam-Banerji-Seal/SAC_Website 비교 문서 (jsDelivr 실측).
- Pinterest: 직접 핀 열람은 제한적 — 보드/아이디어 페이지의 제목·설명 텍스트에서 반복 패턴만 수집 (TEMPLATES.md 말미에 기록).
