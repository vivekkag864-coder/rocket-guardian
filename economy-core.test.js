// Tests for economy-core.js: prices match the shop in game.js, rewards and
// events are capped, the old-save import is capped, and the wallet the game
// shows can't be inflated by editing saved data.
"use strict";
const assert = require("assert");
const fs = require("fs");
const path = require("path");
const Econ = require("./economy-core.js");
const Prog = require("./progression-core.js");
const Armory = require("./armory-core.js");

let passed = 0;
let failed = 0;
function test(name, fn) {
  try {
    fn();
    passed += 1;
    console.log(`ok - ${name}`);
  } catch (error) {
    failed += 1;
    console.log(`not ok - ${name}\n  ${error && error.stack}`);
  }
}

// game.js is the minified build; the readable source keeps the shop tables
const GAME = fs.readFileSync(path.join(__dirname, fs.existsSync(path.join(__dirname, "game.src.js")) ? "game.src.js" : "game.js"), "utf8");
function table(name) {
  const start = GAME.indexOf(`const ${name} = [`);
  assert(start >= 0, `game.js has ${name}`);
  const end = GAME.indexOf("\n  ];", start);
  const rows = {};
  for (const line of GAME.slice(start, end).split("\n")) {
    const m = /\{ id: "([^"]+)"/.exec(line);
    if (!m) continue;
    const price = /price: (null|\d+)/.exec(line);
    const base = /basePrice: (\d+)/.exec(line);
    rows[m[1]] = { price: price && price[1] !== "null" ? Number(price[1]) : null, base: base ? Number(base[1]) : null, pass: /pass: true/.test(line), owner: /owner: true/.test(line), unlock: /unlock: "/.test(line), royale: /royale: true/.test(line) };
  }
  return rows;
}

test("skin prices match the shop in game.js", () => {
  const skins = table("SKINS");
  const sold = Object.entries(skins).filter(([, s]) => s.price);
  assert.strictEqual(sold.length, Object.keys(Econ.SKINS).length);
  for (const [id, s] of sold) {
    assert.deepStrictEqual(Econ.SKINS[id], [s.price, s.base], id);
  }
  const earned = Object.entries(skins).filter(([, s]) => s.unlock).map(([id]) => id);
  assert.deepStrictEqual(earned.sort(), [...Econ.EARNABLE_SKINS].sort());
});

test("gun prices match the shop in game.js", () => {
  const guns = table("WEAPONS");
  const sold = Object.entries(guns).filter(([, w]) => w.price);
  assert.strictEqual(sold.length, Object.keys(Econ.WEAPONS).length);
  for (const [id, w] of sold) assert.deepStrictEqual(Econ.WEAPONS[id], [w.price, w.base], id);
  const passGuns = Object.entries(guns).filter(([, w]) => w.pass).map(([id]) => id);
  assert.deepStrictEqual(passGuns.sort(), [...Econ.PASS_WEAPONS].sort());
  for (const g of Armory.GUNS) assert(Econ.passWeapon(g.id) && Econ.knownWeapon(g.id), g.id);
});

test("ship and key prices match game.js", () => {
  const ships = table("SHIPS");
  for (const [id, s] of Object.entries(ships)) {
    if (id === "balanced") continue;
    if (s.royale) {
      // Royale ships are only won on the wheel: no coin price
      assert.ok(Econ.ROYALE_SHIPS.includes(id) && s.price == null && Econ.SHIPS[id] === undefined, id);
      continue;
    }
    assert.strictEqual(Econ.SHIPS[id], s.price, id);
  }
  assert(GAME.includes(`const KEY_PRICE = ${Econ.KEY_PRICE};`));
  assert(GAME.includes(`const KEY_BUNDLE = { count: ${Econ.KEY_BUNDLE.count}, price: ${Econ.KEY_BUNDLE.price} };`));
});

test("challenge items match the challenges in game.js", () => {
  for (const [id, reward] of Object.entries(Econ.CHALLENGES)) {
    const line = GAME.split("\n").find((l) => l.includes(`{ id: "${id}",`) && l.includes("reward:"));
    assert(line, id);
    const kind = Object.keys(reward)[0];
    assert(line.includes(`${kind}: "${reward[kind]}"`), `${id} gives ${kind} ${reward[kind]}`);
  }
});

