// Tests for Beat Battle: the shared rules (beat-core.js) and the online
// authority in the simulation (arena-core.js).
"use strict";
const assert = require("assert");
const Beat = require("./beat-core.js");
const Arena = require("./arena-core.js");

let passed = 0;
let failed = 0;
function test(name, fn) {
  try {
    fn();
    passed += 1;
    console.log(`ok - ${name}`);
  } catch (error) {
    failed += 1;
    console.error(`not ok - ${name}\n  ${error.stack}`);
  }
}

function run(room, seconds, dt = 1 / 30) {
  for (let t = 0; t < seconds; t += dt) Arena.tick(room, dt);
}

test("timing windows: PERFECT, GREAT and MISS on both sides of the beat", () => {
  assert.strictEqual(Beat.judge(0), "PERFECT");
  assert.strictEqual(Beat.judge(-0.07), "PERFECT");
  assert.strictEqual(Beat.judge(0.1), "GREAT");
  assert.strictEqual(Beat.judge(-0.149), "GREAT");
  assert.strictEqual(Beat.judge(0.2), "MISS");
  assert.strictEqual(Beat.judge(0.2, { perfect: 0.1, great: 0.25 }), "GREAT");
});

test("the nearest beat: late after one beat, early before the next", () => {
  assert(Math.abs(Beat.nearestOffset(10.05, 10, 0.5) - 0.05) < 1e-9);
  assert(Math.abs(Beat.nearestOffset(10.45, 10, 0.5) + 0.05) < 1e-9);
  assert(Math.abs(Beat.nearestOffset(11.02, 10, 0.5) - 0.02) < 1e-9);
  assert.strictEqual(Beat.beatIndexAt(10.45, 10, 7, 0.5), 8);
  assert.strictEqual(Beat.beatIndexAt(10.1, 10, 7, 0.5), 7);
  assert.strictEqual(Beat.nearestOffset(1, NaN, 0.5), Infinity);
});

test("charge is capped per second, whatever the source", () => {
  const s = Beat.newState();
  let got = 0;
  for (let i = 0; i < 50; i += 1) got += Beat.addCharge(s, 5, 1.0);
  assert(got <= Beat.CHARGE.perSecond + 1e-9, `got ${got} in one instant`);
  got = 0;
  for (let t = 0; t < 10; t += 0.05) got += Beat.addCharge(s, 5, 1 + t);
  assert(got <= Beat.CHARGE.perSecond * 10.1, `got ${got} in 10 s`);
  assert(s.value <= 100);
});

test("rhythm: once per beat, a MISS breaks the streak, idle tapping fills nothing", () => {
  const s = Beat.newState();
  s.engagedAt = 0;
  const a = Beat.rhythm(s, "PERFECT", 1, 1);
  assert(a.counted && a.gain > 0 && a.streak === 1);
  const again = Beat.rhythm(s, "PERFECT", 1, 1.01);
  assert(!again.counted && again.gain === 0, "mashing the same beat counts once");
  const b = Beat.rhythm(s, "GREAT", 2, 1.5);
  assert.strictEqual(b.streak, 2);
  const miss = Beat.rhythm(s, "MISS", 3, 2);
  assert.strictEqual(miss.streak, 0);
  assert.strictEqual(miss.broke, 2);
  // not fighting: the streak counts but the meter doesn't move
  const idle = Beat.newState();
  idle.engagedAt = -99;
  const r = Beat.rhythm(idle, "PERFECT", 5, 10);
  assert(r.counted && r.gain === 0 && idle.value === 0);
});

test("Overdrive: only from a full meter, spends it, can't restart while running or cooling", () => {
  const s = Beat.newState();
  assert(!Beat.startOverdrive(s));
  s.value = 100;
  assert(Beat.startOverdrive(s));
  assert.strictEqual(s.value, 0);
  assert(s.od > 0);
  s.value = 100;
  assert(!Beat.startOverdrive(s), "not while running");
  assert.strictEqual(Beat.addCharge(s, 50, 5), 0, "no charge during Overdrive");
  let ended = "";
  for (let t = 0; t < Beat.OVERDRIVE.time + 0.2; t += 0.1) ended = Beat.tickOverdrive(s, 0.1) || ended;
  assert.strictEqual(ended, "ended");
  assert(s.cd > 0);
  assert(!Beat.startOverdrive(s), "not while cooling");
  for (let t = 0; t < Beat.OVERDRIVE.cooldown + 0.2; t += 0.1) Beat.tickOverdrive(s, 0.1);
  assert.strictEqual(s.cd, 0);
  assert(Beat.startOverdrive(s), "again once cooled and full");
});

