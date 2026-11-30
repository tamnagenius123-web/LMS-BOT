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
- `GET /api/student/connection`: 연결 상태, 학교 로그인 확인 상태, 수집 상태와 서버 사유. student-connect의 로더와 파서를 그대로 쓴다.

그 밖의 영역은 실제 출처가 없다. 영역마다 무엇이 없는지 한국어 이유를 그 자리에 그린다 ("아직 연결 전", "모름"). 합성 fixture 값은 하나도 쓰지 않는다. 학생 자신의 로컬 편집(보드, 노트, 자료, 읽음 표시, 화면 설정, 넘긴 제안)은 실제 데이터라서 그대로 쓴다.

**기존 학생 화면은 그대로다.** student-live가 붙이던 연결·시간표·강의 노트·노트북·검색·메모리·녹음 화면을 고치지 않고, 한 번만 `#lms-account` 패널에 mount한다. 옵션은 그 패널을 자기 '설정' 화면과 '오늘' 화면으로 옮겨 보인다 (§5).

**기본 경로.** 해시가 비었을 때 첫 답으로 한 번 정한다.
- 학생 계정이 연결 전이면 `#settings`다 (연결 화면 `unconnected`, 또는 overview 401). `history.replaceState`로 바꾼다.
- 그 밖에는 오늘이고, 해시를 쓰지 않는다.
- 이미 다른 화면으로 옮긴 학생은 그 화면에 둔다.

**자기 출처 밖으로는 요청하지 않는다.** live 모드는 옵션 CSS에서 다른 출처의 웹폰트(`@font-face`의 원격 `url()`)와 원격 `@import`를 빼고 넣는다 (`core/switcher.ts` `withoutRemoteFonts`). 학생 페이지는 열렸다는 사실을 제3자(jsDelivr)에게 알리지 않고, 글자는 각 옵션의 대체 서체 스택으로 그린다. 미리보기는 원격 서체를 그대로 받는다. 이 불변식은 노트북 E2E(`tests/student-notebooks-chromium.mjs`, 요청 출처가 앱 출처 하나뿐인지 본다)와 check.mjs의 `origin` 검사가 지킨다. 서체 셀프 호스팅은 후속이다.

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

**과목** (overview `ready`일 때만):
- id, 이름, 요일·교시 문구, 강의실을 그대로 쓴다. null은 ''다.
- `meetings`는 문구에서 요일과 교시만 뽑는다 (`parseMeetings`). 요일로 시작하지 않는 조각은 추측하지 않고 버린다. `next`는 '오늘 3-4'나 '목 3-4'다. **시각은 만들지 않는다** (contracts/timetable.ts:7-9).
- status는 'queued'(끝나지도, 돌지도 않음)이고, 진실은 `statusWord`·`caption`이 말한다: 공지 수집 전 · 수집 막힘 · 결과 모름 · 모름. `newCount`는 null(모름), `stages`는 모두 none, `cost`는 '$—'다.

**수집(run)**:
- id, 창, 소요 시간, 예산이 없다 ('—', '$—').
- phase는 막혔을 때만 failed, 그 밖에는 stopped다. **complete가 되는 일은 없다.**
- verdict는 수집 전 · 수집 막힘 · '요청됨 · 결과 모름'이다. 게이트웨이의 `committed`는 디스패치를 받았다는 뜻일 뿐이다.
- `ratio`는 과목이 있으면 **'모름'**, 없으면 '—'다. '0/3'처럼 잰 0으로 읽히는 값을 내지 않는다.
- `stale`은 늘 true(새 항목 모름), `staleAt`은 null이다.

**세션**: checking · expired(연결 전, 거부, 학생 몫 로그인, 재인증) · unknown(확인 불가, 서버 무응답) · valid(확인된 계정에 overview ready일 때만). `reason`은 서버 문구 그대로라서 영어일 수 있다. 옵션은 보조 글자로만 쓴다.

**필요해요**: 많아야 하나이고, 목적지는 언제나 설정 화면이다. 인계 시트로 가지 않고 `wait`도 없다.

