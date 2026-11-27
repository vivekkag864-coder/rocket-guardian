const assert = require("node:assert/strict");
const Prog = require("./progression-core.js");

function test(name, fn) {
  try {
    fn();
    console.log(`ok - ${name}`);
  } catch (error) {
    console.error(`not ok - ${name}`);
    throw error;
  }
}

test("creates every rocket upgrade at level zero", () => {
  const state = Prog.ensureProgression({});
  for (const upgrade of Prog.UPGRADES) assert.equal(state.upgrades[upgrade.id], 0);
});

test("buys an upgrade once and spends the correct coins", () => {
  const state = Prog.ensureProgression({});
  const upgrade = Prog.UPGRADES.find((item) => item.id === "engine");
  const result = Prog.buyUpgrade(state, "engine", 500);
  assert.equal(result.ok, true);
  assert.equal(result.progress.upgrades.engine, 1);
  assert.equal(result.coins, 500 - Prog.upgradeCost(upgrade, 0));
});

test("rejects purchases without enough coins", () => {
  const state = Prog.ensureProgression({});
  const result = Prog.buyUpgrade(state, "shield", 1);
  assert.equal(result.ok, false);
  assert.equal(result.reason, "not_enough_coins");
});

test("prevents duplicate discovery rewards", () => {
  const state = Prog.ensureProgression({});
  const first = Prog.discover(state, "moon");
  const second = Prog.discover(first.progress, "moon");
  assert.equal(first.ok, true);
  assert.equal(second.ok, false);
  assert.equal(second.reason, "already_discovered");
});

test("unlocks and claims an achievement only once", () => {
  const state = Prog.ensureProgression({ flights: 1 });
  const first = Prog.claimAchievement(state, "first-launch", {});
  const second = Prog.claimAchievement(first.progress, "first-launch", {});
  assert.equal(first.ok, true);
  assert.equal(second.ok, false);
  assert.equal(second.reason, "already_claimed");
});

test("every upgrade belongs to the rocket or combat group", () => {
  const groups = new Set(Prog.UPGRADES.map((upgrade) => upgrade.group));
  assert.deepEqual([...groups].sort(), ["combat", "rocket"]);
  assert.equal(new Set(Prog.UPGRADES.map((upgrade) => upgrade.id)).size, Prog.UPGRADES.length);
  for (const upgrade of Prog.UPGRADES) {
    assert.ok(upgrade.max > 0 && upgrade.baseCost > 0, upgrade.id);
    assert.equal(typeof upgrade.improve(1), "string");
  }
});

test("buys combat tech and caps it at max level", () => {
  let state = Prog.ensureProgression({});
  let coins = 1e9;
  const optics = Prog.UPGRADES.find((item) => item.id === "critOptics");
  for (let i = 0; i < optics.max; i += 1) {
    const result = Prog.buyUpgrade(state, "critOptics", coins);
    assert.equal(result.ok, true);
    state = result.progress;
    coins = result.coins;
  }
  assert.equal(state.upgrades.critOptics, optics.max);
  const capped = Prog.buyUpgrade(state, "critOptics", coins);
  assert.equal(capped.ok, false);
  assert.equal(capped.reason, "max_level");
});

test("old saves gain the new upgrades at level zero", () => {
  const state = Prog.ensureProgression({ upgrades: { engine: 3, shield: 2 } });
  assert.equal(state.upgrades.engine, 3);
  assert.equal(state.upgrades.armor, 0);
  assert.equal(state.upgrades.salvage, 0);
});

test("the star atlas has six objects in each sector", () => {
  assert.equal(Prog.DISCOVERIES.length, 24);
  assert.equal(new Set(Prog.DISCOVERIES.map((d) => d.id)).size, 24);
  for (let sector = 0; sector < 4; sector += 1) assert.equal(Prog.DISCOVERIES.filter((d) => d.sector === sector).length, 6);
  for (const id of ["moon", "satellite", "station", "mars", "alien-signal", "wormhole", "ancient-craft", "quantum-star"]) assert.ok(Prog.DISCOVERIES.some((d) => d.id === id), id);
});

test("discoveries favour the current sector and skip found ones", () => {
  let found = [];
  let seed = 1;
  const rand = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
  const counts = { 0: 0, other: 0 };
  for (let i = 0; i < 200; i += 1) {
    const pick = Prog.pickDiscovery([], 0, rand);
    counts[pick.sector === 0 ? 0 : "other"] += 1;
  }
  assert.ok(counts[0] > counts.other * 3);
  for (let i = 0; i < 24; i += 1) found.push(Prog.pickDiscovery(found, 1, rand).id);
  assert.equal(new Set(found).size, 24);
  assert.equal(Prog.pickDiscovery(found, 1, rand), null);
});

test("a completed sector pays its set bonus once", () => {
  let state = Prog.ensureProgression({});
  for (const d of Prog.DISCOVERIES.filter((x) => x.sector === 2)) state = Prog.discover(state, d.id).progress;
  assert.equal(Prog.atlasSets(state)[2].complete, true);
  assert.equal(Prog.claimSet(state, 1).ok, false);
  const first = Prog.claimSet(state, 2);
  assert.equal(first.ok, true);
  assert.equal(Prog.claimSet(first.progress, 2).reason, "already_claimed");
});

test("the star catalog has 10,000 objects with names, art and lore", () => {
  assert.equal(Prog.ATLAS_SIZE, 10000);
  const codes = new Set();
  const rarity = { Common: 0, Rare: 0, Epic: 0, Legendary: 0 };
  for (let i = 0; i < Prog.ATLAS_SIZE; i += 1) {
    const item = Prog.catalogItem(i);
    assert.ok(item.name && item.lore && item.art && item.colors.length === 3, `item ${i}`);
    assert.ok(!item.lore.includes("{"), `lore ${i}`);
    codes.add(item.code);
    rarity[item.rarity] += 1;
  }
  assert.equal(codes.size, 10000);
  assert.ok(rarity.Common > rarity.Rare && rarity.Rare > rarity.Epic && rarity.Epic > rarity.Legendary && rarity.Legendary > 100);
  assert.equal(Prog.catalogItem(0).name, "Silver Moon");
});

test("catalog finds are saved as bits and never repeat", () => {
  let state = Prog.ensureProgression({ discoveries: ["moon"] });
  assert.equal(state.atlasTotal, 1);
  assert.equal(Prog.isFound(state, 0), true);
  const seen = new Set();
  for (let n = 0; n < 500; n += 1) {
    const i = Prog.pickCatalog(state, n % 4);
    assert.ok(!seen.has(i), "repeat find");
    seen.add(i);
    state = Prog.discoverIndex(state, i).progress;
  }
  const reloaded = Prog.ensureProgression(JSON.parse(JSON.stringify(state)));
  assert.equal(reloaded.atlasTotal, 501);
  assert.equal(Prog.atlasCounts(reloaded).total, 501);
  assert.equal(Prog.discoverIndex(reloaded, [...seen][0]).reason, "already_discovered");
});

test("a full region of 100 pays its bonus once", () => {
  let state = Prog.ensureProgression({});
  for (const i of Prog.regionIndices(1, 4)) state = Prog.discoverIndex(state, i).progress;
  assert.equal(Prog.regionStatus(state, 1, 4).complete, true);
  const first = Prog.claimRegion(state, 1, 4);
  assert.equal(first.ok, true);
  assert.equal(Prog.claimRegion(first.progress, 1, 4).reason, "already_claimed");
  assert.equal(Prog.claimRegion(state, 1, 5).reason, "not_complete");
});
