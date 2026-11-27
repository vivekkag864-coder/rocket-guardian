// Cloud save tests: merge rules, two phones, conflicts, limits, and that a
// cloud save can never carry coins, items or the Star Pass.
// Run: node cloud.test.js
"use strict";
const assert = require("assert");
const fs = require("fs");
const os = require("os");
const path = require("path");
const crypto = require("crypto");
const Sec = require("./security-core.js");
const S = require("./server-security.js");
const nacl = require("./vendor/nacl.min.js");
const H = require("./test-helpers.js");
const Cloud = require("./cloud-core.js");

const { test, counts } = H.makeTest();
const { sleep, connect } = H;

(async () => {
  await test("merge: higher numbers win, claimed flags stay set, lists join, newer picks and settings win", () => {
    const old = { at: 1000, p: { xp: 5000, best: 90000, missions: { m1: { progress: 3, claimed: true } }, progression: { discoveries: ["a", "b"], achievements: { first: { claimed: true } } }, equippedSkin: "nova" }, s: { sound: true, quality: "high" } };
    const neu = { at: 2000, p: { xp: 4200, best: 120000, missions: { m1: { progress: 2, claimed: false }, m2: { progress: 1 } }, progression: { discoveries: ["b", "c"], achievements: {} }, equippedSkin: "royalemperor" }, s: { sound: false } };
    const m = Cloud.merge(old, neu);
    assert.strictEqual(m.p.xp, 5000, "XP never goes down");
    assert.strictEqual(m.p.best, 120000);
    assert.strictEqual(m.p.missions.m1.claimed, true, "a claimed reward stays claimed (no claiming twice from another phone)");
    assert.strictEqual(m.p.missions.m1.progress, 3);
    assert.ok(m.p.missions.m2);
    assert.deepStrictEqual(m.p.progression.discoveries.sort(), ["a", "b", "c"]);
    assert.strictEqual(m.p.progression.achievements.first.claimed, true);
    assert.strictEqual(m.p.equippedSkin, "royalemperor", "the newer pick");
    assert.deepStrictEqual(m.s, { sound: false, quality: "high" });
    // the order doesn't matter
    const m2 = Cloud.merge(neu, old);
    m2.p.progression.discoveries.sort();
    assert.deepStrictEqual(m2, m);
  });
  await test("merge: a daily set for another day takes the newer day", () => {
    const a = { at: 1, p: { progression: { daily: { key: "2026-11-03", missions: [{ id: "x", done: true }] } } } };
    const b = { at: 2, p: { progression: { daily: { key: "2026-11-04", missions: [{ id: "y" }] } } } };
    assert.strictEqual(Cloud.merge(a, b).p.progression.daily.key, "2026-11-04");
  });
  await test("clean: only known fields; coins, items, pass and wallet are dropped; size and XP capped", () => {
    const c = Cloud.clean({ at: 5, p: { xp: 9e12, coins: 1e9, ownedSkins: ["royalemperor"], pass: { until: 9e15 }, wal: "x", best: "77", __proto__: { evil: 1 } }, s: { sound: true, quality: "x".repeat(500), evil: "y" }, coins: 5 });
    assert.strictEqual(c.p.xp, Cloud.MAX_XP);
    assert.strictEqual(c.p.best, 77);
    for (const k of ["coins", "ownedSkins", "pass", "wal", "evil"]) assert.ok(!(k in c.p), k);
    assert.ok(!("coins" in c) && !("evil" in c.s));
    assert.strictEqual(c.s.quality.length, 40);
    assert.strictEqual(Cloud.clean({ at: 1, p: { runHistory: "x".repeat(Cloud.MAX_BYTES) } }), null, "too big");
    assert.strictEqual(Cloud.clean("nope"), null);
  });
  await test("limitGrowth: XP can't jump more than a few days of play in one save", () => {
    const now = Date.now();
    const next = Cloud.clean({ at: now, p: { xp: 400000 } });
    Cloud.limitGrowth(next, { p: { xp: 1000 }, savedAt: now - 3600e3 }, now);
    assert.strictEqual(next.p.xp, 1000 + Cloud.XP_PER_DAY);
  });

  // ---- end to end ----------------------------------------------------------
  const seed = Sec.b64urlEncode(crypto.randomBytes(32));
  const key = S.loadSigningKey({ ENTITLEMENT_PRIVATE_KEY: seed });
  const naclVerify = (m, s, pk) => nacl.sign.detached.verify(m, s, Sec.b64urlDecode(pk));
  const wal = (t) => Sec.verifyWallet(t, key.publicKey, naclVerify);
  const port = 9700 + Math.floor(Math.random() * 40);
  const server = await H.startServer({ DATA_DIR: fs.mkdtempSync(path.join(os.tmpdir(), "sd-cloud-")), ENTITLEMENT_PRIVATE_KEY: seed }, port);
  try {
    // the server allows about one cloud request every 5 seconds per phone (bursts of 5)
    const pace = async (c, t, d) => {
      for (let i = 0; i < 30; i += 1) {
        const r = await c.call(t, d);
        if (!(r && r.ok === false && /slow down/i.test(String(r.error)))) return r;
        await sleep(1000);
      }
      return { ok: false, error: "rate limited" };
    };
    const c1 = await connect(port);
    const h = await c1.call("hello", { newAccount: true, profile: { name: "Cloudy" } });
    const auth = { id: h.account.id, token: h.account.token };
    const c2 = await connect(port);
    await c2.call("hello", { auth, newAccount: false });

    await test("e2e: phone 1 saves; phone 2 with an old copy is told to merge first; nothing is overwritten", async () => {
      const empty = await pace(c1, "cloud:get", {});
      assert.ok(empty.ok && empty.rev === 0 && empty.data === null);
      const p1 = await pace(c1, "cloud:put", { base: 0, data: { at: Date.now(), p: { xp: 3000, best: 5000 }, s: { sound: true } } });
      assert.ok(p1.ok && p1.rev === 1);
      // phone 2 still thinks the cloud is empty
      const p2 = await pace(c2, "cloud:put", { base: 0, data: { at: Date.now() + 1, p: { xp: 100, best: 9000 }, s: { sound: false } } });
      assert.ok(!p2.ok && p2.conflict && p2.rev === 1 && p2.data.p.xp === 3000);
      const merged = Cloud.merge({ at: Date.now() + 1, p: { xp: 100, best: 9000 }, s: { sound: false } }, p2.data);
      const p3 = await pace(c2, "cloud:put", { base: p2.rev, data: merged });
      assert.ok(p3.ok && p3.rev === 2);
      const g = await pace(c1, "cloud:get", {});
      assert.strictEqual(g.data.p.xp, 3000);
      assert.strictEqual(g.data.p.best, 9000);
    });

    await test("e2e: a cloud save can't add coins, items or the Star Pass to the wallet", async () => {
      const g = await pace(c1, "cloud:get", {});
      await pace(c1, "cloud:put", { base: g.rev, data: { at: Date.now(), p: { xp: 3000, coins: 999999, ownedSkins: ["royalemperor"], pass: { until: 9e15 } }, coins: 999999 } });
      const w = wal((await c1.call("wallet:sync", {})).wal);
      assert.strictEqual(w.coins, 0);
      assert.ok(!w.skins.includes("royalemperor"));
      const back = await pace(c1, "cloud:get", {});
      assert.ok(!("coins" in back.data.p) && !("ownedSkins" in back.data.p));
    });

    await test("e2e: no account, no cloud; garbage is refused", async () => {
      const c3 = await connect(port);
      assert.ok(!(await pace(c3, "cloud:get", {})).ok);
      const g = await pace(c1, "cloud:get", {});
      const bad = await pace(c1, "cloud:put", { base: g.rev, data: "not an object" });
      assert.ok(!bad.ok);
    });
  } finally {
    server.child.kill();
  }
  console.log(`\n${counts.passed} passed, ${counts.failed} failed`);
  process.exit(counts.failed ? 1 : 0);
})();
