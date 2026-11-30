const DEFAULT_API_BASE = "http://127.0.0.1:8000";

const IGNORE_COOKIE_PREFIXES = ["__gads", "__eoi", "__gpi", "_ga", "_gid", "_gat", "FCCDCF", "FCNEC"];

async function readDomainCookies(targetHost, allowNames) {
  const seen = new Map();
  const debugHits = [];

  const collect = (list, srcTag) => {
    for (const c of list || []) {
      if (!c) continue;
      const dom = (c.domain || "").replace(/^\./, "").toLowerCase();
      const matchesHost = dom === targetHost || dom.endsWith(`.${targetHost}`);
      const matchesName = targetHost === "vjudge.net" && /^(jsess|jax\.q)/i.test(c.name || "");
      if (!matchesHost && !matchesName) continue;
      if (!c.value) continue;
      debugHits.push(`${c.name}@${c.domain}(${srcTag}${c.partitionKey ? ",part" : ""})`);
      const prev = seen.get(c.name);
      const exp = c.expirationDate || 0;
      if (!prev || exp >= prev.exp) {
        seen.set(c.name, { value: c.value, exp });
      }
    }
  };

  if (targetHost === "vjudge.net") {
    for (const name of ["JSESSIONID", "JSESSlONID", "Jax.Q", "cf_clearance"]) {
      for (const q of [
        { url: "https://vjudge.net/", name },
        { url: "https://vjudge.net/", name, partitionKey: {} },
        { url: "https://vjudge.net/", name, partitionKey: { topLevelSite: "https://vjudge.net" } },
      ]) {
        try {
          const c = await chrome.cookies.get(q);
          if (c) collect([c], "get");
        } catch {
          // ignore
        }
      }
    }
  }

  let matchingTabs = [];
  try {
    matchingTabs = await chrome.tabs.query({ url: `*://*.${targetHost}/*` });
  } catch {
    // ignore
  }

  for (const tab of matchingTabs) {
    if (!tab.url) continue;
    let origin = `https://${targetHost}`;
    try {
      origin = new URL(tab.url).origin;
    } catch {
      // ignore
    }
    for (const q of [
      { url: tab.url, storeId: tab.cookieStoreId },
      { url: tab.url, storeId: tab.cookieStoreId, partitionKey: {} },
      { url: tab.url, storeId: tab.cookieStoreId, partitionKey: { topLevelSite: origin } },
    ]) {
      try {
        collect(await chrome.cookies.getAll(q), `tab:${tab.cookieStoreId}`);
      } catch {
        // ignore
      }
    }
  }

  for (const q of [
    {},
    { partitionKey: {} },
    { url: `https://${targetHost}/` },
    { domain: targetHost },
    { url: `https://${targetHost}/`, partitionKey: {} },
    { domain: targetHost, partitionKey: {} },
    { url: `https://${targetHost}/`, partitionKey: { topLevelSite: `https://${targetHost}` } },
  ]) {
    try {
      collect(await chrome.cookies.getAll(q), "all");
    } catch {
      // ignore
    }
  }

  try {
    const stores = await chrome.cookies.getAllCookieStores();
    for (const st of stores) {
      for (const q of [
        { storeId: st.id },
        { storeId: st.id, partitionKey: {} },
      ]) {
        try {
          collect(await chrome.cookies.getAll(q), `st:${st.id}`);
        } catch {
          // ignore
        }
      }
    }
  } catch {
    // ignore
  }

  const filtered = new Map();
  for (const [k, obj] of seen.entries()) {
    if (allowNames) {
      if (allowNames.includes(k)) filtered.set(k, obj.value);
    } else if (!IGNORE_COOKIE_PREFIXES.some((p) => k.startsWith(p))) {
      filtered.set(k, obj.value);
    }
  }

  return {
    header: Array.from(filtered.entries())
      .map(([k, v]) => `${k}=${v}`)
      .join("; "),
    names: Array.from(filtered.keys()),
    allDomainNames: Array.from(seen.keys()),
    openTabCount: matchingTabs.length,
    debugHits: Array.from(new Set(debugHits)).slice(0, 12),
  };
}

async function checkBrowserVjudgeLogin() {
  try {
    const r = await fetch("https://vjudge.net/user/checkLogInStatus", {
      credentials: "include",
      cache: "no-store",
    });
    const txt = (await r.text()).trim().toLowerCase();
    return { status: r.status, loggedIn: txt === "true", raw: txt.slice(0, 40) };
  } catch (err) {
    return { status: 0, loggedIn: false, raw: err?.message || "err" };
  }
}

async function collectAndSyncSessions() {
  const stored = await chrome.storage.local.get(["fcpc_jwt", "api_base"]);
  const token = stored.fcpc_jwt;
  const apiBase = (stored.api_base || DEFAULT_API_BASE).replace(/\/+$/, "");

  if (!token) {
    return { ok: false, error: "Chưa đăng nhập tài khoản FCPC trong extension." };
  }

  const [vj, vnoj, browserVj] = await Promise.all([
    readDomainCookies("vjudge.net", null),
    readDomainCookies("oj.vnoi.info", ["sessionid", "csrftoken"]),
    checkBrowserVjudgeLogin(),
  ]);

  if (!vj.header && !vnoj.header) {
    const diag = `tabs=${vj.openTabCount}, browserLogin=${browserVj.loggedIn}(${browserVj.raw}), vjudge=[${vj.allDomainNames.join(",")}], hits=[${vj.debugHits.join(",")}]`;
    return {
      ok: false,
      error: `Không tìm thấy cookie phiên (${diag}).`,
    };
  }

  const resp = await fetch(`${apiBase}/api/submit/session-sync`, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Authorization: `Bearer ${token}`,
    },
    body: JSON.stringify({
      vjudge_cookie: vj.header || null,
      vnoj_cookie: vnoj.header || null,
    }),
  });

  if (resp.status === 401) {
    return { ok: false, unauthorized: true, error: "Token FCPC hết hạn. Hãy đăng nhập lại trong extension." };
  }

  const data = await resp.json().catch(() => ({}));
  if (!resp.ok) {
    return { ok: false, error: data.detail || `HTTP ${resp.status}` };
  }

  await chrome.storage.local.set({
    last_sync_at: new Date().toISOString(),
    last_sync_result: data,
  });

  return {
    ok: true,
    data,
    vjNames: vj.names,
    vjTabCount: vj.openTabCount,
    vjHits: vj.debugHits,
    browserVj,
    vnojNames: vnoj.names,
  };
}
