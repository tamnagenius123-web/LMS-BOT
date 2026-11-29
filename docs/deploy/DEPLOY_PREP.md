# Cloudflare 호스팅 준비 (DEPLOY_PREP)

상태: 준비 문서 — 실제 프로비저닝·배포는 하지 않았다. 배포 실행은 소유자 승인 + 배포 토큰 경로 확정 뒤에 한다.
확인일: 2026-11-29 (뮤즈 실측).

## 1. 계정 (확인됨)

- 소유자 본인 Cloudflare 계정 (DESIGN §13.1 소유자 답 1). 커넥터 토큰 상태 `active` 실측, 계정에 기존 `agent-workroom` Worker와 Workroom용 D1 2개가 있고 LMS-BOT 리소스는 아직 없다 — 이름 충돌 없음.
- 커넥터로 검증된 것은 읽기 연산뿐이다. Worker 배포 같은 쓰기 경로는 이 커넥터로 미검증 — 첫 배포 전에 배포 전용 토큰 범위(Workers Scripts Edit 등)를 확정한다. 토큰 값은 레포·문서·로그 어디에도 쓰지 않는다.

## 2. 지금 있는 것

| 대상 | 상태 |
|---|---|
| Workers 5종 (gateway·collector·media·digest·study) | 패키지 + `wrangler.toml` 골격 (name·main·compatibility_date만, 바인딩 없음). 진입점은 `/health` 수준 — collector는 세션·시간표·수집 모듈을 품지만 HTTP 표면은 health만 |
| `apps/web` | 골격 (index.html + main.ts). 빌드·배포 배선 없음. UI 설계는 PR #6 (Draft, 「조간」 v2) 진행 중 |
| 설계 목표 토폴로지 (DESIGN §2·§10) | 7개 서비스 — 위 5종 + knowledge(R2 vault·그래프 투영) + 유저별 Node 컨테이너 호스트(Durable Object 제어). knowledge와 컨테이너는 패키지 자체가 아직 없다 (U05–U07 타당성 단위 선행) |

## 3. 배포 시점에 만들 리소스 (idempotent resource graph, DESIGN §10-5)

- R2 버킷 `lms-bot-vault` (private) — 원본·미디어 객체. 공개 액세스 금지.
- Durable Objects (SQLite-backed) — 유저별 상태·인덱스·세션·계량. 클래스 정의는 해당 단위에서.
- Service bindings — web → gateway → 도메인 서비스들. 순환 바인딩은 리소스 생성으로만, 동기 호출 순환 금지.
- (컨테이너 단위 확정 후) 유저별 실행 컨테이너 이미지 — 배포당 핀 1개 (DESIGN D12).

## 4. 비밀 (이름만 — 값은 wrangler secret / 볼트 경로로만)

- 마스터 키 자료 (자격증명 envelope·세션 보호) — Worker secret.
- `OPENAI_API_KEY` (테스트 실행·Decider Terra), `OPENROUTER_API_KEY` (STT) — 소유자 키, 볼트 보관본이 원본.
- GitHub 배포 워크플로 자격증명 — 신뢰 워크플로(main push 소비)만. PR 코드에는 절대 닿지 않는다 (DESIGN §10-3).

## 5. 릴리스 흐름 (DESIGN §10 그대로)

1. main push → 전체 결정적 스위트 + 릴리스 매니페스트 (Git SHA·계약 버전·번들 다이제스트).
2. 신뢰 배포 워크플로가 그 실행을 검증하고 배포. 데모 범위: 스테이징 없음, main에서 직접.
3. 순서: 저장소 확장(expand-only) → 제공자·도메인 서비스 → 오케스트레이터·컨테이너 → web.
4. 7개 서비스 health·버전 readback 전부 통과한 뒤에만 release-available 기록. 실패 시 활성화 중단 + 이전 호환 릴리스 복원 (코드 롤백은 데이터 마이그레이션을 되돌리지 않음).

## 6. 첫 배포 전에 남은 결정·작업

- [ ] 배포 토큰 경로 확정 (커넥터 토큰 범위 확장 vs 배포 전용 토큰) — 소유자 확인 필요.
- [ ] 공개 주소: `*.workers.dev`로 시작할지, 커스텀 도메인을 붙일지 — 소유자 확인 필요.
- [ ] knowledge 서비스와 컨테이너 호스트 단위 (설계 U05–U07) — 없으면 첫 배포는 5 Worker + web의 health 수준 데모로 한정된다는 점을 명시하고 간다.
- [ ] GitHub Actions 배포 워크플로 파일 자체 (이 준비에는 미포함 — 배포 승인과 함께 별도 단위).
- [ ] web 빌드 배선 (Vite — DESIGN §2 추론 결정) + UI PR #6 랜딩.

## 7. 이 준비가 하지 않은 것

리소스 생성 0, 배포 0, 비밀 등록 0, DNS 변경 0. 전부 위 6번이 정해진 뒤 별도 단위로 실행한다.
