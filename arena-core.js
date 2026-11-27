// Star Defender online arena: the match rules shared by the Node server and by
// a browser that hosts a room itself. Pure logic, no DOM and no networking.
(function (root, factory) {
  const api = factory();
  if (typeof module === "object" && module.exports) module.exports = api;
  root.StarDefenderArena = api;
})(typeof globalThis !== "undefined" ? globalThis : this, function () {
  "use strict";

  const W = 960;
  const H = 540;
  const MAX_PLAYERS = 4;
  const COUNTDOWN = 3;
  const AUTO_START = 10;
  const COOP_FINAL_WAVE = 10;
  const PVP_TIME = 150;
  const PVP_KILLS = 8;
  // A 1v1 is best of 5 rounds: one life each per round, first to 3 round wins.
  // A round that runs out of time goes to whoever has more hull left.
  // Quick-chat lines and meme sounds share one numbered list; anything past
  // this many is ignored.
  const EMOTE_COUNT = 32;
  const BEST_OF = 5;
  const ROUND_TIME = 45;
  const ROUND_BREAK = 4.5;
  const COLORS = ["#63d7ff", "#ffd56a", "#ff5cf0", "#72ff9f"];

  // Online play uses close stand-ins for each gun, since every shot here is a
  // simple projectile.
  const WEAPONS = {
    laser: { damage: 22, rate: 0.17, speed: 650, size: 5, shots: 1, spread: 0, range: 1.1, color: "#72ff9f" },
    plasma: { damage: 42, rate: 0.34, speed: 520, size: 9, shots: 1, spread: 0, range: 1, color: "#63d7ff" },
    rockets: { damage: 34, rate: 0.42, speed: 500, size: 8, shots: 1, spread: 0, range: 1, splash: 52, color: "#ff8a5c" },
    shotgun: { damage: 14, rate: 0.48, speed: 620, size: 5, shots: 5, spread: 0.28, range: 0.75, color: "#ffd56a" },
    lightning: { damage: 18, rate: 0.15, speed: 760, size: 4, shots: 1, spread: 0, range: 1.15, pierce: 2, color: "#b489ff" },
    freeze: { damage: 17, rate: 0.2, speed: 610, size: 6, shots: 1, spread: 0, range: 1, freeze: 1.4, color: "#9ff4ff" },
    beam: { damage: 10, rate: 0.055, speed: 900, size: 3, shots: 1, spread: 0, range: 1.35, pierce: 5, color: "#ff5cf0" },
    helix: { damage: 14, rate: 0.15, speed: 600, size: 4, shots: 2, spread: 0.07, range: 1.1, color: "#5cffd6" },
    flak: { damage: 26, rate: 0.5, speed: 560, size: 7, shots: 1, spread: 0, range: 0.7, splash: 70, color: "#ffb36a" },
    disc: { damage: 30, rate: 0.4, speed: 520, size: 10, shots: 1, spread: 0, range: 1.6, pierce: 3, color: "#7affd0" },
    seeker: { damage: 16, rate: 0.3, speed: 430, size: 4, shots: 2, spread: 0.12, range: 1.8, splash: 26, color: "#ff7ab8" },
    arc: { damage: 23, rate: 0.25, speed: 920, size: 4, shots: 1, spread: 0, range: 0.85, pierce: 2, color: "#9fc8ff" },
    flame: { damage: 7, rate: 0.06, speed: 430, size: 7, shots: 1, spread: 0, range: 0.42, pierce: 3, color: "#ff8a3c" },
    rail: { damage: 130, rate: 0.9, speed: 1500, size: 6, shots: 1, spread: 0, range: 0.8, pierce: 8, color: "#e8f6ff" },
    singularity: { damage: 40, rate: 0.95, speed: 300, size: 9, shots: 1, spread: 0, range: 1.3, splash: 90, color: "#c27bff" },
    prism: { damage: 24, rate: 0.22, speed: 1100, size: 4, shots: 1, spread: 0, range: 0.9, pierce: 2, color: "#ff9ef0" },
    starfall: { damage: 44, rate: 0.5, speed: 760, size: 10, shots: 1, spread: 0, range: 1.2, splash: 70, color: "#ffd56a" },
    novabomb: { damage: 55, rate: 1.1, speed: 360, size: 9, shots: 1, spread: 0, range: 0.9, splash: 120, color: "#9ff4ff" },
    boomerang: { damage: 30, rate: 0.5, speed: 640, size: 11, shots: 1, spread: 0, range: 1.6, pierce: 6, color: "#ffd56a" },
    gatling: { damage: 9, rate: 0.06, speed: 900, size: 3, shots: 1, spread: 0, range: 1, color: "#ff6a4d" },
    stormcloud: { damage: 20, rate: 1, speed: 170, size: 14, shots: 1, spread: 0, range: 2.6, pierce: 10, color: "#b8e0ff" }
  };
  // The 100 Star Armory guns (armory-core.js). Online, every gun is open to
  // every pilot, so their stand-ins sit in the same damage range as the rest.
  // Without that file the arena still runs, with just the guns above.
  const Armory = loadArmory();
  if (Armory && Array.isArray(Armory.GUNS)) {
    for (const gun of Armory.GUNS) {
      if (!WEAPONS[gun.id]) WEAPONS[gun.id] = Armory.standIn(gun);
    }
  }
  const WEAPON_IDS = Object.keys(WEAPONS);

  // Beat Battle: this simulation is the authority for Beat Charge and
  // Overdrive in online matches. Clients only ask ("o" in their input) and
  // draw what the snapshots say; their own music timing never decides anything.
  function loadBeat() {
    if (typeof globalThis !== "undefined" && globalThis.StarBeat) return globalThis.StarBeat;
    if (typeof require === "function") {
      try {
        return require("./beat-core.js");
      } catch (err) {
        return null;
      }
    }
    return null;
  }
  const Beat = loadBeat();
  const BO = Beat ? Beat.ONLINE : null;

  function newBeat() {
    const b = Beat ? Beat.newState() : { value: 0, od: 0, cd: 0 };
    if (BO) b.bucket = BO.perSecond;
    return b;
  }

  function charge(room, p, amount) {
    if (!Beat || !p || !p.beat || !p.alive || room.status !== "playing") return;
    Beat.addCharge(p.beat, amount, room.mt || 0, BO.perSecond, Beat.CHARGE.max);
  }

  function odOn(p) {
    return Boolean(p && p.beat && p.beat.od > 0);
  }

  function loadArmory() {
    if (typeof globalThis !== "undefined" && globalThis.StarArmory) return globalThis.StarArmory;
    if (typeof require === "function") {
      try {
        return require("./armory-core.js");
      } catch (err) {
        return null;
      }
    }
    return null;
  }
  const SHIPS = {
    balanced: { speed: 1, health: 100, damage: 1, fire: 1 },
    fast: { speed: 1.25, health: 86, damage: 0.92, fire: 1.12 },
    tank: { speed: 0.84, health: 135, damage: 1.05, fire: 0.92 },
    attack: { speed: 0.96, health: 95, damage: 1.28, fire: 1.04 },
    scout: { speed: 1.23, health: 88, damage: 1, fire: 1.08 },
    ironshell: { speed: 0.88, health: 124, damage: 1.06, fire: 1 },
    striker: { speed: 1, health: 105, damage: 1.26, fire: 0.88 },
    rapidwasp: { speed: 1.05, health: 100, damage: 0.88, fire: 1.27 },
    pathfinder: { speed: 1.05, health: 105, damage: 1.05, fire: 1.05 },
    dart: { speed: 1.25, health: 88, damage: 1, fire: 1.08 },
    bulwark: { speed: 0.88, health: 127, damage: 1.07, fire: 1 },
    hammerhead: { speed: 1, health: 105, damage: 1.29, fire: 0.88 },
    buzzsaw: { speed: 1.05, health: 100, damage: 0.88, fire: 1.29 },
    ranger: { speed: 1.06, health: 106, damage: 1.06, fire: 1.06 },
    kestrel: { speed: 1.18, health: 88, damage: 1, fire: 1.18 },
    rhino: { speed: 0.88, health: 118, damage: 1.18, fire: 1 },
    lancer: { speed: 1.18, health: 88, damage: 1.18, fire: 1 },
    bastion: { speed: 0.88, health: 119, damage: 1, fire: 1.19 },
    vanguard: { speed: 1.06, health: 106, damage: 1.06, fire: 1.06 },
    cometblade: { speed: 1.29, health: 88, damage: 1, fire: 1.1 },
    fortress: { speed: 0.88, health: 131, damage: 1.08, fire: 1 },
    ravager: { speed: 1, health: 106, damage: 1.33, fire: 0.88 },
    moth: { speed: 1.06, health: 100, damage: 0.88, fire: 1.34 },
    sentinel: { speed: 1.07, health: 107, damage: 1.07, fire: 1.07 },
    phantomjet: { speed: 1.21, health: 88, damage: 1, fire: 1.21 },
    behemoth: { speed: 0.88, health: 121, damage: 1.21, fire: 1 },
    raptor: { speed: 1.21, health: 88, damage: 1.21, fire: 1 },
    citadel: { speed: 0.88, health: 121, damage: 1, fire: 1.21 },
    paladin: { speed: 1.08, health: 108, damage: 1.08, fire: 1.08 },
    hyperion: { speed: 1.33, health: 88, damage: 1, fire: 1.11 },
    colossus: { speed: 0.88, health: 135, damage: 1.09, fire: 1 },
    executioner: { speed: 1, health: 107, damage: 1.38, fire: 0.88 },
    gatlingstorm: { speed: 1.07, health: 100, damage: 0.88, fire: 1.39 },
    warden: { speed: 1.08, health: 108, damage: 1.08, fire: 1.08 },
    lightspeed: { speed: 1.23, health: 88, damage: 1, fire: 1.23 },
    mammoth: { speed: 0.88, health: 124, damage: 1.24, fire: 1 },
    falchion: { speed: 1.24, health: 88, damage: 1.24, fire: 1 },
    aegis: { speed: 0.88, health: 124, damage: 1, fire: 1.24 },
    centurion: { speed: 1.09, health: 109, damage: 1.09, fire: 1.09 },
    quicksilver: { speed: 1.37, health: 88, damage: 1, fire: 1.12 },
    ironwall: { speed: 0.88, health: 140, damage: 1.1, fire: 1 },
    annihilator: { speed: 1, health: 108, damage: 1.43, fire: 0.88 },
    hailstorm: { speed: 1.08, health: 100, damage: 0.88, fire: 1.4 },
    guardian: { speed: 1.1, health: 110, damage: 1.1, fire: 1.1 },
    afterburner: { speed: 1.26, health: 88, damage: 1, fire: 1.26 },
    titanbreaker: { speed: 0.88, health: 126, damage: 1.26, fire: 1 },
    shadowlance: { speed: 1.27, health: 88, damage: 1.27, fire: 1 },
    bulwarkprime: { speed: 0.88, health: 127, damage: 1, fire: 1.27 },
    commander: { speed: 1.11, health: 111, damage: 1.11, fire: 1.11 },
    warpracer: { speed: 1.41, health: 88, damage: 1, fire: 1.14 },
    juggernaut: { speed: 0.88, health: 144, damage: 1.11, fire: 1 },
    doombringer: { speed: 1, health: 108, damage: 1.48, fire: 0.88 },
    bulletstorm: { speed: 1.08, health: 100, damage: 0.88, fire: 1.4 },
    sovereign: { speed: 1.11, health: 111, damage: 1.11, fire: 1.11 }
  };
  const KINDS = ["drone", "hunter", "charger", "treasure", "boss"];
  const KIND_R = { drone: 17, hunter: 20, charger: 19, treasure: 24, boss: 72 };
  const KIND_SCORE = { drone: 110, hunter: 180, charger: 200, treasure: 650, boss: 1500 };
  const BOSS_TYPES = ["carrier", "splitter", "beam"];
  const PICKUPS = ["heal", "rapid", "shield"];

  function clamp(v, a, b) {
    return Math.max(a, Math.min(b, v));
  }

  function num(v, fallback = 0) {
    const n = Number(v);
    return Number.isFinite(n) ? n : fallback;
  }

  function cleanText(value, max, fallback) {
    const text = String(value == null ? "" : value).replace(/[^\p{L}\p{N} _.-]/gu, "").replace(/\s+/g, " ").trim().slice(0, max);
    return text || fallback;
  }

  function cleanId(value, max = 40) {
    return String(value == null ? "" : value).replace(/[^a-zA-Z0-9_-]/g, "").slice(0, max);
  }

  function cleanProfile(p = {}) {
    return {
      name: cleanText(p.name, 16, "Pilot"),
      avatar: cleanText(p.avatar, 2, "").toUpperCase() || cleanText(p.name, 1, "P").toUpperCase(),
      skin: cleanId(p.skin, 24) || "nova",
      weapon: WEAPONS[p.weapon] ? p.weapon : "laser",
      ship: SHIPS[p.ship] ? p.ship : "balanced",
      pass: Boolean(p.pass)
    };
  }

  function createRoom(opts = {}) {
    return {
      code: String(opts.code || "").toUpperCase(),
      mode: opts.mode === "pvp" ? "pvp" : "coop",
      isPublic: Boolean(opts.isPublic),
      // Quick Match duels are 1v1 rooms; practice rooms hold you and a bot.
      max: Number(opts.max) >= 1 ? Math.min(MAX_PLAYERS, Math.floor(Number(opts.max))) : MAX_PLAYERS,
      duel: Boolean(opts.duel),
      practice: Boolean(opts.practice),
      pvpTime: Number(opts.pvpTime) > 0 ? Number(opts.pvpTime) : PVP_TIME,
      roundTime: Number(opts.roundTime) > 0 ? Number(opts.roundTime) : ROUND_TIME,
      rounds: null,
      hostId: null,
      status: "lobby",
      autoStart: 0,
      countdown: 0,
      time: 0,
      wave: 1,
      waveKills: 0,
      score: 0,
      lives: 0,
      win: false,
      endReason: "",
      endedAt: 0,
      spawnTimer: 1,
      bossWave: 0,
      nextId: 1,
      players: [],
      bullets: [],
      shots: [],
      enemies: [],
      pickups: [],
      events: [],
      results: null,
      // Beat Battle: the match's song and its clock (runs from the first
      // countdown through round breaks, so every pilot's music lines up)
      song: "",
      mt: 0,
      matchNo: 0,
      version: 0
    };
  }

  function playerById(room, id) {
    return room.players.find((p) => p.id === id) || null;
  }

  // PvP sides: pilots in even seats start on the left facing right, pilots in
  // odd seats on the right facing left, so rivals face each other across the
  // arena. Each side keeps to its own half; monsters cross the middle.
  const MID_GAP = 50;
  function sideOf(room, p) {
    return room.mode === "pvp" && p.slot % 2 === 1 ? -1 : 1;
  }

  function xLimits(room, p) {
    if (room.mode !== "pvp") return [28, W - 28];
    return p.dir < 0 ? [W / 2 + MID_GAP, W - 28] : [28, W / 2 - MID_GAP];
  }

  function homeX(room, p, inset = 110) {
    return p.dir < 0 ? W - inset : inset;
  }

  function addPlayer(room, id, profile) {
    if (playerById(room, id)) return { ok: true, rejoined: true };
    if (room.players.length >= (room.max || MAX_PLAYERS)) return { ok: false, error: "Room is full." };
    if (room.status === "playing" && room.mode === "pvp") return { ok: false, error: "Match already started." };
    const prof = cleanProfile(profile);
    const used = new Set(room.players.map((p) => p.slot));
    let slot = 0;
    while (used.has(slot)) slot += 1;
    const ship = SHIPS[prof.ship];
    const player = {
      id: String(id),
      slot,
      ...prof,
      color: COLORS[slot % COLORS.length],
      dir: room.mode === "pvp" && slot % 2 === 1 ? -1 : 1,
      x: room.mode === "pvp" && slot % 2 === 1 ? W - 110 : 110,
      y: 140 + slot * 80,
      angle: 0,
      health: ship.health,
      maxHealth: ship.health,
      alive: true,
      respawnIn: 0,
      inv: 2,
      score: 0,
      kills: 0,
      deaths: 0,
      fireCooldown: 0,
      rapid: 0,
      ready: false,
      beat: newBeat(),
      input: { dx: 0, dy: 0, fire: false, od: false }
    };
    room.players.push(player);
    if (!room.hostId) room.hostId = player.id;
    if (room.status === "playing") {
      // Joining a co-op match in progress: arrive with a short shield.
      player.inv = 3;
      player.x = 90;
      room.lives += 1;
    }
    bump(room);
    return { ok: true };
  }

  function removePlayer(room, id) {
    const before = room.players.length;
    room.players = room.players.filter((p) => p.id !== String(id));
    if (room.players.length === before) return false;
    room.bullets = room.bullets.filter((b) => b.owner !== String(id));
    if (room.hostId === String(id)) room.hostId = room.players[0]?.id || null;
    if (room.status === "playing" && room.mode === "pvp" && room.players.length < 2) endMatch(room, "opponent_left");
    bump(room);
    return true;
  }

  function setProfile(room, id, profile) {
    const p = playerById(room, id);
    if (!p) return;
    const prof = cleanProfile({ ...p, ...profile });
    const changed = ["name", "avatar", "skin", "weapon", "ship", "pass"].some((k) => p[k] !== prof[k]);
    if (!changed) return;
    Object.assign(p, prof);
    bump(room);
  }

  function setReady(room, id, ready) {
    const p = playerById(room, id);
    if (!p || p.ready === Boolean(ready)) return;
    p.ready = Boolean(ready);
    bump(room);
  }

  function setInput(room, id, input = {}) {
    const p = playerById(room, id);
    if (!p) return;
    p.input = {
      dx: clamp(num(input.dx), -1, 1),
      dy: clamp(num(input.dy), -1, 1),
      fire: Boolean(input.fire || input.f),
      od: Boolean(input.o || input.od)
    };
  }

  function setMode(room, mode) {
    if (room.status === "playing" || room.status === "countdown") return;
    const next = mode === "pvp" ? "pvp" : "coop";
    if (room.mode === next) return;
    room.mode = next;
    bump(room);
  }

  function canStart(room) {
    if (room.status !== "lobby" && room.status !== "ended") return false;
    return room.mode === "pvp" ? room.players.length >= 2 : room.players.length >= 1;
  }

  function wantsRematch(room) {
    return Boolean(room.duel && !room.practice && room.status === "ended" && room.players.length === 2 && room.players.every((p) => p.ready && !p.bot));
  }

  function start(room) {
    if (!canStart(room)) return false;
    room.status = "countdown";
    room.countdown = COUNTDOWN;
    room.autoStart = 0;
    room.matchNo = (room.matchNo || 0) + 1;
    room.song = Beat ? Beat.onlineSong(room.code, room.matchNo) : "";
    room.mt = 0;
    resetMatch(room);
    bump(room);
    return true;
  }

  function resetMatch(room) {
    room.time = 0;
    room.wave = 1;
    room.waveKills = 0;
    room.score = 0;
    room.win = false;
    room.endReason = "";
    room.results = null;
    room.spawnTimer = 1.2;
    room.bossWave = 0;
    room.bullets = [];
    room.shots = [];
    room.enemies = [];
    room.pickups = [];
    room.events = [];
    room.lives = room.mode === "coop" ? Math.max(3, 2 + room.players.length) : 0;
    room.rounds = room.mode === "pvp" && room.players.length === 2 ? { bestOf: BEST_OF, round: 1, time: 0, last: null, log: [] } : null;
    for (const p of room.players) p.dir = sideOf(room, p);
    room.players.forEach((p) => {
      const ship = SHIPS[p.ship];
      const mates = room.players.filter((q) => q.dir === p.dir);
      const i = mates.indexOf(p);
      p.x = homeX(room, p);
      p.y = H / 2 + (i - (mates.length - 1) / 2) * 90;
      p.angle = 0;
      p.maxHealth = ship.health;
      p.health = ship.health;
      p.alive = true;
      p.respawnIn = 0;
      p.inv = 2.5;
      p.score = 0;
      p.kills = 0;
      p.deaths = 0;
      p.fireCooldown = 0.3;
      p.rapid = 0;
      p.ready = false;
      p.wins = 0;
      p.beat = newBeat();
    });
  }

  // Between rounds: everyone back to their side with a full hull.
  function resetRound(room) {
    room.bullets = [];
    room.shots = [];
    room.enemies = [];
    room.pickups = [];
    room.spawnTimer = 1.2;
    for (const p of room.players) {
      const ship = SHIPS[p.ship];
      p.x = homeX(room, p);
      p.y = H / 2;
      p.angle = 0;
      p.maxHealth = ship.health;
      p.health = ship.health;
      p.alive = true;
      p.respawnIn = 0;
      p.inv = 1.5;
      p.rapid = 0;
      p.fireCooldown = 0.3;
      p.input = { dx: 0, dy: 0, fire: false, od: false };
      // a new round: Overdrive stops, the meter stays
      if (p.beat) {
        p.beat.od = 0;
        p.beat.cd = 0;
      }
    }
  }

  function endRound(room, winner, reason) {
    const R = room.rounds;
    if (!R || room.status !== "playing") return;
    if (winner) winner.wins = (winner.wins || 0) + 1;
    R.last = { n: R.round, winner: winner ? winner.id : null, reason };
    R.log.push(R.last.winner);
    event(room, ["r", R.round, winner ? winner.slot : -1, reason === "time" ? 1 : 0]);
    const need = Math.ceil(R.bestOf / 2);
    const top = Math.max(...room.players.map((p) => p.wins || 0));
    if (top >= need || R.round >= R.bestOf) {
      endMatch(room, "rounds");
      return;
    }
    R.round += 1;
    R.time = 0;
    resetRound(room);
    room.status = "countdown";
    room.countdown = ROUND_BREAK;
    bump(room);
  }

  function bump(room) {
    room.version += 1;
  }

  function event(room, ev) {
    if (room.events.length < 24) room.events.push(ev);
  }

  function hit(a, ar, b, br) {
    const dx = a.x - b.x;
    const dy = a.y - b.y;
    const r = ar + br;
    return dx * dx + dy * dy < r * r;
  }

  // Advance the room. `dt` in seconds (the server and hosts tick at ~30 Hz).
  function tick(room, dt) {
    dt = clamp(num(dt, 0), 0, 0.1);
    if (room.status === "lobby") {
      if (room.isPublic && canStart(room) && room.players.length >= 2) {
        if (!room.autoStart) {
          room.autoStart = room.players.length >= MAX_PLAYERS ? 3 : AUTO_START;
          bump(room);
        }
        const before = Math.ceil(room.autoStart);
        room.autoStart = Math.max(0.001, room.autoStart - dt);
        if (Math.ceil(room.autoStart) !== before) bump(room);
        if (room.autoStart <= 0.002) start(room);
      } else if (room.autoStart) {
        room.autoStart = 0;
        bump(room);
      }
      return;
    }
    if (room.status === "countdown") {
      room.mt = (room.mt || 0) + dt;
      room.countdown -= dt;
      if (room.countdown <= 0) {
        room.status = "playing";
        room.countdown = 0;
        bump(room);
      }
      return;
    }
    if (room.status === "ended") {
      // Quick Match 1v1 rematch: when both pilots tap Rematch (their ready
      // flag), the same pair plays a new best of 5 in the same room.
      if (wantsRematch(room)) {
        start(room);
        return;
      }
      // Public rooms reopen for the next round on their own.
      room.endedFor = (room.endedFor || 0) + dt;
      if (room.isPublic && room.endedFor > 15) {
        room.status = "lobby";
        room.endedFor = 0;
        bump(room);
      }
      return;
    }
    if (room.status !== "playing") return;
    room.time += dt;
    room.mt = (room.mt || 0) + dt;
    for (const p of room.players) updatePlayer(room, p, dt);
    if (room.rounds && room.status === "playing") {
      room.rounds.time += dt;
      if (room.rounds.time >= room.roundTime) {
        // time's up: more hull left wins the round
        const [a, b] = room.players;
        const ra = a && a.alive ? a.health / a.maxHealth : 0;
        const rb = b && b.alive ? b.health / b.maxHealth : 0;
        endRound(room, Math.abs(ra - rb) < 0.001 ? null : ra > rb ? a : b, "time");
        if (room.status !== "playing") return;
      }
    }
    updateSpawns(room, dt);
    updateEnemies(room, dt);
    updateBullets(room, dt);
    updateShots(room, dt);
    updatePickups(room, dt);
    room.bullets = room.bullets.filter((b) => !b.dead && b.life > 0 && b.x < W + 40 && b.x > -40 && b.y > -40 && b.y < H + 40);
    room.shots = room.shots.filter((s) => !s.dead && s.x > -30 && s.x < W + 30 && s.y > -30 && s.y < H + 30);
    room.enemies = room.enemies.filter((e) => !e.dead && e.x > -140);
    room.pickups = room.pickups.filter((k) => !k.dead && k.x > -30 && k.x < W + 30 && k.t < 12);
    checkEnd(room);
  }

  function updatePlayer(room, p, dt) {
    p.inv = Math.max(0, p.inv - dt);
    p.rapid = Math.max(0, p.rapid - dt);
    if (!p.alive) {
      if (p.beat && p.beat.od > 0) {
        p.beat.od = 0;
        p.beat.cd = BO ? BO.cooldown : 0;
      }
      if (p.respawnIn <= 0 && room.mode === "coop" && room.lives > 0) {
        // A teammate joined (or a life came back): this pilot gets back in.
        room.lives -= 1;
        p.respawnIn = 3;
      }
      if (p.respawnIn > 0) {
        p.respawnIn = Math.max(0, p.respawnIn - dt);
        if (p.respawnIn === 0) {
          p.alive = true;
          p.health = Math.ceil(p.maxHealth * 0.8);
          p.inv = 2.5;
          p.x = homeX(room, p, 90);
          p.y = clamp(H / 2 + (Math.random() - 0.5) * 220, 60, H - 60);
        }
      }
      return;
    }
    const ship = SHIPS[p.ship];
    const len = Math.hypot(p.input.dx, p.input.dy);
    const k = len > 1 ? 1 / len : 1;
    const speed = 270 * ship.speed;
    const [minX, maxX] = xLimits(room, p);
    p.x = clamp(p.x + p.input.dx * k * speed * dt, minX, maxX);
    p.y = clamp(p.y + p.input.dy * k * speed * dt, 30, H - 30);
    const targetAngle = clamp(p.input.dy * 0.35, -0.35, 0.35);
    p.angle += (targetAngle - p.angle) * Math.min(1, dt * 10);
    p.fireCooldown = Math.max(0, p.fireCooldown - dt);
    if (Beat && p.beat) {
      Beat.tickOverdrive(p.beat, dt, BO);
      if (p.input.od && Beat.startOverdrive(p.beat, BO)) event(room, ["o", p.slot, 0, 0]);
    }
    if (p.input.fire && p.fireCooldown <= 0) fire(room, p);
  }

  function fire(room, p) {
    const weapon = WEAPONS[p.weapon] || WEAPONS.laser;
    const ship = SHIPS[p.ship];
    for (let i = 0; i < weapon.shots; i += 1) {
      const spread = (i - (weapon.shots - 1) / 2) * (weapon.spread || 0);
      const dir = p.dir || 1;
      room.bullets.push({
        owner: p.id,
        slot: p.slot,
        x: p.x + 24 * dir,
        y: p.y + (weapon.shots === 2 ? (i ? 6 : -6) : 0),
        vx: dir * weapon.speed * Math.cos(spread),
        vy: weapon.speed * Math.sin(spread),
        r: weapon.size,
        damage: Math.round(weapon.damage * ship.damage * (odOn(p) ? BO.damage : 1)),
        life: weapon.range,
        pierce: weapon.pierce || 0,
        splash: weapon.splash || 0,
        freeze: weapon.freeze || 0,
        hits: null
      });
    }
    p.fireCooldown = (weapon.rate / ship.fire) * (p.rapid > 0 ? 0.55 : 1) / (odOn(p) ? BO.rate : 1);
  }

  function playersScale(room) {
    return 0.8 + 0.25 * Math.max(1, room.players.length);
  }

  function updateSpawns(room, dt) {
    if (room.mode === "coop" && room.wave % 5 === 0 && room.bossWave !== room.wave) {
      room.bossWave = room.wave;
      spawnEnemy(room, "boss");
      event(room, ["b", 0, 0, 0]);
    }
    const bossAlive = room.enemies.some((e) => e.kind === "boss");
    room.spawnTimer -= dt;
    if (room.spawnTimer > 0) return;
    const base = Math.max(0.38, 1.15 - room.wave * 0.07);
    const crowd = room.mode === "pvp" ? 1.8 : 1 / (0.75 + 0.25 * room.players.length);
    room.spawnTimer = base * crowd * (bossAlive ? 1.8 : 1);
    if (room.enemies.length >= 22) return;
    const roll = Math.random();
    let kind = roll < 0.03 ? "treasure" : roll < 0.25 + room.wave * 0.01 ? "hunter" : roll < 0.38 + room.wave * 0.015 && room.wave >= 2 ? "charger" : "drone";
    if (room.mode === "pvp" && kind === "charger") kind = "drone";
    spawnEnemy(room, kind);
  }

  function spawnEnemy(room, kind) {
    const scale = playersScale(room);
    const wave = room.wave;
    const base = { drone: 34 + wave * 6, hunter: 48 + wave * 7, charger: 40 + wave * 6, treasure: 90 + wave * 6, boss: 420 + wave * 80 }[kind];
    const hp = Math.round(base * (kind === "boss" ? scale * 1.2 : scale));
    const e = {
      id: room.nextId++,
      kind,
      x: W + (kind === "boss" ? 100 : 40),
      y: kind === "boss" ? H / 2 : 55 + Math.random() * (H - 110),
      r: KIND_R[kind],
      hp,
      maxHp: hp,
      t: Math.random() * 10,
      slow: 0,
      shot: 1 + Math.random() * 1.2,
      phase: 0,
      aimX: 0,
      aimY: 0,
      vx: 0,
      vy: 0,
      bossType: kind === "boss" ? BOSS_TYPES[(Math.floor(wave / 5) - 1 + BOSS_TYPES.length) % BOSS_TYPES.length] : "",
      enraged: false,
      hitBy: null
    };
    if (room.mode === "pvp" && kind !== "boss") {
      // the middle lane, so neither side meets them first
      const down = Math.random() < 0.5;
      e.lane = W / 2 + (Math.random() - 0.5) * 160;
      e.x = e.lane;
      e.y = down ? -40 : H + 40;
      e.vy = down ? 1 : -1;
    }
    room.enemies.push(e);
    return e;
  }

  function nearestPlayer(room, x, y) {
    let best = null;
    let bestD = Infinity;
    for (const p of room.players) {
      if (!p.alive) continue;
      const d = Math.hypot(p.x - x, p.y - y);
      if (d < bestD) {
        bestD = d;
        best = p;
      }
    }
    return best;
  }

  function enemyShoot(room, e, target, speed, count, spreadAngle) {
    const a = Math.atan2(target.y - e.y, target.x - e.x);
    for (let i = 0; i < count; i += 1) {
      const off = count > 1 ? (i - (count - 1) / 2) * spreadAngle : 0;
      if (room.shots.length >= 40) return;
      room.shots.push({ x: e.x - e.r * 0.6, y: e.y, vx: Math.cos(a + off) * speed, vy: Math.sin(a + off) * speed, r: 5, damage: e.kind === "boss" ? 14 : 10 });
    }
  }

  function updateEnemies(room, dt) {
    for (const e of room.enemies) {
      e.t += dt;
      e.slow = Math.max(0, e.slow - dt);
      const slowK = e.slow > 0 ? 0.45 : 1;
      if (e.kind === "boss") {
        const targetX = W - 150;
        e.x += (targetX - e.x) * Math.min(1, dt * 0.8);
        e.y = H / 2 + Math.sin(e.t * 0.7) * (H / 2 - 110);
        e.enraged = e.hp < e.maxHp * 0.5;
        e.shot -= dt * slowK;
        if (e.shot <= 0) {
          const target = nearestPlayer(room, e.x, e.y);
          if (target) enemyShoot(room, e, target, 250, e.enraged ? 7 : 5, 0.16);
          e.shot = e.enraged ? 1.15 : 1.8;
        }
      } else if (e.kind === "charger") {
        if (e.phase === 0) {
          e.x -= 120 * slowK * dt;
          if (e.x < W * 0.72) {
            e.phase = 1;
            e.shot = 0.8;
          }
        } else if (e.phase === 1) {
          const target = nearestPlayer(room, e.x, e.y);
          if (target) {
            e.aimX = target.x;
            e.aimY = target.y;
          }
          e.shot -= dt;
          if (e.shot <= 0) {
            const a = Math.atan2(e.aimY - e.y, e.aimX - e.x);
            e.vx = Math.cos(a) * 480;
            e.vy = Math.sin(a) * 480;
            e.phase = 2;
          }
        } else {
          e.x += e.vx * slowK * dt;
          e.y += e.vy * slowK * dt;
          if (e.y < -60 || e.y > H + 60) e.dead = true;
        }
      } else if (e.lane !== undefined) {
        // PvP: down (or up) the middle, weaving a little
        const speed = e.kind === "hunter" ? 92 : e.kind === "treasure" ? 120 : 86;
        e.y += e.vy * speed * slowK * dt;
        e.x = e.lane + Math.sin(e.t * 2.2) * 34;
        if (e.y < -70 || e.y > H + 70) e.dead = true;
        if (e.kind === "hunter" && e.y > 20 && e.y < H - 20) {
          e.shot -= dt * slowK;
          if (e.shot <= 0) {
            const target = nearestPlayer(room, e.x, e.y);
            if (target) enemyShoot(room, e, target, 240, 1, 0);
            e.shot = 1.9 + Math.random() * 0.7;
          }
        }
      } else {
        const speed = e.kind === "hunter" ? 120 : e.kind === "treasure" ? 160 : 112;
        e.x -= speed * slowK * dt;
        e.y = clamp(e.y + Math.sin(e.t * 3.2) * 34 * dt, 30, H - 30);
        if (e.kind === "hunter" && e.x < W - 30) {
          e.shot -= dt * slowK;
          if (e.shot <= 0) {
            const target = nearestPlayer(room, e.x, e.y);
            if (target && target.x < e.x) enemyShoot(room, e, target, 260, 1, 0);
            e.shot = 1.7 + Math.random() * 0.6;
          }
        }
      }
      for (const p of room.players) {
        if (!p.alive || e.dead) continue;
        if (hit(e, e.r, p, 18)) {
          damagePlayer(room, p, e.kind === "boss" ? 24 : 16, null);
          if (e.kind !== "boss") {
            e.hp -= 30;
            if (e.hp <= 0) killEnemy(room, e, p);
          }
        }
      }
    }
  }

  function updateBullets(room, dt) {
    for (const b of room.bullets) {
      b.x += b.vx * dt;
      b.y += b.vy * dt;
      b.life -= dt;
      if (room.mode === "pvp") {
        for (const p of room.players) {
          if (b.dead || p.id === b.owner || !p.alive || p.inv > 0) continue;
          if (hit(b, b.r, p, 16)) {
            const owner = playerById(room, b.owner);
            if (owner && BO) charge(room, owner, b.damage * 0.5 * BO.rivalHit);
            damagePlayer(room, p, b.damage * 0.5, owner);
            b.dead = true;
          }
        }
      }
      for (const e of room.enemies) {
        if (b.dead || e.dead) continue;
        if (b.hits && b.hits.has(e.id)) continue;
        if (!hit(b, b.r, e, e.r)) continue;
        const owner = playerById(room, b.owner);
        e.hp -= b.damage;
        if (owner && BO) charge(room, owner, BO.enemyHit);
        if (b.freeze) e.slow = Math.max(e.slow, b.freeze);
        if (b.splash) splash(room, e, b, owner);
        if (room.events.length < 18 && Math.random() < 0.4) event(room, ["h", Math.round(b.x), Math.round(b.y), b.slot]);
        if (e.hp <= 0) killEnemy(room, e, owner);
        if (b.pierce > 0) {
          b.pierce -= 1;
          (b.hits ||= new Set()).add(e.id);
        } else b.dead = true;
      }
    }
  }

  function splash(room, center, b, owner) {
    for (const e of room.enemies) {
      if (e === center || e.dead) continue;
      if (Math.hypot(e.x - center.x, e.y - center.y) <= b.splash + e.r) {
        e.hp -= Math.round(b.damage * 0.45);
        if (e.hp <= 0) killEnemy(room, e, owner);
      }
    }
  }

  function updateShots(room, dt) {
    for (const s of room.shots) {
      s.x += s.vx * dt;
      s.y += s.vy * dt;
      for (const p of room.players) {
        if (s.dead || !p.alive) continue;
        if (hit(s, s.r, p, 14)) {
          damagePlayer(room, p, s.damage, null);
          s.dead = true;
        }
      }
    }
  }

  function updatePickups(room, dt) {
    for (const k of room.pickups) {
      k.x += (k.vx === undefined ? -60 : k.vx) * dt;
      k.t += dt;
      for (const p of room.players) {
        if (k.dead || !p.alive) continue;
        if (hit(k, 14, p, 20)) {
          k.dead = true;
          if (k.type === "heal") p.health = Math.min(p.maxHealth, p.health + 35);
          else if (k.type === "rapid") p.rapid = 7;
          else p.inv = Math.max(p.inv, 4);
          p.score += 50;
          if (room.mode === "coop") room.score += 50;
          event(room, ["p", Math.round(k.x), Math.round(k.y), PICKUPS.indexOf(k.type)]);
        }
      }
    }
  }

  function damagePlayer(room, p, amount, attacker) {
    if (!p.alive || p.inv > 0) return;
    if (odOn(p)) amount *= BO.guard;
    p.health -= amount;
    p.inv = 0.35;
    if (p.health > 0) return;
    p.health = 0;
    p.alive = false;
    p.deaths += 1;
    event(room, ["d", Math.round(p.x), Math.round(p.y), p.slot]);
    if (room.mode === "pvp") {
      p.respawnIn = room.rounds ? 0 : 2.5;
      if (attacker && attacker !== p) {
        attacker.kills += 1;
        attacker.score += 500;
        event(room, ["k", attacker.slot, p.slot, 0]);
      }
      if (room.rounds) {
        const other = room.players.find((q) => q !== p && q.alive) || null;
        endRound(room, other, "down");
      }
    } else if (room.lives > 0) {
      room.lives -= 1;
      p.respawnIn = 3;
    } else {
      p.respawnIn = 0;
    }
    bump(room);
  }

  function killEnemy(room, e, owner) {
    if (e.dead) return;
    e.dead = true;
    const points = KIND_SCORE[e.kind] + (e.kind === "boss" ? room.wave * 100 : 0);
    if (owner) {
      owner.score += points;
      if (room.mode === "pvp") owner.score += 0;
      if (BO) charge(room, owner, BO.kill[e.kind] || 4);
    }
    if (room.mode === "coop") room.score += points;
    event(room, ["x", Math.round(e.x), Math.round(e.y), KINDS.indexOf(e.kind)]);
    const drop = e.kind === "treasure" || e.kind === "boss" ? 1 : 0.07;
    if (Math.random() < drop && room.pickups.length < 6) {
      const roll = Math.random();
      // in PvP the drop drifts toward the side of whoever earned it
      const vx = room.mode === "pvp" ? (owner ? -(owner.dir || 1) * 70 : 0) : -60;
      room.pickups.push({ id: room.nextId++, type: roll < 0.45 ? "heal" : roll < 0.8 ? "rapid" : "shield", x: e.x, y: clamp(e.y, 40, H - 40), t: 0, vx });
    }
    if (room.mode === "coop") {
      room.waveKills += e.kind === "boss" ? 0 : 1;
      if (e.kind === "boss") {
        if (room.wave >= COOP_FINAL_WAVE) {
          room.win = true;
          endMatch(room, "victory");
          return;
        }
        room.wave += 1;
        room.waveKills = 0;
        event(room, ["w", room.wave, 0, 0]);
        bump(room);
      } else if (room.wave % 5 !== 0 && room.waveKills >= 9 + room.wave * 2) {
        room.wave += 1;
        room.waveKills = 0;
        event(room, ["w", room.wave, 0, 0]);
        bump(room);
      }
    }
  }

  function checkEnd(room) {
    if (room.status !== "playing") return;
    if (room.mode === "pvp") {
      if (room.rounds) {
        if (room.players.length < 2) endMatch(room, "opponent_left");
        return;
      }
      if (room.time >= room.pvpTime) endMatch(room, "time");
      else if (room.players.some((p) => p.kills >= PVP_KILLS)) endMatch(room, "kills");
      else if (room.players.length < 2) endMatch(room, "opponent_left");
      return;
    }
    if (!room.players.length) {
      endMatch(room, "empty");
      return;
    }
    if (room.lives <= 0 && room.players.every((p) => !p.alive && p.respawnIn <= 0)) endMatch(room, "defeat");
  }

  function endMatch(room, reason) {
    if (room.status === "ended") return;
    room.status = "ended";
    room.endedFor = 0;
    room.endReason = reason;
    room.results = results(room);
    room.players.forEach((p) => {
      p.ready = false;
      p.input = { dx: 0, dy: 0, fire: false };
    });
    room.autoStart = 0;
    bump(room);
  }

  function results(room) {
    const R = room.rounds;
    const ranked = R ? [...room.players].sort((a, b) => (b.wins || 0) - (a.wins || 0) || b.kills - a.kills || b.score - a.score) : [...room.players].sort((a, b) => b.score - a.score || b.kills - a.kills);
    const draw = Boolean(R && ranked.length === 2 && (ranked[0].wins || 0) === (ranked[1].wins || 0) && room.endReason !== "opponent_left");
    return {
      rounds: R ? { bestOf: R.bestOf, played: R.log.length, log: R.log.slice() } : null,
      draw,
      mode: room.mode,
      reason: room.endReason,
      win: room.mode === "coop" ? room.win : true,
      wave: room.wave,
      teamScore: room.score,
      time: Math.round(room.time),
      winner: room.mode === "pvp" && !draw ? ranked[0]?.id || null : null,
      players: ranked.map((p, i) => ({ id: p.id, name: p.name, avatar: p.avatar, color: p.color, skin: p.skin, score: p.score, kills: p.kills, deaths: p.deaths, wins: R ? p.wins || 0 : undefined, place: i + 1 }))
    };
  }

  // Lobby info everyone in the room sees.
  function roomInfo(room) {
    return {
      code: room.code,
      mode: room.mode,
      isPublic: room.isPublic,
      duel: room.duel ? 1 : 0,
      practice: room.practice ? 1 : 0,
      status: room.status,
      hostId: room.hostId,
      autoStart: room.autoStart ? Math.ceil(room.autoStart) : 0,
      max: room.max || MAX_PLAYERS,
      canStart: canStart(room),
      rounds: room.rounds ? { bestOf: room.rounds.bestOf, round: room.rounds.round, last: room.rounds.last } : null,
      results: room.status === "ended" ? room.results : null,
      players: room.players.map((p) => ({
        id: p.id,
        slot: p.slot,
        name: p.name,
        avatar: p.avatar,
        color: p.color,
        skin: p.skin,
        weapon: p.weapon,
        ship: p.ship,
        pass: p.pass,
        ready: p.ready,
        host: p.id === room.hostId,
        bot: p.bot ? 1 : 0,
        wins: room.rounds ? p.wins || 0 : undefined,
        rating: Number.isFinite(p.rating) ? p.rating : undefined,
        ping: Number.isFinite(p.ping) ? p.ping : undefined,
        away: p.away ? 1 : 0
      }))
    };
  }

  function r1(v) {
    return Math.round(v);
  }

  // Compact snapshot. Clears the pending events. `maxBytes` trims bullets and
  // enemy shots until the JSON fits (rooms hosted in a browser have a size cap).
  function encodeSnapshot(room, maxBytes = 0) {
    const snap = {
      v: 1,
      s: room.status,
      m: room.mode,
      t: Math.round(room.time * 10) / 10,
      w: room.wave,
      sc: room.score,
      l: room.lives,
      cd: Math.round(room.countdown * 10) / 10,
      tl: room.rounds ? Math.max(0, Math.ceil(room.roundTime - room.rounds.time)) : room.mode === "pvp" ? Math.max(0, Math.ceil(room.pvpTime - room.time)) : 0,
      p: room.players.map((p) => [p.id, r1(p.x), r1(p.y), Math.round(p.angle * 100), Math.max(0, Math.round(p.health)), p.maxHealth, (p.alive ? 1 : 0) | (p.inv > 0.4 ? 2 : 0) | (p.rapid > 0 ? 4 : 0) | (p.dir < 0 ? 8 : 0), p.score, p.kills, p.deaths, Math.round(p.respawnIn * 10), p.beat ? Math.floor(p.beat.value) : 0, p.beat ? Math.round(p.beat.od * 10) : 0, p.beat ? Math.round(p.beat.cd * 10) : 0]),
      mt: Math.round((room.mt || 0) * 100) / 100,
      ms: Beat ? Beat.ONLINE_SONGS.indexOf(room.song) : -1,
      e: room.enemies.map((e) => [e.id, KINDS.indexOf(e.kind), r1(e.x), r1(e.y), Math.max(0, Math.round(e.hp)), e.maxHp, e.kind === "boss" ? BOSS_TYPES.indexOf(e.bossType) * 2 + (e.enraged ? 1 : 0) : e.kind === "charger" ? e.phase : 0, e.slow > 0 ? 1 : 0]),
      b: room.bullets.slice(-70).map((b) => [r1(b.x), r1(b.y), Math.round(b.vx / 10), Math.round(b.vy / 10), b.slot, b.r]),
      es: room.shots.slice(-30).map((s) => [r1(s.x), r1(s.y), Math.round(s.vx / 10), Math.round(s.vy / 10)]),
      k: room.pickups.map((k) => [k.id, PICKUPS.indexOf(k.type), r1(k.x), r1(k.y), Math.round(k.vx === undefined ? -60 : k.vx)]),
      ev: room.events.slice(0, 20)
    };
    room.events = [];
    if (maxBytes > 0) {
      let size = JSON.stringify(snap).length;
      while (size > maxBytes && (snap.b.length || snap.es.length || snap.ev.length)) {
        if (snap.b.length > 10) snap.b.splice(0, Math.ceil(snap.b.length / 4));
        else if (snap.es.length > 6) snap.es.splice(0, Math.ceil(snap.es.length / 3));
        else if (snap.ev.length) snap.ev.splice(0, snap.ev.length);
        else if (snap.b.length) snap.b.splice(0, snap.b.length);
        else snap.es.splice(0, snap.es.length);
        size = JSON.stringify(snap).length;
      }
    }
    return snap;
  }

  function decodeSnapshot(s) {
    if (!s || s.v !== 1) return null;
    return {
      status: s.s,
      mode: s.m,
      time: num(s.t),
      wave: num(s.w, 1),
      score: num(s.sc),
      lives: num(s.l),
      countdown: num(s.cd),
      timeLeft: num(s.tl),
      musicTime: num(s.mt),
      song: Beat && num(s.ms, -1) >= 0 ? Beat.ONLINE_SONGS[num(s.ms)] || "" : "",
      players: (s.p || []).map((p) => ({ id: String(p[0]), x: num(p[1]), y: num(p[2]), angle: num(p[3]) / 100, health: num(p[4]), maxHealth: num(p[5], 100) || 100, alive: Boolean(p[6] & 1), inv: Boolean(p[6] & 2), rapid: Boolean(p[6] & 4), left: Boolean(p[6] & 8), score: num(p[7]), kills: num(p[8]), deaths: num(p[9]), respawnIn: num(p[10]) / 10, charge: clamp(num(p[11]), 0, 100), od: num(p[12]) / 10, odCd: num(p[13]) / 10 })),
      enemies: (s.e || []).map((e) => {
        const kind = KINDS[e[1]] || "drone";
        const extra = num(e[6]);
        return { id: e[0], kind, x: num(e[2]), y: num(e[3]), r: KIND_R[kind], hp: num(e[4]), maxHp: num(e[5], 1) || 1, bossType: kind === "boss" ? BOSS_TYPES[Math.floor(extra / 2)] || "carrier" : "", enraged: kind === "boss" && extra % 2 === 1, phase: kind === "charger" ? ["approach", "aim", "charge"][extra] || "approach" : "", slow: e[7] ? 1 : 0 };
      }),
      bullets: (s.b || []).map((b) => ({ x: num(b[0]), y: num(b[1]), vx: num(b[2]) * 10, vy: num(b[3]) * 10, slot: num(b[4]), r: num(b[5], 4) })),
      shots: (s.es || []).map((x) => ({ x: num(x[0]), y: num(x[1]), vx: num(x[2]) * 10, vy: num(x[3]) * 10, r: 5 })),
      pickups: (s.k || []).map((k) => ({ id: k[0], type: PICKUPS[k[1]] || "heal", x: num(k[2]), y: num(k[3]), vx: k.length > 4 ? num(k[4]) : -60 })),
      events: Array.isArray(s.ev) ? s.ev : []
    };
  }

  // The practice bot: a plain, beatable opponent for while you wait. It lines
  // up with its rival from behind (everyone fires to the right), dodges shots
  // coming at it, aims a little off on purpose and reacts with a short delay.
  function botInput(room, id, skill = 0.55) {
    const me = playerById(room, id);
    if (!me || !me.alive || room.status !== "playing") return { dx: 0, dy: 0, fire: false };
    const dir = me.dir || 1;
    const brain = me.brain || (me.brain = { aimOff: 0, next: 0, dodge: 0, dodgeDir: 1, wobble: 0 });
    if (room.time >= brain.next) {
      brain.next = room.time + 0.5 + Math.random() * 0.7;
      brain.aimOff = (Math.random() - 0.5) * 70 * (1.2 - skill);
      brain.wobble = (Math.random() - 0.5) * 120;
    }
    const rival = room.players.filter((p) => p.id !== id && p.alive && (p.dir || 1) !== dir).sort((a, b) => Math.abs(a.y - me.y) - Math.abs(b.y - me.y))[0];
    let dx = 0;
    let dy = 0;
    // Dodge the nearest shot that is about to hit.
    let threat = null;
    for (const b of room.bullets) {
      if (b.owner === id || Math.sign(b.vx) !== -dir) continue;
      const ahead = (b.x - me.x) * dir;
      if (ahead < 0 || ahead > 320) continue;
      const t = ahead / Math.abs(b.vx);
      const yAt = b.y + b.vy * t;
      if (Math.abs(yAt - me.y) < 26 && (!threat || t < threat.t)) threat = { t, y: yAt };
    }
    for (const s of room.shots) {
      if (Math.hypot(s.x - me.x, s.y - me.y) < 90) threat = threat || { t: 0.2, y: s.y };
    }
    if (threat && Math.random() < 0.35 + skill * 0.6) {
      brain.dodge = 0.35;
      brain.dodgeDir = threat.y > me.y ? -1 : 1;
      if (me.y < 70) brain.dodgeDir = 1;
      if (me.y > H - 70) brain.dodgeDir = -1;
    }
    if (brain.dodge > 0) {
      brain.dodge -= 1 / 30;
      dy = brain.dodgeDir;
    } else if (rival) {
      const gap = rival.y + brain.aimOff - me.y;
      dy = Math.abs(gap) > 10 ? clamp(gap / 60, -1, 1) : 0;
    }
    // hover near its own edge, drifting a little
    const wantX = (dir > 0 ? W / 2 - 190 : W / 2 + 190) + brain.wobble * 0.5;
    if (Math.abs(me.x - wantX) > 30) dx = clamp((wantX - me.x) / 80, -1, 1) * 0.6;
    let fire = Boolean(rival && Math.abs(rival.y - me.y) < 34);
    // Shoot monsters in its lane too.
    if (!fire) fire = room.enemies.some((e) => (e.x - me.x) * dir > 0 && Math.abs(e.y - me.y) < e.r + 8);
    const slow = 0.62 + skill * 0.38;
    return { dx: dx * slow, dy: dy * slow, fire, od: Boolean(me.beat && Beat && Beat.canOverdrive(me.beat) && rival) };
  }

  function makeCode(taken) {
    const chars = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";
    for (let tries = 0; tries < 200; tries += 1) {
      let code = "";
      for (let i = 0; i < 5; i += 1) code += chars[Math.floor(Math.random() * chars.length)];
      if (!taken || !taken(code)) return code;
    }
    return Date.now().toString(36).slice(-5).toUpperCase();
  }

  return {
    botInput,
    W,
    H,
    MAX_PLAYERS,
    COUNTDOWN,
    AUTO_START,
    COOP_FINAL_WAVE,
    PVP_TIME,
    PVP_KILLS,
    BEST_OF,
    ROUND_TIME,
    EMOTE_COUNT,
    COLORS,
    WEAPONS,
    WEAPON_IDS,
    SHIPS,
    KINDS,
    PICKUPS,
    cleanText,
    cleanId,
    cleanProfile,
    createRoom,
    addPlayer,
    removePlayer,
    setProfile,
    setReady,
    setInput,
    setMode,
    canStart,
    wantsRematch,
    start,
    tick,
    roomInfo,
    encodeSnapshot,
    decodeSnapshot,
    results,
    makeCode
  };
});
