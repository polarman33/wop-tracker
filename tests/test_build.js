// Checks the website build: right files, version stamped everywhere, and it refuses to ship a secret key.
"use strict";
const { spawnSync } = require("child_process"), fs = require("fs"), path = require("path"), os = require("os");
const ROOT = path.join(__dirname, ".."), B = path.join(ROOT, "tools", "build_web.js");
let ok = 0, bad = 0; const check = (l, c) => { c ? (ok++, console.log("  PASS", l)) : (bad++, console.log("  FAIL", l)); };
const run = (...a) => spawnSync(process.execPath, [B, ...a], { encoding: "utf8" });
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "cgweb-"));
const v = require(path.join(ROOT, "package.json")).version;

console.log("normal test build");
let r = run("--out", tmp, "--url", "https://abcdefghijkl.supabase.co", "--key", "sb_publishable_abc123def456");
check("build succeeds", r.status === 0);
for (const f of ["index.html", "app.js", "db.js", "update.js", "style.css", "config.js", "sw.js", "version.json", "manifest.webmanifest", "icon-192.png", ".nojekyll"])
  check("has " + f, fs.existsSync(path.join(tmp, f)));
const ver = JSON.parse(fs.readFileSync(path.join(tmp, "version.json"), "utf8"));
check("version.json has the package.json version", ver.version === v && ver.build.startsWith(v + "-"));
const cfg = fs.readFileSync(path.join(tmp, "config.js"), "utf8");
check("config.js has the address, key and build", cfg.includes("abcdefghijkl.supabase.co") && cfg.includes("sb_publishable_abc123def456") && cfg.includes(ver.build));
check("service worker cache is named after the build", fs.readFileSync(path.join(tmp, "sw.js"), "utf8").includes("cg-budgeting-" + ver.build));
const html = fs.readFileSync(path.join(tmp, "index.html"), "utf8");
check("every script and the stylesheet ask for this build", ["config.js", "update.js", "db.js", "app.js", "style.css"].every((f) => html.includes(f + "?v=" + ver.build)));

console.log("secret keys are refused");
r = run("--out", tmp, "--url", "https://abcdefghijkl.supabase.co", "--key", "sb_secret_" + "abc123");
check("new-style secret key -> refused", r.status !== 0 && /SECRET/.test(r.stderr));
const jwt = (o) => ["e30", Buffer.from(JSON.stringify(o)).toString("base64url"), "sig"].join(".");
r = run("--out", tmp, "--url", "https://abcdefghijkl.supabase.co", "--key", jwt({ role: "service_" + "role" }));
check("old-style service key -> refused", r.status !== 0);
r = run("--out", tmp, "--url", "https://abcdefghijkl.supabase.co", "--key", jwt({ role: "anon" }));
check("old-style anon (public) key -> allowed", r.status === 0);
r = run("--out", tmp, "--url", "https://example.com", "--key", "sb_publishable_abc123def456");
check("a wrong address -> refused", r.status !== 0);

console.log("app files are valid JavaScript");
for (const f of ["app.js", "db.js", "update.js", "sw.js"]) check(f, spawnSync(process.execPath, ["--check", path.join(ROOT, "app", f)]).status === 0);
for (const f of ["main.js", "preload.js", "updater.js"]) check(f, spawnSync(process.execPath, ["--check", path.join(ROOT, f)]).status === 0);

fs.rmSync(tmp, { recursive: true, force: true });
console.log(`\n${ok} passed, ${bad} failed`);
process.exit(bad ? 1 : 0);
