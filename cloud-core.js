// Rocket Guardian (Star Defender) cloud save, shared by the server and the
// game: what is saved, how it is checked, and how two copies merge.
//
// What the cloud save holds: progress that lives on the phone (pilot XP and
// level, best scores, missions, achievements, challenges, discoveries, the
// Paradox run, trophies, the ship/skin/gun picked) and settings. Coins,
// diamonds, keys, items, upgrades and the Star Pass are NOT here: those are
// kept and signed by the server's wallet, so a changed cloud save can't touch
// them.
//
// Merging (two phones, or a phone that was offline): nothing newer is lost.
// Numbers keep the higher value (XP, best score, counters), "claimed" / "done"
// flags stay set once set (so a reward can't be claimed again from another
// phone), lists are joined, a daily or weekly set with a different `key`
// (another day) takes the newer one, and picks and settings take the newer copy.
(function (root, factory) {
  const api = factory();
  if (typeof module === "object" && module.exports) module.exports = api;
  root.StarCloud = api;
})(typeof globalThis !== "undefined" ? globalThis : this, function () {
  "use strict";

  // progress (merged field by field)
  const PROGRESS = ["best", "bestWave", "xp", "progression", "missionSystem", "missions", "challenges", "runHistory", "topRuns", "lastRun", "paradox", "trophies", "drone", "equippedSkin", "shipClass", "currentWeapon", "armoryPick", "spinTokens", "pilotLevel", "titles", "boardEntry", "pvpRating", "pvpGames", "onlineWins", "onlineMatches", "builds", "style"];
  // picks and whole objects where the newer copy wins outright
  const NEWER = new Set(["lastRun", "runHistory", "topRuns", "paradox", "drone", "equippedSkin", "shipClass", "currentWeapon", "armoryPick", "boardEntry", "builds", "style", "pvpRating"]);
  // settings (the newer copy wins)
  const SETTINGS = ["sound", "shake", "autoFire", "vibrate", "touchUi", "lefty", "autoFullscreen", "quality", "intro", "reduceFlash", "sfxVol", "musicVol", "musicStyle", "memesMuted", "talkOff", "beatOff", "beatOffsetMs", "beatSyncOff", "beatLaneOff", "clockMax", "clockFloor", "playlistShuffle"];
  const MAX_BYTES = 64 * 1024;
  const MAX_XP = 420000; // past level 100
  const XP_PER_DAY = 80000; // the most XP a cloud save may gain per day (banked up to 3 days)

  function plain(v) {
    return v && typeof v === "object" && !Array.isArray(v);
  }

  // The parts of a save that go to the cloud.
  function collect(save, at = Date.now()) {
    const p = {};
    const s = {};
    for (const k of PROGRESS) if (save[k] !== undefined) p[k] = save[k];
    for (const k of SETTINGS) if (save[k] !== undefined) s[k] = save[k];
    return { v: 1, at, p, s };
  }

  // A cloud save from anywhere (the phone, the server's disk): only known
  // keys, sane sizes, no functions or prototypes. Returns null if unusable.
  function clean(data) {
    if (!plain(data)) return null;
    let text;
    try {
      text = JSON.stringify(data);
    } catch {
      return null;
    }
    if (!text || text.length > MAX_BYTES) return null;
    const copy = JSON.parse(text);
    const out = { v: 1, at: Math.max(0, Math.min(Number(copy.at) || 0, 1e14)), p: {}, s: {} };
    if (plain(copy.p)) for (const k of PROGRESS) if (copy.p[k] !== undefined && !(k in Object.prototype)) out.p[k] = copy.p[k];
    if (plain(copy.s)) for (const k of SETTINGS) if (["boolean", "number", "string"].includes(typeof copy.s[k])) out.s[k] = typeof copy.s[k] === "string" ? copy.s[k].slice(0, 40) : copy.s[k];
    for (const k of ["best", "bestWave", "xp", "spinTokens", "pilotLevel", "pvpGames", "onlineWins", "onlineMatches"]) {
      if (out.p[k] !== undefined) out.p[k] = Math.max(0, Math.min(1e12, Math.floor(Number(out.p[k]) || 0)));
    }
    if (out.p.xp !== undefined) out.p.xp = Math.min(MAX_XP, out.p.xp);
    return out;
  }

  const CLAIM = /^(claimed|done|cleared|complete|completed|won|unlocked|seen|got|first)$/i;

  // Merge two values of the same field. `aNewer`: a is the newer copy.
  function mergeValue(a, b, aNewer, key) {
    if (a === undefined) return b;
    if (b === undefined) return a;
    if (typeof a === "number" && typeof b === "number") return Math.max(a, b);
    if (typeof a === "boolean" && typeof b === "boolean") return CLAIM.test(key || "") ? a || b : aNewer ? a : b;
    if (Array.isArray(a) && Array.isArray(b)) {
      if (a.every((x) => typeof x !== "object") && b.every((x) => typeof x !== "object")) {
        const out = [...a];
        for (const x of b) if (!out.includes(x)) out.push(x);
        return out.slice(0, 1000);
      }
      return aNewer ? a : b;
    }
    if (plain(a) && plain(b)) {
      // a daily or weekly set for a different day: the newer one
      if (a.key !== undefined && b.key !== undefined && a.key !== b.key) return aNewer ? a : b;
      const out = {};
      for (const k of new Set([...Object.keys(a), ...Object.keys(b)])) out[k] = mergeValue(a[k], b[k], aNewer, k);
      return out;
    }
    return aNewer ? a : b;
  }

  // Merge two cloud saves (either may be null). Never loses newer progress.
  function merge(x, y) {
    const a = x ? clean(x) : null;
    const b = y ? clean(y) : null;
    if (!a) return b;
    if (!b) return a;
    const aNewer = a.at >= b.at;
    const out = { v: 1, at: Math.max(a.at, b.at), p: {}, s: aNewer ? { ...b.s, ...a.s } : { ...a.s, ...b.s } };
    for (const k of PROGRESS) {
      if (a.p[k] === undefined && b.p[k] === undefined) continue;
      if (NEWER.has(k)) out.p[k] = aNewer ? (a.p[k] !== undefined ? a.p[k] : b.p[k]) : b.p[k] !== undefined ? b.p[k] : a.p[k];
      else out.p[k] = mergeValue(a.p[k], b.p[k], aNewer, k);
    }
    return out;
  }

  // The server's check before it stores a new copy over `prev`: XP can't
  // jump more than a few days of play at once.
  function limitGrowth(next, prev, now = Date.now()) {
    if (!next || !prev || !prev.p) return next;
    const old = Math.max(0, Number(prev.p.xp) || 0);
    if (next.p.xp === undefined) return next;
    const days = Math.min(3, Math.max(1, (now - (Number(prev.savedAt) || now)) / 86400000));
    const room = old + Math.ceil(XP_PER_DAY * days);
    if (next.p.xp > room) next.p.xp = room;
    return next;
  }

  return { PROGRESS, SETTINGS, MAX_BYTES, MAX_XP, XP_PER_DAY, collect, clean, merge, limitGrowth };
});
