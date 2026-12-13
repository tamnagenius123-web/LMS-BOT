import { postMemory } from "./request.js";
import { expiredBlock, isSessionExpired } from "../live/session-expired.js";
import { mountMemoryProjections } from "./projections.js";
import { z } from "zod";
import type { MemoryReviewItem } from "../../../../packages/contracts/src/memory-review.js";
import { kstDay, kstTime } from "../core/kst.js";

const text = z.string().min(1);
const scope = z.discriminatedUnion("kind", [
  z.object({ kind: z.literal("user") }), z.object({ kind: z.literal("course"), courseKey: text }),
  z.object({ kind: z.literal("concept"), courseKey: text, conceptId: text }),
  z.object({ kind: z.literal("notebook"), notebookId: text }),
]);
const anchor = z.discriminatedUnion("kind", [
  z.object({ kind: z.literal("body") }), z.object({ kind: z.literal("page"), page: z.number() }),
  z.object({ kind: z.literal("time"), startSeconds: z.number(), endSeconds: z.number() }),
  z.object({ kind: z.literal("span"), start: z.number(), end: z.number() }),
]);
const pageSchema = z.object({ items: z.array(z.object({ operationId: text, artifactId: text, revisionId: text,
  contentHash: text, state: z.enum(["proposed", "confirmed", "active_derived", "contested"]), statement: text,
  scope, updatedAt: z.string().optional(), reason: z.string().nullable(), expiresAt: z.string().nullable(),
  evidence: z.array(z.object({ artifactId: text, revisionId: text, anchor })) })).max(20),
  next: text.nullable(), canManage: z.boolean(),
  decisionPath: z.enum(["/api/student/memory/decisions", "/memory/proposals"]).nullable() });

const states = { proposed: "확인 대기", confirmed: "내가 확인한 기억", active_derived: "근거에서 추론한 내용", contested: "재검토가 필요한 기억" };
const scopeLabel = (s: MemoryReviewItem["scope"]) =>
  s.kind === "user" ? "내 학습 전반" : s.kind === "course" ? "과목 · " + s.courseKey
    : s.kind === "notebook" ? "노트북 · " + s.notebookId : "과목 · " + s.courseKey + " / 개념 · " + s.conceptId;
const anchorLabel = (a: MemoryReviewItem["evidence"][number]["anchor"]) =>
  a.kind === "body" ? "본문" : a.kind === "page" ? a.page + "쪽" : a.kind === "time"
    ? a.startSeconds + "–" + a.endSeconds + "초" : "문자 " + a.start + "–" + a.end;


const BLANK_STATEMENT = "저장할 문구를 입력해 주세요.";

