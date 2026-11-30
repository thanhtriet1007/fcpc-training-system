const loginView = document.getElementById("loginView");
const syncView = document.getElementById("syncView");
const logoutBtn = document.getElementById("logoutBtn");
const loginForm = document.getElementById("loginForm");
const loginBtn = document.getElementById("loginBtn");
const syncNowBtn = document.getElementById("syncNowBtn");
const autoSyncToggle = document.getElementById("autoSyncToggle");
const userLabel = document.getElementById("userLabel");
const lastSyncLabel = document.getElementById("lastSyncLabel");
const statusBox = document.getElementById("statusBox");
const apiBaseInput = document.getElementById("apiBaseInput");
const identInput = document.getElementById("identInput");
const passInput = document.getElementById("passInput");

function showStatus(msg, isError = false) {
  statusBox.textContent = msg;
  statusBox.className = `status ${isError ? "err" : "ok"}`;
}

function clearStatus() {
  statusBox.className = "status";
  statusBox.textContent = "";
}

async function render() {
  const stored = await chrome.storage.local.get([
    "fcpc_jwt",
    "fcpc_username",
    "api_base",
    "auto_sync",
    "last_sync_at",
  ]);
  if (stored.api_base) apiBaseInput.value = stored.api_base;
  autoSyncToggle.checked = stored.auto_sync !== false;

  if (stored.fcpc_jwt) {
    loginView.classList.add("hidden");
    syncView.classList.remove("hidden");
    logoutBtn.classList.remove("hidden");
    userLabel.textContent = `@${stored.fcpc_username || "user"}`;
    lastSyncLabel.textContent = stored.last_sync_at
      ? new Date(stored.last_sync_at).toLocaleTimeString("vi-VN")
      : "Chưa sync";
  } else {
    loginView.classList.remove("hidden");
    syncView.classList.add("hidden");
    logoutBtn.classList.add("hidden");
  }
}

loginForm.addEventListener("submit", async (e) => {
  e.preventDefault();
  clearStatus();
  loginBtn.disabled = true;
  const apiBase = apiBaseInput.value.trim().replace(/\/+$/, "") || DEFAULT_API_BASE;
  try {
    const resp = await fetch(`${apiBase}/api/auth/login`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        identifier: identInput.value.trim(),
        password: passInput.value,
      }),
    });
    const data = await resp.json().catch(() => ({}));
    if (!resp.ok) {
      showStatus(data.detail || `Đăng nhập thất bại (HTTP ${resp.status})`, true);
      return;
    }
    await chrome.storage.local.set({
      fcpc_jwt: data.access_token,
      fcpc_username: data.user?.username || identInput.value.trim(),
      api_base: apiBase,
      auto_sync: true,
    });
    passInput.value = "";
    await render();
    await runSyncNow();
  } catch (err) {
    showStatus(`Không kết nối được Backend ở ${apiBase} (${err?.message || "network error"})`, true);
  } finally {
    loginBtn.disabled = false;
  }
});

async function runSyncNow() {
  clearStatus();
  syncNowBtn.disabled = true;
  syncNowBtn.textContent = "Đang đồng bộ…";
  try {
    const res = await collectAndSyncSessions();
    if (!res.ok) {
      if (res.unauthorized) {
        await chrome.storage.local.remove(["fcpc_jwt"]);
        await render();
      }
      showStatus(res.error || "Đồng bộ thất bại", true);
      return;
    }
    const { vjudge_saved, vjudge_valid, vnoj_saved } = res.data;
    const parts = [];
    const vjKeys = res.vjNames || [];
    const bVj = res.browserVj;
    if (vjKeys.length > 0 || bVj) {
      const hasSession = vjKeys.includes("JSESSIONID") || vjKeys.includes("JSESSlONID");
      if (vjudge_valid) {
        parts.push(`VJudge: Active (${vjKeys.join(", ")})`);
      } else if (bVj && !bVj.loggedIn) {
        parts.push(
          `Trình duyệt đang chưa đăng nhập VJudge (checkLogInStatus=${bVj.raw}, cookie=[${vjKeys.join(", ")}]). Hãy F5 trang vjudge.net và đăng nhập lại.`
        );
      } else if (!hasSession) {
        parts.push(
          `Thấy ${res.vjTabCount ?? 0} tab vjudge.net, browserLogin=${bVj?.loggedIn}(${bVj?.raw}), cookie=[${vjKeys.join(", ")}], hits=[${(res.vjHits || []).join(", ")}].`
        );
      } else {
        parts.push(`VJudge: Cookie chưa đăng nhập (${vjKeys.join(", ")}) — hãy Logout rồi Login lại trên vjudge.net`);
      }
    }
    if (vnoj_saved) {
      parts.push(`VNOJ: Saved (${(res.vnojNames || []).join(", ")})`);
    }
    showStatus(parts.join(" · ") || "Đã đồng bộ.", !vjudge_valid);
    await render();
  } catch (err) {
    showStatus(`Lỗi kết nối Backend: ${err?.message || "Worker đang tắt"}`, true);
  } finally {
    syncNowBtn.disabled = false;
    syncNowBtn.textContent = "Sync VJudge & VNOJ Now";
  }
}

syncNowBtn.addEventListener("click", runSyncNow);

autoSyncToggle.addEventListener("change", async () => {
  await chrome.storage.local.set({ auto_sync: autoSyncToggle.checked });
});

logoutBtn.addEventListener("click", async () => {
  await chrome.storage.local.remove(["fcpc_jwt", "fcpc_username"]);
  clearStatus();
  await render();
});

render();