test("upgrade costs follow the game's formulas", () => {
  // game.js: 90 + (baseCost(weapon) ?? 900) + level * 80 + level * level * 16
  assert(GAME.includes("return 90 + (baseCost(weapon) ?? 900) + level * 80 + level * level * 16;"));
  assert.strictEqual(Econ.weaponUpgradeCost("laser", 0), 90);
  assert.strictEqual(Econ.weaponUpgradeCost("plasma", 3), 90 + 180 + 240 + 144);
  assert.strictEqual(Econ.weaponUpgradeCost("singularity", 1), 90 + 900 + 80 + 16);
  assert.strictEqual(Econ.weaponUpgradeCost(Armory.GUNS[0].id, 2), 90 + 900 + 160 + 64);
  const u = Prog.UPGRADES[0];
  assert.strictEqual(Econ.rocketUpgradeCost(u.id, 4), Prog.upgradeCost(u, 4));
  assert.strictEqual(Econ.rocketUpgradeCost("nope", 1), null);
});

test("supply crates give only what the game's crate can give", () => {
  assert(GAME.includes("baseCost(s) <= 2500") && GAME.includes("baseCost(w) <= 900"));
  assert(Econ.crateItem("skin", "glass"));
  assert(!Econ.crateItem("skin", "phoenix"));
  assert(Econ.crateItem("weapon", "flame"));
  assert(!Econ.crateItem("weapon", "rail"));
  assert(!Econ.crateItem("skin", "seraph"));
  assert(!Econ.crateItem("ship", "tank"));
});

test("events: bad ones are refused, big ones are capped", () => {
  assert.strictEqual(Econ.cleanEvent({ id: "short", k: "earn", src: "run", n: 10 }), null);
  assert.strictEqual(Econ.cleanEvent({ id: "abcdefgh1", k: "earn", src: "hack", n: 10 }), null);
  assert.strictEqual(Econ.cleanEvent({ id: "abcdefgh1", k: "earn", src: "run", n: -5 }), null);
  assert.strictEqual(Econ.cleanEvent({ id: "abcdefgh1", k: "earn", src: "run", n: 9e9 }).n, Econ.EARN.run);
  assert.strictEqual(Econ.cleanEvent({ id: "abcdefgh1", k: "earn", src: "chest", n: 99999 }).n, 500);
  assert.strictEqual(Econ.cleanEvent({ id: "abcdefgh1", k: "earn", src: "ad", n: 99999 }).n, 10000, "a rewarded ad pays 10,000 at most");
  assert.strictEqual(Econ.cleanEvent({ id: "abcdefgh1", k: "item", kind: "skin", item: "seraph", src: "crate" }), null, "a Star Pass skin from a crate");
  assert.strictEqual(Econ.cleanEvent({ id: "abcdefgh1", k: "item", kind: "skin", item: "architect", src: "challenge", ch: "ghostrun" }), null, "the owner skin");
  assert.strictEqual(Econ.cleanEvent({ id: "abcdefgh1", k: "item", kind: "skin", item: "dragon", src: "challenge", ch: "ghostrun" }), null, "the wrong challenge");
  assert(Econ.cleanEvent({ id: "abcdefgh1", k: "item", kind: "skin", item: "mechaphoenix", src: "challenge", ch: "ghostrun" }));
  assert.strictEqual(Econ.cleanEvent({ id: "abcdefgh1", k: "key", src: "shop", n: 1 }), null);
  assert.strictEqual(Econ.cleanEvent({ id: "abcdefgh1", k: "key", src: "level", n: 50 }).n, 3);
  assert.strictEqual(Econ.cleanEvent({ id: "abcdefgh1", k: "grant", item: "x" }), null);
});

