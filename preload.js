"use strict";
const { contextBridge, ipcRenderer } = require("electron");
// What the page may ask the desktop app for: only the app-update controls (same as Leafline).
contextBridge.exposeInMainWorld("cgDesktop", {
  platform: "desktop",
  appInfo: () => ipcRenderer.invoke("app-info"),
  status: () => ipcRenderer.invoke("update-status"),
  checkUpdate: () => ipcRenderer.invoke("update-check"),
  installUpdate: () => ipcRenderer.invoke("update-install"),
  onUpdate: (cb) => { ipcRenderer.on("update-status", (_e, s) => { try { cb(s); } catch (_) {} }); },
});
