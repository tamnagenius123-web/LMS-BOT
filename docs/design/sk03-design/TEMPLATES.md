# SK03 템플릿 카탈로그

- Token authority: [`DESIGN.md`](DESIGN.md); [`tokens.json`](tokens.json) is generated from it (SK03.4), and the v0.1 values these templates were drafted on are in [`tokens.v0.1.0.json`](tokens.v0.1.0.json) / [`TOKENS.md`](TOKENS.md). 좌표는 전부 1280×720px 그리드 기준 (여백 좌우 64, 상 56, 하 48, 콘텐츠 폭 1152).
- 스펙은 **포맷 중립**이다: 레이아웃·슬롯·토큰 참조만 정의하고, 타깃별 렌더링 차이는 각 템플릿 끝의 `export` 절과 이 문서의 공통 제약에 적는다.
- 슬라이드 타입 7종 (cover / section / content / two-column / image / data / closing)은 addsumtech/slides_maker의 템플릿 라이브러리 페이지 타입 구성(cover, section, image with text, points, quote, data, closing — GitHub README에서 확인)과 SK03 설문(§3)의 마스터 세트 요구를 합친 것이다.

## 공통 부분집합 원칙 (전 템플릿 강제)

세 타깃(HTML 기준 표면 / Google Slides / PPTX export) 모두에서 깨지지 않는 표현만 템플릿 기본값으로 쓴다.

**허용**: 단색 면, rect·roundRect·oval·line 도형, 텍스트(토큰 폰트 스택), 이미지 cover/contain, 표, 네이티브 차트(막대·선·원 — 스펙은 데이터+종류만 정의하고 렌더는 타깃이 맡는다: HTML=인라인 SVG, PPTX=네이티브 차트, Slides=차트 이미지 또는 Sheets 연결 차트), shadow sm/md.

**금지 (템플릿 기본값)**: 그라데이션, 블렌드 모드, 클리핑 마스크 장식, SVG 필터, 임의 각도 회전, 텍스트 아웃라인·문자 그림자, fit=fill 이미지.

**HTML 전용 확장으로만 허용** (사용 시 템플릿 스펙에 export 대체재 명시 의무): 그라데이션, shadow-lg, 모션 패턴, 3D 슬롯, backdrop-filter.

**모션·3D 강등 규칙**: 모든 모션/3D 슬롯은 `poster`(대표 정지 프레임 이미지)를 필수로 가진다. Slides/PPTX export와 HTML 로딩 실패 시 포스터로 대체된다. 모션 최종 프레임 = 포스터와 같은 구도여야 한다.

## 템플릿 선택 매트릭스

| 상황 | 1순위 | 2순위 |
|---|---|---|
| 수업 과제·리포트 발표 (기본값) | minimal-report | card-grid |
| 공모전·해커톤·강한 인상 | bold-title | dark-keynote |
| 데이터·실험 결과 중심 | data-focus | minimal-report |
| 사진 자료가 풍부한 주제 (여행·작품·현장) | photo-cover | bold-title |
| 논문 발표·졸업논문·학회 | academic | minimal-report |
| 팀 프로젝트·학교 발표 (친근한 톤) | card-grid | minimal-report |
| 제품·포트폴리오·데모 데이 | dark-keynote | bold-title |

---

## 1. minimal-report — 미니멀 리포트

**언제**: 기본값. 과제·리포트·스터디 발표 등 "내용이 주인공"인 경우. Pinterest 보드에서 반복 확인된 패턴(미니멀 슬라이드, 얇은 룰, 작은 라벨, 넓은 여백 — "Minimalist Slide Design / Presentation Layout Ideas" 계열 핀 다수)을 코드화했다.
**성격**: 여백 최대, 장식 최소. 반경 sm, 그림자 없음이 기본.

