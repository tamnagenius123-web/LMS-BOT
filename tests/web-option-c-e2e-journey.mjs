// E2E journey steps added to DP04.6's option C journey (tests/web-option-c-e2e-chromium.mjs), same session and harness.
// The owner's flow beyond DP04.6: the TF02 result rating on a study draft, course notes, and the steps that stop at a
// UI gap or an owner block, recorded as `target`s that name their issue. docs/acceptance/E2E-journey.md is the table.
import assert from "node:assert/strict";
import { TaskTelemetry, taskRunTenant } from "../packages/vault/src/task-telemetry.ts";
import { cutMaterialAnchors } from "../packages/contracts/src/material-anchors.ts";
import { CourseMaterialLedger } from "../packages/vault/src/course-materials.ts";
import { MaterialAnchorStore } from "../packages/vault/src/material-anchors.ts";

/** The study draft's build run, as the study builder records it, so the student can rate the result (TF02). */
export function recordStudyRun(fixture, owner, runId) {
  const runtime = fixture.env.USER_RUNTIME.get(fixture.env.USER_RUNTIME.idFromName("gateway"));
  new TaskTelemetry(runtime.sql).record(taskRunTenant(owner), { attemptId: runId, taskType: "study-page", outcome: "success",
    failureCause: null, route: "ssu-baze", model: "synthetic", settledUSD: 0.02, durationMs: 1500, day: "2099-01-04" });
  return runtime;
}

/** TF02: rate the study draft before it is confirmed. One rate POST with reasons and purpose; no draft text, no cookie. */
export async function rateStudyDraft({ s, page, must, reply, snap, owner, runtime, title, runId }) {
  const card = page.getByRole("region", { name: `${title} 결과 평가` });
  await must("study rating (TF02): 아쉬워요 with reasons and a purpose sends one rating for this run", async () => {
    await card.getByRole("button", { name: "아쉬워요" }).click();
    const picker = card.getByRole("group", { name: "어떤 점이 아쉬웠나요?" });
    await picker.getByLabel("부정확해요").check();
    await picker.getByLabel("길이가 안 맞아요").check();
    await card.getByLabel("이 결과로 하려던 일").selectOption("exam-study");
    const [r] = await Promise.all([reply(page, "/api/student/feedback", x => x.request().postDataJSON()?.kind === "rate"),
      card.getByRole("button", { name: "보내기" }).click()]);
    assert.equal(r.status(), 200);
    const sent = r.request().postDataJSON();
    assert.deepEqual(Object.keys(sent).sort(), ["kind", "submission"]);
    assert.equal(sent.submission.runId, runId);
    assert.equal(sent.submission.rating, "down");
    assert.deepEqual(sent.submission.reasons, ["inaccurate", "length"]);
    assert.doesNotMatch(JSON.stringify(sent), /합성 복습할 내용|lms-session/, "no draft text or cookie in the rating");
    await card.getByText("보냈어요. 고마워요!").waitFor();
    const stored = await runtime.studentFeedback(owner, { kind: "list" });
    assert.equal(JSON.stringify(stored).includes(runId), true, "the runtime stored the rating for this run");
  });
  await snap(page, "rating");
}

/** The course note settingsSteps creates; the DP04.38 steps reopen it. */
export const NOTE_TITLE = "합성 노트: 1주차 정리";

