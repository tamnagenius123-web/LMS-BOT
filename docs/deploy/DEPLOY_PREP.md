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
- [ ] web 빌드 배선 (Vite — DESIGN §2 추론 결정) + 후계 UI 구현 (CONTRACT_CLAUDE_UI.md 기준; PR #6 「조간」은 폐기·종료됨 — 랜딩 단계는 없다).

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
