// Design-review harness: renders every state variant of a screen from one file.
// <body data-states="ready:정상 loading:로딩 …"> lists the variants; elements carry
// data-when="ready auth" and are shown only in those states. ?state=… and ?theme=dark
// select a variant directly (used for screenshots). Not product logic.
(function () {
  const body = document.body;
  const params = new URLSearchParams(location.search);
  const states = (body.dataset.states || "ready:정상").split(" ").map((p) => p.split(":"));
  const theme = params.get("theme");
  if (theme) document.documentElement.dataset.theme = theme;

  let pending; // timer of an in-flight demo transition (data-then)
  function apply(state) {
    clearTimeout(pending);
    body.dataset.state = state;
    document.querySelectorAll("[data-when]").forEach((el) => {
      el.hidden = !el.dataset.when.split(" ").includes(state);
    });
    document.querySelectorAll(".review button").forEach((b) => b.setAttribute("aria-pressed", String(b.value === state)));
    const url = new URL(location.href);
    url.searchParams.set("state", state);
    history.replaceState(null, "", url);
  }

  const bar = document.createElement("div");
  bar.className = "review";
  bar.setAttribute("role", "group");
  bar.setAttribute("aria-label", "디자인 검토용 상태 전환 (제품 UI 아님)");
  bar.append("상태");
  for (const [value, label] of states) {
    const b = document.createElement("button");
    b.type = "button"; b.value = value; b.textContent = label || value;
    b.addEventListener("click", () => apply(value));
    bar.append(b);
  }
  if (params.get("review") !== "off" && states.length > 1) body.append(bar);

  document.querySelectorAll(".feed").forEach((f) => [...f.children].forEach((c, i) => c.style.setProperty("--i", i)));

  // Hold-to-confirm (ui-library/js/demo.js pattern): irreversible actions need a 0.9s hold.
  document.querySelectorAll(".hold").forEach((btn) => {
    let timer;
    const label = btn.querySelector(".hold-label");
    const start = () => { btn.classList.add("holding"); timer = setTimeout(() => { btn.classList.remove("holding"); label.textContent = btn.dataset.done || "완료"; }, 900); };
    const stop = () => { clearTimeout(timer); btn.classList.remove("holding"); };
    btn.addEventListener("pointerdown", start);
    ["pointerup", "pointerleave", "pointercancel"].forEach((e) => btn.addEventListener(e, stop));
    btn.addEventListener("keydown", (e) => { if ((e.key === " " || e.key === "Enter") && !e.repeat) start(); });
    btn.addEventListener("keyup", stop);
  });

  // Demo path: <button data-go="verifying" data-then="resumed"> moves to the next state variant, so the
  // flow in docs/design/ui/FLOW.md is clickable without the review bar. A form with data-go advances on a
  // valid submit and is reset first, so nothing typed is kept. Mock only: no request, no storage.
  const known = (s) => states.some(([v]) => v === s);
  document.querySelectorAll("[data-go]").forEach((el) => {
    const form = el.tagName === "FORM";
    el.addEventListener(form ? "submit" : "click", (e) => {
      if (form) { e.preventDefault(); el.reset(); }
      const { go, then } = el.dataset;
      if (!known(go)) return;
      apply(go);
      if (known(then)) pending = setTimeout(() => apply(then), 1600);
    });
  });

  apply(states.some(([v]) => v === params.get("state")) ? params.get("state") : states[0][0]);
})();
