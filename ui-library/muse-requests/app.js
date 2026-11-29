(function () {
  const buttons = document.querySelectorAll("[data-filter]");
  const items = document.querySelectorAll("#task-list li");
  const status = document.getElementById("filter-status");

  function applyFilter(mode) {
    buttons.forEach((btn) => {
      btn.setAttribute("aria-pressed", String(btn.getAttribute("data-filter") === mode));
    });
    let n = 0;
    items.forEach((item) => {
      const ok = mode === "all" || item.dataset.status.split(" ").includes(mode);
      item.hidden = !ok;
      if (ok) n += 1;
    });
    const labels = { all: "과제", pending: "미제출 과제", overdue: "기한이 지난 과제" };
    status.textContent = (labels[mode] || "과제") + " " + n + "건";
  }

  buttons.forEach((btn) => {
    btn.addEventListener("click", () => applyFilter(btn.getAttribute("data-filter")));
  });

  const exportBtn = document.getElementById("export-draft");
  const exportStatus = document.getElementById("export-status");
  if (exportBtn) {
    exportBtn.addEventListener("click", async () => {
      const text = "금융시장론 독서노트 초안 (합성)\\n이 샘플은 제출하지 않습니다.";
      try {
        if (navigator.clipboard && navigator.clipboard.writeText) {
          await navigator.clipboard.writeText(text);
          exportStatus.textContent = "초안을 클립보드에 복사했습니다. 제출은 직접 하세요.";
        } else {
          exportStatus.textContent = "복사 API를 쓸 수 없습니다. 초안 텍스트만 준비했습니다.";
        }
      } catch (err) {
        exportStatus.textContent = "복사가 차단되었습니다. 초안 텍스트만 준비했습니다.";
      }
    });
  }

  const approvedHash = "sha256:c0ffee00…demo";
  let currentHash = approvedHash;
  const hashEl = document.getElementById("draft-hash");
  const dialog = document.getElementById("approve-dialog");
  const dlgHash = document.getElementById("dlg-hash");
  const approveStatus = document.getElementById("approve-status");

  document.getElementById("open-approve")?.addEventListener("click", () => {
    dlgHash.textContent = currentHash;
    dialog.showModal();
  });
  document.getElementById("cancel-approve")?.addEventListener("click", () => dialog.close());
  document.getElementById("mutate-draft")?.addEventListener("click", () => {
    currentHash = "sha256:changed1…demo";
    hashEl.textContent = currentHash;
    approveStatus.textContent = "초안이 바뀌었습니다. 이전 승인은 이 버전에 유효하지 않습니다.";
  });
  document.getElementById("confirm-approve")?.addEventListener("click", () => {
    if (currentHash !== approvedHash) {
      approveStatus.textContent = "거절: 승인한 해시와 지금 초안이 다릅니다. 다시 확인하세요.";
    } else {
      approveStatus.textContent = "게시 승인 (합성). 해시 " + currentHash + " 만 유효합니다.";
    }
    dialog.close();
  });

  const userA = document.getElementById("user-a");
  const userB = document.getElementById("user-b");
  const tenantA = document.getElementById("tenant-a");
  const tenantB = document.getElementById("tenant-b");
  const block = document.getElementById("tenant-block");
  let who = "a";

  function setUser(next) {
    who = next;
    userA.setAttribute("aria-pressed", String(next === "a"));
    userB.setAttribute("aria-pressed", String(next === "b"));
    tenantA.classList.toggle("hidden", next !== "a");
    tenantB.classList.toggle("hidden", next !== "b");
    block.classList.add("hidden");
  }
  userA?.addEventListener("click", () => setUser("a"));
  userB?.addEventListener("click", () => setUser("b"));
  document.getElementById("try-cross")?.addEventListener("click", () => {
    block.classList.remove("hidden");
  });
})();
