// Boss Forge on a real server, and the shared rules (extras-core) on their own.
"use strict";
const assert = require("assert");
const fs = require("fs");
const os = require("os");
const path = require("path");
const crypto = require("crypto");
const Sec = require("./security-core.js");
const S = require("./server-security.js");
const X = require("./extras-core.js");
const nacl = require("./vendor/nacl.min.js");
const H = require("./test-helpers.js");

const { test, counts } = H.makeTest();
const naclVerify = (m, s, pk) => nacl.sign.detached.verify(m, s, Sec.b64urlDecode(pk));
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

const GOOD = { body: "dragon", size: "big", gun: "frost", armor: "shielded", move: "berserk", hue: 150, name: "Ice Wyrm" };

(async () => {
  // ---- the rules -------------------------------------------------------------
  await test("forge rules: a fair design passes and is cleaned", async () => {
    const r = X.cleanDesign({ ...GOOD, name: "  Ice <b>Wyrm</b>  ", extra: "x" });
    assert.ok(r.ok, r.error);
    assert.strictEqual(r.design.name, "Ice bWyrmb");
    assert.strictEqual(r.design.extra, undefined);
    assert.strictEqual(r.cost, 3 + 2 + 2 + 2 + 1);
  });
  await test("forge rules: over budget, unknown parts and bad combos are refused", async () => {
    assert.ok(!X.cleanDesign({ ...GOOD, size: "giant", move: "swift" }).ok); // 11 > 10
    assert.ok(!X.cleanDesign({ ...GOOD, body: "meme" }).ok);
    assert.ok(!X.cleanDesign({ ...GOOD, gun: "nuke" }).ok);
    assert.ok(!X.cleanDesign({ ...GOOD, gun: "armored" }).ok); // a mod in the wrong slot
    assert.ok(!X.cleanDesign({ ...GOOD, name: "x" }).ok);
    assert.ok(!X.cleanDesign({ body: "worm", size: "scout", move: "blink", name: "Wormy" }).ok);
    assert.ok(!X.cleanDesign({ body: "brood", size: "scout", move: "spawner", name: "Queen" }).ok);
    assert.ok(!X.cleanDesign(null).ok);
    assert.strictEqual(X.cleanDesign({ ...GOOD, hue: 77 }).design.hue, 0);
  });
  await test("forge rules: share codes", async () => {
    let i = 0;
    const code = X.makeCode(() => i++ % 31);
    assert.strictEqual(code.length, 8);
    assert.strictEqual(X.cleanCode(X.showCode(code).toLowerCase()), code);
    assert.strictEqual(X.cleanCode("ABCD-O123"), ""); // look-alikes are never in a code
    assert.strictEqual(X.cleanCode("short"), "");
  });
  await test("calendar: festivals, night and birthdays", async () => {
    assert.strictEqual(X.festivalOn(new Date(2026, 10, 8)).id, "diwali");
    assert.strictEqual(X.festivalOn(new Date(2026, 10, 10)).id, "diwali"); // within 2 days
    assert.strictEqual(X.festivalOn(new Date(2026, 10, 11)), null);
    assert.strictEqual(X.festivalOn(new Date(2027, 2, 22)).id, "holi");
    assert.strictEqual(X.festivalOn(new Date(2026, 11, 25)).id, "christmas");
    assert.strictEqual(X.festivalOn(new Date(2027, 0, 1)).id, "newyear");
    assert.strictEqual(X.festivalOn(new Date(2026, 11, 31)).id, "newyear"); // eve counts
    assert.strictEqual(X.nightLevel(new Date(2026, 0, 1, 23, 0)), 1);
    assert.strictEqual(X.nightLevel(new Date(2026, 0, 1, 12, 0)), 0);
    assert.ok(X.nightLevel(new Date(2026, 0, 1, 19, 0)) > 0.4);
    assert.ok(X.realWorld(new Date(2026, 6, 4), "07-04").birthday);
    assert.ok(!X.realWorld(new Date(2026, 6, 5), "07-04").birthday);
    assert.ok(X.realWorld(new Date(2027, 1, 28), "02-29").birthday); // not a leap year
    assert.strictEqual(X.cleanBirthday("2-30"), "");
    assert.strictEqual(X.cleanBirthday("13-01"), "");
    assert.strictEqual(X.cleanBirthday("7-4"), "07-04");
  });

  // ---- the server -------------------------------------------------------------
  const seed = Sec.b64urlEncode(crypto.randomBytes(32));
  const key = S.loadSigningKey({ ENTITLEMENT_PRIVATE_KEY: seed });
  const verifyWal = (t) => Sec.verifyWallet(t, key.publicKey, naclVerify);
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "sd-forge-"));
  const port = 9340 + Math.floor(Math.random() * 40);
  let server = await H.startServer({ DATA_DIR: dir, ENTITLEMENT_PRIVATE_KEY: seed, FORGE_MIN_SECONDS: "1", NEW_ACCOUNTS_PER_IP_HOUR: "50" }, port);
  const accounts = [];
  async function pilot(i) {
    const c = await H.connect(port);
    if (!accounts[i]) {
      const r = await c.call("hello", { profile: { name: `Pilot${i}`, skin: "nova" }, newAccount: true });
      assert.ok(r.features.includes("forge"));
      accounts[i] = { id: r.account.id, token: r.account.token };
    } else await c.call("hello", { profile: { name: `Pilot${i}`, skin: "nova" }, auth: accounts[i] });
    return c;
  }
  const coins = async (c) => verifyWal((await c.call("wallet:sync", {})).wal).coins;
  try {
    let code = "";
    await test("forge: guests can't forge; a fair design gets a share code", async () => {
      const anon = await H.connect(port);
      await anon.call("hello", { profile: { name: "Anon" } });
      assert.ok(!(await anon.call("forge:save", { design: GOOD })).ok);
      anon.close();
      const a = await pilot(0);
      const bad = await a.call("forge:save", { design: { ...GOOD, size: "giant", move: "swift" } });
      assert.ok(!bad.ok && /budget/.test(bad.error));
      const r = await a.call("forge:save", { design: GOOD, by: "Ace<script>" });
      assert.ok(r.ok, r.error);
      code = r.code;
      assert.strictEqual(X.cleanCode(code), code);
      const mine = await a.call("forge:mine", {});
      assert.strictEqual(mine.mine.length, 1);
      assert.strictEqual(mine.mine[0].by, "Acescript");
      a.close();
    });
    await test("forge: you can't fight your own boss; a wrong code finds nothing", async () => {
      const a = await pilot(0);
      assert.ok(!(await a.call("forge:start", { code })).ok);
      a.close();
      const b = await pilot(1);
      assert.ok(!(await b.call("forge:start", { code: "ZZZZ-ZZZZ" })).ok);
      b.close();
    });
    await test("forge: a loss pays the forger once per challenger; the ticket pays once", async () => {
      const b = await pilot(1);
      const s = await b.call("forge:start", { code: X.showCode(code) });
      assert.ok(s.ok && s.ticket && s.design.name === "Ice Wyrm");
      await sleep(1100);
      const a0 = await pilot(0);
      const before = await coins(a0);
      const f = await b.call("forge:finish", { ticket: s.ticket, won: false });
      assert.ok(f.ok && f.counted && f.bounty === X.bountyOf(GOOD));
      assert.strictEqual(await coins(a0), before + f.bounty);
      assert.ok(!(await b.call("forge:finish", { ticket: s.ticket, won: false })).ok); // replayed ticket
      // the same challenger losing again pays nothing more
      const s2 = await b.call("forge:start", { code });
      await sleep(1100);
      const f2 = await b.call("forge:finish", { ticket: s2.ticket, won: false });
      assert.ok(f2.ok && f2.bounty === 0);
      assert.strictEqual(await coins(a0), before + f.bounty);
      const mine = await a0.call("forge:mine", {});
      assert.strictEqual(mine.mine[0].losses, 2);
      assert.strictEqual(mine.mine[0].news, f.bounty); // shown once...
      assert.strictEqual((await a0.call("forge:mine", {})).mine[0].news, 0); // ...then cleared
      a0.close();
      b.close();
    });
    await test("forge: a first win pays the challenger, a second win doesn't", async () => {
      const c = await pilot(2);
      const before = await coins(c);
      const s = await c.call("forge:start", { code });
      await sleep(1100);
      const f = await c.call("forge:finish", { ticket: s.ticket, won: true });
      assert.ok(f.ok && f.coins === X.winRewardOf(GOOD));
      assert.strictEqual(await coins(c), before + f.coins);
      const s2 = await c.call("forge:start", { code });
      assert.ok(s2.beaten);
      await sleep(1100);
      const f2 = await c.call("forge:finish", { ticket: s2.ticket, won: true });
      assert.ok(f2.ok && f2.coins === 0);
      c.close();
    });
    await test("forge: a fight finished too fast counts for nothing", async () => {
      const d = await pilot(3);
      const s = await d.call("forge:start", { code });
      const f = await d.call("forge:finish", { ticket: s.ticket, won: false });
      assert.ok(f.ok && f.counted === false && !f.bounty);
      d.close();
    });
    await test("forge: another account's ticket can't be claimed", async () => {
      const e = await pilot(4);
      const s = await e.call("forge:start", { code });
      e.close();
      const b = await pilot(1);
      await sleep(1100);
      assert.ok(!(await b.call("forge:finish", { ticket: s.ticket, won: true })).ok);
      b.close();
    });
    await test("forge: at most 3 bosses; only the forger can delete one, and its code stops working", async () => {
      const a = await pilot(0);
      for (let i = 0; i < 2; i += 1) assert.ok((await a.call("forge:save", { design: { ...GOOD, name: `Boss ${i}` } })).ok);
      const full = await a.call("forge:save", { design: { ...GOOD, name: "One too many" } });
      assert.ok(!full.ok);
      const b = await pilot(1);
      assert.ok(!(await b.call("forge:delete", { code })).ok);
      assert.ok((await a.call("forge:delete", { code })).ok);
      assert.ok(!(await b.call("forge:start", { code })).ok);
      a.close();
      b.close();
    });
    await test("forge: share codes still work after a server restart", async () => {
      const a = await pilot(0);
      const keep = (await a.call("forge:mine", {})).mine[0].code;
      a.close();
      server.child.kill();
      await sleep(400);
      server = await H.startServer({ DATA_DIR: dir, ENTITLEMENT_PRIVATE_KEY: seed, FORGE_MIN_SECONDS: "1", NEW_ACCOUNTS_PER_IP_HOUR: "50" }, port);
      const b = await pilot(1);
      const s = await b.call("forge:start", { code: keep });
      assert.ok(s.ok, s.error);
      b.close();
    });
  } finally {
    server.child.kill();
  }
  console.log(`\nforge: ${counts.passed} passed, ${counts.failed} failed`);
  if (counts.failed) process.exitCode = 1;
})();