export function mountMemoryReview(section: HTMLElement, fetcher: typeof fetch = fetch) {
  const doc = section.ownerDocument;
  const el = <K extends keyof HTMLElementTagNameMap>(tag: K, value = "") => {
    const node = doc.createElement(tag);
    node.textContent = value;
    return node;
  };
  const button = (label: string, action: () => void) => {
    const node = el("button", label);
    node.type = "button";
    node.addEventListener("click", action);
    return node;
  };
  const panel = el("details");
  const status = el("p"), content = el("div"), nav = el("div");
  status.setAttribute("role", "status");
  panel.append(el("summary", "내 기억"));
  const projections = mountMemoryProjections(panel, fetcher);
  panel.append(status, content, nav);
  section.append(panel);
  let generation = 0, accountChanging = false;
  function clear() {
    generation++;
    projections.clear();
    status.textContent = "";
    content.replaceChildren();
    nav.replaceChildren();
  }
  function display(item: MemoryReviewItem, decisionPath: string | null, current: number) {
    const card = el("article");
    const exact = { operationId: item.operationId, artifactId: item.artifactId, revisionId: item.revisionId, contentHash: item.contentHash };
    card.append(el("h3", states[item.state]), el("p", item.statement), el("p", "적용 범위 · " + scopeLabel(item.scope)));
    if (item.state === "confirmed" && item.updatedAt && Number.isFinite(Date.parse(item.updatedAt)))
      card.append(el("p", "갱신일 · " + kstDay(item.updatedAt)));
    if (item.reason) card.append(el("p", "제안 이유 · " + item.reason));
    if (item.expiresAt) card.append(el("p", "확인 기한 · " + kstTime(item.expiresAt)));
    if (item.evidence.length) {
      const refs = el("details");
      refs.append(el("summary", "연결된 근거 " + item.evidence.length + "개"));
      const original = el("section");
      original.setAttribute("aria-label", "근거 원문");
      original.hidden = true;
      let request = 0;
      function closeOriginal() {
        request++;
        original.hidden = true;
        original.replaceChildren();
      }
      refs.addEventListener("toggle", () => { if (!refs.open) closeOriginal(); });
      for (const [index, ref] of item.evidence.entries()) {
        const label = el("p", "자료 " + (index + 1) + " · " + anchorLabel(ref.anchor));
        const openOriginal = button("근거 원문 보기", async () => {
          if (generation !== current || !refs.open || doc.hidden) return;
          closeOriginal();
          const own = request;
          const visible = () => generation === current && own === request && refs.open && panel.open && !doc.hidden;
          const message = el("p", "원문을 확인 중이에요.");
          message.setAttribute("role", "status");
          const close = button("원문 닫기", () => { closeOriginal(); openOriginal.focus(); });
          original.append(message, close);
          original.hidden = false;
          close.focus();
          try {
            const response = await postMemory("/memory/evidence", { ...exact, action: "read-original",
              source: { artifactId: ref.artifactId, revisionId: ref.revisionId } }, fetcher);
            const value = await response.json();
            if (!visible()) return;
            if (!response.ok) {
              message.textContent = [403, 404, 409, 410].includes(response.status)
                ? "이 기억에 연결된 원문을 지금 열 수 없어요." : "원문을 불러오지 못했어요.";
              return;
            }
            const data = value?.original;
            if (data?.artifactId !== ref.artifactId || data.revisionId !== ref.revisionId
              || typeof data.title !== "string" || typeof data.body !== "string") throw new Error("source mismatch");
            const body = el("p", data.body);
            body.style.whiteSpace = "pre-wrap";
            original.replaceChildren(el("h4", data.title || "제목 없는 자료"), body, close);
            close.focus();
          } catch { if (visible()) message.textContent = "원문을 불러오지 못했어요."; }
        });
        label.append(openOriginal);
        refs.append(label);
      }
      refs.append(original);
      const source = el("p");
      source.setAttribute("role", "status");
      const open = button("근거가 된 대화 보기", async () => {
        if (current !== generation) return;
        open.disabled = true;
        source.textContent = "대화를 확인 중이에요.";
        try {
          const response = await postMemory("/memory/evidence", { ...exact, action: "read-evidence" }, fetcher);
          const value = await response.json();
          if (current !== generation) return;
          source.textContent = response.ok && typeof value?.episode?.text === "string" ? value.episode.text
            : response.status === 404 || response.status === 410 ? "이 기억에 연결된 대화를 지금 열 수 없어요."
              : "현재 기억과 접근 권한을 다시 확인해 주세요.";
        } catch { if (current === generation) source.textContent = "대화를 불러오지 못했어요."; }
        finally { open.disabled = false; }
      });
      refs.append(open, source);
      card.append(refs);
    }
    if (!decisionPath) return card;
    const submit = async (body: object, expected: string, label: string, visible = current, typed?: string) => {
      if (generation !== visible) return;
      const own = ++generation;
      status.textContent = "요청을 확인 중이에요.";
      try {
        const response = await postMemory(decisionPath, body, fetcher);
        if (own !== generation) return;
        // DP04.27: an expired session changes nothing on screen. The cards and the typed statement stay and come back to
        // life (generation returns to the one they were drawn in), so the same button sends the same decision again.
        if (isSessionExpired(response)) { generation = visible; status.replaceChildren(expiredBlock(doc)); return; }
        content.replaceChildren();
        nav.replaceChildren();
        const value = await response.json();
        if (own !== generation) return;
        projections.clear();
        if (response.ok && value?.state === expected) return void refresh(null, label);
        if (value?.state === "deletion-pending") {
          status.textContent = "이 기억은 숨겨졌어요. 저장된 사본을 지우는 중이에요.";
          // Reuse the same deletion id/options while the cleanup is pending.
          nav.append(button("삭제 다시 확인", () => { void submit(body, expected, label, own); }));
          return;
        }
        const items = await refresh(null, response.status === 409 ? "기억이 바뀌었어요. 현재 내용을 다시 확인해 주세요." :
          "변경을 확인할 수 없어요. 현재 상태를 확인해 주세요.");
        // DP04.33: an edit refused because the memory moved (another tab or device) keeps what the student typed
        if (typed !== undefined && items && [404, 409, 410].includes(response.status)) keepTyped(item.artifactId, typed, items);
      } catch { if (own === generation) await refresh(null, "응답을 받지 못했어요. 현재 상태를 다시 확인해 주세요."); }
    };
    /** DP04.33: the typed statement of an edit the gateway refused because the memory changed or went elsewhere. It stays
     *  beside the current memory until the student saves it over the current version (an edit from that version, so a
     *  third change is refused again rather than overwritten) or discards it. A memory gone from the list was deleted
     *  elsewhere: the text stays only to be copied. */
    function keepTyped(artifactId: string, typed: string, items: MemoryReviewItem[]) {
      const now = items.find(i => i.artifactId === artifactId && (i.state === "proposed" || i.state === "confirmed"));
      const gone = !items.some(i => i.artifactId === artifactId);
      const box = el("article"), note = el("p", gone
        ? "이 기억은 다른 곳에서 삭제됐어요. 작성한 문구는 아래에 남겨 두었어요 · 필요하면 복사해 두세요."
        : "이 기억이 다른 곳에서 바뀌었어요. 작성한 문구는 아래에 그대로 있어요 · 현재 기억과 비교해 골라 주세요.");
      note.setAttribute("role", "status");
      const area = el("textarea"), label = el("label", "내가 작성한 문구");
      area.value = typed; area.maxLength = 512; label.append(area);
      box.append(note, label);
      const own = generation;
      if (now) box.append(button("내 문구로 현재 기억 바꾸기", () => {
        if (own !== generation) return;
        if (!area.value.trim()) { status.textContent = BLANK_STATEMENT; area.focus(); return; } // U106: never a silent no-op
        const action = now.state === "proposed" ? "edit-and-keep" : "edit-confirmed";
        void submit({ operationId: now.operationId, artifactId: now.artifactId, revisionId: now.revisionId, contentHash: now.contentHash,
          action, statement: area.value }, action, "수정한 문구를 기억에 저장했어요.", own, area.value);
      }));
      box.append(button("내 문구 버리기", () => { box.hidden = true; box.replaceChildren(); }));
      content.prepend(box);
      area.focus();
    }
    if (item.state === "proposed" || item.state === "confirmed") {
      const editor = el("details");
      const input = el("textarea");
      const label = el("label", "저장할 문구");
      input.value = item.statement;
      input.maxLength = 512;
      label.append(input);
      editor.append(el("summary", item.state === "proposed" ? "수정해서 저장" : "저장한 문구 수정"), label, button("수정한 문구 저장", () => {
        const action = item.state === "proposed" ? "edit-and-keep" : "edit-confirmed";
        if (!input.value.trim()) { status.textContent = BLANK_STATEMENT; input.focus(); return; } // U106: never a silent no-op
        void submit({ ...exact, action, statement: input.value }, action, "수정한 문구를 기억에 저장했어요.", current, input.value);
      }));
      card.append(editor);
    }
    if (item.state === "proposed") {
      for (const [action, name, message] of [
        ["keep", "이 문구 저장", "확인한 문구를 기억에 저장했어요."],
        ["not-now", "나중에", "제안을 보류했어요."],
        ["dont-remember", "기억하지 않기", "이 근거의 제안을 거절했어요."],
      ] as const) card.append(button(name, () => { void submit({ ...exact, action }, action, message); }));
    } else {
      const options = el("details"), include = el("input"), label = el("label", "연결된 대화 기록도 삭제");
      include.type = "checkbox";
      label.prepend(include);
      options.append(el("summary", "삭제 범위 선택"), el("p", "별도로 올린 강의 원본은 유지돼요."), label,
        button("선택한 범위 삭제", () => { void submit({ action: "delete", operationId: item.operationId,
          artifactId: item.artifactId, deletionId: crypto.randomUUID(), includeEpisodes: include.checked }, "deleted",
          include.checked ? "기억과 선택한 대화 기록을 삭제했어요." : "기억을 삭제했어요. 대화 기록은 유지돼요."); }));
      card.append(options);
    }
    return card;
  }
  async function refresh(after: string | null = null, message = ""): Promise<MemoryReviewItem[] | null> {
    clear();
    if (accountChanging || !panel.open || doc.hidden) return null;
    const current = generation;
    status.textContent = "기억을 불러오는 중이에요.";
    try {
      const response = await postMemory("/memory/review", after ? { after } : {}, fetcher);
      if (current !== generation) return null;
      if (!response.ok) {
        status.textContent = response.status === 401 ? "학생 계정에 로그인해 주세요." :
          response.status === 403 ? "이 세션에는 기억을 읽을 권한이 없어요." : "기억 서비스를 사용할 수 없어요.";
      } else {
        const page = pageSchema.parse(await response.json());
        if (current !== generation) return null;
        status.textContent = [message, !page.items.length && !page.next ? "이 페이지에 표시할 기억이 없어요." : "",
          page.canManage ? "" : "현재 세션에서는 기억을 읽을 수만 있어요."].filter(Boolean).join(" ");
        for (const item of page.items) content.append(display(item, page.canManage ? page.decisionPath : null, current));
        if (page.next) nav.append(button("다음 기억 보기", () => { void refresh(page.next); }));
        nav.append(button("기억 다시 확인", () => { void refresh(); }));
        return page.canManage ? page.items : null;
      }
    } catch { if (current !== generation) return null; status.textContent = "기억을 불러오지 못했어요."; }
    nav.append(button("기억 다시 확인", () => { void refresh(); }));
    return null;
  }
  panel.addEventListener("toggle", () => { void refresh(); });
  doc.addEventListener("visibilitychange", () => { void refresh(); });
  doc.defaultView?.addEventListener("pagehide", clear);
  doc.defaultView?.addEventListener("pageshow", event => { if (event.persisted) void refresh(); });
  return {
    changing() { accountChanging = true; projections.changing(); clear(); },
    changed() { accountChanging = false; projections.changed(); void refresh(); },
  };
}
