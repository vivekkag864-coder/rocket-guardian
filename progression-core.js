(function (root, factory) {
  const api = factory();
  if (typeof module === "object" && module.exports) module.exports = api;
  root.StarDefenderProgression = api;
})(typeof globalThis !== "undefined" ? globalThis : this, function () {
  const MS_DAY = 86400000;
  // The game can hand in a trusted clock (game.js trustedNow: never earlier
  // than the newest time the server signed), so turning the device clock back
  // doesn't bring daily missions back. Without it, the device clock.
  function nowMs() {
    const f = typeof globalThis !== "undefined" ? globalThis.StarDefenderClock : null;
    return typeof f === "function" ? f() : Date.now();
  }

  const UPGRADES = [
    { id: "engine", group: "rocket", name: "Engine", stat: "Ship speed", baseCost: 80, step: 55, max: 8, improve: (level) => `+${level * 6}% speed` },
    { id: "fuelTank", group: "rocket", name: "Fuel Tank", stat: "Flight fuel", baseCost: 70, step: 50, max: 8, improve: (level) => `+${level * 8}% fuel` },
    { id: "shield", group: "rocket", name: "Shield", stat: "Rocket health", baseCost: 95, step: 70, max: 8, improve: (level) => `+${level * 10} max health` },
    { id: "booster", group: "rocket", name: "Booster", stat: "Fire rate", baseCost: 120, step: 80, max: 8, improve: (level) => `+${level * 5}% fire speed` },
    { id: "navigation", group: "rocket", name: "Navigation", stat: "Event control", baseCost: 110, step: 75, max: 8, improve: (level) => `+${level * 4}% discovery odds` },
    { id: "cargo", group: "rocket", name: "Cargo Capacity", stat: "Reward storage", baseCost: 90, step: 65, max: 8, improve: (level) => `+${level * 7}% coin rewards` },
    { id: "critOptics", group: "combat", name: "Targeting Optics", stat: "Critical hits", baseCost: 160, step: 95, max: 8, improve: (level) => `${level * 3}% chance of a 2x critical hit` },
    { id: "armor", group: "combat", name: "Reactive Armor", stat: "Damage taken", baseCost: 150, step: 90, max: 8, improve: (level) => `-${level * 4}% damage taken` },
    { id: "nanoRepair", group: "combat", name: "Nano Repair", stat: "Hull regeneration", baseCost: 180, step: 110, max: 8, improve: (level) => `Repairs ${(level * 0.4).toFixed(1)} health per second` },
    { id: "chronoCore", group: "combat", name: "Chrono Capacitor", stat: "Chrono Surge", baseCost: 170, step: 100, max: 8, improve: (level) => `+${level * 8}% surge charge, +${(level * 0.25).toFixed(2)}s surge time` },
    { id: "dashCooler", group: "combat", name: "Dash Coolant", stat: "Dash recharge", baseCost: 130, step: 80, max: 8, improve: (level) => `-${level * 7}% dash cooldown` },
    { id: "tractor", group: "combat", name: "Tractor Beam", stat: "Pickup reach", baseCost: 120, step: 75, max: 8, improve: (level) => `Pickups drift in from ${50 + level * 25}m, +${level * 6}% power-up time` },
    { id: "salvage", group: "combat", name: "Salvage Drone", stat: "Drops & fuel cells", baseCost: 140, step: 85, max: 8, improve: (level) => `+${level * 2}% drop chance, ${10 + level * 3}% of drops are fuel cells` }
  ];

  const RARITY_REWARD = {
    Common: { xp: 25, coins: 25 },
    Rare: { xp: 70, coins: 60 },
    Epic: { xp: 160, coins: 130 },
    Legendary: { xp: 380, coins: 320 }
  };
  const RARITY_WEIGHT = { Common: 50, Rare: 28, Epic: 14, Legendary: 6 };
  const SECTOR_NAMES = ["Azure Nebula", "Crimson Expanse", "Emerald Drift", "Void Rift"];

  // The Star Atlas: six objects to find in each sector. `art` picks the
  // illustration, `colors` tint it.
  const DISCOVERIES = [
    { id: "moon", name: "Silver Moon", type: "Moon", rarity: "Common", sector: 0, art: "moon", colors: ["#dfe8f5", "#8c9bb5", "#4b5878"], lore: "A cratered moon that glows silver in the nebula light. Every pilot's first postcard." },
    { id: "satellite", name: "Lost Satellite", type: "Satellite", rarity: "Common", sector: 0, art: "satellite", colors: ["#d6e4f5", "#63d7ff", "#ffd56a"], lore: "Still beeping a weather report for a planet that moved out of range a century ago." },
    { id: "station", name: "Orion Station", type: "Space Station", rarity: "Rare", sector: 0, art: "station", colors: ["#cfe2ff", "#63d7ff", "#ff8a5c"], lore: "The defence fleet's forward base. Its ring spins once every ninety seconds." },
    { id: "glacier-comet", name: "Glacier Comet", type: "Comet", rarity: "Rare", sector: 0, art: "comet", colors: ["#e8fdff", "#9ff4ff", "#3a8bff"], lore: "A mountain of ancient ice with a tail three million kilometres long." },
    { id: "nebula-whale", name: "Nebula Whale", type: "Space Creature", rarity: "Epic", sector: 0, art: "whale", colors: ["#9fc8ff", "#5c6bff", "#e8fdff"], lore: "A gentle giant that drifts between gas clouds, singing in radio waves." },
    { id: "quantum-star", name: "Quantum Star", type: "Rare Cosmic Object", rarity: "Legendary", sector: 0, art: "pulsar", colors: ["#ffffff", "#9ff4ff", "#b489ff"], lore: "A star that is in two places at once. Instruments disagree about which one is real." },
    { id: "red-dwarf", name: "Red Dwarf", type: "Star", rarity: "Common", sector: 1, art: "star", colors: ["#ffd0a0", "#ff5c3a", "#8a1a10"], lore: "Small, cool and stubborn. It will outlive every other star in the sector." },
    { id: "ember-rock", name: "Ember Asteroid", type: "Asteroid", rarity: "Common", sector: 1, art: "asteroid", colors: ["#ffd8b0", "#c0663a", "#5a2410"], lore: "Solar flares keep this rock red hot. Its cracks glow like a dying campfire." },
    { id: "mars", name: "Mars Horizon", type: "Planet", rarity: "Rare", sector: 1, art: "planet", colors: ["#ff9a6a", "#c2502e", "#5a1e12"], lore: "Rust-red deserts and dust storms the size of continents. The colonists call it home." },
    { id: "derelict", name: "Derelict Freighter", type: "Wreck", rarity: "Rare", sector: 1, art: "wreck", colors: ["#c9b8a8", "#6a5a50", "#ff8a3c"], lore: "A cargo hauler cracked open by a flare. Its hold is still full of frozen mangoes." },
    { id: "phoenix-flare", name: "Phoenix Flare", type: "Solar Event", rarity: "Epic", sector: 1, art: "flare", colors: ["#fff2a8", "#ff8a3c", "#ff3a5c"], lore: "A solar eruption shaped like spread wings. It appears for only a few minutes each year." },
    { id: "ancient-craft", name: "Ancient Spacecraft", type: "Alien Object", rarity: "Legendary", sector: 1, art: "craft", colors: ["#ffe9a8", "#c98a1a", "#2a1a08"], lore: "Older than the Sun. Its golden hull hums when a pilot flies close." },
    { id: "jade-moon", name: "Jade Moon", type: "Moon", rarity: "Common", sector: 2, art: "moon", colors: ["#c8ffe0", "#4fc48a", "#1a5a3a"], lore: "Its green glow comes from crystals that grow a centimetre a year." },
    { id: "spore-cloud", name: "Spore Cloud", type: "Nebula", rarity: "Common", sector: 2, art: "nebula", colors: ["#d4ff6a", "#72ff9f", "#2fd6c3"], lore: "A drifting cloud of living spores. Harmless, but it makes the sensors sneeze." },
    { id: "ringed-giant", name: "Ringed Giant", type: "Planet", rarity: "Rare", sector: 2, art: "ringed", colors: ["#e0f5c8", "#7ab86a", "#2a5a3a"], lore: "A gas giant wearing seven rings of emerald ice." },
    { id: "seed-vault", name: "Seed Vault", type: "Space Station", rarity: "Rare", sector: 2, art: "vault", colors: ["#d8ffe8", "#2fd6c3", "#ffd56a"], lore: "A sealed ark carrying the seeds of a million plants, waiting for a new world." },
    { id: "alien-signal", name: "Alien Signal", type: "Alien Object", rarity: "Epic", sector: 2, art: "signal", colors: ["#9fffcf", "#2fd6c3", "#ffffff"], lore: "A beacon repeating the same prime numbers. Nobody has answered it. Yet." },
    { id: "living-planet", name: "Living Planet", type: "Planet", rarity: "Legendary", sector: 2, art: "living", colors: ["#72ff9f", "#2f8bff", "#1a4a3a"], lore: "Its forests move. Its oceans breathe. Some say it waves at passing ships." },
    { id: "dark-shard", name: "Dark Matter Shard", type: "Anomaly", rarity: "Common", sector: 3, art: "crystal", colors: ["#d8b3ff", "#7a4aff", "#1a0a3a"], lore: "A sliver of matter that weighs more than a mountain and casts no shadow." },
    { id: "echo-probe", name: "Echo Probe", type: "Satellite", rarity: "Common", sector: 3, art: "probe", colors: ["#e0d8ff", "#b489ff", "#ff5cf0"], lore: "A probe lost in the Rift. It keeps sending messages that arrive before they were sent." },
    { id: "twin-pulsars", name: "Twin Pulsars", type: "Star", rarity: "Rare", sector: 3, art: "twins", colors: ["#ffffff", "#5c6bff", "#ff5cf0"], lore: "Two dead stars locked in a dance, ticking like a cosmic clock." },
    { id: "ghost-station", name: "Ghost Station", type: "Space Station", rarity: "Rare", sector: 3, art: "ghost", colors: ["#c8d0ff", "#6a5aff", "#9ff4ff"], lore: "Abandoned in a hurry. Its lights still switch on when someone docks." },
    { id: "wormhole", name: "Blue Wormhole", type: "Cosmic Event", rarity: "Epic", sector: 3, art: "wormhole", colors: ["#9ff4ff", "#3a6bff", "#ffffff"], lore: "A tunnel through space. Light that goes in comes out last Tuesday." },
    { id: "heart-of-void", name: "Heart of the Void", type: "Black Hole", rarity: "Legendary", sector: 3, art: "blackhole", colors: ["#ffb36a", "#ff5cf0", "#000000"], lore: "The black hole at the centre of the Rift. Even the bravest pilots only look from far away." }
  ].map((item) => ({ ...item, reward: { ...RARITY_REWARD[item.rarity] } }));

  // Completing every object in a sector pays a set bonus.
  const DISCOVERY_SETS = SECTOR_NAMES.map((name, sector) => ({ sector, name, title: ["Azure Cartographer", "Flare Chaser", "Emerald Botanist", "Void Walker"][sector], reward: { coins: 600 + sector * 250, xp: 300 + sector * 120 } }));

  // ---------------------------------------------------------------------------
  // Star Catalog: 10,000 objects. The first 24 are the hand-made landmarks above;
  // the rest are generated from their catalog number, so only a bitset is saved.
  // ---------------------------------------------------------------------------
  const ATLAS_SIZE = 10000;
  const LANDMARKS = DISCOVERIES.length;
  const REGIONS_PER_SECTOR = 25;
  const REGION_SIZE = 100;
  const CATALOG_REWARD = {
    Common: { xp: 4, coins: 6 },
    Rare: { xp: 10, coins: 15 },
    Epic: { xp: 25, coins: 40 },
    Legendary: { xp: 60, coins: 120 }
  };
  const ART_BY_RARITY = {
    Common: ["moon", "asteroid", "star", "planet", "satellite", "nebula", "crystal", "comet", "moon", "planet"],
    Rare: ["station", "ringed", "planet", "comet", "wreck", "vault", "probe", "ghost", "nebula"],
    Epic: ["whale", "signal", "flare", "wormhole", "ringed", "twins", "crystal", "craft"],
    Legendary: ["pulsar", "blackhole", "craft", "living", "whale", "wormhole", "twins"]
  };
  const ART_TYPE = { moon: "Moon", planet: "Planet", ringed: "Ringed Planet", living: "Living World", star: "Star", pulsar: "Pulsar", twins: "Binary Star", comet: "Comet", asteroid: "Asteroid", crystal: "Crystal", nebula: "Nebula", flare: "Solar Event", wormhole: "Wormhole", blackhole: "Black Hole", whale: "Space Creature", signal: "Signal", craft: "Alien Relic", satellite: "Satellite", probe: "Probe", station: "Station", vault: "Space Ark", ghost: "Derelict Station", wreck: "Wreck" };
  const SECTOR_HUE = [205, 12, 150, 272];
  const SYL = ["ar", "bel", "cor", "dra", "el", "fen", "gal", "hel", "is", "jor", "ka", "lum", "mir", "nov", "or", "pra", "quin", "ra", "sol", "tar", "ul", "vex", "wyn", "xan", "yor", "zel", "ae", "ion", "ys", "eth", "os", "ur", "an", "ti", "ve", "ro"];
  const GREEK = ["Alpha", "Beta", "Gamma", "Delta", "Epsilon", "Zeta", "Eta", "Theta", "Iota", "Kappa", "Lambda", "Sigma", "Tau", "Omega"];
  const ROMAN = ["I", "II", "III", "IV", "V", "VI", "VII", "VIII"];
  const CREATURE = ["Star Whale", "Void Ray", "Nebula Jelly", "Comet Eel", "Sky Leviathan", "Solar Moth", "Ice Manta", "Dust Serpent"];
  const CREATURE_ADJ = ["Drifting", "Glowing", "Singing", "Ancient", "Silver", "Shy", "Wandering", "Sleeping"];
  const LORE = {
    moon: ["{name} circles a quiet world in the {sector}, its craters full of old ice.", "Pilots use {name} as a waypoint: its pale glow is easy to spot.", "A small moon with a long shadow. Scans show caves under {name}'s crust."],
    planet: ["{name} is wrapped in storms that never stop.", "A rocky world in the {sector}. {name}'s nights last eleven days.", "Seen from orbit, {name} looks like marbled glass."],
    ringed: ["{name} wears rings of ice and dust wider than its own sky.", "The rings of {name} sing on radio when the solar wind blows."],
    living: ["{name} is alive: its forests drift and its seas breathe.", "Something on {name} waves back at passing ships."],
    star: ["{name} burns steady and calm, an anchor of the {sector}.", "An old star near the end of its life. {name} still gives warmth to three planets."],
    pulsar: ["{name} spins hundreds of times a second, ticking like a clock.", "The beams of {name} sweep the {sector} like a lighthouse."],
    twins: ["{name} is two stars locked in a dance, never apart.", "The twin suns of {name} trade fire every few hours."],
    comet: ["{name} returns every few centuries, trailing ice and light.", "A comet with a blue tail. {name} smells of frost, say the miners."],
    asteroid: ["{name} tumbles slowly, rich with metal.", "A rock older than the planets. {name} carries ancient dust."],
    crystal: ["{name} grows a little each year, humming at a single note.", "Crystals like {name} bend light into strange colours."],
    nebula: ["{name} is a cloud where new stars are born.", "Ships drift through {name} slowly, to admire the colours."],
    flare: ["{name} erupts from a star's surface in a burst of wings of fire.", "A solar storm big enough to swallow worlds. {name} fades in minutes."],
    wormhole: ["{name} is a tunnel through space. Nobody knows where it ends.", "Light falls into {name} and comes out yesterday."],
    blackhole: ["{name} bends space around it. Even light can't leave.", "The pull of {name} is felt across the whole {sector}."],
    whale: ["A gentle giant of the {sector}, it sings in radio waves.", "It drifts between the stars and follows ships out of curiosity."],
    signal: ["{name} repeats the same pattern over and over. Is someone calling?", "A signal from deep space. Its source has never been found."],
    craft: ["{name} was built by someone, long before humans.", "Its golden hull hums when a pilot flies near {name}."],
    satellite: ["{name} still sends weather reports for a planet that moved away.", "An old relay satellite, patched together many times."],
    probe: ["{name} has been flying for centuries, still reporting home.", "A lost probe that keeps sending pictures of the {sector}."],
    station: ["{name} is a trading post where pilots swap stories.", "The lights of {name} never go out."],
    vault: ["{name} carries seeds and memories to a new world.", "A sealed ark. {name}'s gardens still grow inside."],
    ghost: ["{name} was abandoned in a hurry. Its lights still switch on.", "Nobody lives on {name}, but the coffee is still warm."],
    wreck: ["{name} was cracked open by a flare. Its cargo is still frozen inside.", "A broken freighter. The crew left a note: back soon."]
  };

  function chash(n) {
    let h = (n * 2654435761) >>> 0;
    h ^= h >>> 15;
    h = Math.imul(h, 2246822519) >>> 0;
    h ^= h >>> 13;
    h = Math.imul(h, 3266489917) >>> 0;
    return (h ^ (h >>> 16)) >>> 0;
  }

  function crand(seed) {
    let a = seed >>> 0;
    return () => {
      a = (a + 0x6d2b79f5) >>> 0;
      let t = a;
      t = Math.imul(t ^ (t >>> 15), t | 1);
      t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  }

  function sectorOf(i) {
    return i < LANDMARKS ? DISCOVERIES[i].sector : (i - LANDMARKS) % 4;
  }

  function rarityOf(i) {
    if (i < LANDMARKS) return DISCOVERIES[i].rarity;
    const roll = (chash(i + 7919) % 1000) / 1000;
    return roll < 0.03 ? "Legendary" : roll < 0.13 ? "Epic" : roll < 0.38 ? "Rare" : "Common";
  }

  function hsl(h, s, l) {
    s /= 100;
    l /= 100;
    const k = (n) => (n + h / 30) % 12;
    const a = s * Math.min(l, 1 - l);
    const f = (n) => Math.round(255 * (l - a * Math.max(-1, Math.min(k(n) - 3, Math.min(9 - k(n), 1)))));
    return `#${[f(0), f(8), f(4)].map((v) => v.toString(16).padStart(2, "0")).join("")}`;
  }

  function cap(text) {
    return text.charAt(0).toUpperCase() + text.slice(1);
  }

  const catalogCache = new Map();
  function catalogItem(i) {
    if (i < LANDMARKS) return { ...DISCOVERIES[i], index: i, code: `SD-${String(i + 1).padStart(5, "0")}`, landmark: true };
    if (catalogCache.has(i)) return catalogCache.get(i);
    const rand = crand(chash(i));
    const sector = sectorOf(i);
    const rarity = rarityOf(i);
    const arts = ART_BY_RARITY[rarity];
    const art = arts[Math.floor(rand() * arts.length)];
    const pick = (list) => list[Math.floor(rand() * list.length)];
    const s1 = pick(SYL);
    let s2 = pick(SYL);
    if (s2 === s1) s2 = SYL[(SYL.indexOf(s1) + 7) % SYL.length];
    const word = cap(s1 + s2 + (rand() < 0.35 ? pick(SYL) : ""));
    const num = 10 + Math.floor(rand() * 9900);
    let name;
    switch (art) {
      case "planet": case "ringed": name = rand() < 0.5 ? `${word}-${num} ${"bcdef"[Math.floor(rand() * 5)]}` : `${word} ${rand() < 0.4 ? "Prime" : pick(ROMAN)}`; break;
      case "living": name = `${word}, the Living World`; break;
      case "moon": name = rand() < 0.5 ? `${word} ${pick(ROMAN)}` : `Moon of ${word}`; break;
      case "star": case "pulsar": name = rand() < 0.6 ? `${pick(GREEK)} ${word}is` : `SD-${num}`; break;
      case "twins": name = `${word} Twins`; break;
      case "comet": name = `Comet ${word}`; break;
      case "asteroid": name = `${num} ${word}`; break;
      case "crystal": name = `${word} Shard`; break;
      case "nebula": name = rand() < 0.5 ? `${word} Nebula` : `${word} Cloud`; break;
      case "flare": name = `${word} Flare`; break;
      case "wormhole": name = `${word} Gate`; break;
      case "blackhole": name = `${word} Abyss`; break;
      case "whale": name = `${pick(CREATURE_ADJ)} ${pick(CREATURE)}`; break;
      case "signal": name = `Signal ${word.slice(0, 3).toUpperCase()}-${num}`; break;
      case "craft": name = `${word} Relic`; break;
      case "satellite": name = `Satellite ${word.slice(0, 2).toUpperCase()}-${num}`; break;
      case "probe": name = `${word} Probe`; break;
      case "station": name = `${word} Station`; break;
      case "vault": name = `Ark ${word}`; break;
      case "ghost": name = `Ghost of ${word}`; break;
      default: name = `Wreck of the ${word}`;
    }
    const hue = (SECTOR_HUE[sector] + (rand() - 0.5) * 120 + 360) % 360;
    const colors = [hsl(hue, 80, 86), hsl(hue, 70, 58), hsl((hue + 25) % 360, 60, 22)];
    const lore = pick(LORE[art] || LORE.planet).replace(/\{name\}/g, name).replace(/\{sector\}/g, SECTOR_NAMES[sector]);
    const item = { id: `c${i}`, index: i, code: `SD-${String(i + 1).padStart(5, "0")}`, name, type: ART_TYPE[art] || "Object", rarity, sector, art, colors, lore, reward: { ...CATALOG_REWARD[rarity] }, landmark: false };
    catalogCache.set(i, item);
    return item;
  }

  function bitsFromHex(hex, size) {
    const bytes = new Uint8Array(Math.ceil(size / 8));
    const text = typeof hex === "string" ? hex : "";
    for (let i = 0; i < bytes.length && i * 2 + 1 < text.length; i += 1) bytes[i] = parseInt(text.substr(i * 2, 2), 16) || 0;
    return bytes;
  }

  function bitsToHex(bytes) {
    let out = "";
    for (const b of bytes) out += b.toString(16).padStart(2, "0");
    return out.replace(/(00)+$/, "");
  }

  const bitCache = { hex: null, bytes: null };
  function atlasBits(progress) {
    const hex = progress.atlas || "";
    if (bitCache.hex !== hex) {
      bitCache.hex = hex;
      bitCache.bytes = bitsFromHex(hex, ATLAS_SIZE);
    }
    return bitCache.bytes;
  }

  function isFound(progress, i) {
    const b = atlasBits(progress);
    return (b[i >> 3] & (1 << (i & 7))) !== 0;
  }

  function atlasCounts(progress) {
    const b = atlasBits(progress);
    const out = { total: 0, byRarity: { Common: 0, Rare: 0, Epic: 0, Legendary: 0 }, bySector: [0, 0, 0, 0], rarityTotals: { Common: 0, Rare: 0, Epic: 0, Legendary: 0 } };
    for (let i = 0; i < ATLAS_SIZE; i += 1) {
      const r = rarityOf(i);
      out.rarityTotals[r] += 1;
      if (b[i >> 3] & (1 << (i & 7))) {
        out.total += 1;
        out.byRarity[r] += 1;
        out.bySector[sectorOf(i)] += 1;
      }
    }
    return out;
  }

  function discoverIndex(progress, i, now = nowMs()) {
    if (!(i >= 0 && i < ATLAS_SIZE)) return { ok: false, reason: "missing", progress };
    if (isFound(progress, i)) return { ok: false, reason: "already_discovered", progress };
    if (i < LANDMARKS) {
      const res = discover(progress, DISCOVERIES[i].id, now);
      return res.ok ? { ...res, index: i, item: catalogItem(i) } : res;
    }
    const bytes = atlasBits(progress).slice();
    bytes[i >> 3] |= 1 << (i & 7);
    const item = catalogItem(i);
    const recent = [i, ...(progress.atlasNew || [])].slice(0, 300);
    return { ok: true, index: i, item, reward: item.reward, progress: { ...progress, atlas: bitsToHex(bytes), atlasNew: recent, atlasTotal: (progress.atlasTotal || 0) + 1 } };
  }

  // What does the pilot find next? Mostly common things from the sector they
  // are in; `luck` (0-1) shifts the odds toward rare ones.
  function pickCatalog(progress, sector = 0, rand = Math.random, luck = 0) {
    const haveLandmarks = new Set(progress.discoveries || []);
    const landmarkLeft = DISCOVERIES.filter((d) => d.sector === sector && !haveLandmarks.has(d.id));
    if (landmarkLeft.length && rand() < 0.05 + luck * 0.1) {
      const lm = pickDiscovery(progress.discoveries, sector, rand);
      if (lm) return DISCOVERIES.indexOf(lm);
    }
    const roll = rand() * (1 - luck * 0.5);
    const want = roll < 0.03 + luck * 0.05 ? "Legendary" : roll < 0.14 + luck * 0.1 ? "Epic" : roll < 0.4 ? "Rare" : "Common";
    const perSector = Math.floor((ATLAS_SIZE - LANDMARKS - sector - 1) / 4) + 1;
    for (let tries = 0; tries < 60; tries += 1) {
      const k = Math.floor(rand() * perSector);
      const i = LANDMARKS + k * 4 + sector;
      if (i >= ATLAS_SIZE || isFound(progress, i)) continue;
      if (tries < 45 && rarityOf(i) !== want) continue;
      return i;
    }
    const start = Math.floor(rand() * perSector);
    for (let n = 0; n < perSector; n += 1) {
      const i = LANDMARKS + ((start + n) % perSector) * 4 + sector;
      if (i < ATLAS_SIZE && !isFound(progress, i)) return i;
    }
    for (let i = LANDMARKS; i < ATLAS_SIZE; i += 1) if (!isFound(progress, i)) return i;
    return null;
  }

  // Each sector's catalog is split into 25 regions of 100 objects.
  function regionIndices(sector, region) {
    const out = [];
    for (let k = region * REGION_SIZE; k < (region + 1) * REGION_SIZE; k += 1) {
      const i = LANDMARKS + k * 4 + sector;
      if (i < ATLAS_SIZE) out.push(i);
    }
    return out;
  }

  function regionReward(sector, region) {
    return { coins: 300 + region * 20 + sector * 40, xp: 150 + region * 10 };
  }

  function regionStatus(progress, sector, region) {
    const list = regionIndices(sector, region);
    const found = list.filter((i) => isFound(progress, i)).length;
    const claimedBits = bitsFromHex(progress.atlasRegions, 4 * REGIONS_PER_SECTOR);
    const id = sector * REGIONS_PER_SECTOR + region;
    return { sector, region, found, total: list.length, complete: found === list.length, claimed: (claimedBits[id >> 3] & (1 << (id & 7))) !== 0, reward: regionReward(sector, region) };
  }

  function claimRegion(progress, sector, region) {
    const st = regionStatus(progress, sector, region);
    if (!st.complete) return { ok: false, reason: "not_complete", progress };
    if (st.claimed) return { ok: false, reason: "already_claimed", progress };
    const bits = bitsFromHex(progress.atlasRegions, 4 * REGIONS_PER_SECTOR);
    const id = sector * REGIONS_PER_SECTOR + region;
    bits[id >> 3] |= 1 << (id & 7);
    return { ok: true, reward: st.reward, progress: { ...progress, atlasRegions: bitsToHex(bits) } };
  }

  const ACHIEVEMENTS = [
    { id: "first-launch", name: "First Launch", target: 1, metric: "flights", reward: { xp: 20, coins: 15 } },
    { id: "reach-moon", name: "Reach the Moon", target: 3000, metric: "altitude", reward: { xp: 60, coins: 35 } },
    { id: "reach-mars", name: "Reach Mars", target: 9000, metric: "altitude", reward: { xp: 150, coins: 90 } },
    { id: "hundred-flights", name: "100 Successful Flights", target: 100, metric: "flights", reward: { xp: 500, coins: 420 } },
    { id: "legendary-discovery", name: "Legendary Discovery", target: 1, metric: "legendaryDiscoveries", reward: { xp: 260, coins: 180 } },
    { id: "perfect-flight", name: "Perfect Flight", target: 1, metric: "perfectFlights", reward: { xp: 220, coins: 160 } },
    { id: "million-point", name: "Million Point Flight", target: 1000000, metric: "score", reward: { xp: 1000, coins: 900 } },
    { id: "master-explorer", name: "Master Explorer", target: DISCOVERIES.length, metric: "discoveries", reward: { xp: 800, coins: 700 } },
    { id: "arsenal", name: "Arsenal", target: 10, metric: "gunsOwned", reward: { xp: 240, coins: 220 } },
    { id: "fashion-fleet", name: "Gun Collector", target: 25, metric: "gunsOwned", reward: { xp: 240, coins: 220 } },
    { id: "challenger", name: "Challenger", target: 4, metric: "challengesCleared", reward: { xp: 320, coins: 300 } },
    { id: "mythic-pilot", name: "Challenge Master", target: 8, metric: "challengesCleared", reward: { xp: 700, coins: 600 } },
    { id: "atlas-100", name: "Stargazer", target: 100, metric: "atlasTotal", reward: { xp: 300, coins: 400 } },
    { id: "atlas-1000", name: "Cartographer", target: 1000, metric: "atlasTotal", reward: { xp: 1500, coins: 2500 } },
    { id: "atlas-10000", name: "Keeper of the Stars", target: 10000, metric: "atlasTotal", reward: { xp: 8000, coins: 20000 } },
    { id: "board-50", name: "Mission Runner", target: 50, metric: "boardMissions", reward: { xp: 400, coins: 500 } },
    { id: "board-250", name: "Mission Veteran", target: 250, metric: "boardMissions", reward: { xp: 1200, coins: 2000 } },
    { id: "board-1000", name: "Mission Legend", target: 1000, metric: "boardMissions", reward: { xp: 5000, coins: 10000 } },
    { id: "px-gestures", name: "Gesture Master", target: 3, metric: "paradoxGestures", reward: { xp: 150, coins: 200 } },
    { id: "px-forms-3", name: "Shapeshifter", target: 3, metric: "paradoxForms", reward: { xp: 300, coins: 400 } },
    { id: "px-forms-6", name: "Master of Paradox", target: 6, metric: "paradoxForms", reward: { xp: 900, coins: 1200 } },
    { id: "px-combos", name: "World Weaver", target: 11, metric: "paradoxCombos", reward: { xp: 700, coins: 900 } },
    { id: "px-missions", name: "Galaxy Guardian", target: 3, metric: "paradoxMissions", reward: { xp: 500, coins: 600 } }
  ];

  const MISSION_TYPES = [
    { id: "altitude", label: "Reach {target} altitude", metric: "altitude", base: 2200, step: 550, reward: { xp: 70, coins: 45 } },
    { id: "coins", label: "Collect {target} coins", metric: "coinsCollected", base: 6, step: 3, reward: { xp: 55, coins: 55 } },
    { id: "dodges", label: "Dodge {target} asteroids", metric: "asteroidsDodged", base: 4, step: 2, reward: { xp: 65, coins: 40 } },
    { id: "fuel", label: "Finish with {target}% fuel", metric: "fuelLeft", base: 28, step: 4, reward: { xp: 80, coins: 50 } },
    { id: "discover", label: "Make {target} discovery", metric: "discoveries", base: 1, step: 0, reward: { xp: 95, coins: 65 } }
  ];

  function todayKey(now = nowMs()) {
    return new Date(now).toISOString().slice(0, 10);
  }

  function weekKey(now = nowMs()) {
    const date = new Date(now);
    const oneJan = new Date(Date.UTC(date.getUTCFullYear(), 0, 1));
    const week = Math.ceil((((date - oneJan) / MS_DAY) + oneJan.getUTCDay() + 1) / 7);
    return `${date.getUTCFullYear()}-W${String(week).padStart(2, "0")}`;
  }

  function ensureProgression(input = {}, now = nowMs()) {
    const progress = input && typeof input === "object" ? input : {};
    const safe = {
      xp: Number.isInteger(progress.xp) ? progress.xp : 0,
      flights: Number.isInteger(progress.flights) ? progress.flights : 0,
      perfectFlights: Number.isInteger(progress.perfectFlights) ? progress.perfectFlights : 0,
      bestAltitude: Number.isInteger(progress.bestAltitude) ? progress.bestAltitude : 0,
      longestDistance: Number.isInteger(progress.longestDistance) ? progress.longestDistance : 0,
      fastestMission: Number.isFinite(progress.fastestMission) ? progress.fastestMission : 0,
      bestFuelEfficiency: Number.isInteger(progress.bestFuelEfficiency) ? progress.bestFuelEfficiency : 0,
      discoveries: Array.isArray(progress.discoveries) ? progress.discoveries.filter((id) => DISCOVERIES.some((item) => item.id === id)) : [],
      discoveredAt: progress.discoveredAt && typeof progress.discoveredAt === "object" ? progress.discoveredAt : {},
      atlasSets: progress.atlasSets && typeof progress.atlasSets === "object" ? progress.atlasSets : {},
      atlasSeen: Array.isArray(progress.atlasSeen) ? progress.atlasSeen : [],
      atlas: typeof progress.atlas === "string" ? progress.atlas.slice(0, ATLAS_SIZE / 4) : "",
      atlasNew: Array.isArray(progress.atlasNew) ? progress.atlasNew.filter((i) => Number.isInteger(i)).slice(0, 300) : [],
      atlasRegions: typeof progress.atlasRegions === "string" ? progress.atlasRegions.slice(0, 26) : "",
      atlasTotal: 0,
      upgrades: progress.upgrades && typeof progress.upgrades === "object" ? progress.upgrades : {},
      achievements: progress.achievements && typeof progress.achievements === "object" ? progress.achievements : {},
      daily: progress.daily && progress.daily.key === todayKey(now) ? progress.daily : generateDailyMissions(now),
      weekly: progress.weekly && progress.weekly.key === weekKey(now) ? progress.weekly : generateWeeklyChallenge(now)
    };
    for (const upgrade of UPGRADES) safe.upgrades[upgrade.id] = clampInt(safe.upgrades[upgrade.id], 0, upgrade.max);
    // Landmarks found before the catalog existed get their catalog bit.
    const bytes = bitsFromHex(safe.atlas, ATLAS_SIZE);
    for (const id of safe.discoveries) {
      const i = DISCOVERIES.findIndex((d) => d.id === id);
      if (i >= 0) bytes[i >> 3] |= 1 << (i & 7);
    }
    safe.atlas = bitsToHex(bytes);
    let total = 0;
    for (const b of bytes) {
      let v = b;
      while (v) {
        total += v & 1;
        v >>= 1;
      }
    }
    safe.atlasTotal = total;
    return safe;
  }

  function generateDailyMissions(now = nowMs()) {
    const key = todayKey(now);
    const day = Number(key.replace(/-/g, ""));
    const picked = [day % MISSION_TYPES.length, (day + 2) % MISSION_TYPES.length, (day + 4) % MISSION_TYPES.length];
    return {
      key,
      missions: picked.map((index, slot) => {
        const type = MISSION_TYPES[index];
        const target = type.base + type.step * ((day + slot) % 5);
        return {
          id: `${type.id}-${key}-${slot}`,
          title: type.label.replace("{target}", target),
          metric: type.metric,
          target,
          progress: 0,
          claimed: false,
          reward: { xp: type.reward.xp + slot * 15, coins: type.reward.coins + slot * 12 }
        };
      })
    };
  }

  function generateWeeklyChallenge(now = nowMs()) {
    return {
      key: weekKey(now),
      title: "Weekly Explorer Cup",
      metric: "score",
      target: 25000,
      progress: 0,
      claimed: false,
      reward: { xp: 650, coins: 520, special: "Cup Badge" }
    };
  }

  function updateMissions(daily, stats) {
    return {
      ...daily,
      missions: daily.missions.map((mission) => ({
        ...mission,
        progress: Math.max(mission.progress || 0, clampInt(stats[mission.metric], 0, 999999999))
      }))
    };
  }

  function claimMission(daily, id) {
    const mission = daily.missions.find((item) => item.id === id);
    if (!mission) return { ok: false, reason: "missing_mission", daily };
    if (mission.claimed) return { ok: false, reason: "already_claimed", daily };
    if ((mission.progress || 0) < mission.target) return { ok: false, reason: "not_complete", daily };
    return {
      ok: true,
      reward: mission.reward,
      daily: { ...daily, missions: daily.missions.map((item) => item.id === id ? { ...item, claimed: true } : item) }
    };
  }

  function upgradeCost(upgrade, level) {
    return upgrade.baseCost + upgrade.step * level + Math.floor(level * level * 18);
  }

  function buyUpgrade(progress, id, coins) {
    const upgrade = UPGRADES.find((item) => item.id === id);
    if (!upgrade) return { ok: false, reason: "missing_upgrade", progress, coins };
    const level = clampInt(progress.upgrades[id], 0, upgrade.max);
    if (level >= upgrade.max) return { ok: false, reason: "max_level", progress, coins };
    const cost = upgradeCost(upgrade, level);
    if (coins < cost) return { ok: false, reason: "not_enough_coins", progress, coins };
    return { ok: true, progress: { ...progress, upgrades: { ...progress.upgrades, [id]: level + 1 } }, coins: coins - cost };
  }

  function discover(progress, id, now = nowMs()) {
    const item = DISCOVERIES.find((entry) => entry.id === id);
    if (!item) return { ok: false, reason: "missing_discovery", progress };
    if (progress.discoveries.includes(id)) return { ok: false, reason: "already_discovered", progress };
    const discoveredAt = { ...(progress.discoveredAt || {}), [id]: now };
    const index = DISCOVERIES.indexOf(item);
    const bytes = bitsFromHex(progress.atlas, ATLAS_SIZE);
    bytes[index >> 3] |= 1 << (index & 7);
    return { ok: true, item, reward: item.reward, progress: { ...progress, discoveries: [...progress.discoveries, id], discoveredAt, atlas: bitsToHex(bytes), atlasTotal: (progress.atlasTotal || 0) + 1 } };
  }

  // Choose what a pilot finds: mostly undiscovered objects of the sector they
  // are flying in, weighted by rarity, sometimes one from another sector.
  function pickDiscovery(found, sector = 0, rand = Math.random) {
    const have = new Set(found || []);
    const left = DISCOVERIES.filter((item) => !have.has(item.id));
    if (!left.length) return null;
    const here = left.filter((item) => item.sector === sector);
    const pool = here.length && rand() > 0.15 ? here : left;
    const total = pool.reduce((sum, item) => sum + RARITY_WEIGHT[item.rarity], 0);
    let roll = rand() * total;
    for (const item of pool) {
      roll -= RARITY_WEIGHT[item.rarity];
      if (roll <= 0) return item;
    }
    return pool[pool.length - 1];
  }

  function atlasSets(progress) {
    const have = new Set(progress.discoveries || []);
    return DISCOVERY_SETS.map((set) => {
      const items = DISCOVERIES.filter((item) => item.sector === set.sector);
      const found = items.filter((item) => have.has(item.id)).length;
      return { ...set, found, total: items.length, complete: found === items.length, claimed: Boolean(progress.atlasSets?.[set.sector]) };
    });
  }

  function claimSet(progress, sector) {
    const set = atlasSets(progress).find((item) => item.sector === Number(sector));
    if (!set) return { ok: false, reason: "missing_set", progress };
    if (set.claimed) return { ok: false, reason: "already_claimed", progress };
    if (!set.complete) return { ok: false, reason: "not_complete", progress };
    return { ok: true, reward: set.reward, set, progress: { ...progress, atlasSets: { ...(progress.atlasSets || {}), [set.sector]: true } } };
  }

  function achievementProgress(progress, stats) {
    return ACHIEVEMENTS.map((achievement) => {
      const value = metricValue(achievement.metric, progress, stats);
      return { ...achievement, progress: Math.min(value, achievement.target), complete: value >= achievement.target, claimed: Boolean(progress.achievements[achievement.id]) };
    });
  }

  function claimAchievement(progress, id, stats) {
    const row = achievementProgress(progress, stats).find((achievement) => achievement.id === id);
    if (!row) return { ok: false, reason: "missing_achievement", progress };
    if (row.claimed) return { ok: false, reason: "already_claimed", progress };
    if (!row.complete) return { ok: false, reason: "not_complete", progress };
    return { ok: true, reward: row.reward, progress: { ...progress, achievements: { ...progress.achievements, [id]: true } } };
  }

  function metricValue(metric, progress, stats = {}) {
    if (metric === "discoveries") return progress.discoveries.length;
    if (metric === "atlasTotal") return progress.atlasTotal || 0;
    if (metric === "legendaryDiscoveries") return progress.discoveries.filter((id) => DISCOVERIES.find((item) => item.id === id)?.rarity === "Legendary").length;
    if (metric === "flights") return progress.flights;
    if (metric === "perfectFlights") return progress.perfectFlights;
    return Math.max(clampInt(stats[metric], 0, 999999999), clampInt(progress[metric], 0, 999999999));
  }

  function clampInt(value, min, max) {
    return Math.max(min, Math.min(max, Number.isInteger(value) ? value : 0));
  }

  return {
    UPGRADES,
    DISCOVERIES,
    DISCOVERY_SETS,
    RARITY_REWARD,
    SECTOR_NAMES,
    ACHIEVEMENTS,
    todayKey,
    weekKey,
    ensureProgression,
    generateDailyMissions,
    generateWeeklyChallenge,
    updateMissions,
    claimMission,
    upgradeCost,
    buyUpgrade,
    discover,
    pickDiscovery,
    ATLAS_SIZE,
    LANDMARKS,
    REGIONS_PER_SECTOR,
    REGION_SIZE,
    catalogItem,
    rarityOf,
    sectorOf,
    isFound,
    atlasCounts,
    discoverIndex,
    pickCatalog,
    regionIndices,
    regionStatus,
    claimRegion,
    atlasSets,
    claimSet,
    achievementProgress,
    claimAchievement
  };
});
