import assert from "node:assert/strict";
import type { CourseTarget } from "../packages/contracts/src/collection.js";
import type { TimetableSyncInput } from "../packages/contracts/src/timetable.js";
import { VaultStore } from "../packages/vault/src/vault-store.js";
import { ObservedNotebookOriginals } from "../packages/vault/src/learner-memory/notebook-originals.js";
import gateway, { type GatewayEnv } from "../workers/gateway/src/index.js";
import { collectorService as collector, type CollectorEnv } from "../workers/collector/src/index.js";
import { studentCollectionAuthority } from "../workers/gateway/src/student-collection-authority.js";
import { readAppSession } from "../workers/gateway/src/browser-auth.js";
import { authorityBrowserEnv } from "../workers/gateway/src/durable/authority-env.js";
import { r2ObjectStore } from "../workers/collector/src/r2-object-store.js";
import { TimetableStore } from "../workers/collector/src/timetable.js";
import { createCanvasSource } from "../workers/collector/src/canvas-source.js";
import { digestService } from "../workers/digest/src/index.js";
import { ObjectAudit } from "../packages/vault/src/object-audit.js";
import { RULES, rawOf } from "./canvas-raw.js";
import { authorityFixture } from "./gateway-authority-fixture.js";
import { persistentFixtureBucket } from "./student-overview-fixture.js";

export const COLLECTION_ORIGIN = "https://student-collection.invalid";
export const COLLECTION_TERM = "2099-1";
export const COLLECTION_NOTICE = "합성 학교 공지: 다음 수업은 실습실에서 진행합니다.";