test("beat maps: sections in order, looped, and the next drop", () => {
  const L = Beat.SECTIONS.standard;
  assert.strictEqual(Beat.cycleBars(L), 28);
  assert.strictEqual(Beat.sectionAt(L, 0).name, "intro");
  assert.strictEqual(Beat.sectionAt(L, 4).name, "groove");
  assert.strictEqual(Beat.sectionAt(L, 16).name, "drop");
  assert.strictEqual(Beat.sectionAt(L, 16).bar, 0);
  assert.strictEqual(Beat.sectionAt(L, 28 + 16).name, "drop");
  assert.strictEqual(Beat.nextDropBar(L, 5), 16);
  assert.strictEqual(Beat.nextDropBar(L, 20), 44);
  assert.strictEqual(Beat.sectionAt(Beat.SECTIONS.boss, 8).name, "drop");
});

test("the online song is the same for everyone in a room", () => {
  assert.strictEqual(Beat.onlineSong("ABCD", 1), Beat.onlineSong("ABCD", 1));
  assert(Beat.ONLINE_SONGS.includes(Beat.onlineSong("ZZ9", 3)));
});

// ---- online authority ----
function duel() {
  const room = Arena.createRoom({ code: "BEAT1", mode: "pvp", duel: true, max: 2 });
  Arena.addPlayer(room, "a", { weapon: "laser" });
  Arena.addPlayer(room, "b", { weapon: "laser" });
  Arena.start(room);
  run(room, 3.2);
  return room;
}

test("online: a client asking for Overdrive without a full meter gets nothing", () => {
  const room = duel();
  assert.strictEqual(room.status, "playing");
  const a = room.players[0];
  Arena.setInput(room, "a", { dx: 0, dy: 0, f: 0, o: 1 });
  run(room, 0.5);
  assert.strictEqual(a.beat.od, 0);
});

test("online: the simulation fills the meter from real hits, with its per-second cap", () => {
  const room = duel();
  const a = room.players[0];
  const b = room.players[1];
  b.y = a.y;
  b.inv = 0;
  Arena.setInput(room, "a", { dx: 0, dy: 0, f: 1 });
  run(room, 4);
  assert(a.beat.value > 0, "hitting the rival charges the meter");
  assert(a.beat.total <= Beat.ONLINE.perSecond * 4.2, `total ${a.beat.total}`);
});

test("online: Overdrive starts from a full meter, boosts damage, guards and cools down", () => {
  const room = duel();
  const a = room.players[0];
  const b = room.players[1];
  a.beat.value = 100;
  Arena.setInput(room, "a", { dx: 0, dy: 0, f: 0, o: 1 });
  run(room, 0.1);
  assert(a.beat.od > 0, "started");
  assert.strictEqual(a.beat.value, 0);
  assert(room.events.some((e) => e[0] === "o"), "the activation is an event everyone sees");
  // damage boost
  room.bullets = [];
  Arena.setInput(room, "a", { dx: 0, dy: 0, f: 1 });
  a.fireCooldown = 0;
  run(room, 1 / 30);
  const shot = room.bullets.find((x) => x.owner === "a");
  const base = Math.round(Arena.WEAPONS.laser.damage * Arena.SHIPS[a.ship].damage);
  assert(shot && shot.damage > base, `boosted ${shot && shot.damage} > ${base}`);
  // guard: b hits a for less
  room.bullets = [];
  const before = a.health;
  a.inv = 0;
  room.shots.push({ x: a.x, y: a.y, vx: 0, vy: 0, r: 5, damage: 20 });
  run(room, 1 / 30);
  assert(Math.abs(before - a.health - 20 * Beat.ONLINE.guard) < 0.01, `took ${before - a.health}`);
  // asking again while it runs does nothing; then it cools down
  a.beat.value = 100;
  Arena.setInput(room, "a", { dx: 0, dy: 0, f: 0, o: 1 });
  const odBefore = a.beat.od;
  run(room, 0.1);
  assert(a.beat.od < odBefore, "no restart while running");
  a.beat.value = 0;
  a.inv = 99;
  b.inv = 99;
  run(room, Beat.ONLINE.time + 0.5);
  assert.strictEqual(a.beat.od, 0);
  assert(a.beat.cd > 0, "cooling down");
});

