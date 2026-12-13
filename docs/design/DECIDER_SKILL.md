---
type: Skill
title: "DECIDER_SKILL — Decider 구현 스킬"
description: "Implementation skill for the Decider component: the pinned Perplexity pplx-decider-v1.3 backend through the OpenRouter Decisions API, and the boundary where deterministic code must decide instead."
tags: [decider, skill]
x-lms-profile: "1"
x-lms-id: lms.design.decider-skill
x-lms-status: draft
x-lms-relations:
  - {kind: depends_on, target: lms.design.browser-agent-design}
---
# DECIDER_SKILL — Decider 구현 스킬

제품의 결정 컴포넌트 **Decider**를 구현할 때 따르는 문서다. 계약은 추가 설계(BROWSER_AGENT_DESIGN_ADDENDUM §6)가, 백엔드의 정체는 이 문서와 decisions.tsv의 2026-11-29 정정 행이 정본이다. 둘이 충돌하면 최신 결정 행이 이긴다(COLLABORATION의 충돌 규칙).

## 0. 기준 — Decider의 실체

- Decider의 백엔드는 **Perplexity의 결정 모델**이다. 고정 모델 ID는 **`perplexity/pplx-decider-v1.3`** 이며, 호출은 OpenRouter **Decisions API**(`POST /api/alpha/decisions`)로 한다.
- 버전 사실(2026-11-29 OpenRouter 모델 페이지 실측): v1.2는 2026-10-16 출시(27B, 입력 $0.02/M, 출력 무료, 컨텍스트 262K). **v1.3은 2026-11-12 출시가 현행 고정 대상**이며, 질문 타입에 `locate`가 추가됐다. 작은 형제 모델 `perplexity/pplx-decider-flash-v1.3`(입력 $0.01/M)이 있으나 **다른 모델**이다(§4). `:free` 리스팅은 프로모션 창구로 공지된 것이라 무료 가격을 전제로 설계하지 않는다. 이 모델에 v1.14 같은 버전은 없다.
- 혼동 주의: 이 엔드포인트는 다른 결정 모델도 함께 쓰는 공용 경로다. **TypeSafe의 Jev도 같은 엔드포인트의 별개 모델**이며, Decider가 아니다. SSU 게이트웨이의 Jev와도 무관하다. 로컬 클라이언트 `jev.py`가 이 엔드포인트를 쓰는 것은 형상 참고용일 뿐, 제공자를 뜻하지 않는다.
- Terra는 일반 모델 경로(ModelPort)로 남는다. Decider의 백엔드가 아니다.

## 1. 언제 쓰는가

원칙은 **결정적 코드 먼저**다. Decider는 코드가 후보를 다 만들었는데 어느 것인지 의미 판단이 필요한 자리에서만 쓴다.

| 상황 | 수단 |
|---|---|
| 세션 프로브, diff, 알려진 페이지네이션·레시피, 본문·readback 검증 | 코드. Decider 호출 없음 |
| 정확한 레시피, 알려진 다음 페이지, 안전한 필수 행동이 하나뿐 | 코드 |
| 허용된 후보가 여럿이고 어느 것이 목표인지 애매함 | **Decider 1회** (DecisionPort 경유) |
| 후보가 없음 | Decider가 아니라 정지·근거 공백 표시. 후보를 지어내지 않는다 |

절대 Decider로 보내지 않는 것:

- **승인·권한 판단** (이 행동을 해도 되는가)은 코드와 정책의 몫이다. Decider는 "해도 되는 후보 중 어느 것인가"만 답한다.
- **자격증명·인증 조작**. 인증 준비는 고정된 별도 연산이며, 비밀번호는 어떤 형태로도 Decider 입력에 들어가지 않는다(AGENTS.md 보안 불변식).
- **캡·한도 변경, 모델 교체** 같은 결정층 자체의 변경. 그것은 decisions.tsv 행과 소유자 결정의 영역이다.
- AGENTS.md의 **보안 불변식·도메인 불변식** 자체. 예: 출석은 '출석' 표시로 판정한다는 규칙은 코드가 지킨다. Decider가 할 수 있는 것은 후보 요소 중 어느 것이 그 표시인지 고르는 것까지다.

## 2. 포트 계약

### 2.1 인터페이스

