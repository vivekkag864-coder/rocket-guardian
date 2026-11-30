// Rocket Guardian extras: shared rules for the real-world calendar and the
// Boss Forge. The game uses this file in the browser; the server uses the same
// file to check every boss design, so a changed phone can't build an
// impossible boss or a design worth more coins than the rules allow.
(function (root, factory) {
  const api = factory();
  if (typeof module === "object" && module.exports) module.exports = api;
  else root.RGExtrasCore = api;
})(typeof self !== "undefined" ? self : this, function () {
  "use strict";

  // ---------------------------------------------------------------------------
  // Real-world calendar. Dates are the player's own local dates. Lunar
  // festivals move every year, so their days are listed one by one.
  // ---------------------------------------------------------------------------
  const FESTIVALS = [
    { id: "newyear", name: "New Year", greet: "Happy New Year", fixed: "01-01", span: 1, theme: "gold" },
    { id: "republic", name: "Republic Day", greet: "Happy Republic Day", fixed: "01-26", span: 0, theme: "tricolor" },
    { id: "holi", name: "Holi", greet: "Happy Holi", dates: ["2027-03-22", "2028-03-11"], span: 1, theme: "colors" },
    { id: "eid", name: "Eid", greet: "Eid Mubarak", dates: ["2027-03-10"], span: 1, theme: "moon" },
    { id: "independence", name: "Independence Day", greet: "Happy Independence Day", fixed: "08-15", span: 0, theme: "tricolor" },
    { id: "halloween", name: "Halloween", greet: "Happy Halloween", fixed: "10-31", span: 0, theme: "spooky" },
    { id: "diwali", name: "Diwali", greet: "Happy Diwali", dates: ["2026-11-08", "2027-10-29", "2028-10-17", "2029-11-05"], span: 2, theme: "lights" },
    { id: "christmas", name: "Christmas", greet: "Merry Christmas", fixed: "12-25", span: 1, theme: "snow" }
  ];

  function ymd(d) {
    const p = (n) => String(n).padStart(2, "0");
    return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`;
  }
  function dayDiff(a, b) {
    return Math.round((Date.UTC(a.getFullYear(), a.getMonth(), a.getDate()) - Date.UTC(b.getFullYear(), b.getMonth(), b.getDate())) / 864e5);
  }

  function festivalOn(date) {
    for (const f of FESTIVALS) {
      const days = f.fixed ? [`${date.getFullYear()}-${f.fixed}`, `${date.getFullYear() + 1}-${f.fixed}`, `${date.getFullYear() - 1}-${f.fixed}`] : f.dates;
      for (const s of days) {
        const [y, m, d] = s.split("-").map(Number);
        if (Math.abs(dayDiff(date, new Date(y, m - 1, d))) <= f.span) return f;
      }
    }
    return null;
  }

  // 0 in daylight, rising through dusk to 1 at night, falling again at dawn.
  function nightLevel(date) {
    const h = date.getHours() + date.getMinutes() / 60;
    if (h >= 20 || h < 5) return 1;
    if (h >= 18) return (h - 18) / 2;
    if (h < 6) return 6 - h;
    return 0;
  }

  // birthday: "MM-DD" (the year is never asked for or kept)
  function cleanBirthday(s) {
    const m = /^(\d{1,2})-(\d{1,2})$/.exec(String(s || "").trim());
    if (!m) return "";
    const mo = Number(m[1]);
    const d = Number(m[2]);
    const max = [31, 29, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31][mo - 1];
    if (!max || d < 1 || d > max) return "";
    return `${String(mo).padStart(2, "0")}-${String(d).padStart(2, "0")}`;
  }

  function realWorld(date, birthday) {
    const bday = cleanBirthday(birthday);
    const today = ymd(date).slice(5);
    // a Feb 29 birthday is celebrated on Feb 28 in other years
    const leap = bday === "02-29" && today === "02-28" && new Date(date.getFullYear(), 1, 29).getMonth() !== 1;
    return { night: nightLevel(date), festival: festivalOn(date), birthday: Boolean(bday) && (bday === today || leap) };
  }

  // ---------------------------------------------------------------------------
  // Boss Forge. A design is a body (the monster and its attack pattern), a
  // size, one weapon mod, one armour mod and one behaviour (each may be
  // empty), a colour and a name. Every mod is a mutation the game already
  // knows, so a forged boss fights with tested moves. Each part costs power;
  // a design can't go over the budget, so every boss is beatable.
  // ---------------------------------------------------------------------------
  const BODIES = {
    carrier: { name: "Hive Mother", text: "Fires acid spreads and launches drones", cost: 1 },
    splitter: { name: "Shard Hydra", text: "Wide shard fans and snapping bites", cost: 2 },
    beam: { name: "Void Leviathan", text: "A draining laser that heals it", cost: 2 },
    kraken: { name: "Void Kraken", text: "Tentacle sweeps and ink bursts", cost: 2 },
    golem: { name: "Asteroid Golem", text: "Hurls boulders, very tough", cost: 2 },
    phoenix: { name: "Solar Phoenix", text: "Fire rings and dive attacks", cost: 2 },
    titan: { name: "Mecha Titan", text: "Missile racks and a ground slam", cost: 3 },
    dragon: { name: "Galactic Dragon", text: "Flame breath and a sweeping laser", cost: 3 },
    worm: { name: "Abyss Worm", text: "Burrows and lunges at you", cost: 3 },
    brood: { name: "Brood Queen", text: "Webs, venom and spiderlings", cost: 3 }
  };
  // tier = index in the game's boss size classes
  const SIZES = {
    scout: { name: "Scout", tier: 0, cost: 0 },
    warship: { name: "Warship", tier: 1, cost: 1 },
    big: { name: "Big", tier: 2, cost: 2 },
    giant: { name: "Giant", tier: 3, cost: 3 }
  };
  const SLOTS = {
    gun: { name: "Weapon mod", parts: { venomous: { name: "Venom rounds", text: "Every shot poisons", cost: 2 }, frost: { name: "Frost rounds", text: "Shots chill and slow you", cost: 2 }, storm: { name: "Storm caller", text: "Calls lightning down on you", cost: 2 }, vampiric: { name: "Vampire rounds", text: "Heals when its shots hit", cost: 2 }, volatile: { name: "Death burst", text: "Explodes into bullets when it dies", cost: 1 } } },
    armor: { name: "Armour", parts: { armored: { name: "Heavy plating", text: "Takes 30% less damage", cost: 2 }, shielded: { name: "Energy shield", text: "A shield soaks damage first", cost: 2 }, regen: { name: "Nano repair", text: "Heals when you stop hitting it", cost: 2 }, giant: { name: "Titan frame", text: "20% bigger, 30% more hull", cost: 2 } } },
    move: { name: "Behaviour", parts: { swift: { name: "Overdrive engines", text: "Moves and fires faster", cost: 2 }, blink: { name: "Blink drive", text: "Teleports around", cost: 2 }, berserk: { name: "Berserker core", text: "Enrages at 75% hull", cost: 1 }, spawner: { name: "Swarm bay", text: "Keeps calling in minions", cost: 2 } } }
  };
  const BUDGET = 10;
  const HUES = [0, 40, 90, 150, 200, 260, 300, 330];
  const MAX_DESIGNS = 3;
  // coins: the forger earns BOUNTY when a challenger loses, a challenger earns
  // WIN_REWARD for the first win against a design. Both are capped per day.
  const BOUNTY_DAILY = 600;
  const WIN_DAILY = 300;
  const MIN_FIGHT_SECONDS = 25; // the boss arrives ~20 s into a challenge

  function costOf(d) {
    let c = (BODIES[d.body] || { cost: 99 }).cost + (SIZES[d.size] || { cost: 99 }).cost;
    for (const s of Object.keys(SLOTS)) if (d[s]) c += (SLOTS[s].parts[d[s]] || { cost: 99 }).cost;
    return c;
  }

  // Letters and numbers, spaces, and a few marks; nothing that could carry markup.
  function cleanName(s) {
    return String(s || "")
      .replace(/[^A-Za-z0-9 '\-!.]/g, "")
      .replace(/\s+/g, " ")
      .trim()
      .slice(0, 18);
  }

  function cleanDesign(raw) {
    if (!raw || typeof raw !== "object") return { ok: false, error: "No design." };
    const d = {
      body: String(raw.body || ""),
      size: String(raw.size || ""),
      gun: String(raw.gun || ""),
      armor: String(raw.armor || ""),
      move: String(raw.move || ""),
      hue: Number(raw.hue) || 0,
      name: cleanName(raw.name)
    };
    if (!BODIES[d.body]) return { ok: false, error: "Pick a body." };
    if (!SIZES[d.size]) return { ok: false, error: "Pick a size." };
    for (const s of Object.keys(SLOTS)) if (d[s] && !SLOTS[s].parts[d[s]]) return { ok: false, error: `Unknown ${SLOTS[s].name.toLowerCase()}.` };
    if (d.body === "worm" && d.move === "blink") return { ok: false, error: "The Abyss Worm can't blink: it burrows instead." };
    if (d.body === "brood" && d.move === "spawner") return { ok: false, error: "The Brood Queen already hatches her own swarm." };
    if (!HUES.includes(d.hue)) d.hue = 0;
    if (d.name.length < 2) return { ok: false, error: "Give your boss a name (2 to 18 letters)." };
    const cost = costOf(d);
    if (cost > BUDGET) return { ok: false, error: `Over the power budget (${cost} of ${BUDGET}).` };
    return { ok: true, design: d, cost };
  }

  function traitsOf(d) {
    return ["gun", "armor", "move"].map((s) => d[s]).filter(Boolean);
  }

  // A tougher design pays its forger more when it wins.
  function bountyOf(d) {
    return 30 + costOf(d) * 6; // 36 to 90 coins
  }
  function winRewardOf(d) {
    return 20 + costOf(d) * 4; // 24 to 60 coins
  }

  // Share codes: 8 letters/digits without look-alikes (no 0/O, 1/I/L).
  const CODE_CHARS = "ABCDEFGHJKMNPQRSTUVWXYZ23456789";
  function makeCode(randInt) {
    let s = "";
    for (let i = 0; i < 8; i += 1) s += CODE_CHARS[randInt(CODE_CHARS.length)];
    return s;
  }
  function cleanCode(s) {
    const c = String(s || "").toUpperCase().replace(/[^A-Z0-9]/g, "");
    return c.length === 8 && [...c].every((ch) => CODE_CHARS.includes(ch)) ? c : "";
  }
  function showCode(c) {
    return c ? `${c.slice(0, 4)}-${c.slice(4)}` : "";
  }

  return { FESTIVALS, festivalOn, nightLevel, cleanBirthday, realWorld, ymd, BODIES, SIZES, SLOTS, BUDGET, HUES, MAX_DESIGNS, BOUNTY_DAILY, WIN_DAILY, MIN_FIGHT_SECONDS, costOf, cleanDesign, traitsOf, bountyOf, winRewardOf, makeCode, cleanCode, showCode, cleanName };
});
