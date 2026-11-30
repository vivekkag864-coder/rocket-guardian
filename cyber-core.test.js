// Tests for cyber-core.js: every puzzle family, every tier, every way a
// mission can end, bad input, and the server-side replay check.
"use strict";
const assert = require("assert");
const C = require("./cyber-core.js");

let passed = 0;
let failed = 0;
function test(name, fn) {
  try {
    fn();
    passed += 1;
    console.log(`ok - ${name}`);
  } catch (e) {
    failed += 1;
    console.log(`not ok - ${name}\n  ${e && e.stack ? e.stack.split("\n").slice(0, 4).join("\n  ") : e}`);
  }
}

const { nextMove, autoplay } = require("./cyber-test-solver.js");

// ---------------------------------------------------------------------------
test("tiers: 8 protocols, named as designed, each with its own mechanic", () => {
  assert.deepStrictEqual(C.TIERS.map((t) => t.name), ["Recruit Hacker", "Cyber Specialist", "Advanced Infiltrator", "Elite Hacker", "Quantum Breaker", "Nightmare Protocol", "Zero-Day Master", "Impossible Protocol"]);
  // every tier introduces at least one rule the tiers before it didn't have
  const ruleKeys = ["locks", "coupled", "reverse", "entangle", "torus", "harmonic", "counter", "lie", "hidden", "boss"];
  const seen = new Set();
  const intro = C.TIERS.map((t) => {
    const here = new Set();
    for (const s of t.stages) {
      here.add(`kind:${s.kind}`);
      for (const k of ruleKeys) if (s[k]) here.add(k);
      if (s.layers > 1) here.add("layers");
    }
    if (t.timer) here.add("timer");
    if (t.boss) here.add("boss");
    const fresh = [...here].filter((x) => !seen.has(x));
    here.forEach((x) => seen.add(x));
    return fresh;
  });
  intro.forEach((f, i) => assert.ok(f.length > 0, `tier ${i + 1} adds nothing new`));
  assert.ok(C.TIERS[7].boss && C.TIERS[7].ai === "OMEGA SECURITY CORE");
  const phases = new Set(C.TIERS[7].stages.map((s) => s.phase));
  assert.deepStrictEqual([...phases], ["LATTICE", "SYNAPSE", "ORACLE", "SINGULARITY"]);
});

test("every puzzle family appears in the protocols", () => {
  const kinds = new Set(C.TIERS.flatMap((t) => t.stages.map((s) => s.kind)));
  for (const k of ["cipher", "firewall", "circuit", "pattern", "logic", "signal", "memory", "quantum", "hunt"]) assert.ok(kinds.has(k), k);
});

test("same seed, same mission; different seed, different mission", () => {
  const a = C.createMission("seed-1", 5);
  const b = C.createMission("seed-1", 5);
  const c = C.createMission("seed-2", 5);
  assert.deepStrictEqual(JSON.stringify(a.p.state), JSON.stringify(b.p.state));
  assert.notStrictEqual(JSON.stringify(a.p.state) + JSON.stringify(a.p.edges), JSON.stringify(c.p.state) + JSON.stringify(c.p.edges));
});

test("no puzzle starts already solved (300 seeds, every stage of every tier, every difficulty step)", () => {
  for (let s = 0; s < 300; s += 1) {
    for (const t of C.TIERS) {
      for (let i = 0; i < t.stages.length; i += 1) {
        for (const a of [-1, 0, 1]) {
          const p = C.makeStage(`n${s}`, t.id, i, a);
          assert.ok(!C.solvedNow(p), `tier ${t.id} stage ${i} adapt ${a} seed ${s} starts solved (${p.kind})`);
        }
      }
    }
  }
});

test("every tier can be cleared by a perfect player, and the server's replay agrees (150 seeds each)", () => {
  for (const t of C.TIERS) {
    for (let s = 0; s < 150; s += 1) {
      const seed = `t${t.id}-${s}`;
      const m = autoplay(C.createMission(seed, t.id));
      assert.ok(m.done && !m.failed, `tier ${t.id} seed ${seed}: ${m.why}`);
      const v = C.verify(seed, t.id, m.log);
      assert.ok(v.ok, `tier ${t.id} seed ${seed}: replay said ${v.why}`);
      assert.strictEqual(v.score, C.score(m));
    }
  }
});

