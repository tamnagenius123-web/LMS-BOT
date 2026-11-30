---
type: Survey
title: "학생 작업 스킬 리스트업 — LMS-BOT 설문"
description: "Survey of student-work skills for LMS-BOT, grounded in actually searched social demand and open-source facts verified on project pages, filed by owner instruction on 2026-11-30."
tags: [skills, survey]
x-lms-profile: "1"
x-lms-id: lms.design.student-skill-listup
x-lms-status: draft
---
# 학생 작업 스킬 리스트업 — LMS-BOT 설문

- 작성: 2026-11-30 (소유자 지시 00:17 KST, 추가 범위 00:20 KST)
- 성격: 로컬 설문 문서로 작성됐고, 소유자 지시(2026-11-30 00:31 KST)로 레포에 filing됐다. 로컬 원본은 ~/workspace/lms-agent-service/skill-survey/에 그대로 있다.
- 근거 원칙: 소셜 수요는 실제 검색된 게시물만 인용하고, OSS 사실(라이선스·활동)은 프로젝트 본인 페이지에서 확인한 것만 쓴다. 확인 못 한 수요는 "추정"으로 표기한다.
- 스택 전제: TypeScript 모노레포 + Cloudflare Workers. Python/Rust/Java 파서는 "사이드카 레인 필요"로 명시한다.

---

## 1. 학생 수요 설문 (소셜 증거)

방법: `social.search` (Instagram/Threads/Facebook), 한국어 쿼리 5세트("대학생 AI 과제", "논문 찾기 AI", "PPT 만들어주는 AI", "대학생 챗GPT 활용", "과제 문서 AI" 등), 고유 게시물 170건 확보(한국어 61건). browser.search 백업은 불필요했다. 주의: 상당수가 도구 홍보·꿀팁 계정 게시물이라 실사용 후기와 홍보가 섞여 있다 — 수요의 존재 증거로는 유효하나 만족도 증거는 아니다.

### 1.1 논문 검색 / 자료 찾기 — 증거 강함
- (Instagram, @fresh_mantime) Liner '학술 모드' 시연: 주제 입력 → 실제 학술논문 반환, 연도(2020–2025)·분야·무료 여부 필터, "과제 시간 절반" 주장.
- (Instagram, @full_ll_moon) DBpia AI 광고의 불만 프레이밍: "대학교 과제 하면서 자료 찾기 너무 어렵지 않나요?" — Google Scholar 결과 부족 불만 뒤 AI 검색·논문 추천 제시.
- (Instagram, @timing._.break) 대학생 꿀팁 캐러셀 #자료조사: 나무위키 대신 RISS·DBpia·네이버 학술정보·Google Scholar 제시. 댓글: 대학 계정으로 도서관 홈페이지에서 무료로 논문을 볼 수 있다는 걸 늦게 알았다는 반응.

### 1.2 과제 / 보고서 문서 작성 — 증거 강함
- (Instagram, @fresh_mantime) 채널 설문 인용: 응답자 73%가 "GPT만 쓴다", 학생 70%+가 과제에 의존. 동시에 AI 표절검사·유사도 20% 초과 주의 경고 — 문서 작성과 탐지 대응이 한 쌍의 수요.
- (Instagram, @mingzzi_119) 'Ritun/Writen' 시연: 주제·분량 설정으로 보고서 생성, 문서 요약, 'AI 탐지 방어'를 대학생 필수 기능으로 홍보. 댓글 "제 동생도 사용 중인데 너무 편하다고 하네요".
- (Instagram, @save_now_) 교수 글 전재: "GPT로 쓴 과제 100개 이상 채점"하는 현실 토로.

### 1.3 PPT 제작 — 증거 강함
- (Instagram, @timing._.break) #PPT: Office 없이 발표자료 만드는 도구로 미리캔버스·Gamma AI·Canva·발표매거진 제시.
- (Instagram, @s.studybee, 영어) "Stop Using ONE AI for Everything": 발표 제작 = Canva·Tome·Gamma, 리서치 페이퍼 = Perplexity·Elicit로 작업별 도구 분리 제안.
- (Instagram, @theresa.learns, 영어) 학생용 AI 순위에서 Presentation 부문 Gamma AI를 1위로 평가.

### 1.4 강의·PDF 요약 / 전사 — 증거 강함
- (Instagram, @save_now_) 교수 글: 학생들이 "강의를 녹음해 AI로 전사·요약하고 수업 중엔 다른 과제를 한다"고 직접 기술 — 녹음→전사→요약이 실재하는 사용 패턴.
- (Instagram, @timing._.break) #글쓰기: 전사 도구로 클로바노트·Daglo·뤼튼 제시. #기타: Lilys AI(요약).
- (Instagram, @bahn_jiha) 학습 파일 업로드 시 자동 요약 + O/X 퀴즈 + 플래시카드 생성 시연.

### 1.5 시험 대비 (요약노트·예상문제·퀴즈·플래시카드) — 증거 강함
- (Instagram, @imwooju.ai) "시험 준비 10분 완성": PDF 업로드 → 자동 요약 + 퀴즈·플래시카드 생성.
- (Instagram, @sufive_ai) "시험 망할 것 같다"는 불안 장면 → 강의 PDF 업로드로 핵심 요약 + 객관식 문제 자동 생성, 밤샘 공부 대체재로 제시.
- (Instagram, @univ_nurung) "시험 D-1 A+ 치트키": 자료 개수 무관 요약 + 예상문제 생성 프롬프트 튜토리얼. 상황별(시험·리포트·발표·자소서·공모전) 프롬프트 66개 패키지 콘텐츠도 존재.

### 1.6 번역 / 교정 — 증거 있음
- (Instagram, @caramellab_ai) 논문 코파일럿 시연: 영어 논문 전체 번역('논문 통 번역'), 피규어 분석, AI 조교 질의응답.
- (Instagram, @timing._.break) #기타: DeepL(번역)·부산대 맞춤법 검사기(교정). 댓글: "영어 논문 쓸 땐 Grammarly도 좋습니다~".

### 1.7 인용·참고문헌 정리 + 표절 검사 — 증거 있음
- (Instagram, @fresh_mantime) Liner 시연에서 "원클릭 인용 복사(APA·MLA·Chicago)"를 핵심 기능으로 강조.
- (Instagram, @unibrain.ai) '가짜 출처, 출처 없는 답변' 문제를 지적하는 시연 → 검증된 논문만으로 답하고 APA 인용 복사 제공.
- (Instagram, @timing._.break) #표절 카테고리 별도 존재: 제출 전 GPTZero·CopyKiller·Turnitin·KCI 논문체크.
- (Facebook, 영어) "AI가 문헌리뷰에서 오래된 논문을 인용해 걸린다" — 인용 신뢰성 불만.

