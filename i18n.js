// Star Defender in the player's own language.
//
// The game is written in English. This file swaps the English text for the
// player's language as it appears: page text and labels (watched as they
// change), and text drawn on the game canvas. The language comes from the
// phone's settings, or from Settings > Language. Words in i18n-data.js; text
// it doesn't know (player names, ship and gun names) stays as it is.
(function (root) {
  "use strict";

  const LANGS = [
    ["en", "English"],
    ["hi", "हिन्दी"],
    ["es", "Español"],
    ["pt", "Português"],
    ["fr", "Français"],
    ["de", "Deutsch"],
    ["it", "Italiano"],
    ["ru", "Русский"],
    ["tr", "Türkçe"],
    ["ar", "العربية"],
    ["id", "Bahasa Indonesia"],
    ["vi", "Tiếng Việt"],
    ["th", "ไทย"],
    ["ja", "日本語"],
    ["ko", "한국어"],
    ["zh", "简体中文"],
    ["zh-TW", "繁體中文"],
    ["bn", "বাংলা"],
    ["ur", "اردو"],
    ["fa", "فارسی"],
    ["pl", "Polski"],
    ["uk", "Українська"],
    ["nl", "Nederlands"],
    ["ms", "Bahasa Melayu"],
    ["fil", "Filipino"],
    ["sw", "Kiswahili"],
    ["ta", "தமிழ்"],
    ["te", "తెలుగు"],
    ["mr", "मराठी"],
    ["gu", "ગુજરાતી"],
    ["kn", "ಕನ್ನಡ"],
    ["ml", "മലയാളം"],
    ["pa", "ਪੰਜਾਬੀ"],
    ["ro", "Română"],
    ["cs", "Čeština"],
    ["sk", "Slovenčina"],
    ["hu", "Magyar"],
    ["el", "Ελληνικά"],
    ["sv", "Svenska"],
    ["da", "Dansk"],
    ["nb", "Norsk bokmål"],
    ["fi", "Suomi"],
    ["he", "עברית"],
    ["bg", "Български"],
    ["hr", "Hrvatski"],
    ["sr", "Српски"],
    ["sr-Latn", "Srpski (latinica)"],
    ["sl", "Slovenščina"],
    ["lt", "Lietuvių"],
    ["lv", "Latviešu"],
    ["et", "Eesti"]
  ];
  // languages close enough to use one of ours
  const ALIAS = { ms: "id", tl: "fil", ur: "hi", gl: "es", ca: "es", no: "nb", nn: "nb", iw: "he", bs: "hr", cnr: "sr-Latn" };
  const KEY = "sdLang";

  const SRC = root.SD_I18N_SRC || {};
  const DATA = root.SD_I18N || {};

  let lang = "en";
  let exact = new Map();
  let upper = new Map();
  let pats = [];
  const cache = new Map();

  function saved() {
    try {
      return localStorage.getItem(KEY) || "auto";
    } catch (err) {
      return "auto";
    }
  }

  // Languages are split into i18n-lang/<code>.js; only the player's one is loaded
  // (by the small loader in index.html), so availability comes from the code list.
  const CODES = root.SD_I18N_CODES || Object.keys(DATA);
  function has(code) {
    return code === "en" || CODES.indexOf(code) >= 0;
  }

  function fromDevice() {
    const list = (navigator.languages && navigator.languages.length ? navigator.languages : [navigator.language || "en"]).map((x) => String(x).toLowerCase());
    for (const l of list) {
      const base = l.split("-")[0];
      if (base === "zh" && /-(tw|hk|mo|hant)/.test(l)) {
        if (has("zh-TW")) return "zh-TW";
        continue;
      }
      // Serbian: Latin script when asked for, or in Montenegro.
      if (base === "sr" && /-(latn|me)\b/.test(l) && has("sr-Latn")) return "sr-Latn";
      if (has(base)) return base;
      if (ALIAS[base] && has(ALIAS[base])) return ALIAS[base];
    }
    return "en";
  }

  function choose() {
    const s = saved();
    return s !== "auto" && has(s) ? s : fromDevice();
  }

  const esc = (s) => s.replace(/[.*+?^$()|[\]\\]/g, "\\$&");
  // The interface shows icons, not emoji: emoji are left out of both the
  // English keys and the translations, so a label matches with or without them.
  const EMOJI = /[\u{1F300}-\u{1FAFF}\u{2600}-\u{27BF}\u{2B50}\u{FE0F}\u{266A}\u{266B}\u{2726}]/gu;
  const plain = (s) => (typeof s === "string" ? s.replace(EMOJI, "").replace(/\s{2,}/g, " ").trim() : s);

  function build(code) {
    lang = code;
    exact = new Map();
    upper = new Map();
    pats = [];
    cache.clear();
    if (code === "en") return;
    const D = DATA[code] || {};
    for (const id of Object.keys(SRC)) {
      const en = plain(SRC[id]);
      const tr = plain(D[id]);
      if (!tr || tr === en) continue;
      if (/\{[ns]\d\}/.test(en)) {
        // a template: numbers ({n}) and words ({s}) can move around
        const idx = {};
        let g = 0;
        const body = en
          .split(/(\{[ns]\d\})/)
          .map((part) => {
            const m = /^\{([ns])(\d)\}$/.exec(part);
            if (!m) return esc(part);
            g += 1;
            idx[m[1] + m[2]] = g;
            return m[1] === "n" ? "([-+]?[\\d.,:%/]+|--)" : "(.+?)";
          })
          .join("");
        pats.push({ re: new RegExp(`^${body}$`), out: tr, idx, words: /\{s\d\}/.test(en) ? 1 : 0 });
      } else {
        exact.set(en, tr);
        if (/[a-z]/.test(en)) upper.set(en.toUpperCase(), tr.toLocaleUpperCase(code));
      }
    }
    // templates without word slots first: they are the most precise
    pats.sort((a, b) => a.words - b.words);
  }

  function word(v) {
    const x = exact.get(v);
    if (x !== undefined) return x;
    const u = upper.get(v);
    return u !== undefined ? u : v;
  }

  function tr(core, depth) {
    let x = exact.get(core);
    if (x !== undefined) return x;
    x = upper.get(core);
    if (x !== undefined) return x;
    for (const p of pats) {
      const m = p.re.exec(core);
      if (m) return p.out.replace(/\{([ns])(\d)\}/g, (_, t, i) => {
        const v = m[p.idx[t + i]];
        return v === undefined ? "" : t === "s" ? word(v) : v;
      });
    }
    // text joined from pieces: translate each piece
    if (depth < 2) {
      for (const sep of ["  ·  ", " · ", " - ", ": "]) {
        if (!core.includes(sep)) continue;
        const parts = core.split(sep);
        const out = parts.map((p) => tr(p, depth + 1));
        if (out.some((t, i) => t !== parts[i])) return out.join(sep);
      }
    }
    return core;
  }

  // the player's language for one piece of English text
  function T(str) {
    if (lang === "en" || typeof str !== "string" || !str) return str;
    let r = cache.get(str);
    if (r !== undefined) return r;
    if (!/[A-Za-z]/.test(str)) r = str;
    else {
      const core = str.trim();
      const out = tr(core, 0);
      r = out === core ? str : str.slice(0, str.indexOf(core)) + out + str.slice(str.indexOf(core) + core.length);
    }
    if (cache.size > 5000) cache.clear();
    cache.set(str, r);
    return r;
  }

  // ---- the page -------------------------------------------------------------
  const ATTRS = ["aria-label", "placeholder", "title"];
  const SKIP = { SCRIPT: 1, STYLE: 1, TEXTAREA: 1, CODE: 1 };

  function doText(n) {
    const v = n.nodeValue;
    if (!v || !/[A-Za-z]/.test(v)) return;
    const p = n.parentNode;
    if (!p || SKIP[p.nodeName] || (p.closest && p.closest("[data-no-i18n]"))) return;
    const t = T(v);
    if (t !== v) n.nodeValue = t;
  }

  function doEl(el) {
    if (el.nodeType !== 1 || SKIP[el.nodeName] || el.hasAttribute("data-no-i18n")) return;
    for (const a of ATTRS) {
      const v = el.getAttribute(a);
      if (v && /[A-Za-z]/.test(v)) {
        const t = T(v);
        if (t !== v) el.setAttribute(a, t);
      }
    }
  }

  function walk(rootNode) {
    if (!rootNode) return;
    if (rootNode.nodeType === 3) {
      doText(rootNode);
      return;
    }
    if (rootNode.nodeType !== 1 && rootNode.nodeType !== 9 && rootNode.nodeType !== 11) return;
    if (rootNode.nodeType === 1) {
      if (SKIP[rootNode.nodeName] || rootNode.hasAttribute("data-no-i18n")) return;
      doEl(rootNode);
    }
    const it = document.createTreeWalker(rootNode, NodeFilter.SHOW_ELEMENT | NodeFilter.SHOW_TEXT, {
      acceptNode: (n) => (n.nodeType === 1 && (SKIP[n.nodeName] || n.hasAttribute("data-no-i18n")) ? NodeFilter.FILTER_REJECT : NodeFilter.FILTER_ACCEPT)
    });
    let n = it.nextNode();
    while (n) {
      if (n.nodeType === 3) doText(n);
      else doEl(n);
      n = it.nextNode();
    }
  }

  function watchPage() {
    walk(document.body);
    new MutationObserver((list) => {
      for (const m of list) {
        if (m.type === "characterData") doText(m.target);
        else if (m.type === "attributes") doEl(m.target);
        else for (const n of m.addedNodes) walk(n);
      }
    }).observe(document.body, { subtree: true, childList: true, characterData: true, attributes: true, attributeFilter: ATTRS });
  }

  // ---- the canvas -----------------------------------------------------------
  function patchCanvas() {
    const C = root.CanvasRenderingContext2D && root.CanvasRenderingContext2D.prototype;
    if (!C || C.sdI18nPatched) return;
    C.sdI18nPatched = true;
    const fill = C.fillText;
    const stroke = C.strokeText;
    const measure = C.measureText;
    C.fillText = function (t, ...a) {
      return fill.call(this, typeof t === "string" ? T(t) : t, ...a);
    };
    C.strokeText = function (t, ...a) {
      return stroke.call(this, typeof t === "string" ? T(t) : t, ...a);
    };
    C.measureText = function (t) {
      return measure.call(this, typeof t === "string" ? T(t) : t);
    };
  }

  // ---- Settings > Language ----------------------------------------------------
  function picker() {
    const sel = document.getElementById("langSelect");
    if (!sel) return;
    const s = saved();
    const auto = LANGS.find((l) => l[0] === fromDevice());
    sel.innerHTML = "";
    const o = document.createElement("option");
    o.value = "auto";
    o.textContent = `Auto · ${auto ? auto[1] : "English"}`;
    sel.appendChild(o);
    for (const [code, name] of LANGS) {
      if (!has(code)) continue;
      const op = document.createElement("option");
      op.value = code;
      op.textContent = name;
      op.setAttribute("data-no-i18n", "");
      sel.appendChild(op);
    }
    sel.value = s !== "auto" && has(s) ? s : "auto";
    sel.addEventListener("change", () => {
      try {
        localStorage.setItem(KEY, sel.value);
      } catch (err) {
        // can't remember it: it still changes now
      }
      // simplest and safest: start again in the new language
      location.reload();
    });
  }

  build(choose());
  try {
    document.documentElement.lang = lang;
  } catch (err) {
    // nothing
  }
  if (lang !== "en") patchCanvas();

  function start() {
    picker();
    if (lang !== "en") watchPage();
  }
  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", start);
  else start();

  root.SDI18N = { T, lang: () => lang, LANGS, fromDevice, set: (code) => build(has(code) ? code : "en") };
})(typeof window !== "undefined" ? window : globalThis);
