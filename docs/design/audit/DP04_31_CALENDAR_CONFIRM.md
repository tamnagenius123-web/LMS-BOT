# DP04.31: option C calendar confirmation, inventory and finding

## Inventory (base c5163f85, preview and live at 1440 and 390)

| Surface | Preview (`?mode=preview`) | Live |
|---|---|---|
| Side "날짜 후보" list | Fixture candidates, each with "<날짜>로 확정" buttons (`data-pick`) and drag-to-day | `vm.candidates` is always `[]` (`apps/web/src/core/live-model.ts`), so no candidate and no 확정 button render. `<lms-course-dates calendar>` lists body dates as "◇ 후보 · 확인 전". |
| Confirmed list / pins | "확정 · 내가" rows and "· 확정" week pins with 되돌리기 (`data-unconfirm`) | none (no candidates) |
| Applied events (`<lms-applied-calendar>`) | not shown | GW05 events from `POST /api/student/calendar` `list`, labelled 제안 / 확정 / 취소 |
| Legends | "✓ 내가 확정", "확정 전 (후보·제안)" | "확정 · 학교 원문" |

**What 확정 changes.** `calendar.confirm` and `calendar.unconfirm` (`apps/web/src/core/actions.ts`) set or delete `state.candidates[id]`. `core/store.ts` persists that as `calendar.confirmed` in the tab's own storage. No request reaches the gateway.

**What can be persisted today.** Nothing a student confirms can be persisted:
- `workers/gateway/src/student-calendar.ts` accepts only `{ action: "list" }`.
- The digest worker exposes `notice-digest.extract`, `calendar-apply.apply` and `calendar-apply.list`. None of them takes a student decision.
- `calendar-apply.apply` (`workers/digest/src/calendar.ts`) sets `status: "confirmed"` itself, when a candidate is resolved, unflagged, and its slot is free.

## Finding

There is no student confirmation route.

A student's 확정 and its 되돌리기 cannot survive a reload or a second browser: no gateway action, digest action or stored record exists for them. A tab-only confirmation in live mode would be a claim the product cannot keep.

What a real path needs, as a later unit:
- a `confirm` / `unconfirm` intent on the student calendar route, keyed by event and revision and idempotent per request;
- a digest action that records the student's decision beside GW05's event, without overwriting the school original or the automatic status;
- a readback that tells the two apart.

## Change in this unit (scope branch 3: no path exists)

- **Live applied events:** a GW05 confirmation reads "자동 확정", not a bare "확정". Proposed stays "제안", cancelled stays "취소".
- **Live legends:** "자동 확정 · 원문 날짜 그대로" replaces "확정 · 학교 원문". The school published the date; the automatic resolution confirmed it.
- **Live side note** (`data-confirm-note`): it explains that 자동 확정 means the notice's date was unambiguous, and that direct confirmation is not opened because nothing can store it yet.
- Live mode still offers no student 확정 or 되돌리기. The check now pins that.
- **Preview is unchanged.** It is the fixture story, and its confirmations stay in that tab.

## Evidence

`node --import tsx tests/c-calendar-confirm-chromium.mjs` (after `node apps/web/build.mjs`) covers live 1440 and 390, in week, day and month. It checks:
- there is no `data-pick`, `data-unconfirm` or `data-cand` control;
- no "내가 확정", "학생 확정" or "…로 확정" wording appears;
- every applied confirmation reads "자동 확정 · …";
- the legend credits automatic resolution;
- the note states the missing path;
- no request other than `list` reaches `/api/student/calendar`;
- there are no page errors.

It was red before the change (`확정 · 테스트 과목 B · 2026-09-16 …` lacked 자동) and green after.