test("online: snapshots carry the meter, Overdrive, the song and the match music clock", () => {
  const room = duel();
  room.players[0].beat.value = 64.7;
  room.players[0].beat.od = 3.25;
  const snap = Arena.decodeSnapshot(JSON.parse(JSON.stringify(Arena.encodeSnapshot(room))));
  const me = snap.players.find((p) => p.id === "a");
  assert.strictEqual(me.charge, 64);
  assert(Math.abs(me.od - 3.3) < 0.051);
  assert(Beat.ONLINE_SONGS.includes(snap.song));
  assert(snap.musicTime >= 3, "the music clock ran through the countdown");
  // old snapshots without the new fields still decode
  const old = Arena.encodeSnapshot(room);
  old.p = old.p.map((p) => p.slice(0, 11));
  delete old.mt;
  delete old.ms;
  const d = Arena.decodeSnapshot(old);
  assert.strictEqual(d.players[0].charge, 0);
  assert.strictEqual(d.musicTime, 0);
});

test("online: the music clock keeps running through a round break", () => {
  const room = duel();
  const t0 = room.mt;
  room.players[1].inv = 0;
  room.players[1].health = 1;
  room.shots.push({ x: room.players[1].x, y: room.players[1].y, vx: 0, vy: 0, r: 5, damage: 50 });
  run(room, 1 / 30);
  assert.strictEqual(room.status, "countdown", "round break");
  run(room, 2);
  assert(room.mt > t0 + 1.9, "clock ran during the break");
});

test("online: the practice bot uses Overdrive when its meter is full", () => {
  const room = duel();
  room.players[1].beat.value = 100;
  const input = Arena.botInput(room, "b");
  assert.strictEqual(input.od, true);
});


// ---- beat tracking for uploaded songs ----
function synth(sr, seconds, beatAt, opts = {}) {
  const x = new Float32Array(Math.floor(sr * seconds));
  let seed = 7;
  const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647) * 2 - 1;
  for (let i = 0; i < x.length; i += 1) x[i] = 0.06 * Math.sin((2 * Math.PI * 220 * i) / sr) + 0.02 * rnd();
  const beats = [];
  for (let k = 0; ; k += 1) {
    const t = beatAt(k);
    if (t >= seconds - 0.3) break;
    beats.push(t);
    const loud = opts.loud && t >= opts.loud[0] && t < opts.loud[1] ? 1.8 : 1;
    const i0 = Math.floor(t * sr);
    for (let i = 0; i < sr * 0.15 && i0 + i < x.length; i += 1) x[i0 + i] += loud * 0.8 * Math.exp(-i / (sr * 0.04)) * Math.sin((2 * Math.PI * 60 * i) / sr);
    const h0 = Math.floor((t + (beatAt(k + 1) - t) / 2) * sr);
    for (let i = 0; i < sr * 0.03 && h0 + i < x.length; i += 1) x[h0 + i] += loud * 0.18 * rnd() * Math.exp(-i / (sr * 0.008));
    if (loud > 1) for (let i = i0; i < Math.min(x.length, i0 + Math.floor(sr * 0.4)); i += 1) x[i] += 0.12 * Math.sin((2 * Math.PI * 330 * i) / sr);
  }
  return { x, beats };
}

function hitRate(found, truth, tol) {
  let ok = 0;
  for (const t of truth) {
    let best = Infinity;
    for (const f of found) best = Math.min(best, Math.abs(f - t));
    if (best <= tol) ok += 1;
  }
  return ok / truth.length;
}

test("uploaded song: a steady 128 BPM track gets its tempo and its beats", () => {
  const sr = 11025;
  const { x, beats } = synth(sr, 60, (k) => 0.37 + (k * 60) / 128);
  const a = Beat.analyzeSong(x, sr);
  assert(a.clear, "a clear beat");
  assert(Math.abs(a.bpm - 128) < 1.3, `bpm ${a.bpm}`);
  const rate = hitRate(Array.from(a.beats), beats.slice(4, -4), 0.03);
  assert(rate > 0.9, `beats within 30 ms: ${rate}`);
});

