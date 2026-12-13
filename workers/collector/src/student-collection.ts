import { studentCollectionAuthoritySchema } from "../../../packages/contracts/src/student-collection.js";
import { artifactRef, refKey } from "../../../packages/contracts/src/artifacts.js";
import type { CollectionSnapshot, CourseTarget } from "../../../packages/contracts/src/collection.js";
import type { ActionRegistration } from "../../../packages/contracts/src/gateway.js";
import type { TimetableSyncOutput } from "../../../packages/contracts/src/timetable.js";
import type { StudentCollectionAuthority, StudentCollectionAuthorityPort, StudentCollectionOutcome,
  StudentCollectionResult } from "../../../packages/contracts/src/student-collection.js";
import { AuthorityChanged, dispatchAction } from "../../../packages/core/src/action-gateway.js";
import { CollectionError } from "../../../packages/core/src/collection.js";
import { collectionNamespace, PersistentCollectionStore } from "../../../packages/vault/src/collection-store.js";
import { ObjectAudit } from "../../../packages/vault/src/object-audit.js";
import { ObservedNotebookOriginals } from "../../../packages/vault/src/learner-memory/notebook-originals.js";
import { VaultStore } from "../../../packages/vault/src/vault-store.js";
import type { CollectorPorts } from "./composition.js";
import { DEFAULT_FANOUT_POLICY, fanoutAction, type FanoutInput } from "./fanout.js";
import { isTimetableSyncInput, TimetableStore } from "./timetable.js";

export interface StudentCollectionEnv extends CollectorPorts {
  ACTIVE_TERM?: string;
  STUDENT_COLLECTION_AUTHORITY?: StudentCollectionAuthorityPort;
  COLLECTION_REQUEST_LIMIT?: number | string;
}
const inputSchema = studentCollectionAuthoritySchema;
const timetableSourceKeys = new Set(["term", "capture", "mappings"]);
interface RoundPointer { roundId: string; sequence: number; generation: number; targets: readonly CourseTarget[]; recoverable?: true }
// renewedAt (U55): the last progress check that renewed the lease; the lease runs from it, or from startedAt before any.
interface Running extends RoundPointer { requestId: string; authority: StudentCollectionAuthority; startedAt: number; prepared: boolean;
  interrupted?: true; renewedAt?: number }
interface Runs { owner: { tenantId: string; userId: string }; sequence: number; last: RoundPointer | null; active: Running | null }
const bytes = (value: unknown) => new TextEncoder().encode(JSON.stringify(value));
const sameTargets = (a: readonly CourseTarget[], b: readonly CourseTarget[]) => JSON.stringify(a) === JSON.stringify(b);
// A bounded execution lease, not a measured school-session lifetime. U55: a progress check renews it once a quarter
// of it has passed, so a round that keeps progressing keeps its lease and only a round that stalls loses it.
const RUN_LEASE_MS = 120_000, RENEW_AFTER_MS = RUN_LEASE_MS / 4;
const leaseAge = (row: Running) => Date.now() - (row.renewedAt ?? row.startedAt);
const reason = {
  source: "학교 시간표와 자료를 읽는 연결이 아직 준비되지 않았어요. 학교 연결 확인을 기다려 주세요.",
  authority: "현재 로그인 연결을 확인할 수 없어요. 로그인 확인 후 다시 시도해 주세요.",
  changed: "로그인 또는 수강 정보가 바뀌어 수집을 멈췄어요. 현재 연결을 확인한 뒤 다시 시도해 주세요.",
  unavailable: "수집 결과를 저장하거나 확인하지 못했어요. 잠시 후 다시 시도해 주세요.",
  // U55: endings that used to read as `changed` or `unavailable`, named for what happened.
  takenOver: "다른 수집 요청이 이 수집을 이어받았어요. 이 수집이 2분 넘게 진행되지 않았기 때문이에요. 잠시 후 상태를 확인해 주세요.",
  stalled: "학교 응답이 2분 넘게 오지 않아 수집을 멈췄어요. 잠시 후 다시 시도해 주세요.",
  outage: "학교 LMS 서버가 응답하지 않아요(학교 서버 오류). 학교 사이트가 정상으로 돌아온 뒤 다시 시도해 주세요.",
};
const json = (value: StudentCollectionOutcome, status = 200) => Response.json(value, {
  status, headers: { "cache-control": "private, no-store" },
});

