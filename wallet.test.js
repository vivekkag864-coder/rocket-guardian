// Tests for the second round of hardening: the server wallet (coins, keys,
// items and upgrades held by the server, offline rewards capped per day),
// owner two-step login, Play Integrity, live score checkpoints, the duel
// pair limit, recovery codes and account-data backups. Unit tests first, then
// attacks on real running servers with a fake Google. Run: node wallet.test.js
"use strict";
const assert = require("assert");
const fs = require("fs");
const os = require("os");
const path = require("path");
const crypto = require("crypto");
const Sec = require("./security-core.js");
const Econ = require("./economy-core.js");
const S = require("./server-security.js");
const { createWallets } = require("./server-wallet.js");
const nacl = require("./vendor/nacl.min.js");
const H = require("./test-helpers.js");

const { test, counts } = H.makeTest();
const { sleep, connect } = H;
const DAY = 86400000;
const naclVerify = (m, s, pk) => nacl.sign.detached.verify(m, s, Sec.b64urlDecode(pk));
let eventSeq = 0;
const ev = (e) => ({ id: `ev-${(eventSeq += 1)}-${crypto.randomBytes(4).toString("hex")}`, at: Date.now(), ...e });

function walletKit(env = {}, pass = false) {
  const key = S.loadSigningKey({ ENTITLEMENT_PRIVATE_KEY: Sec.b64urlEncode(crypto.randomBytes(32)) });
  const logs = [];
  const W = createWallets({ env: { LEGACY_IMPORT_UNTIL: "open", ...env }, sign: (p) => S.signPayload(key, p), passActive: () => pass, touch: () => {}, log: (l) => logs.push(l) });
  const account = { id: "a_walletwalletwalletwa" };
  return { W, key, account, logs, read: () => Sec.verifyWallet(W.token(account), key.publicKey, naclVerify) };
}