```yaml
template: minimal-report
bind:
  theme: paper
  accent: default        # #2456D6 계열 그대로
  font: sans
  radius: sm             # 6px
  shadow: none
  transition: fade
  motionDefault: fade-up
slides:
  cover:
    - { slot: kicker,  x: 64,  y: 150, w: 700, h: 20,  type: text, style: kicker, color: accent }
    - { slot: title,   x: 64,  y: 186, w: 900, h: 170, type: text, style: display, color: text }
    - { slot: rule,    x: 64,  y: 372, w: 72,  h: 3,   type: shape, fill: accent }
    - { slot: subtitle,x: 64,  y: 396, w: 760, h: 64,  type: text, style: h3, color: textMuted }
    - { slot: meta,    x: 64,  y: 620, w: 900, h: 24,  type: text, style: caption, color: textFaint, note: "과목 · 발표자 · 날짜" }
  section:
    - { slot: index,   x: 64,  y: 250, w: 200, h: 90,  type: text, style: display, color: accentSoft, note: "01 같은 섹션 번호 (accentSoft로 옅게)" }
    - { slot: title,   x: 64,  y: 330, w: 1000, h: 60, type: text, style: title, color: text }
    - { slot: desc,    x: 64,  y: 404, w: 800, h: 32,  type: text, style: body, color: textMuted }
  content:
    - { slot: kicker,  x: 64,  y: 56,  w: 600, h: 20,  type: text, style: kicker, color: accent }
    - { slot: title,   x: 64,  y: 84,  w: 1152, h: 48, type: text, style: h2, color: text }
    - { slot: rule,    x: 64,  y: 148, w: 1152, h: 1,  type: shape, fill: border }
    - { slot: bullets, x: 64,  y: 176, w: 1152, h: 440, type: bullets, style: body, color: text, maxItems: 6 }
    - { slot: footer,  x: 64,  y: 672, w: 1152, h: 20, type: footer }
  two-column:
    - { slot: title,   x: 64,  y: 84,  w: 1152, h: 48, type: text, style: h2, color: text }
    - { slot: left,    x: 64,  y: 176, w: 672, h: 440, type: bullets, style: body, note: "7열" }
    - { slot: right,   x: 760, y: 176, w: 456, h: 440, type: bullets, style: body, note: "5열, surfaceRaised 패널 + padding 24" }
  image:
    - { slot: title,   x: 64,  y: 84,  w: 1152, h: 48, type: text, style: h2, color: text }
    - { slot: body,    x: 64,  y: 176, w: 552, h: 440, type: bullets, style: body }
    - { slot: image,   x: 640, y: 176, w: 576, h: 440, type: image, fit: cover, radius: sm }
    - { slot: caption, x: 640, y: 624, w: 576, h: 20, type: text, style: caption, color: textFaint }
  data:
    - { slot: title,   x: 64,  y: 84,  w: 1152, h: 48, type: text, style: h2, color: text }
    - { slot: chart,   x: 64,  y: 176, w: 760, h: 440, type: chart, palette: chart, motion: chart-grow }
    - { slot: takeaway,x: 848, y: 176, w: 368, h: 440, type: text, style: h3, color: text, note: "차트 해석 1~2문장 + 핵심 수치 stat 1개" }
  closing:
    - { slot: title,   x: 64,  y: 280, w: 1000, h: 60, type: text, style: title, color: text, note: "감사합니다 / Q&A" }
    - { slot: sources, x: 64,  y: 380, w: 1000, h: 160, type: text, style: caption, color: textMuted, note: "출처 목록" }
export:
  motion: "전부 최종 프레임으로 강등 (fade-up/chart-grow는 정지 상태가 기본 렌더와 동일해 손실 없음)"
  shadow: "사용 안 함"
  loss: "사실상 없음 — 공통 부분집합만으로 구성한 기준 템플릿"
```

---

## 2. bold-title — 볼드 타이틀

**언제**: 공모전·발표 대회·피치. 첫 3초에 주제를 박아야 할 때. Pinterest의 "Bold Presentation Design / Bold Powerpoint Design" 계열과 guizang-ppt-skill의 스위스 그리드 에디토리얼 패턴(오픈디자인 가이드에서 확인)을 반영했다.
**성격**: 전폭 반전 블록, 거대한 제목, 인덱스 숫자. 반경 none, 각진 그리드.