export async function handleStudentCollection(request: Request, env: StudentCollectionEnv): Promise<Response> {
  const parsed = inputSchema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) return json({ ok: false, reason: "수집 요청을 확인할 수 없어요." }, 400);
  const authority = parsed.data, owner = { tenantId: authority.tenantId, userId: authority.userId };
  const objects = env.OBJECTS, auth = env.STUDENT_COLLECTION_AUTHORITY, term = env.ACTIVE_TERM?.trim();
  const requestLimit = Number(env.COLLECTION_REQUEST_LIMIT);
  if (!objects || !auth) return json({ ok: false, reason: reason.authority }, 503);
  if (!env.STUDENT_COLLECTION_SOURCE || !term) return json({ ok: false, reason: reason.source }, 503);
  if (!Number.isSafeInteger(requestLimit) || requestLimit <= 0)
    return json({ ok: false, reason: "학교 자료의 일일 읽기 한도가 설정되지 않아 수집을 시작할 수 없어요." }, 503);
  const now = () => new Date().toISOString(), release = env.RELEASE ?? "student-collection";
  const namespace = await collectionNamespace(owner), key = `student-collection-runs/${encodeURIComponent(owner.tenantId)}/${namespace}`;
  let activeId: string | undefined;
  let leaseCurrent = async () => false;
  let currentBindings: (() => Promise<boolean>) | undefined;
  let schoolExpired = false;
  // U55: why this round's lease was lost, and whether the school answered with an outage before the course reads.
  let leaseLost: "taken-over" | "expired" | null = null, schoolDown = false;
  const readRuns = async () => {
    const object = await objects.get(key);
    const value: Runs = object ? JSON.parse(new TextDecoder().decode(object.body)) as Runs
      : { owner, sequence: 0, last: null, active: null };
    if (value.owner.tenantId !== owner.tenantId || value.owner.userId !== owner.userId || !Number.isSafeInteger(value.sequence))
      throw new Error("collection run scope mismatch");
    return { value, etag: object?.etag ?? null };
  };
  const busy = async (active: Running | null) => !!active && !active.interrupted
    && leaseAge(active) < RUN_LEASE_MS && await auth.current(active.authority);
  try {
    if (!await auth.current(authority)) return json({ ok: false, reason: reason.authority }, 403);
    const prior = await readRuns(), priorActive = prior.value.active;
    if (await busy(priorActive))
      return json({ ok: false, reason: "이 계정의 수집이 진행 중이에요. 잠시 후 상태를 확인해 주세요." });
    const previous: RoundPointer | null = priorActive?.prepared
      ? { roundId: priorActive.roundId, sequence: priorActive.sequence, generation: priorActive.generation,
        targets: priorActive.targets, recoverable: true } : prior.value.last;
    const roundId = crypto.randomUUID(), sequence = prior.value.sequence + 1, requestId = `${namespace}/${sequence}/${roundId}`;
    const running: Running = { roundId, sequence, generation: authority.generation, targets: [], prepared: false,
      requestId, authority, startedAt: Date.now() };
    if (!await objects.putIfMatch(key, bytes({ ...prior.value, sequence, last: previous, active: running }), prior.etag))
      return json({ ok: false, reason: "다른 수집 요청이 먼저 시작됐어요. 잠시 후 상태를 확인해 주세요." });
    activeId = requestId;
    leaseCurrent = async () => {
      for (let attempt = 0; attempt < 3; attempt++) {
        const state = await readRuns(), row = state.value.active;
        if (row?.requestId !== requestId) { leaseLost = row ? "taken-over" : leaseLost; return false; }
        if (row.interrupted) return false;
        if (leaseAge(row) >= RUN_LEASE_MS) { leaseLost = "expired"; return false; }
        if (leaseAge(row) < RENEW_AFTER_MS) return true;
        // U55: this check is progress; renew the lease (a lost race re-reads and decides again).
        if (await objects.putIfMatch(key, bytes({ ...state.value, active: { ...row, renewedAt: Date.now() } }), state.etag)) return true;
      }
      return false;
    };
    const source = await env.STUDENT_COLLECTION_SOURCE.open(owner);
    if (!source || source.owner.tenantId !== owner.tenantId || source.owner.userId !== owner.userId || !source.timetable)
      return json({ ok: false, reason: reason.source }, 503);
    // U55.1: the school session is asked (one HTTPS request to the LMS) only once per school call: its `true` is reused
    // until the next school call starts (schoolCall), and is asked again right after that call. The app authority
    // and the run lease, which are internal reads, are still checked on every guard.
    let schoolConfirmed = false;
    const connectionCurrent = async () => {
      if (await auth.current(authority) !== true) throw new AuthorityChanged();
      if (!schoolConfirmed) {
        const schoolCurrent = await source.current().catch(error => {
          if (error instanceof CollectionError && error.code === "source_unavailable") schoolDown = true;
          throw error;
        });
        if (await auth.current(authority) !== true) throw new AuthorityChanged();
        if (schoolCurrent === false) {
          schoolExpired = true;
          throw new CollectionError("reauth_required");
        }
        if (schoolCurrent !== true) throw new Error("school session status unavailable");
        schoolConfirmed = true;
      }
    };
    const schoolCall = async <T>(call: () => Promise<T>): Promise<T> => {
      schoolConfirmed = false;
      try { return await call(); } finally { schoolConfirmed = false; }
    };
    const sourceCurrent = async () => {
      if (!await leaseCurrent()) throw new AuthorityChanged();
      await connectionCurrent();
      if (!await leaseCurrent()) throw new AuthorityChanged();
    };
    await sourceCurrent();
    // Fence publication retries too: an old capture must not retry a head conflict
    // after a replacement connection has already published its current timetable.
    const guarded = async <T>(operation: () => Promise<T>): Promise<T> => {
      await sourceCurrent();
      const value = await operation();
      await sourceCurrent();
      return value;
    };
    const vault = new VaultStore({
      get: (...args) => guarded(() => objects.get(...args)),
      put: (...args) => guarded(() => objects.put(...args)),
      putIfMatch: (...args) => guarded(() => objects.putIfMatch(...args)),
      list: (...args) => guarded(() => objects.list(...args)),
      delete: (...args) => guarded(() => objects.delete(...args)),
    }), timetables = new TimetableStore(vault, { now, release });
    const audit = env.AUDIT ?? new ObjectAudit(objects);
    const prepare: ActionRegistration<StudentCollectionAuthority, TimetableSyncOutput | null> = {
      id: "student-collection.prepare", capabilities: ["read-source", "write-internal"],
      manifest: { id: "student-collection", version: "0.1.0", contractVersion: "1", inputs: ["StudentCollectionAuthority"],
        outputs: ["Timetable", "CourseBindingSet"], capabilities: ["read-source", "write-internal"], stages: { prepare: { kind: "code" } } },
      validateInput: (value): value is StudentCollectionAuthority => inputSchema.safeParse(value).success,
      inputTenant: value => value.tenantId, inputUser: value => value.userId,
      secretInput: ["sessionDigest"],
      async execute() {
        try {
          const capture = await guarded(() => schoolCall(() => source.timetable!()));
          // Validate the school envelope before adding the request's owner and server sync ID.
          if (!capture || Object.keys(capture).some(key => !timetableSourceKeys.has(key))) return null;
          const sync = { ...capture, ...owner, syncId: crypto.randomUUID() };
          return isTimetableSyncInput(sync) && sync.term === term ? await timetables.sync(sync) : null;
        } catch (error) {
          if (error instanceof CollectionError && error.code === "reauth_required") schoolExpired = true;
          if (error instanceof CollectionError && error.code === "source_unavailable") schoolDown = true;
          throw error;
        }
      },
    };
    const prepared = await dispatchAction({ ...owner, enabledCapabilities: prepare.capabilities },
      { actionId: prepare.id, pluginId: prepare.manifest.id, tenantId: owner.tenantId,
        requestId: `${namespace}/prepare/${crypto.randomUUID()}`, resourceRefs: [], input: authority }, prepare, audit, now);
    if (!prepared.ok) {
      if (prepared.code === "permission_denied") throw new AuthorityChanged();
      if (prepared.code === "execution_failed" && schoolExpired) throw new CollectionError("reauth_required");
      throw new Error("timetable preparation did not commit its outcome");
    }
    if (!prepared.value) return json({ ok: false, reason: "현재 학기의 시간표 원본과 과목 연결 근거를 확인하지 못했어요." });
    await sourceCurrent();
    const input = { ...owner, term }, scope = await timetables.collectionScope(input);
    if (!scope || !scope.targets.length || scope.unresolved.length)
      return json({ ok: false, reason: scope?.unresolved.length
        ? `시간표의 ${scope.unresolved.length}개 과목에서 정확한 학교 자료 연결을 확인하지 못했어요.`
        : "수집할 현재 수강 과목과 학교 자료 연결을 아직 확인하지 못했어요." });
    const readModel = new TimetableStore(new VaultStore(objects), { now, release });
    currentBindings = async () => {
      const current = await readModel.collectionScope(input);
      return !!current && refKey(current.timetableRef) === refKey(scope.timetableRef)
        && refKey(current.bindingsRef) === refKey(scope.bindingsRef);
    };
    // U53: a changed course set (수강정정, a new term) starts a fresh round. The earlier round is read, or sealed when it
    // was interrupted, under its own course set and is only this round's diff baseline: it is never continued.
    const changed = !!previous && !sameTargets(previous.targets, scope.targets);
    await sourceCurrent();
    if (!await currentBindings()) throw new AuthorityChanged();
    const preparedState = await readRuns();
    if (preparedState.value.active?.requestId !== requestId
      || !await objects.putIfMatch(key, bytes({ ...preparedState.value,
        active: { ...preparedState.value.active, targets: scope.targets, prepared: true } }), preparedState.etag))
      throw new Error("collection preparation superseded");
    const check = async () => {
      await sourceCurrent();
      if (!await currentBindings!()) throw new AuthorityChanged();
    };
    const current = async () => { await check(); return true; };
    const store = new PersistentCollectionStore(objects, owner, scope.targets, { requestLimit, current });
    const earlierStore = changed ? new PersistentCollectionStore(objects, owner, previous!.targets, { requestLimit, current }) : store;
    let earlier = previous ? await earlierStore.loadSnapshot(owner.tenantId, previous.roundId) : null;
    if (previous?.recoverable && !earlier) earlier = await earlierStore.recoverSnapshot(previous.roundId, now, release);
    if (previous && !earlier) throw new Error("stored round missing");
    const data: CollectionSnapshot | undefined = earlier?.data;
    const awaiting = changed ? [] : data?.results.filter(course => course.status === "awaiting-auth").map(course => course.target.courseKey) ?? [];
    const failed = data?.results.some(course => course.status === "failed") ?? false;
    if (awaiting.length && previous!.generation >= authority.generation && !failed) {
      const state = await readRuns();
      if (state.value.active?.requestId !== requestId || !await current()
        || !await objects.putIfMatch(key, bytes({ ...state.value, active: null, last: previous }), state.etag))
        throw new Error("collection preparation superseded");
      activeId = undefined;
      throw new CollectionError("reauth_required");
    }
    const round: FanoutInput = { ...owner, roundId, day: new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Seoul",
      year: "numeric", month: "2-digit", day: "2-digit" }).format(new Date()), targetCourses: scope.targets };
    // A partial round is continued: by an auth resume once the student reconnected, or by one retry of its failed
    // courses. U94: that retry is bounded. A partial round that was itself a continuation (data.previousRoundId) is
    // not retried again; the next round runs fresh over every course, so one course that keeps failing cannot keep
    // the others from being read.
    const partial = !!data && data.status !== "collected" && !changed;
    if (partial && awaiting.length && previous!.generation < authority.generation) {
      round.previousRoundId = data!.roundId; round.mode = "resume-auth"; round.resumeCourseKeys = awaiting;
    } else if (partial && data!.previousRoundId === undefined) {
      round.previousRoundId = data!.roundId; round.mode = "retry-failed";
    } else if (data) round.diffBaselineRoundId = data.roundId;
    const action = fanoutAction({ store, baselineStore: earlierStore, now, release, artifactNamespace: namespace,
      policy: env.FANOUT_POLICY ?? DEFAULT_FANOUT_POLICY,
      authenticated: { originals: new ObservedNotebookOriginals(objects, vault), sources: { async open() {
        return { owner, current, source: {
          async list(target, cursor) { await check(); const result = await schoolCall(() => source.source.list(target, cursor)); await check(); return result; },
          async body(target, header) { await check(); const result = await schoolCall(() => source.source.body(target, header)); await check(); return result; },
        } };
      } } } });
    await check();
    const result = await dispatchAction({ ...owner, enabledCapabilities: action.capabilities },
      { actionId: action.id, pluginId: action.manifest.id, tenantId: owner.tenantId, requestId,
        resourceRefs: [scope.timetableRef, scope.bindingsRef], input: round }, action, audit, now);
    if (!result.ok) {
      if (result.code === "permission_denied") throw new AuthorityChanged();
      if (result.code === "execution_failed" && schoolExpired) throw new CollectionError("reauth_required");
      throw new Error("collection action did not commit its outcome");
    }
    await check();
    const stored = await store.loadSnapshot(owner.tenantId, roundId);
    if (!stored || refKey(stored) !== refKey(result.value.snapshot)) throw new Error("collection readback mismatch");
    const { diff } = result.value;
    const changes = new Map(diff.courses.map(course => [course.courseKey, course]));
    const receipt: StudentCollectionResult = { roundId, sequence, snapshotRef: artifactRef(stored), status: stored.data.status,
      startedAt: new Date(running.startedAt).toISOString(), finishedAt: stored.observedAt,
      ...(diff.previousRoundId ? { baselineRoundId: diff.previousRoundId } : {}),
      courses: stored.data.results.map(course => {
        const delta = changes.get(course.target.courseKey);
        if (!delta) throw new Error("collection diff missing course");
        return { courseKey: course.target.courseKey, status: course.status, ...(course.fault ? { fault: course.fault } : {}),
          added: delta.notDiffable ? null : delta.added.length, changed: delta.notDiffable ? null : delta.changed.length };
      }) };
    const state = await readRuns();
    // U55.1: the one school-session check kept besides the per-call ones: the school is asked again before the round's
    // completion is written, so a session that ended after the last school read still stops the round here.
    schoolConfirmed = false;
    await check();
    if (!await objects.putIfMatch(key, bytes({ ...state.value, active: null,
      last: { roundId, sequence, generation: authority.generation, targets: scope.targets } }), state.etag))
      throw new Error("collection completion superseded");
    activeId = undefined;
    await connectionCurrent();
    if (!await currentBindings()) throw new AuthorityChanged();
    return json({ ok: true, result: receipt });
  } catch (error) {
    if (error instanceof AuthorityChanged) return json({ ok: false, reason: leaseLost === "taken-over" ? reason.takenOver
      : leaseLost === "expired" ? reason.stalled : reason.changed }, 403);
    if (error instanceof CollectionError && error.code === "reauth_required") {
      try {
        if (await auth.current(authority) !== true || (activeId && !await leaseCurrent())
          || (currentBindings && !await currentBindings()) || await auth.current(authority) !== true)
          return json({ ok: false, reason: reason.changed }, 403);
        return json({ ok: false, reason: "학교 로그인을 다시 확인해야 수집을 이어갈 수 있어요. 로그인 다시 확인을 눌러 주세요.",
          fault: "reauth_required" }, 403);
      } catch { /* A failed authority read is unavailable, not evidence of school expiry. */ }
    }
    return json({ ok: false, reason: schoolDown ? reason.outage : reason.unavailable }, 503);
  } finally {
    if (activeId) {
      try {
        const state = await readRuns();
        if (state.value.active?.requestId === activeId)
          await objects.putIfMatch(key, bytes({ ...state.value, active: { ...state.value.active, interrupted: true } }), state.etag);
      } catch { /* Retain the durable active intent for lease-expiry recovery. */ }
    }
  }
}