async function unit() {
  await test("royale: a retried spin (same spin id) returns the same prizes and is never charged twice; history is kept", () => {
    const { W, account } = walletKit();
    const w = W.walletOf(account);
    w.dia = 1000;
    const a = W.royale(account, 1, () => 0.5, Date.now(), "spin_abcdefgh1234");
    assert.ok(a.ok && !a.replay);
    const dia = w.dia;
    const spins = w.royale.spins;
    const b = W.royale(account, 1, () => 0.01, Date.now(), "spin_abcdefgh1234");
    assert.ok(b.ok && b.replay, "seen before");
    assert.strictEqual(w.dia, dia, "not charged again");
    assert.strictEqual(w.royale.spins, spins, "no extra spin counted");
    assert.deepStrictEqual(b.results, a.results, "the same prizes come back");
    const c = W.royale(account, 1, () => 0.5, Date.now(), "spin_other_00000001");
    assert.ok(c.ok && !c.replay && w.dia === dia - Econ.ROYALE.spinCost, "a new spin id is a new spin");
    const bad = W.royale(account, 1, () => 0.5, Date.now(), "x");
    assert.ok(bad.ok && !bad.replay, "a malformed id is ignored (charged as a normal spin)");
    assert.ok(Array.isArray(c.hist) && c.hist.length === 2 && c.hist[1].won.length === 1, "history from the server");
    for (let i = 0; i < 50; i += 1) { w.dia += 60; W.royale(account, 1, () => 0.5, Date.now(), `spin_many_${String(i).padStart(8, "0")}`); }
    assert.ok(w.royale.hist.length <= 40 && w.royale.recent.length <= 6, "history and recent ids stay small");
  });
  await test("royale: the Legendary Rocket Collection is on the wheel, rarer than other exclusives and more common than Mythic", () => {
    const odds = Econ.royaleOdds({});
    const rk = odds.filter((p) => Econ.ROCKET_COLLECTION.includes(p.id));
    assert.strictEqual(rk.length, 10);
    const epic = odds.filter((p) => Econ.royaleRarity(p) === "epic");
    const myth = odds.filter((p) => Econ.royaleRarity(p) === "mythic");
    assert.ok(rk.every((r) => epic.every((e) => r.pct < e.pct) && myth.every((m) => r.pct > m.pct)));
    assert.ok(rk.every((r) => Econ.royaleRarity(r) === "legendary"));
    for (const id of Econ.ROCKET_COLLECTION) assert.ok(Econ.exchangePrice("skin", id) > 0, `${id} can be traded for tokens`);
    assert.ok(!Econ.royaleOdds({ skins: ["rkplasma"] }).some((p) => p.id === "rkplasma"), "an owned rocket leaves the wheel (no duplicates)");
  });
  await test("wallet: rewards count up to the daily allowance; resends never count twice", () => {
    const { W, account, read } = walletKit();
    const now = Date.now();
    const a = ev({ k: "earn", src: "run", n: 30000 });
    const b = ev({ k: "earn", src: "mission", n: 20000 });
    let r = W.sync(account, [a, b], null, now);
    assert.deepStrictEqual(r.done, [a.id, b.id]);
    assert.strictEqual(W.walletOf(account).coins, 50000);
    r = W.sync(account, [a, b], null, now + 1000); // the reply was lost: sent again
    assert.strictEqual(W.walletOf(account).coins, 50000, "no double count");
    assert.deepStrictEqual(r.done, [a.id, b.id], "the game may forget them");
    // a new account starts with one day's allowance (100,000): the rest is capped
    const more = [];
    for (let i = 0; i < 5; i += 1) more.push(ev({ k: "earn", src: "run", n: 40000 }));
    r = W.sync(account, more, null, now + 2000);
    const coins = W.walletOf(account).coins;
    assert.ok(coins >= 100000 && coins <= 100003, `about one day's worth (it refills by the second): ${coins}`);
    assert.ok(r.capped >= 149000 && r.capped <= 150000, `capped ${r.capped}`);
    const p = read();
    assert.ok(p && p.kind === "wal" && p.coins === coins && p.acc === account.id);
  });

  await test("wallet: the allowance refills with the server's clock and banks up to 3 days", () => {
    const { W, account } = walletKit();
    const now = Date.now();
    W.sync(account, [ev({ k: "earn", src: "run", n: 40000 }), ev({ k: "earn", src: "run", n: 40000 }), ev({ k: "earn", src: "run", n: 40000 })], null, now);
    assert.strictEqual(W.walletOf(account).coins, 100000);
    // a week offline: only 3 days bank up
    const many = [];
    for (let i = 0; i < 20; i += 1) many.push(ev({ k: "earn", src: "run", n: 40000 }));
    W.sync(account, many, null, now + 7 * DAY);
    assert.strictEqual(W.walletOf(account).coins, 100000 + 300000);
    // the device clock means nothing: an event "from next year" is still capped
    const lie = ev({ k: "earn", src: "run", n: 40000, at: now + 400 * DAY });
    const r = W.sync(account, [lie], null, now + 7 * DAY + 1000);
    assert.ok(r.capped >= 39990, `capped ${r.capped}`);
    assert.ok(W.walletOf(account).coins <= 400000 + 20);
  });

  await test("wallet: Star Pass earns a 50% higher daily allowance", () => {
    const { W, account } = walletKit({}, true);
    const list = [];
    for (let i = 0; i < 6; i += 1) list.push(ev({ k: "earn", src: "run", n: 40000 }));
    W.sync(account, list, null, Date.now());
    assert.strictEqual(W.walletOf(account).coins, 150000);
  });

  await test("wallet: bad events are refused; edited sources and huge amounts don't help", () => {
    const { W, account } = walletKit();
    const r = W.sync(account, [ev({ k: "earn", src: "admin", n: 999999 }), ev({ k: "earn", src: "run", n: 9e12 }), ev({ k: "grant", item: "skin:architect" }), { id: "x", k: "earn", src: "run", n: 5 }, null, "junk"], null, Date.now());
    assert.strictEqual(W.walletOf(account).coins, Econ.EARN.run, "one run's worth at most");
    assert.strictEqual(r.refused, 3, "unknown source, unknown kind, bad id");
  });

  await test("wallet: the Star Pass chest pays once a day and only with the pass", () => {
    const nopass = walletKit();
    nopass.W.sync(nopass.account, [ev({ k: "earn", src: "chest", n: 500 })], null, Date.now());
    assert.strictEqual(nopass.W.walletOf(nopass.account).coins, 0);
    const k = walletKit({}, true);
    const now = Date.now();
    k.W.sync(k.account, [ev({ k: "earn", src: "chest", n: 500 }), ev({ k: "earn", src: "chest", n: 500 })], null, now);
    assert.strictEqual(k.W.walletOf(k.account).coins, 500);
    k.W.sync(k.account, [ev({ k: "earn", src: "chest", n: 500 })], null, now + DAY);
    assert.strictEqual(k.W.walletOf(k.account).coins, 1000);
  });

  await test("wallet: crate and challenge items are limited; pass and owner items never come from events", () => {
    const { W, account } = walletKit();
    const now = Date.now();
    const crates = ["ember", "toxic", "royal", "ghost", "solar"].map((item) => ev({ k: "item", kind: "skin", item, src: "crate" }));
    W.sync(account, crates, null, now);
    assert.strictEqual(W.walletOf(account).skins.length, 3, "3 crates a day");
    W.sync(account, [ev({ k: "item", kind: "skin", item: "mechaphoenix", src: "challenge", ch: "ghostrun" }), ev({ k: "item", kind: "skin", item: "mechaphoenix", src: "challenge", ch: "ghostrun" })], null, now);
    assert.ok(W.walletOf(account).skins.includes("mechaphoenix"));
    W.walletOf(account).skins = W.walletOf(account).skins.filter((s) => s !== "mechaphoenix");
    W.sync(account, [ev({ k: "item", kind: "skin", item: "mechaphoenix", src: "challenge", ch: "ghostrun" })], null, now);
    assert.ok(!W.walletOf(account).skins.includes("mechaphoenix"), "each challenge item once");
    W.sync(account, [ev({ k: "item", kind: "skin", item: "seraph", src: "crate" }), ev({ k: "item", kind: "skin", item: "architect", src: "challenge", ch: "bossrush" }), ev({ k: "item", kind: "weapon", item: "rail", src: "crate" })], null, now + 3 * DAY);
    const w = W.walletOf(account);
    assert.ok(!w.skins.includes("seraph") && !w.skins.includes("architect") && !w.weapons.includes("rail"));
  });

  await test("wallet: keys from play are limited, spends only ever take", () => {
    const { W, account } = walletKit();
    const now = Date.now();
    // spins, level-ups and rewarded ads share one daily key allowance
    W.sync(account, [1, 2, 3, 4, 5, 6, 7, 8, 9].map((i) => ev({ k: "key", src: i % 2 ? "spin" : "ad", n: 1 })), null, now);
    assert.strictEqual(W.walletOf(account).keys, Econ.DEFAULTS.keysPerDay);
    W.sync(account, [ev({ k: "key", src: "shop", n: 3 })], null, now);
    assert.strictEqual(W.walletOf(account).keys, Econ.DEFAULTS.keysPerDay, "unknown sources give nothing");
    W.sync(account, [ev({ k: "spend", coins: 0, keys: 9 }), ev({ k: "spend", coins: 1e6, keys: 0 })], null, now);
    assert.strictEqual(W.walletOf(account).keys, 0);
    assert.strictEqual(W.walletOf(account).coins, 0, "never below zero");
  });

  await test("wallet: the old save is imported once, capped, and not after the import window", () => {
    const { W, account } = walletKit();
    const r = W.sync(account, [], { coins: 9e9, keys: 99, skins: ["ember", "seraph", "architect"], weapons: ["plasma"], ships: ["tank"], wlv: { plasma: 5 } }, Date.now());
    const w = W.walletOf(account);
    assert.strictEqual(w.coins, Econ.DEFAULTS.legacyCoins);
    assert.deepStrictEqual([w.skins, w.weapons, w.ships, w.wlv, w.imp], [["ember"], ["plasma"], ["tank"], { plasma: 5 }, true]);
    assert.ok(r.imported && r.imported.items === 3);
    W.sync(account, [], { coins: 9e9, skins: ["phoenix"] }, Date.now());
    assert.strictEqual(W.walletOf(account).coins, Econ.DEFAULTS.legacyCoins, "only once");
    const closed = walletKit({ LEGACY_IMPORT_UNTIL: "2020-01-01" });
    closed.W.sync(closed.account, [], { coins: 5000, skins: ["ember"] }, Date.now());
    assert.deepStrictEqual([closed.W.walletOf(closed.account).coins, closed.W.walletOf(closed.account).skins, closed.W.walletOf(closed.account).imp], [0, [], true]);
  });

  await test("wallet: with no setting the old-save import is closed (a made-up save can't fill a new account)", () => {
    const logs = [];
    const key = S.loadSigningKey({ ENTITLEMENT_PRIVATE_KEY: Sec.b64urlEncode(crypto.randomBytes(32)) });
    const W = createWallets({ env: {}, sign: (p) => S.signPayload(key, p), passActive: () => false, touch: () => {}, log: (l) => logs.push(l) });
    const account = { id: "a_freshfreshfreshfresh" };
    W.sync(account, [], { coins: 9e9, keys: 99, skins: ["ember", "toxic"], ships: ["striker"], upg: { shield: 99 } }, Date.now());
    const w = W.walletOf(account);
    assert.deepStrictEqual([w.coins, w.keys, w.skins.length, w.ships.length, Object.keys(w.upg).length, w.imp], [0, 0, 0, 0, 0, true]);
  });

  await test("wallet: the server sets prices; buying needs the coins and the item to be for sale", () => {
    const { W, account } = walletKit();
    W.walletOf(account).coins = 20000;
    assert.ok(!W.buy(account, "skin", "toxic").ok || W.walletOf(account).coins === 20000 - 13500);
    W.walletOf(account).coins = 20000;
    W.walletOf(account).skins = [];
    let r = W.buy(account, "skin", "toxic", {});
    assert.ok(r.ok && r.spent === 13500 && W.walletOf(account).coins === 6500);
    r = W.buy(account, "skin", "toxic", {});
    assert.ok(r.ok && r.already && W.walletOf(account).coins === 6500, "no double charge");
    assert.ok(!W.buy(account, "skin", "phoenix", {}).ok, "not enough coins");
    W.walletOf(account).coins = 9e8;
    for (const [kind, id] of [["skin", "seraph"], ["skin", "architect"], ["skin", "storm"], ["weapon", "singularity"], ["weapon", "cluster-pistol"], ["ship", "balanced"], ["hat", "x"]]) assert.ok(!W.buy(account, kind, id, {}).ok, `${kind}:${id}`);
    assert.ok(!W.buy(account, "skin", "ember", { "skin:ember": "owner" }).ok, "the owner made it owner-only");
    assert.ok(W.buy(account, "weapon", "rail", {}).ok && W.walletOf(account).coins === 9e8 - 500000);
    assert.ok(W.buy(account, "ship", "tank", {}).ok);
  });

  await test("wallet: upgrades need the gun, the coins and room to grow", () => {
    const { W, account } = walletKit();
    const w = W.walletOf(account);
    w.coins = 100000;
    assert.ok(!W.upgrade(account, "weapon", "plasma").ok, "not owned");
    assert.ok(!W.upgrade(account, "weapon", "singularity").ok, "a pass gun without the pass");
    w.weapons.push("plasma");
    const r = W.upgrade(account, "weapon", "plasma");
    assert.ok(r.ok && r.spent === Econ.weaponUpgradeCost("plasma", 0) && w.wlv.plasma === 1);
    w.wlv.plasma = 8;
    assert.ok(!W.upgrade(account, "weapon", "plasma").ok, "max level");
    assert.ok(W.upgrade(account, "weapon", "laser").ok);
    const before = w.coins;
    assert.ok(W.upgrade(account, "rocket", "engine").ok && w.upg.engine === 1 && before - w.coins === Econ.rocketUpgradeCost("engine", 0));
    assert.ok(!W.upgrade(account, "rocket", "warpdrive").ok);
    const pass = walletKit({}, true);
    pass.W.walletOf(pass.account).coins = 5000;
    assert.ok(pass.W.upgrade(pass.account, "weapon", "singularity").ok, "a pass gun with the pass");
  });

  await test("wallet: keys bought at the server's price; online match coins capped", () => {
    const { W, account } = walletKit();
    const w = W.walletOf(account);
    w.coins = 19000;
    assert.ok(W.buyKeys(account, 3).ok && w.keys === 3 && w.coins === 5000);
    assert.ok(W.buyKeys(account, 1).ok && w.coins === 0);
    assert.ok(!W.buyKeys(account, 1).ok && !W.buyKeys(account, 50).ok);
    const now = Date.now();
    assert.strictEqual(W.creditOnline(account, 999999, now), Econ.DEFAULTS.matchCoins);
    let total = Econ.DEFAULTS.matchCoins;
    for (let i = 0; i < 20; i += 1) total += W.creditOnline(account, 5000, now);
    assert.strictEqual(total, Econ.DEFAULTS.onlineDaily, "per-day limit");
  });

  await test("royale: diamonds are credited once per purchase; spins cost diamonds; odds add up; the grand prize comes by the pity spin", () => {
    const { W, account, read } = walletKit();
    assert.ok(!W.royale(account, 1).ok, "no diamonds, no spin");
    assert.ok(!W.royale(account, 5).ok, "only 1 or 10");
    assert.strictEqual(W.creditDiamonds(account, "h1", 600).added, 600);
    assert.ok(W.creditDiamonds(account, "h1", 600).already, "same purchase twice");
    assert.strictEqual(read().dia, 600, "signed wallet holds the diamonds");
    const r = W.royale(account, 10, () => 0.99);
    assert.ok(r.ok && r.spent === Econ.ROYALE.tenCost && r.spent === 600 && r.results.length === 11, "10 + 1 free, like Free Fire");
    // never-lucky random: the grand prize must still arrive on the pity spin
    const w = W.walletOf(account);
    w.dia = 1e5;
    let spins = 10;
    let grandAt = 0;
    while (!grandAt && spins < 200) {
      const s = W.royale(account, 1, () => 0.999999);
      spins += 1;
      if (s.results[0].grand) grandAt = spins;
    }
    assert.ok(grandAt > 0 && grandAt <= Econ.ROYALE.pity, `grand at ${grandAt}`);
    assert.ok(read().skins.includes("royalemperor"));
    const odds = Econ.royaleOdds({ skins: [], weapons: [] });
    assert.ok(Math.abs(odds.reduce((a, p) => a + p.pct, 0) - 100) < 1e-6);
    assert.ok(!Econ.royaleOdds({ skins: ["royalemperor"], weapons: [] }).some((p) => p.grand), "owned prizes leave the pool");
  });

  await test("royale: the Royal Flagship levels up with diamonds only once won, up to level 10", () => {
    const { W, account, read } = walletKit({}, true);
    const w = W.walletOf(account);
    w.dia = 5000;
    w.coins = 1e7;
    assert.ok(!W.shipUp(account, "royalflagship").ok, "not won yet (Star Pass doesn't count)");
    // a spin that lands on the ship really gives it
    const k2 = walletKit();
    k2.W.walletOf(k2.account).dia = 1e5;
    let won = null;
    for (let i = 0; i < 2000 && !won; i += 1) {
      const p = k2.W.royale(k2.account, 1).results[0];
      if (p.kind === "ship") won = p.item;
    }
    assert.ok(won && Econ.ROYALE_SHIPS.includes(won) && k2.read().ships.includes(won), `won ship is kept (${won})`);
    assert.ok(!W.buy(account, "ship", "royalflagship").ok, "not for sale");
    assert.ok(!W.shipUp(account, "sovereign").ok, "only Royale ships");
    w.ships.push("royalflagship");
    let spent = 0;
    for (let i = 0; i < 10; i += 1) {
      const r = W.shipUp(account, "royalflagship");
      assert.ok(r.ok && r.level === i + 1, JSON.stringify(r));
      spent += r.spent;
    }
    assert.strictEqual(spent, 1300);
    assert.ok(!W.shipUp(account, "royalflagship").ok, "top level");
    const t = read();
    assert.strictEqual(t.slv.royalflagship, 10);
    assert.strictEqual(t.dia, 5000 - 1300);
    const poor = walletKit();
    poor.W.walletOf(poor.account).ships.push("royalflagship");
    assert.ok(!poor.W.shipUp(poor.account, "royalflagship").ok, "needs diamonds");
    assert.deepStrictEqual(Econ.cleanWallet({ slv: { royalflagship: 99, sovereign: 3 } }).slv, { royalflagship: 10 });
    assert.ok(!Econ.importLegacy({ ships: ["royalflagship"] }).ships.length, "not from an old save");
    assert.ok(!Econ.royaleOdds({ ships: ["royalflagship"] }).some((p) => p.item === "royalflagship"), "an owned ship leaves the wheel");
    assert.ok(!W.shipUp(account, "royaldreadnought").ok, "the second ship must be won too");
  });

  await test("EVO ship store: diamonds only, charged exactly once, never negative", () => {
    const { W, account, read } = walletKit({}, true);
    const w = W.walletOf(account);
    w.coins = 1e7;
    w.dia = 4000;
    assert.ok(!W.buy(account, "skin", "evo_starvortex").ok, "not for coins");
    assert.ok(!W.buyEvoShip(account, "evo_voidemperor").ok, "5000 > 4000: refused");
    assert.strictEqual(W.walletOf(account).dia, 4000, "nothing taken when short");
    const r = W.buyEvoShip(account, "evo_starvortex");
    assert.ok(r.ok && r.spent === 3500, JSON.stringify(r));
    assert.ok(!W.buyEvoShip(account, "evo_starvortex").ok, "no duplicate purchase");
    assert.ok(!W.buyEvoShip(account, "nova").ok, "only EVO ships");
    w.dia += 3850;
    assert.ok(!W.evoStage(account, "evo_voidemperor").ok, "only owned ships evolve");
    const s2 = W.evoStage(account, "evo_starvortex");
    assert.ok(s2.ok && s2.stage === 2 && s2.spent === 1400, JSON.stringify(s2));
    const s3 = W.evoStage(account, "evo_starvortex");
    assert.ok(s3.ok && s3.stage === 3 && s3.spent === 2450, JSON.stringify(s3));
    assert.ok(!W.evoStage(account, "evo_starvortex").ok, "no form past Ultimate");
    w.dia = 500;
    const t = read();
    assert.ok(t.dia === 500 && t.skins.includes("evo_starvortex") && t.skins.filter((x) => x === "evo_starvortex").length === 1, JSON.stringify(t));
  });

  await test("evo guns: only from the wheel, evolved 1 to 7 with diamonds, never bought", () => {
    const { W, account, read } = walletKit({}, true);
    const w = W.walletOf(account);
    w.coins = 1e7;
    w.dia = 1000;
    assert.ok(!W.evolve(account, "evodragon").ok, "not won yet (Star Pass doesn't count)");
    assert.ok(!W.buy(account, "weapon", "evodragon").ok, "not for coins");
    assert.ok(!W.evolve(account, "crownlance").ok, "only Evo guns");
    w.weapons.push("evodragon");
    let spent = 0;
    for (let lv = 2; lv <= 7; lv += 1) {
      const r = W.evolve(account, "evodragon");
      assert.ok(r.ok && r.level === lv, JSON.stringify(r));
      spent += r.spent;
    }
    assert.strictEqual(spent, 750);
    assert.ok(!W.evolve(account, "evodragon").ok, "max level");
    const t = read();
    assert.ok(t.elv.evodragon === 7 && t.dia === 1000 - spent, JSON.stringify(t));
    const poor = walletKit();
    poor.W.walletOf(poor.account).weapons.push("evostar");
    poor.W.walletOf(poor.account).dia = 39;
    assert.ok(!poor.W.evolve(poor.account, "evostar").ok, "needs diamonds");
    assert.ok(!Econ.ROYALE.prizes.some((p) => p.kind === "shards"), "no shards any more");
    for (const g of Econ.EVO_GUNS) assert.ok(Econ.ROYALE.prizes.some((p) => p.item === g), `${g} on the wheel`);
    assert.deepStrictEqual(Econ.cleanWallet({ elv: { evodragon: 50, laser: 3 } }).elv, { evodragon: 7 });
    assert.ok(!Econ.importLegacy({ weapons: ["evodragon"] }).weapons.length, "not from an old save");
  });

  await test("royale: one free spin per day; Royal Fortune rewards claimed once each, only when reached", () => {
    const { W, account, read } = walletKit();
    const day1 = Date.UTC(2026, 9, 30, 10);
    assert.ok(W.royaleState(account, day1).freeReady);
    const f = W.royale(account, "free", undefined, day1);
    assert.ok(f.ok && f.spent === 0 && f.results.length === 1 && !f.freeReady, JSON.stringify(f));
    assert.ok(!W.royale(account, "free", undefined, day1 + 3600000).ok, "only once a day");
    assert.ok(W.royale(account, "free", undefined, day1 + DAY).ok, "again tomorrow");
    assert.ok(!W.royaleClaim(account, 10).ok, "not reached yet");
    assert.ok(!W.royaleClaim(account, 7).ok, "unknown milestone");
    const w = W.walletOf(account);
    w.dia = 1e5;
    for (let i = 0; i < 10; i += 1) W.royale(account, 10);
    assert.ok(W.royaleState(account).spins >= 100);
    const c0 = w.coins;
    const m10 = W.royaleClaim(account, 10);
    assert.ok(m10.ok && m10.prize.kind === "coins" && w.coins === c0 + 10000);
    assert.ok(!W.royaleClaim(account, 10).ok, "claimed once");
    const d0 = w.dia;
    assert.ok(W.royaleClaim(account, 25).ok && w.dia === d0 + 120);
    const m50 = W.royaleClaim(account, 50);
    assert.ok(m50.ok && m50.prize.item === "royalfortune" && read().skins.includes("royalfortune"));
    const evoBefore = Econ.EVO_GUNS.filter((g) => w.weapons.includes(g)).length;
    const m100 = W.royaleClaim(account, 100);
    if (evoBefore < 3) assert.ok(m100.ok && m100.prize.kind === "weapon" && Econ.EVO_GUNS.includes(m100.prize.item) && read().weapons.includes(m100.prize.item), JSON.stringify(m100));
    else assert.ok(m100.ok && m100.prize.kind === "diamonds" && m100.prize.n === Econ.ROYALE.evoRefund);
    assert.deepStrictEqual(W.royaleState(account).claimed, [10, 25, 50, 100]);
    // all Evo guns owned: the 100-spin reward pays diamonds instead
    const k = walletKit();
    const kw = k.W.walletOf(k.account);
    kw.weapons.push(...Econ.EVO_GUNS);
    kw.royale.spins = 100;
    const r = k.W.royaleClaim(k.account, 100);
    assert.ok(r.ok && r.prize.kind === "diamonds" && kw.dia === Econ.ROYALE.evoRefund);
    assert.ok(!W.buy(account, "skin", "royalfortune").ok && !Econ.importLegacy({ skins: ["royalfortune"] }).skins.length);
  });

  await test("royale: exclusive items are rare drops, most spins give Royale Tokens, and tokens buy the exact item", () => {
    const odds = Econ.royaleOdds({});
    const items = odds.filter((p) => ["skin", "weapon", "ship"].includes(p.kind));
    const anyItem = items.reduce((a, p) => a + p.pct, 0);
    assert.ok(anyItem > 5 && anyItem < 12, `any item ${anyItem.toFixed(2)}% a spin`);
    for (const p of items) assert.ok(p.pct < 0.5, `${p.id} ${p.pct.toFixed(3)}%: one item stays rare`);
    // a simulation: 10,000 spins
    const { W, account, read } = walletKit();
    const w = W.walletOf(account);
    w.dia = 1e7;
    let first = 0;
    let spins = 0;
    while (!first && spins < 2000) {
      spins += 1;
      const r = W.royale(account, 1).results[0];
      if (["skin", "weapon", "ship"].includes(r.kind)) first = spins;
    }
    assert.ok(first > 0, "an item does come eventually");
    const t0 = read().rtok;
    for (let i = 0; i < 100; i += 1) W.royale(account, 10);
    const tokens = read().rtok - t0;
    assert.ok(tokens > 700 && tokens < 1300, `about 1 token a spin: ${tokens} in 1,000`);
    // the exchange: price, ownership, balance
    w.rtok = 50;
    assert.ok(!W.royaleExchange(account, "skin", "royalgalaxy").ok, "not enough tokens");
    w.rtok = 1000;
    const k = W.walletOf(account).skins.includes("royalgalaxy");
    const r = W.royaleExchange(account, "skin", "royalgalaxy");
    if (k) assert.ok(!r.ok, "already owned");
    else assert.ok(r.ok && r.spent === Econ.ROYALE.exchange.skin && read().skins.includes("royalgalaxy") && read().rtok === 1000 - Econ.ROYALE.exchange.skin);
    assert.ok(!W.royaleExchange(account, "skin", "royalfortune").ok, "the milestone skin isn't sold");
    assert.ok(!W.royaleExchange(account, "skin", "ember").ok, "only Royale items");
    assert.ok(!W.royaleExchange(account, "weapon", "singularity").ok, "not Star Pass guns");
    assert.strictEqual(Econ.exchangePrice("weapon", "evodragon"), Econ.ROYALE.exchange.evo);
    assert.strictEqual(Econ.exchangePrice("skin", "royalemperor"), Econ.ROYALE.exchange.grand);
    // tokens can't come from events or an edited save
    const k2 = walletKit();
    k2.W.sync(k2.account, [{ id: "ev-tok-000001", at: Date.now(), k: "earn", src: "tokens", n: 999 }, { id: "ev-tok-000002", at: Date.now(), k: "tokens", n: 999 }]);
    assert.strictEqual(k2.read().rtok || 0, 0);
    assert.strictEqual(Econ.importLegacy({ rtok: 999 }).rtok || 0, 0);
  });

  await test("ads (enforce): free-coins ads count only with AdMob's confirmation for that ad", () => {
    const { W, account, read } = walletKit({ ADS_SSV: "enforce" });
    const now = Date.now();
    const c0 = read().coins;
    const ev = { id: "ev-ad-coins-0001", at: now, k: "earn", src: "ad", n: 1000 };
    const s1 = W.sync(account, [ev], null, now);
    assert.ok(!s1.done.includes(ev.id) && read().coins === c0, "waits for AdMob");
    assert.ok(W.adCredit(account, "coins", "tx-coins-00000001", now));
    const s2 = W.sync(account, [ev], null, now);
    assert.ok(s2.done.includes(ev.id) && read().coins === c0 + 1000);
    const ev2 = { id: "ev-ad-coins-0002", at: now, k: "earn", src: "ad", n: 1000 };
    W.sync(account, [ev2], null, now);
    assert.strictEqual(read().coins, c0 + 1000, "one confirmation, one reward");
  });

  await test("drones: only from the Royale or tokens; levelled with diamonds to 10; never from events, the shop, an old save or the Star Pass", () => {
    const { W, account, read } = walletKit({}, true);
    const w = W.walletOf(account);
    w.dia = 5000;
    w.coins = 1e7;
    // a spin that lands on a drone keeps it (rand picks the slice of dronefalcon)
    const odds = Econ.royaleOdds({});
    let at = 0;
    for (const p of odds) {
      if (p.id === "dronefalcon") break;
      at += p.pct;
    }
    const pickFalcon = () => (at + 0.0001) / 100;
    const r = W.royale(account, 1, pickFalcon);
    assert.ok(r.ok && r.results[0].kind === "drone" && r.results[0].item === "dronefalcon", JSON.stringify(r.results));
    assert.ok(read().drones.includes("dronefalcon"), "signed into the wallet");
    assert.ok(!Econ.royaleOdds({ drones: ["dronefalcon"] }).some((p) => p.item === "dronefalcon"), "an owned drone leaves the wheel");
    // level 1 -> 10 with diamonds
    let spent = 0;
    for (let i = 0; i < 9; i += 1) {
      const u = W.droneUp(account, "dronefalcon");
      assert.ok(u.ok && u.level === i + 2, JSON.stringify(u));
      spent += u.spent;
    }
    assert.strictEqual(spent, Econ.DRONE.costs.reduce((a, b) => a + b, 0));
    assert.ok(!W.droneUp(account, "dronefalcon").ok, "top level");
    assert.strictEqual(read().dlv.dronefalcon, 10);
    assert.ok(!W.droneUp(account, "droneaegis").ok, "must be won first");
    assert.ok(!W.droneUp(account, "laser").ok, "unknown drone");
    // never from coins, events, an old save or the Star Pass
    assert.ok(!W.buy(account, "drone", "droneaegis").ok, "not for coins");
    W.sync(account, [ev({ k: "item", src: "crate", kind: "drone", item: "droneaegis" }), ev({ k: "item", src: "challenge", kind: "drone", item: "droneaegis", ch: "bossrush" })]);
    assert.ok(!w.drones.includes("droneaegis"), "not from events");
    assert.strictEqual(Econ.importLegacy({ drones: ["droneaegis"] }).drones.length, 0, "not from an old save");
    assert.deepStrictEqual(Econ.cleanWallet({ drones: ["droneaegis", "nope"], dlv: { droneaegis: 99, nope: 3 } }).dlv, { droneaegis: 10 });
    // Token Exchange
    w.rtok = 129;
    assert.ok(!W.royaleExchange(account, "drone", "droneaegis").ok, "needs 130 tokens");
    w.rtok = 130;
    assert.ok(W.royaleExchange(account, "drone", "droneaegis").ok);
    assert.ok(!W.royaleExchange(account, "drone", "droneaegis").ok, "only once");
    const poor = walletKit();
    poor.W.walletOf(poor.account).drones.push("dronemedic");
    assert.ok(!poor.W.droneUp(poor.account, "dronemedic").ok, "needs diamonds");
  });

  await test("mythic: the rarest prizes, only from a wheel spin (no Token Exchange, no Star Pass, no events)", () => {
    const { W, account, read } = walletKit({}, true);
    const w = W.walletOf(account);
    const odds = Econ.royaleOdds({});
    const cosmic = odds.filter((p) => p.cosmic);
    assert.strictEqual(cosmic.length, Econ.COSMIC.length);
    assert.ok(cosmic.every((c) => odds.filter((p) => p.mythic).every((m) => c.pct < m.pct)), "Cosmic is rarer than Mythic");
    for (const id of Econ.COSMIC) {
      const kind = Econ.ROYALE_SHIPS.includes(id) ? "ship" : "weapon";
      assert.strictEqual(Econ.exchangePrice(kind, id), null, `no token price for ${id}`);
    }
    assert.ok(!Sec.mayUse("ship", "cosmicthrone", { pass: true, owned: { ship: [] }, grants: [] }), "Star Pass doesn't show the Cosmic ship online");
    const myth = odds.filter((p) => p.mythic);
    assert.strictEqual(myth.length, Econ.MYTHIC.length);
    const others = odds.filter((p) => !p.mythic && !p.cosmic && ["skin", "weapon", "ship", "drone"].includes(p.kind));
    assert.ok(myth.every((m) => others.every((o) => m.pct < o.pct)), "rarer than every other exclusive except Cosmic");
    w.rtok = 1e6;
    for (const id of Econ.MYTHIC) {
      const kind = Econ.ROYALE_SHIPS.includes(id) ? "ship" : "weapon";
      assert.strictEqual(Econ.exchangePrice(kind, id), null);
      assert.ok(!W.royaleExchange(account, kind, id).ok, `no trade for ${id}`);
      assert.ok(!W.buy(account, kind, id).ok, `not for coins: ${id}`);
    }
    assert.strictEqual(w.rtok, 1e6, "no tokens taken");
    for (const id of ["mythicark", "mythicvoid"]) assert.ok(!Sec.mayUse("ship", id, { pass: true, owned: { ship: [] }, grants: [] }), `Star Pass doesn't show ${id} online`);
    // a spin that lands on one keeps it and says so
    let at = 0;
    for (const p of odds) {
      if (p.id === "mythicblades") break;
      at += p.pct;
    }
    w.dia = 60;
    const r = W.royale(account, 1, () => (at + 0.00001) / 100);
    assert.ok(r.ok && r.results[0].item === "mythicblades" && r.results[0].mythic, JSON.stringify(r.results));
    assert.ok(read().weapons.includes("mythicblades"));
  });

  await test("login calendar: one claim a day from the server, a full cycle then again; extra claims refused", () => {
    const { W, account, read } = walletKit();
    const day0 = Date.UTC(2026, 10, 1, 10);
    const DAYS = Econ.LOGIN.length;
    assert.deepStrictEqual(W.loginState(account, day0), { ready: true, next: 0, n: 0 });
    const got = { coins: 0, keys: 0, rtok: 0, dia: 0 };
    for (let d = 0; d < DAYS; d += 1) {
      const r = W.loginClaim(account, day0 + d * DAY);
      assert.ok(r.ok && r.day === d, JSON.stringify(r));
      assert.ok(!W.loginClaim(account, day0 + d * DAY + 3600e3).ok, "one a day");
      for (const k of Object.keys(got)) got[k] += r.reward[k] || 0;
    }
    const sum = (k) => Econ.LOGIN.reduce((a, x) => a + (x[k] || 0), 0);
    assert.deepStrictEqual(got, { coins: sum("coins"), keys: sum("keys"), rtok: sum("rtok"), dia: sum("dia") });
    const t = read();
    assert.strictEqual(t.coins, sum("coins"));
    assert.strictEqual(t.rtok, sum("rtok"));
    assert.strictEqual(t.dia, sum("dia"));
    // a missed day doesn't reset it; after a full cycle it starts again at day 1
    const r8 = W.loginClaim(account, day0 + (DAYS + 2) * DAY);
    assert.ok(r8.ok && r8.day === 0, "day 1 again");
    assert.strictEqual(W.loginState(account, day0 + (DAYS + 2) * DAY).ready, false);
  });

  await test("royale: no ad spins on the Royale Wheel", () => {
    const now = Date.now();
    const { W, account } = walletKit();
    assert.strictEqual(W.royaleState(account, now).adLeft, undefined);
    const r = W.royale(account, "ad", undefined, now);
    assert.ok(!r.ok && !r.results, "refused");
    assert.strictEqual(W.walletOf(account).rtok || 0, 0);
  });

  await test("daily spin: prizes past the day's spins are refused, even from a changed app", () => {
    const now = Date.now();
    const { W, account } = walletKit();
    const coins = [];
    for (let i = 0; i < 40; i += 1) coins.push(ev({ k: "earn", src: "spin", n: 250 }));
    const r = W.sync(account, coins, undefined, now);
    assert.strictEqual(W.walletOf(account).coins, 15 * 250, "15 a day");
    assert.strictEqual(r.refused, 25);
    const k = W.sync(account, [ev({ k: "key", src: "spin", n: 1 })], undefined, now);
    assert.strictEqual(k.refused, 1, "a key from a spin counts too");
    const later = W.sync(account, [ev({ k: "earn", src: "spin", n: 250 })], undefined, now + 24 * 3600 * 1000);
    assert.strictEqual(later.credited, 250, "tomorrow there are new spins");
  });

  await test("royale: prizes never come from events, the shop, an old save or the Star Pass", () => {
    const { W, account } = walletKit({}, true);
    const w = W.walletOf(account);
    w.coins = 1e7;
    for (const [kind, id] of [["skin", "royalemperor"], ["weapon", "crownlance"]]) {
      assert.ok(!W.buy(account, kind, id).ok, `buy ${id}`);
      W.sync(account, [ev({ k: "item", src: "crate", kind, item: id }), ev({ k: "item", src: "challenge", kind, item: id, ch: "x" })]);
    }
    assert.ok(!w.skins.includes("royalemperor") && !w.weapons.includes("crownlance"), "not from events");
    const imp = Econ.importLegacy({ skins: ["royalemperor", "royalknight"], weapons: ["crownlance"] });
    assert.ok(!imp.skins.length && !imp.weapons.length, "not from an old save");
    assert.ok(!Sec.mayUse("skin", "royalemperor", { pass: true, owned: { skin: [] }, grants: [] }), "Star Pass alone doesn't show it online");
    assert.ok(Sec.mayUse("skin", "royalemperor", { pass: false, owned: { skin: ["royalemperor"] }, grants: [] }));
    assert.deepStrictEqual(Econ.diamondProducts("pack_a:100, bad id:5,pack_b:0,pack_c:250"), { pack_a: 100, pack_c: 250 });
  });

  await test("wallet: what others may see follows the wallet once it is imported", () => {
    const { W, account } = walletKit();
    assert.strictEqual(W.owned(account), null, "older game: no wallet yet");
    W.sync(account, [], { skins: ["ember"] }, Date.now());
    const owned = W.owned(account);
    assert.ok(Sec.mayUse("skin", "ember", { owned }));
    assert.ok(!Sec.mayUse("skin", "phoenix", { owned }));
    assert.ok(Sec.mayUse("skin", "phoenix", { owned, pass: true }), "Star Pass opens everything");
    assert.ok(Sec.mayUse("skin", "nova", { owned }));
  });

  await test("wallet: after the server lost its data, the last signed wallet comes back once", () => {
    const key = S.loadSigningKey({ ENTITLEMENT_PRIVATE_KEY: Sec.b64urlEncode(crypto.randomBytes(32)) });
    const nodeVerify = S.verifyWithNode(key.publicKey);
    const live = new Set(["a_stillherestillheresti"]);
    const restored = {};
    const make = () => createWallets({ sign: (p) => S.signPayload(key, p), verify: (t) => Sec.verifyWallet(t, key.publicKey, nodeVerify), accountExists: (id) => live.has(id), restored, passActive: () => false, touch: () => {}, log: () => {} });
    const W = make();
    const lost = { id: "a_lostlostlostlostlost" };
    const w = W.walletOf(lost);
    Object.assign(w, { coins: 123456, keys: 4, skins: ["emperor", "storm"], weapons: ["rail"], ships: ["tank"], wlv: { rail: 6 }, imp: true });
    const oldToken = W.token(lost);
    const fresh = { id: "a_freshfreshfreshfresh" };
    const r = W.sync(fresh, [], { coins: 50 }, Date.now(), oldToken);
    const got = W.walletOf(fresh);
    assert.ok(r.imported && r.imported.restored);
    assert.deepStrictEqual([got.coins, got.keys, got.skins, got.weapons, got.ships, got.wlv.rail, got.imp], [123456, 4, ["emperor", "storm"], ["rail"], ["tank"], 6, true]);
    const second = { id: "a_secondsecondsecondse" };
    W.sync(second, [], {}, Date.now(), oldToken);
    assert.strictEqual(W.walletOf(second).coins, 0, "the same old wallet can't be copied to a second account");
    // a live account's wallet can't be copied
    const liveAcc = { id: "a_stillherestillheresti" };
    Object.assign(W.walletOf(liveAcc), { coins: 9e6, imp: true });
    const copy = { id: "a_copycatcopycatcopyca" };
    W.sync(copy, [], {}, Date.now(), W.token(liveAcc));
    assert.strictEqual(W.walletOf(copy).coins, 0);
    // a wallet signed by another key (a forged one) is refused
    const other = S.loadSigningKey({});
    const forged = S.signPayload(other, { v: 1, kind: "wal", acc: "a_ghostghostghostghost", rev: 1, coins: 9e8, skins: ["emperor"], imp: true, iat: Date.now() });
    const victim = { id: "a_victimvictimvictimvi" };
    W.sync(victim, [], {}, Date.now(), forged);
    assert.strictEqual(W.walletOf(victim).coins, 0);
  });

  await test("signed tokens can't be swapped: a wallet is not an entitlement and back", () => {
    const { W, key, account } = walletKit();
    const wal = W.token(account);
    assert.strictEqual(Sec.verifyEntitlement(wal, key.publicKey, naclVerify), null);
    const ent = S.signPayload(key, { v: 1, acc: account.id, role: "owner", pass: Date.now() + DAY, grants: [], iat: Date.now(), exp: Date.now() + DAY });
    assert.strictEqual(Sec.verifyWallet(ent, key.publicKey, naclVerify), null);
    const [body, sig] = wal.split(".");
    const p = JSON.parse(Buffer.from(Sec.b64urlDecode(body)).toString());
    p.coins = 9e8;
    assert.strictEqual(Sec.verifyWallet(`${Sec.tokenBody(p)}.${sig}`, key.publicKey, naclVerify), null, "edited coins");
    assert.ok(Sec.verifyWallet(wal, key.publicKey, naclVerify));
  });

  await test("owner two-step codes: RFC 6238 test values, one use each, clock drift of one step", () => {
    const secret = S.base32Decode("GEZDGNBVGY3TQOJQGEZDGNBVGY3TQOJQ"); // "12345678901234567890"
    assert.strictEqual(secret.toString(), "12345678901234567890");
    assert.strictEqual(S.totpCode(secret, Math.floor(59 / 30)), "287082");
    assert.strictEqual(S.totpCode(secret, Math.floor(1111111109 / 30)), "081804");
    assert.strictEqual(S.totpCode(secret, Math.floor(1234567890 / 30)), "005924");
    assert.strictEqual(S.totpCode(secret, Math.floor(2000000000 / 30)), "279037");
    const now = 1234567890 * 1000;
    const step = S.checkTotp(secret, "005924", now);
    assert.strictEqual(step, Math.floor(1234567890 / 30));
    assert.strictEqual(S.checkTotp(secret, "005924", now, step), -1, "used already");
    assert.strictEqual(S.checkTotp(secret, "005924", now + 30000), step, "one step late is fine");
    assert.strictEqual(S.checkTotp(secret, "005924", now + 95000), -1, "three steps late is not");
    for (const bad of ["", "12345", "abcdef", "0059245", null]) assert.strictEqual(S.checkTotp(secret, bad, now), -1);
  });

  await test("owner login with a two-step code: password and code both needed", () => {
    const secretText = "JBSWY3DPEHPK3PXPJBSWY3DPEHPK3PXP";
    const sec = S.createSecurity({ OWNER_ACCOUNT_IDS: "a_ownerownerownerowner", OWNER_PASSWORD_HASH: S.hashPassword("pw-123456"), OWNER_TOTP_SECRET: secretText }, { dataDir: fs.mkdtempSync(path.join(os.tmpdir(), "sd-totp-")) });
    const owner = { id: "a_ownerownerownerowner" };
    const code = S.totpCode(S.base32Decode(secretText), Math.floor(Date.now() / 30000));
    assert.ok(!sec.ownerLogin(owner, "pw-123456", "").ok, "no code");
    assert.ok(!sec.ownerLogin(owner, "wrong", code).ok, "wrong password");
    assert.ok(sec.ownerLogin(owner, "pw-123456", code).ok);
    assert.ok(!sec.ownerLogin(owner, "pw-123456", code).ok, "a code works once");
    assert.ok(sec.isOwner(owner));
    const broken = S.createSecurity({ OWNER_ACCOUNT_IDS: "a_ownerownerownerowner", OWNER_TOTP_SECRET: "x" }, { dataDir: fs.mkdtempSync(path.join(os.tmpdir(), "sd-totp-")) });
    assert.ok(!broken.isOwner(owner) && !broken.ownerLogin(owner, "", "123456").ok, "a broken secret fails closed");
  });

  await test("Play Integrity verdicts: only our app from Play, on a real device, for this nonce, now", () => {
    const opts = { packageName: "com.test.game", nonce: "nonce-123", now: Date.now(), certs: ["cert-abc"] };
    assert.ok(S.judgeIntegrity(H.goodVerdict("nonce-123"), opts).ok);
    const bad = [
      H.goodVerdict("another-nonce"),
      H.goodVerdict("nonce-123", { appIntegrity: { appRecognitionVerdict: "UNRECOGNIZED_VERSION", packageName: "com.test.game" } }),
      H.goodVerdict("nonce-123", { deviceIntegrity: { deviceRecognitionVerdict: [] } }),
      H.goodVerdict("nonce-123", { requestDetails: { requestPackageName: "com.evil.clone", nonce: "nonce-123", timestampMillis: String(Date.now()) } }),
      H.goodVerdict("nonce-123", { requestDetails: { requestPackageName: "com.test.game", nonce: "nonce-123", timestampMillis: String(Date.now() - 3600000) } }),
      H.goodVerdict("nonce-123", { appIntegrity: { appRecognitionVerdict: "PLAY_RECOGNIZED", packageName: "com.test.game", certificateSha256Digest: ["someone-elses-key"] } }),
      null
    ];
    for (const v of bad) assert.ok(!S.judgeIntegrity(v, opts).ok, JSON.stringify(v && S.judgeIntegrity(v, opts)));
    assert.ok(!S.judgeIntegrity(H.goodVerdict("nonce-123", { accountDetails: { appLicensingVerdict: "UNLICENSED" } }), { ...opts, licensed: true }).ok);
    assert.ok(S.judgeIntegrity(H.goodVerdict("nonce-123", { deviceIntegrity: { deviceRecognitionVerdict: ["MEETS_BASIC_INTEGRITY"] } }), { ...opts, device: "basic" }).ok);
  });

  await test("live checkpoints: a score has to grow in real time", () => {
    assert.ok(Sec.checkBeats([], { score: 20000, wave: 2 }, 5).ok);
    // the game reports about every 1.5 s (the server keeps one every 2.5 s): a dense honest run passes
    const dense = [];
    for (let i = 1; i <= 9; i += 1) dense.push({ t: 10 * i, s: 25000 * i, w: 1 + Math.floor((10 * i) / 12) });
    assert.ok(Sec.checkBeats(dense, { score: 250000, wave: 9 }, 100).ok);
    // a 30 s silence only earns BEAT_WINDOW (10 s) of points
    assert.ok(!Sec.checkBeats([{ t: 30, s: 40000, w: 3 }, { t: 60, s: 100000, w: 5 }, { t: 90, s: 180000, w: 7 }], { score: 230000, wave: 8 }, 100).ok, "gaps are capped");
    assert.ok(!Sec.checkBeats([{ t: 3, s: 100, w: 1 }], { score: 40000, wave: 1 }, 6).ok, "jumped after the last checkpoint");
    assert.ok(!Sec.checkBeats([], { score: 1000000, wave: 2 }, 900).ok, "a long run with no checkpoints earns 60 s of allowance");
    assert.ok(!Sec.checkBeats([{ t: 10, s: 0, w: 30 }], { score: 100, wave: 30 }, 400).ok, "wave too high at a checkpoint");
    // (kept under HIGH_SCORE: past it, a score also needs MIN_HIGH_BEATS live checkpoints)
    assert.ok(Sec.checkBeats([{ t: 10, s: 30000, w: 2 }, { t: 12, s: 1, w: 2 }], { score: 32000, wave: 2 }, 14).ok, "a lower checkpoint doesn't reset the count");
  });

  await test("trusted time: turning the clock back doesn't move the game back", () => {
    const real = Date.parse("2026-10-20T10:00:00Z");
    assert.strictEqual(Sec.trustedNow(real - 5 * DAY, real, 0), real);
    assert.strictEqual(Sec.trustedNow(real - 5 * DAY, 0, real), real, "the server's signed time is a floor");
    assert.strictEqual(Sec.trustedNow(real + 1000, real, real), real + 1000);
    assert.ok(Sec.clockRolledBack(real - DAY, real) && !Sec.clockRolledBack(real - 1000, real));
    const ent = { v: 1, acc: "a_aaaaaaaaaaaaaaaaaaaa", role: "player", pass: real + 3600000, grants: [], iat: real, exp: real + 2 * DAY };
    const key = S.loadSigningKey({ ENTITLEMENT_PRIVATE_KEY: Sec.b64urlEncode(crypto.randomBytes(32)) });
    const tok = S.signPayload(key, ent);
    const later = real + 3 * DAY; // the pass ran out; the clock is set back 3 days
    const e = Sec.verifyEntitlement(tok, key.publicKey, naclVerify, Sec.trustedNow(later - 3 * DAY, later, real));
    assert.strictEqual(e, null, "expired entitlement stays expired");
  });

  await test("account data: backups are made, and a damaged file is set aside and the backup loaded", () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), "sd-store-"));
    const store = S.createStore(dir, { backupKeep: 3 });
    store.state.accounts.set("a_backupbackupbackupbb", { id: "a_backupbackupbackupbb", tokenHash: "h".repeat(64), wallet: { coins: 777 } });
    store.touch();
    store.save();
    const names = fs.readdirSync(path.join(dir, "backups"));
    assert.strictEqual(names.length, 1);
    for (let i = 0; i < 5; i += 1) store.backup();
    assert.ok(fs.readdirSync(path.join(dir, "backups")).length <= 3, "old backups are removed");
    fs.writeFileSync(path.join(dir, "accounts.json"), "{ half a fi");
    const again = S.createStore(dir, {});
    assert.strictEqual(again.state.accounts.get("a_backupbackupbackupbb").wallet.coins, 777, "loaded from the backup");
    assert.ok(again.restoredFrom);
    assert.ok(fs.readdirSync(dir).some((n) => n.startsWith("accounts.json.damaged-")), "the damaged file was kept");
  });
}