```yaml
template: bold-title
bind:
  theme: paper
  accent: "#E4572E"       # 버밀리온으로 교체, accentStrong #B23E1D, accentSoft #FDEAE2
  font: sans
  radius: none
  shadow: none
  transition: push
  motionDefault: fade-up
slides:
  cover:
    - { slot: block,   x: 0,   y: 0,   w: 1280, h: 720, type: shape, fill: surfaceInverse }
    - { slot: kicker,  x: 64,  y: 72,  w: 800, h: 20,  type: text, style: kicker, color: accent }
    - { slot: title,   x: 64,  y: 200, w: 1152, h: 220, type: text, style: display, color: textInverse, note: "2줄까지, 단어 단위 줄바꿈" }
    - { slot: subtitle,x: 64,  y: 460, w: 800, h: 40,  type: text, style: h3, color: textInverse, opacity: 0.72 }
    - { slot: meta,    x: 64,  y: 620, w: 900, h: 24,  type: text, style: caption, color: textInverse, opacity: 0.6 }
  section:
    - { slot: index,   x: 64,  y: 180, w: 300, h: 150, type: text, style: display, color: accent, note: "01" }
    - { slot: title,   x: 64,  y: 340, w: 1100, h: 70, type: text, style: title, color: text }
    - { slot: rule,    x: 64,  y: 430, w: 1152, h: 3,  type: shape, fill: text }
  content:
    - { slot: index,   x: 64,  y: 56,  w: 80,  h: 20,  type: text, style: kicker, color: accent }
    - { slot: title,   x: 64,  y: 84,  w: 1152, h: 48, type: text, style: h2, color: text }
    - { slot: bullets, x: 64,  y: 176, w: 1152, h: 440, type: bullets, style: body, maxItems: 5, note: "항목 첫 단어는 accent 볼드로 강조 가능" }
    - { slot: footer,  x: 64,  y: 672, w: 1152, h: 20, type: footer }
  two-column:
    - { slot: title,   x: 64,  y: 84,  w: 1152, h: 48, type: text, style: h2, color: text }
    - { slot: left,    x: 64,  y: 176, w: 552, h: 440, type: bullets, style: body }
    - { slot: right,   x: 664, y: 176, w: 552, h: 440, type: shape+text, fill: accentSoft, note: "우측은 틴트 패널 (padding 32)" }
  image:
    - { slot: image,   x: 0,   y: 0,   w: 640, h: 720, type: image, fit: cover, note: "좌반 전고 이미지 (분할 레이아웃)" }
    - { slot: title,   x: 704, y: 150, w: 512, h: 110, type: text, style: title, color: text }
    - { slot: body,    x: 704, y: 290, w: 512, h: 300, type: bullets, style: body }
  data:
    - { slot: title,   x: 64,  y: 84,  w: 1152, h: 48, type: text, style: h2, color: text }
    - { slot: stat,    x: 64,  y: 176, w: 1152, h: 90, type: text, style: stat, color: accent, motion: count-up, note: "핵심 수치 1개 전폭" }
    - { slot: chart,   x: 64,  y: 300, w: 1152, h: 316, type: chart, palette: chart, motion: chart-grow }
  closing:
    - { slot: block,   x: 0,   y: 0,   w: 1280, h: 720, type: shape, fill: surfaceInverse }
    - { slot: title,   x: 64,  y: 280, w: 1100, h: 70, type: text, style: title, color: textInverse }
    - { slot: meta,    x: 64,  y: 380, w: 900, h: 30,  type: text, style: body, color: textInverse, opacity: 0.72 }
export:
  motion: "count-up/chart-grow는 최종값 정지 프레임으로 강등 — 수치·차트 자체는 손실 없음"
  loss: "opacity를 쓴 텍스트(0.72/0.6)는 PPTX에서 근사 알파로, Slides에서는 근사 색상 혼합으로 대체될 수 있음"
```

---

## 3. data-focus — 데이터 중심

**언제**: 실험·설문·지표 보고. Pinterest의 "Stats Presentation Design / Modern Business Chart Design" 계열(수치 전폭 + 차트 하단) 패턴. 수치는 mono로 정렬해 자리수를 맞춘다.
**성격**: 차트와 stat이 주인공, 본문은 해석만. 반경 md.

```yaml
template: data-focus
bind:
  theme: paper
  accent: default
  font: sans            # 수치는 mono 슬롯으로 분리
  radius: md
  shadow: sm
  transition: fade
  motionDefault: fade
slides:
  cover:
    - { slot: kicker,  x: 64,  y: 170, w: 700, h: 20,  type: text, style: kicker, color: accent }
    - { slot: title,   x: 64,  y: 206, w: 1000, h: 120, type: text, style: title, color: text }
    - { slot: statRow, x: 64,  y: 420, w: 1152, h: 120, type: stat-group, count: 3, note: "표지에서 핵심 지표 3개 미리보기 (stat + caption 쌍)" }
    - { slot: meta,    x: 64,  y: 620, w: 900, h: 24,  type: text, style: caption, color: textFaint }
  section:
    - { slot: title,   x: 64,  y: 300, w: 1000, h: 60, type: text, style: title, color: text }
    - { slot: rule,    x: 64,  y: 380, w: 72,  h: 3,   type: shape, fill: accent }
  content:
    - { slot: title,   x: 64,  y: 84,  w: 1152, h: 48, type: text, style: h2, color: text }
    - { slot: statRow, x: 64,  y: 176, w: 1152, h: 150, type: stat-group, count: 3, note: "surface 카드 + shadow sm, 내부 padding 24" }
    - { slot: bullets, x: 64,  y: 358, w: 1152, h: 258, type: bullets, style: body, maxItems: 4 }
    - { slot: footer,  x: 64,  y: 672, w: 1152, h: 20, type: footer }
  two-column:
    - { slot: title,   x: 64,  y: 84,  w: 1152, h: 48, type: text, style: h2, color: text }
    - { slot: chart,   x: 64,  y: 176, w: 672, h: 440, type: chart, palette: chart, motion: chart-grow }
    - { slot: table,   x: 760, y: 176, w: 456, h: 440, type: table, style: bodySm, note: "원수치 표 (mono 숫자 열)" }
  image:
    - { slot: title,   x: 64,  y: 84,  w: 1152, h: 48, type: text, style: h2, color: text }
    - { slot: image,   x: 64,  y: 176, w: 760, h: 440, type: image, fit: cover, radius: md, note: "그래프 캡처·실험 사진" }
    - { slot: body,    x: 848, y: 176, w: 368, h: 440, type: bullets, style: bodySm }
  data:
    - { slot: title,   x: 64,  y: 84,  w: 1152, h: 48, type: text, style: h2, color: text }
    - { slot: chart,   x: 64,  y: 160, w: 1152, h: 380, type: chart, palette: chart, motion: chart-grow, note: "전폭 차트" }
    - { slot: takeaway,x: 64,  y: 564, w: 1152, h: 52, type: text, style: h3, color: accentStrong, note: "한 줄 결론 (필수)" }
  closing:
    - { slot: title,   x: 64,  y: 260, w: 1000, h: 60, type: text, style: title, color: text }
    - { slot: sources, x: 64,  y: 360, w: 1000, h: 180, type: text, style: caption, color: textMuted, note: "데이터 출처·수집 기간 명시 (필수)" }
export:
  motion: "chart-grow/count-up 강등 — 최종 차트·수치 동일"
  shadow: "sm → PPTX 프리셋 근사, Slides는 border 대체"
  loss: "차트는 타깃별 렌더러가 그리므로 축 폰트·격자선 디테일이 표면마다 다를 수 있음 (데이터·종류·팔레트는 동일 보장)"
```