### 1.8 자소서 / 이력서 / 면접 준비 — 증거 강함
- (Instagram, @specup_official) "챗GPT 냄새 바로 나는 자소서 특징 7가지" — AI 티 나는 자소서가 채용에서 문제라는 경고 콘텐츠.
- (Threads, @jobsocrates) 자소서용 모델 비교: Claude는 번역투, Gemini는 과함, ChatGPT가 한국식 자소서 문장 정리에 특화됐다는 평가.
- (Instagram, @ongdding_ee / @bbangya.note) 링커리어·잡코리아 AI: 공고 URL 붙여넣기 → 직무·문항 자동 추출 → 경험 기반 자소서 초안 + AI 피드백.
- (Instagram, @yonsei_job) 대학 경력개발팀의 무제한 AI 이력서·면접 솔루션 홍보. (Instagram, @seozabella.zip) 면접 예상질문 GPT 워크플로.

### 1.9 코딩 과제 — 부분 증거
- (Threads, @1person1book) 서울사이버대 AI학과 학생: API 연동 챗봇 과제가 요구사항 파악부터 힘들었고, 클라우드 코딩 환경을 설치·연동해 과제를 마쳤다는 고백.
- (Instagram, @acknowledge.ai, 영어) 박사과정생 글 전재: Claude가 코딩·데이터 수집·초안·비평까지 한다는 불안.

### 1.10 시간표·공지 / 마감 관리 — 추정
- 직접 증거 없음: 'AI로 시간표/공지를 관리한다'는 게시물은 5세트 검색에서 찾지 못했다.
- 정황 증거: (Instagram, @save_now_) 교수 글 "반복 공지에도 공지를 아는 학생이 거의 없다" — 공지 도달 실패가 양쪽 불만. (Instagram, @strat_coding) 학생 자작 'KHU Notifier': 주간 시간표 + 과제 마감 D-day를 한 화면에 표시 — 통합 관리 수요의 자작 도구 증거.
- LMS-BOT 본체가 이미 공지→캘린더를 다루므로, 이 항목은 신규 스킬이 아니라 본체 기능의 수요 근거로 취급한다.

---

## 2. 논문 검색 스킬 — Exa + Decider

### 2.1 Exa가 제공하는 것 (공식 페이지 확인, 2026-11-29)
- **REST**: `POST https://api.exa.ai/search`, `x-api-key` 헤더. 공식 SDK `exa-js`/`exa-py`.
- **학술 카테고리 실재**: `category: "research paper"` (열거값: company, research paper, news, pdf, github, tweet, personal site, linkedin profile, financial report). Exa 본인 예시가 LMS-BOT 용법 그대로다: `category:"research paper"` + `includeDomains:["arxiv.org","openreview.net"]` + `contents:{text:true}`.
- **필터**: `includeDomains`/`excludeDomains`, `startPublishedDate`/`endPublishedDate`(연도 필터 — §1.1 수요와 직결), `includeText`/`excludeText`, `numResults` 1–100.
- **본문 추출 내장**: `contents.text`(전문), `contents.highlights`(질의 관련 발췌 — 전문보다 저렴), `contents.summary`(스키마 기반 구조화 요약). /search에서는 text+highlights가 10건까지 기본가에 포함.
- **/contents**: URL 목록 → 정제된 본문. 단, HTTP 200이어도 `statuses[]`에 URL별 실패가 올 수 있어 검사 필요.
- **심층 조사**: 독립 `/research` 제품은 현재 공식 페이지에서 확인되지 않음(구 `/research/v1`은 제3자 복사본에만 존재 — 채택 금지). 현행은 ① Deep Search(`/search`의 `type:"deep"|"deep-reasoning"` + `outputSchema` → 인용 포함 합성 답변), ② Agent API(비동기 `POST /agent/runs` 후 폴링/SSE, `budget.maxCostDollars` $1–$100 상한 지정 가능).
- **MCP**: 호스팅 `https://mcp.exa.ai/mcp` (무키 무료 한도 / OAuth / API 키). 고급 검색 도구 `web_search_advanced_exa`가 category·includeDomains를 노출.
- **가격** (공식 가격표): Search Lite $4/1k, Auto/Fast $7/1k, Deep $12/1k(문서 요약상 deep-reasoning $15), Contents $1/1k 페이지(콘텐츠 타입별), Answer $5/1k. 10건 초과 결과는 +$1/1k/건, AI 요약 +$1/1k 페이지. 무료 Starter: 월 $10 크레딧 + 온보딩 $10, 카드 불필요.

### 2.2 LMS-BOT 안에서의 동작 설계
1. **Decider 앞단 (질의 해석)**: 사용자의 과제 문장("○○ 주제로 보고서 쓸 건데 최근 논문 찾아줘")을 Decider(`perplexity/pplx-decider-v1.3`, OpenRouter 경유 — 기존 DecisionPort 파사드 재사용)가 구조화한다: 검색 쿼리(영/한), category=`research paper`, 도메인 화이트리스트(arxiv.org, openreview.net, dbpia.co.kr, riss.kr, scholar.google.com 등), 연도 범위, 필요 건수. 모호하면 되묻기 대신 기본값+가정 명시로 진행 (기존 receipt 규율 유지).
2. **Exa 실행 (REST)**: Worker에서 `fetch` 1회. 기본은 Auto + highlights(저렴), 전문이 필요한 상위 N건만 text. MCP는 쓰지 않는다 — 결정적 파이프라인(질의→논문→발췌)에는 REST가 단순·캐시 가능·가격 예측 가능. LLM 에이전트 루프가 도구 호출을 직접 해야 하는 경우에만 MCP가 맞다.
3. **Decider 뒷단 (재순위·선별)**: highlights를 근거로 Decider가 과제 적합도 순으로 재순위하고, 탈락 사유를 receipt에 남긴다. 가짜 출처 방지(§1.7 불만)가 핵심 가치 — Exa가 반환한 실재 URL만 인용 후보가 되며, 모델이 출처를 생성하지 않는다.
4. **산출**: 논문 카드(제목·저자·연도·출처·발췌·링크) + 원클릭 인용(SK05와 연동) + 선택 논문 전문 요약(SK04 파이프라인 재사용).
5. **비용 감각**: 검색 1회(Auto, 10건) ≈ $0.007 + 요약 옵션 시 페이지당 $0.001 수준. 사용자 일일 상한($5)의 BK04 카운터에 Exa 호출도 같은 reserve→settle로 편입한다. Agent API(건당 $0.012–$1.00)는 비동기 폴링이 필요해 Workers 요청/응답 모델과 안 맞으므로 심층 조사는 후순위.

---

## 3. PPT 제작 스킬

