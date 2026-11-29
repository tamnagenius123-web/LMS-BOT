# 구독 기반 인증으로 에이전트를 돌릴 수 있는가 — 조사 보고서

- 조사일: 2026-11-29
- 대상 프로젝트: LMS-BOT (숭실대 바이브코딩 대회 출품작, LMS 대리 에이전트 서비스)
- 질문: 기본 설계인 API 키(OpenAI / Anthropic / OpenRouter) 외에, **사용자의 AI 구독(Claude Pro/Max, ChatGPT Plus/Pro)을 연결해 에이전트를 돌리는 것**이 가능한가?
- 표기 원칙: 각 주장에 출처 URL을 붙였다. 공식 문서로 확인한 것은 "공식 확인", 2차 출처만 있는 것은 그旨를 명시, 확인 못 한 것은 **미확인**으로 표시한다.

## 요약 판정표

| 제공사 | 구독 인증 경로 | 우리 서비스(다중 사용자, 각자 계정 연결)에서 판정 |
|---|---|---|
| Anthropic | Claude Code의 구독 OAuth 로그인 존재 | **(c) 정책상 불가** — 자체 하네스가 사용자 구독 자격증명으로 요청을 중계하는 것을 공식 문서가 명시적으로 금지. 단, 무수정 Claude Code 바이너리를 호스팅하고 사용자가 직접 로그인하는 형태만 예외적으로 허용 |
| OpenAI | Codex CLI의 ChatGPT 로그인 + "Sign in with ChatGPT" 프로그램 | **조건부 (a)** — 공식 프로그램 존재. 상용 서비스는 선정 파트너(제한적 트라이얼)만, **오픈소스 프로젝트는 자체 등록 플로우로 누구나 가능**. 프로그램 밖에서 Codex OAuth 토큰을 자체 하네스에 재사용하는 것은 비공식 |
| OpenRouter | 해당 없음 | **구독 개념 자체가 없음** — API 키 + 선불 크레딧 전용. 다중 사용자 서비스의 정식 경로는 각자 키(BYOK) 또는 서비스 키 과금 |

---

## 1. Anthropic (Claude Pro/Max)

### 1.1 구독 OAuth 로그인 자체는 존재한다 — 공식 확인

- Claude Code는 OAuth 토큰 또는 API 키로 인증한다. OAuth 인증은 "Claude Free, Pro, Max, Ultra, Team, Enterprise 구독 구매자 전용"으로, "Claude Code 및 기타 네이티브 Anthropic 애플리케이션의 통상적 사용을 지원하기 위해 설계"됐다고 공식 Legal and Compliance 페이지가 명시한다.
  - 출처: https://code.claude.com/docs/en/legal-and-compliance?utm_creative=cc_idea_install (2026-10-30 업데이트본, 2026-11-29 직접 열람)
- 즉 "Claude Code에 구독으로 로그인해 에이전트를 돌리는 방식" 자체는 Anthropic이 제공하는 정식 기능이다. 문제는 그 자격증명을 **우리 서비스가 가져다 쓸 수 있는가**이다.

### 1.2 제3자 서비스의 구독 자격증명 재사용 — 공식 문서가 명시적으로 금지

같은 공식 페이지 "Authentication and credential use" 절의 핵심 문구 (직접 열람해 확인):

> "Developers building products or services that interact with Claude's capabilities, including those using the Agent SDK, should use API key authentication… **Anthropic does not permit third-party developers to offer Claude.ai login into their own applications, or to route requests through Free, Pro, Max, or Ultra plan credentials on behalf of their users. Moreover, developers may not collect, store, or intermediate Claude.ai credentials or session tokens** — sign-in to a Claude account must complete through Anthropic's own flow."