---

## 4. photo-cover — 사진 중심

**언제**: 사진이 곧 자료인 주제 (현장 조사, 작품 분석, 여행·공간). Pinterest 한국 보드의 "분할 레이아웃"과 Airbnb식 사진 주도 패턴(awesome-design-md 컬렉션 설명에서 확인)을 반영.
**성격**: 전폭/반폭 사진 + 단색 스크림 위 텍스트. 반경 none(이미지), 모션 ken-burns.

```yaml
template: photo-cover
bind:
  theme: paper
  accent: default
  font: sans
  radius: none
  shadow: none
  transition: fade
  motionDefault: fade
slides:
  cover:
    - { slot: image,   x: 0,   y: 0,   w: 1280, h: 720, type: image, fit: cover, motion: ken-burns }
    - { slot: scrim,   x: 0,   y: 440, w: 1280, h: 280, type: shape, fill: "scrim token (단색 rgba)", note: "하단 밴드만 — 그라데이션 금지" }
    - { slot: kicker,  x: 64,  y: 470, w: 800, h: 20,  type: text, style: kicker, color: textInverse }
    - { slot: title,   x: 64,  y: 500, w: 1100, h: 110, type: text, style: display, color: textInverse }
    - { slot: meta,    x: 64,  y: 636, w: 900, h: 24,  type: text, style: caption, color: textInverse }
  section:
    - { slot: image,   x: 0,   y: 0,   w: 512, h: 720, type: image, fit: cover, note: "좌측 전고 사진 (분할)" }
    - { slot: index,   x: 576, y: 250, w: 200, h: 30,  type: text, style: kicker, color: accent }
    - { slot: title,   x: 576, y: 290, w: 640, h: 110, type: text, style: title, color: text }
    - { slot: desc,    x: 576, y: 420, w: 600, h: 60,  type: text, style: body, color: textMuted }
  content:
    - { slot: title,   x: 64,  y: 84,  w: 1152, h: 48, type: text, style: h2, color: text }
    - { slot: bullets, x: 64,  y: 176, w: 672, h: 440, type: bullets, style: body, maxItems: 6 }
    - { slot: image,   x: 760, y: 176, w: 456, h: 440, type: image, fit: cover }
    - { slot: footer,  x: 64,  y: 672, w: 1152, h: 20, type: footer }
  two-column:
    - { slot: title,   x: 64,  y: 84,  w: 1152, h: 48, type: text, style: h2, color: text }
    - { slot: imageL,  x: 64,  y: 176, w: 552, h: 380, type: image, fit: cover }
    - { slot: imageR,  x: 664, y: 176, w: 552, h: 380, type: image, fit: cover }
    - { slot: caption, x: 64,  y: 572, w: 1152, h: 44, type: text, style: caption, color: textMuted, note: "두 사진 비교 설명" }
  image:
    - { slot: image,   x: 0,   y: 0,   w: 1280, h: 720, type: image, fit: cover, motion: ken-burns, note: "전폭 사진 전용 장" }
    - { slot: caption, x: 64,  y: 640, w: 900, h: 24,  type: text, style: caption, color: textInverse, note: "스크림 밴드 없이 사진이 어두울 때만 허용, 밝은 사진이면 별도 하단 밴드" }
  data:
    - { slot: title,   x: 64,  y: 84,  w: 1152, h: 48, type: text, style: h2, color: text }
    - { slot: chart,   x: 64,  y: 176, w: 672, h: 440, type: chart, palette: chart, motion: chart-grow }
    - { slot: image,   x: 760, y: 176, w: 456, h: 440, type: image, fit: cover, note: "데이터의 현장 사진" }
  closing:
    - { slot: image,   x: 0,   y: 0,   w: 1280, h: 720, type: image, fit: cover }
    - { slot: scrim,   x: 0,   y: 0,   w: 1280, h: 720, type: shape, fill: "scrim token (단색 rgba)" }
    - { slot: title,   x: 64,  y: 300, w: 1100, h: 70,  type: text, style: title, color: textInverse }
    - { slot: sources, x: 64,  y: 400, w: 1000, h: 120, type: text, style: caption, color: textInverse, note: "사진 출처 포함" }
export:
  motion: "ken-burns 강등 — 시작 프레임 정지 (포스터 = 첫 프레임)"
  loss: "스크림은 단색이라 세 타깃 동일. 사진 크롭 위치(focal point)는 타깃마다 미세하게 다를 수 있어 스펙에 focal x/y를 함께 기록한다"
```