| 도구 | 라이선스 | 출력 | 런타임 | 디자인 제어 | 호스팅 TS 적합도 |
|---|---|---|---|---|---|
| **PptxGenJS** | MIT | 네이티브 편집 가능 **.pptx** 전용 | JS/TS — 공식 README가 "Serverless/Edge — AWS Lambda, Vercel, **Cloudflare Workers**"를 명시. 유일 의존성 JSZip | 코드 정의: `defineSlideMaster()`(배경·객체·이름 있는 placeholder → 실제 PPT 레이아웃이 됨), 레이아웃 정의, 테마(폰트·강조색 1–6). 기존 .pptx 템플릿 파일 임포트는 불가 | **최적.** Worker 안에서 돌고 편집 가능한 pptx를 내는 유일한 선택지 |
| python-pptx | MIT | 네이티브 편집 가능 .pptx (생성·읽기·수정) | Python | 가장 강한 템플릿 이야기: 기존 .pptx를 템플릿으로 열어 master→layout→placeholder 상속 활용 | 라이브러리는 좋으나 런타임이 다름 — Python 사이드카 필요 |
| Marp | MIT | HTML·PDF·.pptx — 단 기본 .pptx는 **슬라이드 이미지 렌더링(편집 불가)**, 편집 가능 모드는 실험적이며 LibreOffice+브라우저 필요 | JS/TS이나 내보내기에 Chrome/Chromium 등 브라우저 설치 필수 | 마크다운 + CSS 테마(기본 3종). LLM이 쓰기 좋은 저작 형식 | 저작 형식은 이상적이나 Chromium 의존으로 Workers 불가 — 컨테이너/브라우저 렌더링 사이드카. pptx가 이미지라는 점도 감점 |
| Slidev | MIT | SPA/HTML·PDF·PNG·.pptx(기본 이미지 기반; editable 모드는 네이티브 도형 재구성, SVG·수식·그라데이션은 그림으로 남음) | JS/TS (Vue+Vite), 내보내기에 playwright-chromium 필요 | 가장 풍부: npm 공유 테마, Vue 레이아웃/컴포넌트, LaTeX, Mermaid | 가장 무겁다. 파일 생성용으로는 과잉, Workers 불가 |

**설계 결론**: 1차는 PptxGenJS — 디자인 품질은 "슬라이드 마스터 세트"를 코드로 미리 만들어 두는 것으로 확보한다(표지/목차/본문/인용/마무리 마스터 + 학교 과제용 테마 2–3종). 발표 내용은 기존 스터디 페이지·요약 산출물을 입력으로 재사용한다. Marp식 마크다운 저작은 LLM이 슬라이드 구조를 짜는 중간 표현으로만 차용하고, 렌더링은 PptxGenJS가 맡는다.

---

## 4. Google Docs 과제 문서 + 문서 디자인

### 4.1 확인된 API 사실 (Google 공식 문서)
- Docs API는 `documents.create`(제목만; 본문 지정 불가), `documents.get`, `documents.batchUpdate`(원자적 요청 목록) 3개 메서드.
- **스타일**: `UpdateParagraphStyleRequest`로 named style(HEADING_1 등)·정렬·들여쓰기·간격 지정 가능. `UpdateTextStyleRequest`로 문자 서식. 없는 속성은 named style에서 상속.
- **표**: 삽입·행/열 추가삭제·셀 병합·셀 스타일 전부 가능.
- **목차(TOC): API로 삽입 불가.** 전체 요청 타입 52종에 `InsertTableOfContentsRequest`가 없다(읽기 전용 구조 요소로만 존재). 우회: (a) 템플릿 문서에 목차를 미리 넣어 복사 — 갱신은 Docs UI에서 일어나는 것이 보장 범위, (b) 제목 목록을 직접 생성해 링크 목록으로 제공.
- **템플릿 패턴 (Google 공식 레시피)**: 템플릿 Doc에 `{{placeholder}}` 작성(자리표시자의 서식이 교체 후에도 유지됨) → Drive `files.copy`로 복제 → `ReplaceAllTextRequest`로 일괄 교체.
- **HTML→Docs**: 별도 OSS 라이브러리는 확인되지 않았고, 정식 경로는 Drive 가져오기 변환(업로드 시 `mimeType:"text/html"` → 메타데이터 `application/vnd.google-apps.document`). 제목·문단·목록·표 수준은 무난하나 복잡한 CSS는 손실.

### 4.2 LMS-BOT이 이미 가진 것 / 스킬이 더하는 것
- 이미 있음: GW01(Google 연결·토큰 리스), GW04(Gmail 초안 전용 — 발송 구조적 불가), GW05(캘린더 후보). Docs 생성 단위는 아직 없다.
- "문서 디자인" 스킬이 더하는 것: ① 과제용 템플릿 세트(표지 — 과목/제목/학번/이름/날짜, 본문 스타일, 인용 블록, 참고문헌 절)를 템플릿 Doc으로 고정하고 복사·치환으로 생성, ② 타이포그래피 규격(제목 단계·본문 서체·줄간격·여백)을 템플릿에 인코딩해 "깔끔함"을 모델 재량이 아닌 템플릿 속성으로 보장, ③ 목차는 템플릿 내장 + 제목 목록 자동 생성 병행, ④ 산출물을 GW05 캘린더 마감·GW03 메일 문맥과 연결(과제 문서 → 교수님 메일 초안 첨부 흐름은 GW04의 초안 전용 원칙 유지).

---

## 5. 문서 파서 (OSS)

전제: Workers는 JS다. 순수 JS/TS 또는 WASM만 Worker 안에서 돌고, Python/Java/네이티브 Rust는 사이드카 레인이 필요하다. 라이선스·활동 신호는 각 프로젝트 GitHub 페이지에서 확인 (2026-11-29 크롤).

### 5.1 HWP / HWPX

