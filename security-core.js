// Star Defender security rules shared by the server and the game: who may use
// which item, the signed entitlement format, score limits, the duel rating and
// how a Google Play subscription state maps to the Star Pass. Pure logic: no
// keys, no network, no DOM. The server signs; the game only verifies.
(function (root, factory) {
  const api = factory();
  if (typeof module === "object" && module.exports) module.exports = api;
  root.StarSecurity = api;
})(typeof globalThis !== "undefined" ? globalThis : this, function () {
  "use strict";

  // ---------------------------------------------------------------------------
  // Items. Every accessory has an access class:
  //   free        everyone has it
  //   earnable    unlocked by playing (challenges); kept on the device
  //   purchasable bought with coins on the device
  //   pass        needs an active, server-verified Star Pass
  //   owner       only the owner account, or accounts the owner granted it to
  // Anything not listed here is owner-only (deny by default), so a new item is
  // never handed out by accident.
  // ---------------------------------------------------------------------------
  const SKIN_CLASS = {
    free: ["nova"],
    purchasable: ["ember", "toxic", "royal", "ghost", "solar", "viper", "stingray", "synthwave", "glacier", "glass", "phoenix", "void", "aurora", "emperor",
      "sparrow", "mango", "coral", "mint", "cobalt", "rustbucket", "lime", "bubblegum", "desert", "midnight", "jade", "sunset", "arctic", "copper", "shadowfox", "thunderbird", "pixel", "ironclad", "ocean", "lava", "orchid", "titanium", "spectre", "goldwing", "cyberwolf", "rosegold", "nebulaxe", "blizzard", "hornet", "eclipse", "toxicwasp", "crystal", "warhammer", "starling", "hellfire", "glitch", "saturn", "valkyrie", "obsidian", "rainbow", "typhoon", "pharaoh", "phantasm", "dragonlord", "supernova", "quasar", "celestia", "darkmatter", "omega", "infinity",
      "stinghornet", "nightlance", "lunacrescent", "tritonheavy", "infernohornet", "solarhalberd", "voidcrescent", "auroratrident",
      "lunarmorph", "voidleviathan", "celestialdragon", "mechaphoenix", "quantumnexus", "alienhive", "gravitycore", "stardustmirage", "thunderwraith", "solarsentinel", "vortexphantom", "infernodragon", "quantumspinner", "stellarwing", "nebulacore", "mechafalcon", "gravition", "turbomatrix", "phoenixx", "galaxyvoyager",
      "quantumblade", "starnexus", "celestialwing", "zerocore", "dragonfury", "meteorjelly", "shadowtriangle", "scorpionstrike", "phoenixblaze",
      "rgseraph", "rgvanguard", "rgzenith",
      "lovebug", "snowflake", "bubblepop", "robobuddy", "luckycoin", "djbeat", "binaryghost", "speeddemon", "starguard", "dragontamer", "blackholeship", "partyrocket", "thundergod", "cupid", "arcadeking", "nightrider", "spacewhale", "maharaja", "unicorn", "infinitybeat",
      "skybat", "flutter", "ufobuddy", "spooky", "zeus", "portalist", "seraphine", "comboking", "neonwing", "ghostking", "firewing", "galaxyknight", "cherryblossom", "voidreaper", "stormrider", "royalwings", "alienoverlord", "popstar", "legend", "ultimate"],
    earnable: ["storm", "revenant", "dragon"],
    // Royale prizes: only from the diamond wheel, never from the Star Pass
    royale: ["royalemperor", "royalknight", "royalphoenix", "royalwarlord", "royalfortune", "royalcelestia", "royalfrost", "royalthunder", "royalgalaxy", "royalshogun", "royalpharaoh", "royalcyber", "royalinferno", "royalvalkyrie", "royalsphinx", "royalaurora", "royalnecro",
      "rkplasma", "rkinferno", "rkphantom", "rkcelestial", "rkvenom", "rkshadow", "rksolar", "rkfrost", "rkalien", "rkgalaxy",
      // EVO Ship Store (diamonds only, never the Star Pass)
      "evo_voidemperor", "evo_starvortex", "evo_crimsonphantom", "evo_solardrake", "evo_nebulaking", "evo_quantumreaper", "evo_celestialdestroyer",
      "evo_garuda", "evo_sudarshan", "evo_vajra", "evo_trishul", "evo_pushpak", "evo_agneyastra", "evo_airavat", "evo_varuna"],
    // Cyber Infiltration rewards: only from a server-verified mission (never the Star Pass)
    cyber: ["cipherwraith", "quantumphantom", "nightmarevector", "omegabreaker"],
    pass: ["seraph", "blacksun", "leviathan", "phantom", "ronin", "thunder", "wyrm", "inferno", "sakura", "reaper", "diamond", "galaxy", "overlord", "chroma", "hologram", "magma", "keeper", "zodiac", "cometchaser", "candy", "empress", "kraken", "sunbird", "samurai", "monarch"],
    owner: ["architect"]
  };
  const SHIP_CLASS = { free: ["balanced"], royale: ["royalflagship", "royaldreadnought", "royalphantom", "royaltitan", "mythicark", "mythicvoid", "cosmicthrone"], purchasable: ["fast", "tank", "attack",
    "scout", "ironshell", "striker", "rapidwasp", "pathfinder", "dart", "bulwark", "hammerhead", "buzzsaw", "ranger", "kestrel", "rhino", "lancer", "bastion", "vanguard", "cometblade", "fortress", "ravager", "moth", "sentinel", "phantomjet", "behemoth", "raptor", "citadel", "paladin", "hyperion", "colossus", "executioner", "gatlingstorm", "warden", "lightspeed", "mammoth", "falchion", "aegis", "centurion", "quicksilver", "ironwall", "annihilator", "hailstorm", "guardian", "afterburner", "titanbreaker", "shadowlance", "bulwarkprime", "commander", "warpracer", "juggernaut", "doombringer", "bulletstorm", "sovereign"] };
  // Online, every gun is open to every pilot so duels stay fair (Quick Match
  // rule). Solo, guns follow the shop.
  const CLASSES = ["free", "earnable", "purchasable", "pass", "owner", "royale", "cyber"];

  function buildTable(spec) {
    const out = Object.create(null);
    for (const cls of Object.keys(spec)) for (const id of spec[cls]) out[id] = cls;
    return out;
  }
  const SKINS = buildTable(SKIN_CLASS);
  const SHIPS = buildTable(SHIP_CLASS);

  function cleanItemId(id) {
    return String(id == null ? "" : id).replace(/[^a-zA-Z0-9_-]/g, "").slice(0, 32);
  }

  // The access class of an item, with the owner's overrides (set with the owner
  // tools, stored on the server) taking priority. Unknown items are owner-only.
  function itemClass(kind, id, overrides) {
    const key = `${kind}:${cleanItemId(id)}`;
    if (overrides && typeof overrides === "object" && CLASSES.includes(overrides[key])) return overrides[key];
    const table = kind === "skin" ? SKINS : kind === "ship" ? SHIPS : null;
    if (!table) return "owner";
    return table[cleanItemId(id)] || "owner";
  }

  // May this pilot show this item to other players (online and on the board)?
  // `who` = { owner: bool, pass: bool, grants: [ "skin:x", ... ] }.
  // Earnable and purchasable items need to be in the account's server wallet
  // (who.owned = { skin: [...], ship: [...] }); for a pilot without a wallet
  // yet (an older game version) they are allowed. Restricted items need proof.
  function mayUse(kind, id, who = {}, overrides) {
    const cls = itemClass(kind, id, overrides);
    if (cls === "free") return true;
    if (who.owner) return true;
    if (cls === "royale" || cls === "cyber") {
      const owned = who.owned && Array.isArray(who.owned[kind]) ? who.owned[kind] : null;
      return Boolean(owned && owned.includes(cleanItemId(id))) || (Array.isArray(who.grants) && who.grants.includes(`${kind}:${cleanItemId(id)}`));
    }
    if (cls === "earnable" || cls === "purchasable") {
      const owned = who.owned && Array.isArray(who.owned[kind]) ? who.owned[kind] : null;
      return !owned || Boolean(who.pass) || owned.includes(cleanItemId(id)) || (Array.isArray(who.grants) && who.grants.includes(`${kind}:${cleanItemId(id)}`));
    }
    const grants = Array.isArray(who.grants) ? who.grants : [];
    if (grants.includes(`${kind}:${cleanItemId(id)}`)) return true;
    if (cls === "pass") return Boolean(who.pass);
    return false;
  }

  // ---------------------------------------------------------------------------
  // Signed entitlements: "<base64url(JSON)>.<base64url(Ed25519 signature)>".
  // The payload says who the account is and what it may use:
  //   { v:1, acc, role:"player"|"owner", pass:<ms until>|0, grants:[...],
  //     policy:{ "skin:x": class }, iat, exp }
  // The server signs it with its private key; the game checks it with the
  // public key in online-config.js before unlocking anything restricted.
  // ---------------------------------------------------------------------------
  const B64 = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_";

  function b64urlEncode(bytes) {
    let out = "";
    let i = 0;
    for (; i + 2 < bytes.length; i += 3) {
      const n = (bytes[i] << 16) | (bytes[i + 1] << 8) | bytes[i + 2];
      out += B64[(n >> 18) & 63] + B64[(n >> 12) & 63] + B64[(n >> 6) & 63] + B64[n & 63];
    }
    if (i < bytes.length) {
      const n = (bytes[i] << 16) | ((i + 1 < bytes.length ? bytes[i + 1] : 0) << 8);
      out += B64[(n >> 18) & 63] + B64[(n >> 12) & 63];
      if (i + 1 < bytes.length) out += B64[(n >> 6) & 63];
    }
    return out;
  }

  function b64urlDecode(text) {
    const s = String(text || "");
    if (!/^[A-Za-z0-9_-]*$/.test(s) || s.length % 4 === 1) return null;
    const out = [];
    let buf = 0;
    let bits = 0;
    for (let i = 0; i < s.length; i += 1) {
      buf = (buf << 6) | B64.indexOf(s[i]);
      bits += 6;
      if (bits >= 8) {
        bits -= 8;
        out.push((buf >> bits) & 255);
      }
    }
    return new Uint8Array(out);
  }

  function utf8Encode(text) {
    const s = unescape(encodeURIComponent(String(text)));
    const out = new Uint8Array(s.length);
    for (let i = 0; i < s.length; i += 1) out[i] = s.charCodeAt(i);
    return out;
  }

  function utf8Decode(bytes) {
    let s = "";
    for (let i = 0; i < bytes.length; i += 1) s += String.fromCharCode(bytes[i]);
    try {
      return decodeURIComponent(escape(s));
    } catch (err) {
      return null;
    }
  }

  // Splits a token into its signed bytes, signature and payload. Nothing here
  // is trusted until verifyEntitlement has checked the signature.
  function parseToken(token) {
    const parts = String(token || "").split(".");
    if (parts.length !== 2 || parts[0].length > 16384) return null;
    const body = b64urlDecode(parts[0]);
    const sig = b64urlDecode(parts[1]);
    if (!body || !sig || sig.length !== 64) return null;
    const json = utf8Decode(body);
    let payload = null;
    try {
      payload = JSON.parse(json);
    } catch (err) {
      return null;
    }
    if (!payload || typeof payload !== "object" || payload.v !== 1 || typeof payload.acc !== "string") return null;
    return { message: utf8Encode(parts[0]), signature: sig, payload };
  }

  // `verify(message, signature, publicKey)` -> boolean is supplied by the caller
  // (tweetnacl in the game, node:crypto on the server). Every signed payload
  // says what it is (`kind`), so one kind can never be passed off as another;
  // entitlements from before kinds existed have none.
  function verifySigned(token, publicKey, verify, kind) {
    if (!publicKey || typeof verify !== "function") return null;
    const parsed = parseToken(token);
    if (!parsed) return null;
    const k = parsed.payload.kind === undefined ? "ent" : parsed.payload.kind;
    if (k !== kind) return null;
    let ok = false;
    try {
      ok = Boolean(verify(parsed.message, parsed.signature, publicKey));
    } catch (err) {
      ok = false;
    }
    return ok ? parsed.payload : null;
  }

  function verifyEntitlement(token, publicKey, verify, now = Date.now()) {
    const p = verifySigned(token, publicKey, verify, "ent");
    if (!p) return null;
    if (!(Number(p.exp) > now)) return null;
    return {
      acc: p.acc,
      role: p.role === "owner" ? "owner" : "player",
      pass: Number(p.pass) > now ? Number(p.pass) : 0,
      grants: Array.isArray(p.grants) ? p.grants.filter((g) => typeof g === "string").slice(0, 200) : [],
      policy: cleanPolicy(p.policy),
      exp: Number(p.exp),
      iat: Number(p.iat) || 0
    };
  }

  // A signed wallet snapshot: { v:1, kind:"wal", acc, rev, coins, keys, skins,
  // weapons, ships, wlv, upg, imp, iat }. It doesn't expire (the newest one the
  // game has seen counts); economy-core.js cleans the contents.
  function verifyWallet(token, publicKey, verify) {
    const p = verifySigned(token, publicKey, verify, "wal");
    if (!p) return null;
    return { ...p, rev: Math.max(0, Math.floor(Number(p.rev) || 0)), iat: Number(p.iat) || 0 };
  }

  // ---------------------------------------------------------------------------
  // Trusted time for the game. The device clock can be turned back (to keep an
  // expired Star Pass, or replay a daily reward), so the game never trusts a
  // time earlier than the newest of: the device clock, the newest clock it has
  // seen before, and the issue time of anything the server signed. Turning the
  // clock back does nothing; turning it forward only moves the game ahead.
  // ---------------------------------------------------------------------------
  function trustedNow(deviceNow, seenMax, signedFloor) {
    const d = Number(deviceNow) || 0;
    return Math.max(d, Number(seenMax) || 0, Number(signedFloor) || 0);
  }

  // Was the clock turned back by more than `slack` ms from what was seen?
  function clockRolledBack(deviceNow, seenMax, slack = 10 * 60 * 1000) {
    return Number(seenMax) - Number(deviceNow) > slack;
  }

  // The owner's item overrides carried in an entitlement ("skin:x": class).
  function cleanPolicy(policy) {
    const out = {};
    if (!policy || typeof policy !== "object") return out;
    let n = 0;
    for (const k of Object.keys(policy)) {
      if (n >= 400) break;
      if (/^(skin|ship):[a-zA-Z0-9_-]{1,32}$/.test(k) && CLASSES.includes(policy[k])) {
        out[k] = policy[k];
        n += 1;
      }
    }
    return out;
  }

  // The bytes the server signs for a payload (the first half of the token).
  function tokenBody(payload) {
    return b64urlEncode(utf8Encode(JSON.stringify(payload)));
  }

  // ---------------------------------------------------------------------------
  // Leaderboard runs. The server measures the run itself (from the ticket it
  // handed out when the run started), so the client can't stretch it.
  // ---------------------------------------------------------------------------
  const MAX_SCORE_PER_SECOND = 4000;
  const SCORE_GRACE = 6000;
  const WAVE_SECONDS = 12; // a wave takes at least 12 seconds (game.js WAVE_MIN)
  // An independent ceiling: however long the run, no wave can realistically pour
  // out more than this. Catches a huge score pinned to a tiny wave count, which
  // the per-second cap alone lets through on a long idle run.
  const MAX_SCORE_PER_WAVE = 120000;

  function plausibleRun(run, serverSeconds) {
    const score = Math.floor(Number(run && run.score));
    const wave = Math.floor(Number(run && run.wave)) || 1;
    const claimed = Math.max(0, Number(run && run.duration) || 0);
    const seconds = Math.max(0, Math.min(claimed || serverSeconds, serverSeconds + 5));
    if (!Number.isFinite(score) || score <= 0) return { ok: false, why: "no score" };
    if (score > seconds * MAX_SCORE_PER_SECOND + SCORE_GRACE) return { ok: false, why: "score too high for the run length" };
    if (wave > 2 + Math.floor(serverSeconds / WAVE_SECONDS)) return { ok: false, why: "wave too high for the run length" };
    if (score > wave * MAX_SCORE_PER_WAVE + SCORE_GRACE) return { ok: false, why: "score too high for the waves cleared" };
    return { ok: true, seconds };
  }

  // Live checkpoints. The game's live score updates during a ticketed run are
  // timed by the server ({ t: seconds since the ticket, s: score, w: wave }).
  // Between two checkpoints the score may grow by at most the top scoring
  // rate for the time between them, and a stretch with no updates (a dropped
  // connection) earns at most BEAT_WINDOW seconds of that. So a big score has
  // to be reported as it grows, in real time, not invented at the end.
  // The client sends a live update about every 1.5s, so a real run is densely
  // checkpointed. A silent stretch (a dropped connection) earns at most
  // BEAT_WINDOW seconds of points no matter how long it lasts, so a score can't
  // be invented during a gap and posted at the end. Kept wide enough (10s) that
  // an ordinary mobile hiccup between updates still passes.
  const BEAT_WINDOW = 10;
  const BEAT_GRACE = 6000;
  // Above this, a run has to have been seen climbing live. An honest high score
  // takes tens of seconds and carries many checkpoints; a forged one posted in a
  // single shot carries none.
  const HIGH_SCORE = 50000;
  const MIN_HIGH_BEATS = 3;

  function checkBeats(beats, run, serverSeconds) {
    const score = Math.floor(Number(run && run.score)) || 0;
    const wave = Math.floor(Number(run && run.wave)) || 1;
    const points = (Array.isArray(beats) ? beats : [])
      .filter((b) => b && Number.isFinite(b.t) && Number.isFinite(b.s) && b.t >= 0 && b.t <= serverSeconds + 5)
      .sort((a, b) => a.t - b.t);
    const liveBeats = points.length; // real checkpoints, before the final total is added
    points.push({ t: Math.max(0, serverSeconds), s: score, w: wave });
    if (score > HIGH_SCORE && liveBeats < MIN_HIGH_BEATS) return { ok: false, why: "not enough live updates for this score" };
    let prevT = 0;
    let prevS = 0;
    for (const p of points) {
      const dt = Math.max(0, p.t - prevT);
      const allowed = Math.min(dt, BEAT_WINDOW) * MAX_SCORE_PER_SECOND + BEAT_GRACE;
      if (p.s - prevS > allowed) return { ok: false, why: `score jumped ${p.s - prevS} in ${Math.round(dt)}s` };
      if ((Number(p.w) || 1) > 2 + Math.floor(p.t / WAVE_SECONDS)) return { ok: false, why: "wave too high at a checkpoint" };
      prevT = p.t;
      prevS = Math.max(prevS, p.s);
    }
    return { ok: true, beats: points.length - 1 };
  }

  // ---------------------------------------------------------------------------
  // Duel rating (Elo). 32 points at stake; half when the rival quit.
  // ---------------------------------------------------------------------------
  function eloUpdate(mine, theirs, outcome, quit) {
    const k = quit ? 16 : 32;
    const expect = 1 / (1 + Math.pow(10, (theirs - mine) / 400));
    const next = Math.round(mine + k * (outcome - expect));
    return Math.max(100, Math.min(4000, next));
  }

  // ---------------------------------------------------------------------------
  // Google Play subscriptions (purchases.subscriptionsv2). Given Google's
  // answer, is the Star Pass on, and until when?
  // ---------------------------------------------------------------------------
  const ENTITLED_STATES = ["SUBSCRIPTION_STATE_ACTIVE", "SUBSCRIPTION_STATE_IN_GRACE_PERIOD", "SUBSCRIPTION_STATE_CANCELED"];

  function passFromPlay(sub, opts = {}) {
    const now = opts.now || Date.now();
    if (!sub || typeof sub !== "object") return { active: false, until: 0, reason: "no data" };
    const state = String(sub.subscriptionState || "");
    const items = Array.isArray(sub.lineItems) ? sub.lineItems : [];
    const line = items.find((li) => li && li.productId === opts.productId);
    if (!line) return { active: false, until: 0, reason: "different product", state };
    const until = Date.parse(line.expiryTime || "") || 0;
    if (opts.accountTag && sub.externalAccountIdentifiers && sub.externalAccountIdentifiers.obfuscatedExternalAccountId && sub.externalAccountIdentifiers.obfuscatedExternalAccountId !== opts.accountTag) {
      return { active: false, until: 0, reason: "bought for another account", state };
    }
    // Canceled still runs to the end of the paid period; expired, on hold,
    // paused, pending and revoked (refunds end in EXPIRED) do not.
    if (!ENTITLED_STATES.includes(state)) return { active: false, until: 0, reason: state || "unknown state", state };
    if (!(until > now)) return { active: false, until: 0, reason: "expired", state };
    return { active: true, until, state, needsAck: sub.acknowledgementState === "ACKNOWLEDGEMENT_STATE_PENDING", test: Boolean(sub.testPurchase) };
  }

  // ---------------------------------------------------------------------------
  // A token bucket: `rate` actions per second, bursts up to `burst`.
  // ---------------------------------------------------------------------------
  function bucket(rate, burst) {
    let tokens = burst;
    let at = Date.now();
    return function take(n = 1, now = Date.now()) {
      tokens = Math.min(burst, tokens + ((now - at) / 1000) * rate);
      at = now;
      if (tokens < n) return false;
      tokens -= n;
      return true;
    };
  }

  return {
    SKIN_CLASS,
    SHIP_CLASS,
    CLASSES,
    itemClass,
    mayUse,
    cleanItemId,
    b64urlEncode,
    b64urlDecode,
    utf8Encode,
    utf8Decode,
    parseToken,
    tokenBody,
    verifySigned,
    verifyEntitlement,
    verifyWallet,
    trustedNow,
    clockRolledBack,
    plausibleRun,
    checkBeats,
    BEAT_WINDOW,
    MAX_SCORE_PER_SECOND,
    eloUpdate,
    passFromPlay,
    bucket
  };
});
