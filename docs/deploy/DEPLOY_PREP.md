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