| 파서 | 라이선스 | 런타임 | 범위 | 활동 신호 | 적합도 |
|---|---|---|---|---|---|
| **kordoc** (chrisryugj/kordoc) | MIT | **TypeScript**/Node 20+ (CLI·MCP 포함) | HWP 3.x/5.x **+ HWPX** + HWPML, PDF/XLSX/DOCX/PPTX/이미지도 → Markdown + 구조화 `IRBlock[]`, 페이지 단위, 표 추출(README: HWPX 표 10,344/10,344 매치 주장), 로컬 OCR, Markdown→HWPX 생성도 | 매우 활발 — 커밋 2,038, 릴리스 276, 최신 배포 4.25.33 (2026-11-29) | **1순위.** 유일하게 TS 네이티브 + 양 포맷 + Markdown 출력. Workers 번들/WASM 실측만 남음 |
| **rhwp** (edwardkim/rhwp) | MIT | Rust + **WASM** (npm `@rhwp/core`) | HWP 5.0·HWPX·HML 일부; 절·문단·표·텍스트박스·이미지·수식·차트·각주 등 전체 구조 + 렌더링/편집, SVG/PNG/PDF 내보내기 | 매우 활발 — 커밋 20,316, 릴리스 28, v0.9.1 준비 중 | 2순위. 뷰어/편집 지향이라 IR→Markdown 변환층을 직접 얹어야 함 |
| hwpjs (ohah/hwpjs) | MIT | JS/WASM 모노레포 | HWP5+HWPX 저수준 CFB 읽기/쓰기; README가 "완전한 문서 모델/편집/저장은 제공하지 않음" 명시 | 커밋 3,935, 릴리스 16. 단 소스 커밋 ≠ npm 배포라는 경고가 README에 있음 | kordoc 실패 시에만 평가 |
| hwp.js (hahnlee) | Apache-2.0 | TS/JS (브라우저) | **HWP만 (HWPX 없음)**, 텍스트 추출/뷰어 | 약함 — 커밋 71, 릴리스 3, 2020년 생성 | 레거시 미리보기용. 추출 기반으로 부적합 |
| pyhwp (mete0r) | **AGPL-3.0** (README/COPYING 기준; GitHub 필드는 NOASSERTION으로 불일치) | Python (2.7, 3.5–3.8 요구) — 사이드카 | HWP v5만, HWPX 없음; ODT/텍스트 실험적 변환 | 정체 — 릴리스 0, 저작권 표기 2010–2023 | **기각**: AGPL + 죽은 런타임 + HWPX 없음 |
| hwplib (neolord0) | Apache-2.0 | Java (Maven) — 사이드카 | **HWP 바이너리만** (HWPX는 hwpxlib 별도); 읽기/쓰기, 텍스트 추출, 표 조작. 암호화 HWP·이미지 변환 미지원 명시 | 활발 — 커밋 424, README 변경 이력 2026.11.20, Maven 1.1.11 (2026.9.9) | 어려운 .hwp 파일용 Java 사이드카 폴백으로 신뢰 가능 |
| hwpxlib (neolord0) | Apache-2.0 | Java (Maven) — 사이드카 | **HWPX만**; 읽기/쓰기, TextExtractor. 암호화 HWPX는 별도 확장 | 커밋 84, Maven 1.0.8 (2025.11.14) | HWPX는 ZIP/XML이라 TS 파서가 더 단순 — 사이드카 설계에서만 의미 |
| hwp-rs (utilForever) | MIT | Rust — 사이드카 | README 한 줄뿐, 추출 범위 문서화 없음 | **사실상 중단** — 커밋 3, 릴리스 0, 2023년 생성 | **기각** |

미검증 메모: `iyulab/unhwp`(Rust, HWP/HWPX→Markdown)가 검색에 등장했으나 GitHub 페이지를 열어 검증하지 않았다 — 채택 후보로 세지 않는다.

### 5.2 PDF

| 파서 | 라이선스 | 런타임 | 범위 | 활동 신호 | 적합도 |
|---|---|---|---|---|---|
| **pdf-parse** (mehmet-kozan) | Apache-2.0 | **순수 TypeScript** (pdfjs-dist 기반), Node+브라우저 | 텍스트·문단·메타데이터·이미지·스크린샷, **표 검출 `getTable()`**; OCR 없음 | 젊고 작음 — 2025-09-08 생성, 커밋 258, 릴리스 6, 스타 228 | **Workers 1순위** — README가 Cloudflare Workers 지원을 명시. 유지보수 기반이 작은 것이 리스크 → 버전 고정 + pdf.js 폴백 유지 |
| **pdf.js** (mozilla) | Apache-2.0 | JavaScript — Worker 가능 | 파싱·렌더링, 위치 정보 포함 텍스트. 표/읽기순서·OCR 내장 없음 | 매우 활발 — 커밋 24,661, 릴리스 91 | 안전한 기준 엔진. 표/구조화는 상위층이 담당 |
| pdfplumber (jsvine) | MIT | Python (pdfminer.six) — 사이드카 | 문자·선·도형 좌표, 텍스트+**표 추출**(시각 디버깅), 폼 값; 스캔본 부적합 명시, OCR 없음 | 성숙·안정 — 커밋 820, 릴리스 44, 2015년 생성 | 표 많은 디지털 PDF용 클린 라이선스(MIT) 사이드카 폴백 |
| PyMuPDF (Artifex) | **AGPL-3.0 이중 라이선스** | Python (MuPDF C 엔진) — 사이드카 | 가장 넓음: 폰트/좌표 메타데이터, `find_tables()`, 이미지, 렌더링, 주석/편집, 폼, OCR(Tesseract/RapidOCR 연동), v2.0 ML 레이아웃→Markdown | 매우 활발 — 커밋 3,712, 릴리스 176 | 품질은 최고급이나 **호스팅 서비스에 AGPL 네트워크 조항이 걸린다** — AGPL 준수 또는 Artifex 상용 라이선스 결정 없이는 운영 채택 금지 |
| unstructured (Unstructured-IO) | Apache-2.0 (라이브러리) | Python, 무거운 시스템 의존(poppler·tesseract 등) — 사이드카 | 다포맷 ETL → 구조화 요소(제목·본문·목록·표), OCR 전략 포함 | 매우 활발 — 커밋 2,054, 릴리스 257 | 주의: README 본인이 "최고 품질(표 정확도 2배)은 유료 Transform API"라고 명시 — 소프트 상용 함정. PDF 전용 수요엔 과잉 |
| Marker (datalab-to) | 코드 Apache-2.0, **모델 가중치는 수정 OpenRAIL-M** | Python 3.10+ PyTorch, GPU 지향 — 사이드카(무거움) | PDF/이미지/Office/EPUB → Markdown/JSON/HTML; 표·양식·수식·OCR 모드 | 매우 활발 — 커밋 1,447, 릴리스 74, 스타 41,116 | 스캔·복잡 PDF 최고 정확도 후보. **함정은 코드가 아니라 가중치 라이선스** (연구·개인·자금/매출 $5M 미만 스타트업 무료 — 그 이상은 상용 조건 확인) |
| MinerU (opendatalab) | **커스텀 라이선스** (Apache-2.0 + 추가 조건; 구 AGPL에서 변경) | Python 3.11–3.14, 모델 파이프라인 — 사이드카(무거움) | PDF/이미지/Office → Markdown/JSON 외 9종; 레이아웃·OCR·표·수식·읽기순서 | 매우 활발 — 커밋 7,194, 릴리스 211, 스타 84,492 | Marker급 대안. MAU 1억/월매출 $20M 초과 시 별도 상용 라이선스, 제3자 온라인 서비스는 MinerU 사용 표기 의무, 위반 시 자동 종료 조항. 4.x에서 API 파손 변경 이력 |

