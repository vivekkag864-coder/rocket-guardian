#!/usr/bin/env node
// Makes the Serbian Latin translation (sr-Latn) from the Serbian Cyrillic one.
// Serbian Cyrillic and Latin map one-to-one, so this is exact, not a new translation.
// Run after editing i18n/src/sr.*.txt:  node tools/translit-sr.js
"use strict";
const fs = require("fs");
const path = require("path");

const SRC = path.join(__dirname, "..", "i18n", "src");
const MAP = {
  а: "a", б: "b", в: "v", г: "g", д: "d", ђ: "đ", е: "e", ж: "ž", з: "z", и: "i",
  ј: "j", к: "k", л: "l", љ: "lj", м: "m", н: "n", њ: "nj", о: "o", п: "p", р: "r",
  с: "s", т: "t", ћ: "ć", у: "u", ф: "f", х: "h", ц: "c", ч: "č", џ: "dž", ш: "š"
};
const isUpper = (ch) => !!ch && ch !== ch.toLowerCase() && ch === ch.toUpperCase();

function translit(text) {
  const chars = Array.from(text);
  let out = "";
  for (let i = 0; i < chars.length; i++) {
    const ch = chars[i];
    const low = ch.toLowerCase();
    const lat = MAP[low];
    if (lat === undefined) { out += ch; continue; }
    if (ch === low) { out += lat; continue; }
    // Capital letter. Digraphs (Lj, Nj, Dž) are fully capitalised inside all-caps words.
    if (lat.length > 1) {
      const allCaps = isUpper(chars[i + 1]) || (isUpper(chars[i - 1]) && !/\s/.test(chars[i + 1] || " "));
      out += allCaps ? lat.toUpperCase() : lat[0].toUpperCase() + lat.slice(1);
    } else {
      out += lat.toUpperCase();
    }
  }
  return out;
}

let n = 0;
for (const f of fs.readdirSync(SRC)) {
  const m = /^sr\.([a-z0-9]+)\.txt$/.exec(f);
  if (!m) continue;
  const src = fs.readFileSync(path.join(SRC, f), "utf8");
  fs.writeFileSync(path.join(SRC, `sr-Latn.${m[1]}.txt`), translit(src));
  n++;
}
console.log(`sr-Latn: wrote ${n} file(s)`);