/** Only school verification/capture/upstream responses are synthetic. No collected artifacts are preseeded. */
// Optional course count (default two, as before). Scenario acceptance (BE05 Scenario B) needs a seven-course week.
// Optional per-course notice bodies keyed by course code number ("101"); unspecified courses keep the defaults.
// videos: source suffixes (e.g. "101") whose listing also carries a lecture video item, "video-1" (U78).
export function studentCollectionFixture(options: { courses?: number; bodies?: Record<string, string>; videos?: readonly string[] } = {}) {
  const count = options.courses ?? 2;
  if (!Number.isSafeInteger(count) || count < 1 || count > 9) throw new Error("fixture course count must be 1-9");
  // U53: the enrolled courses can change between rounds (수강정정, a new term); see enroll() below.
  let codes = Array.from({ length: count }, (_, i) => String(101 + i));
  const titles = ["합성 자료구조", "합성 운영체제", "합성 알고리즘", "합성 데이터베이스", "합성 네트워크",
    "합성 컴파일러", "합성 보안", "합성 그래픽스", "합성 인공지능"];
  const days = ["mon", "tue", "wed", "thu", "fri"] as const;
  const authorities = authorityFixture(), storage = persistentFixtureBucket();
  const objects = r2ObjectStore(storage.bucket), vault = new VaultStore(objects);
  const timetables = new TimetableStore(vault, { now: () => new Date().toISOString(), release: "synthetic-school-capture" });
  const fingerprints = new Map<string, number>(), calls: { kind: "list" | "body"; target: CourseTarget }[] = [];
  const faults = new Map<string, "auth-required" | "unavailable" | "missing-body">();
  let gate: (() => Promise<void>) | undefined;
  const scope = (tenant: string, user: string) => JSON.stringify([tenant, user]);
  const capture = (tenantId: string, userId: string): TimetableSyncInput => ({ tenantId, userId,
    syncId: crypto.randomUUID(), term: COLLECTION_TERM,
    capture: { sourceLocator: "https://school.synthetic.invalid/timetable", records: codes.map(code => Number(code) - 101).map(i => (
      { courseCode: "SYN-" + (101 + i), title: titles[i]!, section: "01",
        meetings: [{ dayOfWeek: days[i % days.length]!, periodText: (i % 2) + 1 + "교시", room: i === 0 ? "합성 실습실" : "합성 강의실" }] })) },
    mappings: codes.map(code => (
      { term: COLLECTION_TERM, courseCode: "SYN-" + code, section: "01", service: "canvas" as const, sourceId: "synthetic-source-" + code })) });
  // The calendar reads through the digest service binding, as in production; tests may still replace DIGEST.
  const env: GatewayEnv = { ...authorities.env, VAULT: storage.bucket,
    DIGEST: { fetch: request => digestService.fetch(request, { OBJECTS: objects, AUDIT: new ObjectAudit(objects) }) }, LMS_VERIFY: { async verify(tenantId, userId) {
    // Authentication does not pre-populate the product's timetable or collected originals.
    const key = scope(tenantId, userId); fingerprints.set(key, (fingerprints.get(key) ?? 0) + 1);
    return { status: "verified" as const };
  } } };
  const collectorEnv: CollectorEnv = { VAULT: storage.bucket, ACTIVE_TERM: COLLECTION_TERM,
    STUDENT_COLLECTION_AUTHORITY: studentCollectionAuthority(env), COLLECTION_REQUEST_LIMIT: 50,
    STUDENT_COLLECTION_SOURCE: { async open(owner) {
      const key = scope(owner.tenantId, owner.userId), fingerprint = fingerprints.get(key);
      if (fingerprint === undefined) return null;
      return { owner, current: async () => fingerprints.get(key) === fingerprint,
        async timetable() {
          const value = capture(owner.tenantId, owner.userId);
          return { term: value.term, capture: value.capture, mappings: value.mappings };
        },
        source: createCanvasSource({
          async fetchPage(target) {
            calls.push({ kind: "list", target });
            const fault = faults.get(target.sourceId);
            if (fault === "auth-required" || fault === "unavailable") return rawOf({ status: fault });
            return rawOf({ status: "ok", items: [{ itemId: "notice-1", modifiedAt: "2099-01-01T00:00:00Z", kind: "notice" },
              ...options.videos?.includes(target.sourceId.slice("synthetic-source-".length))
                ? [{ itemId: "video-1", modifiedAt: "2099-01-01T00:00:00Z", kind: "video" as const }] : []], nextCursor: null });
          },
          async fetchBody(target, header) {
            calls.push({ kind: "body", target });
            await gate?.();
            const fault = faults.get(target.sourceId);
            if (fault) return rawOf({ status: fault });
            return rawOf({ status: "ok", item: { ...header,
              title: target.sourceId === "synthetic-source-101" ? "실습실 변경 안내" : "운영체제 준비 자료",
              body: options.bodies?.[target.sourceId.slice("synthetic-source-".length)]
                ?? (target.sourceId === "synthetic-source-101" ? COLLECTION_NOTICE : "합성 운영체제 공지: 다음 수업 전 프로세스 자료를 읽어 주세요."),
              sourceLocator: "https://lms.synthetic.test/notices/" + target.sourceId, attachments: [] } });
          },
        }, RULES) };
    } } };
  env.COLLECTOR = { fetch: request => collector.fetch(request, collectorEnv) };
  const request = (path: string, cookie?: string, body?: unknown) => gateway.fetch(new Request(COLLECTION_ORIGIN + path, {
    method: body === undefined ? "GET" : "POST", headers: { origin: COLLECTION_ORIGIN,
      ...(cookie ? { cookie } : {}), "content-type": "application/json" },
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
  }), env);
  // U111: a second synthetic student signs in with its own login id (the same synthetic password).
  const connect = async (cookie?: string, loginId = "synthetic-student") => {
    const response = await request("/api/student/connect", cookie, { loginId, password: "synthetic-password" });
    assert.equal(response.status, 200);
    return response.headers.get("set-cookie")!.split(";")[0]!;
  };
  const owner = async (cookie: string) => {
    const session = await readAppSession(cookie.slice(cookie.indexOf("=") + 1), authorityBrowserEnv(env).APP_SESSIONS!);
    assert.ok(session); return { tenantId: session.tenantId, userId: session.userId };
  };
  return { env, collectorEnv, objects, vault, timetables, calls, faults, request, connect, owner, capture, authorities, storage,
    originals: new ObservedNotebookOriginals(objects, vault),
    blockBody: (callback: (() => Promise<void>) | undefined) => { gate = callback; },
    reopen() { storage.reopen(); authorities.restart(); },
    // The school timetable now lists these course numbers (101-109); the next capture reads it.
    enroll(next: readonly number[]) {
      if (!next.length || next.some(n => !Number.isSafeInteger(n) || n < 101 || n > 109)) throw new Error("fixture courses are 101-109");
      codes = [...new Set(next)].sort().map(String);
    },
    close() { storage.close(); authorities.close(); },
  };
}