| 상황 | key | 제목 |
|---|---|---|
| 연결 전 | account | 학생 계정을 연결해 주세요 |
| 거부 | account | 학교 로그인이 거부됐어요 · 다시 연결해 주세요 (사유 그대로) |
| 학생 몫 로그인 | account | 학교 로그인을 직접 마쳐 주세요 (사유 그대로) |
| 재인증 | account | LMS 연결이 만료됐어요 · 다시 인증해 주세요 |
| 확인 불가 | account | 학교 로그인을 아직 확인하지 못했어요 |
| 서버 무응답 | retry | 연결 상태를 확인하지 못했어요 |
| 확인됨 · 수집 전 | account | 수집을 시작해 주세요 |
| 확인됨 · 막힘 | retry | 수집이 막혔어요 (수집 사유 그대로) |

**마스코트**: 학생이 할 일이 있으면 waiting-you, 확인 중이면 reading, 서버가 답하지 않거나 막히면 oops, 연결되고 준비되면 idle-wave다. 완료(done·sleepy)는 live에서 나오지 않는다.

**시계**: 브라우저 시계를 KST로 쓴다. `weekLabel`은 '이번 주'다 (학기 주차는 서버만 안다). 주는 월–일이고, 수업은 `allDay`의 'class' 칩('<과목> <교시>', 메모 '시간표 · 요일과 교시만 알아요')으로만 놓는다.

**비어 있는 것**: inbox, classes, deadlines, todos, candidates, 하위 워커, 도구, 구간, sources, readback. 활동 기록은 학생 자신의 로컬 에이전트 턴뿐이다. 사용량은 '모름'이다. 보드는 학생 자신의 보드(빈 `LIVE_BOARD` 시작)이고 tray는 비어 있다. 노트는 학생 자신의 로컬 노트 가운데 시간표에 있는 과목의 것만 보인다. 복습 노트는 state 'none'이다.

## 4. availability 영역과 이유

`ViewModel.availability: Record<Area, { state: ok|empty|loading|unavailable; reason }>`. reason은 한국어 UI 문구이고, 옵션은 그 영역 자리에 그대로 그린다. 미리보기는 모든 영역이 ok, reason ''이다.

| 영역 | live 상태 | 이유 |
|---|---|---|
| inbox | unavailable | 공지·과제 본문을 읽어 오는 서버 기능이 아직 연결 전이에요 · 새 항목은 0이 아니라 모름 |
| deadlines | unavailable | 마감을 읽어 오는 서버 기능이 아직 연결 전이에요 |
| study | unavailable | 복습 노트 초안을 만드는 서버 기능이 아직 연결 전이에요 |
| usage | unavailable | 사용량과 비용 기록이 아직 연결 전이에요 |
| agent | unavailable | 에이전트 제안과 하위 작업이 아직 연결 전이에요 |
| needs | loading → ok / empty | 확인 중이면 '학생 계정 상태를 확인하고 있어요'다 |
| run | loading · unavailable · ok | 확인 중 / 연결 상태를 확인하지 못했어요 / 학생 계정을 연결하기 전이에요 / ok에도 '수집 시각·비용·과목별 결과는 아직 연결 전이에요' |
| courses | ok · empty · loading · unavailable | ready+과목 → ok. ready 0과목 '아직 수집된 시간표가 없어요'. disconnected '… 학교 시간표가 연결되면 보여요'. 401 '학생 계정 연결이 필요해요 …'. reauth 'LMS 연결이 만료됐어요 …'. 403 '학교 로그인이 확인되기 전이라 시간표를 볼 수 없어요'. 503 '시간표 서비스가 응답하지 않아요 · 미리보기 데이터로 대신 표시하지 않아요' |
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
- 결과로 **한 번 로드에 overview 요청은 정확히 한 번**이다. `tests/student-overview-chromium.ts`(상태 `[401]` → `[401,200]`)와 check.mjs `overview` 검사가 지킨다.