**파서 결론**: 예상 LMS 코퍼스(디지털 생성 PDF + 학교 배포 HWP/HWPX)는 Worker 안에서 **kordoc + pdf-parse(pdf.js 폴백)** 로 덮인다. 스캔본·복잡 레이아웃이 실제로 쌓이면 그때 Marker/MinerU 사이드카를 붙이되, 두 프로젝트 모두 코드가 아닌 **가중치/커스텀 라이선스**를 먼저 검토한다. PyMuPDF는 품질이 좋아도 AGPL 결정 없이는 금지.

---

## 6. 서비스 기능 — 소유자가 지목한 두 가지

### 6.1 TF01 작업 실패율 텔레메트리 (Telemetry · Failure-rate)

**무엇을 재는가** (작업 유형 = 스킬/단위 실행 단위):
- 시도/성공/실패 건수, 실패율 (유형별·모델/라우트별·일별)
- 실패 원인 분류: `provider_error`(상류 4xx/5xx), `timeout`, `parse_error`(파서 실패), `decider_refusal`(Decider의 typed refusal), `policy_refusal`(캡·권한), `user_abort`, `unknown_outcome`(결제성 호출의 결과 불명 — BK04의 reserve 유지 케이스와 연결)
- 재시도 횟수와 재시도 후 성공률 (재시도가 실제로 구제하는지)
- 실패한 실행의 비용: 실패했지만 정산된 금액 (BK04 paid-counter와 합산 가능해야 함), 실패 1건당 평균 낭비 비용
- 사용자 체감 실패: 결과는 나왔으나 피드백에서 부정 평가된 건 (§6.2와 연결 — "기술적 성공 ≠ 품질 성공")

**입력/저장**: 모든 작업 실행이 남기는 실행 레코드에 `taskType, attempt, outcome, failureCause, route/model, costSettled, durationMs`를 필수 필드로. 저장소는 기존 vault+SQLite 축에 `task_runs` 테이블 (사용자별 격리 유지). 집계는 일 단위 롤업 테이블로 분리해 대시보드 조회가 원본을 스캔하지 않게 한다.

**표면**: ① 운영 대시보드 — 유형별 실패율 추이, 원인 분포, 실패 비용 합계, 임계 초과 시 알림. ② 사용자별 실행 이력 — 본인 작업의 성공/실패와 실패 사유를 사용자 언어로 ("논문 검색이 출판사 사이트 차단으로 실패" 식). ③ 스킬 개선 루프 입력 — 실패율 상위 원인이 다음 단위(파서 교체, 재시도 정책)의 근거가 된다.

**규모 감각**: 실행 레코드 스키마+기록 훅이 M, 대시보드 표면까지면 L로 분리 가능.

### 6.2 TF02 유저 피드백 수집 (Feedback)

**수집 지점**:
- 결과별 평가: 모든 스킬 산출물(요약, 논문 목록, PPT, 문서)에 👍/👎 + 한 줄 사유 선택지 (부정확/형식/길이/기타)
- 자유 텍스트: 결과 화면 하단 상시 입력 + "이 결과로 뭘 하려 했는지" 선택형 문맥 (과제 제출용/시험 공부용/발표용)
- 버그 신고: 실행 레코드 ID·작업 유형·라우트/모델·입력 파일 형식이 **자동 첨부**되는 신고 (사용자가 재현 정보를 쓸 필요 없게) — 단 입력 원문 자체는 첨부하지 않고 해시/메타데이터만
- 주기적 만족도: 학기 단위 짧은 설문은 후순위

**저장/표면**: `feedback` 테이블 (taskRunId FK, rating, reasonCode, freeText, createdAt). 운영 표면: 부정 평가율 = TF01의 "품질 실패" 지표로 합류, 자유 텍스트는 주간 단위 묶음 리포트. 개인정보: 자유 텍스트에 학번 등 식별자가 섞일 수 있어 운영 조회 시 마스킹 기본값.

**규모 감각**: 평가+신고 수집이 M, TF01과의 지표 통합·리포트까지면 +S.

---

## 8. "20대 대학생 맞춤 추천" 포지션 AI 서비스 조사

검증 방식: 각 서비스 공식 사이트/공식 앱스토어 리스팅을 직접 열람(2026-11-29). 공식 페이지에서 맞춤/추천 포지셔닝이 확인되지 않은 후보(뤼튼, 링커리어, Photomath, Knowt, TurboLearn, 클래스101)는 제외하고 사유를 남긴다 — 부재의 증거가 아니라 미검증이다.

### 8.1 서비스별

**산타 (Santa, AI 토익·토플) [국내]**
- 포지셔닝: "토익 목표 점수 달성까지 1:1 맞춤형 커리큘럼", "본인이 취약한 문제만 제공하는 1:1 맞춤형 서비스".
- 맞춤 추천 대상: **문제 + 커리큘럼.** 3분 진단 → 예측점수 → 취약점 반영 문제 추천(유형별 10,000문항 중), AI 오답노트, 토익 전문 GPT '루미'.
- 푸는 불편 (서비스 주장): 불필요한 문제를 푸는 독학의 시간 낭비 — 필요한 문제만으로 단기간 점수 상승(하루 1시간, 평균 165점 상승 주장).
- 분석: 취준생의 토익 점수라는 단일·측정 가능한 목표에 맞춤을 결속시킨 가장 전형적인 한국형 사례.
- 가격: 무료 + 앱 내 구입 (프리패스 30일 ₩149,000 / 90일 ₩299,000, 프리미엄 90일 ₩399,000 — 앱스토어 리스팅 확인).
- 출처: https://apps.apple.com/kr/app/id1148006701 (산타 앱스토어 리스팅)

**콴다 (QANDA) [국내/글로벌]**
- 포지셔닝: "전 세계 9,500만 학생이 선택한 #1 AI 공부앱", "당신의 진짜 AI 학습 동반자".
- 맞춤 추천 대상: **풀이·피드백 + 암기 퀴즈** (문제 추천 자체는 약함). 사진 1장 5초 풀이, 본인 풀이를 찍으면 틀린 부분을 교정하는 'AI 실시간 첨삭 — 맞춤형 피드백', 학습 내용 자동 암기 퀴즈. 대학 수학 포함 표기.
- 푸는 불편 (서비스 주장): 혼자 공부할 때의 막막함 — 막힌 문제를 즉시 해결.
- 분석: 맞춤 '추천'보다 즉시 '해결'에 가깝고, 주 사용층 표기가 중·고등이라 대학생 결속은 약함.
- 가격: 무료 + 구독(금액 미확인).
- 출처: https://apps.apple.com/kr/app/id1270676408 (콴다 앱스토어 리스팅)

