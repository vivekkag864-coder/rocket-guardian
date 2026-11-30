// Cyber Infiltration: the rules of every hacking puzzle, shared by the game,
// the server and the tests. Everything here is pure and deterministic: a
// mission is generated from a seed the server hands out, the player's moves
// are recorded, and the server replays those moves with this same code to
// decide whether the mission was really cleared. The game never tells the
// server "I won"; it sends what it did, and the server checks it.
//
// Puzzle families (every one is solvable by construction: start states are
// made by scrambling a solved state with the puzzle's own legal moves):
//   cipher   encrypted alien data: turn glyph rings until the read slot spells the key
//   firewall multi-layer firewall: each tap flips a node and its pattern; clear every layer
//   circuit  circuit routing: rotate tiles until power flows from the source to the core
//   pattern  pattern recognition under time: pick the glyph that continues the sequence
//   logic    security sequence: deduce the access code from exact/partial feedback
//   signal   signal interception: tune frequency, phase and gain to match the carrier
//   memory   memory encryption: repeat the node sequence (reversed in some tiers)
//   quantum  quantum network: set every qubit so each link's = / ≠ rule holds
//   hunt     hidden-code discovery: probe the grid, read distances, find every key
// Multi-stage AI battles are the missions themselves: a defending AI with
// phases, countermeasures, adaptive difficulty and, at the top, OMEGA.
(function (root, factory) {
  const api = factory();
  if (typeof module === "object" && module.exports) module.exports = api;
  root.RocketGuardianCyber = api;
})(typeof globalThis !== "undefined" ? globalThis : this, function () {
  "use strict";
  const VERSION = 1;
  const GLYPHS = 12;
  const MAX_MOVES = 2500; // per mission: a longer log is refused (and nobody needs it)

  // ---------------------------------------------------------------------------
  // Seeded randomness (FNV-1a + mulberry32): same seed, same mission, anywhere.
  // ---------------------------------------------------------------------------
  function hash(str) {
    let h = 2166136261;
    const s = String(str);
    for (let i = 0; i < s.length; i += 1) {
      h ^= s.charCodeAt(i);
      h = Math.imul(h, 16777619) >>> 0;
    }
    return h >>> 0;
  }

  function rng(seed) {
    let a = (typeof seed === "number" ? seed : hash(seed)) >>> 0;
    const next = () => {
      a = (a + 0x6d2b79f5) >>> 0;
      let t = a;
      t = Math.imul(t ^ (t >>> 15), t | 1);
      t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
    next.int = (n) => Math.floor(next() * n);
    next.pick = (list) => list[Math.floor(next() * list.length)];
    next.shuffle = (list) => {
      const out = list.slice();
      for (let i = out.length - 1; i > 0; i -= 1) {
        const j = Math.floor(next() * (i + 1));
        [out[i], out[j]] = [out[j], out[i]];
      }
      return out;
    };
    return next;
  }

  const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v));
  const mod = (v, n) => ((v % n) + n) % n;
  const isInt = (v) => Number.isInteger(v);

  // ---------------------------------------------------------------------------
  // The eight protocols. Each one adds a genuinely new rule, not just numbers.
  // ---------------------------------------------------------------------------
  const TIERS = [
    {
      id: 1, key: "recruit", name: "Recruit Hacker", ai: "SENTRY-01", timer: 0, maxTrace: 6,
      mechanic: "Learn the tools: glyph ciphers, a firewall and a memory lock. No clock.",
      stages: [{ kind: "cipher", lvl: 1 }, { kind: "firewall", lvl: 1, layers: 1 }, { kind: "memory", lvl: 1 }]
    },
    {
      id: 2, key: "specialist", name: "Cyber Specialist", ai: "WARDEN", timer: 240, maxTrace: 5,
      mechanic: "The clock starts. Route power through circuits and break a two-layer firewall.",
      stages: [{ kind: "circuit", lvl: 1 }, { kind: "firewall", lvl: 2, layers: 2 }, { kind: "pattern", lvl: 2 }]
    },
    {
      id: 3, key: "infiltrator", name: "Advanced Infiltrator", ai: "LOCKSMITH", timer: 300, maxTrace: 5,
      mechanic: "Locked nodes you can't touch, code deduction, and a hidden-key hunt.",
      stages: [{ kind: "circuit", lvl: 3, locks: true }, { kind: "logic", lvl: 2 }, { kind: "hunt", lvl: 2 }]
    },
    {
      id: 4, key: "elite", name: "Elite Hacker", ai: "MIRROR", timer: 300, maxTrace: 4,
      mechanic: "Coupled rings move together, signals must be tuned, memories entered backwards.",
      stages: [{ kind: "cipher", lvl: 3, coupled: true }, { kind: "signal", lvl: 3 }, { kind: "memory", lvl: 3, reverse: true }]
    },
    {
      id: 5, key: "quantum", name: "Quantum Breaker", ai: "SUPERPOSE", timer: 330, maxTrace: 4,
      mechanic: "Entangled qubits flip in pairs, firewalls wrap around the edges, signals carry harmonics.",
      stages: [{ kind: "quantum", lvl: 3, entangle: true }, { kind: "firewall", lvl: 3, layers: 2, torus: true }, { kind: "signal", lvl: 4, harmonic: true }]
    },
    {
      id: 6, key: "nightmare", name: "Nightmare Protocol", ai: "NIGHTMARE", timer: 330, maxTrace: 4,
      mechanic: "The AI fights back: every few moves it scrambles part of your work, and one of its answers is a lie.",
      stages: [{ kind: "circuit", lvl: 4, counter: 6 }, { kind: "quantum", lvl: 4, counter: 5 }, { kind: "logic", lvl: 4, lie: true }]
    },
    {
      id: 7, key: "zeroday", name: "Zero-Day Master", ai: "UNKNOWN", timer: 360, maxTrace: 3,
      mechanic: "Undocumented exploits: the rules are hidden. Experiment, observe, then strike.",
      stages: [{ kind: "firewall", lvl: 4, layers: 2, hidden: true }, { kind: "cipher", lvl: 4, coupled: true, hidden: true }, { kind: "hunt", lvl: 4, hidden: true }]
    },
    {
      id: 8, key: "omega", name: "Impossible Protocol", ai: "OMEGA SECURITY CORE", timer: 480, maxTrace: 3, boss: true,
      mechanic: "OMEGA SECURITY CORE. Four phases, each demanding a different way of thinking.",
      stages: [
        { kind: "firewall", lvl: 5, layers: 3, torus: true, locks: true, phase: "LATTICE" },
        { kind: "quantum", lvl: 5, entangle: true, counter: 6, phase: "SYNAPSE" },
        { kind: "logic", lvl: 5, lie: true, phase: "ORACLE" },
        { kind: "pattern", lvl: 5, phase: "ORACLE" },
        { kind: "circuit", lvl: 5, locks: true, counter: 7, phase: "SINGULARITY" }
      ]
    }
  ];

  const OMEGA_PHASES = {
    LATTICE: "Phase I · Lattice: a three-layer wrap-around firewall with sealed nodes.",
    SYNAPSE: "Phase II · Synapse: OMEGA rewires the entangled network as you work.",
    ORACLE: "Phase III · Oracle: OMEGA lies once, then tests your pattern reading.",
    SINGULARITY: "Phase IV · Singularity: route power to the core while OMEGA fights back."
  };

  // Rewards. Cosmetics and titles only; nothing here is needed to win, and the
  // server (not the game) decides when they are earned.
  const REWARDS = {
    1: { coins: 2500, badge: "cx-initiate", title: "Initiate" },
    2: { coins: 4000, badge: "cx-specialist", fx: "datastream" },
    3: { coins: 6000, badge: "cx-infiltrator", skin: "cipherwraith" },
    4: { coins: 8000, badge: "cx-elite", title: "Elite Hacker", fx: "glitchfire" },
    5: { coins: 10000, badge: "cx-quantum", skin: "quantumphantom" },
    6: { coins: 12000, badge: "cx-nightmare", skin: "nightmarevector" },
    7: { coins: 15000, badge: "cx-zeroday", title: "Zero-Day Master", fx: "holoscan" },
    8: { coins: 25000, badge: "cx-omega", title: "Omega Breaker", skin: "omegabreaker" }
  };
  const REPEAT_COINS = (tier) => 300 + tier * 150; // later clears: small, and limited per day
  const REPEATS_PER_DAY = 5;
  const CYBER_SKINS = ["cipherwraith", "quantumphantom", "nightmarevector", "omegabreaker"];
  const CYBER_FX = ["datastream", "glitchfire", "holoscan"];
  const TITLES = ["Initiate", "Elite Hacker", "Zero-Day Master", "Omega Breaker"];

  // ---------------------------------------------------------------------------
  // Puzzle families. Each has gen (make the puzzle), act (one move), done
  // (solved?), legal (a random legal move, for scrambles and countermeasures).
  // Moves are small integer arrays so logs stay tiny.
  // ---------------------------------------------------------------------------
  const K = {};

  // -- cipher: rings of glyphs; the glyph in each ring's read slot must match the key
  K.cipher = {
    gen(r, o) {
      const lvl = o.lvl;
      const n = clamp(3 + Math.floor(lvl / 2), 3, 5);
      const m = 8;
      const rings = [];
      for (let i = 0; i < n; i += 1) rings.push(r.shuffle([...Array(GLYPHS).keys()]).slice(0, m));
      const sol = rings.map(() => r.int(m));
      const key = rings.map((ring, i) => ring[sol[i]]);
      const links = rings.map(() => []);
      if (o.coupled) {
        for (let i = 0; i < n; i += 1) {
          const j = (i + 1 + r.int(n - 1)) % n;
          if (j !== i) links[i].push(j);
        }
      }
      const p = { kind: "cipher", n, m, rings, key, links, hidden: Boolean(o.hidden), state: { off: sol.slice() } };
      p.par = scramble(r, p, 3 + lvl * 2);
      return p;
    },
    act(p, s, mv) {
      if (mv.length !== 2 || !isInt(mv[0]) || mv[0] < 0 || mv[0] >= p.n || (mv[1] !== 1 && mv[1] !== -1)) return null;
      const off = s.off.slice();
      off[mv[0]] = mod(off[mv[0]] + mv[1], p.m);
      for (const j of p.links[mv[0]]) off[j] = mod(off[j] + mv[1], p.m);
      return { off };
    },
    done(p, s) {
      return p.rings.every((ring, i) => ring[s.off[i]] === p.key[i]);
    },
    legal(p, r) {
      return [r.int(p.n), r() < 0.5 ? 1 : -1];
    }
  };

  // -- firewall: lights-out on several layers; patterns, wrap-around, sealed nodes
  const PATTERNS = {
    cross: [[0, 0], [1, 0], [-1, 0], [0, 1], [0, -1]],
    diag: [[0, 0], [1, 1], [-1, -1], [1, -1], [-1, 1]],
    ring: [[1, 0], [-1, 0], [0, 1], [0, -1], [1, 1], [-1, -1], [1, -1], [-1, 1]],
    line: [[0, 0], [1, 0], [-1, 0], [2, 0], [-2, 0]]
  };
  K.firewall = {
    gen(r, o) {
      const lvl = o.lvl;
      const n = lvl <= 1 ? 3 : lvl <= 3 ? 4 : 5;
      const layers = clamp(o.layers || 1, 1, 3);
      const pattern = o.hidden ? r.pick(["diag", "ring", "line"]) : "cross";
      const sealed = [];
      if (o.locks) {
        const cells = r.shuffle([...Array(n * n).keys()]);
        for (let i = 0; i < Math.min(n, 2 + Math.floor(lvl / 2)); i += 1) sealed.push(cells[i]);
      }
      const p = { kind: "firewall", n, layers, pattern, torus: Boolean(o.torus), sealed, hidden: Boolean(o.hidden), grids: [], state: null };
      let par = 0;
      for (let l = 0; l < layers; l += 1) {
        let g = new Array(n * n).fill(0);
        const presses = r.shuffle([...Array(n * n).keys()].filter((c) => !sealed.includes(c))).slice(0, 2 + lvl + l);
        for (const c of presses) g = flip(p, g, c);
        if (g.every((v) => !v)) g = flip(p, g, presses[0]);
        p.grids.push(g);
        par += presses.length;
      }
      p.state = { layer: 0, grid: p.grids[0].slice() };
      p.par = par;
      return p;
    },
    act(p, s, mv) {
      const c = mv[0];
      if (mv.length !== 1 || !isInt(c) || c < 0 || c >= p.n * p.n || p.sealed.includes(c) || s.layer >= p.layers) return null;
      let grid = flip(p, s.grid, c);
      let layer = s.layer;
      if (grid.every((v) => !v)) {
        layer += 1;
        grid = layer < p.layers ? p.grids[layer].slice() : grid;
      }
      return { layer, grid };
    },
    done(p, s) {
      return s.layer >= p.layers;
    },
    legal(p, r) {
      const free = [...Array(p.n * p.n).keys()].filter((c) => !p.sealed.includes(c));
      return [r.pick(free)];
    }
  };
  function flip(p, grid, c) {
    const g = grid.slice();
    const x0 = c % p.n;
    const y0 = Math.floor(c / p.n);
    for (const [dx, dy] of PATTERNS[p.pattern]) {
      let x = x0 + dx;
      let y = y0 + dy;
      if (p.torus) {
        x = mod(x, p.n);
        y = mod(y, p.n);
      } else if (x < 0 || y < 0 || x >= p.n || y >= p.n) continue;
      g[y * p.n + x] ^= 1;
    }
    return g;
  }

  // -- circuit: tiles carry connections (bits N1 E2 S4 W8); tap rotates clockwise
  const DIRS = [[0, -1, 1, 4], [1, 0, 2, 8], [0, 1, 4, 1], [-1, 0, 8, 2]]; // dx, dy, my bit, their bit
  const rot = (mask, k) => {
    let m = mask;
    for (let i = 0; i < mod(k, 4); i += 1) m = ((m << 1) | (m >> 3)) & 15;
    return m;
  };
  K.circuit = {
    gen(r, o) {
      const lvl = o.lvl;
      const sizes = [[4, 3], [4, 3], [5, 3], [5, 4], [6, 4], [6, 5]];
      const [w, h] = sizes[clamp(lvl, 0, 5)];
      // a random spanning tree (a perfect maze): every tile is part of the network
      const mask = new Array(w * h).fill(0);
      const seen = new Array(w * h).fill(false);
      const stack = [r.int(w * h)];
      seen[stack[0]] = true;
      while (stack.length) {
        const c = stack[stack.length - 1];
        const x = c % w;
        const y = Math.floor(c / w);
        const opts = DIRS.map((d, i) => [x + d[0], y + d[1], i]).filter(([nx, ny]) => nx >= 0 && ny >= 0 && nx < w && ny < h && !seen[ny * w + nx]);
        if (!opts.length) {
          stack.pop();
          continue;
        }
        const [nx, ny, i] = r.pick(opts);
        const n = ny * w + nx;
        mask[c] |= DIRS[i][2];
        mask[n] |= DIRS[i][3];
        seen[n] = true;
        stack.push(n);
      }
      const sy = r.int(h);
      const ey = r.int(h);
      const src = sy * w;
      const dst = ey * w + w - 1;
      // the source feeds in from the west edge, the core takes power out of the east edge
      mask[src] |= 8;
      mask[dst] |= 2;
      const path = treePath(mask, w, h, src, dst);
      const p = { kind: "circuit", w, h, mask, src, dst, path, locked: [], state: null };
      const rotation = mask.map(() => r.int(4));
      if (path.every((c) => rot(mask[c], rotation[c]) === mask[c])) rotation[path[0]] = (rotation[path[0]] + 1) % 4;
      if (o.locks) {
        // sealed tiles can't be turned: a few on the true path (already right) and decoys off it
        const onPath = r.shuffle(path).slice(0, 1 + Math.floor(lvl / 3));
        for (const c of onPath) {
          rotation[c] = 0;
          p.locked.push(c);
        }
        const off = r.shuffle([...Array(w * h).keys()].filter((c) => !path.includes(c))).slice(0, 1 + Math.floor(lvl / 2));
        for (const c of off) p.locked.push(c);
      }
      // the state holds how far each tile has been turned; turning a tile 4 times is a full circle
      p.state = { rot: rotation.map((k) => mod(-k, 4)) };
      // it must need work: power can sneak round other tiles, so keep turning
      // tiles (path first, then any) until the core is dark
      const free = [...Array(w * h).keys()].filter((c) => !p.locked.includes(c) && mask[c] !== 15);
      const pathFree = path.filter((c) => free.includes(c));
      for (let guard = 0; K.circuit.done(p, p.state) && guard < 64; guard += 1) {
        const pool = guard < 16 && pathFree.length ? pathFree : free;
        const c = pool[r.int(pool.length)];
        p.state.rot[c] = (p.state.rot[c] + 1) % 4;
      }
      p.par = path.reduce((t, c) => t + (p.locked.includes(c) ? 0 : turnsNeeded(mask[c], p.state.rot[c])), 0);
      return p;
    },
    act(p, s, mv) {
      const c = mv[0];
      if (mv.length !== 1 || !isInt(c) || c < 0 || c >= p.w * p.h || p.locked.includes(c)) return null;
      const r2 = s.rot.slice();
      r2[c] = (r2[c] + 1) % 4;
      return { rot: r2 };
    },
    done(p, s) {
      return powered(p, s).has(p.dst) && (rot(p.mask[p.dst], s.rot[p.dst]) & 2) !== 0;
    },
    legal(p, r) {
      const free = [...Array(p.w * p.h).keys()].filter((c) => !p.locked.includes(c));
      return [r.pick(free)];
    }
  };
  function turnsNeeded(mask, k) {
    for (let t = 0; t < 4; t += 1) if (rot(mask, k + t) === mask) return t;
    return 0;
  }
  function treePath(mask, w, h, a, b) {
    const prev = new Map([[a, -1]]);
    const q = [a];
    while (q.length) {
      const c = q.shift();
      if (c === b) break;
      const x = c % w;
      const y = Math.floor(c / w);
      DIRS.forEach((d) => {
        const nx = x + d[0];
        const ny = y + d[1];
        if (nx < 0 || ny < 0 || nx >= w || ny >= h || !(mask[c] & d[2])) return;
        const n = ny * w + nx;
        if (!prev.has(n)) {
          prev.set(n, c);
          q.push(n);
        }
      });
    }
    const out = [];
    for (let c = b; c !== -1 && c !== undefined; c = prev.get(c)) out.unshift(c);
    return out;
  }
  // tiles reached by power from the source (it enters the first tile from the west)
  function powered(p, s) {
    const cur = (c) => rot(p.mask[c], s.rot[c]);
    const on = new Set();
    if (!(cur(p.src) & 8)) return on;
    const q = [p.src];
    on.add(p.src);
    while (q.length) {
      const c = q.shift();
      const x = c % p.w;
      const y = Math.floor(c / p.w);
      for (const d of DIRS) {
        const nx = x + d[0];
        const ny = y + d[1];
        if (nx < 0 || ny < 0 || nx >= p.w || ny >= p.h) continue;
        const n = ny * p.w + nx;
        if (on.has(n) || !(cur(c) & d[2]) || !(cur(n) & d[3])) continue;
        on.add(n);
        q.push(n);
      }
    }
    return on;
  }

  // -- pattern: five glyphs follow a rule; choose the sixth among four
  K.pattern = {
    gen(r, o) {
      const lvl = o.lvl;
      const rounds = clamp(3 + Math.floor(lvl / 2), 3, 6);
      const rules = ["step", "step", "alt", "grow", "mirror", "fib"].slice(0, 2 + lvl);
      const qs = [];
      for (let i = 0; i < rounds; i += 1) {
        const rule = rules[(i + r.int(rules.length)) % rules.length];
        const a = r.int(GLYPHS);
        const k1 = 1 + r.int(5);
        const k2 = 1 + r.int(5);
        const seq = [];
        for (let j = 0; j < 6; j += 1) {
          let v;
          if (rule === "step") v = a + k1 * j;
          else if (rule === "alt") v = a + Math.floor((j + 1) / 2) * k1 + Math.floor(j / 2) * k2;
          else if (rule === "grow") v = a + (j * (j + 1)) / 2 * k1;
          else if (rule === "mirror") v = j % 2 ? a + k2 * Math.ceil(j / 2) : a - k1 * (j / 2);
          else v = j < 2 ? a + j * k1 : seq[j - 1] + seq[j - 2];
          seq.push(mod(v, GLYPHS));
        }
        const answer = seq[5];
        const wrong = r.shuffle([...Array(GLYPHS).keys()].filter((g) => g !== answer)).slice(0, 3);
        const options = r.shuffle([answer, ...wrong]);
        qs.push({ rule, shown: seq.slice(0, 5), options, answer: options.indexOf(answer) });
      }
      const p = { kind: "pattern", rounds, qs, state: { round: 0 } };
      p.par = rounds;
      return p;
    },
    act(p, s, mv) {
      if (mv.length !== 1 || !isInt(mv[0]) || mv[0] < 0 || mv[0] > 3 || s.round >= p.rounds) return null;
      if (mv[0] !== p.qs[s.round].answer) return { round: s.round, error: true };
      return { round: s.round + 1 };
    },
    done(p, s) {
      return s.round >= p.rounds;
    },
    legal() {
      return null;
    }
  };

  // -- logic: guess the code; exact = right symbol, right place; partial = right symbol, wrong place
  K.logic = {
    gen(r, o) {
      const lvl = o.lvl;
      const len = lvl <= 2 ? 3 : lvl <= 4 ? 4 : 5;
      const syms = clamp(4 + Math.floor(lvl / 2), 4, 7);
      const code = r.shuffle([...Array(syms).keys()]).slice(0, len);
      const tries = len + 4 + (o.lie ? 1 : 0);
      const lieAt = o.lie ? r.int(Math.min(3, tries - 1)) : -1;
      const lieShift = r() < 0.5 ? 1 : -1;
      const p = { kind: "logic", len, syms, code, tries, lie: Boolean(o.lie), lieAt, lieShift, state: { guesses: [] } };
      p.par = len + 2;
      return p;
    },
    act(p, s, mv) {
      if (mv.length !== p.len || !mv.every((v) => isInt(v) && v >= 0 && v < p.syms) || new Set(mv).size !== mv.length || s.guesses.length >= p.tries) return null;
      const fb = feedback(p.code, mv);
      const i = s.guesses.length;
      let shown = fb;
      if (p.lie && i === p.lieAt && fb.exact !== p.len) {
        // the lie moves the exact count by one (never claims a full match)
        const e = clamp(fb.exact + p.lieShift, 0, p.len - 1);
        shown = { exact: e === fb.exact ? clamp(fb.exact - p.lieShift, 0, p.len - 1) : e, partial: fb.partial };
      }
      const guesses = [...s.guesses, { g: mv.slice(), exact: shown.exact, partial: shown.partial, real: fb.exact === p.len }];
      return { guesses };
    },
    done(p, s) {
      return s.guesses.some((g) => g.real);
    },
    failed(p, s) {
      return s.guesses.length >= p.tries && !K.logic.done(p, s);
    },
    legal() {
      return null;
    }
  };
  function feedback(code, g) {
    let exact = 0;
    let partial = 0;
    g.forEach((v, i) => {
      if (code[i] === v) exact += 1;
      else if (code.includes(v)) partial += 1;
    });
    return { exact, partial };
  }

  // -- signal: tune dials (frequency, phase, gain, and a harmonic in later tiers)
  const DIALS = [
    { id: "freq", min: 1, max: 6 },
    { id: "phase", min: 0, max: 7, wrap: true },
    { id: "gain", min: 1, max: 4 },
    { id: "harm", min: 0, max: 4 }
  ];
  K.signal = {
    gen(r, o) {
      const lvl = o.lvl;
      const dials = o.harmonic ? 4 : 3;
      const target = DIALS.slice(0, dials).map((d) => d.min + r.int(d.max - d.min + 1));
      const p = { kind: "signal", dials, target, noise: clamp(0.08 + lvl * 0.05, 0, 0.35), state: { v: target.slice() } };
      p.par = scramble(r, p, 3 + lvl);
      return p;
    },
    act(p, s, mv) {
      if (mv.length !== 2 || !isInt(mv[0]) || mv[0] < 0 || mv[0] >= p.dials || (mv[1] !== 1 && mv[1] !== -1)) return null;
      const d = DIALS[mv[0]];
      const v = s.v.slice();
      const span = d.max - d.min + 1;
      v[mv[0]] = d.wrap ? d.min + mod(v[mv[0]] - d.min + mv[1], span) : clamp(v[mv[0]] + mv[1], d.min, d.max);
      return { v };
    },
    done(p, s) {
      return s.v.every((x, i) => x === p.target[i]);
    },
    legal(p, r) {
      return [r.int(p.dials), r() < 0.5 ? 1 : -1];
    }
  };
  function wave(vals, x) {
    const [f, ph, g, hm] = vals;
    let y = Math.sin(x * f * Math.PI * 2 + (ph / 8) * Math.PI * 2) * g;
    if (hm) y += Math.sin(x * (f + hm) * Math.PI * 2) * g * 0.45;
    return y;
  }

  // -- memory: repeat the sequence of nodes (backwards in Elite tiers)
  K.memory = {
    gen(r, o) {
      const lvl = o.lvl;
      const cols = lvl <= 2 ? 3 : 4;
      const rows = 3;
      const len = 3 + lvl;
      const seq = [];
      for (let i = 0; i < len; i += 1) {
        let c;
        do c = r.int(cols * rows);
        while (seq.length && c === seq[seq.length - 1]);
        seq.push(c);
      }
      const p = { kind: "memory", cols, rows, seq, reverse: Boolean(o.reverse), state: { pos: 0 } };
      p.expect = p.reverse ? seq.slice().reverse() : seq.slice();
      p.par = len;
      return p;
    },
    act(p, s, mv) {
      if (mv.length !== 1 || !isInt(mv[0]) || mv[0] < 0 || mv[0] >= p.cols * p.rows || s.pos >= p.expect.length) return null;
      if (mv[0] !== p.expect[s.pos]) return { pos: 0, error: true };
      return { pos: s.pos + 1 };
    },
    done(p, s) {
      return s.pos >= p.expect.length;
    },
    legal() {
      return null;
    }
  };

  // -- quantum: qubits 0/1; each link says "equal" or "different"; entangled pairs flip together
  K.quantum = {
    gen(r, o) {
      const lvl = o.lvl;
      const n = clamp(5 + lvl, 6, 10);
      const sol = [...Array(n).keys()].map(() => r.int(2));
      const edges = [];
      const has = (a, b) => edges.some((e) => (e[0] === a && e[1] === b) || (e[0] === b && e[1] === a));
      for (let i = 1; i < n; i += 1) {
        const j = r.int(i);
        edges.push([j, i]);
      }
      for (let k = 0; k < Math.floor(lvl / 2) + 1; k += 1) {
        const a = r.int(n);
        const b = r.int(n);
        if (a !== b && !has(a, b)) edges.push([a, b]);
      }
      const rules = edges.map(([a, b]) => (sol[a] === sol[b] ? 0 : 1)); // 0 equal, 1 different
      const pair = new Array(n).fill(-1);
      if (o.entangle) {
        const order = r.shuffle([...Array(n).keys()]);
        for (let i = 0; i + 1 < Math.min(order.length, 2 + lvl); i += 2) {
          pair[order[i]] = order[i + 1];
          pair[order[i + 1]] = order[i];
        }
      }
      // layout for the game: nodes on a ring, nudged so it doesn't look like a clock face
      const pos = [...Array(n).keys()].map((i) => {
        const a = (i / n) * Math.PI * 2 - Math.PI / 2 + (r() - 0.5) * 0.35;
        const rr = 0.72 + (r() - 0.5) * 0.22;
        return [0.5 + Math.cos(a) * rr * 0.5, 0.5 + Math.sin(a) * rr * 0.5];
      });
      const p = { kind: "quantum", n, edges, rules, pair, pos, state: { q: sol.slice() } };
      p.par = scramble(r, p, 2 + lvl);
      return p;
    },
    act(p, s, mv) {
      if (mv.length !== 1 || !isInt(mv[0]) || mv[0] < 0 || mv[0] >= p.n) return null;
      const q = s.q.slice();
      q[mv[0]] ^= 1;
      if (p.pair[mv[0]] >= 0) q[p.pair[mv[0]]] ^= 1;
      return { q };
    },
    done(p, s) {
      return p.edges.every(([a, b], i) => (s.q[a] === s.q[b] ? 0 : 1) === p.rules[i]);
    },
    legal(p, r) {
      return [r.int(p.n)];
    }
  };

  // -- hunt: hidden keys in a grid; a probe reads the distance to the nearest key left
  K.hunt = {
    gen(r, o) {
      const lvl = o.lvl;
      const n = lvl <= 3 ? 6 : 7;
      const keysN = 2 + Math.floor(lvl / 2);
      const keys = r.shuffle([...Array(n * n).keys()]).slice(0, keysN).sort((a, b) => a - b);
      const metric = o.hidden ? "cheb" : "manhattan";
      const budget = keysN * 4 + 6 - Math.floor(lvl / 2);
      const p = { kind: "hunt", n, keys, metric, budget, hidden: Boolean(o.hidden), state: { probes: [], found: [] } };
      p.par = keysN * 3;
      return p;
    },
    act(p, s, mv) {
      const c = mv[0];
      if (mv.length !== 1 || !isInt(c) || c < 0 || c >= p.n * p.n || s.probes.some((x) => x.c === c) || s.probes.length >= p.budget) return null;
      const found = s.found.slice();
      let d = 0;
      if (p.keys.includes(c)) found.push(c);
      else d = nearest(p, c, found);
      return { probes: [...s.probes, { c, d }], found };
    },
    done(p, s) {
      return s.found.length >= p.keys.length;
    },
    failed(p, s) {
      return s.probes.length >= p.budget && !K.hunt.done(p, s);
    },
    legal() {
      return null;
    }
  };
  function nearest(p, c, found) {
    const x = c % p.n;
    const y = Math.floor(c / p.n);
    let best = 99;
    for (const k of p.keys) {
      if (found.includes(k)) continue;
      const dx = Math.abs((k % p.n) - x);
      const dy = Math.abs(Math.floor(k / p.n) - y);
      best = Math.min(best, p.metric === "cheb" ? Math.max(dx, dy) : dx + dy);
    }
    return best;
  }

  // scramble a solved puzzle with its own legal moves (so it is always solvable)
  function scramble(r, p, count) {
    let s = p.state;
    for (let i = 0; i < count; i += 1) s = K[p.kind].act(p, s, K[p.kind].legal(p, r)) || s;
    let guard = 0;
    while (K[p.kind].done(p, s) && guard < 50) {
      s = K[p.kind].act(p, s, K[p.kind].legal(p, r)) || s;
      guard += 1;
    }
    p.state = s;
    return count;
  }

  // ---------------------------------------------------------------------------
  // Missions: a sequence of stages against the tier's AI. The AI adapts: a
  // clean, efficient stage raises the next one's complexity a notch, a messy
  // one lowers it. The adaptation reads only the recorded moves, so the server
  // replays it exactly.
  // ---------------------------------------------------------------------------
  function tierOf(id) {
    return TIERS.find((t) => t.id === Number(id)) || null;
  }

  function makeStage(seed, tier, index, adapt) {
    const t = tierOf(tier);
    const spec = t.stages[index];
    const lvl = clamp(spec.lvl + adapt, Math.max(0, spec.lvl - 1), spec.lvl + 1);
    const r = rng(hash(`${seed}|${tier}|${index}|${lvl}|v${VERSION}`));
    const p = K[spec.kind].gen(r, { ...spec, lvl });
    p.lvl = lvl;
    p.spec = spec;
    p.index = index;
    p.moves = 0;
    p.errors = 0;
    p.counter = spec.counter || 0;
    p.cm = rng(hash(`${seed}|${tier}|${index}|cm`));
    return p;
  }

  function createMission(seed, tier) {
    const t = tierOf(tier);
    if (!t) return null;
    const m = { seed: String(seed), tier: t.id, def: t, stage: 0, adapt: 0, trace: 0, maxTrace: t.maxTrace, log: [[]], done: false, failed: false, why: "", moves: 0, stats: [] };
    m.p = makeStage(m.seed, t.id, 0, 0);
    return m;
  }

  // One move. Returns { ok, error, solved, stageDone, missionDone, failed, countered }.
  function move(m, mv) {
    if (!m || m.done || m.failed) return { ok: false };
    if (!Array.isArray(mv) || mv.length > 8 || !mv.every(isInt)) return { ok: false };
    if (m.moves >= MAX_MOVES) return fail(m, "move limit");
    const p = m.p;
    const next = K[p.kind].act(p, p.state, mv);
    if (!next) return { ok: false }; // an illegal move does nothing (a tap on a sealed node, say)
    const out = { ok: true };
    const err = Boolean(next.error);
    delete next.error;
    p.state = next;
    p.moves += 1;
    m.moves += 1;
    m.log[m.stage].push(mv.slice());
    if (err) {
      p.errors += 1;
      m.trace += 1;
      out.error = true;
    } else if (["cipher", "firewall", "circuit", "quantum", "signal"].includes(p.kind) && p.moves > p.par * 2 + 6) {
      m.trace += 0.25; // the AI traces a hacker who flails around
      out.traced = true;
    }
    if (m.trace >= m.maxTrace) return Object.assign(out, fail(m, "traced"));
    if (K[p.kind].failed && K[p.kind].failed(p, p.state)) return Object.assign(out, fail(m, p.kind === "logic" ? "out of attempts" : "out of probes"));
    if (K[p.kind].done(p, p.state)) {
      out.stageDone = true;
      finishStage(m);
      if (m.done) out.missionDone = true;
      return out;
    }
    // countermeasure: after every N moves the AI makes a legal move of its own
    if (p.counter && p.moves % p.counter === 0 && K[p.kind].legal(p, p.cm)) {
      let s = K[p.kind].act(p, p.state, K[p.kind].legal(p, p.cm)) || p.state;
      if (K[p.kind].done(p, s)) s = p.state; // the AI never solves it for you
      p.state = s;
      out.countered = true;
    }
    return out;
  }

  function fail(m, why) {
    m.failed = true;
    m.why = why;
    return { ok: true, failed: true, why };
  }

  function finishStage(m) {
    const p = m.p;
    const efficient = p.moves <= Math.ceil(p.par * 1.35) + 1;
    const delta = p.errors === 0 && efficient ? 1 : p.errors >= 2 || p.moves > p.par * 2.5 + 4 ? -1 : 0;
    m.stats.push({ kind: p.kind, lvl: p.lvl, moves: p.moves, par: p.par, errors: p.errors });
    m.adapt = clamp(m.adapt + delta, -1, 1);
    m.stage += 1;
    if (m.stage >= m.def.stages.length) {
      m.done = true;
      return;
    }
    m.log.push([]);
    m.p = makeStage(m.seed, m.tier, m.stage, m.adapt);
  }

  // What the AI says about you, for the game's flavour text.
  function aiRead(m) {
    if (m.adapt > 0) return "Adapting: your efficiency raised its defences.";
    if (m.adapt < 0) return "Adapting: it lowered its guard to study you.";
    return "Holding its defences steady.";
  }

  function score(m) {
    let total = m.tier * 500;
    for (const s of m.stats) total += Math.max(100, 1000 - Math.max(0, s.moves - s.par) * 15 - s.errors * 120) * (1 + (s.lvl - 1) * 0.1);
    return Math.round(Math.max(0, total - m.trace * 150));
  }

  // The server's check: replay the whole log from the seed. Any illegal move,
  // any move after a stage was cleared, a failure, or an unfinished mission
  // means no reward.
  function verify(seed, tier, log) {
    const m = createMission(seed, tier);
    if (!m) return { ok: false, why: "unknown tier" };
    if (!Array.isArray(log) || log.length !== m.def.stages.length) return { ok: false, why: "wrong number of stages" };
    let count = 0;
    for (let i = 0; i < log.length; i += 1) {
      const stage = log[i];
      if (!Array.isArray(stage)) return { ok: false, why: "bad log" };
      count += stage.length;
      if (count > MAX_MOVES) return { ok: false, why: "too many moves" };
      if (m.stage !== i) return { ok: false, why: "moves after a stage was cleared" };
      for (const mv of stage) {
        if (m.stage !== i) return { ok: false, why: "moves after a stage was cleared" };
        const res = move(m, mv);
        if (!res.ok) return { ok: false, why: "illegal move" };
        if (m.failed) return { ok: false, why: `mission failed (${m.why})` };
      }
    }
    if (!m.done) return { ok: false, why: "mission not finished" };
    return { ok: true, score: score(m), moves: m.moves, trace: m.trace, stats: m.stats };
  }

  // A rough lower bound for the wall time a human needs (the server rejects
  // logs that arrive faster than this).
  function minSeconds(tier, moves) {
    const t = tierOf(tier);
    return t ? t.stages.length * 2 + moves * 0.12 : 0;
  }

  function solvedNow(p) {
    return K[p.kind].done(p, p.state);
  }

  return {
    VERSION,
    GLYPHS,
    MAX_MOVES,
    TIERS,
    OMEGA_PHASES,
    REWARDS,
    REPEAT_COINS,
    REPEATS_PER_DAY,
    CYBER_SKINS,
    CYBER_FX,
    TITLES,
    DIALS,
    PATTERNS,
    hash,
    rng,
    tierOf,
    createMission,
    makeStage,
    move,
    verify,
    score,
    aiRead,
    minSeconds,
    solvedNow,
    rotMask: rot,
    powered,
    wave,
    nearest,
    feedback,
    kinds: K
  };
});