**설정 경로.** `ViewId`에 `settings`가 있다. `#settings`는 네 옵션 모두 설정 화면이다 (a `settings.ts`, b `settings.ts`, c `settings.ts`, d `settings.ts`). 사이드바, 폰 탭바(6칸), ⌘K '이동 · 설정', G S 단축키로 들어간다. live에서는 모든 연결 입구(`ctx.ui.openConnections()`)가 `go("settings")`다. live에는 합성 연결 대화상자가 없다.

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
  - live 내용은 student-live 그대로다: `.student-live`, `#live-connection`, `#live-course-list`, `#live-retry`, `.live-connect-form`, `.course-notes` ….
  - 옵션은 틀(테두리, 배경, 서체, 버튼 모양)만 바꾸고 안쪽 동작은 건드리지 않는다.

| 옵션 | 오늘의 슬롯 | 설정의 슬롯 |
|---|---|---|
| a | `#today-acct` (요약 아래 '학생 계정' 칸) | `#set-acct` |
| b | `#todayAcct` | `#setAcct` |
| c | `#c-today-slot` | `#c-set-slot` |
| d | `#d-today-slot` | `#d-set-slot` |

미리보기 패널은 정직한 안내 한 단락이다: "미리보기는 실제 학생 계정과 연결되지 않아요 …". 그리고 합성 연결 대화상자를 여는 '연결 화면 열기 (합성)' 버튼이 있다.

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
4. **수집 결과를 버린다.** `ok`만 남긴다 (`student-connection.ts:309`). 라운드·과목별 결과를 읽는 경로가 없다.
5. **공지·과제 본문과 근거를 읽는 경로가 없다.** 게이트웨이는 DIGEST 바인딩을 선언만 하고 쓰지 않는다 (`workers/gateway/wrangler.toml:57-59`).
6. **마감·일정 읽기 경로가 없다.**
7. **overview `updatedAt`이 늘 null이다** (`workers/collector/src/student-timetable-overview.ts:18`).
8. **교시 → 시각 표가 없다.** 계약상 시각을 만들지 않는다 (`packages/contracts/src/timetable.ts:7-9`).
9. **세션 만료·재인증이 브라우저에 오지 않는다.** 그리고 projection은 `reauth_required`를 내지 않는다.
10. **학생별 사용량·비용 읽기가 없다.**
11. **학생용 에이전트 제안·하위 작업 경로가 없다.**
12. **복습 노트 초안 경로가 없다.** STUDY 바인딩은 선언만 돼 있다.

백엔드가 아닌 것이 하나 있다. 연결 화면(student-connect, BE07 레인)이 `committed`를 '수집이 완료됐어요.'라고 쓴다 (`apps/web/src/student-connect.ts:184`). v3는 같은 상태를 '요청됨 · 결과 모름'이라고 하므로, BA10 문구에 맞게 그 레인에서 고쳐야 한다. DP03.2는 다른 레인의 파일이라 고치지 않았다.

## 8. 남은 것

- 할 일·날짜 후보 영역(a·c·d 요청): 지금은 옵션마다 inbox 이유를 따르거나 칸을 뺀다. 공지 읽기 경로(§7-5)가 생길 때 영역으로 올린다. 소비자 없이 영역만 만들지 않는다.
- '오늘의 수업' 도우미(b 요청): 네 옵션이 `courses[].meetings`와 `clock.dayIndex`로 같은 필터를 쓴다. 교시 시각(§7-8)이 오면 `classes`가 그 자리를 채우므로, 그때 합친다.
- live 보드 비우기의 되돌리기(b 요청): 지금 보드를 비우는 옵션은 b 하나이고, b가 확인을 받는다. 두 번째 호출자가 생기면 core에서 확인이나 되돌리기를 맡는다.
- 계정 표시 이름(d 요청): loginId는 연결 화면이 이미 보여준다. 옵션 크롬으로 사용자 식별자를 넓히지 않는다.
- 서체 셀프 호스팅: live는 원격 서체를 빼서 대체 서체로 그린다. 서브셋을 앱 출처에서 내보내면 디자인 서체가 돌아온다.
- 빌드 결과에는 미리보기용 fixture와 readback JSON이 바이트로 남는다 (한 파일 빌드). live는 그것을 그리지 않는다. check.mjs `leak` 검사는 스크립트를 빼고 페이지 글자와 title·aria-label·placeholder·alt를 본다.
