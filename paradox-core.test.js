const assert = require("node:assert/strict");
const P = require("./paradox-core.js");

function test(name, fn) {
  try {
    fn();
    console.log(`ok - ${name}`);
  } catch (error) {
    console.error(`not ok - ${name}`);
    throw error;
  }
}

// Ship paths sampled at 60 per second, like the game records them.
function path(fn, seconds) {
  const out = [];
  for (let i = 0; i <= seconds * 60; i += 1) {
    const t = i / 60;
    const p = fn(t);
    out.push({ t, x: p.x, y: p.y });
  }
  return out;
}

test("a loop of the ship is a shield gesture", () => {
  const loop = path((t) => ({ x: 300 + Math.cos(t * 9) * 40, y: 200 + Math.sin(t * 9) * 40 }), 0.9);
  assert.equal(P.detectGesture(loop, 0.9), "loop");
});

test("shaking up and down is lightning, wiggling left and right is a vortex", () => {
  const zig = path((t) => ({ x: 200 + t * 20, y: 200 + Math.sin(t * 22) * 40 }), 1);
  assert.equal(P.detectGesture(zig, 1), "zigzag");
  const shuffle = path((t) => ({ x: 300 + Math.sin(t * 22) * 40, y: 200 + t * 10 }), 1);
  assert.equal(P.detectGesture(shuffle, 1), "shuffle");
});

test("ordinary flying is not a gesture", () => {
  const straight = path((t) => ({ x: 120 + t * 200, y: 200 }), 1.5);
  assert.equal(P.detectGesture(straight, 1.5), null);
  const drift = path((t) => ({ x: 200 + t * 60, y: 200 + Math.sin(t * 3) * 50 }), 1.5);
  assert.equal(P.detectGesture(drift, 1.5), null);
  const still = path(() => ({ x: 200, y: 200 }), 1.5);
  assert.equal(P.detectGesture(still, 1.5), null);
  assert.equal(P.detectGesture([], 0), null);
});

test("small jitters do not count as direction changes", () => {
  const jitter = path((t) => ({ x: 200, y: 200 + Math.sin(t * 40) * 6 }), 1);
  assert.equal(P.reversals(jitter, "y", 22), 0);
});

test("planets combine into named effects and three worlds make harmony", () => {
  assert.deepEqual(P.planetCombos(["ember", "frost"]).map((c) => c.id), ["steam"]);
  const three = P.planetCombos(["ember", "frost", "volt"]).map((c) => c.id);
  assert.ok(three.includes("steam") && three.includes("plasma") && three.includes("glacier") && three.includes("harmony"));
  assert.deepEqual(P.planetCombos(["ember", "ember"]).map((c) => c.id), []);
  assert.deepEqual(P.planetCombos(["nope"]), []);
});

test("a fourth planet replaces the oldest", () => {
  let list = [];
  for (const id of ["ember", "frost", "volt", "void"]) list = P.addPlanet(list, id);
  assert.deepEqual(list, ["frost", "volt", "void"]);
  assert.deepEqual(P.addPlanet(list, "fake"), list);
});

test("evolution needs three different abilities close together", () => {
  const ev = [{ t: 1, id: "phase" }, { t: 2, id: "phase" }, { t: 3, id: "loop" }];
  assert.equal(P.evolutionReady(ev, 4), false);
  ev.push({ t: 5, id: "ghost" });
  assert.equal(P.evolutionReady(ev, 6), true);
  assert.equal(P.evolutionReady(ev, 20), false);
});

test("the abilities used decide the rocket's form", () => {
  const now = 10;
  assert.equal(P.resolveEvolution([{ t: 9, id: "phase" }, { t: 9, id: "ghost" }, { t: 9, id: "loop" }], [], now).id, "chronophantom");
  assert.equal(P.resolveEvolution([{ t: 9, id: "zigzag" }, { t: 9, id: "loop" }, { t: 9, id: "planet" }], ["volt"], now).id, "stormtitan");
  assert.equal(P.resolveEvolution(["phase", "loop", "zigzag", "shuffle"].map((id) => ({ t: 9, id })), [], now).id, "paradoxprime");
  assert.equal(P.resolveEvolution([{ t: 9, id: "loop" }, { t: 9, id: "zigzag" }, { t: 9, id: "planet" }], ["terra"], now).id, "novaascendant");
});

test("bosses counter the habit they see most", () => {
  const camp = P.chooseAdaptation({ top: 1, mid: 1, bottom: 12, near: 2, far: 2, midRange: 10, switches: 0, vMove: 20, time: 14 }, {}, null);
  assert.equal(camp.id, "sweep");
  assert.equal(camp.band, "bottom");
  assert.match(camp.why, /bottom/);
  const phaser = P.chooseAdaptation({ top: 4, mid: 5, bottom: 4, near: 2, far: 2, midRange: 9, switches: 10, vMove: 40, time: 13 }, {}, null);
  assert.equal(phaser.id, "echo");
  const far = P.chooseAdaptation({ top: 4, mid: 5, bottom: 4, near: 0, far: 12, midRange: 1, switches: 0, vMove: 30, time: 13 }, {}, null);
  assert.equal(far.id, "barrage");
});