**Quizlet (AI 도구) [글로벌]**
- 포지셔닝: "AI-powered study tools help students learn faster, retain more, and study smarter".
- 맞춤 추천 대상: **연습 문제·학습 자료.** 노트/슬라이드/PDF 업로드 → AI 연습시험(문항 유형·시간·난이도 커스터마이즈), 스터디 가이드, 플래시카드 자동 생성, "personalized practice".
- 푸는 불편 (서비스 주장): 공부 자체보다 자료를 만드는 busywork와 시험 스트레스.
- 분석: 추천의 단위가 '무엇을 공부할지'보다 '내 자료를 어떤 형식으로 연습할지'.
- 가격: 일부 AI 기능 무료 시작, 고급은 Quizlet Plus 구독 (금액 미확인).
- 출처: https://quizlet.com/features/ai-study-tools

**Khanmigo (Khan Academy) [글로벌]**
- 포지셔닝: "Master skills with personalized tutoring" — AI 개인 튜터.
- 맞춤 추천 대상: **설명·힌트·코칭** (자료 추천 아님). 개인화 튜터링, 글쓰기·토론 즉시 피드백, 코딩 실시간 피드백, 진로 코칭, 대학 입학 코칭.
- 푸는 불편 (서비스 주장): 1:1 과외를 받을 수 없는 학습자의 숙련 격차.
- 분석: 답을 주지 않는 소크라테스식 유도가 차별점 — '추천'보다 '동행 튜터링'형 개인화.
- 가격: 교사 무료 / 학습자·가족 $4/월($44/년).
- 출처: https://khanmigo.ai/pricing

**StudyFetch [글로벌]**
- 포지셔닝: "Learning that adapts to you", "Personalized tutoring, totally redefined".
- 맞춤 추천 대상: **학습계획(순서) + 자료.** 강의자료 업로드 → 핵심 토픽 추출 → "무엇을 어떤 순서로" 개인화 스터디 플랜, 진도 추적 후 모르는 부분을 surface, 시험 전날 cram mode(가장 중요한 것만 선별). 플래시카드·퀴즈·연습시험·오디오·게임 변환, AI 튜터 Sparky.
- 푸는 불편 (서비스 주장): "Stop fighting your notes", "Instead of guessing what to review" — 무엇을 복습할지 몰라 헤매는 상태. 자사 조사로 성적 향상 85%, 학습시간 30% 감소 주장.
- 분석: '추천 = 다음에 공부할 것의 순서 결정'을 가장 명시적으로 상품화한 서비스.
- 가격: 무료 시작 + Premium 구독 (금액 미확인).
- 출처: https://www.studyfetch.com/

**NotebookLM → Gemini Notebook (Google) [글로벌]**
- 포지셔닝: "AI-powered research and learning assistant" — 본인이 올린 소스에 근거하는 연구·학습 파트너. (제품명이 Gemini Notebook으로 변경된 것을 공식 페이지에서 확인.)
- 맞춤 추천 대상: 추천이 아니라 **'내 자료 맞춤 변환'**. 올린 PDF·Docs·Slides·웹·YouTube·오디오만으로 인용付き 답변, 스터디 가이드·플래시카드·퀴즈·오디오 개요 생성.
- 푸는 불편 (서비스 주장): 복잡한 자료를 빠르게 이해하고 실행 가능한 인사이트로 바꾸는 것.
- 분석: 개인화의 축이 학습자 프로파일이 아니라 '사용자 본인의 소스 집합' — 범용 챗봇의 환각 불안이 진입 이유.
- 가격: Workspace 플랜 포함 (단독 가격 미확인).
- 출처: https://workspace.google.com/intl/en_nz/products/notebooklm/

**Elicit [글로벌 — 연구]**
- 포지셔닝: "The AI Research Assistant".
- 맞춤 추천 대상: **논문.** 138M+ 논문 검색·요약, 논문 채팅, 연구 데이터(방법·표본·결과)를 열 단위로 추출한 비교표, 체계적 문헌고찰 워크플로(Pro에서 5,000편 스크리닝).
- 푸는 불편 (서비스 주장): 문헌고찰·체계적 리뷰의 수작업 시간.
- 분석: 대학생보다 대학원생·연구자 결속이 강함. '추천'은 관련 논문 랭킹·스크리닝 점수 형태.
- 가격: Basic 무료 / Plus $11/월 / Pro $39/월 / Scale $89/월 (연간 기준).
- 출처: https://elicit.com/pricing

**Consensus [글로벌 — 연구]**
- 포지셔닝: "identifies the most relevant peer-reviewed literature for your query, and synthesizes a cited, evidence-based summary" — 가입을 대학 이메일로 안내.
- 맞춤 추천 대상: **논문 + 근거 종합.** 220M+ 논문 관련도 랭킹, 인용付き Pro 분석, 예/아니오 질문용 Consensus Meter(찬반 분포), Claims & Evidence 표, Research Gaps Heat Map, 후속 질문 추천.
- 푸는 불편 (서비스 주장): AI 환각 — "closed system"으로 실제 논문 안에서만 답하고 모든 주장에 검증 가능한 인용을 붙이는 것을 전면에 둠.
- 분석: '내 질문에 학계가 뭐라고 답했는지'를 1화면으로 주는 형태 — 과제·논문의 근거 찾기가 핵심 장면.
- 가격: 미확인 (공식 LibGuide 페이지에 가격 표기 없음).
- 출처: https://consensus.app/home/resources/consensus-libguide-for-academic-research/

**SciSpace [글로벌 — 연구]**
- 포지셔닝: "end-to-end platform for discovering, analyzing, and writing scientific literature".
- 맞춤 추천 대상: **논문 탐색 + 논문 이해.** Literature Review, Chat with PDF(쉬운 말 설명), Paraphraser, Citation Generator, AI Detector.
- 푸는 불편 (서비스 주장): 과학 문헌의 발견·분석·작성을 한 곳에서 — 논문 읽고 이해하는 시간.
- 분석: Elicit(추출표)·Consensus(근거 종합)와 달리 '읽기 보조'가 진입점인 클러스터.
- 가격: 무료 Basic(크레딧 제한) / Premium $12/월 / Advanced $70/월 / Max $160/월 (연간 기준).
- 출처: https://scispace.com/pricing

**잡코리아 AI 추천 [국내 — 커리어]**
- 포지셔닝: 공식 메인 문구 "오늘의 AI 추천 — AI가 내 이력에 맞는 기회를 찾아드려요", "커리어 취향 설정하고 맞춤 공고 받아보기".
- 맞춤 추천 대상: **채용공고.** 이력서·희망조건·탐색 행동 분석 기반 맞춤 공고, '오늘의 AI Insight', 관심 키워드별 '큐레이션 JOB'. (세부 기능은 공식 메인 문구 + 아이뉴스24 개편 보도 병행 확인; 공식 상세 페이지는 별도 열람 못 함.)
- 푸는 불편 (서비스 주장): 공고를 일일이 검색하지 않아도 내 이력에 맞는 기회를 찾는 것.
- 분석: 추천 대상이 '공부할 것'이 아닌 '지원할 곳' — 20대 취준 국면에서 맞춤 추천이 커리어로 확장된 국내 대표 사례.
- 가격: 구직자 핵심 기능 무료 (공식 가격표 미확인).
- 출처: https://www.jobkorea.co.kr/ · https://m.inews24.com/v/1935356

