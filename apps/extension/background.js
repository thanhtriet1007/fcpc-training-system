importScripts("sync-core.js");

let debounceTimer = null;
const WATCHED_COOKIES = new Set(["JSESSIONID", "JSESSlONID", "sessionid", "csrftoken"]);

chrome.cookies.onChanged.addListener((changeInfo) => {
  if (changeInfo.removed) return;
  const { domain, name } = changeInfo.cookie;
  const isTargetDomain = domain.includes("vjudge.net") || domain.includes("oj.vnoi.info");
  if (!isTargetDomain || !WATCHED_COOKIES.has(name)) return;

  if (debounceTimer) clearTimeout(debounceTimer);
  debounceTimer = setTimeout(async () => {
    try {
      const { fcpc_jwt, auto_sync } = await chrome.storage.local.get(["fcpc_jwt", "auto_sync"]);
      if (!fcpc_jwt || auto_sync === false) return;
      await collectAndSyncSessions();
    } catch {
      // ignore when local backend is offline
    }
  }, 2000);
});