- 계약 타입은 기존 것을 그대로 쓴다: `packages/contracts/src/model.ts`의 `DecisionPort.choose(DecisionRequest): Promise<Decision>`, `Decision { choiceId, rationale, receipt }`. 이름 있는 파사드는 `packages/core/src/decider.ts`다(BA-2 §6).
- 바뀌는 것은 포트 뒤의 어댑터뿐이다. 어댑터는 고정 모델로 Decisions API를 호출한다. 호출자는 백엔드를 모른다.
- `rationale`은 모델이 쓴 문장이 아니다. 결정 모델은 typed answer와 확률을 돌려줄 뿐 설명문을 생성하지 않으므로, 코드가 답(선택, 확률, 마진)을 정해진 형식으로 조합해 만든다. 모델이 하지 않은 추론을 rationale에 적지 않는다.

### 2.2 입력 — state 최소화

- state에는 그 판단에 필요한 것만 넣는다: 후보들의 식별자·역할·텍스트·맥락, 목표의 정의, 관련 정책 발췌. 판단과 무관한 페이지 전문·세션 정보·사용자 데이터를 싣지 않는다(비밀 취급의 재량 규칙이자 비용 규칙).
- 자격증명, 세션 쿠키, API 키는 state에 절대 넣지 않는다.
- 관찰 한계(BA-2 §5를 그대로 적용): 직렬화된 결정 입력은 질문·설명 포함 **24,000 UTF-8 바이트 이하**, 후보는 **최대 12개**. 절단은 명시적으로 표시한다. 목표가 없으면 좁은 관찰을 다시 요청하지, 후보를 발명하지 않는다.
- 여러 부분으로 된 맥락은 이름 있는 JSON 필드로 구조화하고, 중첩 경로는 백틱 경로로 지시문에서 참조한다.

### 2.3 질문 작성 — Decisions API 계약 형상

요청 본문은 `{"model": <고정 ID>, "state": <문자열 또는 JSON>, "questions": {"<id>": {"type": ..., "instructions": ..., "criteria": ...}}}` 형상이다. 로컬 클라이언트(`jev.py`)의 간편 표기는 `<id>:<type>:<지시문>[:<criteria>]`이며, 같은 형상을 쓴다.

| 타입 | criteria | 응답 | 용도 |
|---|---|---|---|
| `choice` | **맵** `{옵션: 설명}` (배열을 넣으면 400) | 선택 1개 + 옵션별 확률 + confidence | 정해진 집합에서 하나 고르기 |
| `score` | **순서 있는 레벨 배열** 2~10개, 0번이 낮은 끝 | 확률 가중 점수 + 레벨별 확률 + confidence | 기술된 차원의 정도 |
| `noul` | 없음 | yes 확률 하나 | 조건이 성립하는가 (레이블마다 하나씩) |
| `locate` | v1.3 신규 — Extractions 경로 | span + confidence | state에서 조건에 맞는 구간 추출 |

- 질문 ID는 코드를 위한 것이며 모델에 전달되지 않는다. 의미는 지시문 안에 온전히 담는다.
- 질문 하나에는 좁고 일관된 판단 하나만 담는다. 독립적인 판단은 한 요청에 묶어 보낸다. 앞 답이 다음 질문의 입력(증거 수집, 후보 구성)이 될 때만 요청을 나눈다.
- 아무것도 맞지 않을 수 있으면 탈출구를 둔다: choice에 `none`류 옵션을 넣거나, "어느 것이라도 맞는가"를 묻는 companion noul을 쌍으로 건다. 모델은 빠진 후보를 고를 수 없다 — 후보 커버리지는 코드가 책임진다.
- 확률 읽는 법: choice/score의 confidence는 **분포의 집중도**일 뿐, 행동 허가가 아니다. noul이 0.5 근처라는 것은 yes/no가 비등하다는 뜻이지 "중간 정도"가 아니다. 임계값은 호출 지점이 결과를 감수할 단위로 코드에 정한다.

### 2.4 고정과 검증

- 요청의 모델은 항상 `perplexity/pplx-decider-v1.3`로 고정한다. `~...-latest`류 별칭은 조용한 버전 드리프트라 금지한다.
- 응답의 resolved model 필드를 영수증에 기록한다. 고정 라인과 다르면 모델 불일치로 보고 행동 전에 거부한다.
- 응답 검증은 행동 전에 한다: 모르는 choice ID, 여분 필드, 비었거나 과도하게 긴 rationale 재료, 잘못된 usage는 전부 거부 사유이며, 거부된 답으로는 어떤 행동도 실행하지 않는다.
- 모델 버전 변경(예: v1.3 → 후속 버전)은 결정층 변경이다. decisions.tsv 행을 남기고 대표 케이스로 재검증한 뒤에만 고정 값을 바꾼다.