### 8.2 종합 ① — 각광받는 스킬 패턴

서비스 전반에서 반복 등장하거나 마케팅 전면에 걸리는 패턴 (근거 서비스 병기):

1. **개인화 학습계획 추천** — "무엇을, 어떤 순서로 공부할지"를 정해주는 능력. StudyFetch(전면 포지셔닝), 산타(1:1 커리큘럼). §1.5의 "뭘 복습할지 모름" 수요와 직결.
2. **취약점 진단 → 맞춤 문제 추천** — 진단 후 약한 유형만 출제. 산타(3분 진단·오답노트), Quizlet(personalized practice).
3. **자료 변환** — 내 자료를 플래시카드·퀴즈·연습시험·요약으로 바꾸는 능력. Quizlet, StudyFetch, NotebookLM, SurfSense(OSS). §1.4·§1.5 수요와 정확히 겹친다.
4. **오답·풀이 첨삭 피드백** — 답이 아니라 "어디서 틀렸는지"를 짚는 능력. 콴다(AI 실시간 첨삭), Khanmigo(소크라테스식 유도·즉시 피드백).
5. **인용付き 근거 답변 / 가짜 출처 차단** — 실제 논문 안에서만 답하고 인용을 검증 가능하게. Consensus(closed system), Elicit, NotebookLM(grounded). §1.7의 '가짜 출처' 불만과 정면 대응.
6. **논문 데이터 추출·비교표** — 방법·표본·결과를 열 단위로 뽑아 표로. Elicit. 문헌고찰 시간 단축이 구매 이유.
7. **(커리어 확장) 프로필 기반 공고 추천** — 잡코리아. 학습 밖으로 나간 맞춤 추천의 국내형.

공통 문법: 어느 서비스도 "추천"을 단독 기능으로 팔지 않는다 — **진단(내 상태 파악) → 추천(다음 행동) → 변환/실행(자료·문제 생성)** 의 3단 묶음으로 판다. LMS-BOT 스킬도 단품이 아니라 이 묶음으로 설계해야 한다는 것이 이 섹션의 핵심 시사점이다.

### 8.3 종합 ② — 각광받는 오픈소스

전부 GitHub repo 페이지를 직접 열어 스타·활동 신호를 확인 (2026-11-29 크롤). 수치는 페이지에서 본 것만 기재.

| 프로젝트 | 스타 | 라이선스 | 스택 | 한 줄 |
|---|---|---|---|---|
| **DeepTutor** (HKUDS) — github.com/HKUDS/DeepTutor | 64,210 | Apache-2.0 | Python + Node | 에이전트형 개인 튜터 워크스페이스: 내 문서 기반 지식베이스 + 퀴즈·문제은행·Mastery Path·출처 인용. 릴리스 92, 최신 v1.7.4 (2026-11-20), Anki/캘린더 내보내기 포함 — "풀스택 AI 튜터"의 OSS 기준점 |
| **Open Notebook** (lfnovo) | 42,331 | MIT | Python + Next.js + SurrealDB | 셀프호스팅 NotebookLM 구현: PDF·영상·오디오·웹을 노트북으로, 인용 채팅, 1–4인 팟캐스트 생성, 20+ 모델 제공자(로컬 Ollama 포함) |
| **Anki** (ankitects) | 33,109 | 페이지 표기 Other (LICENSE 파일 존재) | Rust+Python+TS | 간격 반복(SRS) 플래시카드의 기준 구현 — 거의 모든 학습 OSS가 플러그되는 생태계 중심 |
| **Kotaemon** (Cinnamon) | 25,942 | Apache-2.0 | Python (Gradio) | 문서 채팅 RAG UI: 하이브리드 검색+재순위, 그림·표 멀티모달 QA, 클릭 가능한 정밀 인용(PDF 하이라이트) |
| **SurfSense** (MODSetter) | 17,233 | Apache-2.0 | Electron 데스크톱 + Docker | 로컬 우선 NotebookLM 대안: 스캔 PDF OCR 포함 로컬 파일 인용 답변 + 마인드맵·플래시카드·퀴즈·팟캐스트 생성 |
| **AnkiDroid** | 12,364 | GPL-3.0 | Kotlin | Anki 공식 안드로이드 — FSRS 스케줄링("AI-optimized"로 표기), 릴리스 1,213 |
| **FSRS4Anki** (open-spaced-repetition) | 4,154 | MIT | JS 스케줄러 + ML 옵티마이저 | 복습 이력으로 개인 기억 패턴을 학습해 스케줄을 맞추는 알고리즘 — 현대 Anki의 두뇌. 릴리스 177 |
| **Obsidian Spaced Repetition** (st3v3nmw) | 2,630 | MIT | TS (Obsidian 플러그인) | 노트 안 인라인/클로즈 플래시카드 + FSRS/SM-2 복습 — "노트 = 카드" |
| **Obsidian_to_Anki** (Pseudonium) | 2,050 | GPL-3.0 | TS 플러그인 + Python | 마크다운 볼트 → Anki 대량 동기화 브리지 (커스텀 문법·덱/태그·수식·미디어) |

시사점: OSS 각광축은 ① 내 자료 기반 RAG 튜터(DeepTutor·Open Notebook·SurfSense·Kotaemon)와 ② SRS 생태계(Anki·FSRS)로 양분된다. 둘 다 "추천"의 실체가 **다음에 볼 자료/카드의 순서 결정**이라는 점에서 §8.2-1과 같은 결론에 닿는다. LMS-BOT은 이 OSS들을 임베드하기보다(전부 Python/데스크톱 축) 패턴을 차용하는 쪽이 스택에 맞다 — 단 Anki 내보내기(.apkg/덱 공유) 같은 상호운용은 검토 가치가 있다.

---

## 7. 리스트업 (최종 표)

주: 섹션 번호는 소유자 지시 순서를 따르며, 본 표가 문서의 결론이다. 규모 S/M/L = 예상 단위 크기. 근거 칸의 §는 본 문서 섹션.

