// The payment wall, attacked: every way a cheater could try to get the Star
// Pass, diamonds or coins without a real, verified Google Play payment.
// A real server, a fake Google Play. Run: node paywall.test.js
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

const { test, counts } = H.makeTest();
const { sleep, connect } = H;
const PASS = "star_pass_monthly";

(async () => {
  const { privateKey: saPriv, publicKey: saPub } = crypto.generateKeyPairSync("rsa", { modulusLength: 2048 });
  const google = H.fakeGoogle(saPub);
  await new Promise((r) => google.srv.listen(0, "127.0.0.1", r));
  const gport = google.srv.address().port;
  const seed = Sec.b64urlEncode(crypto.randomBytes(32));
  const key = S.loadSigningKey({ ENTITLEMENT_PRIVATE_KEY: seed });
  const naclVerify = (m, s, pk) => nacl.sign.detached.verify(m, s, Sec.b64urlDecode(pk));
  const ent = (t) => Sec.verifyEntitlement(t, key.publicKey, naclVerify);
  const wal = (t) => Sec.verifyWallet(t, key.publicKey, naclVerify);
  const sub = (state, ms, tag, product = PASS) => ({ subscriptionState: state, lineItems: [{ productId: product, expiryTime: new Date(Date.now() + ms).toISOString() }], externalAccountIdentifiers: tag ? { obfuscatedExternalAccountId: tag } : undefined, acknowledgementState: "ACKNOWLEDGEMENT_STATE_ACKNOWLEDGED" });
  const port = 9500 + Math.floor(Math.random() * 40);
  const env = {
    DATA_DIR: fs.mkdtempSync(path.join(os.tmpdir(), "sd-pay-")),
    ENTITLEMENT_PRIVATE_KEY: seed,
    PLAY_PACKAGE_NAME: "com.test.game",
    PLAY_SERVICE_ACCOUNT_JSON: JSON.stringify({ client_email: "sa@test.iam.gserviceaccount.com", private_key: saPriv.export({ format: "pem", type: "pkcs8" }) }),
    PLAY_API_BASE: `http://127.0.0.1:${gport}`,
    PLAY_TOKEN_URL: `http://127.0.0.1:${gport}/token`,
    DIAMOND_PRODUCTS: "dia_80:80,dia_1000:1000",
    COIN_PRODUCTS: "coins_10k:10000",
    RTDN_SECRET: "rtdn-secret-paywall"
  };
  const server = await H.startServer(env, port);
  const player = async (name) => {
    const c = await connect(port);
    const r = await c.call("hello", { newAccount: true, profile: { name } });
    return { c, id: r.account.id, tag: S.accountTag(r.account.id), wal0: wal(r.wal) };
  };
  const passCheck = async (p, tokens) => {
    await sleep(5100); // the server allows one check every 5 seconds per account
    const r = await p.c.call("pass:verify", { productId: PASS, tokens });
    return { r, pass: ent(r.ent).pass };
  };
  try {
    const A = await player("Attacker");
    const V = await player("Victim");

    // ----------------------------------------------------------------- Star Pass
    await test("pass 1: asking for the pass with no purchase at all gives nothing", async () => {
      const { r, pass } = await passCheck(A, []);
      assert.ok(!r.ok && pass === 0);
    });
    await test("pass 2: a made-up purchase token is refused (Google doesn't know it)", async () => {
      const { r, pass } = await passCheck(A, ["tok-fake-subscription-01"]);
      assert.ok(!r.ok && pass === 0, JSON.stringify(r));
    });
    await test("pass 3: a payment that is still pending unlocks nothing", async () => {
      google.subs.set("tok-pending-sub-0001", sub("SUBSCRIPTION_STATE_PENDING", 30 * 86400000, A.tag));
      const { r, pass } = await passCheck(A, ["tok-pending-sub-0001"]);
      assert.ok(!r.ok && pass === 0);
    });
    await test("pass 4: an expired, on-hold or paused subscription unlocks nothing", async () => {
      for (const [st, ms] of [["SUBSCRIPTION_STATE_EXPIRED", -1000], ["SUBSCRIPTION_STATE_ON_HOLD", 86400000], ["SUBSCRIPTION_STATE_PAUSED", 86400000], ["SUBSCRIPTION_STATE_CANCELED", -1000]]) {
        google.subs.set(`tok-state-${st.slice(19, 27).toLowerCase()}`, sub(st, ms, A.tag));
        const { r, pass } = await passCheck(A, [`tok-state-${st.slice(19, 27).toLowerCase()}`]);
        assert.ok(!r.ok && pass === 0, st);
      }
    });
    await test("pass 5: a real, paid subscription to a DIFFERENT product doesn't unlock the Star Pass", async () => {
      google.subs.set("tok-other-product-01", sub("SUBSCRIPTION_STATE_ACTIVE", 30 * 86400000, A.tag, "some_other_sub"));
      const { r, pass } = await passCheck(A, ["tok-other-product-01"]);
      assert.ok(!r.ok && pass === 0);
      const wrong = await A.c.call("pass:verify", { productId: "some_other_sub", tokens: ["tok-other-product-01"] });
      assert.ok(!wrong.ok, "can't name another product either");
    });
    await test("pass 6: stealing someone else's real purchase token doesn't move their pass while they play", async () => {
      google.subs.set("tok-victim-paid-0001", sub("SUBSCRIPTION_STATE_ACTIVE", 30 * 86400000, V.tag));
      const v = await passCheck(V, ["tok-victim-paid-0001"]);
      assert.ok(v.r.ok && v.pass > Date.now(), "the real buyer gets it");
      const a = await passCheck(A, ["tok-victim-paid-0001"]);
      assert.ok(!a.r.ok && a.pass === 0, JSON.stringify(a.r));
      const still = await V.c.call("ent:refresh", {});
      assert.ok(ent(still.ent).pass > Date.now(), "the buyer keeps it");
    });
    await test("pass 7: an entitlement edited on the phone, or signed with another key, is rejected", async () => {
      const r = await A.c.call("ent:refresh", {});
      const [body, sig] = r.ent.split(".");
      const p = JSON.parse(Buffer.from(body, "base64url").toString("utf8"));
      p.pass = Date.now() + 365 * 86400000;
      const edited = `${Buffer.from(JSON.stringify(p)).toString("base64url")}.${sig}`;
      assert.strictEqual(ent(edited), null, "edited");
      const other = S.loadSigningKey({ ENTITLEMENT_PRIVATE_KEY: Sec.b64urlEncode(crypto.randomBytes(32)) });
      const forged = S.signPayload(other, { ...p, v: 1 });
      assert.strictEqual(ent(forged), null, "signed with another key");
    });
    await test("pass 8: a fake Google notification can't switch a pass on (no auth = refused; real auth never turns a pass ON by itself)", async () => {
      const note = { message: { data: Buffer.from(JSON.stringify({ packageName: "com.test.game", subscriptionNotification: { notificationType: 4, purchaseToken: "tok-fake-subscription-01", subscriptionId: PASS } })).toString("base64") } };
      const post = (q) => new Promise((resolve) => {
        const req = require("http").request({ host: "127.0.0.1", port, path: `/api/play/rtdn${q}`, method: "POST", headers: { "Content-Type": "application/json" } }, (res) => {
          res.resume();
          res.on("end", () => resolve(res.statusCode));
        });
        req.end(JSON.stringify(note));
      });
      assert.strictEqual(await post(""), 403);
      assert.strictEqual(await post("?token=guess"), 403);
      assert.strictEqual(await post("?token=rtdn-secret-paywall"), 204, "even a real notification ...");
      await sleep(500);
      const r = await A.c.call("ent:refresh", {});
      assert.strictEqual(ent(r.ent).pass, 0, "... about a token Google doesn't know gives nothing");
    });
    await test("pass 9: Star Pass items can't be bought with coins, sent as events, or shown online without the pass", async () => {
      const buy = await A.c.call("wallet:buy", { kind: "skin", id: "seraph" });
      assert.ok(!buy.ok);
      const s = await A.c.call("wallet:sync", { events: [{ id: "ev-pass-item-00001", at: Date.now(), k: "item", kind: "skin", item: "seraph", src: "crate" }, { id: "ev-pass-item-00002", at: Date.now(), k: "item", kind: "weapon", item: "singularity", src: "crate" }] });
      const w = wal(s.wal);
      assert.ok(!w.skins.includes("seraph") && !w.weapons.includes("singularity"));
      const room = await A.c.call("create", { mode: "coop", isPublic: false });
      A.c.send("profile", { name: "Attacker", skin: "seraph", pass: true });
      let info = await A.c.next("room");
      info = (await A.c.next("room", 600)) || info;
      const me = info.players.find((p) => p.id === room.you);
      assert.ok(me.skin !== "seraph" && !me.pass, JSON.stringify(me));
      A.c.send("leave");
    });

    await test("pass 10: the Star Pass (Rs 199 subscription) does NOT open any Royale Wheel exclusive", async () => {
      const e = ent((await V.c.call("ent:refresh", {})).ent);
      assert.ok(e.pass > Date.now(), "the victim player really has an active Star Pass");
      const Econ = require("./economy-core.js");
      // the rule itself, for every Royale item
      for (const id of Econ.ROYALE_SKINS) assert.ok(!Sec.mayUse("skin", id, { pass: true, owned: { skin: [] }, grants: [] }), `skin ${id}`);
      for (const id of Econ.ROYALE_SHIPS) assert.ok(!Sec.mayUse("ship", id, { pass: true, owned: { ship: [] }, grants: [] }), `ship ${id}`);
      // online: a pass holder showing a Royale skin is shown without it
      const room = await V.c.call("create", { mode: "coop", isPublic: false });
      V.c.send("profile", { name: "Victim", skin: "royalemperor", ship: "royalflagship" });
      let info = await V.c.next("room");
      info = (await V.c.next("room", 600)) || info;
      const me = info.players.find((p) => p.id === room.you);
      assert.ok(me.skin !== "royalemperor" && me.ship !== "royalflagship", JSON.stringify(me));
      V.c.send("leave");
      // paid Royale features stay closed too
      const pace = async (t, d) => {
        for (let i = 0; i < 20; i += 1) {
          const r = await V.c.call(t, d);
          if (!(r && r.ok === false && /slow down/i.test(String(r.error)))) return r;
          await sleep(600);
        }
        return { ok: false };
      };
      assert.ok(!(await pace("wallet:shipup", { id: "royalflagship" })).ok);
      assert.ok(!(await pace("wallet:evolve", { id: "evodragon" })).ok);
      assert.ok(!(await pace("wallet:royaletrade", { kind: "skin", id: "royalemperor" })).ok);
      assert.ok(!(await pace("wallet:upgrade", { kind: "weapon", id: "crownlance" })).ok, "can't even upgrade a Royale gun it doesn't own");
      const w = wal((await pace("wallet:sync", {})).wal);
      for (const id of Econ.ROYALE_SKINS) assert.ok(!w.skins.includes(id));
      for (const id of Econ.ROYALE_WEAPONS) assert.ok(!w.weapons.includes(id));
      // drone pets: not with the Star Pass, not levelled without owning one
      assert.ok(!(await pace("wallet:droneup", { id: "dronefalcon" })).ok, "no drone level-up without the drone");
      assert.ok(!(await pace("wallet:royaletrade", { kind: "drone", id: "dronenova" })).ok, "no drone without tokens");
      assert.ok(!(w.drones || []).length, "the Star Pass gives no drones");
      // the daily login reward: once a day, however often it's asked
      const l1 = await pace("wallet:login", {});
      const l2 = await pace("wallet:login", {});
      assert.ok(l1.ok && !l2.ok, "one login reward a day");
      assert.ok(l2.login && l2.login.ready === false);
    });

    // ------------------------------------------------------- diamonds and coins
    // wallet requests are limited to about 2 a second per player (the server
    // answers "slow down" past that): pace them like a real player would
    const call = async (p, t, d) => {
      for (let i = 0; i < 20; i += 1) {
        const r = await p.c.call(t, d);
        if (!(r && r.ok === false && /slow down/i.test(String(r.error)))) return r;
        await sleep(600);
      }
      throw new Error("still rate-limited");
    };
    const buy = (p, productId, token) => call(p, "wallet:diamonds", { productId, token });
    const dia = async (p) => wal((await call(p, "wallet:sync", {})).wal).dia;
    const coins = async (p) => wal((await call(p, "wallet:sync", {})).wal).coins;
    await test("packs 1: a made-up purchase token gives no diamonds or coins", async () => {
      assert.ok(!(await buy(A, "dia_1000", "tok-fake-dia-000001")).ok);
      assert.ok(!(await buy(A, "coins_10k", "tok-fake-coins-00001")).ok);
      assert.strictEqual(await dia(A), 0);
    });
    await test("packs 2: pending and cancelled payments give nothing", async () => {
      google.products.set("dia_1000/tok-dia-pending-0001", { purchaseState: 2, obfuscatedExternalAccountId: A.tag, quantity: 1 });
      google.products.set("dia_1000/tok-dia-cancel-00001", { purchaseState: 1, obfuscatedExternalAccountId: A.tag, quantity: 1 });
      const p = await buy(A, "dia_1000", "tok-dia-pending-0001");
      const c = await buy(A, "dia_1000", "tok-dia-cancel-00001");
      assert.ok(!p.ok && p.pending && !c.ok);
      assert.strictEqual(await dia(A), 0);
    });
    await test("packs 3: a cheap pack's token can't be claimed as the big pack", async () => {
      google.products.set("dia_80/tok-small-pack-00001", { purchaseState: 0, obfuscatedExternalAccountId: A.tag, quantity: 1 });
      assert.ok(!(await buy(A, "dia_1000", "tok-small-pack-00001")).ok, "Google says that token isn't for dia_1000");
      assert.strictEqual(await dia(A), 0);
      const real = await buy(A, "dia_80", "tok-small-pack-00001");
      assert.ok(real.ok && real.added === 80 && (await dia(A)) === 80, "the honest claim works");
    });
    await test("packs 4: claiming a product that isn't on sale, or naming any amount, gives nothing", async () => {
      google.products.set("dia_99999/tok-unsold-0000001", { purchaseState: 0, obfuscatedExternalAccountId: A.tag, quantity: 1 });
      assert.ok(!(await buy(A, "dia_99999", "tok-unsold-0000001")).ok);
      const r = await call(A, "wallet:diamonds", { productId: "dia_80", token: "tok-small-pack-00001", amount: 999999, added: 999999, dia: 999999 });
      assert.ok(!r.added, "the server sets the amount");
      assert.strictEqual(await dia(A), 80);
    });
    await test("packs 5: the same purchase can't be credited twice, or by another account", async () => {
      assert.ok(!(await buy(A, "dia_80", "tok-small-pack-00001")).added);
      const v = await buy(V, "dia_80", "tok-small-pack-00001");
      assert.ok(!v.ok, "another account");
      assert.strictEqual(await dia(A), 80);
      assert.strictEqual(await dia(V), 0);
    });
    await test("packs 6: someone else's purchase (bought for another account) can't be claimed", async () => {
      google.products.set("dia_1000/tok-victims-pack-001", { purchaseState: 0, obfuscatedExternalAccountId: V.tag, quantity: 1 });
      assert.ok(!(await buy(A, "dia_1000", "tok-victims-pack-001")).ok);
      assert.strictEqual(await dia(A), 80);
      assert.ok((await buy(V, "dia_1000", "tok-victims-pack-001")).ok, "the buyer can");
    });
    await test("packs 7: a purchase with no account tag at all is refused", async () => {
      google.products.set("coins_10k/tok-untagged-00001", { purchaseState: 0, quantity: 1 });
      assert.ok(!(await buy(A, "coins_10k", "tok-untagged-00001")).ok);
    });
    await test("packs 8: diamonds can't come from reward events, and coin events are capped by the daily limit", async () => {
      const before = await coins(A);
      const evs = [];
      for (let i = 0; i < 30; i += 1) evs.push({ id: `ev-cheat-coins-${String(i).padStart(4, "0")}`, at: Date.now(), k: "earn", src: "run", n: 9999999 });
      evs.push({ id: "ev-cheat-dia-000001", at: Date.now(), k: "earn", src: "diamonds", n: 99999 });
      evs.push({ id: "ev-cheat-dia-000002", at: Date.now(), k: "dia", n: 99999 });
      const s = await call(A, "wallet:sync", { events: evs, dia: 99999, coins: 9e9 });
      const w = wal(s.wal);
      assert.strictEqual(w.dia, 80, "no diamonds from events or fields");
      // the allowance refills about 1.2 coins a second, so allow for the seconds this test has run
      assert.ok(w.coins - before <= 100000 + 300 && s.capped > 1000000, `coins +${w.coins - before}, capped ${s.capped}`);
    });
    await test("packs 9: a wallet edited on the phone is worthless (signature check), and can't be 'restored'", async () => {
      const t = (await call(A, "wallet:sync", {})).wal;
      const [body, sig] = t.split(".");
      const p = JSON.parse(Buffer.from(body, "base64url").toString("utf8"));
      p.dia = 999999;
      const edited = `${Buffer.from(JSON.stringify(p)).toString("base64url")}.${sig}`;
      assert.strictEqual(wal(edited), null);
      const N = await player("Newbie");
      const s = await call(N, "wallet:sync", { restore: edited, events: [] });
      assert.ok(!s.imported && wal(s.wal).dia === 0);
      N.c.close();
    });
    await test("packs 10: paid things can't be taken without diamonds (Royale, Evo, ship levels), and owner tools refuse a player", async () => {
      const Z = await player("Zero");
      assert.ok(!(await Z.c.call("wallet:royale", { count: 1, dia: 99999 })).ok);
      assert.ok(!(await Z.c.call("wallet:royale", { count: 10 })).ok);
      assert.ok(!(await Z.c.call("wallet:evolve", { id: "evodragon" })).ok);
      assert.ok(!(await Z.c.call("wallet:shipup", { id: "royalflagship" })).ok);
      const adj = await Z.c.call("owner:wallet-adjust", { account: Z.id, diamonds: 100000, coins: 1e8 });
      assert.ok(!adj.ok);
      const w = wal((await Z.c.call("wallet:sync", {})).wal);
      assert.ok(w.dia === 0 && w.coins === Z.wal0.coins && !w.weapons.includes("evodragon"));
      Z.c.close();
    });
    await test("packs 11: a refunded pack is taken back (so 'pay, spend, refund' doesn't work)", async () => {
      const before = await dia(V);
      const note = { message: { data: Buffer.from(JSON.stringify({ packageName: "com.test.game", voidedPurchaseNotification: { purchaseToken: "tok-victims-pack-001", productType: 2 } })).toString("base64") } };
      const st = await new Promise((resolve) => {
        const req = require("http").request({ host: "127.0.0.1", port, path: "/api/play/rtdn?token=rtdn-secret-paywall", method: "POST", headers: { "Content-Type": "application/json" } }, (res) => {
          res.resume();
          res.on("end", () => resolve(res.statusCode));
        });
        req.end(JSON.stringify(note));
      });
      assert.strictEqual(st, 204);
      let now = before;
      for (let i = 0; i < 30 && now === before; i += 1) {
        await sleep(100);
        now = await dia(V);
      }
      assert.strictEqual(now, before - 1000);
    });
    A.c.close();
    V.c.close();
  } finally {
    server.child.kill();
    google.srv.close();
  }

  // A server without Google Play set up can't sell anything
  const port2 = port + 50;
  const bare = await H.startServer({ DATA_DIR: fs.mkdtempSync(path.join(os.tmpdir(), "sd-pay2-")), ENTITLEMENT_PRIVATE_KEY: seed, DIAMOND_PRODUCTS: "dia_80:80" }, port2);
  try {
    await test("no Google set up: no pass and no packs, whatever the game sends", async () => {
      const c = await connect(port2);
      await c.call("hello", { newAccount: true, profile: { name: "X" } });
      const p = await c.call("pass:verify", { productId: PASS, tokens: ["tok-anything-000001"] });
      const d = await c.call("wallet:diamonds", { productId: "dia_80", token: "tok-anything-000001" });
      assert.ok(!p.ok && ent(p.ent).pass === 0 && !d.ok);
      c.close();
    });
  } finally {
    bare.child.kill();
  }
  console.log(`\n${counts.passed} passed, ${counts.failed} failed`);
  process.exit(counts.failed ? 1 : 0);
})();
