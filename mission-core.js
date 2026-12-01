(function (root, factory) {
  const api = factory();
  if (typeof module === "object" && module.exports) module.exports = api;
  root.StarDefenderMissions = api;
})(typeof globalThis !== "undefined" ? globalThis : this, function () {
  const DAY = 86400000;
  // The game can hand in a trusted clock (game.js trustedNow: never earlier
  // than the newest time the server signed), so turning the device clock back
  // doesn't bring daily missions back. Without it, the device clock.
  function nowMs() {
    const f = typeof globalThis !== "undefined" ? globalThis.StarDefenderClock : null;
    return typeof f === "function" ? f() : Date.now();
  }
  const DIFFICULTY = {
    Easy: { scale: 1, coins: 450, xp: 90 },
    Medium: { scale: 1.7, coins: 1100, xp: 190 },
    Hard: { scale: 2.7, coins: 2500, xp: 360 },
    Extreme: { scale: 4.2, coins: 5200, xp: 720 },
    Legendary: { scale: 7, coins: 10000, xp: 1400 }
  };
  const LEVELS = ["Easy", "Medium", "Hard", "Extreme", "Legendary"];
  const SECTOR_NAMES = ["Azure Nebula", "Crimson Expanse", "Emerald Drift", "Void Rift"];

  // Mission types. `req` lists the target for Easy, Medium, Hard, Extreme and
  // Legendary. Cumulative missions add up over several flights.
  const TYPES = {
    distance: { name: "Deep Space Run", desc: "Travel {n} km in one flight.", metric: "distance", icon: "route", req: [25000, 42000, 68000, 105000, 175000] },
    kills: { name: "Hunter", desc: "Destroy {n} enemies in one flight.", metric: "kills", icon: "target", req: [30, 55, 90, 140, 220] },
    killsTotal: { name: "Exterminator", desc: "Destroy {n} enemies across your flights.", metric: "kills", cumulative: true, icon: "target", req: [80, 150, 260, 420, 700] },
    boss: { name: "Boss Slayer", desc: "Defeat {n} {boss} in one flight.", metric: "bossKills", icon: "skull", req: [1, 1, 2, 3, 4] },
    grazes: { name: "Close Call", desc: "Graze {n} enemy shots in one flight.", metric: "grazes", icon: "spark", req: [12, 22, 38, 60, 95] },
    surges: { name: "Time Bender", desc: "Trigger Chrono Surge {n} times in one flight.", metric: "surges", icon: "hourglass", req: [1, 2, 3, 5, 7] },
    dashes: { name: "Blink Pilot", desc: "Dash {n} times in one flight.", metric: "dashes", icon: "dash", req: [10, 18, 30, 45, 70] },
    wave: { name: "Wave Rider", desc: "Reach wave {n}.", metric: "wave", icon: "wave", req: [4, 6, 9, 12, 16] },
    combo: { name: "Combo Pilot", desc: "Reach a x{n} combo.", metric: "combo", icon: "combo", req: [10, 15, 25, 35, 50] },
    score: { name: "Score Rush", desc: "Score {n} points in one flight.", metric: "score", icon: "star", req: [6000, 12000, 25000, 45000, 80000] },
    scoreTotal: { name: "Point Hoarder", desc: "Score {n} points across your flights.", metric: "score", cumulative: true, icon: "star", req: [20000, 40000, 75000, 130000, 220000] },
    collection: { name: "Crystal Sweep", desc: "Collect {n} power-ups and crystals in one flight.", metric: "objectsCollected", icon: "gem", req: [8, 14, 22, 32, 48] },
    asteroid: { name: "Asteroid Survivor", desc: "Dodge {n} asteroids in one flight.", metric: "asteroidsDodged", icon: "rock", req: [15, 28, 45, 70, 110] },
    flights: { name: "Frequent Flyer", desc: "Finish {n} flights.", metric: "flights", cumulative: true, icon: "rocket", req: [3, 5, 8, 12, 20] },
    sector: { name: "Sector Jumper", desc: "Warp into the {sector}.", metric: "sector", icon: "warp", req: [2, 2, 3, 4, 4] },
    altitude: { name: "High Orbit", desc: "Reach {n} m altitude.", metric: "altitude", icon: "orbit", req: [60000, 100000, 160000, 260000, 420000] },
    fuel: { name: "Efficient Return", desc: "Finish a flight with at least {n}% fuel.", metric: "fuelLeft", endOnly: true, icon: "fuel", req: [25, 35, 45, 55, 65] },
    discovery: { name: "Unknown Signal", desc: "Discover a new cosmic object.", metric: "discoveries", icon: "planet", req: [1, 1, 1, 1, 1] },
    // ---- skill and story missions (stats from extras.js / story.js) ----------
    spare: { name: "Merciful", desc: "Spare {n} enemies waving a white flag (don't shoot them) in one flight.", metric: "spared", icon: "flag", req: [1, 2, 3, 5, 8] },
    noMercy: { name: "No Mercy", desc: "Shoot down {n} enemies waving a white flag in one flight.", metric: "noMercy", icon: "skull", req: [1, 2, 3, 4, 6] },
    terrify: { name: "Fear Factor", desc: "Make {n} enemies panic in one flight (they panic on a big combo).", metric: "terrified", icon: "combo", req: [6, 12, 20, 30, 45] },
    untouchable: { name: "Untouchable", desc: "Fly {n} seconds in a row without getting hit.", metric: "untouchable", icon: "ghost", req: [30, 45, 70, 100, 150] },
    clutch: { name: "Clutch Rewind", desc: "Use your rewind, then survive {n} more seconds.", metric: "clutchRewind", icon: "rewind", req: [10, 20, 30, 45, 60] },
    flawless: { name: "Flawless Victory", desc: "Defeat {n} {boss} without taking a hit during the fight.", metric: "flawlessBoss", icon: "skull", req: [1, 1, 1, 2, 2] },
    lastStand: { name: "Last Stand", desc: "Defeat a boss with 15% hull or less.", metric: "lastStand", icon: "skull", req: [1, 1, 1, 1, 1] },
    speedKill: { name: "Speed Kill", desc: "Defeat {n} {boss} within 40 seconds of it arriving.", metric: "speedKill", icon: "hourglass", req: [1, 1, 1, 2, 3] },
    multiKill: { name: "Chain Reaction", desc: "Destroy {n} enemies within one second.", metric: "multiKill", icon: "target", req: [3, 4, 5, 6, 8] },
    matrix: { name: "Matrix Mode", desc: "Pull off {n} PERFECT DODGES in one flight.", metric: "perfectDodges", icon: "spark", req: [2, 3, 5, 7, 10] }
  };
  const DAILY_POOL = ["distance", "kills", "killsTotal", "boss", "grazes", "surges", "dashes", "wave", "combo", "score", "scoreTotal", "collection", "asteroid", "flights", "sector", "fuel", "spare", "noMercy", "terrify", "untouchable", "clutch", "flawless", "lastStand", "speedKill", "multiKill", "matrix"];
  const CONTRACT_POOL = ["kills", "grazes", "wave", "combo", "score", "surges", "dashes", "boss", "altitude", "collection", "killsTotal", "scoreTotal", "spare", "terrify", "untouchable", "clutch", "multiKill", "matrix", "speedKill"];

  // Bonus for claiming every daily mission, day 1 to 7 of a streak.
  const STREAK_REWARDS = [
    { coins: 300, xp: 60 },
    { coins: 400, xp: 80 },
    { coins: 500, xp: 100 },
    { coins: 650, xp: 120 },
    { coins: 800, xp: 150 },
    { coins: 1000, xp: 180 },
    { coins: 2500, xp: 400, chest: true }
  ];

  const WEEKLY = [
    {
      key: "mars",
      name: "Mars Expedition",
      description: "Reach Mars, travel 100,000 km, keep 20% fuel, and take no more than 3 collisions.",
      icon: "planet",
      objectives: [
        { metric: "destinationMars", label: "Reach Mars", required: 1 },
        { metric: "distance", label: "Travel 100,000 km", required: 100000 },
        { metric: "fuelLeft", label: "Finish with 20% fuel", required: 20, endOnly: true },
        { metric: "safeCollisions", label: "Max 3 collisions", required: 1, endOnly: true }
      ],
      reward: { coins: 10000, xp: 1800, part: "Rare Mars Engine", badge: "Mars Pioneer" }
    },
    {
      key: "void",
      name: "Void Hunt",
      description: "Push into the Void Rift, bring down three bosses this week and clear 400 enemies.",
      icon: "skull",
      objectives: [
        { metric: "sector", label: "Reach the Void Rift", required: 4 },
        { metric: "bossKills", label: "Defeat 3 bosses this week", required: 3, cumulative: true },
        { metric: "kills", label: "Destroy 400 enemies this week", required: 400, cumulative: true }
      ],
      reward: { coins: 10000, xp: 1800, badge: "Void Hunter" }
    },
    {
      key: "ace",
      name: "Ace Pilot",
      description: "Show off: a 40,000 point flight, a x30 combo and 80 grazes over the week.",
      icon: "star",
      objectives: [
        { metric: "score", label: "Score 40,000 in one flight", required: 40000 },
        { metric: "combo", label: "Reach a x30 combo", required: 30 },
        { metric: "grazes", label: "Graze 80 shots this week", required: 80, cumulative: true }
      ],
      reward: { coins: 10000, xp: 1800, badge: "Ace Pilot" }
    },
    {
      key: "mercy",
      name: "Operation Mercy",
      description: "Win without hate: make 60 enemies panic, spare 8 of them, and hit a x25 combo.",
      icon: "flag",
      objectives: [
        { metric: "terrified", label: "Make 60 enemies panic this week", required: 60, cumulative: true },
        { metric: "spared", label: "Spare 8 surrendering enemies this week", required: 8, cumulative: true },
        { metric: "combo", label: "Reach a x25 combo", required: 25 }
      ],
      reward: { coins: 10000, xp: 1800, badge: "Peacekeeper" }
    },
    {
      key: "ghost",
      name: "Ghost Protocol",
      description: "Be impossible to hit: 90 seconds untouched, 12 perfect dodges and one flawless boss.",
      icon: "ghost",
      objectives: [
        { metric: "untouchable", label: "Fly 90 s without a hit", required: 90 },
        { metric: "perfectDodges", label: "12 perfect dodges this week", required: 12, cumulative: true },
        { metric: "flawlessBoss", label: "Defeat a boss without a hit", required: 1 }
      ],
      reward: { coins: 10000, xp: 1800, badge: "Ghost" }
    },
    {
      key: "timethief",
      name: "Time Thief",
      description: "Bend time: survive 30 s after a rewind, trigger 3 Chrono Surges in one flight, and kill a boss in under 40 s.",
      icon: "rewind",
      objectives: [
        { metric: "clutchRewind", label: "Survive 30 s after a rewind", required: 30 },
        { metric: "surges", label: "3 Chrono Surges in one flight", required: 3 },
        { metric: "speedKill", label: "A boss down in under 40 s", required: 1 }
      ],
      reward: { coins: 10000, xp: 1800, badge: "Time Thief" }
    },
    {
      key: "chosen",
      name: "Nova's Chosen",
      description: "Follow the story: clear 3 new story chapters, defeat 3 bosses and score 30,000 in one flight this week.",
      icon: "book",
      objectives: [
        { metric: "storyClears", label: "Clear 3 new story chapters", required: 3, cumulative: true },
        { metric: "bossKills", label: "Defeat 3 bosses this week", required: 3, cumulative: true },
        { metric: "score", label: "Score 30,000 in one flight", required: 30000 }
      ],
      reward: { coins: 10000, xp: 1800, badge: "Nova's Chosen" }
    },
    {
      key: "showman",
      name: "Showman",
      description: "Put on a show: a 6-kill chain reaction, no mercy for 3 white flags, and a last stand against a boss.",
      icon: "target",
      objectives: [
        { metric: "multiKill", label: "6 kills within one second", required: 6 },
        { metric: "noMercy", label: "Shoot down 3 white flags this week", required: 3, cumulative: true },
        { metric: "lastStand", label: "Beat a boss with 15% hull or less", required: 1 }
      ],
      reward: { coins: 10000, xp: 1800, badge: "Showman" }
    }
  ];

  function dayKey(now = nowMs()) {
    return new Date(now).toISOString().slice(0, 10);
  }

  function weekKey(now = nowMs()) {
    const d = new Date(now);
    const jan = new Date(Date.UTC(d.getUTCFullYear(), 0, 1));
    const week = Math.ceil((((d - jan) / DAY) + jan.getUTCDay() + 1) / 7);
    return `${d.getUTCFullYear()}-W${String(week).padStart(2, "0")}`;
  }

  function hash(text) {
    let h = 2166136261;
    for (let i = 0; i < text.length; i += 1) {
      h ^= text.charCodeAt(i);
      h = Math.imul(h, 16777619);
    }
    return h >>> 0;
  }

  function rng(seed) {
    let a = seed >>> 0;
    return function next() {
      a = (a + 0x6d2b79f5) >>> 0;
      let t = a;
      t = Math.imul(t ^ (t >>> 15), t | 1);
      t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  }

  function pickDistinct(pool, count, rand, avoid = []) {
    const options = pool.filter((t) => !avoid.includes(t));
    const out = [];
    while (out.length < count && options.length) {
      const i = Math.floor(rand() * options.length);
      out.push(options.splice(i, 1)[0]);
    }
    return out;
  }

  function ensureState(input = {}, now = nowMs()) {
    // a save without mission data (null) must not throw: that would make the
    // game start a fresh save and lose the player's coins and items
    const state = input && typeof input === "object" ? input : {};
    const today = dayKey(now);
    const yesterday = dayKey(now - DAY);
    let streak = Number.isInteger(state.streak) ? state.streak : 0;
    const last = state.lastDailyComplete || "";
    if (streak > 0 && last !== today && last !== yesterday) streak = 0;
    const active = Array.isArray(state.active) && state.active.length ? state.active.map(upgradeOld) : generateActive(now);
    return {
      streak,
      lastDailyComplete: last,
      rerollDay: typeof state.rerollDay === "string" ? state.rerollDay : "",
      claimed: state.claimed && typeof state.claimed === "object" ? state.claimed : {},
      completed: state.completed && typeof state.completed === "object" ? state.completed : {},
      discoveries: Array.isArray(state.discoveries) ? state.discoveries : [],
      totalClaimed: Number.isInteger(state.totalClaimed) ? state.totalClaimed : 0,
      campaign: ensureCampaign(state.campaign),
      daily: state.daily?.key === today && Array.isArray(state.daily.missions) ? { ...state.daily, missions: state.daily.missions.map(upgradeOld) } : generateDaily(now),
      weekly: state.weekly?.key === weekKey(now) && state.weekly.mission ? state.weekly : generateWeekly(now),
      active
    };
  }

  // Older saves stored missions without icons or the cumulative fields.
  function upgradeOld(m) {
    if (!m || typeof m !== "object") return m;
    const type = TYPES[m.type];
    return { icon: type ? type.icon : "target", cumulative: Boolean(type && type.cumulative), base: Number(m.base) || 0, ...m };
  }

  function generateDaily(now = nowMs()) {
    const key = dayKey(now);
    const expiresAt = nextDailyReset(now);
    const rand = rng(hash(`daily-${key}`));
    const types = pickDistinct(DAILY_POOL, 3, rand);
    return {
      key,
      expiresAt,
      missions: ["Easy", "Medium", "Hard"].map((difficulty, slot) => mission("daily", key, slot, types[slot], difficulty, expiresAt))
    };
  }

  function generateWeekly(now = nowMs()) {
    const key = weekKey(now);
    const expiresAt = nextWeeklyReset(now);
    const def = WEEKLY[hash(`weekly-${key}`) % WEEKLY.length];
    return {
      key,
      expiresAt,
      mission: {
        id: `weekly-${def.key}-${key}`,
        name: def.name,
        description: def.description,
        type: "exploration",
        icon: def.icon,
        difficulty: "Legendary",
        objectives: def.objectives.map((o) => ({ ...o, progress: 0, base: 0 })),
        reward: { ...def.reward },
        completed: false,
        claimed: false,
        expiresAt
      }
    };
  }

  function generateActive(now = nowMs()) {
    const key = dayKey(now);
    return [
      contract(0, 1, key, "altitude"),
      contract(1, 1, key, "combo"),
      { ...mission("event", key, 0, "discovery", "Legendary", null), tier: 1, slot: 2 }
    ];
  }

  // Contracts never expire. Claiming one opens the next, harder contract.
  function contract(slot, tier, key, forced) {
    const rand = rng(hash(`contract-${slot}-${tier}-${key}`));
    const type = forced || CONTRACT_POOL[Math.floor(rand() * CONTRACT_POOL.length)];
    const difficulty = LEVELS[Math.min(LEVELS.length - 1, tier)];
    const m = mission("active", `${key}-t${tier}`, slot, type, difficulty, null);
    return { ...m, name: `${m.name} ${roman(tier)}`, tier, slot };
  }

  function roman(n) {
    return ["", "I", "II", "III", "IV", "V", "VI", "VII", "VIII", "IX", "X"][n] || String(n);
  }

  function mission(scope, key, slot, type, difficulty, expiresAt) {
    const t = TYPES[type] || TYPES.distance;
    const level = Math.max(0, LEVELS.indexOf(difficulty));
    const required = t.req[level];
    let description = t.desc.replace("{n}", required.toLocaleString("en-US"));
    if (type === "sector") description = description.replace("{sector}", SECTOR_NAMES[Math.min(3, required - 1)]);
    if (type === "boss" || type === "flawless" || type === "speedKill") description = description.replace("{boss}", required === 1 ? "boss" : "bosses");
    return {
      id: `${scope}-${type}-${difficulty.toLowerCase()}-${key}-${slot}`,
      scope,
      name: t.name,
      description,
      type,
      icon: t.icon,
      difficulty,
      objective: t.metric,
      current: 0,
      base: 0,
      required,
      cumulative: Boolean(t.cumulative),
      endOnly: Boolean(t.endOnly),
      reward: reward(difficulty),
      completed: false,
      claimed: false,
      expiresAt
    };
  }

  function reward(difficulty) {
    const d = DIFFICULTY[difficulty] || DIFFICULTY.Easy;
    return { coins: d.coins, xp: d.xp };
  }

  function updateAll(state, stats, endFlight = false) {
    return {
      ...state,
      daily: { ...state.daily, missions: state.daily.missions.map((m) => progress(m, stats, endFlight)) },
      weekly: { ...state.weekly, mission: progressWeekly(state.weekly.mission, stats, endFlight) },
      active: state.active.map((m) => progress(m, stats, endFlight))
    };
  }

  function statValue(stats, key, endFlight) {
    if (key === "safeCollisions") return stats.collisions <= 3 ? 1 : 0;
    if (key === "flights") return endFlight ? 1 : 0;
    return metric(stats, key);
  }

  function progress(m, stats, endFlight) {
    if (m.claimed || m.completed) return m;
    if ((m.endOnly || m.objective === "fuelLeft") && !endFlight) return m;
    const value = statValue(stats, m.objective, endFlight);
    if (m.cumulative) {
      const base = Number(m.base) || 0;
      const nextBase = endFlight ? base + value : base;
      const current = Math.max(m.current || 0, base + value);
      return { ...m, base: nextBase, current, completed: current >= m.required };
    }
    const current = Math.max(m.current || 0, value);
    return { ...m, current, completed: current >= m.required };
  }

  function progressWeekly(m, stats, endFlight) {
    if (m.claimed) return m;
    const objectives = m.objectives.map((o) => {
      if (o.endOnly && !endFlight) return o;
      const value = statValue(stats, o.metric, endFlight);
      if (o.cumulative) {
        const base = Number(o.base) || 0;
        return { ...o, base: endFlight ? base + value : base, progress: Math.max(o.progress || 0, base + value) };
      }
      return { ...o, progress: Math.max(o.progress || 0, value) };
    });
    return { ...m, objectives, completed: objectives.every((o) => o.progress >= o.required) };
  }

  function allMissions(state) {
    return [...state.daily.missions, state.weekly.mission, ...state.active];
  }

  function claim(state, id, now = nowMs()) {
    const item = allMissions(state).find((m) => m.id === id);
    if (!item) return { ok: false, reason: "missing_mission", state };
    if (state.claimed[id] || item.claimed) return { ok: false, reason: "already_claimed", state };
    if (!item.completed) return { ok: false, reason: "not_complete", state };
    const mark = (m) => m.id === id ? { ...m, claimed: true } : m;
    let next = {
      ...state,
      totalClaimed: (state.totalClaimed || 0) + 1,
      claimed: { ...state.claimed, [id]: true },
      completed: { ...state.completed, [id]: true },
      daily: { ...state.daily, missions: state.daily.missions.map(mark) },
      weekly: { ...state.weekly, mission: mark(state.weekly.mission) },
      active: state.active.map((m) => {
        if (m.id !== id) return m;
        // The next contract in this slot.
        const tier = (m.tier || 1) + 1;
        if (m.scope === "event" || m.type === "discovery") return { ...mission("event", `${dayKey(now)}-t${tier}`, 0, "discovery", "Legendary", null), tier, slot: m.slot ?? 2 };
        return contract(m.slot ?? 0, tier, dayKey(now));
      })
    };
    const dailyBonus = next.daily.missions.every((m) => m.claimed) && next.lastDailyComplete !== next.daily.key;
    let streakReward = null;
    let streakDay = 0;
    if (dailyBonus) {
      next = { ...next, streak: next.streak + 1, lastDailyComplete: next.daily.key };
      streakDay = ((next.streak - 1) % 7) + 1;
      streakReward = STREAK_REWARDS[streakDay - 1];
    }
    return { ok: true, reward: item.reward, mission: item, dailyBonus, streakDay, streakReward, weeklyBonus: id === state.weekly.mission.id, state: next };
  }

  function claimable(state) {
    return allMissions(state).filter((m) => m.completed && !m.claimed);
  }

  // One free swap of a daily mission per day.
  function canReroll(state, now = nowMs()) {
    return state.rerollDay !== dayKey(now);
  }

  function reroll(state, id, now = nowMs()) {
    if (!canReroll(state, now)) return { ok: false, reason: "used", state };
    const index = state.daily.missions.findIndex((m) => m.id === id);
    if (index < 0) return { ok: false, reason: "missing_mission", state };
    const old = state.daily.missions[index];
    if (old.completed || old.claimed) return { ok: false, reason: "done", state };
    const used = state.daily.missions.map((m) => m.type);
    const rand = rng(hash(`reroll-${state.daily.key}-${id}`));
    const [type] = pickDistinct(DAILY_POOL, 1, rand, used);
    if (!type) return { ok: false, reason: "no_options", state };
    const fresh = { ...mission("daily", `${state.daily.key}-r`, index, type, old.difficulty, state.daily.expiresAt) };
    const missions = state.daily.missions.map((m, i) => i === index ? fresh : m);
    return { ok: true, mission: fresh, state: { ...state, rerollDay: dayKey(now), daily: { ...state.daily, missions } } };
  }

  function nextDailyReset(now) {
    const d = new Date(now);
    return Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate() + 1);
  }

  function nextWeeklyReset(now) {
    // Weeks roll over with weekKey (Sunday 00:00 UTC).
    const d = new Date(now);
    const day = d.getUTCDay();
    return Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate() + (7 - day));
  }

  function metric(stats, key) {
    return Math.max(0, Math.floor(Number(stats[key]) || 0));
  }

  function timeLeft(expiresAt, now = nowMs()) {
    const ms = Math.max(0, expiresAt - now);
    const days = Math.floor(ms / DAY);
    const hours = Math.floor((ms % DAY) / 3600000);
    const mins = Math.floor((ms % 3600000) / 60000);
    if (days > 0) return `${days}d ${hours}h`;
    return `${hours}h ${mins}m`;
  }

  // ---------------------------------------------------------------------------
  // Mission Board: a 1,000-mission campaign in 50 chapters of 20. Missions are
  // generated from their number, so only progress and claims are saved.
  // ---------------------------------------------------------------------------
  const CAMPAIGN_SIZE = 1000;
  const CHAPTER_SIZE = 20;
  const CHAPTERS = CAMPAIGN_SIZE / CHAPTER_SIZE;
  const UNLOCK_AT = 16; // claimed missions needed to open the next chapter
  const CAMPAIGN_POOL = ["kills", "score", "distance", "grazes", "combo", "wave", "surges", "dashes", "collection", "asteroid", "boss", "killsTotal", "scoreTotal", "flights", "altitude", "sector", "fuel"];
  const CAMPAIGN_NAMES = {
    distance: ["Long Haul", "Deep Space Run", "Star Trek", "Far Horizon", "Light Years", "Cruise Control", "The Long Way"],
    kills: ["Hunter", "Swarm Breaker", "Drone Sweeper", "Clear the Lanes", "Pest Control", "Wing Clipper", "Hull Cracker"],
    killsTotal: ["Exterminator", "Fleet Breaker", "Body Count", "Cleanup Crew", "War of Attrition", "Swarm Purge"],
    boss: ["Boss Slayer", "Giant Killer", "Capital Crusher", "Dreadnought Down", "Titan Fall"],
    grazes: ["Close Call", "Skin of Your Teeth", "Bullet Dancer", "Near Miss", "Threading the Needle", "Brush with Death"],
    surges: ["Time Bender", "Chrono Master", "Slow Motion", "Frozen Moment", "Clock Stopper"],
    dashes: ["Blink Pilot", "Quick Step", "Afterburner", "Dash Master", "Hop Skip"],
    wave: ["Wave Rider", "Hold the Line", "Last Stand", "Survivor", "Iron Wall", "Endurance"],
    combo: ["Combo Pilot", "Chain Reaction", "On Fire", "Unstoppable", "Streak Hunter", "Rampage"],
    score: ["Score Rush", "High Roller", "Point Blank", "Big Numbers", "Jackpot", "Record Breaker"],
    scoreTotal: ["Point Hoarder", "Treasure Chest", "Grand Total", "Bank Builder", "Collector"],
    collection: ["Crystal Sweep", "Scavenger", "Loot Run", "Pickup Artist", "Salvage Crew"],
    asteroid: ["Asteroid Survivor", "Rock Dodger", "Field Runner", "Belt Racer", "Stone Skipper"],
    flights: ["Frequent Flyer", "Daily Patrol", "Busy Skies", "Shift Work", "Back Again"],
    altitude: ["High Orbit", "Sky Climber", "Stratosphere", "Up and Away", "Cloud Breaker"],
    sector: ["Sector Jumper", "Warp Drive", "New Frontier", "Border Crossing", "Into the Unknown"],
    fuel: ["Efficient Return", "Fuel Saver", "Running Lean", "Eco Flight", "Spare Tank"]
  };
  const CHAPTER_NAMES = [
    "First Flight", "Launch Window", "Azure Patrol", "Comet Trail", "Moonlit Run", "Drone Hunt", "Nebula Drift", "Starlight Watch", "Orbit Breaker", "Cadet's Trial",
    "Crimson Dawn", "Solar Winds", "Flare Lanes", "Ember Belt", "Red Horizon", "Burning Sky", "Phoenix Rising", "Heatwave", "Magma Run", "Ace's Trial",
    "Emerald Gate", "Bounty Field", "Jade Rings", "Spore Storm", "Verdant Deep", "Seed Ark", "Living World", "Green Fury", "Overgrowth", "Commander's Trial",
    "Void Edge", "Gravity Wells", "Dark Matter", "Echo Chamber", "Twin Stars", "Ghost Fleet", "Event Horizon", "Black Tide", "Singularity", "Admiral's Trial",
    "Quantum Leap", "Starforge", "Titan Wake", "Celestial Road", "Supernova", "Galactic Core", "Infinity Run", "Last Light", "Edge of Forever", "Legend's Trial"
  ];
  // Ten chapters per act; each act has its own look on the board.
  const CHAPTER_THEME = ["Azure Nebula", "Crimson Expanse", "Emerald Drift", "Void Rift", "Celestial"];

  function chapterName(c) {
    return CHAPTER_NAMES[c] || `Chapter ${c + 1}`;
  }

  function niceRound(n) {
    if (n < 20) return Math.max(1, Math.round(n));
    const mag = 10 ** Math.max(0, Math.floor(Math.log10(n)) - 1);
    return Math.round(n / mag) * mag;
  }

  function lerpReq(req, level) {
    const i = Math.min(req.length - 2, Math.floor(level));
    const f = Math.min(1, level - i);
    return req[i] + (req[i + 1] - req[i]) * f;
  }

  const campaignCache = new Map();
  function campaignMission(index) {
    if (campaignCache.has(index)) return campaignCache.get(index);
    const i = Math.max(0, Math.min(CAMPAIGN_SIZE - 1, Math.floor(index)));
    const chapter = Math.floor(i / CHAPTER_SIZE);
    const slot = i % CHAPTER_SIZE;
    const rand = rng(hash(`board-${i}`));
    const finale = slot === CHAPTER_SIZE - 1;
    // Early chapters avoid the hardest kinds of mission.
    const pool = chapter < 2 ? CAMPAIGN_POOL.filter((t) => !["boss", "sector", "fuel", "surges"].includes(t)) : CAMPAIGN_POOL;
    const type = finale ? (chapter % 3 === 0 ? "boss" : chapter % 3 === 1 ? "score" : "wave") : pool[(chapter * 7 + slot * 5 + Math.floor(rand() * 3)) % pool.length];
    const t = TYPES[type];
    const level = Math.min(4, (chapter / (CHAPTERS - 1)) * 4 + (slot / CHAPTER_SIZE) * 0.35 + (finale ? 0.3 : 0));
    let required = niceRound(lerpReq(t.req, level) * (0.9 + rand() * 0.2) * (chapter < 3 ? 0.7 + chapter * 0.1 : 1));
    if (type === "sector") required = Math.max(2, Math.min(4, Math.round(lerpReq(t.req, level))));
    if (type === "boss" || type === "surges") required = Math.max(1, Math.round(lerpReq(t.req, level)));
    if (type === "fuel") required = Math.min(70, Math.max(20, Math.round(lerpReq(t.req, level))));
    let description = t.desc.replace("{n}", required.toLocaleString("en-US"));
    if (type === "sector") description = description.replace("{sector}", SECTOR_NAMES[Math.min(3, required - 1)]);
    if (type === "boss") description = description.replace("{boss}", required === 1 ? "boss" : "bosses");
    const names = CAMPAIGN_NAMES[type] || [t.name];
    const coins = niceRound((70 + chapter * 22 + slot * 4) * (finale ? 4 : 1));
    const m = {
      index: i,
      id: `board-${i}`,
      scope: "board",
      chapter,
      slot,
      number: i + 1,
      finale,
      name: names[Math.floor(rand() * names.length)],
      description,
      type,
      icon: t.icon,
      difficulty: LEVELS[Math.min(4, Math.floor(level))],
      objective: t.metric,
      required,
      cumulative: Boolean(t.cumulative),
      endOnly: Boolean(t.endOnly),
      reward: { coins, xp: Math.round((25 + chapter * 6) * (finale ? 3 : 1)) }
    };
    campaignCache.set(i, m);
    return m;
  }

  function chapterReward(c) {
    const title = (c + 1) % 10 === 0 ? ["Cadet", "Ace", "Commander", "Admiral", "Legend"][(c + 1) / 10 - 1] : null;
    return { coins: niceRound(600 + c * 150), xp: 200 + c * 40, title };
  }

  // Bits saved as a hex string: one bit per mission.
  function bitsFrom(hex, size) {
    const bytes = new Uint8Array(Math.ceil(size / 8));
    const text = typeof hex === "string" ? hex : "";
    for (let i = 0; i < bytes.length && i * 2 + 1 < text.length; i += 1) bytes[i] = parseInt(text.substr(i * 2, 2), 16) || 0;
    return bytes;
  }

  function bitsTo(bytes) {
    let out = "";
    for (const b of bytes) out += b.toString(16).padStart(2, "0");
    return out.replace(/(00)+$/, "");
  }

  function hasBit(bytes, i) {
    return (bytes[i >> 3] & (1 << (i & 7))) !== 0;
  }

  function setBit(bytes, i) {
    bytes[i >> 3] |= 1 << (i & 7);
  }

  function ensureCampaign(c = {}) {
    const claimed = bitsFrom(c.claimed, CAMPAIGN_SIZE);
    const chests = bitsFrom(c.chests, CHAPTERS);
    const out = {
      unlocked: Math.max(0, Math.min(CHAPTERS - 1, Number.isInteger(c.unlocked) ? c.unlocked : 0)),
      claimed: bitsTo(claimed),
      chests: bitsTo(chests),
      progress: c.progress && typeof c.progress === "object" ? { ...c.progress } : {},
      base: c.base && typeof c.base === "object" ? { ...c.base } : {},
      total: 0
    };
    let total = 0;
    for (let i = 0; i < CAMPAIGN_SIZE; i += 1) if (hasBit(claimed, i)) total += 1;
    out.total = total;
    return out;
  }

  function campaignClaimed(camp, i) {
    return hasBit(bitsFrom(camp.claimed, CAMPAIGN_SIZE), i);
  }

  function chapterStatus(camp, c) {
    const bits = bitsFrom(camp.claimed, CAMPAIGN_SIZE);
    let claimed = 0;
    let ready = 0;
    for (let s = 0; s < CHAPTER_SIZE; s += 1) {
      const i = c * CHAPTER_SIZE + s;
      if (hasBit(bits, i)) claimed += 1;
      else if ((camp.progress[i] || 0) >= campaignMission(i).required) ready += 1;
    }
    return {
      chapter: c,
      name: chapterName(c),
      theme: CHAPTER_THEME[Math.min(CHAPTER_THEME.length - 1, Math.floor(c / 10))],
      act: Math.floor(c / 10),
      claimed,
      ready,
      total: CHAPTER_SIZE,
      locked: c > camp.unlocked,
      complete: claimed === CHAPTER_SIZE,
      chest: hasBit(bitsFrom(camp.chests, CHAPTERS), c),
      reward: chapterReward(c)
    };
  }

  // Missions that track progress now: every unclaimed one in an open chapter.
  function campaignActive(camp) {
    const bits = bitsFrom(camp.claimed, CAMPAIGN_SIZE);
    const out = [];
    const last = Math.min(CAMPAIGN_SIZE, (camp.unlocked + 1) * CHAPTER_SIZE);
    for (let i = 0; i < last; i += 1) if (!hasBit(bits, i)) out.push(i);
    return out;
  }

  function campaignView(camp, i) {
    const m = campaignMission(i);
    const current = Math.min(m.required, Math.floor(camp.progress[i] || 0));
    const claimed = campaignClaimed(camp, i);
    return { ...m, current: claimed ? m.required : current, completed: claimed || current >= m.required, claimed, locked: m.chapter > camp.unlocked };
  }

  function updateCampaign(camp, stats, endFlight = false) {
    const next = { ...camp, progress: { ...camp.progress }, base: { ...camp.base } };
    const done = [];
    for (const i of campaignActive(camp)) {
      const m = campaignMission(i);
      const before = next.progress[i] || 0;
      if (before >= m.required) continue;
      if (m.endOnly && !endFlight) continue;
      const value = statValue(stats, m.objective, endFlight);
      let current;
      if (m.cumulative) {
        const base = next.base[i] || 0;
        current = Math.max(before, base + value);
        if (endFlight) next.base[i] = base + value;
      } else {
        current = Math.max(before, value);
      }
      if (current !== before) next.progress[i] = Math.min(current, m.required);
      if (current >= m.required && before < m.required) done.push(i);
    }
    return { camp: next, done };
  }

  function claimCampaign(camp, index) {
    const i = Math.floor(index);
    if (!(i >= 0 && i < CAMPAIGN_SIZE)) return { ok: false, reason: "missing_mission", camp };
    const m = campaignMission(i);
    if (m.chapter > camp.unlocked) return { ok: false, reason: "locked", camp };
    const bits = bitsFrom(camp.claimed, CAMPAIGN_SIZE);
    if (hasBit(bits, i)) return { ok: false, reason: "already_claimed", camp };
    if ((camp.progress[i] || 0) < m.required) return { ok: false, reason: "not_complete", camp };
    setBit(bits, i);
    const progress = { ...camp.progress };
    const base = { ...camp.base };
    delete progress[i];
    delete base[i];
    let next = { ...camp, claimed: bitsTo(bits), progress, base, total: (camp.total || 0) + 1 };
    let unlockedChapter = null;
    if (next.unlocked < CHAPTERS - 1 && chapterStatus(next, next.unlocked).claimed >= UNLOCK_AT) {
      next = { ...next, unlocked: next.unlocked + 1 };
      unlockedChapter = next.unlocked;
    }
    return { ok: true, mission: m, reward: m.reward, unlockedChapter, camp: next };
  }

  function claimChapterChest(camp, c) {
    const st = chapterStatus(camp, c);
    if (!st.complete) return { ok: false, reason: "not_complete", camp };
    if (st.chest) return { ok: false, reason: "already_claimed", camp };
    const chests = bitsFrom(camp.chests, CHAPTERS);
    setBit(chests, c);
    return { ok: true, reward: st.reward, camp: { ...camp, chests: bitsTo(chests) } };
  }

  function campaignClaimable(camp) {
    return campaignActive(camp).filter((i) => (camp.progress[i] || 0) >= campaignMission(i).required);
  }

  return {
    DIFFICULTY,
    LEVELS,
    TYPES,
    STREAK_REWARDS,
    WEEKLY,
    SECTOR_NAMES,
    dayKey,
    weekKey,
    ensureState,
    generateDaily,
    generateWeekly,
    generateActive,
    updateAll,
    claim,
    claimable,
    canReroll,
    reroll,
    timeLeft,
    allMissions,
    CAMPAIGN_SIZE,
    CHAPTER_SIZE,
    CHAPTERS,
    UNLOCK_AT,
    chapterName,
    campaignMission,
    chapterReward,
    ensureCampaign,
    chapterStatus,
    campaignActive,
    campaignView,
    updateCampaign,
    claimCampaign,
    claimChapterChest,
    campaignClaimable
  };
});
