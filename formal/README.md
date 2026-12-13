# LMS-BOT formal verification

## Lean 모델 검증 결과 · 2026-11-29

Lean 4.19.0 커널로 이슈 #59의 우선순위 정리 세 개를 검증했다. `main`의 `10ca7c7`에서 `node scripts/ci/formal.mjs`를 재실행해 등록된 명제와 증명이 각각 일치함을 확인했다. 세 증명에서 사용한 공리는 모두 `propext`, `Quot.sound`였다. [검증 대상과 가정](https://github.com/tamnagenius123-web/LMS-BOT/blob/10ca7c7b955baa9fb3edc1b493cb3828b91c644c/formal/claims.json) · [해당 커밋의 CI 실행 기록](https://github.com/tamnagenius123-web/LMS-BOT/actions/runs/46263465914)

| 정리 | 모델에서 확인한 속성 | 증명 PR |
|---|---|---|
| 학생 기억 | 삭제 후 예전 대화를 복원해도 이후 출력에서 삭제한 기억과 그 기억을 출처로 기록한 파생 항목이 제외된다. 학교 원본을 갱신해도 별도 학생 메모는 보존된다. | [#71](https://github.com/tamnagenius123-web/LMS-BOT/pull/71) |
| 도구 승격·롤백 | 평가받은 버전을 승격하려면 서로 다른 세 작업에서 읽기 전용 검증을 통과해야 한다. 승격과 롤백은 권한과 학생 사실 기록을 보존하며, 롤백 전 대기 요청은 실행할 수 없다. | [#73](https://github.com/tamnagenius123-web/LMS-BOT/pull/73) |
| 유료 작업 실행 | 같은 학생·작업·시도에 대한 선행 승인과 해당 경로의 비용 상한을 확인하고 예약한 뒤 실행한다. 전날의 미결 예약도 새날의 한도에 포함되며, 초과 청구가 확인되면 추가 예약을 막는다. | [#75](https://github.com/tamnagenius123-web/LMS-BOT/pull/75) |

**제품 코드와의 대조 결과.** 같은 커밋에서 실제 SQLite 비용 카운터와 Lean 모델에 순차 호출 10건을 입력했다. 8건은 일치했다. 나머지 두 건에서 SQLite는 이미 정산한 시도를 다시 호출하면 새 예약을 만들었고, 날짜가 바뀌면 전날의 미결 금액을 이월하지 않았다. 학생 기억과 도구 승격의 TypeScript 구현은 아직 대조하지 않았다. 선택 과제인 검색 인덱스 정리는 보류 상태다. [비용 비교 PR과 재현 사례](https://github.com/tamnagenius123-web/LMS-BOT/pull/77)

## Running the checks

Install the repository's Node dependencies with `pnpm install --frozen-lockfile`, add the release in `formal/lean-toolchain` to PATH, and run `node scripts/ci/formal.mjs`. Linux CI verifies the Lean release archive checksum. Lake uses Lean Core/Std and the committed manifest.

The ranked theorem index is [claims.json](claims.json). The research memo and its pin correction are identified by normalized UTF-8 SHA-256. A statement-only entry declares a proposition and may have executable examples. A model-checked entry additionally names a kernel-checked theorem of exactly that proposition. CI prints the checkout SHA, transitive axioms and status after replaying project declarations against Lean/Std. The allowed foundational axioms are `propext`, `Classical.choice` and `Quot.sound`.

The TypeScript paths in each entry identify contracts or decisions constrained by the model. They are not evidence of implementation conformance. In particular, the current vault's immutable artifacts and the study page's revision checks do not establish all learner-memory deletion behavior. Independent TypeScript/model replay has its own status.

## Proof certificates in CI

The formal job generates one certificate per kernel-checked theorem after the registered replays succeed. Each certificate identifies the exact checkout, workflow run and attempt, Lean statement revision, proof and local model dependencies. Its implementation and fixture digests use UTF-8 text with LF line endings. On pull requests the checkout is GitHub's tested merge commit. The gateway build verifies the receipt for that same checkout and run. The certificate JSON is available in the formal step's run log. Running the checker locally produces a diagnostic.

The memory fixture covers ownership and restore, and the promotion fixture exercises the production plugin registry and gateway. Both claims retain whole-claim conformance `not-run`. Budget reports `observed-budget-subset-with-gaps`. Deferred retrieval has no certificate.

## Affected implementation and fixture changes

On a pull request the formal job selects the registered claims whose implementation, model or fixture changed. Shared verification changes and main pushes select every proved claim. For each selected claim the job executes its named fixture against production modules. Budget also runs the boundary and browser-action suites. Look for `FM07_CONFORMANCE` in the formal step and `FM07_CONFORMANCE_VERIFIED` in the gateway build for that run. The build checks the receipt against the current implementation and fixture digests and requires evidence for the same selected claims.

Budget counts each scenario on each SQLite admission path as one compared trace. Its parser and precision controls are excluded from that count. Memory compares one ownership and restore scenario. The promotion fixture exercises registry and gateway behavior and reports zero model comparisons. A failed fixture stops the check. Partial replay, listed differences and excluded inputs remain visible in the receipt.

## Browser action conformance

The [action fixture](../tests/formal-conformance/action-traces.json) runs through Lean’s admitted-grant transitions and two TypeScript boundaries. The Decider facade and browser candidate resolver accept an offered read and refuse an unoffered choice, a candidate from an older control epoch and a submission operation. In the browser task gateway, seven deliveries cover an authorized read, its idempotent replay, revocation between requests, revocation after audit commit, missing read permission and a prohibited stored task. Every observed handoff to the SQLite pending queue has an earlier committed authorization row for the same request. A successful replay returns the stored result without another handoff.

These cases exercise queue admission and candidate selection. They use synthetic records in the SQLite-backed runtime and a local Decider response. Intake rechecks the current session, the stored task and the matching unfinished audit in the queue write transaction. Physical browser execution, credential/route/model rotation and external effects are outside the fixture. [Lean evaluator](ActionReplay.lean) · [TypeScript and SQLite evaluator](../tests/formal-conformance/actions.ts)

## Learner ownership and recovery

FM04.1 uses the existing memory theorem that a source update preserves other keys and confirmations. The additional learner-output lemma pins a returned statement to the actor's scope, the current revision and the exact confirmation. FM04.2 allows recovery from an arbitrary old snapshot between accepted events. Assuming the independent deletion registry survives, its erased keys remain excluded from every later pack, dispatch and publication, including through declared transitive dependencies. The Lean model trusts the actor, clock and declared provenance. [Recovery model and proofs](LmsBot/MemoryRestore.lean)

The synthetic comparison reads timetable captures and learner projections through their normal application paths. Reindexing changes the course value from 62 to 63, preserves the student's confirmed 40, and keeps the proposed 91 out of both personal files. The owner confirms edited text 92. A stale decision is refused. A second student and a second tenant see empty results. These values come from separately read product surfaces. [Lean observations](MemoryOwnershipReplay.lean) · [Gateway, vault and SQLite comparison](../tests/formal-conformance/memory-ownership.ts)

Two restores start with copies of the same pre-deletion vault objects and SQLite file. The old backup still serves 92 and contains a dependent snapshot body 110. The first restore imports a pending registry entry from an interrupted deletion, the second imports its completed successor. On each first authenticated read, the broker reconciles the registry, serves 63 and 40, removes the dependent copy, and preserves the owner's separately retained episode. Lean also rejects the old owner generation. The application snapshot contract checks the erased pin directly. Rebuilding provider prefixes and resuming queued jobs await MY05.2, MY09 and SR04. The tracker keeps both formal units claimed. [FM04.1 and FM04.2 execution assignment](https://github.com/tamnagenius123-web/LMS-BOT/issues/59)

## SQLite budget replay

Trace v1 records one synthetic tenant, user, task, starting day and cap. Each ordered `paid.call` carries its day, attempt ID, bound and actual charge. A null charge leaves the full bound outstanding. The TypeScript reader and Lean independently parse the same JSON. Both require decimal strings for money and convert USD (up to nine fractional digits) or integer NanoUSD to exact NanoUSD. Both reject unknown events, unsupported units, sub-NanoUSD inputs and backwards days. [Trace contract](../packages/contracts/src/formal-trace.ts)

CI compares both evaluators with fixture expectations for the outcome, exposure at dispatch, final exposure and frozen state. The SQLite counter receives only amounts that can be represented exactly in its USD REAL column. A separate exact-integer case exercises 9,007,199,254,740,993 NanoUSD in the TypeScript reader and the Lean model. The SQLite replay includes the following known difference.

- Repeating a settled caller attempt starts another reservation in SQLite. The Lean ledger recognizes the attempt ID and refuses it.

If the counter closes a gap, update its fixture expectation and scope label alongside the fix. The comparison covers sequential counter calls. It does not exercise gateway authorization, concurrent reservations or independent receipt delivery. See [the replay inputs](../tests/formal-conformance/budget-traces.json).

### FM03.1 counter boundaries

The formal CI runner also opens a real SQLite database and compares the following observations with the pinned Lean budget model. The readback converts a stored binary64 value to its exact lower and upper whole NanoUSD bounds. For example, stored USD 0.1 falls between 100,000,000 and 100,000,001 NanoUSD. [Comparison runner](../tests/formal-conformance/budget-boundaries.ts)

| Case | Lean model | SQLite counter |
| --- | --- | --- |
| USD 0.1 settled, then a USD 0.2 reservation under a USD 0.3 cap | The second admission reaches exactly 300,000,000 NanoUSD. | The exact SQLite balance reaches USD 0.3 at dispatch and after settlement. Both evaluators refuse one more NanoUSD. |
| USD 2 outstanding at rollover, database reopened with a USD 1 configured cap | The prior hold carries over. The lower cap freezes new admission. | The stale receipt becomes unknown. The USD 2 hold freezes the new day under the configured USD 1 limit. Both requests are refused before dispatch. |
| Late receipt on the original reservation | Settlement releases the carried hold. An identical duplicate leaves one receipt. A different amount on that receipt is refused. | Another SQLite connection settles the original receipt. The late callback and an identical independent delivery preserve the receipt, its timestamp and the new day's zero usage and frozen state. A one-NanoUSD difference is refused. |

The counter adds and subtracts the decimal spellings of USD inputs and persists exact tenant and route balances as TEXT alongside their REAL readbacks. Existing rows, and balances visibly changed by an older writer, begin with the stored number’s round-trip decimal spelling. Earlier REAL-only writes retain only their observable precision.

Today’s exposure includes today’s debits plus every unresolved receipt from an earlier admission day. A routed admission also checks those holds against its route partition. A late invoice settles its original receipt. The existing configured cap can freeze the current day when it is below exposure.

The tenant-bound vault meter accepts a trusted billing result through `settleReceipt`. Its reservation ID fixes the tenant, admission day, route and original bound. A replay must match both the USD amount and the original native amount and unit. Newly admitted reservations settle the account, route and receipt in one transaction. Terminal receipts from older databases allow identical replay. Unresolved pre-upgrade receipts require reconciliation because an interrupted older callback could already have adjusted balances. [Counter and receipt tests](../tests/paid-receipt-replay.test.ts)

### FM03.2 recording exposure

The existing budget check replays a synthetic recording through Lean and two open SQLite connections. Both observe a 750,000,000 NanoUSD reservation, retain the full amount on an unknown outcome, and refuse a further 500,000,000 NanoUSD under the 1,000,000,000 cap. Replaying the original chunk returns its existing receipt. A distinct chunk can use the remaining 250,000,000 NanoUSD after the first callback returns. Two known settlements then leave 625,000,000 NanoUSD. Repeating the late settlement preserves both receipts and balances. [Shared inputs and expected observations](../tests/formal-conformance/recording-exposure.json)

While the first callback is active, the SQLite meter defers both competing calls. Lean's pure budget ledger permits the smaller reservation at this point. The comparison reports this scheduling difference separately. The recording adapter refuses a missing rate and retired live-session fields before creating any receipt. VX03 replaced session-wide exposure with per-chunk transcription. This fixture supplies synthetic upper bounds and billing results. [Round 3 design, section 3](../docs/design/ASTRA_ROUND3_DELTA.md)

### BAZE generation request replay

The five-call BAZE trace compares Lean's admission decisions and NanoUSD exposure with a file-backed SQLite counter across two Node processes. A settled request and a request with an unknown charge each keep their original receipt on retry. A fresh request dispatches once. A separate process-exit check interrupts an admitted callback and observes its reservation after restart. [Shared inputs](../tests/formal-conformance/baze-replay.json) · [Restart and crash readback](../tests/formal-conformance/baze-replay.ts)

BAZE scopes each new request ID to the bound tenant and member. Reuse with changed work or connection details refuses dispatch. The ledger stores financial status and a digest. A repeated generation therefore returns a fault even when the original response succeeded. Historical unkeyed BAZE receipts cannot identify an earlier request. The general `PaidMeter.run` comparison still records a second reservation for the same modeled attempt.

### Direct OpenAI lecture summaries

The lecture-note generator assigns a stable request ID to each batch. In a five-admission trace across two Node processes, Lean and SQLite agreed on dispatch and exposure after every request. Two repeats still reached the token-count preflight. Only three calls reached paid generation, and the original settled and unknown receipts survived restart. The fixture also checks a generated note’s timestamp citation. [Lecture-summary replay](../tests/formal-conformance/terra-summary.ts)

The direct OpenAI adapter preserves its tenant-wide daily cap. Its new stable-ID admission matches Lean on all 11 calls in the existing sequential budget traces. Legacy unkeyed calls retain the documented difference. An old unkeyed receipt provides no request ID for retroactive matching. The factory binds a request to the member and records the connection and credential version. Direct single-key adapters scope their IDs to the supplied key reference. [Sequential budget comparison](../tests/formal-conformance/budget.ts)

### Speech credential at provider dispatch

The OpenRouter lecture transcription fixture changes a synthetic vault credential while audio loads or while a 429 response waits for retry. At both boundaries, the original active version permits the next send. Rotation or revocation prevents it and settles the reserved amount at zero. All six observations match the credential-version and permission conditions of Lean’s `ActionTrace.allowed` with the other authority fields held fixed. The earlier 429, transcript content, receipt and provider billing are outside that model comparison. [Lean predicate](DispatchCredential.lean) · [Provider and SQLite readback](../tests/formal-conformance/speech-authority.ts)

### Paid request cancellation before transport

One logical request can have several physical reservations. When its pre-transport gate refuses or throws, the counter closes that reservation at zero and retains the request binding. The Lean model proves that an unsent request becomes eligible to reserve again exactly when its digest, route, connection, credential version and bound match. Budget admission still has to succeed. A request awaiting authorization or already dispatched cannot start another reservation. The model uses the existing `Budget.reserve` and `Budget.settle` operations. [Lean model and proofs](GuardedAttempt.lean)

Seventeen synthetic calls compare outcomes, dispatch counts, exposure, settled receipts and outstanding receipts with file-backed SQLite. The database is closed and reopened between calls. A second connection reads the pending receipt while the first checks authority. A delivered zero-dollar call and a call with unknown cost both suppress resending. The comparison covers one request, one tenant and one day, with authority and billing supplied by fixtures. Lease expiry, crashes inside the transaction, independent route-cap policy and provider billing are outside this model. [SQLite comparison](../tests/formal-conformance/guarded-attempt.ts)
