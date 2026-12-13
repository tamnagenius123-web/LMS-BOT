# Cloudflare 호스팅 준비 (DEPLOY_PREP)

상태: 준비 문서 — 작성 시점에는 실제 프로비저닝·배포를 하지 않았다. 이후 2026-11-29 소유자 승인으로 첫 배포(Worker 5종, health 범위)가 실행됐다 (§6·§7 참조).
확인일: 2026-11-29 (뮤즈 실측).

## 1. 계정 (확인됨)

- 소유자 본인 Cloudflare 계정 (DESIGN §13.1 소유자 답 1). 커넥터 토큰 상태 `active` 실측, 계정에 기존 `agent-workroom` Worker와 Workroom용 D1 2개가 있고 LMS-BOT 리소스는 아직 없다 — 이름 충돌 없음.
- 쓰기 경로 확정됨: 소유자가 기존 토큰 권한을 직접 편집해 Workers 쓰기를 포함시켰고, 계정 토큰 active·Workers Scripts Write를 실측했다. 토큰 값은 레포·문서·로그 어디에도 쓰지 않는다.

## 2. 지금 있는 것

| 대상 | 상태 |
|---|---|
| Workers 5종 (gateway·collector·media·digest·study) | 패키지 + `wrangler.toml` 골격 (name·main·compatibility_date만, 바인딩 없음). 진입점은 `/health` 수준 — collector는 세션·시간표·수집 모듈을 품지만 HTTP 표면은 health만 |
| `apps/web` | 골격 (index.html + main.ts). 빌드·배포 배선 없음. UI 기획이던 PR #6(「조간」 v2)은 소유자 결정으로 2026-11-29 폐기·종료됐다 — UI 정본은 docs/design/CONTRACT_CLAUDE_UI.md, 후계 방향은 같은 날 19:59 KST 소유자 결정(v3 워크스페이스) |
| 설계 목표 토폴로지 (DESIGN §2·§10) | 7개 서비스 표기는 errata다 — 정본은 **5 Worker 분할**이며(ADDENDA_SUPPLEMENT §3, DESIGN §2 정정 노트), knowledge(R2 vault·그래프 투영)와 유저별 Node 컨테이너 호스트는 패키지가 없는 보류 설계 항목으로 게이트웨이 모듈에 집계된다 |

## 3. 배포 시점에 만들 리소스 (idempotent resource graph, DESIGN §10-5)

- R2 버킷 `lms-bot-vault` (private) — 원본·미디어 객체. 공개 액세스 금지.
- Durable Objects (SQLite-backed) — 유저별 상태·인덱스·세션·계량. 클래스 정의는 해당 단위에서.
- Service bindings — web → gateway → 도메인 서비스들. 순환 바인딩은 리소스 생성으로만, 동기 호출 순환 금지.
- (컨테이너 단위 확정 후) 유저별 실행 컨테이너 이미지 — 배포당 핀 1개 (DESIGN D12).

## 4. 비밀 (이름만 — 값은 wrangler secret / 볼트 경로로만)

- 마스터 키 자료 (자격증명 envelope·세션 보호) — Worker secret.
- `OPENAI_API_KEY` (테스트 실행·일반 모델 경로 Terra), `OPENROUTER_API_KEY` (STT + Decider — Perplexity `perplexity/pplx-decider-v1.3`, OpenRouter Decisions API; DECIDER_SKILL §0) — 소유자 키, 볼트 보관본이 원본.
- GitHub 배포 워크플로 자격증명 — 신뢰 워크플로(main push 소비)만. PR 코드에는 절대 닿지 않는다 (DESIGN §10-3).

## 5. 릴리스 흐름 (DESIGN §10 그대로)

1. main push → 전체 결정적 스위트 + 릴리스 매니페스트 (Git SHA·계약 버전·번들 다이제스트).
2. 신뢰 배포 워크플로가 그 실행을 검증하고 배포. 데모 범위: 스테이징 없음, main에서 직접.
3. 순서: 저장소 확장(expand-only) → 제공자·도메인 서비스 → 오케스트레이터·컨테이너 → web.
4. 5개 Worker health·버전 readback 전부 통과한 뒤에만 release-available 기록. (7개 서비스 표기는 errata — ADDENDA_SUPPLEMENT §3.) 실패 시 활성화 중단 + 이전 호환 릴리스 복원 (코드 롤백은 데이터 마이그레이션을 되돌리지 않음).

### 지정 계정 담당자의 학생 화면 인수 시험

배포 담당자가 확인한 활성 게이트웨이 Worker 버전 UUID로 아래 명령을 실행합니다.

```sh
node scripts/run-student-browser-acceptance.mjs --version <worker-version-uuid>
```

