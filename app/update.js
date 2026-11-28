/* Website / phone updates (same as Leafline): the page compares itself with version.json on the website and reloads
   into the newest published copy. The desktop app doesn't use this: it has window.cgDesktop (updates from GitHub Releases). */
"use strict";
(function () {
  if (window.cgDesktop) return;
  const C = window.CG_CONFIG || {};
  const VERSION = String(C.version || "0"), BUILD = String(C.build || C.version || "0");
  const web = location.protocol.startsWith("http");
  const listeners = [];
  const upd = { state: "idle", version: VERSION, latest: VERSION, error: "" };
  const say = (patch) => { Object.assign(upd, patch); listeners.forEach((f) => { try { f({ ...upd }); } catch (e) { } }); };

  async function checkVersion(auto) {
    if (!web) { say({ state: "error", error: "Updates only work on the website or in the installed app." }); return { ...upd }; }
    say({ state: "checking", error: "" });
    try {
      const r = await fetch("version.json?ts=" + Date.now(), { cache: "no-store" });
      if (!r.ok) throw new Error("HTTP " + r.status);
      const j = await r.json(), latest = String(j.version || ""), lb = String(j.build || j.version || "");
      if (!latest) throw new Error("bad version file");
      if (lb !== BUILD) {
        try { const reg = await navigator.serviceWorker.getRegistration(); if (reg) await reg.update(); } catch (e) { }
        say({ state: "ready", latest });
        let tried = ""; try { tried = sessionStorage.getItem("cg_reloaded") || ""; } catch (e) { }
        const busy = typeof window.cgBusy === "function" && window.cgBusy();   // never reload over a half-filled form
        if (auto && !busy && tried !== lb) { try { sessionStorage.setItem("cg_reloaded", lb); } catch (e) { } setTimeout(() => location.reload(), 300); }
      } else say({ state: "none", latest });
    } catch (e) { say({ state: navigator.onLine ? "error" : "none", error: navigator.onLine ? "Couldn't check: " + String(e.message || e) : "" }); }
    return { ...upd };
  }

  window.cgWeb = {
    platform: "web",
    appInfo: async () => ({ version: VERSION, platform: "web" }),
    status: async () => ({ ...upd }),
    checkUpdate: () => checkVersion(false),
    installUpdate: async () => { try { const keys = await caches.keys(); await Promise.all(keys.filter((k) => k.startsWith("cg-budgeting-")).map((k) => caches.delete(k))); } catch (e) { } location.reload(); },
    onUpdate: (f) => { listeners.push(f); },
  };

  if (web && "serviceWorker" in navigator) navigator.serviceWorker.register("sw.js?v=" + encodeURIComponent(BUILD)).catch(() => { });
  if (web) {
    setTimeout(() => checkVersion(true), 1200);                                             // on open
    document.addEventListener("visibilitychange", () => { if (!document.hidden) checkVersion(true); });   // coming back to the app (phones)
    setInterval(() => { if (!document.hidden) checkVersion(false); }, 10 * 60 * 1000);
  }
})();
