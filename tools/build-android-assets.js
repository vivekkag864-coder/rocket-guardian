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
const SCRIPTS = ["boot.js", "i18n-data.js", "i18n.js", "scoreboard-core.js", "mission-core.js", "progression-core.js", "armory-core.js", "beat-core.js", "arena-core.js", "security-core.js", "economy-core.js", "cloud-core.js", "paradox-core.js", "multiplayer-client.js", "game.js", "sw.js"];
// online-config.js is copied as it is, so the server address stays easy to edit.
const COPY = ["index.html", "privacy.html", "terms.html", "delete-account.html", "online-config.js", "meme-sounds.js", "vendor/nacl.min.js", "vendor/tweetnacl-LICENSE.txt", "manifest.webmanifest", "icons/icon-192.png", "icons/icon-512.png", "icons/apple-touch-icon.png", "icons/keyart.webp"];

const gz = (buf) => zlib.gzipSync(buf, { level: 9 }).length;
const rows = [];
fs.rmSync(OUT, { recursive: true, force: true });
fs.mkdirSync(path.join(OUT, "icons"), { recursive: true });
fs.mkdirSync(path.join(OUT, "vendor"), { recursive: true });

for (const name of SCRIPTS) {
  const src = fs.readFileSync(path.join(ROOT, name), "utf8");
  const res = esbuild.transformSync(src, { loader: "js", minify: true, target: TARGET, legalComments: "none", charset: "utf8" });
  // the result must still be a plain script that parses
  new Function(res.code);
  fs.writeFileSync(path.join(OUT, name), res.code);
  rows.push([name, Buffer.byteLength(src), Buffer.byteLength(res.code), gz(Buffer.from(src)), gz(Buffer.from(res.code))]);
}
{
  const src = fs.readFileSync(path.join(ROOT, "styles.css"), "utf8");
  const res = esbuild.transformSync(src, { loader: "css", minify: true, target: TARGET, legalComments: "none", charset: "utf8" });
  fs.writeFileSync(path.join(OUT, "styles.css"), res.code);
  rows.push(["styles.css", Buffer.byteLength(src), Buffer.byteLength(res.code), gz(Buffer.from(src)), gz(Buffer.from(res.code))]);
}
for (const name of COPY) {
  const from = path.join(ROOT, name);
  if (!fs.existsSync(from)) continue;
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