test("uploaded song: other tempos (92 and 140 BPM)", () => {
  const sr = 11025;
  for (const bpm of [92, 140]) {
    const { x, beats } = synth(sr, 50, (k) => 0.2 + (k * 60) / bpm);
    const a = Beat.analyzeSong(x, sr);
    assert(Math.abs(a.bpm - bpm) < bpm * 0.015, `${bpm}: got ${a.bpm}`);
    assert(hitRate(Array.from(a.beats), beats.slice(4, -4), 0.035) > 0.88, `${bpm}: beats`);
  }
});

test("uploaded song: the beats follow a song that speeds up (120 to 128 BPM)", () => {
  const sr = 11025;
  // tempo rises linearly: beat k at the integral of the period
  const times = [0.3];
  for (let k = 1; k < 200; k += 1) times.push(times[k - 1] + 60 / (120 + (8 * Math.min(1, times[k - 1] / 60))));
  const { x, beats } = synth(sr, 62, (k) => times[k]);
  const a = Beat.analyzeSong(x, sr);
  const rate = hitRate(Array.from(a.beats), beats.slice(4, -4), 0.04);
  assert(rate > 0.85, `beats within 40 ms through the speed-up: ${rate}`);
});

test("uploaded song: the loud part becomes a drop, with a build before it", () => {
  const sr = 11025;
  const { x } = synth(sr, 64, (k) => 0.25 + (k * 60) / 125, { loud: [30, 46] });
  const a = Beat.analyzeSong(x, sr);
  const barLen = (4 * 60) / 125;
  const dropBars = [...a.map].map((c, i) => [c, i]).filter(([c]) => c === "d").map(([, i]) => i);
  assert(dropBars.length >= 4, `map ${a.map}`);
  const first = dropBars[0] * barLen;
  assert(first > 26 && first < 34, `drop starts at ${first.toFixed(1)} s (${a.map})`);
  assert(a.map.includes("bd"), `a build right before the drop (${a.map})`);
  assert.strictEqual(Beat.barSection(a.map, dropBars[0]).name, "drop");
  assert.strictEqual(Beat.barSection(a.map, dropBars[0]).bar, 0);
});

test("uploaded song: no clear beat falls back to a steady 120 BPM", () => {
  const sr = 11025;
  let seed = 3;
  const x = new Float32Array(sr * 30).map(() => ((seed = (seed * 16807) % 2147483647) / 2147483647 - 0.5) * 0.2);
  const a = Beat.analyzeSong(x, sr);
  assert.strictEqual(a.clear, false);
  assert.strictEqual(a.bpm, 120);
  assert(a.beats.length >= 58);
});

test("beat fix: double, half and half-beat shift, always from the original", () => {
  const beats = [];
  for (let i = 0; i < 64; i += 1) beats.push(i * 0.9);
  const orig = { beats, level: beats.map((_, i) => (i >= 32 ? 250 : 120)), downbeat: 1, bpm: 66.7 };
  const d = Beat.fixBeats(orig, 2, false);
  assert(Math.abs(d.bpm - 133.3) < 0.2, `double ${d.bpm}`);
  assert.strictEqual(d.beats.length, 127);
  assert(Math.abs(d.beats[1] - 0.45) < 1e-6);
  const h = Beat.fixBeats(orig, 0.5, false);
  assert(Math.abs(h.bpm - 33.3) < 0.2, `half ${h.bpm}`);
  // every other beat, in step with the downbeat (beat 1 is a downbeat)
  assert(Math.abs(h.beats[0] - 0.9) < 1e-6, `half starts on the downbeat side ${h.beats[0]}`);
  const sh = Beat.fixBeats(orig, 1, true);
  assert.strictEqual(sh.beats.length, 63);
  assert(Math.abs(sh.beats[0] - 0.45) < 1e-6);
  assert(Math.abs(sh.bpm - 66.7) < 0.2);
  // the original is never changed, so "undo" is just the original again
  assert.strictEqual(orig.beats.length, 64);
  const same = Beat.fixBeats(orig, 1, false);
  assert.strictEqual(same.beats.length, 64);
  assert(d.map.includes("d"), `the loud half is still a drop (${d.map})`);
  for (const r of [d, h, sh]) assert(r.downbeat >= 0 && r.downbeat < 4);
});

console.log(`\n${passed} passed, ${failed} failed`);
if (failed) process.exit(1);