/** 설정: today's usage, course notes, and the settings-side steps that have no live UI yet. */
export async function settingsSteps({ s, page, must, target, reply, snap, courseId, providers, google }) {
  await must("settings: 오늘 사용량 reads from the gateway and never invents a figure (meter, 유료 호출 없음, 한도 정보 없음, or 모름)", async () => {
    assert.ok(s.count("GET /api/student/usage") >= 1, "the usage route was read");
    const block = page.locator(".use").filter({ visible: true }).first();
    await block.waitFor();
    const text = await block.innerText();
    if (await page.getByRole("meter", { name: "오늘 사용량" }).count()) return;
    assert.match(text, /모름|확인 중|한도 정보 없음|유료 호출 없음/, text);
  });
  const region = page.getByRole("region", { name: "강의 노트", exact: true });
  const noteTitle = NOTE_TITLE, noteBody = "합성 노트 본문입니다. 자료구조 1주차에서 배운 내용을 적었어요.";
  await must("course notes: a new note is saved through the gateway and reads back exactly", async () => {
    await region.scrollIntoViewIfNeeded();
    await Promise.all([reply(page, "/api/student/course-notes", x => x.request().postDataJSON()?.action === "list"),
      region.getByRole("combobox", { name: /^과목/ }).selectOption(courseId)]);
    await region.getByRole("button", { name: "새 노트" }).click();
    await region.getByLabel("노트 제목").fill(noteTitle);
    await region.getByLabel("노트 본문").fill(noteBody);
    const [created] = await Promise.all([reply(page, "/api/student/course-notes", x => x.request().postDataJSON()?.action === "create"),
      region.getByRole("button", { name: "노트 저장" }).click()]);
    assert.equal(created.status(), 200);
    const note = (await created.json()).note;
    assert.equal(note.body, noteBody);
    await region.getByRole("status").filter({ hasText: "노트를 저장했어요." }).waitFor();
    const [read] = await Promise.all([reply(page, "/api/student/course-notes", x => x.request().postDataJSON()?.action === "read"),
      region.getByRole("button", { name: noteTitle }).click()]);
    const again = (await read.json()).note;
    assert.deepEqual([again.noteId, again.revisionId, again.body], [note.noteId, note.revisionId, noteBody]);
  });
  await snap(page, "course-notes");
  const ai = page.locator(".set-ai"), typed = "baze-fixture-0000"; // a dummy: the BAZE HTTP is faked
  await must("settings (#951): the student's own AI key is checked at the gateway (credits read only) and never stays in the page", async () => {
    const field = ai.getByLabel("게이트웨이 API 키");
    await field.scrollIntoViewIfNeeded();
    assert.equal(await field.getAttribute("type"), "password");
    await field.fill(typed);
    const [r] = await Promise.all([reply(page, "/api/student/ai-key", x => x.request().method() === "POST"), ai.getByRole("button", { name: "확인하고 연결" }).click()]);
    assert.equal(r.status(), 200);
    await ai.getByText("연결됨").first().waitFor();
    assert.ok(providers.baze.length >= 1 && providers.baze.every(c => c.authorization === "Bearer " + typed), "only the BAZE credits read, with the typed key");
    assert.equal((await page.content()).includes(typed), false, "the key never stays in the page");
    await Promise.all([reply(page, "/api/student/ai-key/disconnect"), ai.getByRole("button", { name: "연결 끊기" }).click()]);
    await ai.getByLabel("게이트웨이 API 키").waitFor();
  });
  await snap(page, "ai-key");
  // GW06.2 (#1007, #1053, #1066): the Workspace pane. Google itself is faked at its HTTP boundary (token, revoke) and the
  // consent page answers with a redirect back to the gateway callback; the gateway routes and the secret DO are real.
  const ws = page.locator("section.set-ws");
  await must("settings: the Google Workspace pane reads its status through the gateway, before connecting", async () => {
    // The pane read its status at app start, before this run configured the (synthetic) OAuth client: read it again.
    await Promise.all([reply(page, "/api/student/workspace-proof"), page.reload()]);
    await ws.waitFor();
    assert.ok(s.count("GET /api/student/workspace-proof") >= 1, "the panel read /api/student/workspace-proof");
    assert.match(await ws.innerText(), /연결 안 됨/);
  });
  await must("settings: Google connect runs the OAuth round trip through the gateway, and disconnect revokes", async () => {
    await Promise.all([page.waitForURL(/#settings\/workspace-/, { timeout: 15_000 }), ws.getByRole("link", { name: "Google 계정 연결" }).click()]);
    assert.ok(google.callback >= 300 && google.callback < 400, "the gateway callback exchanged the code and sent the student back: " + google.callback);
    assert.ok(google.consent >= 1 && google.token === 1, "consent and one token exchange");
    await page.locator("section.set-ws").getByText("연결됨").first().waitFor();
    await Promise.all([reply(page, "/api/student/workspace/disconnect"), page.locator("section.set-ws").getByRole("button", { name: "Google 연결 해제" }).click()]);
    assert.equal(google.revoke, 1, "Google's revoke endpoint was called once");
    await page.locator("section.set-ws").getByText(/연결 안 됨|권한 철회됨/).first().waitFor();
  });
  await snap(page, "workspace");
  await target("owner: live Google run after redeploy", "settings: a Drive/Gmail/Calendar proof records a receipt from the real Google account", async () => {
    assert.fail("the live Google run is an owner step after redeploy (ROUND4_DELTA §6)");
  });
}

/** U48.1 / F4: collected course material for the course, as collection stores it (U30 attachment → parse → U46 anchors):
 *  one anchor on page 4 whose text the journey's recording speaks (the matcher needs most of an anchor's bigrams heard). The mapping itself is the study worker's, run by the
 *  gateway when the recording is both transcribed and attributed. */
export const MATERIAL_PAGE = 4;
export async function seedCourseMaterial(fixture, owner, courseKey, text) {
  const now = () => "2099-01-05T00:00:00Z";
  const ledger = new CourseMaterialLedger(fixture.vault, fixture.objects, owner, now);
  const rawItem = { tenantId: owner.tenantId, artifactId: "raw/synthetic/handout-1", revisionId: "r1" }, sourceLocator = "https://school.synthetic.invalid/files/handout-1";
  const stored = await ledger.storeBytes(new TextEncoder().encode(text));
  const ref = (await ledger.publishMaterial({ courseKey, name: "합성 교재.pdf", sourceLocator, ...stored, fileType: "pdf",
    edition: "sha256:" + stored.sha256.slice(0, 12) }, rawItem)).ref;
  const parse = { markdown: text, blocks: [{ index: 0, kind: "paragraph", text, level: null, markdownSpan: { start: 0, end: 1 },
    leaf: { kind: "source", ref: { ...ref, anchor: { kind: "page", page: MATERIAL_PAGE } } } }],
    receipt: { tenantId: owner.tenantId, source: ref, sourceSha256: "f".repeat(64), fileType: "pdf", parser: { id: "fixture", version: "1" },
      markdownSha256: "0".repeat(64), blockCount: 1, pageCount: 9, fidelity: { tables: "none-present", ocrUsed: false,
        unsupportedConstructs: [], partial: false, pageBoundaries: "layout" }, warnings: [], parsedAt: now() } };
  const anchors = await cutMaterialAnchors({ edition: "collected", parse });
  await new MaterialAnchorStore(fixture.objects, owner.tenantId).commit(anchors);
  await ledger.recordState({ courseKey, name: "합성 교재.pdf", sourceLocator, rawItem, state: { status: "anchored", material: ref,
    parse: { ...ref, artifactId: "parses/" + ref.artifactId }, anchorCount: anchors.length } });
}

/** The live 복습 노트 shows where the attributed recording sits in the textbook; 매핑 검토 opens the review. */
export async function textbookStep({ page, must, snap, go, courseName }) {
  await must(`recording (U48.1, F4): the live 복습 노트 places the attributed recording at 교재 p.${MATERIAL_PAGE} and 매핑 검토 opens the review`, async () => {
    await page.evaluate(() => { location.hash = "#notes/study"; });
    await page.reload();
    const block = page.getByRole("region", { name: "교재 위치 · 오프라인 매핑" });
    const item = block.getByRole("listitem").filter({ hasText: courseName }).filter({ hasText: `교재 p.${MATERIAL_PAGE}` }).first();
    await item.waitFor({ timeout: 15_000 });
    const open = item.getByRole("button", { name: "매핑 검토" });
    await open.evaluate(op => { const orig = HTMLElement.prototype.focus; HTMLElement.prototype.focus = function (...a) {
      const before = document.activeElement?.tagName; orig.apply(this, a);
      if (this === op) { const st = getComputedStyle(op); window.__f4close = { before, after: document.activeElement?.tagName, vis: op.checkVisibility(), inert: !!op.closest("[inert]"), disp: st.display, vv: st.visibility, rect: JSON.stringify(op.getBoundingClientRect()), open: document.querySelectorAll("dialog[open]").length, modal: !!document.querySelector(":modal"), dlgConnected: !!document.querySelector("dialog.ar-dlg") }; } }; });
    await open.click();
    const dialog = page.getByRole("dialog", { name: "교재 매핑 검토" });
    await dialog.getByText(/녹음 \d+개 · 구간 \d+개/).waitFor();
    await snap(page, "textbook-review");
    await open.evaluate(el => { window.__f4 = { el, mut: [] }; new MutationObserver(m => { window.__f4.mut.push(m.map(r => (r.target.className || r.target.tagName) + "+" + r.addedNodes.length + "-" + r.removedNodes.length).join(",")); }).observe(document.body, { childList: true, subtree: true }); document.addEventListener("focusin", e => window.__f4.mut.push("focus:" + (e.target.textContent || e.target.tagName).slice(0, 20)), true); });
    await page.keyboard.press("Escape");
    await dialog.waitFor({ state: "detached" });
    const f4 = await page.evaluate(() => ({ same: window.__f4.el === document.querySelector("[data-align-review]"), connected: window.__f4.el.isConnected, active: document.activeElement?.tagName, mut: window.__f4.mut.slice(-12), close: window.__f4close }));
    if (process.env.DEBUGF4) console.log("DEBUGF4", JSON.stringify(f4));
    assert.ok(await open.evaluate(el => el === document.activeElement), "focus returns to 매핑 검토 " + JSON.stringify(f4));
  });
  await go(page, "settings");
}

// ---------- recording (slice 2) ----------
import { ConnectionService } from "../packages/providers/src/connection-service.ts";
import { MAI_TRANSCRIBE_PRICING, MAI_TRANSCRIBE_PROFILE, MAI_TRANSCRIBE_UPPER_USD_PER_SECOND, OPENROUTER_TRANSCRIPTIONS_URL } from "../packages/providers/src/openrouter-speech.ts";
import { masterKeyFromEnv } from "../packages/vault/src/credentials.ts";
import { ProviderCredentialVault } from "../packages/vault/src/provider-credentials.ts";
import { registerDomainPaidPolicy } from "../workers/gateway/src/durable/domain-paid-funding.ts";
import { domainSpeechAudio } from "../workers/gateway/src/durable/domain-speech-audio.ts";

/**
 * The speech boundary on the student's own secret DO: their (synthetic) OpenRouter key on the lecture-stt route, a paid
 * speech grant, and an in-process provider. Only the provider HTTP is fake; the DO, meter and gateway routes are real.
 * The grant uses the server clock (the browser clock is pinned to 2099 and does not reach the server).
 */
export function armSpeech(fixture, owner, secret, providers) {
  const sql = secret.sql, connectionId = "synthetic-openrouter", ref = { ...owner, connectionId };
  const keys = new ProviderCredentialVault(sql, masterKeyFromEnv({ LMS_BOT_MASTER_KEY: Buffer.alloc(32, 7).toString("base64") }, "LMS_BOT_MASTER_KEY", "v1"));
  const routes = new ConnectionService(sql, { credentials: keys, checks: { async check() { return null; } } });
  keys.store(ref, { kind: "openrouter-api-key", apiKey: "synthetic-only" });
  routes.registerConnection({ ...ref, credentialKind: "api-key", provider: "openrouter", secretRef: connectionId, credentialVersion: 1,
    status: "active", routeRevision: 0, pricingRevision: MAI_TRANSCRIBE_PRICING.verifiedAt, capabilityObservations: {} });
  assert.equal(routes.switchRoute(owner.tenantId, owner.userId, "lecture-stt", connectionId).status, "switched");
  secret.domainPorts = { sessionCurrent: async () => true, audio: domainSpeechAudio(fixture.objects) };
  const now = Date.now();
  registerDomainPaidPolicy(sql, owner.tenantId, { capUSD: 0.5, startsAtMs: now - 1000, endsAtMs: now + 600_000,
    actions: ["media-transcribe.transcribe"], speech: { subBudgetUSD: 0.2, connectionId, credentialVersion: 1, routeRevision: 1,
      priceRevision: MAI_TRANSCRIBE_PRICING.verifiedAt, model: MAI_TRANSCRIBE_PROFILE.model, upperUSDPerSecond: MAI_TRANSCRIBE_UPPER_USD_PER_SECOND } });
  return providers.speech;
}

/** A 31-second 8 kHz mono PCM WAV of silence: two rolling windows (30 s + 3 s). */
export function syntheticWav(seconds = 31) {
  const wav = Buffer.alloc(44 + seconds * 16000);
  wav.write("RIFF"); wav.writeUInt32LE(wav.length - 8, 4); wav.write("WAVEfmt ", 8);
  wav.writeUInt32LE(16, 16); wav.writeUInt16LE(1, 20); wav.writeUInt16LE(1, 22);
  wav.writeUInt32LE(8000, 24); wav.writeUInt32LE(16000, 28); wav.writeUInt16LE(2, 32); wav.writeUInt16LE(16, 34);
  wav.write("data", 36); wav.writeUInt32LE(wav.length - 44, 40);
  return wav;
}

/** 설정 → 녹음 및 전사: upload with consent, transcribe with cost consent, the stitched text, then U40 attribution. */
export async function recordingSteps({ page, must, reply, snap, calls, courseId, courseTitle, meetingDate }) {
  const panel = page.locator('[aria-label="녹음 및 전사"]');
  let pin;
  await must("recording: a WAV upload with consent persists, and transcription runs only after cost consent", async () => {
    await panel.waitFor({ state: "attached" });
    const closed = panel.locator("xpath=ancestor::details[not(@open)]/summary");
    while (await closed.count()) await closed.first().click();
    await panel.getByRole("button", { name: "녹음 파일 열기" }).click();
    await panel.getByLabel("PCM WAV 파일").and(panel.locator("input:visible:enabled"))
      .setInputFiles({ name: "synthetic.wav", mimeType: "audio/wav", buffer: syntheticWav() });
    const [up] = await Promise.all([reply(page, "/api/student/recordings"),
      panel.getByRole("button", { name: "녹음 파일 업로드에 동의", exact: true }).click()]);
    assert.equal(up.status(), 200);
    pin = await up.json();
    assert.equal(pin.totalSeconds, 31);
    assert.equal(calls.length, 0, "no provider call before the cost consent");
    const [tr] = await Promise.all([reply(page, "/api/student/recordings/transcribe"),
      panel.getByRole("button", { name: "전사 비용 사용에 동의하고 시작", exact: true }).click()]);
    assert.equal(tr.status(), 200);
    const result = await tr.json();
    assert.deepEqual(result.fragments.map(f => f.recording), [pin.recording, pin.recording]);
    assert.equal(result.transcript?.status, "complete", "the final stitch (#972) accompanies the fragments");
    await panel.getByText("전사가 완료됐습니다.").waitFor();
    assert.equal(await panel.locator("[data-recording-transcript]").textContent(), "합성 전사 1\n합성 전사 2");
    assert.deepEqual(calls.map(c => [c.format, c.byteSize]), [["wav", 44 + 30 * 16000], ["wav", 44 + 3 * 16000]]);
  });
  await snap(page, "recording-transcript");
  await must("recording (U40): the upload is attributed to its timetable meeting; a non-meeting date is refused", async () => {
    const group = panel.getByRole("group", { name: "과목·수업 지정" });
    await group.getByLabel("과목").selectOption(courseId);
    const next = new Date(Date.parse(meetingDate) + 86_400_000).toISOString().slice(0, 10);
    await group.getByLabel("수업 날짜").fill(next);
    await group.getByRole("button", { name: "이 수업으로 지정" }).click();
    await group.getByText("그 날짜에는 이 과목 수업이 없어요.").waitFor();
    await group.getByLabel("수업 날짜").fill(meetingDate);
    await group.getByRole("button", { name: "이 수업으로 지정" }).click();
    await group.getByText(new RegExp(`${courseTitle} ${meetingDate} \\(월\\) .*수업으로 지정했어요`)).waitFor();
  });
  await snap(page, "recording-attribution");
}

/** Live microphone (Chromium's fake device): both consents, record about 3 s, stop; one segment uploads and transcribes. */
export async function liveRecordingStep({ page, must, reply, snap, calls }) {
  const panel = page.locator("[data-live-recording]");
  await must("live recording: consented capture uploads one segment, transcribes it and releases the microphone", async () => {
    const before = calls.length;
    await panel.getByRole("button", { name: "마이크 녹음 준비", exact: true }).click();
    await panel.locator("[data-live-status]", { hasText: "동의할 항목을 고른 뒤" }).waitFor();
    await panel.getByRole("checkbox", { name: "녹음 구간을 내 계정에 저장" }).check();
    await panel.getByRole("checkbox", { name: /구간마다 전사/ }).check();
    await panel.getByRole("button", { name: /^(녹음 시작|새로 녹음)$/ }).click();
    await panel.locator("[data-live-status]", { hasText: "녹음 중이에요." }).waitFor();
    await page.waitForTimeout(3000);
    const [up] = await Promise.all([reply(page, "/api/student/recordings"), panel.getByRole("button", { name: "녹음 마치기", exact: true }).click()]);
    assert.equal(up.status(), 200);
    const seconds = (await up.json()).totalSeconds;
    assert.ok(seconds > 1 && seconds < 8, "segment length " + seconds);
    await panel.locator("[data-live-status]", { hasText: "녹음을 마쳤어요. 마이크를 껐어요." }).waitFor();
    await panel.locator("[data-live-transcript] li", { hasText: /합성 전사/ }).waitFor({ timeout: 15_000 });
    assert.equal(calls.length, before + 1);
  });
  await snap(page, "live-recording");
}

// ---------- lecture ↔ written notice comparison (slice 2) ----------
import { collectionNamespace } from "../packages/vault/src/collection-store.ts";
import { lecturePublisher, seedLectureChain } from "./student-lectures-fixture.ts";

/** A lecture video the school lists in a later round; its spoken date matches the written notice's 1월 7일. */
export const LECTURE_VIDEO = { itemId: "video-1", kind: "video", title: "합성 자료구조 1주차 강의", body: "합성 강의 영상", modifiedAt: "2099-01-03T00:00:00Z" };
const SPOKEN = "2099년 1월 7일 실습은 합성 실습실에서 합니다.";

/** 다시 수집 lists the video; its transcript chain is seeded (synthetic media); 과목 compares it with the written notice. */
export async function lectureComparisonStep({ s, page, must, target, reply, snap, go, accountPanel, owner, courseId, courseTitle }) {
  await must("lecture comparison: a later round's lecture is compared through the gateway and its spoken date matches the written notice (#1060)", async () => {
    s.state.video = true;
    const [r] = await Promise.all([reply(page, "/api/student/collect"), accountPanel(page).getByRole("button", { name: "다시 수집", exact: true }).click()]);
    assert.equal((await r.json()).collection.result.status, "collected");
    const raw = await s.fixture.vault.readHead(owner.tenantId, `${await collectionNamespace(owner)}/raw/synthetic-source-101/${LECTURE_VIDEO.itemId}`);
    assert.ok(raw, "the collected video is a stored original");
    const chain = await seedLectureChain({ vault: s.fixture.vault, owner, publish: lecturePublisher(s.fixture.vault, owner, courseId, "2099-01-04T00:00:00Z"),
      now: "2099-01-04T00:00:00Z" }, courseId, LECTURE_VIDEO.itemId, raw, { text: SPOKEN });
    assert.ok(chain.transcript);
    await go(page, "courses");
    const panel = page.getByRole("region", { name: "저장된 강의 자료", exact: true });
    await panel.getByRole("combobox", { name: "과목", exact: true }).selectOption({ label: courseTitle });
    await Promise.all([reply(page, "/api/student/lectures"), panel.getByRole("button", { name: "강의 조회", exact: true }).click()]);
    const [cmp] = await Promise.all([reply(page, "/api/student/lecture-notice-comparison"),
      panel.getByRole("button", { name: "서면 공지와 날짜 비교", exact: true }).click()]);
    assert.equal(cmp.status(), 200);
    assert.equal((await cmp.json()).status, "compared");
    // The notice also says 이번 주 (unresolved); since U45 #1098 a resolved same-date match is still reported (#1060).
    await panel.getByText("서면 공지에 같은 날짜 있음").first().waitFor();
  });
  await snap(page, "lecture-comparison");
}

// ---------- provider and Google boundaries (slice 3) ----------
import { BAZE_CREDITS_URL } from "../packages/providers/src/baze-credits.ts";
import { WorkspaceAuthority } from "../workers/gateway/src/durable/workspace-authority.ts";
import { WORKSPACE_SCOPE_URIS, WORKSPACE_SCOPES } from "../packages/contracts/src/workspace-connection.ts";

/** One in-process provider HTTP on the student's secret DO: BAZE credits (AI key check) and OpenRouter speech. */
export function armProviders(secret) {
  const calls = { baze: [], speech: [] };
  secret.proposalTransport = async (url, init) => {
    if (String(url) === BAZE_CREDITS_URL) {
      calls.baze.push({ authorization: new Headers(init?.headers).get("authorization") });
      return Response.json({ total: { remaining: 3840, quota: 5000 }, monthly_allocated: { renewal_date: "2099-02-01" } });
    }
    assert.equal(String(url), OPENROUTER_TRANSCRIPTIONS_URL);
    const { input_audio } = JSON.parse(String(init?.body));
    calls.speech.push({ format: input_audio.format, byteSize: Buffer.from(input_audio.data, "base64").length });
    return Response.json({ id: "synthetic-" + calls.speech.length, text: "합성 전사 " + calls.speech.length,
      words: [{ word: "합성", start: 0, end: 0.1 }], usage: { cost: 0.000001 } });
  };
  return calls;
}

/** A synthetic Google OAuth client for the gateway and a fake Google token/revoke endpoint behind the secret DO. */
export async function armGoogle(fixture, secret, context, origin, appFetch) {
  const counts = { consent: 0, token: 0, revoke: 0 }, env = { GOOGLE_OAUTH_CLIENT_ID: "synthetic-client.apps.googleusercontent.com",
    GOOGLE_OAUTH_CLIENT_SECRET: "synthetic-client-secret" };
  Object.assign(fixture.env, env);
  secret.workspace = new WorkspaceAuthority(secret.sql, { ...secret.vaultEnv, ...env }, (t, u) => secret.authorize(t, u), async (url, init) => {
    if (url.endsWith("/revoke")) { counts.revoke++; return new Response(null, { status: 200 }); }
    if (url.startsWith("https://oauth2.googleapis.com/token")) { counts.token++;
      return Response.json({ access_token: "synthetic-access", refresh_token: "synthetic-refresh", expires_in: 3600,
        scope: WORKSPACE_SCOPES.map(scope => WORKSPACE_SCOPE_URIS[scope]).join(" ") }); }
    throw new Error("unexpected Google call " + url);
  }, fixture.objects);
  // The consent screen. The gateway's real connect answer names Google's consent URL (state + PKCE); the student approves
  // at once and the gateway's real callback runs with that state and the student's cookie. Playwright does not route a
  // redirect it fulfilled, so the browser gets a page that navigates to where the callback sent it (a routed request).
  await context.route(origin + "/api/student/workspace/connect", async route => {
    const headers = await route.request().allHeaders();
    const real = await appFetch(new Request(route.request().url(), { headers }));
    const consent = new URL(real.headers.get("location") ?? "");
    assert.equal(consent.origin, "https://accounts.google.com", "the gateway sends the student to Google's consent screen");
    counts.consent++;
    const back = await appFetch(new Request(`${origin}/api/student/workspace/oauth/callback?state=${consent.searchParams.get("state")}&code=synthetic-code`, { headers }));
    counts.callback = back.status;
    const next = new URL(back.headers.get("location") ?? "/", origin).href;
    return route.fulfill({ status: 200, contentType: "text/html;charset=utf-8", body: `<!doctype html><script>location.replace(${JSON.stringify(next)})</script>` });
  });
  return counts;
}

// ---------- DP04.38: sign-out, a second device, expiry mid-save, Back and deep links ----------
// Application identity today (workers/gateway/src/student-connection.ts): a sign-in without a live app session mints a
// new app account; the school login is deliberately not app identity. So "the same account again" after a sign-out or an
// ended session, and "a second device on the same account", are targets naming that owner decision, and every step that
// ends a session runs last or in its own run so the rest of the journey stays on one account.
const SESSION_COOKIE = "__Host-lms-session";
const IDENTITY = "owner: application identity (DESIGN.md §6.1, #964)";
async function cookieOf(context, origin) {
  const c = (await context.cookies(origin)).find(x => x.name === SESSION_COOKIE);
  assert.ok(c, "the browser holds the app session"); return `${SESSION_COOKIE}=${c.value}`;
}
/** Ends the browser's app session on the server (as an expiry would): the real sign-out route with its own cookie. */
export async function expireSession(s, origin) {
  const r = await s.fixture.request("/api/student/sign-out", await cookieOf(s.context, origin), { scope: "this" });
  assert.equal(r.status, 200, "the server ended the session");
}
/** Closes the connection gate if a previous step left it open (its own × button), so the page underneath takes clicks. */
export async function closeGate(page) {
  const close = page.locator("#lms-onboarding .lms-gate__close").filter({ visible: true }).first();
  if (await close.count()) { await close.click(); await page.locator("#lms-onboarding .lms-gate__scrim").filter({ visible: true }).waitFor({ state: "detached", timeout: 3000 }).catch(() => {}); }
}
/** DP04.39: 다시 로그인 opens the connection gate above whatever holds the student's work, re-read (a password field
 *  offered), on top (the field is the element at its own centre) and holding keyboard focus. Returns the gate. */
async function reachableSignIn(page, from) {
  const again = from.getByRole("button", { name: "다시 로그인", exact: true });
  await again.focus(); await page.keyboard.press("Enter");
  const gate = page.locator(".lms-gate[role=dialog]").filter({ visible: true }).first();
  const field = gate.getByLabel(/비밀번호/).first();
  await field.waitFor({ timeout: 4000 });
  const onTop = await field.evaluate(el => { const r = el.getBoundingClientRect(); const hit = document.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2); return !!hit && (hit === el || el.contains(hit)); });
  assert.ok(onTop, "the password field is covered");
  await page.waitForFunction(() => !!document.activeElement?.closest(".lms-gate"), null, { timeout: 3000 });
  return { gate, field };
}
/** One student submit in the gate (the login id is filled when the gate left it empty); waits for its connect reply. */
async function submitSignIn(page, { gate, field }, password) {
  await field.fill(password);
  const id = gate.getByLabel(/아이디|학번/).first();
  if (await id.inputValue().catch(() => "") === "") await id.fill("synthetic-student");
  const [r] = await Promise.all([page.waitForResponse(x => new URL(x.url()).pathname === "/api/student/connect"), field.press("Enter")]);
  await page.waitForTimeout(800);
  return r;
}
/** The checks every ended session shares: the ended session's own cookie still lets the student sign in at once
 *  (DP04.39 server), and the identity target: that sign-in reaches the same account. */
async function afterEndedSession({ s, must, target, owner, stale }) {
  await must("expiry (DP04.39): a connect carrying the ended session's cookie signs in (200), with no sign_in_required round trip", async () => {
    const r = await s.fixture.request("/api/student/connect", stale, { loginId: "synthetic-student", password: "synthetic-password" });
    assert.equal(r.status, 200, `connect with the ended session's cookie answered ${r.status}`);
  });
  await target(IDENTITY, "expiry: signing in again reaches the same account, so the kept input can be saved there", async () => {
    const again = await s.fixture.connect();
    assert.deepEqual(await s.fixture.owner(again), owner, "a new sign-in is a new app account");
  });
}

/** DP04.27 + DP04.39: the app session ends while an assignment draft is being saved as a note; the notice keeps the
 *  draft; 다시 로그인 inside 원문 보기 reaches a focused gate; cancelling keeps the draft; one good submit signs in, is an
 *  account change, and closes the dialog. */
export async function draftExpiryStep({ s, page, must, target, reply, origin, owner, opener, dialog, draftBody }) {
  const section = dialog.getByRole("region", { name: "과제 초안" });
  let stale = "";
  await must("expiry (DP04.27): an assignment draft saved after the session ended shows 로그인이 만료되었어요 and keeps the draft", async () => {
    await opener.click(); await section.waitFor();
    await section.getByRole("button", { name: "과제 원문을 내 모델에 보내 초안 만들기" }).click();
    await section.getByText(draftBody, { exact: true }).first().waitFor();
    stale = await cookieOf(s.context, origin);
    await expireSession(s, origin);
    const [r] = await Promise.all([reply(page, "/api/student/assignment-drafts/confirm"),
      section.getByRole("button", { name: "내 강의 노트로 저장", exact: true }).click()]);
    assert.equal(r.status(), 401);
    await section.getByText("로그인이 만료되었어요", { exact: false }).waitFor();
    await section.getByText(draftBody, { exact: true }).first().waitFor();
  });
  await must("expiry (DP04.39): 다시 로그인 in 원문 보기 opens the sign-in above the dialog, re-read and focused, and says signing in closes it", async () => {
    const { gate } = await reachableSignIn(page, section);
    await gate.getByText("로그인하면 새 세션이 시작되고", { exact: false }).waitFor();
  });
  await must("expiry (DP04.39): cancelling the sign-in keeps 원문 보기 and the draft, focus back on 다시 로그인", async () => {
    await page.keyboard.press("Escape");
    await page.locator(".lms-gate[role=dialog]").filter({ visible: true }).waitFor({ state: "hidden", timeout: 3000 }).catch(() => {});
    assert.ok(await dialog.isVisible(), "원문 보기 closed");
    await section.getByText(draftBody, { exact: true }).first().waitFor();
    assert.equal(await page.evaluate(() => document.activeElement?.textContent?.trim()), "다시 로그인");
  });
  await must("expiry (DP04.39): one student submit signs in again (one connect), an account change that closes 원문 보기", async () => {
    await page.evaluate(() => { window.__accountChanged = 0; document.addEventListener("lms-account-changed", () => { window.__accountChanged++; }); });
    const before = s.count("POST /api/student/connect");
    const r = await submitSignIn(page, await reachableSignIn(page, section), "synthetic-password");
    assert.equal(r.status(), 200);
    assert.equal(s.count("POST /api/student/connect") - before, 1, "connects for one submit");
    assert.notEqual(await cookieOf(s.context, origin), stale, "a live session cookie again");
    assert.ok(await page.evaluate(() => window.__accountChanged) >= 1, "lms-account-changed did not fire");
    await page.keyboard.press("Escape"); await page.waitForTimeout(500);
    await dialog.waitFor({ state: "hidden", timeout: 3000 });
    assert.ok(!(await page.evaluate(() => document.body.innerText)).includes(draftBody), "the earlier account's draft is still on screen");
  });
  await afterEndedSession({ s, must, target, owner, stale });
}

/** DP04.27 + DP04.39: the session ends while a typed course note is being saved; the typed text stays on screen through
 *  다시 로그인 and a refused sign-in. */
export async function noteExpiryStep({ s, page, must, target, reply, origin, owner, courseId }) {
  const region = page.getByRole("region", { name: "강의 노트", exact: true });
  const title = "합성 노트: 만료 중 작성", body = "합성 노트 본문입니다. 저장 버튼을 누르기 전에 로그인이 끝났어요.";
  const typed = async () => [await region.getByLabel("노트 제목").inputValue(), await region.getByLabel("노트 본문").inputValue()];
  let stale = "";
  await must("expiry (DP04.27): a course note saved after the session ended keeps the typed text", async () => {
    await region.scrollIntoViewIfNeeded();
    await Promise.all([reply(page, "/api/student/course-notes", x => x.request().postDataJSON()?.action === "list"),
      region.getByRole("combobox", { name: /^과목/ }).selectOption(courseId)]);
    await region.getByRole("button", { name: "새 노트" }).click();
    await region.getByLabel("노트 제목").fill(title);
    await region.getByLabel("노트 본문").fill(body);
    stale = await cookieOf(s.context, origin);
    await expireSession(s, origin);
    const [r] = await Promise.all([reply(page, "/api/student/course-notes", x => x.request().postDataJSON()?.action === "create"),
      region.getByRole("button", { name: "노트 저장" }).click()]);
    assert.equal(r.status(), 401);
    await region.getByText("로그인이 만료되었어요", { exact: false }).waitFor();
    assert.deepEqual(await typed(), [title, body]);
  });
  let opened = null;
  await must("expiry (DP04.39): 다시 로그인 in 강의 노트 opens the sign-in in place, re-read and focused", async () => {
    opened = await reachableSignIn(page, region);
  });
  await must("expiry (DP04.39): a refused sign-in keeps the typed note and is no account change", async () => {
    assert.ok(opened, "the gate did not open");
    await page.evaluate(() => { window.__accountChanged = 0; document.addEventListener("lms-account-changed", () => { window.__accountChanged++; }); });
    const r = await submitSignIn(page, opened, "wrong-password");
    assert.equal((await r.json()).verification?.status, "rejected", "the school did not refuse the wrong password");
    assert.equal(await page.evaluate(() => window.__accountChanged ?? 0), 0, "lms-account-changed fired");
    assert.ok(!(await s.context.cookies(origin)).some(c => c.name === SESSION_COOKIE && `${SESSION_COOKIE}=${c.value}` !== stale), "a new session was issued");
    await page.keyboard.press("Escape"); await page.waitForTimeout(400);
    assert.deepEqual(await typed(), [title, body]);
  });
  await afterEndedSession({ s, must, target, owner, stale });
}

/** Another browser context holding the same session (as another tab or a restored browser would): the same overview,
 *  and a racing save of the same note shows DP04.33's conflict with both texts kept. A second sign-in on another device
 *  is the identity target. */
export async function secondDeviceStep({ s, page, browser, must, target, reply, snap, origin, width, heading, courseId }) {
  const noteTitle = NOTE_TITLE, cookie = await cookieOf(s.context, origin);
  await target(IDENTITY, "second device: a sign-in on another device reaches the same account and its overview", async () => {
    assert.deepEqual(await s.fixture.owner(await s.fixture.connect()), await s.fixture.owner(cookie), "a second sign-in is a new app account");
  });
  const other = await browser.newContext({ viewport: { width, height: 900 }, serviceWorkers: "block" });
  try {
    await other.route("**/*", route => s.forward(route));
    await other.addCookies([{ name: SESSION_COOKIE, value: cookie.slice(cookie.indexOf("=") + 1), url: origin, secure: true, httpOnly: true, sameSite: "Strict" }]);
    const b = await other.newPage(); b.setDefaultTimeout(10_000);
    await must("same session elsewhere: another browser context sees the same overview (timetable and the same inbox)", async () => {
      await b.goto(origin + "/?onboarding=0#today");
      await b.locator("#c-hero").filter({ hasText: "시간표 2과목" }).waitFor();
      await b.getByRole("region", { name: "새로 온 것", exact: true }).getByRole("heading", { name: heading, exact: true }).waitFor();
    });
    const mine = page.getByRole("region", { name: "강의 노트", exact: true }), theirs = b.getByRole("region", { name: "강의 노트", exact: true });
    const myText = "합성: 이 창에서 고친 본문", theirText = "합성: 다른 창에서 먼저 고친 본문";
    await must("same session elsewhere (DP04.33): a racing save of the same note is refused with the conflict, keeping both texts", async () => {
      await b.goto(origin + "/?onboarding=0#settings");
      await theirs.scrollIntoViewIfNeeded();
      await Promise.all([reply(b, "/api/student/course-notes", x => x.request().postDataJSON()?.action === "list"),
        theirs.getByRole("combobox", { name: /^과목/ }).selectOption(courseId)]);
      await mine.scrollIntoViewIfNeeded(); // a reload in the Workspace step reset this page's course pick
      await Promise.all([reply(page, "/api/student/course-notes", x => x.request().postDataJSON()?.action === "list"),
        mine.getByRole("combobox", { name: /^과목/ }).selectOption(courseId)]);
      await mine.getByRole("button", { name: noteTitle }).click(); await mine.getByLabel("노트 본문").waitFor();
      await theirs.getByRole("button", { name: noteTitle }).click(); await theirs.getByLabel("노트 본문").waitFor();
      await theirs.getByLabel("노트 본문").fill(theirText);
      const [first] = await Promise.all([reply(b, "/api/student/course-notes", x => x.request().postDataJSON()?.action === "save"),
        theirs.getByRole("button", { name: "노트 저장" }).click()]);
      assert.equal(first.status(), 200, "the other context saved first");
      await mine.getByLabel("노트 본문").fill(myText);
      const [second] = await Promise.all([reply(page, "/api/student/course-notes", x => x.request().postDataJSON()?.action === "save"),
        mine.getByRole("button", { name: "노트 저장" }).click()]);
      assert.equal(second.status(), 409, "this context's save is refused, not overwriting");
      await mine.getByText("다른 곳에서 노트를 수정했어요.", { exact: false }).waitFor();
      assert.equal(await mine.getByLabel("노트 본문").inputValue(), myText, "this context's text stays in the editor");
      const [read] = await Promise.all([reply(b, "/api/student/course-notes", x => x.request().postDataJSON()?.action === "read"),
        theirs.getByRole("button", { name: noteTitle }).click()]);
      assert.equal((await read.json()).note.body, theirText, "the other context's text is the stored note");
    });
    await snap(page, "conflict");
  } finally { await other.close(); }
}

/** DP04.26: Back closes the topmost overlay and returns focus; a deep link lands on its view. */
export async function backStep({ page, must, origin, go }) {
  await must("Back (DP04.26): with the palette open, Back closes it, keeps the view and returns focus to 찾기", async () => {
    await go(page, "calendar");
    const search = page.getByRole("button", { name: /찾기/ }).filter({ visible: true }).first();
    await search.click();
    await page.locator("#c-cmdk:not([hidden]) #c-cmdk-q").waitFor();
    await page.goBack({ waitUntil: "commit" }); await page.waitForTimeout(400);
    assert.equal(await page.locator("#c-cmdk:not([hidden]) #c-cmdk-q").count(), 0, "the palette closed");
    assert.equal(await page.evaluate(() => location.hash), "#calendar", "the view stayed");
    assert.ok(await search.evaluate(el => el === document.activeElement), "focus returned to 찾기");
  });
  await must("deep link (DP04.26): a pasted #courses link lands on 과목", async () => {
    await page.goto(origin + "/?onboarding=0#courses");
    await page.locator("#v-courses.on").waitFor();
  });
}

/** DP04.32: 로그아웃 forgets this browser. Signing in again works; that it brings the same data back is the identity target. */
export async function signOutStep({ s, page, must, target, reply, snap, origin, go, accountPanel, heading }) {
  await closeGate(page);
  await must("sign-out (DP04.32): 로그아웃 ends the session and leaves nothing of the student in this browser's storage", async () => {
    await go(page, "settings");
    const group = page.getByRole("group", { name: "로그아웃", exact: true });
    await group.scrollIntoViewIfNeeded();
    const stored = () => page.evaluate(() => Object.fromEntries([localStorage, sessionStorage].flatMap(store =>
      Object.keys(store).filter(k => k.startsWith("lms-bot.v1.")).map(k => [k, store.getItem(k)]))));
    const before = await stored();
    assert.ok(Object.keys(before).length > 0, "the student had kept something in this browser");
    const [r] = await Promise.all([reply(page, "/api/student/sign-out"), group.getByRole("button", { name: "로그아웃", exact: true }).click()]);
    assert.equal(r.status(), 200);
    await page.waitForURL(u => new URL(u).pathname === "/" && !new URL(u).hash.includes("settings"), { timeout: 15_000 });
    // the first-run page the next visitor lands on may write its own fresh record; nothing the student had survives as it was
    const after = await stored();
    assert.deepEqual(Object.entries(after).filter(([k, v]) => before[k] === v).map(([k]) => k), [], "no stored value of the student stays");
    assert.equal((await s.context.cookies(origin)).some(c => c.name === SESSION_COOKIE && c.value), false, "the session cookie is gone");
  });
  await snap(page, "signed-out-again");
  await must("sign-in again (DP04.32): the same browser signs in once more", async () => {
    await page.goto(origin + "/?onboarding=0#settings");
    const panel = accountPanel(page);
    await panel.getByRole("button", { name: "계정 연결", exact: true }).click();
    await panel.getByLabel("LMS 아이디").fill("synthetic-student");
    await panel.getByLabel("비밀번호").fill("synthetic-password");
    const [r] = await Promise.all([reply(page, "/api/student/connect"), panel.getByRole("button", { name: "연결하기", exact: true }).click()]);
    assert.equal(r.status(), 200);
    await panel.getByText("synthetic-student 계정이 연결되어 있어요.", { exact: true }).waitFor();
  });
  await target(IDENTITY, "sign-in again: the student's data returns (the same inbox, without collecting again)", async () => {
    await go(page, "today");
    await page.getByRole("region", { name: "새로 온 것", exact: true }).getByRole("heading", { name: heading, exact: true }).waitFor({ timeout: 4000 });
  });
}

/** DP04.34: the student decides a proposed calendar row; the decision is stored on the student calendar route, survives
 *  a reload, and 되돌리기 returns it to 제안. The journey's notice yields one undated 제안 row ("이번 주 · 날짜를 확인해
 *  주세요"), which offers 빼기 only. */
export async function calendarDecisionStep({ page, must, reply, go }) {
  const row = () => page.locator("lms-applied-calendar .lms-ac-event").filter({ hasText: "날짜를 확인해 주세요" }).first();
  await must("calendar decision (DP04.34): 빼기 on a 제안 row is stored and survives a reload; 되돌리기 returns it to 제안", async () => {
    await go(page, "calendar");
    await row().waitFor();
    const [r] = await Promise.all([reply(page, "/api/student/calendar", x => /dismiss/.test(x.request().postData() ?? "")),
      row().getByRole("button", { name: "빼기", exact: true }).click()]);
    assert.equal(r.status(), 200);
    await row().getByText("목록에서 뺐어요", { exact: false }).waitFor();
    await page.reload();
    await row().getByText("목록에서 뺐어요", { exact: false }).waitFor();
    const [u] = await Promise.all([reply(page, "/api/student/calendar", x => /undo/.test(x.request().postData() ?? "")),
      row().getByRole("button", { name: "되돌리기", exact: true }).click()]);
    assert.equal(u.status(), 200);
    await row().getByRole("button", { name: "빼기", exact: true }).waitFor();
  });
}

/** SK05.3: a board quiz from the student's own course note (their model, faked at the secret DO's generation port);
 *  the answer is not on the page before the attempt, and the real attempt route scores it and only then reveals the
 *  answer with its source. The quiz is answerable from the note's current text (the ItemValidityGate). */
export function armQuiz(secret, asRpc) {
  const calls = [];
  secret.studentProposalReady = async () => true;
  secret.generateStudentProposal = asRpc(async (_tenant, _user, request) => {
    calls.push(request.task);
    const text = request.task === "summary-notes" ? JSON.stringify([{ text: "합성 노트의 본문을 다른 창에서 먼저 고쳤어요.", sources: [0] }])
      : JSON.stringify([{ kind: "quiz", prompt: "합성 노트에서 다른 창이 먼저 고친 것은?", answer: "본문", topic: "합성 노트",
        choices: ["제목", "본문"], correctChoice: 1, sources: [0] }]);
    return { provider: "openai", model: "synthetic", effort: request.effort, text,
      receipt: { providerRequestId: "synthetic", inputTokens: 10, outputTokens: 4, accountedUSD: 0, accounting: "conservative-upper-bound" } };
  });
  return calls;
}
export async function boardQuizStep({ page, must, reply, go, courseId, calls }) {
  const prompt = "합성 노트에서 다른 창이 먼저 고친 것은?";
  await must("board quiz (SK05.3): a quiz from my own note hides the answer until I answer, then the attempt route scores it and reveals it", async () => {
    // the board's quiz key follows /api/student/tasks' generationReady, read at load: reload now that the model is armed
    await go(page, "board");
    await Promise.all([reply(page, "/api/student/tasks"), page.reload()]);
    const dialog = page.getByRole("dialog", { name: "강의 노트로 보드 퀴즈 만들기" });
    try {
    await page.getByRole("button", { name: /노트로 퀴즈/ }).first().click();
    await dialog.getByLabel("과목", { exact: true }).selectOption(courseId);
    const notes = dialog.getByLabel("저장된 노트");
    await notes.locator("option", { hasText: NOTE_TITLE }).first().waitFor({ state: "attached" });
    await notes.selectOption({ label: await notes.locator("option", { hasText: NOTE_TITLE }).first().textContent() });
    const [p] = await Promise.all([reply(page, "/api/student/agent/proposals"), dialog.getByRole("button", { name: /퀴즈 제안 받기/ }).click()]);
    assert.equal(p.status(), 200);
    assert.deepEqual(calls.slice(-2), ["summary-notes", "exam-prep"], "the student's own model wrote the summary, then the quiz");
    const card = dialog.getByRole("group", { name: prompt });
    await card.waitFor();
    assert.doesNotMatch(await card.innerText(), /정답|맞았어요|틀렸어요/, "the answer is not on the page before the attempt");
    await card.getByRole("radio", { name: "제목" }).check();
    const [a] = await Promise.all([reply(page, "/api/student/quiz-attempts"), card.getByRole("button", { name: "답 제출" }).click()]);
    assert.equal(a.status(), 200);
    await card.getByText("틀렸어요").waitFor();
    await card.getByText("정답 · 2. 본문").waitFor();
    await card.getByText(/근거 · /).waitFor();
    } finally { if (await dialog.isVisible()) { await page.keyboard.press("Escape"); await dialog.waitFor({ state: "hidden" }).catch(() => {}); } }
  });
}
