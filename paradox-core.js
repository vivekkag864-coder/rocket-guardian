// Paradox Mode rules, shared by the game and its tests: gesture recognition,
// living planet combinations, evolution forms, boss adaptation and the
// persistent galaxy that the player's decisions change.
(function (root, factory) {
  const api = factory();
  if (typeof module === "object" && module.exports) module.exports = api;
  root.StarDefenderParadox = api;
})(typeof globalThis !== "undefined" ? globalThis : this, function () {
  // ---------------------------------------------------------------------------
  // Gesture powers: movement patterns of the ship itself
  // ---------------------------------------------------------------------------
  const GESTURES = {
    loop: { id: "loop", name: "Nova Shield", hint: "Fly a loop", text: "A spinning shield blocks shots and burns enemies it touches", cost: 35, cooldown: 5 },
    zigzag: { id: "zigzag", name: "Lightning Storm", hint: "Shake up and down", text: "Lightning chains through up to 6 enemies", cost: 35, cooldown: 5 },
    shuffle: { id: "shuffle", name: "Cosmic Vortex", hint: "Wiggle left and right", text: "A vortex pulls enemies and bullets in, then implodes", cost: 40, cooldown: 6 }
  };

  // Counts direction changes along one axis. A change only counts once the
  // ship has moved at least `step` pixels the other way, so jitter is ignored.
  function reversals(points, axis, step) {
    let dir = 0;
    let hi = points[0][axis];
    let lo = hi;
    let count = 0;
    for (const p of points) {
      const v = p[axis];
      if (dir === 0) {
        hi = Math.max(hi, v);
        lo = Math.min(lo, v);
        if (hi - v > step) {
          dir = -1;
          lo = v;
        } else if (v - lo > step) {
          dir = 1;
          hi = v;
        }
      } else if (dir > 0) {
        if (v > hi) hi = v;
        else if (hi - v > step) {
          dir = -1;
          lo = v;
          count += 1;
        }
      } else if (v < lo) {
        lo = v;
      } else if (v - lo > step) {
        dir = 1;
        hi = v;
        count += 1;
      }
    }
    return count;
  }

  // samples: [{ t, x, y }] oldest first, in seconds and world pixels.
  function detectGesture(samples, now) {
    if (!Array.isArray(samples) || samples.length < 12) return null;
    const loopWin = samples.filter((s) => now - s.t <= 1.6);
    if (loopWin.length >= 12) {
      let turn = 0;
      let prev = null;
      let travel = 0;
      let minX = Infinity;
      let maxX = -Infinity;
      let minY = Infinity;
      let maxY = -Infinity;
      for (let i = 0; i < loopWin.length; i += 1) {
        const s = loopWin[i];
        minX = Math.min(minX, s.x);
        maxX = Math.max(maxX, s.x);
        minY = Math.min(minY, s.y);
        maxY = Math.max(maxY, s.y);
        if (!i) continue;
        const dx = s.x - loopWin[i - 1].x;
        const dy = s.y - loopWin[i - 1].y;
        const d = Math.hypot(dx, dy);
        if (d < 0.6) continue;
        travel += d;
        const a = Math.atan2(dy, dx);
        if (prev !== null) {
          let da = a - prev;
          while (da > Math.PI) da -= Math.PI * 2;
          while (da < -Math.PI) da += Math.PI * 2;
          if (Math.abs(da) < 1.2) turn += da;
        }
        prev = a;
      }
      if (Math.abs(turn) >= Math.PI * 1.75 && maxX - minX >= 34 && maxY - minY >= 34 && travel >= 140) return "loop";
    }
    const win = samples.filter((s) => now - s.t <= 1.1);
    if (win.length < 10) return null;
    let tx = 0;
    let ty = 0;
    for (let i = 1; i < win.length; i += 1) {
      tx += Math.abs(win[i].x - win[i - 1].x);
      ty += Math.abs(win[i].y - win[i - 1].y);
    }
    if (ty > tx * 1.6 && ty >= 80 && reversals(win, "y", 16) >= 3) return "zigzag";
    if (tx > ty * 1.6 && tx >= 80 && reversals(win, "x", 16) >= 3) return "shuffle";
    return null;
  }

  // ---------------------------------------------------------------------------
  // Living planets: they orbit the rocket and add their element to its shots
  // ---------------------------------------------------------------------------
  const PLANETS = [
    { id: "ember", name: "Ember World", color: "#ff8a3c", glow: "#ffb36a", text: "Shots set enemies on fire" },
    { id: "frost", name: "Frost World", color: "#9fe8ff", glow: "#e2f9ff", text: "Shots freeze enemies" },
    { id: "volt", name: "Volt World", color: "#ffe94a", glow: "#fff6a8", text: "Shots arc to nearby enemies" },
    { id: "void", name: "Void World", color: "#a066ff", glow: "#d6b8ff", text: "Hits drag enemies together" },
    { id: "terra", name: "Terra World", color: "#5cf08a", glow: "#c8ffd9", text: "Kills repair your hull" }
  ];
  const MAX_PLANETS = 3;
  const PLANET_COMBOS = [
    { id: "steam", name: "Steam Burst", needs: ["ember", "frost"], text: "Hits explode in scalding steam" },
    { id: "plasma", name: "Plasma Storm", needs: ["ember", "volt"], text: "Lightning arcs set enemies ablaze" },
    { id: "horizon", name: "Event Horizon", needs: ["volt", "void"], text: "Kills can open tiny black holes" },
    { id: "cryo", name: "Cryo Singularity", needs: ["frost", "void"], text: "Kills freeze every enemy close by" },
    { id: "bloom", name: "Solar Bloom", needs: ["ember", "terra"], text: "Kills burst into healing fire" },
    { id: "aurora", name: "Living Aurora", needs: ["frost", "terra"], text: "Enemy fire slows down near you" },
    { id: "gaia", name: "Gaia Current", needs: ["volt", "terra"], text: "Arcs repair your hull" },
    { id: "nebula", name: "Nebula Bloom", needs: ["void", "terra"], text: "Pulled enemies take damage over time" },
    { id: "eclipse", name: "Dark Eclipse", needs: ["ember", "void"], text: "Burning enemies are dragged into each other" },
    { id: "glacier", name: "Thunder Glacier", needs: ["frost", "volt"], text: "Frozen enemies take double arc damage" }
  ];
  const HARMONY = { id: "harmony", name: "Cosmic Harmony", needs: [], text: "Three different worlds: every shot pierces and hits harder" };

  function planetById(id) {
    return PLANETS.find((p) => p.id === id) || null;
  }

  // The combinations formed by the planets now orbiting the ship.
  function planetCombos(types) {
    const set = new Set((types || []).filter((t) => planetById(t)));
    const out = PLANET_COMBOS.filter((c) => c.needs.every((n) => set.has(n)));
    if (set.size >= 3) out.push(HARMONY);
    return out;
  }

  // Adding a planet: at most three; a fourth replaces the oldest.
  function addPlanet(types, id) {
    const list = (types || []).filter((t) => planetById(t));
    if (!planetById(id)) return list;
    list.push(id);
    while (list.length > MAX_PLANETS) list.shift();
    return list;
  }

  // ---------------------------------------------------------------------------
  // Evolution: combine different abilities in quick succession
  // ---------------------------------------------------------------------------
  const ABILITIES = ["phase", "ghost", "loop", "zigzag", "shuffle", "planet"];
  const EVOLVE_WINDOW = 9;
  const EVOLVE_NEED = 3;
  const FORM_TIME = 12;
  const FORMS = [
    { id: "paradoxprime", name: "Paradox Prime", color: "#ffffff", needs: ["phase", "loop", "zigzag", "shuffle"], text: "Both realities merge: your shots hit everything and score doubles" },
    { id: "chronophantom", name: "Chrono Phantom", color: "#9ff4ff", needs: ["phase", "ghost"], text: "Your echo fights at full power and a second echo joins it" },
    { id: "stormtitan", name: "Storm Titan", color: "#ffe94a", needs: ["zigzag", "planet:volt"], text: "Lightning strikes the nearest enemy every second" },
    { id: "voidleviathan", name: "Void Leviathan", color: "#b489ff", needs: ["shuffle", "planet:void"], text: "Every kill opens a small black hole" },
    { id: "solarseraph", name: "Solar Seraph", color: "#ffb347", needs: ["loop", "planet:ember"], text: "Flame wings burn everything near you and you fire faster" },
    { id: "novaascendant", name: "Nova Ascendant", color: "#ffd56a", needs: [], text: "+30% damage and a golden aura" }
  ];

  function formById(id) {
    return FORMS.find((f) => f.id === id) || null;
  }

  // events: [{ t, id }] ability uses. Ready when 3 different abilities were
  // used within the window.
  function evolutionReady(events, now) {
    const used = new Set((events || []).filter((e) => now - e.t <= EVOLVE_WINDOW && ABILITIES.includes(e.id)).map((e) => e.id));
    return used.size >= EVOLVE_NEED;
  }

  function resolveEvolution(events, planets, now) {
    const used = new Set((events || []).filter((e) => now - e.t <= EVOLVE_WINDOW + 3).map((e) => e.id));
    for (const p of planets || []) used.add(`planet:${p}`);
    for (const f of FORMS) if (f.needs.length && f.needs.every((n) => used.has(n))) return f;
    return formById("novaascendant");
  }

  // ---------------------------------------------------------------------------
  // Adaptive bosses
  // ---------------------------------------------------------------------------
  const ADAPTATIONS = {
    sweep: { id: "sweep", name: "Zone Sweep" },
    predict: { id: "predict", name: "Predictive Lances" },
    echo: { id: "echo", name: "Reality Echo" },
    burst: { id: "burst", name: "Close-Quarters Burst" },
    barrage: { id: "barrage", name: "Hunter Missiles" }
  };

  // stats: seconds spent in each band and range, reality switches, vertical
  // movement and the length of the fight so far. memory: how often each
  // counter was used against this pilot before. last: the previous counter.
  function chooseAdaptation(stats, memory, last) {
    const s = stats || {};
    const total = Math.max(0.001, (s.top || 0) + (s.mid || 0) + (s.bottom || 0));
    const bands = [["top", "near the top"], ["mid", "in the middle"], ["bottom", "near the bottom"]];
    let band = bands[0];
    for (const b of bands) if ((s[b[0]] || 0) > (s[band[0]] || 0)) band = b;
    const share = (s[band[0]] || 0) / total;
    const fight = Math.max(1, s.time || 1);
    const range = Math.max(0.001, (s.near || 0) + (s.far || 0) + (s.midRange || 0));
    const options = [
      { id: "sweep", score: share - 0.45, why: `it noticed you staying ${band[1]}`, band: band[0] },
      { id: "echo", score: ((s.switches || 0) / fight) * 4 - 0.25, why: "it saw you switching realities" },
      { id: "predict", score: (s.vMove || 0) / 220 - 0.35, why: "it learned how you dodge" },
      { id: "burst", score: (s.near || 0) / range - 0.3, why: "you fight it up close" },
      { id: "barrage", score: (s.far || 0) / range - 0.3, why: "you keep your distance" }
    ];
    for (const o of options) o.score += Math.min(3, (memory && memory[o.id]) || 0) * 0.06;
    options.sort((a, b) => b.score - a.score);
    // Never the same counter twice in a row, so every fight keeps changing.
    const best = options[0].id === last && options[1] ? options[1] : options[0];
    return { id: best.id, name: ADAPTATIONS[best.id].name, why: best.why, band: best.band || "mid" };
  }

  // Counters this pilot has faced most, strongest first.
  function rememberedCounters(memory, count = 2) {
    return Object.entries(memory || {})
      .filter(([id, n]) => ADAPTATIONS[id] && n > 0)
      .sort((a, b) => b[1] - a[1])
      .slice(0, count)
      .map(([id]) => id);
  }

  // ---------------------------------------------------------------------------
  // The galaxy: decisions made at crossroads change future runs
  // ---------------------------------------------------------------------------
  const CROSSROADS = [
    {
      id: "colony",
      title: "A colony is under attack",
      a: { id: "rescue", name: "Rescue the colony", text: "An AI ally ship joins your next Paradox runs", effects: { allies: 1, reputation: 1 } },
      b: { id: "raid", name: "Raid the derelict", text: "+600 coins when this run ends", effects: { coins: 600, reputation: -1 } }
    },
    {
      id: "star",
      title: "A dying star flares",
      a: { id: "calm", name: "Calm the star", text: "Frost and Terra worlds appear more often", effects: { planets: { frost: 1, terra: 1 }, reputation: 1 } },
      b: { id: "ignite", name: "Ignite the star", text: "+30% score this run; Ember and Volt worlds appear more", effects: { planets: { ember: 1, volt: 1 }, scoreBoost: 0.3 } }
    },
    {
      id: "hive",
      title: "You find the hive's nursery",
      a: { id: "spare", name: "Spare the hive", text: "The next boss starts weaker", effects: { boss: "merciful", reputation: 1 } },
      b: { id: "purge", name: "Purge the hive", text: "The next boss is vengeful: tougher, but drops more", effects: { boss: "vengeful", reputation: -1 } }
    },
    {
      id: "rift",
      title: "A rift between realities opens",
      a: { id: "seal", name: "Seal the rift", text: "Your ghost echo hits harder from now on", effects: { echo: 1, reputation: 1 } },
      b: { id: "open", name: "Open the rift", text: "Void worlds appear more; enemies cross between realities", effects: { planets: { void: 2 }, rift: 1 } }
    },
    {
      id: "beacon",
      title: "A distress beacon pulses",
      a: { id: "light", name: "Answer the beacon", text: "Galaxy mission: rescue 3 survivor pods", effects: { mission: "escort" } },
      b: { id: "dark", name: "Go dark", text: "Galaxy mission: destroy 40 enemies from the Inverse reality", effects: { mission: "shadow" } }
    }
  ];
  const MISSIONS = {
    escort: { id: "escort", name: "Rescue the survivors", target: 3, text: "Fly into 3 survivor pods", reward: 1500 },
    shadow: { id: "shadow", name: "Shadow strike", target: 40, text: "Destroy 40 enemies while in the Inverse reality", reward: 1500 }
  };
  const BOSS_TRAITS = {
    merciful: { id: "merciful", name: "Merciful", text: "starts with 20% less hull" },
    vengeful: { id: "vengeful", name: "Vengeful", text: "25% tougher and fires faster, but drops extra loot" }
  };

  function clampInt(v, lo, hi) {
    const n = Math.round(Number(v) || 0);
    return Math.max(lo, Math.min(hi, n));
  }

  function ensureGalaxy(g) {
    const src = g && typeof g === "object" ? g : {};
    const bias = {};
    for (const p of PLANETS) bias[p.id] = clampInt(src.planetBias && src.planetBias[p.id], 0, 6);
    let mission = null;
    if (src.mission && MISSIONS[src.mission.id]) mission = { id: src.mission.id, progress: clampInt(src.mission.progress, 0, MISSIONS[src.mission.id].target) };
    return {
      decisions: Array.isArray(src.decisions) ? src.decisions.filter((d) => typeof d === "string").slice(-30) : [],
      allies: clampInt(src.allies, 0, 2),
      reputation: clampInt(src.reputation, -6, 6),
      planetBias: bias,
      bossTraits: Array.isArray(src.bossTraits) ? src.bossTraits.filter((t) => BOSS_TRAITS[t]).slice(-3) : [],
      echo: clampInt(src.echo, 0, 3),
      rift: clampInt(src.rift, 0, 3),
      mission,
      missionsDone: clampInt(src.missionsDone, 0, 999)
    };
  }

  // Picks a crossroads the pilot has not seen recently.
  function pickCrossroads(galaxy, rand = Math.random) {
    const g = ensureGalaxy(galaxy);
    const recent = new Set(g.decisions.slice(-3).map((d) => d.split(":")[0]));
    const pool = CROSSROADS.filter((c) => !recent.has(c.id) && !(c.id === "beacon" && g.mission));
    const list = pool.length ? pool : CROSSROADS.filter((c) => c.id !== "beacon");
    return list[Math.floor(rand() * list.length) % list.length];
  }

  // Applies one side of a crossroads. Returns { galaxy, choice, runEffects }.
  function applyChoice(galaxy, crossroadsId, side) {
    const g = ensureGalaxy(galaxy);
    const c = CROSSROADS.find((x) => x.id === crossroadsId);
    if (!c || (side !== "a" && side !== "b")) return { galaxy: g, choice: null, runEffects: {} };
    const choice = c[side];
    const fx = choice.effects || {};
    if (fx.allies) g.allies = clampInt(g.allies + fx.allies, 0, 2);
    if (fx.reputation) g.reputation = clampInt(g.reputation + fx.reputation, -6, 6);
    if (fx.planets) for (const [id, n] of Object.entries(fx.planets)) if (g.planetBias[id] !== undefined) g.planetBias[id] = clampInt(g.planetBias[id] + n, 0, 6);
    if (fx.boss && BOSS_TRAITS[fx.boss]) g.bossTraits = [...g.bossTraits, fx.boss].slice(-3);
    if (fx.echo) g.echo = clampInt(g.echo + fx.echo, 0, 3);
    if (fx.rift) g.rift = clampInt(g.rift + fx.rift, 0, 3);
    if (fx.mission && MISSIONS[fx.mission] && !g.mission) g.mission = { id: fx.mission, progress: 0 };
    g.decisions = [...g.decisions, `${c.id}:${choice.id}`].slice(-30);
    return { galaxy: g, choice, runEffects: { coins: fx.coins || 0, scoreBoost: fx.scoreBoost || 0 } };
  }

  // Progress on the current galaxy mission. Returns { galaxy, completed, reward }.
  function advanceMission(galaxy, kind, amount = 1) {
    const g = ensureGalaxy(galaxy);
    if (!g.mission || g.mission.id !== kind) return { galaxy: g, completed: false, reward: 0 };
    const def = MISSIONS[kind];
    g.mission.progress = Math.min(def.target, g.mission.progress + amount);
    if (g.mission.progress < def.target) return { galaxy: g, completed: false, reward: 0 };
    g.mission = null;
    g.missionsDone += 1;
    g.reputation = clampInt(g.reputation + 1, -6, 6);
    return { galaxy: g, completed: true, reward: def.reward, def };
  }

  // Uses up the oldest boss trait (the next boss gets it).
  function takeBossTrait(galaxy) {
    const g = ensureGalaxy(galaxy);
    const trait = g.bossTraits.shift() || null;
    return { galaxy: g, trait: trait ? BOSS_TRAITS[trait] : null };
  }

  function reputationTitle(galaxy) {
    const r = ensureGalaxy(galaxy).reputation;
    if (r >= 4) return "Legend of the Galaxy";
    if (r >= 2) return "Guardian";
    if (r <= -4) return "Dread Raider";
    if (r <= -2) return "Raider";
    return "Wanderer";
  }

  // A planet type to drop, weighted by the galaxy's bias.
  function weightedPlanet(galaxy, rand = Math.random) {
    const g = ensureGalaxy(galaxy);
    const weights = PLANETS.map((p) => ({ id: p.id, w: 2 + g.planetBias[p.id] }));
    const total = weights.reduce((s, w) => s + w.w, 0);
    let roll = rand() * total;
    for (const w of weights) {
      roll -= w.w;
      if (roll <= 0) return w.id;
    }
    return weights[weights.length - 1].id;
  }

  // ---------------------------------------------------------------------------
  // Saved Paradox progress
  // ---------------------------------------------------------------------------
  function ensureParadox(state) {
    const src = state && typeof state === "object" ? state : {};
    const memory = {};
    for (const id of Object.keys(ADAPTATIONS)) memory[id] = clampInt(src.bossMemory && src.bossMemory[id], 0, 99);
    return {
      runs: clampInt(src.runs, 0, 1e6),
      best: clampInt(src.best, 0, 1e9),
      bestWave: clampInt(src.bestWave, 0, 1e5),
      forms: Array.isArray(src.forms) ? src.forms.filter((f) => formById(f)) : [],
      combos: Array.isArray(src.combos) ? src.combos.filter((c) => c === "harmony" || PLANET_COMBOS.some((x) => x.id === c)) : [],
      gestures: Array.isArray(src.gestures) ? src.gestures.filter((g) => GESTURES[g]) : [],
      bossMemory: memory,
      galaxy: ensureGalaxy(src.galaxy),
      seenIntro: src.seenIntro === true
    };
  }

  function discover(list, id) {
    if (list.includes(id)) return { list, first: false };
    return { list: [...list, id], first: true };
  }

  return {
    GESTURES,
    detectGesture,
    reversals,
    PLANETS,
    MAX_PLANETS,
    PLANET_COMBOS,
    HARMONY,
    planetById,
    planetCombos,
    addPlanet,
    ABILITIES,
    EVOLVE_WINDOW,
    FORM_TIME,
    FORMS,
    formById,
    evolutionReady,
    resolveEvolution,
    ADAPTATIONS,
    chooseAdaptation,
    rememberedCounters,
    CROSSROADS,
    MISSIONS,
    BOSS_TRAITS,
    ensureGalaxy,
    pickCrossroads,
    applyChoice,
    advanceMission,
    takeBossTrait,
    reputationTitle,
    weightedPlanet,
    ensureParadox,
    discover
  };
});
