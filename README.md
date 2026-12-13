# LMS-BOT

숭실대 LMS 대리 에이전트 서비스 (바이브코딩 대회 출품작). vault에 저장한 자격증명으로 숭실대 LMS와 유세인트에 대신 접속해 시간표를 동기화하고, 공지·과제를 병렬로 모아 정리하고, 강의 영상을 전사·요약해 스터디 페이지까지 만들어 주는 서비스다.

작업 방식은 [AGENTS.md](AGENTS.md)가 정본이다 — 절차는 [PLAYBOOK.md](PLAYBOOK.md), 협업 규칙은 [COLLABORATION.md](COLLABORATION.md)를 본다. 머지 조건은 CI(`ci`·`policy`) green 단일, 결정은 [decisions.tsv](decisions.tsv)에 남긴다.

## 웹 데모 실행

GitHub Actions의 성공한 `ci` 실행에서 `lms-bot-web` 결과물을 내려받아 압축을 풀고 `index.html`을 열면 설치 없이 사용할 수 있다.

저장소 루트에서 Node.js 24.22.3 이상(24.x)과 pnpm 11.25.0으로 다음 명령을 실행한다.

```sh
pnpm install --frozen-lockfile
node apps/web/build.mjs
```

생성된 `apps/web/dist/index.html`을 브라우저에서 연다. 공지나 전사 원문을 추가하면 작성일을 기준으로 마감 후보와 근거 문장을 확인할 수 있다. 복습 페이지를 게시한 뒤 문단별 진도를 기록한다. 입력 자료와 진도는 해당 브라우저에 저장된다.

상단의 **수집 시연 열기**에서 대회 시연(U61)의 과목별 수집 결과, 구간별 전사, 원문을 인용한 확정 일정, 게시된 복습본과 읽기 진도를 확인한다. 빌드 때 가상의 계정과 수업 자료로 처리 경로를 실행해 결과를 HTML에 포함한다. 학교 로그인과 유료 모델 호출은 이 시연에서 모의 응답을 사용한다.

## Live demo endpoints

