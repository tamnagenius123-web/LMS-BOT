import css from "./style.css";
import type { AppContext, Block, BoardItemView, InboxItemView, OptionUI, Source, Target, ViewId } from "../../core/types.js";

const views: [ViewId, string, string][] = [["today","오늘","✳"],["board","보드","▦"],["notes","노트","▤"],["calendar","캘린더","▣"],["courses","과목","◈"]];
const esc = (v: unknown) => String(v ?? "").replace(/[&<>"']/g, c => ({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[c]!));
const button = (label: string, act: string, value = "", extra = "") => `<button type="button" data-act="${act}" data-value="${esc(value)}" ${extra}>${esc(label)}</button>`;
const source = (s: Source | undefined) => s ? `<div class="d-source">원문 · ${esc(s.label)} ${button("본문 확인","source",s.id)}</div>` : "";
const id = () => crypto.randomUUID();

let cleanup: (() => void) | null = null;
export const optionD: OptionUI = {
  id: "d", name: "놀이터", css,
  mount(root: HTMLElement, ctx: AppContext) {
    let courseFilter: string | null = null, fleet = false, settings = false, plan = false;
    let selected: string | null = null, dragged: string | null = null;
    let boardUndo: ReturnType<AppContext["actions"]["board"]["apply"]>[] = [];
    const controller = new AbortController(), { signal } = controller;
    const a = ctx.actions, m = () => ctx.model;
    const course = (cid: string) => m().courses.find(c => c.id === cid);
    const swatch = (cid: string) => course(cid)?.swatch ?? "lilac";
    const target = (t: Target) => {
      if (t.kind === "view") ctx.go(t.view,t.sub);
      else if (t.kind === "handoff") { settings = true; paint(); }
      else ctx.ui.announce(t.label + " · 데모에서는 외부 제출하지 않아요.");
    };
    const inbox = (it: InboxItemView) => `<article class="d-item">
      <span class="d-tag d-${swatch(it.courseId)}">${esc(it.kind)}</span><div><small>${esc(course(it.courseId)?.name)} · ${esc(it.time)} ${it.stale ? "· 이전 수집" : ""}</small>
      <h3>${esc(it.title)}</h3><p>${esc(it.summary)}</p><blockquote>${esc(it.source.highlight ? it.source.body.slice(it.source.highlight.start,it.source.highlight.end) : it.source.body.split("\n")[0])}</blockquote>
      ${source(it.source)}<small>${esc(it.why)}</small></div>
      <div class="d-actions">${button("보드에","inbox-board",it.id)}${button("노트에","inbox-note",it.id)}${it.action ? button(it.action.label,"inbox-target",it.id) : ""}${button("봤어요","seen",it.id)}</div></article>`;
    const proposals = (kind: "board" | "notes", noteId?: string) => m().proposals.filter(p=>p.pending && p.steps.some(s=>s.target===kind && (!noteId || ("noteId" in s.op && s.op.noteId===noteId)))).map(p=>`<section class="d-proposal"><strong>◉ 에이전트 제안 · ${esc(p.title)}</strong><p>${esc(p.summary)}</p>${p.steps.filter(s=>s.status==="pending").map(s=>`<div class="d-step"><span>${esc(s.label)} · ${esc(s.reason)}</span>${s.sourceId ? button("원문","source",s.sourceId) : ""}${button("수락","accept-step",p.id+"|"+s.id)}${button("거절","reject-step",p.id+"|"+s.id)}</div>`).join("")}<div class="d-actions">${button("모두 수락","accept",p.id)}${button("거절","reject",p.id)}</div></section>`).join("");
    const today = () => {
      const v=m(), n=v.needs[0];
      return `<header class="d-heading"><div><small>${esc(v.clock.dateLabel)} · ${esc(v.clock.weekLabel)} · ${esc(v.demoLabel)}</small><h1>오늘의 드롭<span class="d-eye">◉</span></h1><p>${esc(v.run.summary)}</p></div>${button("에이전트 방","fleet")}</header>
      <div class="d-metrics"><div class="d-lilac"><b>${v.inboxTotal}</b><span>새로 모은 소식</span></div><div class="d-mint"><b>${esc(v.run.ratio)}</b><span>${esc(v.run.verdict)}</span></div><div class="d-peach"><b>${esc(v.deadlines[0]?.dday ?? "—")}</b><span>가까운 마감</span></div></div>
      ${n ? `<section class="d-need"><div><small>지금 필요해요 · ${esc(n.chip)}</small><h2>${esc(n.title)}</h2><p>${esc(n.consequence)} ${esc(n.wait)}</p></div>${button(n.primary,"need",n.id)}</section>` : ""}
      <div class="d-strip">${v.courses.map(c=>`<button data-act="filter" data-value="${esc(c.id)}" class="d-${c.swatch}" aria-pressed="${courseFilter===c.id}"><b>${esc(c.name)}</b><small>${esc(c.statusWord)} · ${esc(c.newCount ?? "모름")}</small></button>`).join("")}</div>
      ${fleet ? `<section class="d-card d-fleet"><h2>에이전트 방</h2>${v.courses.map(c=>`<div><b>${esc(c.name)}</b> · ${esc(c.statusWord)} <span>${c.stages.map(s=>esc(s)).join(" / ")}</span></div>`).join("")}${v.fleet.subWorkers.map(w=>`<p>${esc(w.name)} · ${esc(w.word)} · ${esc(w.detail)}</p>`).join("")}</section>` : ""}
      <div class="d-cols"><section><div class="d-row"><h2>변경된 소식</h2>${courseFilter ? button("전체 보기","filter") : ""}</div>${v.loading ? "<p>수집 중…</p>" : v.inbox.filter(i=>!courseFilter || i.courseId===courseFilter).map(inbox).join("") || "<p>표시할 소식이 없어요.</p>"}</section>
      <aside class="d-card"><h2>내 할 일</h2>${v.todos.map(t=>`<label class="d-todo"><input type="checkbox" data-todo="${esc(t.id)}" ${t.done?"checked":""}> ${esc(t.text)}</label>`).join("")}<h2>오늘 일정</h2>${v.classes.map(c=>`<p class="${c.state==="cancelled"?"d-cancel":""}">${esc(c.title)} · ${esc(c.note)} ${c.sourceId ? button("원문","source",c.sourceId):""}</p>`).join("")}<h2>마감</h2>${v.deadlines.map(d=>`<p>${esc(d.dday)} · ${esc(d.title)} ${esc(d.when)} ${d.stale?"· 이전 수집":""}</p>`).join("")}</aside></div>`;
    };
    const boardItem = (it: BoardItemView) => {
      const title = it.type==="card" || it.type==="note" ? it.title : it.text;
      const content = it.type==="card" ? it.body : it.type==="note" ? it.lines.join(" · ") : "";
      return `<article class="d-board-item ${it.type==="sticky" ? "d-sticky d-"+it.color : ""} ${it.pending?"d-ghost":""} ${it.by==="agent"?"d-agent":""}" draggable="${!it.pending}" data-drag="${esc(it.id)}" style="left:${Math.max(0,it.x)}px;top:${Math.max(0,it.y)}px"><small>${it.pending?"제안 · ":""}${it.by==="agent"?"에이전트":"나"}</small><h3>${esc(title)}</h3><p>${esc(content)}</p>${it.type==="card" && it.sourceId ? button("원문","source",it.sourceId):""}${it.type==="note"?button("노트 열기","note",it.noteId):""}${!it.pending ? button("편집","edit-item",it.id)+button("삭제","remove-item",it.id):""}</article>`;
    };
    const board = () => {
      const v=m(), b=v.board, W=Math.max(1000,...b.frames.map(f=>f.x+f.w+40),...b.items.map(i=>i.x+220)), H=Math.max(740,...b.frames.map(f=>f.y+f.h+40),...b.items.map(i=>i.y+190));
      const centers = new Map(b.items.map(i=>[i.id,[i.x+100,i.y+55]]));
      return `<header class="d-heading"><div><small>작업 공간 · 보드</small><h1>${esc(b.title)}</h1><p>${esc(b.subtitle)}</p></div><div class="d-actions">${button("+ 스티키","sticky")}${button("+ 텍스트","text")}${button("+ 프레임","frame")}${button("정리 맡기","tidy")}${button("퀴즈","quiz")}${button("되돌리기","board-undo")}</div></header>
      ${proposals("board")}
      <div class="d-board-layout"><aside class="d-card"><h2>수집함</h2>${b.tray.map(t=>`<article class="d-tray d-${swatch(t.item.courseId)}" draggable="true" data-tray="${esc(t.item.id)}"><b>${esc(t.item.title)}</b><p>${esc(t.item.kind)} · ${esc(t.item.source.chip)}</p>${button(t.placed?"올려둠":"보드에","tray",t.item.id,t.placed?"disabled":"")}</article>`).join("")}</aside>
      <div class="d-canvas-scroll"><div class="d-canvas" style="width:${W}px;height:${H}px">${b.frames.map(f=>`<section class="d-frame ${f.pending?"d-ghost":""}" style="left:${f.x}px;top:${f.y}px;width:${f.w}px;height:${f.h}px"><h2>${esc(f.title)}</h2><small>${esc(f.sub)}</small></section>`).join("")}
      <svg class="d-arrows" width="${W}" height="${H}" aria-hidden="true">${b.arrows.map(ar=>{const f=centers.get(ar.from),t=centers.get(ar.to);return f&&t?`<line x1="${f[0]}" y1="${f[1]}" x2="${t[0]}" y2="${t[1]}" stroke="currentColor" stroke-width="2" ${ar.pending?'stroke-dasharray="5 5"':""}/><text x="${(f[0]!+t[0]!)/2}" y="${(f[1]!+t[1]!)/2-8}" fill="currentColor">${esc(ar.label)}</text>`:""}).join("")}</svg>${b.items.map(boardItem).join("")}</div></div></div>`;
    };
    const notes = () => {
      const v=m(), n=v.notes.pages[ctx.route.sub ?? ""] ?? v.notes.pages[v.notes.defaultId];
      if(!n) return "<h1>노트</h1><p>노트가 없어요.</p>";
      const study=n.id===v.study.noteId;
      return `<header class="d-heading"><div><small>내 노트 · ${esc(n.course.name)}</small><h1>${esc(n.title)}</h1><p>버전 ${n.version} · ${esc(n.savedAt)}</p></div><div class="d-actions">${button("제목 변경","rename",n.id)}${button("+ 블록","add-block",n.id)}${button("요약 맡기","summary",n.id)}${button("퀴즈","note-quiz",n.id)}</div></header>
      <div class="d-notes-layout"><aside class="d-card"><h2>노트함</h2>${v.notes.tree.map(t=>`<h3>${esc(t.course.name)}</h3>${t.notes.map(x=>button(x.title,"note",x.id,x.id===n.id?'aria-current="page"':"")).join("")}`).join("")}</aside><section class="d-paper">
      ${n.blocks.map(b=>`<article class="d-block ${b.pending?"d-ghost":""}"><small>${esc(b.type)} · ${esc(b.provenance)}</small>${b.type==="todo"?`<label><input type="checkbox" data-block="${esc(b.id)}" ${b.checked?"checked":""}> ${esc(b.text)}</label>`:`<p>${esc(b.text)}</p>`}${(b.sourceIds??[]).map(s=>source(v.sources[s])).join("")}${!b.pending ? button("편집","edit-block",b.id)+button("삭제","remove-block",b.id):""}</article>`).join("")}
      ${proposals("notes",n.id)}
      ${study?`<section class="d-study"><h2>복습 · ${v.study.percent}%</h2>${v.study.units.map((u,i)=>`<article><h3>${esc(u.title)}</h3><p>${esc(u.body)}</p><p>${esc(u.question)}</p>${source(u.quote?v.sources[u.quote.sourceId]:undefined)}${button(v.study.read.includes(i)?"읽음 취소":"읽었어요","read",String(i))}</article>`).join("")}${v.study.questions.map((q,i)=>`<p>${esc(q.q)} · ${button(v.study.checked.includes(i)?"접기":"답 확인","check",String(i))} ${v.study.checked.includes(i)?esc(q.a):""}</p>`).join("")}${button(v.study.confirmed?"저장됨":"확인하고 저장","study-confirm",v.study.draftHash,v.study.confirmed?"disabled":"")}</section>`:""}</section></div>`;
    };
    const calendar = () => {const v=m(); return `<header class="d-heading"><div><small>일정 · ${esc(v.week.label)}</small><h1>캘린더</h1></div>${button(plan?"주간 일정":"계획 보기","plan")}</header>${plan?`<section class="d-card"><h2>계획 · ${esc(v.plan.range)}</h2>${v.plan.rows.map(r=>r.kind==="group"?`<h3>${esc(r.label)}</h3>`:r.kind==="milestone"?`<p>◆ ${esc(r.name)} · ${esc(r.lock)}</p>`:`<div class="d-step"><b>${esc(r.name)}</b><span>${esc(v.plan.days[r.start])} · ${r.progress}%</span>${button("←","plan-move",r.id+"|"+(r.start-1))}${button("→","plan-move",r.id+"|"+(r.start+1))}</div>`).join("")}${button("에이전트 계획 수락","plan-accept")}</section>`:`<div class="d-week">${v.week.days.map((d,i)=>`<section class="d-card"><h3>${esc(d.dow)} ${d.date}${d.today?" · 오늘":""}</h3>${v.week.allDay.filter(e=>e.day===i).map(e=>`<p class="d-${swatch(e.courseId)}">${esc(e.text)} ${e.sourceId?button("원문","source",e.sourceId):""}</p>`).join("")}${v.week.events.filter(e=>e.day===i).map(e=>`<p class="d-${swatch(e.courseId)} ${e.state==="cancelled"?"d-cancel":""}">${esc(e.title)} · ${esc(e.state)} ${e.sourceId?button("원문","source",e.sourceId):""}</p>`).join("")}</section>`).join("")}</div><section class="d-card"><h2>확인할 날짜</h2>${v.candidates.map(c=>`<article><h3>${esc(c.title)}</h3><p>${esc(c.why)}</p>${source(v.sources[c.sourceId])}${c.confirmed?`확정 · ${esc(c.confirmed.label)} ${button("취소","unconfirm",c.id)}`:c.options.map((o,i)=>button(o.label,"candidate",c.id+"|"+i)).join("")}</article>`).join("")}</section>`}`;};
    const courses = () => {const v=m(); return `<header class="d-heading"><div><small>수집 상태 · ${esc(v.demoLabel)}</small><h1>과목과 자료</h1></div>${button("자료 추가","material-add")}</header><div class="d-course-grid">${v.courses.map(c=>`<section class="d-card d-${c.swatch}"><h2>${esc(c.name)}</h2><p>${esc(c.statusWord)} · ${esc(c.caption)}</p><p>${esc(c.schedule)} · ${esc(c.room)}</p>${c.status==="failed"?button("다시 수집","retry",c.id):""}${c.status==="awaiting-auth"?button("로그인 이어받기","settings"):""}${v.notes.tree.find(t=>t.course.id===c.id)?.notes.map(n=>button(n.title,"note",n.id)).join("") ?? ""}</section>`).join("")}</div><section class="d-card"><h2>내 자료함</h2>${v.materials.map(r=>`<p>${esc(r.material.title)} ${button("자료 보기","material",r.id)}</p>`).join("") || "<p>아직 추가한 자료가 없어요.</p>"}${button("자료함 열기","material","")}</section><section class="d-card"><h2>강의 근거</h2>${v.segments.map(s=>`<p>▶ ${esc(s.timecode)} · ${esc(s.title)} ${button("원문","source",s.sourceId)}</p>`).join("")}</section><section class="d-card" id="d-readback"></section>`;};
    const panel = () => {const v=m();return `<aside class="d-settings d-card" aria-label="설정 및 에이전트"><div class="d-row"><h2>설정 · 에이전트</h2>${button("닫기","settings")}</div><p>${esc(v.demoLabel)} · ${esc(v.run.verdict)}</p><h3>로그인 이어받기 (합성)</h3><p>${esc(v.run.handoff.consequence)}</p>${v.run.handoff.steps.map(s=>`<p>${esc(s.label)} · ${esc(s.state)}</p>`).join("")}${v.run.handoff.phase==="waiting"?button("로그인 끝났어요","confirm-login"):""}<p>연결 키 · 값 표시하지 않음</p><h3>사용량</h3><p>${esc(v.usage.spent)} / ${esc(v.usage.limit)}</p>${v.tools.map(t=>`<p>${esc(t.name)} · ${t.allowed?"허용":"미허용"} · ${esc(t.detail)}</p>`).join("")}<div class="d-actions">${button("테마 전환","theme")}${button("모션 줄이기 / 복원","motion")}</div><h3>활동</h3>${v.activity.map(x=>`<p>${esc(x.time)} · ${esc(x.text)} ${x.undone?"· 되돌림":""}</p>`).join("")}</aside>`;};
    function paint() {
      const v=m(), before=root.querySelector(".d-canvas-scroll"), xy=before?[before.scrollLeft,before.scrollTop]:null;
      const render={today,board,notes,calendar,courses}[ctx.route.view];
      root.innerHTML=`<div class="d-app"><nav class="d-nav"><div class="d-brand">◉ <b>놀이터</b></div>${views.map(([key,label,icon])=>button(icon+"  "+label,"go",key,ctx.route.view===key?'aria-current="page"':"")).join("")}<div class="d-spacer"></div>${button("설정","settings")}${button("+ 자료","material-add")}</nav><main class="d-main"><div class="d-top"><span>${esc(v.demoLabel)} · ${esc(v.clock.stamp)}</span><button data-act="settings" aria-label="에이전트 설정" class="d-orb">◉</button></div>${render()}</main>${settings?panel():""}</div>`;
      if(xy){const el=root.querySelector(".d-canvas-scroll"); if(el){el.scrollLeft=xy[0]!;el.scrollTop=xy[1]!;}}
      const readback=root.querySelector<HTMLElement>("#d-readback"); if(readback)ctx.ui.renderReadback(readback);
    }
    const applyBoard=(op: Parameters<typeof a.board.apply>[0])=>{const inv=a.board.apply(op);if(inv)boardUndo.push(inv);};
    const activeNote=()=>m().notes.pages[ctx.route.sub??""]??m().notes.pages[m().notes.defaultId];
    root.addEventListener("click",e=>{
      const t=(e.target as Element).closest<HTMLButtonElement>("button[data-act]");if(!t)return;
      const k=t.dataset.act, val=t.dataset.value??"", [x,y]=val.split("|"), v=m();
      switch(k){
        case "go":ctx.go(val as ViewId);break;
        case "filter":courseFilter=courseFilter===val?null:val||null;paint();break;
        case "fleet":fleet=!fleet;paint();break;
        case "settings":settings=!settings;paint();break;
        case "theme":a.prefs.setTheme(ctx.ui.theme()==="dark"?"light":"dark");break;
        case "motion":a.prefs.setMotion(ctx.ui.reducedMotion()?"system":"reduced");break;
        case "need":{const n=v.needs.find(n=>n.id===val);if(n)target(n.target);break;}
        case "inbox-target":{const n=v.inbox.find(n=>n.id===val);if(n?.action)target(n.action.target);break;}
        case "source":a.openSource({sourceId:val});break;
        case "inbox-board":case "tray":a.inbox.sendToBoard(val);ctx.go("board");break;
        case "inbox-note":{const n=a.inbox.sendToNote(val);if(n)ctx.go("notes",n);break;}
        case "seen":a.inbox.markSeen(val);break;
        case "confirm-login":a.run.confirmLogin();break;
        case "retry":a.run.retry(val);break;
        case "note":ctx.go("notes",val);break;
        case "material-add":a.materials.openAdd();break;
        case "material":a.materials.open(val);break;
        case "sticky":case "text":{const text=prompt("내용");if(text?.trim())applyBoard({op:"add-item",item:k==="sticky"?{id:id(),type:"sticky",x:60,y:70,color:"lemon",rot:0,text,by:"student"}:{id:id(),type:"text",x:60,y:70,text,by:"student"}});break;}
        case "frame":{const title=prompt("프레임 제목");if(title?.trim())applyBoard({op:"add-frame",frame:{id:id(),title,sub:"",x:60,y:60,w:420,h:260,slots:[],by:"student"}});break;}
        case "edit-item":{const it=v.board.items.find(i=>i.id===val);if(!it)break;const text=prompt("편집",it.type==="card"||it.type==="note"?it.title:it.text);if(text!==null)applyBoard(it.type==="card"||it.type==="note"?{op:"update-item",id:val,title:text}:{op:"update-item",id:val,text});break;}
        case "remove-item":applyBoard({op:"remove",ids:[val]});break;
        case "board-undo":{const inv=boardUndo.pop();if(inv)a.board.apply(inv);else if(v.undo)a.agent.undo(v.undo.turn);break;}
        case "tidy":a.agent.propose({kind:"board-arrange"});break;
        case "quiz":a.agent.propose({kind:"board-quiz"});break;
        case "accept":a.agent.accept(val);break;
        case "reject":a.agent.reject(val);break;
        case "accept-step":if(x&&y)a.agent.accept(x,y);break;
        case "reject-step":if(x&&y)a.agent.reject(x,y);break;
        case "rename":{const n=activeNote();const title=prompt("노트 제목",n?.title);if(n&&title?.trim())a.notes.apply({op:"rename",noteId:n.id,title});break;}
        case "add-block":{const n=activeNote();const text=prompt("블록 내용");if(n&&text?.trim()) {const block:Block={id:id(),type:"p",text,by:"student",provenance:"user-authored"};a.notes.apply({op:"insert",noteId:n.id,afterId:n.blocks.at(-1)?.id??null,block});}break;}
        case "edit-block":{const n=activeNote(),b=n?.blocks.find(b=>b.id===val);if(n&&b){const text=prompt("블록 편집",b.text);if(text!==null)a.notes.apply({op:"update",noteId:n.id,blockId:b.id,patch:{text}});}break;}
        case "remove-block":{const n=activeNote();if(n)a.notes.apply({op:"remove",noteId:n.id,blockId:val});break;}
        case "summary":case "note-quiz":a.agent.propose({kind:k==="summary"?"note-summary":"note-quiz",noteId:val});break;
        case "read":a.study.toggleRead(Number(val));break;
        case "check":a.study.toggleCheck(Number(val));break;
        case "study-confirm":a.study.confirm(val);break;
        case "candidate":{const c=v.candidates.find(c=>c.id===x), o=c?.options[Number(y)];if(c&&o)a.calendar.confirm(c.id,o.day,o.label);break;}
        case "unconfirm":a.calendar.unconfirm(val);break;
        case "plan":plan=!plan;paint();break;
        case "plan-move":if(x&&y&&Number(y)>=0&&Number(y)<v.plan.days.length)a.plan.move(x,Number(y));break;
        case "plan-accept":a.plan.acceptAgent();break;
      }
    },{signal});
    root.addEventListener("change",e=>{const t=e.target as HTMLInputElement;if(t.dataset.todo)a.todos.setDone(t.dataset.todo,t.checked);if(t.dataset.block){const n=activeNote();if(n)a.notes.apply({op:"update",noteId:n.id,blockId:t.dataset.block,patch:{checked:t.checked}});}},{signal});
    root.addEventListener("dragstart",e=>{const el=(e.target as Element).closest<HTMLElement>("[data-drag],[data-tray]");if(!el)return;dragged=el.dataset.drag??null;selected=el.dataset.tray??null;e.dataTransfer?.setData("text/plain","d-board");},{signal});
    root.addEventListener("dragover",e=>{if((e.target as Element).closest(".d-canvas"))e.preventDefault();},{signal});
    root.addEventListener("drop",e=>{const el=(e.target as Element).closest(".d-canvas");if(!el)return;e.preventDefault();const r=el.getBoundingClientRect();const item=dragged??(selected?a.inbox.sendToBoard(selected):null);if(item)applyBoard({op:"move",id:item,x:Math.max(0,e.clientX-r.left-70),y:Math.max(0,e.clientY-r.top-25)});dragged=selected=null;},{signal});
    const offModel=ctx.subscribe(paint),offRoute=ctx.onRoute(paint);
    paint();cleanup=()=>{offModel();offRoute();controller.abort();root.replaceChildren();};
  },
  unmount(){cleanup?.();cleanup=null;},
};