---

## 5. academic — 학술 발표

**언제**: 논문 발표, 졸업논문 디펜스, 학회. Pinterest의 thesis defense 템플릿 계열(격식 있는 표지, 목차, 참고문헌 장)에서 확인한 구조. serif 제목 + 각주 영역 + 인용 슬롯이 핵심.
**성격**: 밀도는 높되 그리드 엄수. 모션 최소(fade만), 전환 none. 반경 none.

```yaml
template: academic
bind:
  theme: paper
  accent: "#274156"       # 뮤트 네이비, accentStrong #16283A, accentSoft #E4EAF0
  font: serif-for-title  # 제목 serif, 본문 sans (패밀리 2종 한도 내)
  radius: none
  shadow: none
  transition: none
  motionDefault: fade
slides:
  cover:
    - { slot: affiliation, x: 64, y: 96,  w: 1152, h: 24, type: text, style: bodySm, color: textMuted, align: center, note: "대학 · 학과 · 학회명" }
    - { slot: title,   x: 144, y: 220, w: 992, h: 130, type: text, style: title, font: serif, color: text, align: center }
    - { slot: rule,    x: 592, y: 380, w: 96,  h: 2,   type: shape, fill: accent }
    - { slot: author,  x: 144, y: 420, w: 992, h: 30,  type: text, style: body, color: text, align: center, note: "발표자 · 지도교수" }
    - { slot: meta,    x: 144, y: 600, w: 992, h: 24,  type: text, style: caption, color: textFaint, align: center, note: "날짜 · 장소" }
  section:
    - { slot: index,   x: 64,  y: 280, w: 160, h: 60,  type: text, style: h2, font: serif, color: accent, note: "I / II 로마 숫자 허용" }
    - { slot: title,   x: 64,  y: 350, w: 1000, h: 55, type: text, style: title, font: serif, color: text }
  content:
    - { slot: title,   x: 64,  y: 72,  w: 1152, h: 44, type: text, style: h2, font: serif, color: text }
    - { slot: rule,    x: 64,  y: 132, w: 1152, h: 1,  type: shape, fill: borderStrong }
    - { slot: bullets, x: 64,  y: 160, w: 1152, h: 420, type: bullets, style: bodySm, maxItems: 7 }
    - { slot: footnote,x: 64,  y: 596, w: 1152, h: 60, type: text, style: caption, color: textMuted, note: "각주·인용 (슬롯이 비면 생략)" }
    - { slot: footer,  x: 64,  y: 672, w: 1152, h: 20, type: footer }
  two-column:
    - { slot: title,   x: 64,  y: 72,  w: 1152, h: 44, type: text, style: h2, font: serif, color: text }
    - { slot: left,    x: 64,  y: 160, w: 552, h: 420, type: bullets, style: bodySm, note: "선행연구" }
    - { slot: right,   x: 664, y: 160, w: 552, h: 420, type: bullets, style: bodySm, note: "본 연구" }
    - { slot: footnote,x: 64,  y: 596, w: 1152, h: 60, type: text, style: caption, color: textMuted }
  image:
    - { slot: title,   x: 64,  y: 72,  w: 1152, h: 44, type: text, style: h2, font: serif, color: text }
    - { slot: image,   x: 64,  y: 160, w: 672, h: 420, type: image, fit: contain, note: "논문 그림은 contain (크롭 금지)" }
    - { slot: body,    x: 760, y: 160, w: 456, h: 420, type: bullets, style: bodySm }
    - { slot: caption, x: 64,  y: 588, w: 672, h: 20,  type: text, style: caption, color: textFaint, note: "Figure 번호 + 출처" }
  data:
    - { slot: title,   x: 64,  y: 72,  w: 1152, h: 44, type: text, style: h2, font: serif, color: text }
    - { slot: table,   x: 64,  y: 160, w: 672, h: 420, type: table, style: bodySm, note: "결과 표 우선 (학술 관행)" }
    - { slot: chart,   x: 760, y: 160, w: 456, h: 420, type: chart, palette: chart, note: "보조 차트" }
    - { slot: footnote,x: 64,  y: 596, w: 1152, h: 60, type: text, style: caption, color: textMuted, note: "유의수준·표본 수" }
  closing:
    - { slot: title,   x: 64,  y: 120, w: 1000, h: 50, type: text, style: h2, font: serif, color: text, note: "참고문헌" }
    - { slot: sources, x: 64,  y: 190, w: 1152, h: 380, type: text, style: bodySm, color: text, note: "참고문헌 목록 (행잉 인덴트)" }
    - { slot: thanks,  x: 64,  y: 600, w: 1000, h: 30, type: text, style: body, color: textMuted, note: "감사합니다 · 질의응답" }
export:
  motion: "fade만 사용해 강등 손실 없음"
  loss: "행잉 인덴트는 PPTX/Slides에서 문단 들여쓰기 값으로 근사. serif 폴백(Batang)이 표면마다 달라 제목 줄바꿈 위치가 달라질 수 있어 제목은 2줄 이내로 제한"
```

