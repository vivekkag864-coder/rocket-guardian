// Splits i18n-data.js into one small file per language (i18n-lang/<code>.js) so the
// game only loads the player's language at startup instead of all 50 (~1.6 MB).
// Run after tools/build-i18n.js:   node tools/split-i18n.js
const fs = require("fs");
const path = require("path");
const ROOT = path.join(__dirname, "..");
const file = path.join(ROOT, "i18n-data.js");
const win = {};
new Function("window", fs.readFileSync(file, "utf8"))(win);
if (!win.SD_I18N_SRC || !win.SD_I18N) throw new Error("i18n-data.js has no SD_I18N_SRC / SD_I18N");
const out = path.join(ROOT, "i18n-lang");
fs.mkdirSync(out, { recursive: true });
for (const [code, data] of Object.entries(win.SD_I18N)) {
  fs.writeFileSync(path.join(out, `${code}.js`), `(window.SD_I18N = window.SD_I18N || {})[${JSON.stringify(code)}] = ${JSON.stringify(data)};\n`);
}
fs.writeFileSync(file, `// Generated: English source text. Other languages are in i18n-lang/<code>.js (tools/split-i18n.js).\nwindow.SD_I18N_SRC = ${JSON.stringify(win.SD_I18N_SRC)};\nwindow.SD_I18N = window.SD_I18N || {};\nwindow.SD_I18N_CODES = ${JSON.stringify(Object.keys(win.SD_I18N))};\n`);
console.log(`split ${Object.keys(win.SD_I18N).length} languages into i18n-lang/`);