정리하면 우리 서비스 형태(사용자가 자기 Claude 계정을 연결 → 우리 서버 에이전트가 그 자격증명으로 실행)는 세 가지가 동시에 금지된다:
1. 자체 앱에 Claude.ai 로그인을 제공하는 것
2. 사용자 대신 구독 플랜 자격증명으로 요청을 라우팅하는 것
3. Claude.ai 자격증명·세션 토큰을 수집·보관·중계하는 것

- 약관 근거: Consumer Terms §3.7 — API 키로 접근하거나 명시적으로 허용된 경우가 아니면 봇·스크립트 등 자동화·비인간 수단으로 서비스에 접근할 수 없다 (2024-02부터 존재한 조항).
  - 출처: https://www.theregister.com/software/2026/02/20/anthropic-clarifies-ban-on-third-party-tool-access-to-claude/5014546
- 2026-02-19 개정으로 "Claude Free, Pro, Max 계정의 OAuth 토큰을 다른 제품·도구·서비스(Agent SDK 포함)에서 사용하는 것은 허용되지 않으며 Consumer Terms 위반"이라는 문구가 명문화됐다.
  - 출처: 위 The Register 기사; 동일한 공식 문구를 인용한 https://github.com/nousresearch/hermes-agent/issues/71575
- 집행 이력 (2차 출처): 2026-01 OAuth 토큰을 제3자 클라이언트에서 쓰는 패턴을 서버 측에서 차단(OpenCode 등), 2026-04 제3자 하네스(OpenClaw)부터 구독 풀 사용 차단 확대. Anthropic 엔지니어 Thariq Shihipar의 공개 발언: "Third-party harnesses using Claude subscriptions create problems for users and are prohibited by our Terms of Service."
  - 출처: https://www.theregister.com/software/2026/02/20/anthropic-clarifies-ban-on-third-party-tool-access-to-claude/5014546 , https://github.com/dorukardahan/headless-relay/blob/HEAD/references/anthropic-terms.md

### 1.3 유일한 예외 — "무수정 Claude Code 바이너리 + 사용자 본인 로그인"을 플랫폼이 호스팅하는 형태

공식 페이지 "Can customers offer Claude Code in their products?" 절 (직접 열람해 확인):

- 제품·서비스에 Claude Code를 프리인스톨/실행하려면 Commercial Terms 동의가 필요하고, 조건은:
  - **Claude Code 바이너리를 수정하지 않을 것** (내장 인증 수단을 제거·제한 금지)
  - **최종 사용자를 대신해 Claude 사용료를 지불·재판매·중계하지 않을 것** — 각 최종 사용자가 자기 API 키, 자기 구독 자격증명, 또는 3P 추론 자격증명으로 직접 인증해야 한다
- 같은 페이지 후단: "최종 사용자가 **무수정 Claude Code 바이너리**에 자기 Claude 구독으로 로그인하는 것(플랫폼이 Claude Code를 호스팅하는 경우 포함)을 막지 않는다."

즉 Anthropic이 열어 둔 유일한 구독 경로는 "우리 에이전트 하네스"가 아니라 "**Anthropic의 에이전트(Claude Code) 그 자체를 그대로 올려놓고, 사용자가 거기에 직접 로그인**"하는 형태뿐이다. LMS-BOT처럼 자체 설계한 LangGraph 하네스가 구독 토큰을 받아 돌리는 구조는 이 예외에 해당하지 않는다.

### 1.4 Agent SDK / `claude -p`의 구독 과금 분리안 — 발표 후 보류 (2차 출처)

- Anthropic은 2026-05, 구독 플랜에서 Agent SDK·`claude -p` 사용량을 대화형 한도와 분리한 별도 "Agent SDK 크레딧"으로 빼는 변경(2026-06-15 시행 예정)을 발표했다가, 시행일(06-15)에 **보류(paused)** 했다는 보도가 있다.
  - 출처: https://dbggr.dev/articles/claude-chatgpt-subscription-coding-tools/ (2026-11-19 업데이트), https://github.com/dorukardahan/headless-relay/blob/HEAD/references/anthropic-terms.md