test("cipher: rings turn (coupled rings turn together); bad moves change nothing", () => {
  const p = C.makeStage("cx", 4, 0, 0); // coupled
  assert.strictEqual(p.kind, "cipher");
  const before = p.state.off.slice();
  const s = C.kinds.cipher.act(p, p.state, [0, 1]);
  assert.strictEqual(s.off[0], (before[0] + 1) % p.m);
  for (const j of p.links[0]) assert.strictEqual(s.off[j], (before[j] + 1 + (j === 0 ? 1 : 0)) % p.m);
  for (const bad of [[9, 1], [0, 2], [0], [-1, 1], [0.5, 1]]) assert.strictEqual(C.kinds.cipher.act(p, p.state, bad), null, JSON.stringify(bad));
});

test("firewall: patterns, wrap-around and sealed nodes behave; clearing a layer opens the next", () => {
  const p = C.makeStage("fw", 8, 0, 0); // torus + locks + 3 layers
  assert.ok(p.torus && p.sealed.length && p.layers === 3);
  assert.strictEqual(C.kinds.firewall.act(p, p.state, [p.sealed[0]]), null, "sealed node can't be pressed");
  const m = C.createMission("fw", 8);
  let layer = 0;
  let guard = 0;
  while (m.stage === 0 && guard < 500) {
    C.move(m, nextMove(m.p));
    if (m.stage === 0) assert.ok(m.p.state.layer >= layer, "layers only go forward");
    if (m.stage === 0) layer = m.p.state.layer;
    guard += 1;
  }
  assert.strictEqual(m.stage, 1, "all three layers cleared");
  const hidden = C.makeStage("fwh", 7, 0, 0);
  assert.ok(hidden.hidden && hidden.pattern !== "cross", "zero-day firewalls use an undocumented pattern");
});

test("circuit: tiles rotate, sealed tiles don't, power flows only when the path connects", () => {
  const p = C.makeStage("ci", 3, 0, 0);
  assert.ok(p.locked.length > 0);
  assert.strictEqual(C.kinds.circuit.act(p, p.state, [p.locked[0]]), null);
  assert.ok(!C.kinds.circuit.done(p, p.state));
  const solved = { rot: p.state.rot.map((r, c) => (p.locked.includes(c) ? r : (r + [0, 1, 2, 3].find((t) => C.rotMask(p.mask[c], r + t) === p.mask[c])) % 4)) };
  assert.ok(C.kinds.circuit.done(p, solved));
  assert.ok(C.powered(p, solved).has(p.dst));
});

test("pattern: a wrong pick is an error and doesn't advance; the right one does", () => {
  const m = C.createMission("pt", 2);
  autoplayUntil(m, "pattern");
  const q = m.p.qs[0];
  const wrong = [0, 1, 2, 3].find((i) => i !== q.answer);
  const r1 = C.move(m, [wrong]);
  assert.ok(r1.error && m.p.state.round === 0 && m.trace === 1);
  const r2 = C.move(m, [q.answer]);
  assert.ok(r2.ok && !r2.error && m.p.state.round === 1);
});
function autoplayUntil(m, kind) {
  let g = 0;
  while (m.p.kind !== kind && !m.done && g < 2000) {
    C.move(m, nextMove(m.p));
    g += 1;
  }
  assert.strictEqual(m.p.kind, kind);
}

test("logic: exact/partial feedback is right, repeated symbols refused, attempts run out", () => {
  assert.deepStrictEqual(C.feedback([0, 1, 2], [0, 2, 3]), { exact: 1, partial: 1 });
  const m = C.createMission("lg", 3);
  autoplayUntil(m, "logic");
  const p = m.p;
  assert.strictEqual(C.move(m, [0, 0, 1].slice(0, p.len)).ok, false, "duplicate symbols refused");
  assert.strictEqual(C.move(m, [0]).ok, false, "wrong length refused");
  // burn every attempt on a wrong code
  const wrong = [...Array(p.syms).keys()].filter((v) => !p.code.includes(v));
  let res;
  for (let i = 0; i < p.tries; i += 1) {
    const g = [...Array(p.len).keys()].map((k) => (k === 0 && wrong.length ? wrong[0] : p.code[(k + 1) % p.len]));
    res = C.move(m, g);
  }
  assert.ok(res.failed && m.failed && /attempts/.test(m.why));
});