## 3. 영수증 — 결정은 기록이 있어야 성립한다

Decider 호출은 그 답으로 실행될 행동보다 **먼저** 기록한다(게이트웨이 감사가 디스패치 전에 커밋되는 것과 같은 순서). 영수증 없는 결정은 없었던 것으로 친다 — 나중에 "왜 그랬는가"를 재생할 수 없는 행동은 하지 않는다.

영수증 필드:

| 필드 | 내용 |
|---|---|
| 시각 | KST 타임스탬프 |
| 호출자 | 단위·작업 ID, 관찰(observation) ID |
| 입력 해시 | 정규화된 state + questions의 SHA-256. 원문 state는 별도 보관하고 해시로 잇는다 |
| 질문 집합 | 질문 ID와 타입 목록 |
| 모델 | 고정 ID `perplexity/pplx-decider-v1.3` + 응답이 보고한 resolved model |
| 답 | 반환된 choice/score/noul 값, **확률 전체**, confidence |
| 비용 | 응답의 usage와 cost. 추정이 아니라 응답 값 |
| 지연 | 클라이언트 측정 지연 |

비용 회계: Decider 호출은 유료 호출이며, 기존 단일 카운터(`packages/providers`의 `SqlitePaidCounter`, US$5/사용자/일 — 보충 노트 §4)를 지난다. 보수적 상한으로 선차감하고 응답 cost로 정산하며, 결과를 알 수 없는 호출은 상한 전액을 유지하는 기존 카운터 의미를 따른다.

## 4. 폴백 — 조용한 교체는 없다

- 엔드포인트·모델이 닿지 않거나, 시간 초과, 응답이 무효하거나, 모델 불일치가 나면 순서는 고정이다: ① 호출 지점이 정의한 **결정적 기본값**이 있으면 그것, ② 없으면 **정지하고 근거 공백을 표시**, ③ 사람 **takeover**.
- **마진이 낮으면** (choice에서 1위와 2위 확률 차가 호출 지점 임계값 미만) 그대로 행동하지 않는다. 관찰을 좁혀 1회 다시 묻거나, 사람에게 넘긴다. noul이 0.5 근처면 "판단 불가"로 취급해 같은 경로를 탄다.
- 어떤 경우에도 **다른 모델로 조용히 바꿔치기하지 않는다.** Terra로 흉내 낸 답, 같은 엔드포인트의 TypeSafe Jev, 형제 모델 `pplx-decider-flash-v1.3`, `:free` 리스팅 — 무엇으로 대체했든 그것을 Decider의 결정이라고 기록하면 거짓 기록이다.
- 일반 LLM 경로(Terra, ModelPort)는 자기 이름과 자기 영수증으로 다른 일을 할 수 있다. 그러나 Decider가 필요한 판단이 비어 있을 때 그 빈자리를 LLM 답으로 메우고 Decider 영수증에 적는 것은 금지한다. 빈자리는 기본값·정지·사람 중 하나로만 닫힌다.

## 5. 제품 결정의 기록 — 워크룸 원장 규율을 런타임에

제품 안에서 일어나는 결정(경로 선택, takeover 요청, 캘린더 제안 등)은 사람이 나중에 "왜"를 재생할 수 있게 남긴다. 형식은 decisions.tsv의 규율을 그대로 옮긴다: **시각(KST) · 결정 · 이유 · 주체 · 근거** 5필드, append-only, 번복은 옛 기록을 지우지 않고 정정 기록으로.

| 필드 | 런타임 기록에서의 뜻 |
|---|---|
| 시각 | KST 타임스탬프 |
| 결정 | 무엇이 정해졌는가 (선택된 경로, takeover 발생, 제안된 일정) |
| 이유 | 어느 규칙이 발동했는가, 또는 어느 Decider 영수증의 답인가 |
| 주체 | 코드 규칙 / Decider / 사용자 중 누구의 결정인가 |
| 근거 | 영수증 ID·입력 해시, 관찰 ID, 근거 원본의 리비전 (공지 본문, 전사 위치 등) |

