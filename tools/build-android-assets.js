// Builds the folder to put in the Android app's assets: the same game, with
// every script and the stylesheet minified (smaller APK, faster start) and the
// newest JavaScript syntax rewritten so older Android WebViews (Chrome 64 and
// up, about Android 5+ with an updated WebView) can run it too.
//
//   npm install --no-save esbuild      (once)
//   node tools/build-android-assets.js
//
// Output: android-assets/  (copy its contents into app/src/main/assets/)
// It also prints how much smaller each file got.
const fs = require("fs");
const path = require("path");
const zlib = require("zlib");

let esbuild;
for (const p of ["esbuild", "/opt/npm-tools/node_modules/esbuild"]) {
  try {
    esbuild = require(p);
    break;
  } catch {
    // try the next place
  }
}
if (!esbuild) {
  console.error("esbuild is missing. Run: npm install --no-save esbuild");
  process.exit(1);
}

const ROOT = path.join(__dirname, "..");
const OUT = path.join(ROOT, "android-assets");

// SECURITY: a release must run in secure mode, where the game server (not the
// phone) decides the Star Pass, coins and shop items. That needs the server's
// https address and its public key in online-config.js. Without them this
// script refuses to build, unless you pass --insecure-dev for a test build
// that must never be uploaded to Google Play.
//   node tools/build-android-assets.js                 (release: checked)
//   node tools/build-android-assets.js --insecure-dev  (local testing only)
const INSECURE_DEV = process.argv.includes("--insecure-dev");
function onlineConfig() {
  // the real settings only, not the examples in the comments
  const text = fs.readFileSync(path.join(ROOT, "online-config.js"), "utf8").split("\n").filter((l) => !/^\s*\/\//.test(l)).join("\n");
  const val = (name) => {
    const m = new RegExp(`window\\.${name}\\s*=\\s*"([^"]*)"`).exec(text);
    return m ? m[1].trim() : "";
  };
  return { server: val("STAR_DEFENDER_SERVER"), publicKey: val("STAR_DEFENDER_PUBLIC_KEY") };
}
{
  const cfg = onlineConfig();
  const problems = [];
  if (!/^https:\/\/[a-z0-9.-]+(:\d+)?\/?$/i.test(cfg.server)) problems.push("STAR_DEFENDER_SERVER must be your server's https:// address");
  if (!/^[A-Za-z0-9_-]{43}$/.test(cfg.publicKey)) problems.push("STAR_DEFENDER_PUBLIC_KEY must be the public key from node tools/make-keys.js");
  if (problems.length && !INSECURE_DEV) {
    console.error("Refusing to build release assets: secure mode is not configured in online-config.js.");
    for (const p of problems) console.error(`  - ${p}`);
    console.error("See SECURITY.md (Secure mode). For a local test build only: --insecure-dev");
    process.exit(2);
  }
  if (problems.length) console.warn("WARNING: --insecure-dev build. Star Pass and coins are decided on the phone. NEVER upload this build.");
}
const TARGET = ["chrome64"];
// The file lists come from server.js (what the website serves), so a new script
// or picture folder can never be forgotten here again.
const SERVER = fs.readFileSync(path.join(ROOT, "server.js"), "utf8");
const FILES = [...new Set([...SERVER.match(/const PUBLIC_FILES = new Set\(\[([^\]]*)\]/)[1].matchAll(/"\/([^"]+)"/g)].map((m) => m[1]))];
const DIRS = SERVER.match(/const PUBLIC_DIRS = \/\^\\\/\(([^)]*)\)/)[1].replace(/\\\//g, "/").split("|");
// online-config.js is copied as it is, so the server address stays easy to edit.
const SCRIPTS = FILES.filter((f) => f.endsWith(".js") && f !== "online-config.js" && f !== "meme-sounds.js");
const STYLES = FILES.filter((f) => f.endsWith(".css"));
const COPY = FILES.filter((f) => !SCRIPTS.includes(f) && !STYLES.includes(f));
for (const dir of DIRS) {
  if (!fs.existsSync(path.join(ROOT, dir))) continue;
  for (const f of fs.readdirSync(path.join(ROOT, dir), { withFileTypes: true })) if (f.isFile() && /^[a-zA-Z0-9._-]+$/.test(f.name)) COPY.push(`${dir}/${f.name}`);
}

const gz = (buf) => zlib.gzipSync(buf, { level: 9 }).length;
const rows = [];
fs.rmSync(OUT, { recursive: true, force: true });
fs.mkdirSync(OUT, { recursive: true });

for (const name of SCRIPTS) {
  const src = fs.readFileSync(path.join(ROOT, name), "utf8");
  const res = esbuild.transformSync(src, { loader: "js", minify: true, target: TARGET, legalComments: "none", charset: "utf8" });
  // the result must still be a plain script that parses
  new Function(res.code);
  fs.writeFileSync(path.join(OUT, name), res.code);
  rows.push([name, Buffer.byteLength(src), Buffer.byteLength(res.code), gz(Buffer.from(src)), gz(Buffer.from(res.code))]);
}
for (const name of STYLES) {
  const src = fs.readFileSync(path.join(ROOT, name), "utf8");
  const res = esbuild.transformSync(src, { loader: "css", minify: true, target: TARGET, legalComments: "none", charset: "utf8" });
  fs.writeFileSync(path.join(OUT, name), res.code);
  rows.push([name, Buffer.byteLength(src), Buffer.byteLength(res.code), gz(Buffer.from(src)), gz(Buffer.from(res.code))]);
}
for (const name of COPY) {
  const from = path.join(ROOT, name);
  if (!fs.existsSync(from)) continue;
  fs.mkdirSync(path.dirname(path.join(OUT, name)), { recursive: true });
  fs.copyFileSync(from, path.join(OUT, name));
  if (name.endsWith(".html")) {
    const b = fs.readFileSync(from);
    rows.push([name, b.length, b.length, gz(b), gz(b)]);
  }
}

const kb = (n) => (n / 1024).toFixed(1).padStart(7) + " KB";
const pct = (a, b) => (100 * (1 - b / a)).toFixed(1).padStart(5) + "%";
let t = [0, 0, 0, 0];
console.log("file                      before      after   smaller   | zipped before   after   smaller");
for (const [n, a, b, ga, gb] of rows) {
  t = [t[0] + a, t[1] + b, t[2] + ga, t[3] + gb];
  console.log(`${n.padEnd(24)}${kb(a)} ${kb(b)}  ${pct(a, b)}   | ${kb(ga)} ${kb(gb)}  ${pct(ga, gb)}`);
}
console.log(`${"TOTAL".padEnd(24)}${kb(t[0])} ${kb(t[1])}  ${pct(t[0], t[1])}   | ${kb(t[2])} ${kb(t[3])}  ${pct(t[2], t[3])}`);
console.log(`\nWrote ${path.relative(process.cwd(), OUT) || OUT}/  (copy its contents into app/src/main/assets/)`);