- 2026-10-30자 공식 Legal 페이지 현행본은 이 별도 크레딧을 언급하지 않고, 구독 한도가 "Claude Code와 Agent SDK의 통상적 개인 사용"을 전제한다고만 적고 있다. → 보류 상태가 유지 중이라는 해석이 우세하나, **공식 페이지에서 보류의 현행 상태를 직접 확인하지는 못했다 (미확인)**.
- 어느 쪽이든 이것은 "공식 Claude Code/Agent SDK를 구독으로 쓰는 개인"의 과금 문제이지, 제3자 서비스의 자격증명 중계 금지(1.2)와는 무관하다.

### 1.5 API 키 방식과의 차이 (Anthropic)

| 구분 | 구독 OAuth | API 키 |
|---|---|---|
| 과금 | 월정액, 5시간/주간 윈도우 등 플랜 한도 | 토큰당 종량, Console 과금 |
| 자격증명 성격 | 1자(first-party) 클라이언트 전용 OAuth 토큰 | 어떤 클라이언트에서든 사용 가능한 키 |
| 제3자 서비스 중계 | **금지** (1.2) | 정식 경로 (키 소유자에게 과금되는 조건) |
| 적용 약관 | Consumer Terms (Free/Pro/Max) | Commercial Terms |
| 데이터 정책 | 소비자용 정책 | ZDR 등 기업용 옵션은 API/상용 쪽에서 제공 |


---

## 2. OpenAI (ChatGPT Plus/Pro)

### 2.1 Codex CLI의 ChatGPT 로그인 — 공식 확인

- Codex CLI는 두 가지 인증을 공식 지원한다: **"Sign in with ChatGPT" (구독 접근)** 와 **API 키 (종량 접근)**. ChatGPT 로그인 시 사용량은 플랜 포함 사용량에서 차감되고, API 키 사용 시 API 계정에 과금된다.
  - 출처: https://learn.arm.com/install-guides/codex-cli/ (OpenAI 공식 설치 흐름 안내), https://enjoy.dev/blog/chatgpt-subscription-other-apps/ (Codex 인증 문서 인용: "Codex supports two ways for a person to sign in when using OpenAI models")
- 대상 플랜: Plus, Pro, Business, Edu, Enterprise (무료/Go는 데스크톱 앱 한정 등 제한). 브라우저 없는 환경용 device-auth 로그인도 공식 제공된다.
- 저장되는 것은 API 키가 아니라 OAuth 토큰(`~/.codex/auth.json` 또는 OS 자격증명 저장소)이며, 이 토큰은 공개 API(api.openai.com)의 bearer 자격증명이 아니다 — 1자 클라이언트(CLI, IDE 확장) 전용이다.
  - 출처: https://www.ssdnodes.com/learn/codex-with-a-chatgpt-subscription

### 2.2 제3자 앱이 사용자 구독을 쓰는 공식 프로그램 — "Sign in with ChatGPT" (2026-09-29 출시)

Anthropic과 정반대로, OpenAI는 2026-09-29 DevDay에 제3자 앱이 사용자 ChatGPT 플랜으로 AI 요청을 실행할 수 있는 공식 프로그램을 열었다.

- 공식 Help Center: "Sign in with ChatGPT lets you sign in to participating apps and sites with your ChatGPT account. If you have a Go, Plus, Pro, or Business plan, you can also choose to use your ChatGPT plan for AI requests in participating commercial apps and sites." 사용량은 플랜의 ChatGPT Work/Codex 허용량에서 차감되고, 사용자는 ChatGPT 설정에서 앱별 한도와 사용량을 관리한다.
  - 출처: https://help.openai.com/en/articles/20001542-using-your-chatgpt-plan-in-other-apps-and-sites
  - 출처: https://help.openai.com/en/articles/20001410-sign-in-with-chatgpt