---

## 6. card-grid — 카드형

**언제**: 팀 프로젝트 소개, 수업 발표, 서비스 기획. 카드 그리드는 Pinterest/Canva 계열 학교 발표 템플릿과 한국 학교 발표 수요(심플·친근)에서 반복되는 패턴. stagger-list 모션과 가장 잘 맞는다.
**성격**: radius lg + shadow sm, 틴트 배경 위 흰 카드. accent를 teal로 교체.

```yaml
template: card-grid
bind:
  theme: paper
  accent: "#0E7C86"       # teal을 accent로 승격, accentStrong #095A61, accentSoft #DFF2F3, accent2 #2456D6
  font: sans
  radius: lg              # 16px, 전 카드 통일
  shadow: sm
  transition: fade
  motionDefault: stagger-list
slides:
  cover:
    - { slot: bg,      x: 0,   y: 0,   w: 1280, h: 720, type: shape, fill: accentSoft }
    - { slot: kicker,  x: 64,  y: 150, w: 700, h: 20,  type: text, style: kicker, color: accent }
    - { slot: title,   x: 64,  y: 186, w: 950, h: 160, type: text, style: display, color: text }
    - { slot: subtitle,x: 64,  y: 370, w: 760, h: 60,  type: text, style: h3, color: textMuted }
    - { slot: teamCard,x: 64,  y: 500, w: 560, h: 110, type: card, fill: surface, radius: lg, shadow: sm, note: "팀원·역할 카드" }
    - { slot: meta,    x: 64,  y: 640, w: 900, h: 24,  type: text, style: caption, color: textMuted }
  section:
    - { slot: bg,      x: 0,   y: 0,   w: 1280, h: 720, type: shape, fill: accentSoft }
    - { slot: index,   x: 64,  y: 260, w: 200, h: 30,  type: text, style: kicker, color: accent }
    - { slot: title,   x: 64,  y: 300, w: 1000, h: 60, type: text, style: title, color: text }
  content:
    - { slot: title,   x: 64,  y: 84,  w: 1152, h: 48, type: text, style: h2, color: text }
    - { slot: cards,   x: 64,  y: 176, w: 1152, h: 440, type: card-group, count: "3|4|6", fill: surface, radius: lg, shadow: sm, motion: stagger-list, note: "카드 = 제목(h3) + 본문(bodySm). 개수에 따라 3열/2x2/3x2 자동 배치" }
    - { slot: footer,  x: 64,  y: 672, w: 1152, h: 20, type: footer }
  two-column:
    - { slot: title,   x: 64,  y: 84,  w: 1152, h: 48, type: text, style: h2, color: text }
    - { slot: cardL,   x: 64,  y: 176, w: 552, h: 440, type: card, fill: surface, radius: lg, shadow: sm, note: "내부 bullets" }
    - { slot: cardR,   x: 664, y: 176, w: 552, h: 440, type: card, fill: accentSoft, radius: lg, note: "대비 카드 (틴트)" }
  image:
    - { slot: title,   x: 64,  y: 84,  w: 1152, h: 48, type: text, style: h2, color: text }
    - { slot: image,   x: 64,  y: 176, w: 672, h: 440, type: image, fit: cover, radius: lg }
    - { slot: cards,   x: 760, y: 176, w: 456, h: 440, type: card-group, count: 2, note: "세로 2단 카드 (설명·포인트)" }
  data:
    - { slot: title,   x: 64,  y: 84,  w: 1152, h: 48, type: text, style: h2, color: text }
    - { slot: chartCard, x: 64, y: 176, w: 760, h: 440, type: card, fill: surface, radius: lg, shadow: sm, note: "내부에 chart 슬롯 (padding 24), motion chart-grow" }
    - { slot: statCards, x: 848, y: 176, w: 368, h: 440, type: card-group, count: 2, note: "수치 카드 세로 2단, count-up" }
  closing:
    - { slot: bg,      x: 0,   y: 0,   w: 1280, h: 720, type: shape, fill: accentSoft }
    - { slot: title,   x: 64,  y: 270, w: 1000, h: 60, type: text, style: title, color: text }
    - { slot: meta,    x: 64,  y: 360, w: 900, h: 30,  type: text, style: body, color: textMuted, note: "팀 이름 · 연락처 · 출처" }
export:
  motion: "stagger-list 강등 시 전 카드 동시 표시 (최종 상태 동일)"
  shadow: "sm → PPTX 근사 / Slides border 대체"
  loss: "카드 모서리 곡률은 PPTX roundRect adj 근사로 체감이 다를 수 있음"
```

