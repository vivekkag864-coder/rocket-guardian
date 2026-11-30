// Cyber Infiltration on a real server: missions are handed out by the server,
// replayed by the server, pay once, and can't be faked, replayed or stolen.
"use strict";
const assert = require("assert");
const fs = require("fs");
const os = require("os");
const path = require("path");
const crypto = require("crypto");
const Sec = require("./security-core.js");
const S = require("./server-security.js");
const C = require("./cyber-core.js");
const nacl = require("./vendor/nacl.min.js");
const H = require("./test-helpers.js");
const { autoplay } = require("./cyber-test-solver.js");

const { test, counts } = H.makeTest();
const naclVerify = (m, s, pk) => nacl.sign.detached.verify(m, s, Sec.b64urlDecode(pk));

(async () => {
  const seed = Sec.b64urlEncode(crypto.randomBytes(32));
  const key = S.loadSigningKey({ ENTITLEMENT_PRIVATE_KEY: seed });
  const verifyWal = (t) => Sec.verifyWallet(t, key.publicKey, naclVerify);
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "sd-cyber-"));
  const port = 9300 + Math.floor(Math.random() * 40);
  // a small time scale so the tests don't wait for "human speed"; one test turns it up
  const server = await H.startServer({ DATA_DIR: dir, ENTITLEMENT_PRIVATE_KEY: seed, CYBER_MIN_TIME_SCALE: "0.02", NEW_ACCOUNTS_PER_IP_HOUR: "50" }, port);
  const hello = (c, extra = {}) => c.call("hello", { profile: { name: "Hacker", skin: "nova" }, ...extra });
  const play = (start) => autoplay(C.createMission(start.seed, start.tier)).log;
  let auth;
  try {
    await test("cyber: needs an account; the server lists cyber as a feature", async () => {
      const c = await H.connect(port);
      const r = await hello(c, { newAccount: true });
      assert.ok(r.features.includes("cyber"));
      auth = { id: r.account.id, token: r.account.token };
      const st = await c.call("cyber:state", {});
      assert.ok(st.ok && st.cyber.open === 1 && st.cyber.cleared.length === 0);
      c.close();
      const anon = await H.connect(port);
      await anon.call("hello", { profile: { name: "Anon" } });
      const no = await anon.call("cyber:start", { tier: 1 });
      assert.ok(!no.ok);
      anon.close();
    });

    await test("cyber: locked protocols can't be started; unknown tiers are refused", async () => {
      const c = await H.connect(port);
      await hello(c, { auth });
      assert.ok(!(await c.call("cyber:start", { tier: 2 })).ok);
      assert.ok(!(await c.call("cyber:start", { tier: 99 })).ok);
      assert.ok(!(await c.call("cyber:start", { tier: "1; drop" })).ok);
      c.close();
    });

    await test("cyber: a real clear pays the server's reward once, opens the next protocol, and the ticket can't be reused", async () => {
      const c = await H.connect(port);
      await hello(c, { auth });
      const before = verifyWal((await c.call("wallet:sync", {})).wal).coins;
      const s = await c.call("cyber:start", { tier: 1 });
      assert.ok(s.ok && s.seed && s.ticket);
      const log = play(s);
      await H.sleep(300);
      const f = await c.call("cyber:finish", { ticket: s.ticket, log });
      assert.ok(f.ok && f.reward.first && f.reward.coins === C.REWARDS[1].coins, JSON.stringify(f));
      assert.strictEqual(verifyWal(f.wal).coins, before + C.REWARDS[1].coins, "coins are in the signed wallet");
      assert.ok(f.cyber.cleared.includes(1) && f.cyber.open === 2 && f.cyber.titles.includes("Initiate"));
      const again = await c.call("cyber:finish", { ticket: s.ticket, log });
      assert.ok(!again.ok && /isn't open/.test(again.error), "replaying the same ticket pays nothing");
      assert.strictEqual(verifyWal(again.wal).coins, before + C.REWARDS[1].coins);
      c.close();
    });

    await test("cyber: a made-up, edited or unfinished log pays nothing and burns the ticket", async () => {
      const c = await H.connect(port);
      await hello(c, { auth });
      const s = await c.call("cyber:start", { tier: 1 });
      const log = play(s);
      const edited = JSON.parse(JSON.stringify(log));
      edited[2] = edited[2].slice(0, -1);
      const r = await c.call("cyber:finish", { ticket: s.ticket, log: edited });
      assert.ok(!r.ok && /not finished/.test(r.error), r.error);
      const r2 = await c.call("cyber:finish", { ticket: s.ticket, log });
      assert.ok(!r2.ok, "the ticket was used up by the bad attempt");
      const s2 = await c.call("cyber:start", { tier: 1 });
      for (const junk of [null, "x", [[]], [[["a"]], [], []], { stages: [] }]) {
        const t = await c.call("cyber:start", { tier: 1 });
        const j = await c.call("cyber:finish", { ticket: t.ticket, log: junk });
        assert.ok(!j.ok, JSON.stringify(junk));
      }
      // a log from a different mission (another seed) doesn't fit this ticket
      const other = await c.call("cyber:start", { tier: 1 });
      const wrong = await c.call("cyber:finish", { ticket: other.ticket, log: play(s2) });
      assert.ok(!wrong.ok);
      c.close();
    });

    await test("cyber: another player can't claim your mission", async () => {
      const c = await H.connect(port);
      await hello(c, { auth });
      const s = await c.call("cyber:start", { tier: 1 });
      c.close();
      const thief = await H.connect(port);
      await hello(thief, { newAccount: true });
      const r = await thief.call("cyber:finish", { ticket: s.ticket, log: play(s) });
      assert.ok(!r.ok);
      thief.close();
    });

    await test("cyber: later clears pay a few coins, limited per day; skins arrive in the signed wallet", async () => {
      const c = await H.connect(port);
      await hello(c, { auth });
      for (const tier of [2, 3]) {
        const s = await c.call("cyber:start", { tier });
        await H.sleep(250);
        const f = await c.call("cyber:finish", { ticket: s.ticket, log: play(s) });
        assert.ok(f.ok && f.reward.first, `tier ${tier}: ${f.error}`);
        if (tier === 3) {
          assert.strictEqual(f.reward.skin, "cipherwraith");
          assert.ok(verifyWal(f.wal).skins.includes("cipherwraith"), "the skin is signed into the wallet");
        }
      }
      let paid = 0;
      let unpaid = 0;
      for (let i = 0; i < C.REPEATS_PER_DAY + 2; i += 1) {
        const s = await c.call("cyber:start", { tier: 1 });
        await H.sleep(250);
        const f = await c.call("cyber:finish", { ticket: s.ticket, log: play(s) });
        assert.ok(f.ok && !f.reward.first && !f.reward.skin);
        if (f.reward.coins === C.REPEAT_COINS(1)) paid += 1;
        else if (f.reward.coins === 0) unpaid += 1;
        await H.sleep(4100); // the cyber limiter allows bursts, not floods
      }
      assert.deepStrictEqual([paid, unpaid], [C.REPEATS_PER_DAY, 2]);
      c.close();
    });

    await test("cyber: titles can only be worn once earned", async () => {
      const c = await H.connect(port);
      await hello(c, { auth });
      assert.ok((await c.call("cyber:title", { title: "Initiate" })).ok);
      const no = await c.call("cyber:title", { title: "Omega Breaker" });
      assert.ok(!no.ok);
      assert.strictEqual((await c.call("cyber:state", {})).cyber.title, "Initiate");
      c.close();
    });

    await test("cyber: Cyber skins can't be shown online without owning one; the Star Pass doesn't unlock them", async () => {
      assert.strictEqual(Sec.itemClass("skin", "omegabreaker"), "cyber");
      assert.ok(!Sec.mayUse("skin", "omegabreaker", { owned: { skin: [] }, pass: true }));
      assert.ok(Sec.mayUse("skin", "omegabreaker", { owned: { skin: ["omegabreaker"] } }));
      const c = await H.connect(port);
      const r = await hello(c, { newAccount: true, profile: { name: "Faker", skin: "omegabreaker" } });
      assert.notStrictEqual(r.profile ? r.profile.skin : "nova", "omegabreaker");
      c.close();
    });

    await test("cyber: only three missions stay open; the oldest is dropped", async () => {
      const c = await H.connect(port);
      await hello(c, { auth });
      const t = [];
      for (let i = 0; i < 4; i += 1) {
        t.push(await c.call("cyber:start", { tier: 1 }));
        await H.sleep(700);
      }
      const oldest = await c.call("cyber:finish", { ticket: t[0].ticket, log: play(t[0]) });
      assert.ok(!oldest.ok);
      const newest = await c.call("cyber:finish", { ticket: t[3].ticket, log: play(t[3]) });
      assert.ok(newest.ok, newest.error);
      c.close();
    });

    await test("cyber: a timed protocol finished long after its time limit pays nothing (wallet level)", () => {
      const W = require("./server-wallet.js").createWallets({ env: { CYBER_MIN_TIME_SCALE: "0" }, sign: () => "x", passActive: () => false, touch: () => {}, log: () => {} });
      const acc = { id: "a_timetimetimetimetime" };
      const t0 = Date.now();
      W.walletOf(acc, t0).cyber = { clr: [1], fx: [], titles: [], badges: [], runs: [], best: {} };
      const s = W.cyberStart(acc, 2, () => crypto.randomBytes(8).toString("hex"), t0);
      const log = play(s);
      const late = W.cyberFinish(acc, s.ticket, log, t0 + (C.tierOf(2).timer + 1300) * 1000);
      assert.ok(!late.ok && /time limit/.test(late.error), late.error);
      const s2 = W.cyberStart(acc, 2, () => crypto.randomBytes(8).toString("hex"), t0);
      const ok = W.cyberFinish(acc, s2.ticket, play(s2), t0 + 60 * 1000);
      assert.ok(ok.ok, ok.error);
    });

    await test("cyber: progress survives a server restart (stored with the wallet)", async () => {
      server.child.kill();
      await H.sleep(500);
      const again = await H.startServer({ DATA_DIR: dir, ENTITLEMENT_PRIVATE_KEY: seed, CYBER_MIN_TIME_SCALE: "1" }, port);
      server.child = again.child;
      const c = await H.connect(port);
      await hello(c, { auth });
      const st = await c.call("cyber:state", {});
      assert.ok(st.cyber.cleared.includes(3) && st.cyber.open === 4);
      // now at real "human speed" rules: an instant finish is refused
      const s = await c.call("cyber:start", { tier: 1 });
      const f = await c.call("cyber:finish", { ticket: s.ticket, log: play(s) });
      assert.ok(!f.ok && /faster than a human/.test(f.error), f.error);
      c.close();
    });
  } finally {
    server.child.kill();
  }
  console.log(`${counts.passed} passed, ${counts.failed} failed`);
  process.exit(counts.failed ? 1 : 0);
})();