로컬 체크리스트에서 학생 사이트를 열고 지정 계정으로 직접 학교 인증을 진행합니다. 수집 후 본인 시간표에서 과목 공지 원문을 열고, 같은 과목에 테스트용 노트를 저장한 뒤 새로고침하여 본문을 다시 확인합니다. 각 단계에서 관찰한 결과를 선택하고 JSON을 내려받습니다. 다음 단계의 전제 조건이 준비되지 않았으면 해당 단계에서 대기 또는 중단으로 기록합니다. 결과에는 선택한 버전과 단계별 상태·시각만 들어갑니다.

### 도메인 워커 저장소 인수 (#815)

게이트웨이의 DIGEST·STUDY·MEDIA 서비스 바인딩은 각 워커의 named entrypoint를 선택합니다. 도메인 워커를 게이트웨이보다 먼저 배포하고 공개 기본 URL에는 health만 열려 있는지 확인합니다. 기존 VAULT 버킷을 사용하며, 배포 담당자가 D1을 승인하면 각 대상 Wrangler 설정에 `[[d1_databases]]`로 바인딩 이름 `DOMAIN_DB`, 실제 데이터베이스 이름·ID, `migrations_dir = "../../packages/vault/migrations/domain-d1"`를 지정합니다. D1 바인딩 활성화 전에 승인된 DB에 마이그레이션을 적용합니다.

감사 기록은 설정한 D1에 저장하고, D1이 없으면 기존 VAULT를 사용합니다. 가동 중인 워커의 감사 백엔드를 바꿀 때는 이전 요청의 재실행을 방지하도록 기존 승인·완료 기록을 이관한 뒤 전환합니다. 학습 페이지 진행 저장에는 D1 또는 동기 SQL 포트가 필요합니다. 담당자는 게이트웨이와 내부 도메인 읽기 결과를 #764에 기록합니다. 유료 모델·음성 작업의 활성화에는 학생별 연결과 승인된 예산 정책이 별도로 필요합니다.

이미 named 도메인 진입점이 있는 환경에서는 게이트웨이의 `DomainModelEntrypoint`와 `DomainSpeechEntrypoint`를 먼저 제공하고 digest·study의 `DOMAIN_MODEL`, media의 `DOMAIN_SPEECH`를 연결합니다. 새 환경에서는 도메인 health와 저장소 진입점을 먼저 올린 뒤 두 RPC 바인딩을 활성화합니다. 학생별 Secret DO 안의 `registerDomainPaidPolicy`가 승인한 작업·유효기간·BYOK 경로·가격·예산을 기록합니다. 이 함수의 입력은 운영자가 승인한 값이며 서비스 바인딩 자체는 지출을 승인하지 않습니다. #764에 권한 없는 읽기·과금 거부와 실제 바인딩 검증 결과를 남깁니다.

## 6. 첫 배포 전에 남은 결정·작업