---

## 7. dark-keynote — 다크 키노트

**언제**: 공모전 결선, 제품 데모, 포트폴리오. awesome-design-md 컬렉션의 다크 시네마틱 계열(ElevenLabs "Dark cinematic UI", Runway "cinematic dark heroes" — README에서 확인)의 슬라이드 번역. **유일하게 3D 슬롯을 기본 탑재**하는 템플릿.
**성격**: ink 테마, 표지 hero-3d 배경 + 포스터 폴백, 데이터 3D는 선택.

```yaml
template: dark-keynote
bind:
  theme: ink
  accent: default-ink     # #6E9BFF 계열
  font: sans
  radius: md
  shadow: none            # 다크에서는 그림자 대신 border/면 대비
  transition: fade
  motionDefault: fade-up
slides:
  cover:
    - { slot: hero3d,  x: 0,   y: 0,   w: 1280, h: 720, type: slot3d, kind: hero-3d, poster: required, motion: scene-orbit,
        note: "전폭 3D 배경. 텍스트 안전지대(좌하 64~900 x 380~640) 안에는 씬의 고대비 요소를 두지 않는다. 포스터가 기본 배경이며 씬 준비 완료 후 교체" }
    - { slot: scrim,   x: 0,   y: 400, w: 1280, h: 320, type: shape, fill: "scrim token" }
    - { slot: kicker,  x: 64,  y: 430, w: 800, h: 20,  type: text, style: kicker, color: accent }
    - { slot: title,   x: 64,  y: 462, w: 1100, h: 120, type: text, style: display, color: text }
    - { slot: meta,    x: 64,  y: 620, w: 900, h: 24,  type: text, style: caption, color: textMuted }
  section:
    - { slot: index,   x: 64,  y: 260, w: 200, h: 30,  type: text, style: kicker, color: accent }
    - { slot: title,   x: 64,  y: 300, w: 1050, h: 60, type: text, style: title, color: text }
    - { slot: rule,    x: 64,  y: 384, w: 72,  h: 3,   type: shape, fill: accent }
  content:
    - { slot: kicker,  x: 64,  y: 56,  w: 600, h: 20,  type: text, style: kicker, color: accent }
    - { slot: title,   x: 64,  y: 84,  w: 1152, h: 48, type: text, style: h2, color: text }
    - { slot: bullets, x: 64,  y: 176, w: 1152, h: 440, type: bullets, style: body, color: text, maxItems: 6 }
    - { slot: footer,  x: 64,  y: 672, w: 1152, h: 20, type: footer }
  two-column:
    - { slot: title,   x: 64,  y: 84,  w: 1152, h: 48, type: text, style: h2, color: text }
    - { slot: left,    x: 64,  y: 176, w: 672, h: 440, type: bullets, style: body }
    - { slot: object3d,x: 760, y: 176, w: 456, h: 440, type: slot3d, kind: object-3d, poster: required, note: "제품·공간 3D 뷰. 드래그 회전은 HTML에서만, 기본 상태가 포스터와 동일 구도" }
  image:
    - { slot: image,   x: 0,   y: 0,   w: 1280, h: 720, type: image, fit: cover, motion: ken-burns }
    - { slot: caption, x: 64,  y: 630, w: 1000, h: 26, type: text, style: bodySm, color: textInverse }
  data:
    - { slot: title,   x: 64,  y: 84,  w: 1152, h: 48, type: text, style: h2, color: text }
    - { slot: chart,   x: 64,  y: 176, w: 760, h: 440, type: chart, palette: chart, motion: chart-grow, note: "기본은 2D 차트" }
    - { slot: data3d,  x: 848, y: 176, w: 368, h: 440, type: slot3d, kind: data-3d, poster: required, optional: true, note: "3D 시각화가 정보 전달에 실제로 기여할 때만 (예: 공간 분포). 남용 금지 — 게이트에서 사유 요구" }
  closing:
    - { slot: title,   x: 64,  y: 290, w: 1100, h: 70,  type: text, style: title, color: text }
    - { slot: meta,    x: 64,  y: 390, w: 900, h: 30,  type: text, style: body, color: textMuted }
export:
  hero3d: "포스터 프레임(빌드 시점에 렌더한 대표 프레임)으로 대체 — 표지는 정지 이미지 표지가 된다"
  object3d: "기본 구도 포스터로 대체 (회전 상태는 export에 반영 안 됨)"
  data3d: "포스터로 대체. 3D로만 읽히는 정보가 있으면 export본에서는 캡션으로 풀어 쓰도록 스펙 단계에서 강제"
  motion: "scene-orbit/ken-burns 강등 — 포스터·시작 프레임 정지"
  loss: "다크 테마의 면 대비(surface 단계)는 PPTX/Slides에서도 단색이라 손실 없음. 손실은 3D·모션의 동적 표현뿐"
```