test("a boss does not repeat the same counter twice in a row", () => {
  const stats = { top: 1, mid: 1, bottom: 12, near: 2, far: 2, midRange: 10, switches: 0, vMove: 20, time: 14 };
  assert.notEqual(P.chooseAdaptation(stats, {}, "sweep").id, "sweep");
});

test("bosses remember the counters used against a pilot", () => {
  assert.deepEqual(P.rememberedCounters({ sweep: 4, echo: 1, predict: 0 }), ["sweep", "echo"]);
  assert.deepEqual(P.rememberedCounters({}), []);
});

test("crossroads choices change allies, planets, bosses and missions", () => {
  let g = P.ensureGalaxy(null);
  assert.equal(g.allies, 0);
  let r = P.applyChoice(g, "colony", "a");
  assert.equal(r.galaxy.allies, 1);
  assert.equal(r.galaxy.reputation, 1);
  r = P.applyChoice(r.galaxy, "colony", "a");
  r = P.applyChoice(r.galaxy, "colony", "a");
  assert.equal(r.galaxy.allies, 2, "at most two allies");
  r = P.applyChoice(r.galaxy, "star", "b");
  assert.equal(r.runEffects.scoreBoost, 0.3);
  assert.equal(r.galaxy.planetBias.ember, 1);
  r = P.applyChoice(r.galaxy, "hive", "b");
  assert.deepEqual(r.galaxy.bossTraits, ["vengeful"]);
  const taken = P.takeBossTrait(r.galaxy);
  assert.equal(taken.trait.id, "vengeful");
  assert.deepEqual(taken.galaxy.bossTraits, []);
  r = P.applyChoice(taken.galaxy, "beacon", "a");
  assert.equal(r.galaxy.mission.id, "escort");
  const raid = P.applyChoice(r.galaxy, "colony", "b");
  assert.equal(raid.runEffects.coins, 600);
  const bad = P.applyChoice(raid.galaxy, "nope", "a");
  assert.equal(bad.choice, null);
});

test("galaxy missions complete and pay out once", () => {
  let g = P.applyChoice(P.ensureGalaxy({}), "beacon", "a").galaxy;
  let r = P.advanceMission(g, "escort");
  assert.equal(r.completed, false);
  r = P.advanceMission(r.galaxy, "escort", 2);
  assert.equal(r.completed, true);
  assert.equal(r.reward, 1500);
  assert.equal(r.galaxy.mission, null);
  assert.equal(P.advanceMission(r.galaxy, "escort").completed, false);
});

test("the next crossroads avoids recent ones and an active mission's beacon", () => {
  let g = P.ensureGalaxy({});
  g = P.applyChoice(g, "beacon", "a").galaxy;
  for (let i = 0; i < 30; i += 1) {
    const c = P.pickCrossroads(g, Math.random);
    assert.notEqual(c.id, "beacon");
    assert.notEqual(c.id, "beacon");
  }
  g = P.applyChoice(g, "colony", "a").galaxy;
  for (let i = 0; i < 30; i += 1) assert.notEqual(P.pickCrossroads(g, Math.random).id, "colony");
});

test("planet drops lean toward what the galaxy favours", () => {
  const g = P.ensureGalaxy({ planetBias: { void: 6 } });
  let voids = 0;
  let seed = 7;
  const rand = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
  for (let i = 0; i < 2000; i += 1) if (P.weightedPlanet(g, rand) === "void") voids += 1;
  assert.ok(voids > 2000 * 0.35, `void share ${voids / 2000}`);
});

test("reputation gives the pilot a title", () => {
  assert.equal(P.reputationTitle({ reputation: 0 }), "Wanderer");
  assert.equal(P.reputationTitle({ reputation: 2 }), "Guardian");
  assert.equal(P.reputationTitle({ reputation: -5 }), "Dread Raider");
});

test("saved Paradox progress is cleaned and keeps only known ids", () => {
  const s = P.ensureParadox({ runs: 3, forms: ["stormtitan", "fake"], combos: ["steam", "bad", "harmony"], gestures: ["loop", "x"], bossMemory: { sweep: 2, junk: 9 }, galaxy: { allies: 9, reputation: -99, planetBias: { ember: 40 } } });
  assert.equal(s.runs, 3);
  assert.deepEqual(s.forms, ["stormtitan"]);
  assert.deepEqual(s.combos, ["steam", "harmony"]);
  assert.deepEqual(s.gestures, ["loop"]);
  assert.equal(s.bossMemory.sweep, 2);
  assert.equal(s.bossMemory.junk, undefined);
  assert.equal(s.galaxy.allies, 2);
  assert.equal(s.galaxy.reputation, -6);
  assert.equal(s.galaxy.planetBias.ember, 6);
  const empty = P.ensureParadox(undefined);
  assert.equal(empty.runs, 0);
  assert.equal(empty.seenIntro, false);
});

test("discoveries are recorded once", () => {
  const a = P.discover([], "steam");
  assert.equal(a.first, true);
  const b = P.discover(a.list, "steam");
  assert.equal(b.first, false);
  assert.deepEqual(b.list, ["steam"]);
});
