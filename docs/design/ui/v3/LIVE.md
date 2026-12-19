---
x-lms-scope: inventory-only
---
# 일반 주소의 v3 워크스페이스 — 실제 학생 데이터 (DP03.2)

상태: **draft** (COLLABORATION 설계 산출물 생애주기).
- 소유자 지시 (2026-11-30): "v3 화면을 실제 데이터로 띄워줘", "기존에 만들어진 모듈과 코드를 배선해주고 백엔드랑 이어줘 … 빈 곳들은 깃허브 이슈로 올려줘".
- 보드 단위는 DP03.2다 (`docs/design/demo-snippets/roadmap/units.json`). 앞 결정은 결정 행 270(실제 데이터로 v3를 여는 것은 후속 단위)과 LIVE-01B(일반 주소는 실제 서비스를 읽거나 진실한 상태를 보인다)다.

이 문서는 일반 주소(live 모드)만 다룬다. 앱 구조·계약·옵션·검사 전체는 [`WEB_ARCHITECTURE.md`](WEB_ARCHITECTURE.md)가 정본이다.

## 1. 일반 주소가 보여주는 것

| 주소 | 무엇이 뜨나 |
|---|---|
| 일반 주소 (`/`, 게이트웨이가 서빙) | v3 워크스페이스 **live 모드**. 옵션 a–d, 기본값 c |
| `?mode=preview`, `file:` | 합성 이야기 미리보기 (예전 그대로. `?state=`도 여기서만 듣는다) |

live 모드의 실제 데이터 출처는 둘뿐이다.
- `GET /api/student/overview`: 과목 이름, 요일·교시 문구, 강의실. student-live의 시간표가 **한 번** 읽고 훅으로 넘긴다 (§4).
- `GET /api/student/connection`: 연결 상태, 학교 로그인 확인 상태, 수집 상태와 서버 사유, 그리고 저장된 마지막 수집 라운드(`collection.result`: 라운드 상태와 과목별 collected · awaiting-auth · failed, 실패 사유 코드). student-connect의 로더와 파서(`parseStudentCollectionResult` 포함)를 그대로 쓴다.

그 밖의 영역은 실제 출처가 없다. 영역마다 무엇이 없는지 한국어 이유를 그 자리에 그린다 ("아직 연결 전", "모름"). 합성 fixture 값은 하나도 쓰지 않는다. 학생 자신의 로컬 편집(보드, 노트, 자료, 읽음 표시, 화면 설정, 넘긴 제안)은 실제 데이터라서 그대로 쓴다.

**기존 학생 화면은 그대로다.** student-live가 붙이던 연결·시간표·강의 노트·노트북·검색·메모리·녹음 화면을 고치지 않고, 한 번만 `#lms-account` 패널에 mount한다. 옵션은 그 패널을 자기 '설정' 화면과 '오늘' 화면으로 옮겨 보인다 (§5).

**기본 경로.** 해시가 비었을 때 첫 답으로 한 번 정한다.
- 무엇이든 답이 오면 오늘이고, 해시를 쓰지 않는다. 연결 전 학생도 오늘에 선다 (DP03.3). 연결은 오늘 위에서 첫 실행 무대와 필요해요 띠가 여는 연결 게이트에서 한다 ([`ONBOARDING.md`](ONBOARDING.md)). DP03.2까지는 연결 전이면 `#settings`였다.
- 아직 아무 답이 없으면 정하지 않고 기다린다.
- 이미 다른 화면으로 옮긴 학생은 그 화면에 둔다.

**자기 출처 밖으로는 요청하지 않는다.** live 모드는 옵션 CSS에서 다른 출처의 웹폰트(`@font-face`의 원격 `url()`)와 원격 `@import`를 빼고 넣는다 (`core/switcher.ts` `withoutRemoteFonts`). 학생 페이지는 열렸다는 사실을 제3자(jsDelivr)에게 알리지 않고, 옵션 C(기본값)는 서체 네 개를 자기 폴더(`options/c/fonts/`)에 두고, 빌드가 그것을 data: URL로 넣는다. 그래서 이 필터를 지나도 live가 시안 C 서체로 그려진다 (2026-12-19, `tests/web-c-fonts.test.ts`). a·b·d의 글자는 아직 각 옵션의 대체 서체 스택으로 그린다. 미리보기에서 a·b·d는 원격 서체를 그대로 받는다. 이 불변식은 노트북 E2E(`tests/student-notebooks-chromium.mjs`, 요청 출처가 앱 출처 하나뿐인지 본다)와 check.mjs의 `origin` 검사가 지킨다.

## 2. 부팅 순서 (`src/live/boot.ts`)

1. `#lms-account`에 student-live를 mount한다 (`mountStudentLive(doc, { root, onOverview, onAccount })`). student-live의 시간표가 overview를 읽기 시작한다. boot()보다 먼저 mount해서 v3 스타일이 나중에 붙고, 캐스케이드에서 이긴다.
2. live 소스(`src/live/source.ts`)가 connection을 읽는다. `#app`에는 '학생 계정 상태를 확인하고 있어요…'가 보인다.
3. 첫 connection 답을 **최대 800ms** 기다린 뒤 `boot({ mode: "live", source, options, baseCss })`를 부른다. 기본 경로가 깜빡이지 않게 하려는 것이다. 늦은 답이 오면 그때 기본 경로를 정한다.
4. boot는 live 모드에서 다음과 같이 돈다.
   - `?state=`를 무시하고 review를 'live'로 고정한다.
   - 대본 제안을 만들지 않는다.
   - 학생 데이터는 `lms-bot.v1.live.` 아래에 저장한다. 옵션·테마·모션 선택은 `lms-bot.v1.`에 두고 미리보기와 함께 쓴다.
   - `readback`은 null이고 `demoLabel`에 '합성'이 없다.
   - 옵션 칩은 검토 상태 선택을 숨기고 '실제 학생 데이터 · 없는 정보는 ‘아직 연결 전’으로 보여요'를 보인다.