---

## 렌더러 노트 (타깃별 공통)

- **HTML (기준 표면)**: DeckSpec → 슬라이드별 `<section>` 1280×720, 토큰은 CSS 변수로 주입. 차트는 인라인 SVG. 모션은 CSS transition/animation + GSAP(복합 시퀀스만), 3D는 Three.js lazy-load.
- **Google Slides**: Slides API `batchUpdate`로 페이지 요소 생성. 좌표는 pt 환산(px×0.75). 텍스트 상자·도형·이미지·표는 네이티브로 만들 수 있으나, 차트는 이미지로 넣거나 Sheets 연결 차트를 쓴다. 폰트는 Google Fonts 근사(Pretendard→Noto Sans KR)로 치환될 수 있다. 모션·3D는 포스터 이미지로 대체. 얻는 것: 공동 편집·댓글·공유 링크·발표자 노트 편집 (GW01 연결 재사용).
- **PPTX export**: PptxGenJS `defineSlideMaster`에 템플릿의 cover/section/content 레이아웃을 마스터로 등록하고 슬롯을 placeholder/도형으로 배치한다. 공식 README가 Cloudflare Workers 실행을 명시한 유일한 편집 가능 .pptx 경로다 (SK03 설문 §3에서 확인). 잃는 것: 그라데이션·블러 그림자(프리셋 근사)·웹폰트 자간 미세 조정·모션·3D(포스터 대체). 얻는 것: 교수 제출용 파일, 오프라인 발표, PowerPoint에서 직접 편집.

## Pinterest 레퍼런스 패턴 기록

직접 핀 열람은 Pinterest 접근 제한으로 제한적이었고, 아래 패턴은 검색 결과의 보드/핀 제목·설명 텍스트에서 반복 확인된 것만 추렸다 (핀 이미지 자체를 본 것이 아님을 명시한다).

- 미니멀: "Minimalist Slide Design", "Minimalist Presentation Design Template", "Modern & Minimal Corporate Pitch Deck" — 여백·얇은 선·작은 라벨 → minimal-report.
- 볼드: "Bold Presentation Design", "Bold Powerpoint Design", "Futuristic Presentation Design" — 거대한 타이포·강한 대비 → bold-title.
- 데이터: "Stats Presentation Design", "Modern Business Chart Design", "Infographic Layout" — 수치 전폭·단계 다이어그램 → data-focus.
- 분할 레이아웃: 한국 보드 "분할 레이아웃 디자인"(사진 디자인 레이아웃) — 화면을 사진/텍스트로 반분 → photo-cover, bold-title image 타입.
- 학술: "thesis defense presentation template" 계열 — 격식 표지·중앙 정렬·참고문헌 장 → academic.
- 학교 발표: "학교 발표 심플한 PPT 템플릿", 미리캔버스 계열 — 카드·틴트 배경·친근한 색 → card-grid.
- 출처 보드: pinterest.com/ideas/pitch-deck-design (55k 검색), /ideas/slide-deck-design (9k 검색), /ideas/presentation-styles, /ideas/business-presentation-materials, kr.pinterest.com PPT 디자인 보드 등 (검색 결과로 확인한 URL만 기재).
