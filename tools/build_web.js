#!/usr/bin/env node
// Builds the website (the docs/ folder, served by GitHub Pages) from the app/ folder, and writes app/config.js for the
// desktop app. PUSH_UPDATE.bat runs this for you. Only PUBLIC values go in: the Supabase address and the publishable key.
//   node tools/build_web.js                       normal build (reads config.json)
//   node tools/build_web.js --out DIR --url U --key K   test build into another folder (app/config.js is left alone)
"use strict";
const fs = require("fs"), path = require("path"), crypto = require("crypto");
const ROOT = path.join(__dirname, ".."), APP = path.join(ROOT, "app");
const APP_FILES = ["index.html", "style.css", "app.js", "db.js", "update.js", "manifest.webmanifest", "icon-192.png", "icon-512.png", "icon-maskable-512.png", "apple-touch-icon.png"];

function arg(name) { const i = process.argv.indexOf("--" + name); return i > 0 ? process.argv[i + 1] : undefined; }
const fail = (m) => { console.error("Refusing to build: " + m); process.exit(1); };

// a key that must never be in the website: new secret keys, or an old-style service_role JWT
function isSecret(key) {
  if (/sb_secre[t]_/i.test(key)) return true;
  const parts = key.split(".");
  if (parts.length === 3) { try { return /service_rol[e]/.test(Buffer.from(parts[1], "base64url").toString("utf8")); } catch (_) { return false; } }
  return false;
}

function build() {
  const pkg = JSON.parse(fs.readFileSync(path.join(ROOT, "package.json"), "utf8"));
  const cfg = JSON.parse(fs.readFileSync(path.join(ROOT, "config.json"), "utf8"));
  const out = path.resolve(arg("out") || path.join(ROOT, "docs"));
  const test = !!arg("out");
  const url = String(arg("url") ?? cfg.supabaseUrl ?? "").trim().replace(/\/+$/, "");
  const key = String(arg("key") ?? cfg.publishableKey ?? "").trim();
  if (key && isSecret(key)) fail("config.json has a SECRET key. Use the publishable key (sb_publishable_...) instead.");
  if (url && !/^https:\/\/[a-z0-9-]+\.supabase\.co$/i.test(url) && !(test && /^http:\/\/127\.0\.0\.1:\d+$/.test(url)))
    fail("supabaseUrl in config.json should look like https://abcdefgh.supabase.co");
  if (!url || !key) console.log("Note: config.json has no Supabase address/key yet. The app will say it isn't connected.");

  const v = pkg.version;
  const h = crypto.createHash("sha256");
  h.update(v + "\n" + url + "\n" + key + "\n" + (cfg.currency || "") + (cfg.loginDomain || ""));
  for (const f of APP_FILES.concat("sw.js")) h.update(fs.readFileSync(path.join(APP, f)));
  const buildId = v + "-" + h.digest("hex").slice(0, 8);
  const config = "window.CG_CONFIG=" + JSON.stringify({ url, key, version: v, build: buildId, currency: cfg.currency || "CAD", loginDomain: cfg.loginDomain || "cgbudgeting.app" }) + ";\n";

  if (!test) fs.writeFileSync(path.join(APP, "config.js"), config);          // the desktop app reads this one

  fs.mkdirSync(out, { recursive: true });
  for (const f of fs.readdirSync(out)) { const p = path.join(out, f); if (fs.statSync(p).isFile() && f !== "CNAME") fs.unlinkSync(p); }
  for (const f of APP_FILES) fs.copyFileSync(path.join(APP, f), path.join(out, f));
  // the website asks for each file with ?v=<build> so phones never mix an old file with a new one
  const html = fs.readFileSync(path.join(APP, "index.html"), "utf8").replace(/(src|href)="([\w-]+\.(?:js|css))"/g, `$1="$2?v=${buildId}"`);
  fs.writeFileSync(path.join(out, "index.html"), html);
  fs.writeFileSync(path.join(out, "config.js"), config);
  fs.writeFileSync(path.join(out, "sw.js"), fs.readFileSync(path.join(APP, "sw.js"), "utf8").replace("__VERSION__", buildId));
  fs.writeFileSync(path.join(out, "version.json"), JSON.stringify({ version: v, build: buildId }) + "\n");
  fs.writeFileSync(path.join(out, ".nojekyll"), "");

  // last safety net: nothing secret may be inside the website
  for (const f of fs.readdirSync(out)) {
    if (!/\.(html|js|json|webmanifest|css)$/.test(f)) continue;
    const t = fs.readFileSync(path.join(out, f), "utf8");
    if (/sb_secre[t]_|service_rol[e]/.test(t)) fail("a secret key appears in " + f);
  }
  return { version: v, build: buildId, out };
}

if (require.main === module) { const r = build(); console.log(`Website built (version ${r.version}, build ${r.build}) in ${r.out}`); }
module.exports = { build, isSecret };