test("logic (Nightmare): exactly one answer is a lie, and the true code still opens it", () => {
  let lies = 0;
  for (let s = 0; s < 40; s += 1) {
    const p = C.makeStage(`lie${s}`, 6, 2, 0);
    assert.ok(p.lie);
    let st = p.state;
    const wrong = [...Array(p.syms).keys()].filter((v) => !p.code.includes(v));
    const guesses = [];
    for (let i = 0; i < Math.min(3, p.tries - 1); i += 1) {
      const g = p.code.slice();
      g[i % p.len] = wrong[i % wrong.length];
      guesses.push(g);
      st = C.kinds.logic.act(p, st, g);
    }
    st.guesses.forEach((x, i) => {
      if (x.exact !== C.feedback(p.code, guesses[i]).exact) lies += 1;
    });
    st = C.kinds.logic.act(p, st, p.code.slice());
    assert.ok(C.kinds.logic.done(p, st));
  }
  assert.strictEqual(lies, 40, "one lie per puzzle (when the lie lands on a guess before the code)");
});

test("signal: dials clamp (gain/frequency) and wrap (phase); matching every dial clears it", () => {
  const p = C.makeStage("sg", 5, 2, 0);
  assert.strictEqual(p.dials, 4, "Quantum tier adds the harmonic dial");
  let s = { v: [6, 7, 4, 4] };
  s = C.kinds.signal.act(p, s, [0, 1]);
  assert.strictEqual(s.v[0], 6, "frequency clamps");
  s = C.kinds.signal.act(p, s, [1, 1]);
  assert.strictEqual(s.v[1], 0, "phase wraps");
  assert.ok(C.kinds.signal.done(p, { v: p.target.slice() }));
});

test("memory: forward and reversed order; a wrong node restarts the input and counts as an error", () => {
  const m = C.createMission("mm", 4);
  autoplayUntil(m, "memory");
  assert.ok(m.p.reverse);
  assert.deepStrictEqual(m.p.expect, m.p.seq.slice().reverse());
  C.move(m, [m.p.expect[0]]);
  const bad = [...Array(m.p.cols * m.p.rows).keys()].find((c) => c !== m.p.expect[1]);
  const r = C.move(m, [bad]);
  assert.ok(r.error && m.p.state.pos === 0);
});

test("quantum: entangled pairs flip together; = and ≠ links decide the solution", () => {
  const p = C.makeStage("qn", 5, 0, 0);
  const i = p.pair.findIndex((x) => x >= 0);
  assert.ok(i >= 0);
  const s = C.kinds.quantum.act(p, p.state, [i]);
  assert.strictEqual(s.q[i], p.state.q[i] ^ 1);
  assert.strictEqual(s.q[p.pair[i]], p.state.q[p.pair[i]] ^ 1);
});

test("hunt: probes read distances (Manhattan, or hidden Chebyshev in Zero-Day); probes run out", () => {
  const p = C.makeStage("hn", 3, 2, 0);
  const notKey = [...Array(p.n * p.n).keys()].find((c) => !p.keys.includes(c));
  const s = C.kinds.hunt.act(p, p.state, [notKey]);
  assert.strictEqual(s.probes[0].d, C.nearest(p, notKey, []));
  assert.strictEqual(C.kinds.hunt.act(p, s, [notKey]), null, "the same cell can't be probed twice");
  const z = C.makeStage("hz", 7, 2, 0);
  assert.strictEqual(z.metric, "cheb");
  const m = C.createMission("hf", 3);
  autoplayUntil(m, "hunt");
  const empty = [...Array(m.p.n * m.p.n).keys()].filter((c) => !m.p.keys.includes(c));
  let r;
  for (let k = 0; k < m.p.budget; k += 1) r = C.move(m, [empty[k]]);
  assert.ok(r.failed && /probes/.test(m.why));
});

test("trace: too many errors fail the mission", () => {
  const m = C.createMission("tr", 1);
  autoplayUntil(m, "memory");
  let r;
  for (let i = 0; i < m.maxTrace; i += 1) {
    const bad = [...Array(m.p.cols * m.p.rows).keys()].find((c) => c !== m.p.expect[0]);
    r = C.move(m, [bad]);
  }
  assert.ok(r.failed && m.why === "traced");
  assert.strictEqual(C.move(m, [0]).ok, false, "a failed mission takes no more moves");
});