// ---------------------------------------------------------------------------
// Real servers
// ---------------------------------------------------------------------------
async function integration() {
  const { privateKey: saPriv, publicKey: saPub } = crypto.generateKeyPairSync("rsa", { modulusLength: 2048 });
  const google = H.fakeGoogle(saPub);
  await new Promise((r) => google.srv.listen(0, "127.0.0.1", r));
  const gport = google.srv.address().port;
  const seed = Sec.b64urlEncode(crypto.randomBytes(32));
  const key = S.loadSigningKey({ ENTITLEMENT_PRIVATE_KEY: seed });
  const verifyWal = (t) => Sec.verifyWallet(t, key.publicKey, naclVerify);
  const ownerToken = crypto.randomBytes(32).toString("base64url");
  const ownerId = "a_ownerownerownerowner";
  const totpSecret = "JBSWY3DPEHPK3PXPJBSWY3DPEHPK3PXP";
  const base = (dir) => {
    fs.writeFileSync(path.join(dir, "accounts.json"), JSON.stringify({ salt: "s", policy: {}, purchases: {}, accounts: [{ id: ownerId, tokenHash: crypto.createHash("sha256").update(ownerToken).digest("hex"), created: 1, seen: 1, rating: 1000, games: 0, wins: 0, grants: [], banned: false, pass: null }] }));
    return {
      DATA_DIR: dir,
      ENTITLEMENT_PRIVATE_KEY: seed,
      LEGACY_IMPORT_UNTIL: "open",
      OWNER_ACCOUNT_IDS: ownerId,
      OWNER_PASSWORD_HASH: S.hashPassword("owner-pass-777"),
      OWNER_TOTP_SECRET: totpSecret,
      PLAY_PACKAGE_NAME: "com.test.game",
      PLAY_SERVICE_ACCOUNT_JSON: JSON.stringify({ client_email: "sa@test.iam.gserviceaccount.com", private_key: saPriv.export({ format: "pem", type: "pkcs8" }) }),
      PLAY_API_BASE: `http://127.0.0.1:${gport}`,
      PLAY_TOKEN_URL: `http://127.0.0.1:${gport}/token`,
      INTEGRITY_API_BASE: `http://127.0.0.1:${gport}`,
      PAIR_GAMES_PER_DAY: "1",
      DIAMOND_PRODUCTS: "test_dia_600:600",
      COIN_PRODUCTS: "test_coins_10k:10000,test_dia_600:5"
    };
  };
  const port = 9100 + Math.floor(Math.random() * 40);
  const server = await H.startServer(base(fs.mkdtempSync(path.join(os.tmpdir(), "sd-wal-"))), port);
  const hello = (c, extra = {}) => c.call("hello", { profile: { name: "Tester", skin: "nova" }, ...extra });
  let aliceAuth;
  let bobAuth;
  let aliceLastWallet = "";
  try {
    await test("server: a new player gets a signed wallet; the old save is imported once, capped", async () => {
      const c = await connect(port);
      const r = await hello(c, { newAccount: true, profile: { name: "Alice", skin: "ember" } });
      aliceAuth = { id: r.account.id, token: r.account.token };
      assert.ok(r.features.includes("wallet") && r.features.includes("recovery"));
      const w0 = verifyWal(r.wal);
      assert.ok(w0 && w0.acc === aliceAuth.id && w0.coins === 0 && !w0.imp);
      const s = await c.call("wallet:sync", { legacy: { coins: 9e9, skins: ["ember", "seraph"], weapons: ["plasma"] }, events: [ev({ k: "earn", src: "run", n: 1200 })] });
      const w = verifyWal(s.wal);
      assert.ok(s.ok && w.imp && w.coins === Econ.DEFAULTS.legacyCoins + 1200, JSON.stringify(w));
      assert.deepStrictEqual(w.skins, ["ember"], "no Star Pass skin from an edited save");
      const again = await c.call("wallet:sync", { legacy: { coins: 9e9 }, events: [] });
      assert.strictEqual(verifyWal(again.wal).coins, w.coins, "imported once");
      c.close();
    });

    await test("server: buying uses the server's price and the server's coins", async () => {
      const c = await connect(port);
      await hello(c, { auth: aliceAuth });
      const before = verifyWal((await c.call("wallet:sync", {})).wal).coins;
      const r = await c.call("wallet:buy", { kind: "skin", id: "toxic", price: 1, coins: 9e9 });
      const w = verifyWal(r.wal);
      assert.ok(r.ok && w.coins === before - 13500 && w.skins.includes("toxic"), JSON.stringify(r));
      const no = await c.call("wallet:buy", { kind: "skin", id: "emperor" });
      assert.ok(!no.ok && /more coins/.test(no.error), "not enough coins");
      for (const [kind, id] of [["skin", "seraph"], ["skin", "architect"], ["weapon", "cluster-pistol"]]) assert.ok(!(await c.call("wallet:buy", { kind, id })).ok, id);
      const up = await c.call("wallet:upgrade", { kind: "weapon", id: "plasma" });
      assert.ok(up.ok && verifyWal(up.wal).wlv.plasma === 1);
      const keys = await c.call("wallet:keys", { count: 3 });
      assert.ok(keys.ok && verifyWal(keys.wal).keys === 3);
      c.close();
    });

    await test("server: others see only skins the wallet holds", async () => {
      const a = await connect(port);
      await hello(a, { auth: aliceAuth, profile: { name: "Alice", skin: "phoenix" } });
      const host = await connect(port);
      const rh = await hello(host, { newAccount: true, profile: { name: "Host" } });
      const room = await host.call("create", { mode: "coop", isPublic: false });
      const j = await a.call("join", { code: room.room.code });
      const meNot = j.room.players.find((p) => p.name === "Alice");
      assert.strictEqual(meNot.skin, "nova", "phoenix isn't in her wallet");
      a.send("profile", { name: "Alice", skin: "toxic" });
      await sleep(300);
      let info = null;
      for (let i = 0; i < 10 && !(info && info.players.find((p) => p.name === "Alice")?.skin === "toxic"); i += 1) info = (await host.next("room", 300)) || info;
      assert.strictEqual(info && info.players.find((p) => p.name === "Alice").skin, "toxic", "a bought skin shows");
      a.close();
      host.close();
      assert.ok(rh.ok);
    });

    await test("server: offline rewards past the daily limit are capped and reported", async () => {
      const c = await connect(port);
      await hello(c, { auth: aliceAuth });
      const list = [];
      for (let i = 0; i < 10; i += 1) list.push(ev({ k: "earn", src: "run", n: 40000 }));
      const r = await c.call("wallet:sync", { events: list });
      assert.ok(r.ok && r.capped > 0 && r.done.length === 10, JSON.stringify({ capped: r.capped, done: r.done.length }));
      c.close();
    });

    await test("server: a duel pays coins into the wallet; the same pair is rated and paid once a day", async () => {
      const bob = await connect(port);
      const rb = await hello(bob, { newAccount: true, profile: { name: "Bob" } });
      bobAuth = { id: rb.account.id, token: rb.account.token };
      const duel = async () => {
        const a = await connect(port);
        const b = await connect(port);
        await hello(a, { auth: aliceAuth, profile: { name: "Alice" } });
        await hello(b, { auth: bobAuth, profile: { name: "Bob" } });
        await a.call("queue", {});
        await b.call("queue", {});
        const m = await a.next("matched");
        assert.ok(m, "matched");
        await sleep(300);
        b.send("leave");
        let room = null;
        for (let i = 0; i < 40 && !(room && room.status === "ended"); i += 1) room = (await a.next("room", 200)) || room;
        await sleep(300);
        const wal = await a.next("wal", 1500);
        a.close();
        b.close();
        return { room, me: m.room.players.find((p) => p.name === "Alice").id, wal };
      };
      const one = await duel();
      assert.ok(one.room && one.room.status === "ended");
      assert.ok(one.room.results.ratings[one.me].delta > 0, "rated");
      assert.ok(one.room.results.coins && one.room.results.coins[one.me] >= 10, JSON.stringify(one.room.results.coins));
      assert.ok(one.wal && verifyWal(one.wal.wal), "the new wallet was pushed");
      const two = await duel();
      assert.strictEqual(two.room.results.ratings[two.me].delta, 0, "second duel today: not rated");
      assert.ok(!two.room.results.coins, "and not paid");
      bob.close();
    });

    await test("server: diamond packs are checked with Google, credited once, tied to the buyer; then spun", async () => {
      const c = await connect(port);
      await hello(c, { auth: aliceAuth });
      const packs = await c.call("diamond:packs", {});
      assert.ok(packs.ok && packs.packs.some((p) => p.id === "test_dia_600" && p.amount === 600), JSON.stringify(packs));
      const tag = S.accountTag(aliceAuth.id);
      google.products.set("test_dia_600/tok-good-0001", { purchaseState: 0, obfuscatedExternalAccountId: tag, quantity: 1 });
      google.products.set("test_dia_600/tok-pend-0001", { purchaseState: 2, obfuscatedExternalAccountId: tag });
      google.products.set("test_dia_600/tok-else-0001", { purchaseState: 0, obfuscatedExternalAccountId: S.accountTag("a_someoneelsesomeone1") });
      const before = verifyWal((await c.call("wallet:sync", {})).wal).dia || 0;
      const r = await c.call("wallet:diamonds", { productId: "test_dia_600", token: "tok-good-0001" });
      assert.ok(r.ok && r.added === 600 && verifyWal(r.wal).dia === before + 600, JSON.stringify(r));
      const again = await c.call("wallet:diamonds", { productId: "test_dia_600", token: "tok-good-0001" });
      assert.ok(again.ok && !again.added && verifyWal(again.wal).dia === before + 600, "credited once");
      await sleep(200);
      assert.ok(google.consumed.includes("tok-good-0001"), "consumed with Google");
      const pend = await c.call("wallet:diamonds", { productId: "test_dia_600", token: "tok-pend-0001" });
      assert.ok(!pend.ok && pend.pending);
      assert.ok(!(await c.call("wallet:diamonds", { productId: "test_dia_600", token: "tok-else-0001" })).ok, "someone else's purchase");
      assert.ok(!(await c.call("wallet:diamonds", { productId: "test_dia_600", token: "tok-fake-0001" })).ok, "unknown to Google");
      assert.ok(!(await c.call("wallet:diamonds", { productId: "free_dia_9999", token: "tok-good-0001" })).ok, "not a pack on sale");
      const b = await connect(port);
      await hello(b, { auth: bobAuth });
      assert.ok(!(await b.call("wallet:diamonds", { productId: "test_dia_600", token: "tok-good-0001" })).ok, "a used token can't move to another account");
      assert.ok(!(await b.call("wallet:royale", { count: 1 })).ok, "Bob has no diamonds");
      b.close();
      // coin packs: listed apart from diamonds, credited once, as coins; an id
      // that is already a diamond pack is not also sold as coins
      assert.deepStrictEqual(packs.coinPacks, [{ id: "test_coins_10k", amount: 10000 }]);
      google.products.set("test_coins_10k/tok-coin-0001", { purchaseState: 0, obfuscatedExternalAccountId: tag, quantity: 1 });
      const c0 = verifyWal((await c.call("wallet:sync", {})).wal);
      const cr = await c.call("wallet:diamonds", { productId: "test_coins_10k", token: "tok-coin-0001", coins: 9e9 });
      const c1 = verifyWal(cr.wal);
      assert.ok(cr.ok && cr.kind === "coins" && cr.added === 10000 && c1.coins === c0.coins + 10000 && c1.dia === c0.dia, JSON.stringify(cr));
      const cr2 = await c.call("wallet:diamonds", { productId: "test_coins_10k", token: "tok-coin-0001" });
      assert.ok(cr2.ok && !cr2.added && verifyWal(cr2.wal).coins === c1.coins, "coins credited once");
      assert.ok(!(await c.call("wallet:diamonds", { productId: "test_coins_10k", token: "tok-good-0001" })).ok, "a diamond token can't be cashed as coins");
      const spin = await c.call("wallet:royale", { count: 10, dia: 99999 });
      const w = verifyWal(spin.wal);
      const won = spin.results.filter((p) => p.kind === "diamonds").reduce((a, p) => a + p.n, 0);
      assert.ok(spin.ok && spin.results.length === 11 && w.dia === before + 600 - Econ.ROYALE.tenCost + won, JSON.stringify(spin));
      assert.ok(google.consumed.includes("tok-coin-0001"), "coin pack consumed");
      for (const p of spin.results) if (p.kind === "skin") assert.ok(w.skins.includes(p.item));
      for (const p of spin.results) if (p.kind === "weapon") assert.ok(w.weapons.includes(p.item));
      c.close();
    });

    await test("server: owner login needs the password and a fresh two-step code", async () => {
      const c = await connect(port);
      const r = await hello(c, { auth: { id: ownerId, token: ownerToken } });
      assert.ok(r.account.ownerLogin && r.account.ownerCode && r.account.ownerPassword);
      assert.ok(!(await c.call("owner:login", { password: "owner-pass-777" })).ok, "no code");
      assert.ok(!(await c.call("owner:status")).ok);
      const code = S.totpCode(S.base32Decode(totpSecret), Math.floor(Date.now() / 30000));
      const ok = await c.call("owner:login", { password: "owner-pass-777", code });
      assert.ok(ok.ok, JSON.stringify(ok));
      assert.ok((await c.call("owner:status")).ok);
      // the owner can look at and fix a player's wallet (support)
      const w = await c.call("owner:wallet", { account: aliceAuth.id });
      assert.ok(w.ok && w.wallet.skins.includes("toxic"));
      const adj = await c.call("owner:wallet-adjust", { account: aliceAuth.id, item: "skin:glass", on: true, coins: 5 });
      assert.ok(adj.ok && adj.wallet.skins.includes("glass"));
      const c2 = await connect(port);
      await hello(c2, { auth: { id: ownerId, token: ownerToken } });
      assert.ok(!(await c2.call("owner:login", { password: "owner-pass-777", code })).ok, "the same code can't be used twice");
      c.close();
      c2.close();
    });

    await test("server: a player can't use wallet or owner requests to give themselves anything", async () => {
      const c = await connect(port);
      await hello(c, { auth: bobAuth });
      for (const [t, d] of [["owner:wallet-adjust", { account: bobAuth.id, coins: 1e8 }], ["owner:wallet", { account: aliceAuth.id }], ["wallet:sync", { events: [{ id: "abcdefghij", k: "grant", item: "skin:architect" }] }]]) {
        const r = await c.call(t, d);
        if (t.startsWith("owner:")) assert.ok(!r.ok, t);
      }
      const w = verifyWal((await c.call("wallet:sync", {})).wal);
      assert.ok(w.coins < 1e6 && !w.skins.includes("architect"));
      c.close();
    });

    await test("server: a recovery code brings the account back; a new code signs the old one out", async () => {
      const phone2 = await connect(port);
      const r = await hello(phone2, { auth: aliceAuth });
      assert.strictEqual(r.account.id, aliceAuth.id);
      assert.ok(verifyWal(r.wal).skins.includes("toxic"), "items are back on the new phone");
      const phone1 = await connect(port);
      await hello(phone1, { auth: aliceAuth });
      const rot = await phone2.call("account:rotate");
      assert.ok(rot.ok && rot.token && rot.id === aliceAuth.id);
      await sleep(300);
      assert.ok(phone1.closed, "the other phone was signed out");
      const old = await connect(port);
      const ro = await hello(old, { auth: aliceAuth });
      assert.strictEqual(ro.authError, "unknown", "the old code no longer works");
      const fresh = await connect(port);
      const rf = await hello(fresh, { auth: { id: aliceAuth.id, token: rot.token } });
      assert.strictEqual(rf.account.id, aliceAuth.id);
      aliceLastWallet = rf.wal;
      aliceAuth = { id: aliceAuth.id, token: rot.token };
      for (const c of [phone2, old, fresh]) c.close();
    });

    await test("server: live checkpoints catch a score invented after the last one", async () => {
      const c = await connect(port);
      await hello(c, { auth: bobAuth });
      const honest = await c.call("run:start");
      await sleep(2700);
      c.send("live", { ticket: honest.ticket, score: 4000, wave: 1 });
      await sleep(2700);
      c.send("live", { ticket: honest.ticket, score: 9000, wave: 1 });
      await sleep(300);
      const ok = await c.call("score", { ticket: honest.ticket, score: 12000, wave: 1, name: "Bob" });
      assert.ok(ok.ok, JSON.stringify(ok));
      await sleep(4100);
      const t = await c.call("run:start");
      await sleep(2700);
      c.send("live", { ticket: t.ticket, score: 100, wave: 1 });
      await sleep(3400);
      // under the run-length cap (about 6 s of play), but far more than 3 s after the last checkpoint allows
      const bad = await c.call("score", { ticket: t.ticket, score: 26000, wave: 1, name: "Bob" });
      assert.ok(!bad.ok, "26,000 in 3 seconds after a checkpoint of 100");
      assert.ok(/score jumped/.test(server.log()), "logged");
      c.close();
    });
    await test("server: a player whose account the server lost gets the wallet back from the last signed copy", async () => {
      // the server forgets everything (a host without a disk): restart on an empty data folder
      server.child.kill("SIGTERM");
      await sleep(400);
      const emptyEnv = base(fs.mkdtempSync(path.join(os.tmpdir(), "sd-wal-lost-")));
      const again = await H.startServer(emptyEnv, port);
      server.child = again.child;
      server.log = again.log;
      const c = await connect(port);
      const before = await hello(c, { auth: aliceAuth });
      assert.strictEqual(before.authError, "unknown");
      // what the game does next: a new account, then the old signed wallet
      const fresh = await hello(c, { newAccount: true });
      const oldWal = aliceLastWallet;
      const r = await c.call("wallet:sync", { restore: oldWal, legacy: {} });
      const w = verifyWal(r.wal);
      assert.ok(r.ok && r.imported && r.imported.restored, JSON.stringify(r.imported));
      assert.ok(w.acc === fresh.account.id && w.skins.includes("toxic") && w.coins === verifyWal(oldWal).coins);
      const thief = await connect(port);
      await hello(thief, { newAccount: true });
      const t = await thief.call("wallet:sync", { restore: oldWal, legacy: {} });
      assert.strictEqual(verifyWal(t.wal).coins, 0, "only once");
      aliceAuth = { id: fresh.account.id, token: fresh.account.token };
      c.close();
      thief.close();
    });
  } finally {
    server.child.kill();
  }

  // ---- Play Integrity enforced ----------------------------------------------
  const port2 = port + 50;
  const enforced = await H.startServer({ ...base(fs.mkdtempSync(path.join(os.tmpdir(), "sd-int-"))), INTEGRITY_MODE: "enforce", INTEGRITY_CERT_SHA256: "cert-abc" }, port2);
  try {
    await test("integrity: without a passing verdict, no leaderboard, ranked queue or offline rewards", async () => {
      const c = await connect(port2);
      const r = await hello(c, { newAccount: true, profile: { name: "Modder" } });
      assert.deepStrictEqual(r.integrity, { mode: "enforce", ok: false });
      const t = await c.call("run:start");
      await sleep(1200);
      const s = await c.call("score", { ticket: t.ticket, score: 1000, wave: 1, name: "M" });
      assert.ok(!s.ok && s.integrity);
      const q = await c.call("queue", {});
      assert.ok(!q.ok && q.integrity);
      const w = await c.call("wallet:sync", { legacy: { coins: 5000 }, events: [ev({ k: "earn", src: "run", n: 900 })] });
      assert.ok(w.ok && w.integrity && w.done.length === 0 && verifyWal(w.wal).coins === 0, "kept in the outbox, not counted");
      // a modified app: Google says it isn't the Play version
      const n1 = await c.call("integrity:nonce");
      const v1 = await c.call("integrity:verify", { token: H.integrityToken(H.goodVerdict(n1.nonce, { appIntegrity: { appRecognitionVerdict: "UNRECOGNIZED_VERSION", packageName: "com.test.game" } })) });
      assert.ok(!v1.ok && /app/.test(v1.why));
      // a replayed nonce from someone else
      const v2 = await c.call("integrity:verify", { token: H.integrityToken(H.goodVerdict("made-up-nonce-000000000000")) });
      assert.ok(!v2.ok && v2.why === "wrong nonce");
      c.close();
    });

    await test("integrity: the real app on a real phone passes, then everything works", async () => {
      const c = await connect(port2);
      const r = await hello(c, { newAccount: true, profile: { name: "Real" } });
      const n = await c.call("integrity:nonce");
      assert.ok(n.ok && n.nonce && n.mode === "enforce");
      const v = await c.call("integrity:verify", { token: H.integrityToken(H.goodVerdict(n.nonce)) });
      assert.ok(v.ok, JSON.stringify(v));
      const again = await c.call("integrity:verify", { token: H.integrityToken(H.goodVerdict(n.nonce)) });
      assert.ok(!again.ok, "a nonce works once");
      const w = await c.call("wallet:sync", { legacy: {}, events: [ev({ k: "earn", src: "run", n: 900 })] });
      assert.ok(w.ok && !w.integrity && verifyWal(w.wal).coins === 900);
      const q = await c.call("queue", {});
      assert.ok(q.ok);
      await c.call("unqueue");
      assert.ok(r.ok);
      c.close();
    });
  } finally {
    enforced.child.kill();
    google.srv.close();
  }
}

(async () => {
  await unit();
  await integration();
  console.log(`\n${counts.passed} passed, ${counts.failed} failed`);
  process.exit(counts.failed ? 1 : 0);
})();