## 3. 출처 → ViewModel (`src/core/live-model.ts`)

`buildLiveViewModel({ overview, connection, now, state, analyses, art })`는 순수 함수다. fixture를 import하지 않는다. 옵션은 이 값을 그리기만 하고, 아래 매핑을 스스로 셈하지 않는다.

**단계(phase)** 는 connection으로 정한다. overview 401이 먼저 이긴다.

| 단계 | 조건 |
|---|---|
| checking | connection을 아직 못 읽음 |
| signed-out | overview 401, 또는 connection `state: unconnected` |
| rejected | `state: failed`, 또는 verification `rejected` |
| needs-user | `needs_user_action` |
| reauth | verified인데 overview가 `reauth_required` |
| unverified | verification `unavailable` (지금 운영의 모든 학생, §7-1) |
| server-unavailable | connection을 읽지 못함 |
| verified | 그 밖 |

**overview `awaiting_collection`** (main, `workers/gateway/src/student-overview.ts:65-70`): 게이트웨이는 학교 로그인이 확인된 뒤에만 발급된 세션(#753, `studentMemoryVerified`)인데 저장된 시간표가 아직 없을 때 이 값을 준다. 그래서:
- 단계는 verified, 세션은 **valid**(ready와 같은 근거)다.
- 과목 수는 **모름**이다. courses·classes·calendar는 unavailable '아직 저장된 시간표가 없어요 · 설정에서 수집을 시작하거나 다시 시도해 주세요'(student-live의 패널 문구와 같은 뜻)다. '0과목'을 만들지 않는다.
- 필요해요가 하나 있다. 수집 전이면 account '수집을 시작해 주세요'(이유 '… 아직 저장된 시간표가 없어요'), 막혔으면 retry '수집이 막혔어요', 요청했는데도 저장된 것이 없으면 retry '아직 저장된 시간표가 없어요'(설정에서 다시 수집).
- 마스코트는 막혔으면 oops, 그 밖에는 waiting-you다.
- 기본 경로는 오늘이다. 연결된 학생이고, 오늘 화면의 계정 슬롯(§5)에 수집 버튼이 있다.

**저장된 라운드 `collection.result`** (main, `packages/contracts/src/student-collection.ts`). 저장된 스냅숏의 projection이지 HTTP 성공 응답이 아니다. 그래서 '완료'를 말해도 되는 유일한 근거다.
- 과목 맞추기: 라운드의 `courseKey`는 수집기의 시간표 키이고, overview는 그 키를 과목 `id`로 내보낸다 (`workers/collector/src/student-timetable-overview.ts:20`, `timetable.ts` 바인딩). 그래서 **같은 문자열일 때만** 맞춘다. 라운드에 없는 과목은 '결과 모름'(캡션 '이번 수집 결과에 없어요')이다.
- 이어서 남긴 라운드: collection이 'blocked'인데 reason과 result가 함께 있으면, 새 시도가 영수증 없이 실패하고 이전 라운드를 남긴 것이다 (게이트웨이 `recordCollection`). 과목 캡션 앞에 '이전 수집 결과'를 붙이고, `ratio`는 '이전 3/3'이다.
- 말은 같은 화면의 계정 패널(student-connect `describeRound`·`describeConnection`)과 같다. `tests/web-live-model.test.ts`의 `assertAgrees`가 run.summary의 첫 문장과 과목별 낱말·실패 사유가 패널 출력과 맞는지 본다.
- **성공 낱말은 시간표 과목으로 센다** (r2 감사 수리, `roundWords`). 패널은 라운드 자체를 말하고, 워크스페이스의 run은 이 시간표를 말한다. 그래서 '수집 완료'·complete·done은 라운드가 시간표 과목을 **모두** 모았을 때만, '일부 수집'·'부분 완료'는 시간표 과목을 하나라도 모았을 때만 쓴다. 라운드가 시간표 과목을 하나도 덮지 않으면(학기가 바뀐 뒤 연결 화면에 남은 지난 학기 라운드, 시간표가 저장되기 전의 라운드, overview가 답하지 않거나 아직 읽히지 않을 때) 그 라운드는 이 시간표의 잰 값이 아니다: `round` null, `ratio` '모름'('—'), verdict '결과 모름', label '수집 결과 모름', phase stopped, 시간표가 있으면 summary 첫 문장 '저장된 수집 기록에 이 시간표의 과목이 없어요'. 단 overview를 아직 읽지 못했을 때(연결이 먼저 오는 보통 순서의 첫 그림)는 성공 낱말이 시간표를 기다린다: verdict '확인 중', label '수집 결과 확인 중' (요약·마스코트의 '확인 중'과 같다). **'이 시간표의 과목이 없다'는 말은 과목이 있는 시간표를 읽었을 때만 한다** (r2 감사 #2, `runReason`): 읽기 전·읽지 못함(503·403·disconnected)·저장된 시간표 없음에서 그 말은 읽지 않은 과목에 대한 주장이고, 같은 화면의 패널은 그 과목들을 '수집 완료'로 말하고 있을 수 있다. 실패·로그인 낱말(수집 실패, 로그인 확인 필요, 이어서 남긴 라운드)은 계정의 사실이라 덮는 과목과 상관없이 그대로이고, 세션·필요해요도 그것을 따른다. 테스트가 모든 overview × connection × 라운드 모양에서 '완료 낱말 · complete · done ⇔ 시간표 과목 모두 수집'을 본다.

| 라운드 | run.verdict · phase | run.summary 첫 문장 (패널 headline) | 마스코트 | 필요해요 |
|---|---|---|---|---|
| collected (시간표 과목 모두) | 수집 완료 · complete | 수집이 완료됐어요 | done '수집 완료' | 없음 |
| collected (시간표 과목 일부) | 일부 수집 · partial | 일부 과목의 수집을 마쳤어요 | idle-wave '부분 완료' | 없음 |
| collected·partial, 시간표 과목을 하나도 덮지 않음 (overview를 아직 못 읽었으면 '확인 중') | 결과 모름 · stopped (ratio 모름, round null; 읽기 전에는 확인 중 · stopped) | 저장된 수집 기록에 이 시간표의 과목이 없어요 (시간표가 없으면 없음) | idle-wave '연결됨' (저장된 시간표가 아직 없으면 waiting-you, 빈 시간표면 idle-wave '시간표 없음') | 없음 (시간표가 없으면 retry '아직 저장된 시간표가 없어요') |
| partial (수집된 시간표 과목 있음) | 일부 수집 · partial | 일부 과목의 수집을 마쳤어요 | 실패 과목 → oops '부분 완료' | 실패 과목 → retry '설정에서 실패한 과목 다시 수집' |
| partial (수집된 시간표 과목 없음) | 일부만 진행 · partial | 수집이 일부만 진행됐어요 | oops '수집 실패' | 위와 같다 |
| awaiting-auth | 로그인 확인 필요 · stopped | 수집하려면 학교 로그인 확인이 필요해요 | waiting-you | account '학교 로그인을 다시 확인해 주세요' |
| failed | 수집 실패 · failed | 수집을 마치지 못했어요 | oops '수집 실패' | retry '수집을 마치지 못했어요' |
| 이어서 남긴 라운드 | 수집 실패 · failed | 수집을 마치지 못했어요 | oops '수집 막힘' | retry '수집이 막혔어요' (사유) |

과목 하나에 awaiting-auth가 있으면 그 라운드가 학교 로그인을 기다린다는 뜻이라 세션은 expired이고, 필요해요는 account(로그인 다시 확인)가 실패 과목보다 먼저다. **새 항목 수는 여전히 모름이다**: 라운드는 공지를 읽을 수 있게 만들지 않는다 (inbox는 unavailable). 과목 `newCount`는 null이고, 어떤 문구도 '새 항목 N'을 말하지 않는다.

**과목** (overview `ready`일 때만):
- id, 이름, 요일·교시 문구, 강의실을 그대로 쓴다. null은 ''다.
- `meetings`는 문구에서 요일과 교시만 뽑는다 (`parseMeetings`). 요일로 시작하지 않는 조각은 추측하지 않고 버린다. `next`는 '오늘 3-4'나 '목 3-4'다. **시각은 만들지 않는다** (contracts/timetable.ts:7-9).
- 라운드가 있으면 status·statusWord·tone은 collected '수집 완료' ok · awaiting-auth '로그인 확인 필요' need · failed '수집 실패' fail이고, 캡션에 실패 사유(패널과 같은 한국어, 코드는 보이지 않음)와 '새 항목 모름'이 붙는다.
- 라운드가 없으면 status는 'queued'(끝나지도, 돌지도 않음)이고, 진실은 `statusWord`·`caption`이 말한다: 공지 수집 전 · 수집 막힘 · 결과 모름 · 모름.
- `detail`(r2 통합, a·b·c·d 요청)은 캡션에서 상태 낱말과 '새 항목 모름'을 뺀 그 과목 자신의 사유다: 실패 사유, '이전 수집 결과'(이어서 남긴 라운드, 사유가 있으면 ' · 사유'), '이번 수집 결과에 없어요', '수집이 막혔어요', '수집 결과를 아직 읽을 수 없어요', 할 말이 없으면 ''. 옵션은 캡션을 ' · '로 자르지 않고 이것을 쓴다 (b `liveWhy`, a `captionDetail`). 테스트가 모든 overview × connection 짝에서 예전 손 자르기와 같은지 본다.
- `newCount`는 늘 null(모름), `stages`는 모두 none, `collectedAt`은 '', `cost`는 '$—'다.

**수집(run)**:
- id, 창, 소요 시간, 예산이 없다 ('—', '$—').
- 라운드가 있으면 위 표를 따른다 (성공 낱말은 시간표 과목으로 센다). 라운드가 없으면 phase는 막혔을 때만 failed, 그 밖에는 stopped이고, verdict는 수집 전 · 수집 막힘 · '요청됨 · 결과 모름'이다. **라운드 없는 `committed`는 디스패치를 받았다는 뜻일 뿐이라 완료가 아니다.** #843 이후 수집 응답은 늘 라운드를 함께 저장하므로 라운드 없는 `committed`는 그 전에 저장된 기록이다: 연결 구역은 '이전 수집 결과를 확인할 수 없어요. 다시 수집해 주세요.', 온보딩 게이트는 '이전 읽기 결과를 확인할 수 없어요'라고 말한다(ONBOARDING.md §9).
- `ratio`: 과목이 없으면 '—', 라운드가 없거나 시간표 과목을 하나도 덮지 않으면 **'모름'**, 라운드가 있으면 그 라운드가 모은 시간표 과목 수 'n/총'(라운드에 없는 과목은 그 라운드가 모으지 않았으니 셈이 맞다)이다. `collected`는 그 n이다.
- `round`(r2 통합, a·b·c·d 요청): 잰 라운드가 ratio 뒤에 있으면 `{ retained }`, 없으면 null이다. live는 저장된 라운드가 시간표 과목 위에 있을 때만(그래서 ratio가 'n/총' 또는 '이전 n/총'일 때와 정확히 같다), 미리보기는 늘 `{ retained: false }`다. 옵션은 ratio 글자를 파싱하지 않는다 (a `hasRound`, b `liveRound`, c `measuredRatio`·`retainedRound`, d `measuredRatio`가 이것을 읽는다).
- run.summary: 라운드 headline · '시간표 N과목 · 공지·과제는 아직 읽어 오지 못해 새 항목은 모름'. 시간표가 ok가 아니면 courses의 이유 · '새 항목은 모름'이다 ('0과목'은 나오지 않는다).
- `stale`은 늘 true(새 항목 모름), `staleAt`은 null이다.

**세션**: checking · expired(연결 전, 거부, 학생 몫 로그인, 재인증, 학교 로그인을 기다리는 라운드) · unknown(확인 불가, 서버 무응답, overview disconnected·forbidden·unavailable) · valid(확인된 계정에 overview ready 또는 awaiting_collection). `reason`은 서버 문구 그대로라서 영어일 수 있다. 옵션은 보조 글자로만 쓴다.

**필요해요**: 많아야 하나이고, 인계 시트로 가지 않고 `wait`도 없다. 목적지는 key로 정한다 (DP03.3): account는 `{ kind: "connect" }`(그 자리에서 연결 게이트, `ctx.ui.openConnect`), retry는 설정 화면이다. account의 버튼 말은 '…하러 가기'이고 '설정'을 말하지 않는다. DP03.2까지는 모두 설정 화면이었다.

| 상황 | key | 제목 |
|---|---|---|
| 연결 전 | account | 학생 계정을 연결해 주세요 |
| 거부 | account | 학교 로그인이 거부됐어요 · 다시 연결해 주세요 (사유 그대로) |
| 학생 몫 로그인 | account | 학교 로그인을 직접 마쳐 주세요 (사유 그대로) |
| 재인증 | account | LMS 연결이 만료됐어요 · 다시 인증해 주세요 |
| 확인 불가 | account | 학교 로그인을 아직 확인하지 못했어요 |
| 서버 무응답 | retry | 연결 상태를 확인하지 못했어요 |
| 확인됨 · 막힘 (라운드 없음, 또는 이어서 남긴 라운드) | retry | 수집이 막혔어요 (한국어 사유는 그대로, 내부 코드는 패널처럼 감춘다: source_unavailable → '학교 자료에 접근하지 못했어요 …', 그 밖 → '수집을 마치지 못했어요 …') |
| 확인됨 · 라운드에 awaiting-auth | account | 학교 로그인을 다시 확인해 주세요 |
| 확인됨 · 라운드에 failed | retry | 수집하지 못한 과목이 있어요 / 수집을 마치지 못했어요 |
| 확인됨 · 수집 전 | account | 수집을 시작해 주세요 |
| 확인됨 · 요청했는데 시간표 없음 (awaiting_collection) | retry | 아직 저장된 시간표가 없어요 |

**필요해요 수 `needsCount`** (`ViewModel.needsCount: NeedsCount`, core/model.ts `needsCount`가 두 빌더 모두에서 만든다). 옵션은 `needs.length`를 찍지 않고 이것을 찍는다. live 대기열은 계정 일(연결·로그인·수집)만 담고, 공지에서 나올 일(마감·초안·날짜 후보)은 출처가 없다. 그래서 live의 0은 '할 일 없음'이 아니다.

| 상황 | n | badge | phrase | clear |
|---|---|---|---|---|
| availability.needs loading (확인 중, 또는 확인됐는데 overview를 아직 못 읽음) | null | 확인 중 | 필요해요 확인 중 | false |
| live, 1 | 1 | 1 | 필요해요 1 | false |
| live, 0 | 0 | — | 계정 할 일 없음 · 나머지는 모름 | false |
| preview, 2 | 2 | 2 | 필요해요 2 | false |
| preview, 0 | 0 | 0 | 필요해요 없음 | true |

- `complete`는 preview에서만 true다.
- 'clear'(초록 점, 숨긴 알약, '없어요')는 `clear`가 true일 때만 쓴다.
- 빈 대기열 자리에는 `availability.needs.reason`이 있으면 그것을 그린다 (live 0: '학생 계정에서 할 일은 없어요 · 공지·마감에서 나올 일은 아직 연결 전이라 모름').

**과목 수**: 옵션은 `availability.courses`가 ok이거나 empty일 때만 'N과목'을 쓴다. empty는 저장된 시간표에 과목이 없다는 뜻(ready, 0과목)뿐이다. 아직 시간표가 없으면(disconnected, awaiting_collection) unavailable이라 '과목 모름'이다.

**마스코트**: 학생이 할 일이 있으면 waiting-you, 확인 중이면 reading, 서버가 답하지 않거나 막히거나 실패한 과목이 있으면 oops('부분 완료'는 시간표 과목을 하나라도 모았을 때만), 저장된 라운드가 시간표 과목을 모두 모았으면 done '수집 완료', 일부만 덮으면 idle-wave '부분 완료', 연결되고 준비되면 idle-wave다. sleepy는 live에서 나오지 않는다 (새 항목이 없다는 뜻이라서).

**시계**: 브라우저 시계를 KST로 쓴다. `weekLabel`은 '이번 주'다 (학기 주차는 서버만 안다). 주는 월–일이고, 수업은 `allDay`의 'class' 칩('<과목> <교시>', 메모 '시간표 · 요일과 교시만 알아요')으로만 놓는다.

**수집 기록 (`ctx.ui.renderReadback`)**: live는 합성 DemoReadback을 그리지 않는다. 저장된 라운드가 있으면 `verdict · ratio`와 과목별 '이름 · 낱말 — 사유'(칩과 같은 낱말), 그 아래 `availability.run.reason`을 그린다. 없으면 그 이유만 그린다 (`liveReadback`). 예전의 '실제 수집 기록을 읽어 오는 기능은 아직 연결 전이에요.'는 라운드 옆에서 거짓이 되어 뺐다 (a·d 요청).

**비어 있는 것**: inbox, classes, deadlines, todos, candidates, 하위 워커, 도구, 구간, sources, `readback`(DemoReadback) 값. 활동 기록은 학생 자신의 로컬 에이전트 턴뿐이다. 사용량은 '모름'이다. 보드는 학생 자신의 보드(빈 `LIVE_BOARD` 시작)이고 tray는 비어 있다. 노트는 학생 자신의 로컬 노트 가운데 시간표에 있는 과목의 것만 보인다. 복습 노트는 state 'none'이다.

## 4. availability 영역과 이유

`ViewModel.availability: Record<Area, { state: ok|empty|loading|unavailable; reason }>`. reason은 한국어 UI 문구이고, 옵션은 그 영역 자리에 그대로 그린다. 미리보기는 모든 영역이 ok, reason ''이다.

| 영역 | live 상태 | 이유 |
|---|---|---|
| inbox | unavailable | 공지·과제 본문을 읽어 오는 서버 기능이 아직 연결 전이에요 · 새 항목은 0이 아니라 모름 |
| deadlines | unavailable | 마감을 읽어 오는 서버 기능이 아직 연결 전이에요 |
| study | unavailable | 복습 노트 초안을 만드는 서버 기능이 아직 연결 전이에요 |
| usage | unavailable | 사용량과 비용 기록이 아직 연결 전이에요 |
| agent | unavailable | 에이전트 제안과 하위 작업이 아직 연결 전이에요 |
| needs | loading → ok / empty | 확인 중이면, 또는 확인된 계정인데 overview를 아직 못 읽었고 할 일이 없으면 '학생 계정 상태를 확인하고 있어요'다. empty는 '학생 계정에서 할 일은 없어요 · 공지·마감에서 나올 일은 아직 연결 전이라 모름'이다 |
| run | loading · unavailable · ok | 확인 중 / 연결 상태를 확인하지 못했어요 / 학생 계정을 연결하기 전이에요 / ok에도 '수집 시각·비용은 아직 연결 전이에요 · 저장된 수집 기록이 없어 과목별 결과는 모름' (저장된 라운드가 시간표 과목 위에 있으면 '수집 시각·비용은 아직 연결 전이에요 · 과목별 결과는 마지막 수집 기록이에요 · 새 항목 수는 모름', 라운드가 읽은 시간표의 과목을 하나도 덮지 않으면 '… · 저장된 수집 기록에 이 시간표의 과목이 없어 과목별 결과는 모름'. 그 말은 과목이 있는 시간표를 읽었을 때만이고, 저장된 라운드가 있어도 overview를 아직 못 읽었으면 '… · 시간표를 확인하는 중이라 과목별 결과는 아직 모름', 503·403·disconnected면 '… · 시간표를 읽지 못해 과목별 결과는 모름', awaiting_collection이면 '… · 저장된 시간표가 없어 과목별 결과는 모름', 빈 시간표면 '… · 시간표에 과목이 없어 과목별로 보여 줄 결과가 없어요' — r2 감사 #2). 과목별 결과의 통로(`collection.result`)는 main에서 생겼으므로 '과목별 결과는 아직 연결 전'이라고 하지 않는다 |
| courses | ok · empty · loading · unavailable | ready+과목 → ok. ready 0과목 → empty '아직 수집된 시간표가 없어요'. disconnected → unavailable 'LMS가 아직 연결되지 않았어요 · 연결한 뒤 시간표를 볼 수 있어요'. awaiting_collection → unavailable '아직 저장된 시간표가 없어요 · 설정에서 수집을 시작하거나 다시 시도해 주세요'. 401 '학생 계정 연결이 필요해요 …'. reauth 'LMS 연결이 만료됐어요 …'. 403 '학교 로그인이 확인되기 전이라 시간표를 볼 수 없어요'. 503 '시간표 서비스가 응답하지 않아요 · 미리보기 데이터로 대신 표시하지 않아요' |
| classes | courses가 ok면 unavailable | 교시 시각이 아직 없어요 · 시간표의 요일과 교시만 알아요 (아니면 courses와 같다) |
| calendar | courses가 ok면 ok | 요일과 교시만 보여요 · 수업 시각과 마감은 아직 연결 전이에요 (아니면 courses와 같다) |
| board | ok / empty | 보드가 비어 있어요 · 직접 붙인 카드와 메모만 이 브라우저에 저장돼요 |
| notes | ok / unavailable | 새 노트 만들기는 아직 연결 전이에요 · 과목별 강의 노트는 설정에서 써요 |

할 일과 날짜 후보는 영역이 따로 없다. 둘 다 공지 본문에서 나오므로 옵션이 inbox 이유를 따르거나 칸을 뺀다 (§8).

## 5. 임베드 훅 · 설정 경로 · 계정 패널 포털

**student-live 훅** (`src/student-live.ts`). 덧붙이기만 했고, 옵션을 주지 않으면 동작이 예전과 같다.
- `mountStudentLive(doc, { recording?, root?, onOverview?, onAccount? })`
  - `root`: `#app` 대신 이 요소에 mount한다.
  - `onOverview`: 시간표 자신의 overview 읽기 결과를 넘긴다. 요청을 더 만들지 않는다.
  - `onAccount('changing' | 'changed')`: 연결 화면의 계정 변경 알림을 넘긴다.
- `fenceOverview(read, onOverview)`: 가장 최근 읽기만 넘기고, 계정 변경이 시작되기 전에 출발한 읽기는 버린다.
- 결과로 **한 번 로드에 overview 요청은 정확히 한 번**이다. `tests/student-overview-chromium.ts`(상태 `[401]` → `[401,200]`)와 check.mjs `overview` 검사가 지킨다(둘 다 `?onboarding=0`으로 열어 첫 실행 무대 없이 잰다).
  - 예외 하나 (DP03.3 repair R15): 첫 실행 무대의 04가 열릴 때 `LiveSource.refresh()`가 연결·구역·시간표를 다시 읽어 overview를 한 번 더 요청한다. 01–03 사이에 다른 탭에서 연결했으면 그 상태로 보이게 하려는 것이고, 계정 패널의 [다시 확인] 버튼들이 보내는 것과 같은 요청이다(새 엔드포인트 없음, `LiveSource.refresh` 계약)([`ONBOARDING.md`](ONBOARDING.md) §10 04 게이트). 그래서 무대가 뜬 로드에서 00 → 바로 학교 계정 연결은 **정확히 두 번**(04 전에 한 번, 04가 열린 뒤 한 번)이고, `check-onboarding.mjs` exits 묶음(live)의 `overview` 판정이 지킨다(repair r8 merge-1).

**설정 경로.** `ViewId`에 `settings`가 있다. `#settings`는 네 옵션 모두 설정 화면이다 (a `settings.ts`, b `settings.ts`, c `settings.ts`, d `settings.ts`). 사이드바, 폰 탭바(6칸), ⌘K '이동 · 설정', G S 단축키로 들어간다. live에서는 옵션의 연결 화면 입구(`ctx.ui.openConnections()`)가 `go("settings")`다. live에는 합성 연결 대화상자가 없다.

**연결 게이트** (DP03.3, [`ONBOARDING.md`](ONBOARDING.md) §9). 필요해요의 account 일(`{kind:"connect"}`)과 첫 실행 무대의 04는 설정으로 가지 않는다. `ctx.ui.openConnect`가 그 자리에 게이트를 열고, 계정 패널에서 `#live-connection` 구역만 빌려 와(`connectSlot`, accountSlot과 같은 토큰 규칙) 닫을 때 돌려준다. 폼과 비밀번호 칸은 그 구역 하나뿐이다. 첫 수집은 게이트의 [첫 읽기 시작]을 학생이 누를 때만 보낸다. retry 일은 여전히 설정 화면이다. 구역의 상태 요소는 보이지 않는 이름표 `data-presentation`(`ConnectionPresentation.kind`, 요청 중이면 checking·connecting·collecting·disconnecting)을 달고, 게이트 안에서만 게이트가 자기 말로 이미 하는 줄(거부 헤드라인과 사유 없음 폴백, 미연결 둘째 줄)을 CSS로 숨긴다. 설정의 구역은 문구도 보이는 것도 그대로다 (DP03.3 repair r5, [`ONBOARDING.md`](ONBOARDING.md) §9).

**계정 패널 포털** `ctx.ui.accountSlot(el) → park()`:
- 패널 하나(`#lms-account`)를 `el`로 **옮긴다**. DOM 이동이지 다시 mount하는 것이 아니다. 그래서 입력 중인 값과 overview 한 번 읽기가 유지된다.
- 마지막 슬롯만 패널을 가진다. 예전 슬롯의 `park`는 아무것도 하지 않는다.
- core가 스스로 park하는 때:
  - 옵션을 바꾸기 직전;
  - 경로가 바뀌거나 모델 알림이 온 뒤, 슬롯이 문서에서 떨어졌으면.
- 옵션 쪽 관례:
  - 보일 때 `park ??= ctx.ui.accountSlot(slot)`, 떠날 때와 unmount 때 `park?.(); park = null`.
  - 패널을 가진 슬롯 위에 park 없이 innerHTML을 쓰지 않는다.
  - 옵션은 미리보기 패널의 `.lms-account__title`을 자기 제목과 겹치면 숨겨도 된다 (네 옵션 모두 숨긴다).
- CSS 훅:
  - 패널 `.lms-account[data-source="preview"|"live"]`, 주차장 `#lms-account-park`.
  - live 내용은 student-live 그대로다: `.student-live`, `#live-connection`, `#live-course-list`, `#live-retry`, `.live-connect-form`, `.course-notes` …. 구역 상태 `#live-connection [role="status"][data-presentation]`은 core의 게이트 CSS만 읽는다(옵션은 이 이름표로 줄을 숨기지 않는다).
  - 옵션은 틀(테두리, 배경, 서체, 버튼 모양)만 바꾸고 안쪽 동작은 건드리지 않는다.

| 옵션 | 오늘의 슬롯 | 설정의 슬롯 |
|---|---|---|
| a | `#today-acct` (요약 아래 '학생 계정' 칸) | `#set-acct` |
| b | `#todayAcct` | `#setAcct` |
| c | `#c-today-slot` | `#c-set-slot` |
| d | `#d-today-slot` | `#d-set-slot` |

미리보기 패널은 정직한 안내 한 단락이다: "미리보기는 실제 학생 계정과 연결되지 않아요 …". 그리고 합성 연결 대화상자(개발자용 경로 선택)를 여는 버튼이 있고, 그 이름은 옵션 팔레트의 낱말 그대로 '연결 · LMS 세션 · 경로 · 예시'다(DP03.3 r3 D1: 학생 연결 화면처럼 읽히는 이름을 쓰지 않는다). 미리보기의 연결 게이트에는 이 버튼이 없고 안내 단락만 있다. 안내의 낱말은 예시 칩과 같은 '예시'다('…모두 예시예요').

## 6. 펜싱과 저장

- **계정 변경.**
  - 'changing'이면 live 소스가 overview와 connection을 함께 비우고 epoch를 올린다. 그 전에 출발한 답은 버린다.
  - 'changed'이면 connection을 다시 읽는다. overview는 시간표가 스스로 다시 읽는다.
  - 그 사이 과목은 예전 계정 것이 아니라 '확인 중'이다.
- **pagehide / pageshow(persisted).** pagehide에서 비우고 막는다. 뒤로 가기 캐시로 돌아오면 connection을 다시 읽는다. 시간표도 자체 규칙으로 같은 일을 한다 (DP03.1).
- **저장.** 학생 데이터는 `lms-bot.v1.live.*`(보드, 노트, 자료, 읽음, 넘긴 제안 `agent.passed`)다. 미리보기 탭의 편집은 live 탭으로 넘어오지 않고, 반대도 같다. 탭 사이 동기화는 live 키만 읽는다.
- **live 액션.**
  - 로컬에서 그대로 동작한다: board.apply·reset, notes.apply, materials.*, prefs.*, agent.accept·reject·undo·pass, openSource(자료).
  - 거절하고 그렇게 말한다:
    - `agent.propose`는 '에이전트 제안은 아직 연결 전이에요 …'를 알리고 null을 낸다.
    - `run.confirmLogin`·`run.retry`는 설정 화면으로 가서 알린다. 타이머나 가짜 재개는 없다.
    - `study.confirm`은 false, inbox의 보드·노트 보내기는 null, `plan.acceptAgent`는 []를 낸다.
    - `setReview`는 아무것도 하지 않는다.

**검사** (`apps/web/scripts/check.mjs` live, r2 통합). 흉내 낸 학생 API 상태는 열이다: signed-out, unverified, ready, r2에 더한 셋, r2 감사 수리에 더한 둘, r2 감사 #2 수리에 더한 둘.
- checking: ready와 같은 답을 6초 붙잡고 2초에 읽는다. 부팅이 800ms 뒤 그리므로 그 화면은 아무것도 답하지 않은 상태다. `held` 검사가 읽기 전에 답이 오지 않았는지 본다.
- awaiting: 확인됨·수집 전, overview 200 `awaiting_collection`.
- collected: 확인됨, 세 시험 과목 위의 저장된 라운드 partial (수집 완료 · 실패 source_unavailable · 로그인 확인 필요 reauth_required). 게이트웨이는 다 모으지 못한 라운드를 'blocked'·reason null로 기록한다 (`workers/gateway/src/student-connection.ts:298`). 'committed' + partial은 student-connect 파서가 거절하는 짝이라 쓰지 않는다.
- rollover: 확인됨·committed, 지난 학기 과목 하나(시간표에 없는 키) 위의 collected 라운드, overview ready 세 시험 과목. 학기가 바뀐 뒤 연결 화면에 남는 모양이다. 수리 전 빌드는 네 옵션 모두 '수집 완료 · 0/3'과 done 마스코트를 그렸다.
- late: collected와 같은 답인데 overview가 연결보다 300ms 늦게 온다 (실제 네트워크의 보통 순서). 수리 전 b의 오늘 '오늘 수업' 카드가 '시간표를 확인하고 있어요'에 머물렀다.
- down (r2 감사 #2): 확인됨·committed, 세 시험 과목 모두 위의 collected 라운드, overview 503. 시간표를 읽지 못하므로 라운드가 어느 과목을 덮는지는 모름이다.
- early (r2 감사 #2): down과 같은 연결인데 overview(ready, 세 시험 과목)가 6초 늦게 오고 2초에 읽는다. late는 자리 잡은 뒤에만 읽으므로 이 첫 그림을 보지 못했다.

`done` 검사(진실성): core가 시간표 과목을 하나도 모으지 않았다고 하면(`run.counts.collected` 0) 계정 패널(`#lms-account`, 라운드 자체를 말한다) 밖의 보이는 글자·title·aria-label에 '수집 완료'·'수집이 완료'가 없어야 한다. `settled` 검사: checking 밖의 모든 상태에서 core가 loading인 영역이 없으면 계정 패널 밖에 '확인하고 있어요'가 남아 있으면 안 된다 (첫 그림 뒤에 온 답이 모든 카드에 닿았는지). 수리 전 빌드(b00fcb93)에서 rollover 40렌더 중 40렌더가 `done`으로(그중 28렌더는 `count`의 0/3으로도), late의 b 오늘·기본 3렌더가 `settled`로 FAIL했다.

`scoped` 검사(진실성, r2 감사 #2): core가 과목이 있는 시간표를 읽지 않았으면(`availability.courses`가 ok가 아님 — 읽기 전·503·403·저장된 시간표 없음) 계정 패널 밖의 보이는 글자·title·aria-label에 '이 시간표의 과목이 없'이 없어야 한다. 수리 전 빌드(`e9a410e5…`)에서 down·early 80렌더 중 22렌더(a 오늘·과목·기본, b 오늘·기본, c 설정, d 설정)가 FAIL했다.

`count` 검사(진실성): 셀 수 없는 영역에 센 0이 그려지면 FAIL이다. 셀 수 있는지는 check.mjs가 정하지 않고 core에 묻는다: 상태의 흉내 답을 페이지와 같은 읽기 함수와 `buildLiveViewModel`에 넣어(esbuild로 묶음) availability가 ok·empty인 영역만 셀 수 있다. needs는 `needsCount.clear`일 때만, run은 `run.round`가 있을 때만이다. 보는 곳은 옵션의 수 요소 `[data-lms-count="needs"]`(네 옵션의 알약·탭 배지·⌘J 제목), `[data-lms-region]` 글자의 홀로 선 0·00, 보이는 페이지 글자·title·aria-label의 영역 문구(필요해요 0 · 필요해요 없음 · 0과목 · 새 항목 0 · 0건 · 새로 온 것이 없어요 · 마감 없음 · 복습 0 · 0/n · $0)다. '0이 아니라 모름'·'0건이 아니라'는 어느 층에서도 세지 않는다 (DP03.3 U6: 옵션이 받은 것을 `data-lms-region="inbox"`로 달자 core 사유 '새 항목은 0이 아니라 모름'이 그 영역 안에 그대로 보였다). 음성 대조 여섯 개(옵션이 needs.length를 찍음, core 배지 0, 없는 시간표의 0과목, 캡션의 '새 항목 0', 라운드 없는 0/3, 필요해요 띠의 맨 0)가 모두 이 검사로 FAIL한다. 옛 빌드(r2 core 뒤, 옵션 수정 전)에서는 a·b·c의 '필요해요 0'이 84렌더 중 20렌더에서 걸린다.

## 7. 없는 것과 이유 (백엔드)

현재 트리에서 다시 확인했다. 줄 번호와 '가장 작은 백엔드 변경'을 단 이슈 초안은 DP03.2 단위 산출물(백엔드 이슈 초안)에 있다. 아직 GitHub 이슈로 올리지 않았다.

1. **운영의 학교 로그인 확인이 묶여 있지 않다.**
   - `LMS_VERIFY`가 없어서 `blockedLmsVerification`이 늘 unavailable을 답한다 (`workers/gateway/src/student-connection.ts:45-49,185`). 그래서 세션 권한은 `[]`다 (`:135`).
   - 그 결과 overview 403, 수집 403, 강의 노트·노트북·메모리 403이다. 운영 학생은 모두 'unverified' 화면을 본다.
   - 관련 단위: BA12.1, BA11 (blocked_source).
2. **운영에서 시간표가 커밋되지 않는다.**
   - collector `/actions`는 audit이 없어 503 `worker_unavailable`이다 (`packages/core/src/worker-entrypoint.ts:70-72`). collector wrangler.toml은 VAULT와 ACTIVE_TERM만 묶는다.
   - `timetable-sync.sync`를 부르는 실행 경로가 없다.
3. **수집 디스패치가 라운드를 시작하지 못한다.**
   - 게이트웨이는 `input: {tenantId, userId}`를 보낸다 (`student-connection.ts:304`). fan-out은 `roundId`·`day`·`targetCourses`를 요구한다 (`workers/collector/src/fanout.ts:77-82`).
   - fan-out 등록에 필요한 바인딩이 없다 (`workers/collector/src/composition.ts:50-60`).
4. ~~수집 결과를 버린다.~~ main에서 해결됐다: 게이트웨이가 라운드 영수증을 `collection.result`로 저장하고 연결 화면에 싣는다 (`workers/gateway/src/student-connection.ts:297-299`). v3는 그것을 읽는다 (§3). 남은 것은 수집 시각(`collectedAt`)과 비용이다.
5. **공지·과제 본문과 근거를 읽는 경로가 없다.** 게이트웨이는 DIGEST 바인딩을 선언만 하고 쓰지 않는다 (`workers/gateway/wrangler.toml:57-59`).
6. **마감·일정 읽기 경로가 없다.**
7. **overview `updatedAt`이 늘 null이다** (`workers/collector/src/student-timetable-overview.ts:18`).
8. **교시 → 시각 표가 없다.** 계약상 시각을 만들지 않는다 (`packages/contracts/src/timetable.ts:7-9`).
9. **세션 만료·재인증이 브라우저에 오지 않는다.** 그리고 projection은 `reauth_required`를 내지 않는다.
10. **학생별 사용량·비용 읽기가 없다.**
11. **학생용 에이전트 제안·하위 작업 경로가 없다.**
12. **복습 노트 초안 경로가 없다.** STUDY 바인딩은 선언만 돼 있다.

백엔드가 아닌 것이 둘 있다. 둘 다 연결 화면(student-connect, BE07 레인)의 문구이고, DP03.2는 다른 레인의 파일이라 고치지 않았다.
- 라운드 **없이** `committed`인 상태를 아직 '수집이 완료됐어요.'라고 쓴다 (`apps/web/src/student-connect.ts:233`). v3는 같은 상태를 '요청됨 · 결과 모름'이라고 한다. 라운드가 있는 상태는 두 화면이 같은 말을 쓴다 (§3). BA10 문구에 맞게 그 레인에서 고쳐야 한다.
- 라운드의 과목 줄이 과목 이름이 아니라 수집기 키를 그대로 쓴다 ('2026-2/VRF1001/01: 수집 완료', `describeRound` `:157`). v3는 같은 라운드를 과목 이름으로 쓴다 (`courseKey`가 overview 과목 id와 같으므로).

## 8. 남은 것

- 할 일·날짜 후보 영역(a·c·d 요청): 지금은 옵션마다 inbox 이유를 따르거나 칸을 뺀다. 공지 읽기 경로(§7-5)가 생길 때 영역으로 올린다. 소비자 없이 영역만 만들지 않는다.
- '오늘의 수업' 도우미(b 요청): 네 옵션이 `courses[].meetings`와 `clock.dayIndex`로 같은 필터를 쓴다. 교시 시각(§7-8)이 오면 `classes`가 그 자리를 채우므로, 그때 합친다.
- live 보드 비우기의 되돌리기(b 요청): 지금 보드를 비우는 옵션은 b 하나이고, b가 확인을 받는다. 두 번째 호출자가 생기면 core에서 확인이나 되돌리기를 맡는다.
- 계정 표시 이름(d 요청): loginId는 연결 화면이 이미 보여준다. 옵션 크롬으로 사용자 식별자를 넓히지 않는다.
- 서체 셀프 호스팅: c는 원본 서체를 문서에 넣어 해결했다. 문서 gzip이 약 1.19 MB 커졌다 (결정 행 c-self-hosted-fonts). 남은 것은 a·b·d와, 서체를 문서와 따로 캐시되는 같은 출처 파일로 내보내 첫 로드 크기를 되돌리는 일이다.
- check.mjs의 `count` 수 요소 훅은 지금 needs만 단다. 과목 수·수집 비율 같은 큰 숫자 칸은 문구 층(0과목, 0/n)이 잡는다. 두 번째 영역의 수 요소가 필요해지면 그 옵션이 `data-lms-count="<영역>"`를 단다.
- b 미리보기: 1440에서 ⌘J 패널을 열면 상단 바가 넘쳐 테마 버튼이 패널 밖으로 밀린다 (r2 전부터). b는 live에서만 고쳤다. 미리보기를 바이트 그대로 두는 것이 이번 라운드의 조건이라 미리보기 쪽 CSS 한 줄은 b 레인이나 소유자 결정으로 넘긴다.
- d 미리보기의 유령 제안: 데스크톱에서는 ✓/✕ 없이 'Tab · Esc' 안내만 있어 마우스로 넘길 수 없다 (r1 감사 비차단 메모). r2 d 레인이 데스크톱에도 ✓/✕를 보이게 했으나 그 CSS가 미리보기를 바꿔서 (r2 감사 회귀, d 노트 1440 픽셀 1.5%) 되돌렸다. 유령 제안은 live에 나오지 않으므로 (`ghostHint`가 `app.live()`면 그리지 않는다) live 쪽에만 거는 규칙은 죽은 코드라 두지 않았다. 미리보기 디자인을 바꾸는 일이라 d 레인이나 소유자 결정으로 넘긴다.
- 빌드 결과에는 미리보기용 fixture와 readback JSON이 바이트로 남는다 (한 파일 빌드). live는 그것을 그리지 않는다. check.mjs `leak` 검사는 스크립트를 빼고 페이지 글자와 title·aria-label·placeholder·alt를 본다.
