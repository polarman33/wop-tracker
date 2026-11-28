"use strict";
// Wop Tracker desktop app. The window shows the same app as the website (the app/ folder, bundled into the installer);
// it talks straight to Supabase. Updates come from GitHub Releases (updater.js), exactly like Leafline.
const { app, BrowserWindow, shell, nativeTheme } = require("electron");
const path = require("path");
const fs = require("fs");
const U = require("./updater");

let win = null, logFile = "";

if (!app.requestSingleInstanceLock()) app.quit();
app.on("second-instance", () => { if (win) { if (win.isMinimized()) win.restore(); win.focus(); } });

function note(text) {
  // update messages go to app.log so a problem can always be found afterwards
  try {
    if (!logFile) { const dir = app.getPath("userData"); fs.mkdirSync(dir, { recursive: true }); logFile = path.join(dir, "app.log"); }
    fs.appendFileSync(logFile, text);
  } catch (_) {}
}

const external = (url) => { if (/^(https?|mailto):/i.test(url)) shell.openExternal(url); };

async function createWindow() {
  // start in the computer's light/dark colours so there's no white flash in dark mode (the page then applies the app's own choice)
  const dark = nativeTheme.shouldUseDarkColors, bg = dark ? "#0B0D12" : "#F4F5F7", fg = dark ? "#F1F5F9" : "#0F172A";
  win = new BrowserWindow({
    width: 1200, height: 820, minWidth: 360, minHeight: 560,
    backgroundColor: bg, title: "Wop Tracker", show: true, autoHideMenuBar: true,
    icon: path.join(__dirname, "build", "icon.png"),
    webPreferences: { preload: path.join(__dirname, "preload.js"), contextIsolation: true, nodeIntegration: false, sandbox: true },
  });
  win.on("closed", () => { win = null; });
  win.webContents.setWindowOpenHandler(({ url }) => { external(url); return { action: "deny" }; });   // links open in the normal browser
  win.webContents.on("will-navigate", (e, url) => { if (!url.startsWith("file:")) { e.preventDefault(); external(url); } });
  win.loadURL("data:text/html;charset=utf-8," + encodeURIComponent(
    '<body style="margin:0;background:' + bg + ';color:' + fg + ';font:600 16px Segoe UI,system-ui,sans-serif;display:grid;place-items:center;height:100vh">Starting Wop Tracker...</body>')).catch(() => {});

  U.init(() => win, note);
  const splash = (t) => { try { if (win && !win.isDestroyed() && win.webContents.getURL().startsWith("data:")) win.webContents.executeJavaScript("document.body.innerText=" + JSON.stringify(t)).catch(() => {}); } catch (_) {} };
  const onStatus = (s) => { if (s.state === "downloading") splash("Downloading update " + (s.latest || "") + (s.percent ? " (" + Math.round(s.percent) + "%)" : "...")); else if (s.state === "ready") splash("Installing update " + (s.latest || "") + "..."); };
  const poll = setInterval(() => onStatus(U.state), 400);
  // Like Leafline: look for a newer version before the app opens, and install it straight away if there is one.
  if (await U.updateOnLaunch(10000)) return;           // an update was downloaded: the app is restarting into it
  clearInterval(poll);
  if (!win) return;
  await win.loadFile(path.join(__dirname, "app", "index.html"));
  setInterval(() => { if (U.state.state !== "downloading" && U.state.state !== "ready") U.check(false); }, 4 * 3600 * 1000);   // long-running sessions
}

process.on("uncaughtException", (e) => { note("uncaught: " + (e && e.stack || e) + "\n"); });
app.whenReady().then(() => createWindow().catch((e) => { note("fatal: " + e.message + "\n"); require("electron").dialog.showErrorBox("Wop Tracker", e.message); app.quit(); }));
app.on("window-all-closed", () => app.quit());