- 공식 개발자 퀵스타트의 구분 (직접 인용 요지):
  - **상용 파트너 앱**: "Sign in with ChatGPT is currently available to selected commercial partners through a limited trial." — 플랜 사용은 승인된 파트너만.
  - **오픈소스 개발자**: "The open-source sign-in flow registers your client and issues OAuth credentials for eligible Responses API requests, without a client secret or partner API key." / "ChatGPT plan usage is available to **all open-source partners** and selected private clients."
  - 출처: https://developers.openai.com/siwc/quickstart?translationFallback=ko-KR
- 출시 파트너 예: Amp, Warp, Kilo Code, Devin, Notion, Vercel 등(상용), OpenCode·OpenClaw·Pi·T3 Code(오픈소스 연동).
  - 출처: https://enjoy.dev/blog/chatgpt-subscription-other-apps/ , https://flaviocopes.com/sign-in-with-chatgpt/

**우리 서비스에의 함의**: LMS-BOT이 **오픈소스로 공개**되면 오픈소스 플로우로 각 사용자가 자기 ChatGPT 구독을 연결하는 정식 경로가 존재한다. 반대로 비공개 상용 서비스로 가면 선정 파트너 심사가 필요해 대회 일정 안에서는 사실상 어렵다. 오픈소스 플로우의 세부 요건(프로젝트 등록 절차, 심사 유무, Responses API 스코프 범위)은 퀵스타트 문서 수준에서만 확인했고 실제 등록을 시도해 보지는 않았다 (**일부 미확인**).

### 2.3 프로그램 밖의 우회 경로 — 비공식

- Codex CLI의 1자용 OAuth client_id나 `~/.codex/auth.json` 토큰을 자체 하네스가 재사용해 비공개 엔드포인트(chatgpt.com/backend-api/codex)를 호출하는 방식은 리버스 엔지니어링으로 분류되며 공식 경로가 아니다.
  - 출처: https://github.com/ivan-magda/swift-claw/blob/HEAD/docs/research/chatgpt-subscription-auth-provider-abstraction-2026-07-05.md (1차 출처 대조를 거친 연구 노트)
- ChatGPT 웹 세션을 자동화해 API처럼 감싸는 "브리지" 방식은 OpenAI 약관 위반으로 안내된다.
  - 출처: https://www.ssdnodes.com/learn/codex-with-a-chatgpt-subscription
- 단, 2.2의 오픈소스 연동(OpenCode 등)이 사실상 같은 Codex OAuth 계열 흐름을 OpenAI의 디렉터리에 등재된 상태로 쓰고 있어, "프로그램에 등재된 오픈소스 도구"와 "무단 재사용"의 경계는 OpenAI의 등재·등록 여부가 가른다. 우리 서비스가 이 경계 안에 들어가려면 오픈소스 공개 + 공식 플로우 등록이 전제다.

### 2.4 API 키 방식과의 차이 (OpenAI)

- Help Center 명시: "A ChatGPT subscription does not include OpenAI API usage" — 구독과 API는 별도 상품·별도 지갑·별도 자격증명이다.
  - 출처: https://enjoy.dev/blog/chatgpt-subscription-other-apps/ (Help Center 인용), https://www.ssdnodes.com/learn/codex-with-a-chatgpt-subscription
- 구독 경로(Codex/SIWC)는 플랜 한도(5시간·주간 윈도우)를 모든 연결 앱이 공유한다. API 키 경로는 조직 단위 종량 과금과 별도 rate limit을 가진다.

---

## 3. OpenRouter

### 3.1 API 키 + 선불 크레딧 전용. 구독형 추론 플랜은 없다 — 공식 확인

- 공식 가격 페이지 FAQ: "Inference is billed at the provider's list price on every plan. OpenRouter's fee is charged when you buy credits, 5.5% on Standard and 8% on Business, never on individual requests." / "Standard and Business have no minimums and no lock-in. You pay only for what you use."
  - 출처: https://openrouter.ai/pricing (공식 페이지, 검색 스니펫으로 직접 확인)