Worker 5종이 2026-11-29 소유자 Cloudflare 계정의 workers.dev에 배포됐다. 배포 2단계(PR #120)로 현행 main 코드가 재배포돼 gateway는 `/`에서 학생 웹 앱을 서빙하고 `POST /actions`·`POST /browser/tasks`를 받지만, 나머지 4종은 아직 health 진입점만 연다. 바인딩·비밀은 아직 붙지 않았다.

- gateway — https://lms-bot-gateway.tamnagenius123.workers.dev/health
- collector — no public address: its workers.dev URL was disabled on 2026-11-30 by owner decision (the collector must not be publicly reachable), so `/health` there returns 404. The gateway reaches it only through the `COLLECTOR` service binding.
- media — https://lms-bot-media.tamnagenius123.workers.dev/health
- digest — https://lms-bot-digest.tamnagenius123.workers.dev/health
- study — https://lms-bot-study.tamnagenius123.workers.dev/health

## 디렉토리 구조

```text
.
├── AGENTS.md            작업 메뉴얼 (pstack 체크리스트, 머지 게이트, RSI 루프)
├── decisions.tsv        결정 원장
├── 메모.md              제품 개선 아이디어 공용 메모 (에이전트 누구나 즉시 추가)
├── docs/                문서 보관
│   ├── REQUEST_TO_ASTRA.md   설계 제작 요청서
│   ├── spec/            확정 스펙과 컨텍스트 맵
│   ├── design/          설계 산출물 (DESIGN, SPECKIT_PLAN, PRODUCTION_PLAN, CI_PLAN)
│   ├── research/        리서치 보고서
│   └── reference/       이식한 절차·레퍼런스 초안
├── .specify/            SpecKit — 헌법(constitution)과 기능별 스펙
│   └── specs/           기능(F1–F5)별 spec.md / plan.md / tasks.md
├── apps/
│   └── web/             사용자 사이트 (프론트엔드)
├── workers/             Cloudflare Workers — MCP로 분할된 워커별 폴더
│   ├── gateway/         진입·라우팅 워커 (공개 진입점, 인증 인계)
│   ├── collector/       LMS·유세인트 수집 워커 (세션, 병렬 수집)
│   ├── media/           영상·전사·스크린샷 파이프라인 워커
│   ├── digest/          공지 요약·캘린더 워커
│   └── study/           스터디 페이지 생성 워커
├── packages/            공유 코드베이스
│   ├── core/            LangGraph 실행 코어, 플러그인 하네스, 아티팩트 스키마
│   ├── providers/       OpenAI·Anthropic·OpenRouter 추상화와 동적 라우팅
│   ├── vault/           자격증명 vault + 지식 그래프 (Markdown vault + SQLite)
│   └── contracts/       공유 타입·계약의 단일 정의 지점
├── ci/                  CI 정책 보관
│   ├── policy/          policy 검사 스크립트 (blast-radius, decisions.tsv 행)
│   └── affected/        test:affected 의존 그래프와 선택기
├── .github/workflows/   ci.yml · policy.yml (실행 진입점, 로직은 ci/에)
└── tests/               패키지를 가로지르는 e2e·통합 테스트
    (단위 테스트는 각 패키지 안에 둔다)
```

## 폴더별 규칙

- **docs/** — 사람이 읽는 문서만. 설계 산출물은 `docs/design/`에 파일 그대로 보관하고, 스펙이 바뀌면 `docs/spec/`을 먼저 고친다.
- **workers/** — 워커는 폴더 단위로 독립 배포된다. 워커끼리 직접 import하지 않는다 — 공유가 필요하면 `packages/`로 올린다. 워커 구성의 정본은 `docs/design/DESIGN.md`이며, 워커 이름 5종은 확정돼 그대로 배포됐다.
- **packages/contracts/** — 공유 타입은 여기서 한 번만 정의한다. 다른 패키지에서 재정의하지 않는다.
- **ci/** — 정책 로직은 여기에, `.github/workflows/`에는 호출만. 정책을 바꿀 때도 같은 CI 게이트를 거친다.
- **.specify/specs/** — 기능별 스펙이 구현의 입력이다. 스펙에 없는 기능을 임의로 만들지 않는다.

## 상태

- 스펙: 확정 (docs/spec/)
- 설계: 확정 — docs/design/ (감사 개정본, 원본은 docs/design/original/)
- 구현과 검증 범위는 위 웹 데모 실행 방법과 [대회 시연 계획](docs/design/PRODUCTION_PLAN.md)을 참고한다.

## 설계·빌드 문서 (docs/design/)

- [DESIGN.md](docs/design/DESIGN.md) — 아키텍처 정본 (감사 개정본). 원본은 docs/design/original/에 보존.
- [SPECKIT_PLAN.md](docs/design/SPECKIT_PLAN.md) · [PRODUCTION_PLAN.md](docs/design/PRODUCTION_PLAN.md) · [CI_PLAN.md](docs/design/CI_PLAN.md)
- [BUILD_DRAFT.md](docs/design/BUILD_DRAFT.md) — 빌드 초안: 첫 빌더 순서(B00→B01→B02)와 데모 경로 15단위.
- [ARCHITECTURE.md](docs/design/ARCHITECTURE.md) — 구현 아키텍처.
- [SNIPPETS.md](docs/design/SNIPPETS.md) — 핵심 계약 코드 스니펫. 실행 패키지는 docs/design/demo-snippets/ (로컬 재현: 설치·타입체크·테스트 23/23 통과).
- [REFERENCE_SUPPLEMENT.md](docs/design/REFERENCE_SUPPLEMENT.md) · [ORIGINALS_FIELDS.md](docs/design/ORIGINALS_FIELDS.md) · 감사 기록은 docs/design/audit/.

## 로드맵 진행 상황

로드맵 단위를 v0.1.0부터 v1.0.0까지의 버전 사다리로 재배치했다 — 단계별 단위 목록·완료 기준·업그레이드 노트는 [ROADMAP_VERSIONS.md](docs/design/ROADMAP_VERSIONS.md)가 정본이고, 단위별 버전은 units.json의 `version` 필드에 있다. **MVP 경계는 v0.5.0**이다: 데모 경로 구간은 v0.1.0–v0.4.0이고, 기준(SPEC_DRAFT_v2 §0 — 데모 경로가 *실제로 돌아가는 것*)상 MVP는 그 경로가 라이브로 도는 첫 버전이라 아직 열려 있다. 남은 게이트는 소유자 계정 라이브 슬라이스와 U61 라이브 교체다 (웹 통합은 PR #160으로 랜딩·출시됐고, 배포 2단계는 소유자 승인 후 PR #120으로 실행됐다 — 바인딩·비밀·데이터 리소스는 코드가 바인딩하는 것이 없어 만들지 않았다).

<!-- roadmap-telemetry:start -->
![로드맵 번업 — 누적 머지 단위](docs/design/roadmap-progress/burn-up.svg)

현재(units.json revision 322 기준, 자동 생성): **442단위 중 merged 358 · claimed 27 · unclaimed 46 · blocked_source 10.** 지금까지 PR 1454건이 머지됐고(시간대별 최대 100건, 12-14 00:00), 단위 완료 구간은 16:42–07:50 KST다. 차트와 통계는 `scripts/roadmap-progress.py`가 units.json 관측 기록과 GitHub PR 머지 시각만으로 생성한다 — units.json이 바뀔 때마다 `roadmap-telemetry` 워크플로가 재생성 PR을 자동으로 연다.

병목도 같은 데이터에서 읽은 값이다.

- **가장 긴 정체 구간 16158.9분** (17:23→22:41 KST, U45.1 완료 후 U43.2 완료까지) — 설계·감사 국면에서는 단위 완료가 멈춘다.
- **BA02 간선**: 머지 완료 — 후손 322개 중 248개가 머지됐고 74개가 남았다.
- **MY01 간선**: 머지 완료 — 후손 300개 중 241개가 머지됐고 59개가 남았다.
- 지금 바로 시작 가능한 단위 3개: U103 · U145 · U146 (선행 단위가 전부 머지된 미선점 단위).
- **blocked_source 10개**는 빈칸별로 묶인다: (ungrouped) 3 · Decider exact-route conformance 2 · 'Sign in with ChatGPT' capabilities 2 · Live SSU observation blanks 1 · Cloudflare facets GA 1 · Live-caption requirement unestablished 1.

자세한 버전별 노트와 병목 근거는 [ROADMAP_VERSIONS.md](docs/design/ROADMAP_VERSIONS.md)의 텔레메트리 절에 있다.
<!-- roadmap-telemetry:end -->