- 공유 상태에 닿는 기록은 단일 큐로 직렬화한다(COLLABORATION의 원장 규칙과 같다). 병렬 레인이 각자 동시에 append하지 않는다.
- Decider가 만든 결정의 "이유"는 영수증 ID로 잇는다. 영수증이 없는 결정을 이 원장에 Decider 결정으로 적지 않는다(§3).

## 6. 작업 예시 — 출석 표시 요소 고르기

상황: 브라우저 에이전트가 대상 강의 회차의 출석 상태를 읽어야 한다. 접근성 트리에서 '출석' 텍스트를 가진 후보가 둘 잡혔다. 어느 것이 그 회차의 상태 셀인지가 애매하다 — Decider의 자리다. (출석은 표시로 판정한다는 규칙 자체는 코드의 도메인 불변식이다.)

state(최소화한 JSON):

```json
{
  "goal": "대상 회차(2026-11-25)의 출석 상태 표식 요소 특정",
  "candidates": [
    {"ref": "el_12", "role": "columnheader", "text": "출석", "context": "진도율 표의 열 머리글 행"},
    {"ref": "el_31", "role": "cell", "text": "출석", "context": "2026-11-25 회차 행, 회차 날짜 셀의 오른쪽"}
  ]
}
```

질문(클라이언트 간편 표기):

```
mark:choice:후보 중 대상 회차의 출석 상태를 나타내는 표식 요소를 고른다. 열 머리글·범례가 아니라 그 회차 행에서 출석 여부를 표시하는 셀이어야 한다.:{"el_12":"진도율 표의 열 머리글 '출석'","el_31":"대상 회차 행의 상태 셀 '출석'","neither":"둘 다 해당 없음"}
any_fits:noul:후보 중 적어도 하나가 대상 회차의 출석 상태를 나타내는 셀인가
```

기대 응답 형상(예시):

```json
{
  "model": "perplexity/pplx-decider-v1.3",
  "answers": {
    "mark": {"type": "choice", "choice": "el_31",
             "probabilities": {"el_12": 0.05, "el_31": 0.93, "neither": 0.02},
             "confidence": 0.90},
    "any_fits": {"type": "noul", "noul": 0.97}
  },
  "usage": {"cost": 0.00002}
}
```

영수증(§3 필드대로): 시각, 호출자(단위·관찰 ID), 입력 해시, 질문 집합 `mark:choice, any_fits:noul`, 고정 모델과 resolved model, 답 전체(el_31 · 확률 {0.05/0.93/0.02} · confidence 0.90 · noul 0.97), 비용은 응답 usage 값, 지연.

코드의 후처리: 마진 0.93 − 0.05 = 0.88이 이 호출 지점의 임계값(예: 0.25)을 넘으므로 진행한다. 선택된 요소가 실제로 대상 회차 행에 속하는지 결정적 검증으로 다시 확인한 뒤에야 그 셀의 표시를 읽는다. 검증이 어긋나면 Decider 답이 아니라 코드가 정지한다.

## 7. 하지 말 것

- `~...-latest` 별칭으로 호출하기 — 버전은 고정 값만 쓴다.
- `:free` 리스팅을 운영 경로로 쓰기 — 프로모션 창구이며 가격 전제가 무너진다.
- TypeSafe Jev나 flash 형제를 같은 이름으로 갈아끼우기 — 전부 별개 모델이다.
- state에 자격증명·세션·개인정보를 싣기.
- 모델이 만들지 않은 rationale 문장을 지어내 모델의 추론인 것처럼 적기.
- 데모·벤더 문서의 임계값을 검증 없이 베껴 쓰기 — 임계값은 자기 데이터로 정한다.

---

근거: OpenRouter 모델 페이지(버전·출시일·가격, 2026-11-29 실측) · 로컬 클라이언트 `jev.py`와 그 실측 메모(Decisions API 계약 형상 — 제공자가 아니라 형상의 근거) · BROWSER_AGENT_DESIGN_ADDENDUM §5–§6(계약·관찰 한계, 백엔드 부분은 이 문서로 대체) · ADDENDA_SUPPLEMENT §4(카운터) · AGENTS.md(보안·도메인 불변식) · COLLABORATION.md와 decisions.tsv(원장 규율).