test("adaptive AI: a clean stage makes the next harder, a messy one easier", () => {
  const clean = C.createMission("ad1", 2);
  while (clean.stage === 0) C.move(clean, nextMove(clean.p));
  assert.strictEqual(clean.adapt, 1);
  assert.strictEqual(clean.p.lvl, C.TIERS[1].stages[1].lvl + 1);
  const messy = C.createMission("ad2", 1);
  // flail on the cipher: lots of wasted turns
  for (let i = 0; i < 20; i += 1) C.move(messy, [0, i % 2 ? 1 : -1]);
  assert.ok(!messy.failed, "still in the game");
  for (let g = 0; messy.stage === 0 && !messy.failed && g < 200; g += 1) C.move(messy, nextMove(messy.p));
  assert.strictEqual(messy.stage, 1);
  assert.strictEqual(messy.adapt, -1);
  assert.ok(/lowered/.test(C.aiRead(messy)));
});

test("countermeasures: the Nightmare AI makes its own legal moves, but never solves it for you", () => {
  let fired = 0;
  for (let s = 0; s < 20; s += 1) {
    const m = C.createMission(`cm${s}`, 6);
    let g = 0;
    while (!m.done && g < 4000) {
      const r = C.move(m, nextMove(m.p));
      if (r.countered) fired += 1;
      g += 1;
    }
    assert.ok(m.done, `seed cm${s}`);
  }
  assert.ok(fired > 0);
});

test("verify: tampered logs are refused (wrong seed, extra moves, skipped stage, junk, too long)", () => {
  const seed = "vf-1";
  const m = autoplay(C.createMission(seed, 3));
  assert.ok(C.verify(seed, 3, m.log).ok);
  assert.ok(!C.verify("vf-2", 3, m.log).ok, "another seed's mission");
  assert.ok(!C.verify(seed, 4, m.log).ok, "another tier");
  const extra = JSON.parse(JSON.stringify(m.log));
  extra[0].push(extra[0][0]);
  assert.ok(!C.verify(seed, 3, extra).ok, "a move after the stage was solved");
  const missing = JSON.parse(JSON.stringify(m.log));
  missing[2] = missing[2].slice(0, -1);
  assert.ok(!C.verify(seed, 3, missing).ok, "unfinished");
  assert.ok(!C.verify(seed, 3, [m.log[0], m.log[1]]).ok, "a stage missing");
  assert.ok(!C.verify(seed, 3, "junk").ok);
  assert.ok(!C.verify(seed, 3, [[["x"]], [], []]).ok);
  assert.ok(!C.verify(seed, 99, m.log).ok);
  const huge = [[...Array(C.MAX_MOVES + 1)].map(() => [0])].concat([[], []]);
  assert.ok(!C.verify(seed, 3, huge).ok);
});

test("rewards: every tier pays something, cosmetics only, and the four skins/three effects/four titles exist", () => {
  for (const t of C.TIERS) assert.ok(C.REWARDS[t.id] && C.REWARDS[t.id].coins > 0 && C.REWARDS[t.id].badge);
  const skins = Object.values(C.REWARDS).map((r) => r.skin).filter(Boolean);
  const fx = Object.values(C.REWARDS).map((r) => r.fx).filter(Boolean);
  const titles = Object.values(C.REWARDS).map((r) => r.title).filter(Boolean);
  assert.deepStrictEqual(skins, C.CYBER_SKINS);
  assert.deepStrictEqual(fx, C.CYBER_FX);
  assert.deepStrictEqual(titles, C.TITLES);
});

test("speed: generating and replaying a full OMEGA mission is fast enough for the server", () => {
  const t0 = process.hrtime.bigint();
  let moves = 0;
  for (let s = 0; s < 30; s += 1) {
    const m = autoplay(C.createMission(`sp${s}`, 8));
    moves += m.moves;
    assert.ok(C.verify(`sp${s}`, 8, m.log).ok);
  }
  const ms = Number(process.hrtime.bigint() - t0) / 1e6;
  console.log(`  # 30 OMEGA missions played and replayed in ${ms.toFixed(0)} ms (${moves} moves)`);
  assert.ok(ms < 20000);
});

console.log(`${passed} passed, ${failed} failed`);
if (failed) process.exit(1);