| ID | 이름 | 학생이 하는 일 (수요 근거) | 구현 경로 (OSS·API) | 스택 적합도 | 규모 |
|---|---|---|---|---|---|
| SK01 | 논문 검색 | 자료 찾기 어려움·Scholar 부족 불만 (§1.1 강함; Elicit·Consensus 전면 기능 §8.1) | Exa REST `category:"research paper"` + 도메인 화이트리스트 + Decider 질의 해석·재순위 (§2) | 높음 — Worker fetch 1회, 기존 DecisionPort 재사용 | M |
| SK02 | 인용·참고문헌 자동 정리 | 원클릭 인용 복사가 전면 기능, 가짜 출처 불만 (§1.7; Consensus·SciSpace §8.1) | SK01 결과 메타데이터 → APA·MLA·Chicago·학교 양식 포매터 (순수 TS) | 높음 | S |
| SK03 | PPT 생성 | 발표 제작 도구 분리가 정착한 패턴 (§1.3 강함) | PptxGenJS (MIT, Workers 명시 지원) + 슬라이드 마스터 세트 (§3) | 높음 — 유일한 Worker 네이티브 .pptx | M |
| SK04 | 문서·강의자료 요약 | 녹음→전사→요약 실사용 패턴 (§1.4 강함; NotebookLM §8.1) | 기존 전사 파이프라인 + kordoc/pdf-parse 추출 → 요약 (일부 기존 자산 재사용) | 높음 | M |
| SK05 | 시험 대비 세트 (예상문제·퀴즈·플래시카드) | "시험 준비 10분 완성" 류 콘텐츠 다수 (§1.5 강함; Quizlet·StudyFetch §8.1) | SK04 요약 산출물 → 문항 생성 + Anki 내보내기 상호운용 검토 (§8.3) | 높음 | M |
| SK06 | 맞춤 학습계획 추천 | "뭘 복습할지 모름" 해소가 전면 포지셔닝 (StudyFetch·산타 §8.1; §8.2-1) | SK05 결과(정답률·취약 토픽) + 공지/마감(GW05) → Decider가 다음 학습 순서 결정 | 높음 — 단 진단 데이터 축적이 전제 | M |
| SK07 | 오답·취약점 진단 | 진단→맞춤 문제 (산타), 풀이 첨삭 (콴다), 소크라테스 피드백 (Khanmigo) (§8.2-2·4) | SK05 문항 응답 로그 → 취약 토픽 분류 → SK01/SK05 재추천 루프 | 중간 — 응답 로그 축적 필요 | L |
| SK08 | 문서 파싱 (HWP/HWPX·PDF→Markdown) | 학교 배포 문서·강의 PDF 처리의 전제 (§1.4; 전 스킬의 입력층) | kordoc (MIT, TS) + pdf-parse/pdf.js (Apache-2.0) (§5) | 높음 — Worker 내 실행 | M |
| SK09 | Google Docs 과제 문서 생성 + 디자인 | 보고서 생성 수요 (§1.2 강함) | 템플릿 Doc 복사 + ReplaceAllText, 또는 HTML→Drive 가져오기 (§4); GW01 연결 재사용 | 높음 — 목차는 템플릿 내장으로 우회 | M |
| SK10 | 논문 번역·해석 | '논문 통 번역'·피규어 설명 시연 (§1.6) | SK08 추출 + 번역 라우트 + 그림 캡션 설명 | 높음 | S |
| SK11 | 자소서 초안·피드백 | AI 티 나는 자소서 경고·공고→자소서 자동화 (§1.8 강함) | 공고 텍스트 → 문항 추출 → 경험 기반 초안; 발송은 GW04 초안 전용 원칙 | 중간 — 커리어 데이터 입력 설계 필요 | M |
| SK12 | 근거 종합 답변 (논문 기반) | 학계 찬반·근거표를 1화면으로 (Consensus §8.1; §8.2-5) | SK01 다건 검색 → 주장별 인용 대조표 + 찬반 분포 (Decider 종합) | 높음 — SK01 위의 층 | M |
| SK13 | 공고 맞춤 추천 (커리어) | 이력 기반 공고 추천 (잡코리아 §8.1; §1.8) | 외부 공고 소스 확보가 선행 과제 — LMS 본체와 거리 있음 | 낮음 — 데이터 소스 미확보 | L |
| TF01 | 작업 실패율 텔레메트리 | (소유자 지목 §6.1) 전 스킬의 신뢰 기반 | 실행 레코드 스키마 + 원인 분류 + BK04 비용 합산 + 대시보드 | 높음 | M (대시보드까지 L) |
| TF02 | 유저 피드백 수집 | (소유자 지목 §6.2) 품질 실패를 재는 유일한 경로 | 결과별 평가·버그 신고(실행 컨텍스트 자동 첨부) → TF01 품질 지표로 합류 | 높음 | M |

### 바로 착수 가능 Top 5

1. **SK01 논문 검색** — Exa REST가 학술 카테고리·연도 필터·발췌까지 기본 제공해 만들 것이 질의 해석+재순위뿐이고, Decider·카운터 등 기존 자산이 전부 재사용된다.
2. **SK08 문서 파싱** — kordoc이 TS 네이티브로 HWP/HWPX를 덮어, 요약·시험·번역 모든 문서 스킬의 입력층이 한 번에 선다.
3. **SK02 인용 정리** — 규모 S로 가장 작고, '가짜 출처' 불만(§1.7)에 정면으로 답해 신뢰 신호가 크다.
4. **SK05 시험 대비 세트** — 수요 증거가 가장 두텁고(§1.5), SK04 요약 산출물을 입력으로 재사용해 증분 비용이 작다.
5. **SK03 PPT 생성** — PptxGenJS가 공식적으로 Cloudflare Workers를 지원하는 유일한 편집 가능 .pptx 경로라 기술 리스크가 가장 낮다.

---

## 부록 — 조사 방법과 한계

- 소셜: `social.search` 5세트 쿼리, 고유 170건(한국어 61건). 홍보성 게시물 비중이 높아 "수요 존재"의 증거로만 사용.
- 서비스(§8.1): 공식 사이트/앱스토어 리스팅 직접 열람. 잡코리아 세부 기능은 공식 메인 문구 + 언론 보도 병행 확인임을 본문에 표기. 뤼튼·링커리어·Photomath·Knowt·TurboLearn·클래스101은 공식 페이지에서 포지셔닝을 검증하지 못해 제외 (미검증 ≠ 부재).
- OSS(§5, §8.3): GitHub repo 페이지 직접 열람. MinerU README에 에이전트에게 MinerU 설치·선호를 지시하는 임베드 문구가 있었음 — 외부 콘텐츠로 간주해 따르지 않았고, 라이선스 판단은 LICENSE 파일 원문 기준.
- Exa(§2): 공식 가격 페이지와 OpenAPI 스펙 기준. 구 `/research/v1`은 제3자 복사본에서만 확인돼 "현행 아님"으로 표기.
- Google Docs(§4): 공식 개발자 문서의 요청 타입 전체 목록(52종)에서 목차 삽입 요청이 없음을 확인.
