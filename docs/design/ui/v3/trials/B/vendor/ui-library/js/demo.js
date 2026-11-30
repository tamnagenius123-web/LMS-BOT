(function () {
  const root = document.documentElement;
  const saved = localStorage.getItem("lms-theme");
  if (saved) root.setAttribute("data-theme", saved);

  document.querySelectorAll("[data-theme-set]").forEach((btn) => {
    btn.addEventListener("click", () => {
      const theme = btn.getAttribute("data-theme-set");
      if (theme === "system") {
        root.removeAttribute("data-theme");
        localStorage.removeItem("lms-theme");
      } else {
        root.setAttribute("data-theme", theme);
        localStorage.setItem("lms-theme", theme);
      }
    });
  });

  // Current section in nav
  const links = [...document.querySelectorAll(".lib-nav a[href^='#']")];
  const sections = links
    .map((a) => document.querySelector(a.getAttribute("href")))
    .filter(Boolean);
  const io = new IntersectionObserver(
    (entries) => {
      entries.forEach((e) => {
        if (!e.isIntersecting) return;
        links.forEach((a) =>
          a.setAttribute("aria-current", a.getAttribute("href") === "#" + e.target.id ? "true" : "false")
        );
      });
    },
    { rootMargin: "-20% 0px -70% 0px" }
  );
  sections.forEach((s) => io.observe(s));

  // Animate progress bars when visible
  document.querySelectorAll(".progress[data-value]").forEach((el) => {
    const v = el.getAttribute("data-value");
    const bar = el.querySelector("span");
    const pio = new IntersectionObserver((ents) => {
      ents.forEach((en) => {
        if (en.isIntersecting) bar.style.width = v + "%";
      });
    });
    pio.observe(el);
  });

  // Subject filter on schedule
  document.querySelectorAll("[data-filter-chip]").forEach((chip) => {
    chip.addEventListener("click", () => {
      const on = chip.getAttribute("aria-pressed") === "true";
      // single-select including All
      chip.parentElement.querySelectorAll("[data-filter-chip]").forEach((c) => c.setAttribute("aria-pressed", "false"));
      chip.setAttribute("aria-pressed", on && chip.dataset.filterChip === "all" ? "true" : "true");
      const filter = chip.dataset.filterChip;
      document.querySelectorAll(".event").forEach((ev) => {
        ev.style.display = filter === "all" || ev.dataset.subject === filter ? "" : "none";
      });
    });
  });

  // Chat send
  const form = document.querySelector("#composer");
  const log = document.querySelector("#chat-log");
  if (form && log) {
    form.addEventListener("submit", (e) => {
      e.preventDefault();
      const ta = form.querySelector("textarea");
      const text = (ta.value || "").trim();
      if (!text) return;
      const row = document.createElement("div");
      row.className = "msg me";
      row.innerHTML = `<div class="avatar" aria-hidden="true">나</div><div class="bubble"></div>`;
      row.querySelector(".bubble").textContent = text;
      log.appendChild(row);
      ta.value = "";
      const wait = document.createElement("div");
      wait.className = "msg";
      wait.innerHTML = `<div class="avatar">봇</div><div class="bubble"><span class="typing" aria-label="작성 중"><i></i><i></i><i></i></span></div>`;
      log.appendChild(wait);
      setTimeout(() => {
        wait.querySelector(".bubble").textContent =
          "확인할게요. 이번 주 물리학 퀴즈는 목요일 10시이고, 진도는 전자기 단원 3까지입니다.";
      }, 700);
    });
  }

  // Hold to confirm
  document.querySelectorAll(".hold-btn").forEach((btn) => {
    let t;
    const start = () => {
      btn.classList.add("holding");
      t = setTimeout(() => {
        btn.classList.remove("holding");
        btn.textContent = "Dropped";
        btn.disabled = true;
      }, 800);
    };
    const cancel = () => {
      btn.classList.remove("holding");
      clearTimeout(t);
    };
    btn.addEventListener("pointerdown", start);
    btn.addEventListener("pointerup", cancel);
    btn.addEventListener("pointerleave", cancel);
  });

  // Simple gantt drag
  document.querySelectorAll(".bar[data-draggable]").forEach((bar) => {
    let startX, startLeft;
    bar.addEventListener("pointerdown", (e) => {
      startX = e.clientX;
      startLeft = parseFloat(bar.style.left) || bar.offsetLeft;
      bar.setPointerCapture(e.pointerId);
      const move = (ev) => {
        const dx = ev.clientX - startX;
        const snapped = Math.max(0, Math.round((startLeft + dx) / 8) * 8);
        bar.style.left = snapped + "px";
      };
      const up = () => {
        bar.removeEventListener("pointermove", move);
        bar.removeEventListener("pointerup", up);
      };
      bar.addEventListener("pointermove", move);
      bar.addEventListener("pointerup", up);
    });
  });

  // Agent tabs for tool map
  document.querySelectorAll("[data-agent-tab]").forEach((tab) => {
    tab.addEventListener("click", () => {
      const name = tab.dataset.agentTab;
      document.querySelectorAll("[data-agent-tab]").forEach((t) => t.setAttribute("aria-selected", t === tab ? "true" : "false"));
      const center = document.querySelector("#map-agent-name");
      const task = document.querySelector("#map-agent-task");
      const data = {
        tutor: { name: "Tutor", task: "Explain Faraday’s law with a short quiz" },
        grader: { name: "Grader", task: "Score the submitted lab reports" },
        librarian: { name: "Librarian", task: "Find papers on induction" },
        coach: { name: "Coach", task: "Plan next week’s study block" },
      }[name];
      if (center && data) {
        center.textContent = data.name;
        task.textContent = data.task;
      }
    });
  });

  // Replay website reveal
  const replay = document.querySelector("[data-replay-reveal]");
  const wrap = document.querySelector(".reveal-wrap");
  if (replay && wrap) {
    replay.addEventListener("click", () => {
      wrap.classList.remove("play");
      void wrap.offsetWidth;
      wrap.classList.add("play");
    });
  }

  // Rule builder token add
  const addToken = document.querySelector("[data-add-token]");
  if (addToken) {
    addToken.addEventListener("click", () => {
      const input = document.querySelector("[data-token-input]");
      const val = (input.value || "").trim();
      if (!val) return;
      const span = document.createElement("span");
      span.className = "token";
      span.textContent = val;
      addToken.parentElement.insertBefore(span, addToken);
      input.value = "";
    });
  }
})();
