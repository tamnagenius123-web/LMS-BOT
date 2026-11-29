# 컨텍스트 맵 — LMS 대리 에이전트 서비스

> Context engineering 적용: 원문을 스펙에 요약해 박지 않고, 역할이 있는 출처를 가리킨다.
> 읽는 순서: 1 → 2 → 3을 먼저 보고, 나머지는 해당 기능을 다룰 때만 연다.

| # | 출처 | 역할 | 무엇에 쓰나 |
|---|------|------|------------|
| 1 | 사용자 요구 원문 (2026-11-29 대화: 13:15 구상, 13:27 요구 1–5, 13:29 범위 정정) | **Source** | 요구의 정본. 스펙과 충돌하면 이쪽이 이긴다 |
| 2 | `SPEC_DRAFT_v2.md` (이 폴더) | **Output/Draft** | Speckit 입력용으로 컴파일된 스펙. 원본이 아니다 |
| 3 | `~/AGENTS.md` — LMS 관련 규칙들 | **Source** | 로그인 경로(통합 로그인·학번 ID·스마트ID takeover), LearningX content_id → CDN 패턴, Canvas 첨부 다운로드 경로. 전부 실측 규칙 |
| 4 | `~/workspace/scripts/lms_video_pipeline.sh` | **Source** | 영상 다운로드 → 음성 추출 → 청크 STT 파이프라인의 실제 구현 |
| 5 | `~/workspace/custom-skills/study-page-builder/SKILL.md` | **Source** | 스터디 페이지 규격 (노트형 단위, 진도 저장, dale-ui, 무결성 검증 절차) |
| 6 | `~/memory/topics/school.md` | **Source** | 출석 판정 기준('출석' 표시 여부, 사용자 정정), 2026-2 시간표 형태, 과목·Canvas ID |
| 7 | `SPEC_DRAFT_v1.md` (이 폴더) | **Draft** | v2가 대체한다. v1에만 있는 문장을 근거로 쓰지 말 것 |
| 8 | 레퍼런스 프로젝트: tinyhumansai/openhuman, CopilotKit/OpenBot, cursor/plugins(swarm), google-research/harness2 | **Reference** | 아키텍처 참고. 예시는 예시일 뿐, 요구가 아니다. harness2는 하네스 8요소와 재귀 개선(Propose–Probe–Compose + 교훈 누적) 구조 참고용 |
| 9 | 스킬 3종: `~/workspace/custom-skills/understand-then-metaprompt/`, `understand-and-compile/`, `context-engineering/` | **Reference (방법)** | 이 스펙을 다듬고 하위 프롬프트를 컴파일하는 방법 |
| 10 | `design/plugin-and-routing.md` (이 폴더) | **Reference** | 플러그인·라우팅 참고 초안. 정본 설계는 Astra Pro가 만든다 — 이 초안을 설계로 인용하지 말 것 |
| 11 | `research/subscription-auth.md` (이 폴더) | **Reference** | 구독 인증 판정의 근거 조사. 결론은 스펙 §6-1에 반영됨 |
| 12 | `reference/WORKROOM_CI_PROCEDURE.md` + 원본 사본 `reference/workroom-ci/` | **Reference** (원본은 Source) | 워크룸 CI 간소화 절차. LMS-BOT의 CI·머지·pstack 운용 규칙의 근거. 수치·규칙 원문은 사본을 열 것 |

## 쓰지 않는 것
- v1의 §1에 요약해 넣었던 워크플로 사실들 — 요약본을 근거로 쓰지 말고 위 3·4·6번 원본을 열 것.
- 다른 과목·다른 프로젝트의 메모리 — 이 서비스의 요구와 무관한 전제는 혼입 금지 (context clash 방지).