test("the old-save import is capped", () => {
  const huge = { coins: 9e9, keys: 500, skins: Object.keys(Econ.SKINS).concat(["seraph", "architect", "storm"]), weapons: Object.keys(Econ.WEAPONS).concat(["singularity"]), ships: ["fast", "tank", "attack"], wlv: { laser: 8, plasma: 8, rail: 99 }, upg: { engine: 99, nope: 3 } };
  const got = Econ.importLegacy(huge);
  assert.strictEqual(got.coins, Econ.DEFAULTS.legacyCoins);
  assert.strictEqual(got.keys, Econ.DEFAULTS.legacyKeys);
  assert(!got.skins.includes("seraph") && !got.skins.includes("architect"), "no pass or owner skins");
  assert(!got.weapons.includes("singularity"), "no pass guns");
  let value = 0;
  for (const id of got.skins) value += Econ.price("skin", id) ?? 150000;
  for (const id of got.weapons) value += Econ.price("weapon", id);
  for (const id of got.ships) value += Econ.price("ship", id);
  assert(value <= Econ.DEFAULTS.legacyItemValue, `value ${value}`);
  assert(got.skins.includes("ember") && got.ships.includes("fast"), "cheap things come first");
  assert.strictEqual(got.wlv.laser, 8);
  assert.strictEqual(got.wlv.rail, undefined, "levels only for guns that came along");
  assert.strictEqual(got.upg.engine, Prog.UPGRADES.find((u) => u.id === "engine").max);
  assert.strictEqual(got.upg.nope, undefined);
  const small = Econ.importLegacy({ coins: 1234, skins: ["nova", "ember"], weapons: ["laser", "plasma"], wlv: { plasma: 2 } });
  assert.deepStrictEqual([small.coins, small.skins, small.weapons, small.wlv], [1234, ["ember"], ["plasma"], { plasma: 2 }]);
});

test("the wallet the game shows: signed wallet plus capped waiting rewards", () => {
  const w = { coins: 1000, keys: 1, skins: ["ember"], weapons: ["plasma"], ships: [], wlv: { plasma: 2 }, upg: { engine: 1 }, imp: true };
  const id = (i) => `event-${String(i).padStart(4, "0")}`;
  const v = Econ.walletView(w, { outbox: [{ id: id(1), k: "earn", src: "run", n: 500 }, { id: id(2), k: "spend", coins: 200, keys: 1 }, { id: id(3), k: "item", kind: "skin", item: "toxic", src: "crate" }] });
  assert.strictEqual(v.coins, 1300);
  assert.strictEqual(v.keys, 0);
  assert.deepStrictEqual(v.skins, ["nova", "ember", "toxic"]);
  assert.deepStrictEqual(v.weapons, ["laser", "plasma"]);
  assert.deepStrictEqual(v.ships, ["balanced"]);
  // a huge edited outbox shows no more than the server would ever accept
  const flood = [];
  for (let i = 0; i < 400; i += 1) flood.push({ id: id(i), k: "earn", src: "run", n: 40000 });
  for (let i = 0; i < 50; i += 1) flood.push({ id: id(500 + i), k: "item", kind: "skin", item: Object.keys(Econ.SKINS)[i % 10], src: "crate" });
  const big = Econ.walletView(w, { outbox: flood });
  assert.strictEqual(big.coins, 1000 + Econ.DEFAULTS.dailyCoins * Econ.DEFAULTS.bankDays);
  assert(big.skins.length <= 2 + Econ.DEFAULTS.cratesPerDay * 2);
  // edited wallet fields (not signed) are cleaned
  const odd = Econ.walletView({ coins: -5, skins: ["seraph", "architect", "ember"], weapons: ["singularity"], wlv: { plasma: 99 } }, {});
  assert.deepStrictEqual([odd.coins, odd.skins, odd.weapons, odd.wlv.plasma], [0, ["nova", "ember"], ["laser"], 8]);
  // before the first sync: the old save, capped like the import
  const before = Econ.walletView(null, { legacy: { coins: 9e9, skins: ["ember"] } });
  assert.strictEqual(before.coins, Econ.DEFAULTS.legacyCoins);
  assert(before.skins.includes("ember"));
});

test("online match coins follow the game's rule", () => {
  const res = { mode: "pvp", time: 120, reason: "time", players: [{ id: "a", score: 5000, kills: 10, place: 1 }, { id: "b", score: 3000, kills: 5, place: 2 }] };
  assert.strictEqual(Econ.onlineCoins(res, "a", false), 50 + 40 + 120);
  assert.strictEqual(Econ.onlineCoins(res, "b", true), Math.floor((30 + 20 + 30) * 1.5));
  assert.strictEqual(Econ.onlineCoins({ ...res, time: 10 }, "a", false), 50 + 40);
  assert.strictEqual(Econ.onlineCoins(res, "nobody", false), 0);
  assert(GAME.includes("const bonus = !real ? 0 : res.mode === \"coop\" ? (res.win ? 250 : res.wave * 12) : mine.place === 1 && !draw ? 120 : 30;"));
});

console.log(`\n${passed} passed, ${failed} failed`);
if (failed) process.exit(1);
