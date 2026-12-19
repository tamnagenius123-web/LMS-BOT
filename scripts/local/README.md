# 로컬 LMS-BOT (localhost:8787)

실제 gateway·collector·digest·study 워커를 한 Node 프로세스에서 돌려 `http://localhost:8787`로 띄웁니다. 처음부터 끝까지 이 순서로 직접 써 볼 수 있습니다:

1. Google 로그인
2. AI 키를 금고에 봉인
3. 모델·사고 수준 선택
4. 숭실대 계정 연결
5. 첫 읽기

배포가 아닙니다. 데이터는 이 컴퓨터의 `.local/`에만 남습니다.

## 준비

- Node 24 이상, pnpm, Google Chrome. 학교 로그인 창은 설치된 Chrome으로 엽니다.
  - 다른 경로의 Chrome을 쓰려면 `LMS_LOCAL_CHROME`에 경로를 넣습니다.
- 저장소 루트에서 아래 두 명령을 차례로 실행합니다.

```bash
pnpm install
```

```bash
pnpm --filter @lms-bot/web build
```

## Google 로그인 설정 (소유자 1회)

1. **리디렉션 URI 등록**: Google Cloud Console → API 및 서비스 → 사용자 인증 정보 → OAuth 2.0 클라이언트(`workers/gateway/wrangler.toml`의 `GOOGLE_OAUTH_CLIENT_ID`)에 아래 URI를 추가합니다.
   - 등록하지 않으면 Google이 `redirect_uri_mismatch`로 거절합니다.

   ```
   http://localhost:8787/api/auth/google/callback
   http://localhost:8787/api/student/workspace/oauth/callback
   ```

   - 두 번째 URI는 설정의 'Google 계정 연결'(Drive·Gmail·Calendar)이 씁니다.
   - 그 연결은 Drive·Gmail·Calendar 범위를 요청하므로, OAuth 동의 화면의 범위 목록에도 이 범위들이 있어야 합니다.

2. **테스트 사용자 추가**: 앱이 '테스트' 상태라면 로그인할 Google 계정을 테스트 사용자에 넣습니다.
3. **클라이언트 보안 비밀 저장**: 저장소 루트의 `.dev.vars`에 한 줄로 적습니다.
   - `.dev.vars`는 git에 올라가지 않습니다.
   - 값은 채팅·PR·커밋 어디에도 적지 않습니다.

   ```
   GOOGLE_OAUTH_CLIENT_SECRET=<콘솔에서 복사한 값>
   ```

## 실행

```bash
node --import tsx scripts/local/server.ts
```

브라우저에서 `http://localhost:8787`을 엽니다. 단계를 다시 보려면 `http://localhost:8787/?setup=1`을 엽니다.

| 단계 | 하는 일 |
|---|---|
| Google 계정 | 이 Google 계정이 앱 계정(테넌트)이 됩니다. 다른 기기에서도 같은 계정으로 이어집니다. |
| AI 키 봉인 | 숭실대 API Gateway 키를 무료 크레딧 조회로 확인한 뒤에만 금고(AES-GCM)에 봉인합니다. 이후 화면·로그에 나오지 않습니다. |
| 모델·사고 수준 | 가벼운 일·보통 일·깊은 일마다 모델과 `reasoning_effort`(낮음·보통·높음)를 고릅니다. 고른 값이 요청에 그대로 실립니다. 목록은 키의 `/models`가 허락한 모델 중 가격표가 있는 것입니다. |
| 숭실대 계정 | 설정의 계정 연결에서 학번·비밀번호를 넣으면 Chrome 창이 열려 통합 로그인을 한 번 제출합니다. 멈추면 그 창에서 직접 마쳐 주세요(최대 3분). 같은 제출을 반복하지 않습니다. |
| 첫 읽기 | LearningX 과목 목록과 u-Saint 개인 시간표를 읽고, 공지·과제를 수집합니다. |

## 설정값

| 이름 | 기본값 | 뜻 |
|---|---|---|
| `PORT` | `8787` | 포트. 바꾸면 Google 리디렉션 URI도 같이 바꿔 등록합니다. |
| `LMS_LOCAL_STATE` | `.local` | 금고 키, Durable Object SQLite, 학교 세션(봉인), Chrome 프로필 위치 |
| `ACTIVE_TERM` | `2026-2` | 수집 학기 |
| `LMS_LOCAL_CHROME` | 설치된 Chrome | 학교 로그인 창에 쓸 Chrome 경로 |
| `LMS_LOCAL_HEADLESS` | 꺼짐 | `1`이면 창 없이 시도. 멈췄을 때 직접 마칠 수 없으니 평소엔 끄세요. |

## 지우기

`.local/` 폴더를 지우면 이 컴퓨터의 계정·키·세션이 모두 사라집니다. 학교와 게이트웨이 쪽에는 아무것도 남기지 않습니다.