- [x] 배포 토큰 경로 확정 — 소유자가 기존 토큰 권한을 직접 편집해 Workers 쓰기를 포함 (계정 토큰 active·Workers Scripts Write 실측).
- [x] 공개 주소 — `*.workers.dev`로 확정. 서브도메인은 기존 `tamnagenius123`.
- [ ] knowledge 서비스와 컨테이너 호스트 단위 (설계 U05–U07) — 없어서 첫 배포는 5 Worker의 health 수준 데모로 한정해 실행했다 (2026-11-29, 전 워커 /health 200).
- [ ] GitHub Actions 배포 워크플로 파일 자체 (이 준비에는 미포함 — 배포 승인과 함께 별도 단위).
- [x] web 빌드 배선 + 후계 UI 구현 — Vite 전제는 채택되지 않았고 `apps/web/build.mjs`(esbuild)로 배선됐으며, gateway 서빙(PR #144)과 4옵션 UI 출시(PR #160, 운영 기본값 c)까지 랜딩됐다 (2026-11-30 확인). PR #6 「조간」의 폐기·종료는 그대로다.

## 7. 이 준비가 하지 않은 것

이 준비 자체는 리소스 생성 0, 배포 0, 비밀 등록 0, DNS 변경 0이었다. 이후 첫 배포가 별도 단위로 실행됐다: Worker 5종 workers.dev 배포 (health 범위, 바인딩·비밀·D1/R2 없음), 전 워커 /health readback 200 — 기록은 decisions.tsv 2026-11-29 20:03 KST 행.

## Token route (recorded 2026-11-29)

The first deployment ran on a broad account token. The standing route is now narrow, purpose-split tokens (names and ids only — values live in the owner's secure store, never in this repo):

- **Deploy token** — "LMS-BOT deploy (lms-bot workers only)", id `4b6da2ddfefa803c0c504a20fbe80fd2`. Scope: account-level Workers Scripts Read + Write only (2 permission groups; no billing, no token issuance, no DNS, no D1/KV). Proven 2026-11-29: a `wrangler deploy` of lms-bot-gateway succeeded with only this token and /health returned 200. Per-script-name scoping was rejected by the Workers services API ("No access to the specified service"), which is why the scope sits at account level for the Scripts groups.
- **Contributor token** — "LMS-BOT contributors (lms-bot workers only)", id `52b1c709063d465738039b26da410534`. Scope: Read + Write on exactly the five lms-bot-* scripts. Issued for the contributor's deploys.
- **Broad token** — "quiet-firefly-59e1" (~398 permission groups, incl. Billing Write and Account API Tokens Write) still exists on the account. Revoking it is an owner decision and has not been taken.
- **Connector state** — the custom.cloudflare connector still authenticates with the broad token. Swapping it to the deploy token awaits the owner pasting the deploy-token value into the secure entry card (sent 2026-11-29). After the swap, connector-based D1/KV/token-admin operations stop working; Workers Scripts read/write (including the agent-workroom Worker) keeps working. Day-to-day Workroom and Socratic AI work does not use this token at all.

**Correction (2026-11-29 21:06 KST):** the owner decided the connector swap is NOT needed. Deployments already run on the deploy token; the connector keeps the broad token, which is harmless while that token remains on the account. The swap becomes necessary only if the owner later decides to revoke the broad token. The paste-pending item above is therefore closed, not pending.

**Broad-token revocation (2026-11-29 21:15 KST):** the owner decided NOT to revoke the broad token. It stays on the account; the revocation question is closed, not pending.

## 8. 배포 2단계 실행 기록 (2026-11-29)

- **승인**: 소유자가 2026-11-29 23:53 KST 채팅에서 명시 승인했다 ("배포 2단계 승인 — 준비해서 진행해"). 실행 주체는 뮤즈, 배포 기준 커밋은 실행 시점의 main `8b153619` (PR #117 머지 직후)다.
- **배포 결과**: 다섯 Worker 전부 `wrangler deploy` 성공 (2026-11-29 23:55–23:56 KST, workers.dev).

| Worker | Version ID |
|---|---|
| lms-bot-gateway | `8ed020a7-6f13-4b98-8f32-efc56f6a7e44` |
| lms-bot-collector | `785a7b4d-4df4-464b-b487-8462841e7f62` |
| lms-bot-media | `20820628-a54a-4605-843d-e575e2091f9d` |
| lms-bot-digest | `8be898a9-c02c-475a-94bb-4d1de26e5d6d` |
| lms-bot-study | `ce8b7d18-ea48-4dd4-b739-75f3947c0ea0` |

- **검증 (실측 readback)**: 전 워커 `GET /health` → 200. gateway `POST /actions` 정상 envelope → 200 `{ok:true}` (ping 디스패치), malformed envelope → 400 `bad_request`. gateway `POST /browser/tasks` Origin 없음 → 403 `permission_denied`, Origin 일치·세션 쿠키 없음 → 401 `unauthenticated`. collector 미존재 경로 → 404 (코드 의도대로). 배포 설정 readback: 전 워커 bindings `[]`, compatibility_date `2026-11-29`.
- **진입점 인벤토리 (배포 기준 코드)**: gateway = `GET /health` + `POST /actions` + `POST /browser/tasks`. collector·media·digest·study = `GET /health`만, 그 외 경로는 전부 404다.
- **리소스 생성: 없음.** §3의 계획(R2 `lms-bot-vault`, Durable Objects)과 현재 코드가 어긋난다. 다섯 `wrangler.toml` 모두 바인딩 선언이 없고, workers·packages 어디에도 DO 클래스 export·D1·KV·R2 참조가 없으며, gateway의 `BrowserAuthEnv` 포트(`APP_SESSIONS`·`BROWSER_TASKS`·`BROWSER_ADMISSION`·`BROWSER_AUDIT`)는 구조적 인터페이스일 뿐 레포 안에 구현체가 없어 배포 시점에 바인딩할 대상이 존재하지 않는다. 배포 규칙(코드의 바인딩 기대가 기준)에 따라 리소스 생성은 처음 바인딩하는 단위로 미루고, `lms-bot-vault`는 계획에 예약된 이름으로만 남긴다. 다른 프로젝트(agent-workroom)의 리소스는 건드리지 않았다.
- **비밀 등록: 없음.** 현재 Worker 코드가 읽는 비밀 env가 없다. §4의 `OPENAI_API_KEY`·`OPENROUTER_API_KEY`·마스터 키 자료는 아직 Workers 코드에 소비자가 없다 (볼트·KeyVaultPort는 Node 런타임 패키지 쪽이다). 소비 코드가 랜딩되는 단위에서 함께 등록한다.
- **웹 제외**: `apps/web`는 main에 서빙 배선(wrangler assets 바인딩·Pages 설정)이 없어 이번 단계에 포함하지 않았다. 브라우저로 접속하는 제품 사이트는 웹 통합 랜딩 이후다.
- **라이브 슬라이스까지 남은 것**: (1) 웹 통합 랜딩 + 서빙 배선, (2) gateway 포트의 구현체(세션·작업 저장소 단위)와 그때 필요한 리소스·바인딩 생성, (3) 비밀 소비 코드 랜딩 시 §4 비밀 등록, (4) 소유자 계정 라이브 슬라이스 실행 자체.

## 9. 배포 3단계 실행 기록 (2026-11-30)

소유자 승인: 배포 단계 실행 승인 2026-11-30 09:04 KST, 새로 클론한 트리의 빌드·배포 실행 승인 09:08 KST. 배포 기준 커밋은 워커 5종 최초 배포 시 main `120d8202`, gateway 재배포 시 main `8a7a619e`(수정 PR #468 머지)다.

### 9.1 리소스 실측

| 리소스 | 상태 |
|---|---|
| R2 버킷 `lms-bot-vault` | 존재(1단계 생성 2026-11-30T00:07:33Z), 이 단계에서 목록으로 재확인 |
| `lms-bot-collector` | 배포, 버전 `9530a894-b0fe-4190-900e-83fbf404ac8a`, 바인딩 없음 |
| `lms-bot-media` | 배포, 버전 `6f36ee5b-3190-47d6-8bd9-cd1a4156c258`, VAULT(R2 `lms-bot-vault`) |
| `lms-bot-digest` | 배포, 버전 `92cd4be4-f08a-4fa5-8edc-3af48cedc1c0`, 바인딩 없음 |
| `lms-bot-study` | 배포, 버전 `ac5d87a3-d16b-45ef-a68f-13fb6d258fa7`, 바인딩 없음 |
| `lms-bot-gateway` | 최초 배포 버전 `6d13f0d1-6592-48f5-a632-af5b645d4366` → 수정 후 재배포 버전 `f1b6a35d-7c72-4339-8a21-a8b4bbd8c18a`. 바인딩: USER_RUNTIME(DO, 마이그레이션 v1 `new_sqlite_classes` 적용)·VAULT(R2)·서비스 바인딩 COLLECTOR·MEDIA·DIGEST·STUDY |

### 9.2 스모크에서 드러난 결함과 수정

최초 배포본 스모크에서 `POST /actions`가 항상 `403 audit_unavailable`로 실패했고, 형식이 맞는 세션 쿠키가 있어도 `/browser/tasks`가 `503 browser_unavailable`로 실패했다. workerd 로컬 재현으로 원인을 확정했다: `UserRuntimeDO`가 일반 클래스라 Workers RPC 스텁 호출이 `extends DurableObject` 요구 때문에 전부 던져졌다. BA16은 Node에서 직접 메서드 호출로만 검증돼 온 터라 실제 바인딩이 생기기 전에는 드러나지 않았다. 수정은 PR #468(머지 `8a7a619e`)이다: 일반 구현 클래스는 그대로 두고 `DurableObject` 서브클래스가 같은 RPC 표면을 실제 DO 스토리지 위의 구현에 위임하는 구성으로 배포하며, 배포 클래스명과 마이그레이션 v1은 바꾸지 않았다.

### 9.3 비밀 등록 연기 (측정 근거)

이 단계에서는 어떤 워커에도 비밀을 등록하지 않았고, `wrangler secret list`로 5종 전부 빈 목록임을 확인했다. 근거는 측정이다: 배포된 워커 코드는 `OPENAI_API_KEY`·`OPENROUTER_API_KEY`·마스터 키 환경변수를 읽지 않는다. 그 이름들이 등장하는 곳은 `tests/`의 Node 측 라이브 체크 스크립트뿐이며, 그쪽은 실행 시점에 커넥터 서로게이트를 쓴다. `packages/vault`의 `masterKeyFromEnv`는 정의와 테스트만 있고 프로덕션 호출자가 없으며, 도메인 워커가 쓸 환경변수 비밀 제공자 포트(DO 기반)는 아직 랜딩되지 않았다. §4·§8의 "소비 코드가 랜딩되는 단위에서 함께 등록한다"는 원칙에 따라 등록은 그 포트가 랜딩되는 단위에서 함께 수행한다. 키 파일은 이 단계에서 열지 않았다.

### 9.4 최종 스모크 (gateway 버전 `f1b6a35d` 기준)

| 확인 | 결과 |
|---|---|
| `GET /health` × 5 (gateway·collector·media·digest·study) | 전부 200 |
| `POST /actions` ping (신규 requestId) | 200 `{ok:true}` — 감사 행이 DO에 커밋됨 |
| 동일 요청 재전송 | 200 — 저장된 감사 행에서 응답(핸들러 재실행 아님) |
| 같은 requestId·다른 userId 재전송 | 403 `request_conflict` — 저장 행을 읽어 비교한 증거 |
| `POST /browser/tasks` Origin 없음 | 403 `permission_denied` |
| Origin 일치·세션 없음 | 401 `unauthenticated` |
| Origin 일치·형식이 맞는 세션 쿠키 | 401 `unauthenticated` — DO의 readSession 읽기가 실제로 수행된 뒤의 판정(수정 전에는 503) |

### 9.5 남은 것

라이브 슬라이스(DP03 웹 라이브 읽어오기, 소유자 계정 실증), 비밀 제공자 포트 랜딩과 그 단위에서의 비밀 등록, §6의 소유자 잔여 단계(도메인·Access·소유자 계정 D1)는 그대로 열려 있다.

### 9.6 DP03 게이트웨이 세션 배선 랜딩 (2026-11-30, PR #502)

§9.5가 열어 둔 라이브 슬라이스의 게이트웨이 쪽 결함이 실측으로 확정됐다: 프로덕션 게이트웨이의 `GET /api/student/overview`가 모든 호출자에게 `503 {"status":"unavailable"}`를 돌려주고 있었다. 핸들러 자체는 주입된 포트로 검증돼 있었지만(tests/student-overview.test.ts) 진입점이 원시 env를 그대로 넘겼고, 세션 저장소는 USER_RUNTIME Durable Object 안에만 존재한다(BA16/BA17). PR #502(머지 `009f1f5f`)가 이를 닫았다.

- 진입점이 브라우저 태스크 표면과 같은 우선순위로 세션 포트를 해석한다(`resolveOverviewEnv` — 주입 우선, 아니면 USER_RUNTIME).
- 핸들러의 확인 순서가 상태별로 정렬됐다: 세션 저장소 없음 503 → 세션 없음·만료 401 → `read-source` 권한 없음 403 → 읽기 모델 소스 미바인딩 503(세션 검증 뒤). 양쪽 포트가 모두 주입된 기존 동작은 변하지 않는다.
- `apps/web/index.html` 메타 설명에서 문서 전체를 "(데모 데이터 · 합성)"으로 규정하던 문구를 제거했다. 기본 경로는 라이브 학생 워크스페이스이고(LIVE-01B), 합성 워크스페이스는 `?mode=preview`에서 스스로를 표시한다.
- 검증은 CI 기준이다(이 환경에서는 신선한 클론의 로컬 실행이 차단됨): PR #502의 ci·policy 그린, 머지 후 main 푸시 ci의 ALL 스위트 그린. 신규 스위트 `tests/student-overview-wiring.test.ts`가 USER_RUNTIME 바인딩만으로 세션이 해석되는 경로를 고정한다.

남은 경계는 셋이다. (1) STUDENT_OVERVIEW의 프로덕션 소스 — 수집기의 커밋된 시간표 읽기 모델인데 그 OBJECTS 포트에는 아직 R2 어댑터가 없다(env-provider 단위). 검증된 세션은 이제 입구가 아니라 이 경계에서 정직한 503을 받는다. (2) 게이트웨이 재배포 — 이 기록 시점의 프로덕션 워커는 아직 PR #502 이전 코드라, 재배포 전까지 라이브 응답은 기존의 일괄 503 그대로다. 재배포에는 신선한 클론에서 게이트웨이 빌드를 실행하는 승인이 필요해 이 패스에서는 실행하지 않았고, 재배포 뒤 스모크(무쿠키 401 확인 포함)를 이 절에 덧붙인다. (3) 소유자 계정 실증은 여전히 소유자 단계다.

재배포 확인 (2026-11-30 10:25 KST — 이 레인이 수행하지 않았고 관측으로 확인했다): 프로덕션 게이트웨이가 PR #502를 포함한 현재 main으로 재배포된 상태다. 스모크 결과: `GET /health` 200; `GET /` 200 · 1,607,255 bytes · sha256 `ce1954d4…` (교체 전 1,143,167 bytes · `1e6b0e6e…`), 메타 설명의 "(데모 데이터 · 합성)" 문구 제거가 라이브 문서에서 확인됨; `GET /api/student/overview` 무쿠키 401 `sign_in_required` (교체 전 일괄 503), 형식만 맞는 미등록 쿠키도 401 — Durable Object의 세션 읽기가 실제로 수행된 뒤의 판정이다; `POST /actions` ping 200; `POST /browser/tasks` Origin 없음 403. 남은 경계는 둘이다: STUDENT_OVERVIEW의 프로덕션 소스(env-provider 단위)와 소유자 계정 실증(검증된 세션과 수집된 시간표에서의 200·연결 상태 확인).

### 9.7 BE04 환경변수 비밀 제공자 포트 랜딩과 비밀 등록 완료 (2026-11-30)

§9.3이 연기한 등록이 소비 코드와 함께 완료됐다. 단위 BE04(청구 PR #500)가 두 PR로 랜딩됐다: PR #504 — `packages/providers`의 env-provider 포트(배포 비밀 인벤토리·존재 확인·SHA-256 지문 기반 비공개 존재 검증·멱등 등록/회전)와 게이트웨이 Durable Object 배선, 게이트웨이 번들의 `node:crypto` 외부화 + `nodejs_compat` 플래그; PR #512 — 게이트웨이 `/actions`에 `providers.status`·`providers.validate` 액션 배선(등록 보고의 지문은 표면 밖으로 나가지 않고 존재/읽기 투영만 반환). §9.6 경계 (2)의 재배포도 이 패스에서 함께 수행됐다.

등록 위치는 게이트웨이 워커 하나뿐이다 — 아키텍처상 게이트웨이가 비밀 중개자이며 도메인 워커는 자격 물질을 들지 않는다. 등록된 비밀 이름(값은 어떤 산출물에도 없음):

| 비밀 이름 | 출처 |
|---|---|
| `LMS_BOT_MASTER_KEY` | 배포 시점에 생성한 래핑 키(32바이트 난수, base64). 게이트웨이 워커 비밀에만 존재한다 — 유실 시 배포 연결은 재등록이 필요하다 |
| `SSU_API_KEY` | 소유자 키 파일의 동명 라벨 |
| `OPENAI_API_KEY` | 소유자 키 파일의 동명 라벨 |
| `OPENROUTER_API_KEY` | 소유자 키 파일의 동명 라벨 |
| `ANTHROPIC_API_KEY` | 소유자 키 파일의 라벨은 `ANTROPIC_API_KEY`(철자 누락)였고, 포트의 계약 이름인 정규 이름으로 등록했다 |

키 파일의 LMS ID/PW 라벨은 워커 비밀이 아니므로 어디에도 등록하지 않았다(로그인은 Secure Vault가 정본). 게이트웨이 재배포 버전은 `b0e6cd7e-21d9-43b0-bdf7-8d51e300faed`다.

스모크(재배포·등록 뒤):

| 확인 | 결과 |
|---|---|
| `GET /health` × 5 (gateway·collector·media·digest·study) | 전부 200 |
| `POST /actions` `providers.status` | 200 — 존재 5종 전부 true, 배포 연결 4종(deployment-openai·deployment-anthropic·deployment-openrouter·deployment-ssu-baze)이 DO 금고에 봉인 등록되고 읽기 모델에 표시됨 |
| `POST /actions` `providers.validate` × 4 | 전부 `verified` — 실키를 포트 경유로 쓴 문서화된 카탈로그/키 읽기(OpenAI·Anthropic `/v1/models`, OpenRouter auth/key, BAZE 게이트웨이 카탈로그). 유료 모델 호출은 하지 않았다 |

이로써 §9.5의 "비밀 제공자 포트 랜딩과 그 단위에서의 비밀 등록" 항목은 닫힌다. 키 파일(api.txt) 삭제는 소유자의 행위이며 이 기록 이후로 막힌 것이 없다. §9.6 경계 (1)(STUDENT_OVERVIEW의 R2 읽기 모델 바인딩)과 (3)(소유자 계정 실증)은 그대로 열려 있다.

### 9.8 BE06 STUDENT_OVERVIEW 프로덕션 소스 랜딩과 재배포 (2026-11-30)

§9.6 경계 (1)이 닫혔다. 단위 BE06(등록 PR #522, 청구 PR #526)이 세 PR로 랜딩됐다: PR #528 — 수집기용 R2 ObjectStorePort 어댑터(`workers/collector/src/r2-object-store.ts`; 포트 etag는 본문의 SHA-256이고 R2 네이티브 etag는 putIfMatch의 비교-교환 가드로만 쓴다); PR #530 — 수집기 진입점이 VAULT 바인딩을 OBJECTS 포트로 변환하고, 커밋된 시간표 읽기 모델의 투영을 `POST /internal/student-overview`로 제공한다(활성 학기는 진입점 env `ACTIVE_TERM`이 공급한다 — 시간표 투영 모듈의 계약 그대로다); PR #532 — 게이트웨이가 `resolveOverviewEnv`에서 COLLECTOR 서비스 바인딩으로 STUDENT_OVERVIEW를 해석한다(주입된 포트가 여전히 우선하고, 바인딩이 없으면 검증된 세션의 정직한 503 경계는 그대로다).

재배포(기준 커밋 main `9658f561`, PR #532 머지): 수집기 버전 `73c2bf29-10a3-41bb-94e7-6e4c0ed89afc`(바인딩 VAULT(R2 `lms-bot-vault`)·ACTIVE_TERM "2026-2"), 게이트웨이 버전 `cd2be9bc-fe37-41fe-bcd9-5ee8bc994032`.

스모크(재배포 뒤):

| 확인 | 결과 |
|---|---|
| `GET /health` (gateway·collector) | 200 |
| `GET /api/student/overview` 무쿠키 | 401 `sign_in_required` |
| 형식만 맞는 미등록 쿠키 | 401 — Durable Object의 세션 읽기가 실제로 수행된 뒤의 판정 |
| `POST` 수집기 `/internal/student-overview` (합성 주체) | 200 `null` — 읽기 표면이 바인딩된 상태로 실버킷을 읽어 응답했다(미바인딩이면 503); 합성 주체의 커밋 모델이 없으므로 null이 정직한 답이다 |
| `POST /actions` ping | 200 `{ok:true}` |

남은 경계는 둘이다. (1) 검증된 세션에서의 200 ready 실증 — 소유자 본인의 로그인과 첫 수집이 있어야 하고, 수집 쓰기 경로는 BA12.1(blocked_source)의 몫이다. 이 단위는 소스를 바인딩했을 뿐 세션이나 수집을 만들지 않았다. 200 경로는 테스트 스위트 `tests/student-overview-production.test.ts`가 프로덕션 체인 그대로(세션 DO → 게이트웨이 → 서비스 바인딩 → 수집기 fetch → R2형 버킷)로 고정한다. (2) 읽기 표면의 신뢰는 서비스 바인딩 채널 전제다(액션 진입점이 envelope 신원을 신뢰하는 것과 같은 자세) — 공개 URL 하드닝은 §6의 소유자 항목(Access·도메인) 그대로 열려 있다. `ACTIVE_TERM`은 배포 설정이라 학기가 바뀌면 갱신이 필요하다.

### 9.9 BE07 학생 계정 연결 흐름 랜딩과 재배포 (2026-11-30)

§9.8이 남긴 경계의 앞부분 — 사용자가 계정을 연결할 입구 자체 — 가 닫혔다. 단위 BE07(등록 PR #559, 청구 PR #561)이 세 PR로 랜딩됐다: PR #563 — UserRuntimeDO 안의 학생 연결 저장소(자격은 U18 CredentialVault에 배포 마스터 키로 봉인되고, 기록에는 비비밀 결과만 남는다); PR #564 — 게이트웨이 연결 핸들러와 경로 4종(`POST /api/student/connect` · `GET /api/student/connection` · `POST /api/student/collect` · `POST /api/student/disconnect`); PR #565 — 라이브 웹 표면(`apps/web/src/student-connect.ts`)이 미연결 상태 자체에 '계정 연결' 입구를 열고 서버가 보고한 상태 기계를 그대로 렌더링한다. 봉인됐지만 미검증인 연결은 미검증이라고 표시하고, 거부 사유는 원문 그대로 보여주며, 비밀번호는 제출 뒤 어떤 응답에도 돌아오지 않는다.

재배포(기준 커밋 main `af093917`, PR #565 머지): 게이트웨이 버전 `e259be28-6e6a-4ea1-b16c-51cd24476473`. 수집기는 이 단위에서 변경이 없어 재배포하지 않았다.

스모크(재배포 뒤, 정본 URL):

| 확인 | 결과 |
|---|---|
| `GET /health` (gateway) | 200 |
| `GET /` | 200 · 1,615,515 bytes · sha256 `355567c7…` (교체 전 `ce1954d4…`) — 제공 문서에 연결 섹션(`live-connection`)이 포함되고 `x-lms-web-revision` 헤더가 같은 해시를 싣는다 |
| `GET /api/student/overview` 무쿠키 | 401 `sign_in_required` — 개요 래더 불변 |
| `GET /api/student/connection` 무쿠키 | 200 — 상수 unconnected 뷰 |
| `POST /api/student/connect` 빈 본문·동일 출처 | 400 `bad_request` (사유 원문 반환) |
| `POST /api/student/connect` Origin 없음 | 403 `forbidden` |
| `POST /api/student/collect` 세션 없음 | 401 `sign_in_required` |

연결 성공 경로는 라이브로 제출하지 않았다: 소유자 본인의 첫 연결은 소유자 단계이고, 합성 자격을 프로덕션에 제출하면 실배포에 가짜 연결 기록이 남기 때문이다. 성공 경로는 인프로세스 프로덕션 체인 테스트(`tests/student-connection.test.ts` 11건 + `tests/web-student-connect.test.ts` 11건)가 고정한다. 테스트 증거는 이 레인의 로컬 실행 기준이다 — 전체 스위트 ALL 899/899, 타입체크 클린, 각 PR의 CI도 그린이었다.

남은 경계는 셋이다. (1) 소유자 첫 실연결 — 구축된 흐름으로 소유자 본인이 연결하면 세션이 발급되고 개요 래더가 200 경로(ready 또는 정직한 빈 상태)에 닿는다. (2) 라이브 로그인 검증 — 검증 포트(LMS_VERIFY)의 프로덕션 어댑터는 BA12.1(blocked_source, BA11 소스 관측에 막힘)의 몫이라, 그 전까지 연결은 '봉인됐지만 미검증'으로 정직하게 표시된다. (3) 수집 디스패치의 실응답 — 수집기 `/actions` 표면에 프로덕션 감사 저장소가 바인딩돼 있지 않아 디스패치는 거부(`worker_unavailable` 류)를 받고 그 원문이 수집 blocked 상태로 기록된다. 감사 저장소 바인딩은 BE07 등록 시점에 예고된 대로 별도 배포 바인딩 단계로 분리하며, 수집 쓰기 경로 자체는 BA12.1 그대로다.

### 9.10 이슈 #753 수정: 검증 완료 전 세션 발급 차단과 재배포 (2026-11-30)

PR #778(머지 `6e1bd0c0`)이 게이트웨이 연결 핸들러를 고쳤다: `POST /api/student/connect`는 검증 결과가 `verified`일 때만 앱 세션을 발급한다. `unavailable`·`needs_user_action`에서는 자격을 봉인하고 결과를 기록하되 세션을 만들지 않으므로, 개요 래더는 그 호출자에게 계속 `401 sign_in_required`로 답한다 — '미검증' 표시가 표시 상태가 아니라 접근 경계가 됐다. 거부(`rejected`) 동작(사유 원문 기록·자격 철회·무세션)과 연결 해제, `GET /api/student/connection`의 와이어 형태는 그대로다. 이전 빌드가 검증 없이 발급한 세션은 만료·해제 전까지 기존 `studentMemoryVerified` 게이트(memory 표면·collect)가 계속 차단한다. 대가도 정직하게 적는다: 미검증 연결 뒤 페이지를 새로고침하면 봉인 기록을 읽어 올 세션이 없어 미연결로 보인다 — 양식 재제출이 재시도 경로이며, 웹 표면은 이미 그 경로를 제공한다.

재배포(기준 커밋 main `6e1bd0c0`, PR #778 머지): 게이트웨이 버전 `2d94eabc-187c-4668-adb6-9a6187dbbd5d`. 수집기는 이 단위에서 변경이 없어 재배포하지 않았다.

스모크(재배포 뒤, 정본 URL):

| 확인 | 결과 |
|---|---|
| `GET /health` (gateway) | 200 |
| `GET /` | 200 · 2,132,247 bytes · sha256 `737651cf…` — `x-lms-web-revision` 헤더와 일치 (재배포 직후 첫 측정은 전파 중이라 헤더에 이전 해시가 섞여 보였고, 재측정으로 일치를 확인했다) |
| `GET /api/student/overview` 무쿠키 | 401 `sign_in_required` |
| `GET /api/student/connection` 무쿠키 | 200 — 상수 unconnected 뷰 |
| `POST /api/student/connect` 빈 본문·동일 출처 | 400 `bad_request` (사유 원문 반환) |
| `POST /api/student/connect` Origin 없음 | 403 `forbidden` |
| `POST /api/student/collect` 세션 없음 | 401 `sign_in_required` |

연결 성공 경로는 이번에도 라이브로 제출하지 않았다(합성 자격을 프로덕션에 제출하면 가짜 연결 기록이 남는다 — §9.9와 같은 이유). 네 가지 검증 결과(verified·unavailable·needs_user_action·rejected)의 세션 발급 여부는 인프로세스 체인 테스트가 고정한다. 테스트 증거는 이 레인의 로컬 실행 기준이다 — 영향 스위트 SELECTED 91/91, 전체 스위트 ALL 1347/1351(실패 4건은 `tests/formal-*.test.ts`로, 무수정 main에서도 이 환경에서 동일하게 실패하는 호스티드 Lean 검사 의존), 타입체크 클린, PR #778의 CI는 그린이었다.

이슈 #753은 열린 채로 둔다: 소유자 결정(롤백 여부·기발급 세션 점검)은 이 수정과 별도 트랙이며, 수정의 라이브 반영 사실은 이슈 코멘트로 남겼다.
