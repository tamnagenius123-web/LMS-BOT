import type { DemoReadback } from "../../../packages/contracts/src/demo-readback.js";

function el<K extends keyof HTMLElementTagNameMap>(tag: K, text: string, css = "") {
  const node = document.createElement(tag);
  node.textContent = text;
  node.className = css;
  return node;
}
function state(value: string): string {
  const names: Record<string, string> = {
    collected: "수집 완료", partial: "부분 수집", failed: "수집 실패", "awaiting-auth": "재인증 대기",
    complete: "전사 완료", proposed: "확인 대기", confirmed: "확정", cancelled: "취소", published: "게시됨",
    source_unavailable: "원본 응답을 받지 못했습니다.", invalid_output: "응답에서 과목 자료를 확인하지 못했습니다.",
  };
  return names[value] ?? value;
}
function clock(seconds: number) {
  const milliseconds = Math.round(seconds * 1000);
  const whole = Math.floor(milliseconds / 1000);
  const fraction = String(milliseconds % 1000).padStart(3,"0").replace(/0+$/,"");
  return Math.floor(whole / 60) + ":" + String(whole % 60).padStart(2,"0") + (fraction ? "." + fraction : "");
}
function paper(title: string) {
  const section = el("section","","trace-section"), header = el("div","","panel-head");
  header.append(el("h3",title)); section.append(header);
  return section;
}
function inventory(d: DemoReadback) {
  const section = paper("과목별 수집 결과");
  const weekdays = {mon:"월요일",tue:"화요일",wed:"수요일",thu:"목요일",fri:"금요일",sat:"토요일",sun:"일요일"};
  const total = d.collection.courses.length;
  const collected = d.collection.courses.filter(c=>c.status === "collected").length;
  section.append(el("p",state(d.collection.status) + " · 전체 " + total + "과목 중 " + collected + "과목 완료","trace-summary"));
  section.append(el("p","합성 계정 보관 " + (d.access.credentialStored ? "확인" : "미확인") + " · 세션 유효성 " + (d.access.sessionValid ? "확인" : "미확인"),"subtle"));
  for (const course of d.collection.courses) {
    const row = el("article","","lms-rb-row"), top = el("div","","lms-rb-top");
    top.append(el("strong",course.title),el("span",state(course.status),course.status === "collected" ? "source-type" : "needs-review"));
    row.append(top,el("p",course.code + (course.fault ? " · " + state(course.fault) : ""),"subtle"));
    for (const meeting of course.meetings) {
      const period = /^\d+(?:\s*[-–~]\s*\d+)?$/.test(meeting.periodText) ? meeting.periodText + "교시" : meeting.periodText;
      row.append(el("p",[weekdays[meeting.dayOfWeek],period,meeting.room].filter(Boolean).join(" · "),"trace-meeting"));
    }
    section.append(row);
  }
  const notice = el("details","","trace-detail");
  notice.append(el("summary","수집된 공지 원문"),el("h4",d.notice.title),el("p",d.notice.body,"unit-text"));
  section.append(notice); return section;
}
function transcript(d: DemoReadback) {
  const section = paper("재생 위치별 전사");
  section.append(el("p",state(d.transcript.status) + " · " + d.transcript.segments.length + "개 구간","trace-summary"),
    el("p","시연용 음성 인식 응답을 합친 결과입니다. 시간은 강의 시작부터 계산합니다.","subtle"));
  for (const seg of d.transcript.segments) {
    const row = el("article","","lms-rb-unit");
    row.append(el("strong",clock(seg.startSeconds) + " – " + clock(seg.endSeconds),"lms-rb-date"),el("p",seg.text,"unit-text"));
    section.append(row);
  }
  return section;
}
function schedule(d: DemoReadback) {
  const section = paper("공지에서 확인한 일정");
  const when = [d.event.date,d.event.time].filter(Boolean).join(" ") || "날짜 미정";
  section.append(el("p",state(d.event.status),"trace-summary"),el("strong",when,"lms-rb-date"));
  const quote = el("blockquote",d.event.quote,"trace-quote");
  const original = el("details","","trace-detail");
  original.append(el("summary","공지 원문에서 확인"),el("h4",d.notice.title));
  const pos = d.notice.body.indexOf(d.event.quote);
  const text = el("p","","unit-text");
  if (d.event.quote && pos >= 0) text.append(d.notice.body.slice(0,pos),el("mark",d.event.quote),d.notice.body.slice(pos+d.event.quote.length));
  else text.textContent = d.notice.body;
  original.append(text); section.append(quote,original); return section;
}
function study(d: DemoReadback) {
  const section = paper(d.study.title);
  section.append(el("p","승인 후 " + state(d.study.status) + " · 시연에서 기록된 진도 " + d.progress.readUnitIds.length + " / " + d.progress.totalUnits + " 문단","trace-summary"));
  const read = new Set(d.progress.readUnitIds);
  const kinds: Record<string,string> = {quote:"직접 인용","professor-interpretation":"교수 설명","generated-interpretation":"생성 해설",body:"본문"};
  for (const unit of d.study.units) {
    const row = el("article","","lms-rb-unit"), top = el("div","","lms-rb-top");
    top.append(el("h4",unit.title),el("span",read.has(unit.id) ? "읽음" : "미확인","subtle")); row.append(top);
    for (const block of unit.blocks) {
      row.append(el("span",kinds[block.kind] ?? block.kind,"subtle"),el("p",block.text,"unit-text"));
    }
    section.append(row);
  }
  return section;
}
/** Renders the build-time readback; `data` comes from the core model (falls back to the #demo-readback slot). */
export function renderDemo(root: HTMLElement, data?: DemoReadback | null) {
  root.classList.add("lms-readback");
  const intro = el("header","","section-intro");
  root.append(intro);
  let d: DemoReadback | null = data ?? null;
  if (data === undefined) {
    const raw = document.querySelector("#demo-readback")?.textContent;
    try { d = JSON.parse(raw || "null") as DemoReadback | null; } catch { /* Missing readback has its own empty state. */ }
  }
  if (d?.schemaVersion !== 1 || (d.source !== "u61-synthetic" && d.source !== "live")) {
    intro.append(el("h2","수집 시연","section-title"));
    root.append(el("p","이 빌드에 시연 기록이 포함되지 않았습니다.","empty")); return;
  }
  const live = d.source === "live";
  intro.append(
    el("span", live ? "실시간" : "오프라인 데모 · U61", "source-type"),
    el("h2","수집 시연","section-title"),
    el("p", live
      ? "게이트웨이에서 읽은 수집·전사·게시 결과입니다."
      : "오프라인 데모입니다. 실시간 수집 결과가 아닙니다.","subtle"));
  const result = d;
  const controls = el("div","","trace-nav"); controls.setAttribute("role","group"); controls.setAttribute("aria-label","수집 시연 단계");
  const detail = el("div","","trace-body"); detail.id = "trace-page";
  const parts = [["과목 수집",inventory],["강의 전사",transcript],["공지 일정",schedule],["복습본",study]] as const;
  for (const [i,[label,make]] of parts.entries()) {
    const tab = el("button",label,"secondary");
    tab.type = "button"; tab.setAttribute("aria-controls",detail.id);
    tab.setAttribute("aria-pressed",String(i === 0));
    tab.addEventListener("click",()=>{
      for (const control of controls.querySelectorAll("button")) control.setAttribute("aria-pressed",String(control===tab));
      detail.replaceChildren(make(result));
    });
    controls.append(tab);
  }
  detail.append(inventory(result)); root.append(controls,detail);
}