- 티어(Free / Standard / Business / Enterprise)는 "구독"이 아니라 수수료율·관리 기능의 등급이다. 월정액으로 추론이 포함되는 플랜은 존재하지 않는다.
  - 출처: https://openrouter.ai/pricing , https://www.devgems.io/blog/is-openrouter-free-2026 ("There is no subscription")
- Free 티어: 무료 모델 25종 이상, 20 req/min, 일 50회(크레딧 $10 이상 구매 시 일 1,000회).
- BYOK(Bring Your Own Key): 자기 OpenAI/Anthropic 키를 붙여 라우팅만 맡기는 것도 가능 (월 $25,000 list-price 사용량까지 수수료 없음, 초과분 5%).
  - 출처: https://openrouter.ai/pricing
- 계정 로그인과 API 사용은 분리돼 있다: 대시보드 로그인(Google 등)은 계정 관리용이고, 모델 호출은 어디까지나 API 키로 한다. "내 Claude/ChatGPT 구독을 OpenRouter에 연결" 같은 개념은 없다.

**판정**: OpenRouter는 구독 연동 논의 대상이 아니다. 대신 다중 사용자 서비스에서 가장 단순한 정식 경로 — 사용자 각자가 자기 OpenRouter 키를 연결(또는 서비스 키 + 사용자별 사용량 계측) — 를 제공한다.

---

## 4. 결론 — LMS-BOT에서의 위치

### 4.1 다중 사용자 서비스 기준 판정

| 경로 | 판정 | 근거 |
|---|---|---|
| Anthropic 구독 OAuth를 우리 하네스가 중계 | **(c) 정책상 불가** | 공식 Legal 페이지가 제공·라우팅·보관 셋 다 금지 (1.2). 계정 제재 리스크 |
| Anthropic 무수정 Claude Code 바이너리 호스팅 + 사용자 직접 로그인 | **(b) 조건부 가능** | 공식 예외 (1.3). 단 "우리 에이전트"가 아니라 Claude Code를 올리는 형태라 LMS-BOT의 자체 하네스 설계와는 다른 제품이 됨. Commercial Terms 동의 필요 |
| OpenAI Sign in with ChatGPT — 상용 파트너 | **(a)이나 심사 장벽** | 선정 파트너·제한적 트라이얼 (2.2). 대회 일정 내 승인 보장은 없음 (**미확인**: 신청 절차·기간) |
| OpenAI Sign in with ChatGPT — 오픈소스 플로우 | **(a) 정식 지원 가능** | 모든 오픈소스 파트너에 개방, 자체 등록 (2.2). LMS-BOT을 오픈소스로 공개하는 것이 전제 |
| OpenAI Codex CLI를 사용자 본인 기기에서 실행 | **(b) 로컬 한정 가능** | 1자 클라이언트 + 본인 계정은 정식 사용 (2.1). 서버에서 사용자 토큰을 모아 돌리는 형태는 비공식 (2.3) |
| OpenRouter | **구독 없음 — API 키가 정식 경로** | (3.1) 사용자별 키 연결이 곧 정식 설계 |
| OpenAI/Anthropic API 키 (사용자별 연결) | **(a) 정식 지원 가능** | 양사 모두 제3자 제품의 정식 경로로 명시 |

### 4.2 대회 데모(본인 계정 1개 시연) 기준 권고

