// Tests for the Star Armory gun list and its online stand-ins.
const assert = require("assert");
const Armory = require("./armory-core.js");
const Arena = require("./arena-core.js");

let failed = 0;
function test(name, fn) {
  try {
    fn();
    console.log(`ok - ${name}`);
  } catch (err) {
    failed += 1;
    console.log(`not ok - ${name}\n  ${err.message}`);
  }
}

const HEX = /^#[0-9a-f]{6}$/i;

test("there are 100 guns: 10 ammo types times 10 patterns", () => {
  assert.strictEqual(Armory.AMMO.length, 10);
  assert.strictEqual(Armory.PATTERNS.length, 10);
  assert.strictEqual(Armory.GUNS.length, 100);
  for (const ammo of Armory.AMMO) assert.strictEqual(Armory.GUNS.filter((g) => g.ammo === ammo.id).length, 10, ammo.id);
});

test("ids and names are unique and safe to send online", () => {
  const ids = new Set(Armory.GUNS.map((g) => g.id));
  const names = new Set(Armory.GUNS.map((g) => g.name));
  assert.strictEqual(ids.size, 100);
  assert.strictEqual(names.size, 100);
  for (const g of Armory.GUNS) {
    assert.ok(g.id.length <= 24, `${g.id} too long for the room transport`);
    assert.strictEqual(Arena.cleanId(g.id, 24), g.id, `${g.id} changes when cleaned`);
    assert.ok(g.short && g.short.length <= 11, `${g.id} short name`);
  }
});

test("none of the ids clash with the main guns", () => {
  const main = ["laser", "plasma", "rockets", "shotgun", "lightning", "freeze", "beam", "helix", "flak", "disc", "seeker", "arc", "flame", "rail", "singularity", "prism", "starfall", "novabomb", "boomerang", "gatling", "stormcloud"];
  for (const g of Armory.GUNS) assert.ok(!main.includes(g.id), g.id);
});

test("every gun is Star Pass only and has sane stats", () => {
  for (const g of Armory.GUNS) {
    assert.strictEqual(g.pass, true);
    assert.strictEqual(g.price, null);
    assert.ok(HEX.test(g.color), `${g.id} color ${g.color}`);
    assert.ok(g.damage >= 2 && g.damage <= 140, `${g.id} damage ${g.damage}`);
    assert.ok(g.rate >= 0.04 && g.rate <= 1.5, `${g.id} rate ${g.rate}`);
    assert.ok(g.speed >= 200 && g.speed <= 1800, `${g.id} speed ${g.speed}`);
    assert.ok(g.shots >= 1 && g.shots <= 5, `${g.id} shots`);
    assert.ok(g.desc.length > 20 && g.traits.length >= 1, `${g.id} text`);
  }
});

test("no pattern is simply stronger than the pistol of the same ammo", () => {
  for (const ammo of Armory.AMMO) {
    const guns = Armory.GUNS.filter((g) => g.ammo === ammo.id);
    const base = guns.find((g) => g.pattern === "pistol");
    const baseDps = (base.damage * base.shots) / base.rate;
    for (const g of guns) {
      // gatling spins up to twice its rate
      const dps = ((g.damage * g.shots) / g.rate) * (g.layout === "barrels" ? 1 + g.spin : 1);
      // (fans and sprays only reach this when every round hits one target)
      assert.ok(dps <= baseDps * 1.6, `${g.id} ${dps.toFixed(0)} vs pistol ${baseDps.toFixed(0)}`);
    }
  }
});

test("online stand-ins stay inside the online damage range", () => {
  for (const g of Armory.GUNS) {
    const s = Armory.standIn(g);
    const dps = (s.damage * s.shots) / s.rate;
    assert.ok(dps >= Armory.ONLINE_DPS[0] - 0.5 && dps <= Armory.ONLINE_DPS[1] + 0.5, `${g.id} online dps ${dps.toFixed(1)}`);
    assert.ok(s.range >= 0.5 && s.range <= 2.2, `${g.id} range`);
    assert.strictEqual(s.look, g.ammo);
  }
});

test("the arena knows every armory gun and still rejects made-up ones", () => {
  for (const g of Armory.GUNS) assert.ok(Arena.WEAPONS[g.id], g.id);
  assert.strictEqual(Arena.WEAPON_IDS.length, 121);
  assert.strictEqual(Arena.cleanProfile({ weapon: "emp-gatling" }).weapon, "emp-gatling");
  assert.strictEqual(Arena.cleanProfile({ weapon: "emp-laser" }).weapon, "laser");
});

test("an armory gun fires in an online duel", () => {
  const room = Arena.createRoom({ code: "ARM1", mode: "pvp" });
  Arena.addPlayer(room, "a", { name: "A", weapon: "cluster-fan" });
  Arena.addPlayer(room, "b", { name: "B", weapon: "needle-sniper" });
  assert.ok(Arena.start(room));
  for (let t = 0; t < Arena.COUNTDOWN + 0.5; t += 1 / 30) Arena.tick(room, 1 / 30);
  Arena.setInput(room, "a", { f: 1 });
  let shots = 0;
  for (let i = 0; i < 30; i += 1) {
    Arena.tick(room, 1 / 30);
    shots = Math.max(shots, room.bullets.filter((b) => b.owner === "a").length);
  }
  assert.ok(shots >= 3, `cluster fan fired ${shots} rounds`);
});

if (failed) {
  console.log(`${failed} failed`);
  process.exit(1);
}