1. **기본 데모 경로는 API 키로 간다.** 발표자 본인의 OpenAI/Anthropic API 키 또는 OpenRouter 키(소액 크레딧)면 충분하고, 비용은 데모 규모에서 수 달러 수준, 정책 리스크는 0이다. 심사 중 계정 제재 같은 사고가 날 수 없다.
2. **"구독으로 돌아간다"를 보여주고 싶으면 1자 클라이언트 형태로만 보여준다.** 예: 발표자 노트북에서 Codex CLI(본인 ChatGPT 로그인) 또는 무수정 Claude Code(본인 구독 로그인)를 에이전트 레인 중 하나로 실행하는 장면. 둘 다 제공사가 출하한 표면 + 본인 계정이라 정식 사용이다.
3. **우리 서버 하네스가 구독 OAuth 토큰을 받아 중계하는 데모는 하지 않는다.** Anthropic은 명시 금지 + 실제 집행 이력이 있고, OpenAI도 프로그램 등록 밖이면 비공식이다. "사용자 각자의 구독을 서버에 연결" 그림은 데모에서도 피하는 게 안전하다.
4. **로드맵으로는 OpenAI SIWC 오픈소스 플로우를 적어 둔다.** LMS-BOT을 GitHub 오픈소스로 공개하면 "사용자가 자기 ChatGPT 구독을 연결"이 정식 기능이 될 수 있는 유일한 구독 경로다. Anthropic 쪽은 대응 프로그램이 없으므로 구독 연동 로드맵에서 제외하고 API 키/BYOK로 안내한다.

### 4.3 미확인 사항

- Anthropic Agent SDK 크레딧 분리안의 현행 상태 (보류 유지 여부) — 2차 출처만 존재 (1.4).
- OpenAI SIWC 상용 파트너 신청 절차·심사 기간, 오픈소스 플로우 등록의 세부 요건과 승인 여부 — 문서 수준 확인만 했고 실제 등록 미시도 (2.2).
- OpenAI Terms of Use 원문에서 자격증명 공유·자동화 조항의 정확한 문구 — Help Center와 2차 출처로 갈음했다.

---

## 출처 목록

공식 문서
- Anthropic, Claude Code Legal and Compliance — https://code.claude.com/docs/en/legal-and-compliance?utm_creative=cc_idea_install
- OpenAI Help Center, Using your ChatGPT plan in other apps and sites — https://help.openai.com/en/articles/20001542-using-your-chatgpt-plan-in-other-apps-and-sites
- OpenAI Help Center, Sign in with ChatGPT — https://help.openai.com/en/articles/20001410-sign-in-with-chatgpt
- OpenAI Developers, Quickstart – Sign in with ChatGPT — https://developers.openai.com/siwc/quickstart?translationFallback=ko-KR
- OpenRouter Pricing — https://openrouter.ai/pricing

2차 출처
- The Register, Anthropic clarifies ban on third-party tool access to Claude (2026-02-20) — https://www.theregister.com/software/2026/02/20/anthropic-clarifies-ban-on-third-party-tool-access-to-claude/5014546
- Hermes Agent issue #71575 (Anthropic 공식 문구 인용 모음) — https://github.com/nousresearch/hermes-agent/issues/71575
- headless-relay, Anthropic terms reference — https://github.com/dorukardahan/headless-relay/blob/HEAD/references/anthropic-terms.md
- swift-claw research, ChatGPT subscription auth provider abstraction (2026-07-05) — https://github.com/ivan-magda/swift-claw/blob/HEAD/docs/research/chatgpt-subscription-auth-provider-abstraction-2026-07-05.md
- SSD Nodes, Can Codex use your ChatGPT subscription? — https://www.ssdnodes.com/learn/codex-with-a-chatgpt-subscription
- Enjoy, Which apps can use your ChatGPT Plus or Pro plan in 2026 — https://enjoy.dev/blog/chatgpt-subscription-other-apps/
- Flavio Copes, How to use your ChatGPT subscription in other apps — https://flaviocopes.com/sign-in-with-chatgpt/
- Dbggr, Using your Claude or ChatGPT plan in coding tools: what's allowed — https://dbggr.dev/articles/claude-chatgpt-subscription-coding-tools/
- ARM Learning Paths, Codex CLI — https://learn.arm.com/install-guides/codex-cli/
- DevGems, Is OpenRouter Free in 2026? — https://www.devgems.io/blog/is-openrouter-free-2026
