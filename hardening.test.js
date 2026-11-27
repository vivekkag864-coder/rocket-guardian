// Tests for the November security hardening: the tamper-evident ledger,
// refunds of coin and diamond packs (Google notifications and the voided
// purchases check), fraud flags. Run: node hardening.test.js
"use strict";
const assert = require("assert");
const fs = require("fs");
const os = require("os");
const path = require("path");
const crypto = require("crypto");
const Sec = require("./security-core.js");
const S = require("./server-security.js");
const { createLedger, verifyLedger } = require("./server-ledger.js");
const H = require("./test-helpers.js");

const { test, counts } = H.makeTest();
const tmp = (p) => fs.mkdtempSync(path.join(os.tmpdir(), p));

async function ledgerTests() {
  await test("ledger: entries chain together; a changed, removed or reordered line is caught", () => {
    const dir = tmp("sd-led-");
    const L = createLedger(dir);
    for (let i = 0; i < 5; i += 1) L.record("buy", "a_x", { coins: 100 * i });
    assert.deepStrictEqual(verifyLedger(L.file), { ok: true, lines: 5 });
    const lines = fs.readFileSync(L.file, "utf8").trim().split("\n");
    // change an amount
    const edited = lines.slice();
    edited[2] = edited[2].replace('"coins":200', '"coins":999999');
    fs.writeFileSync(path.join(dir, "e.jsonl"), `${edited.join("\n")}\n`);
    const r1 = verifyLedger(path.join(dir, "e.jsonl"));
    assert.ok(!r1.ok && r1.badLine === 3, JSON.stringify(r1));
    // remove a line
    fs.writeFileSync(path.join(dir, "r.jsonl"), `${lines.filter((_, i) => i !== 1).join("\n")}\n`);
    const r2 = verifyLedger(path.join(dir, "r.jsonl"));
    assert.ok(!r2.ok && r2.badLine === 2, JSON.stringify(r2));
    // swap two lines
    const sw = lines.slice();
    [sw[3], sw[4]] = [sw[4], sw[3]];
    fs.writeFileSync(path.join(dir, "s.jsonl"), `${sw.join("\n")}\n`);
    assert.ok(!verifyLedger(path.join(dir, "s.jsonl")).ok);
    // a new ledger object picks up where the file ended
    const L2 = createLedger(dir);
    L2.record("buy", "a_x", { coins: 1 });
    assert.deepStrictEqual(verifyLedger(L.file), { ok: true, lines: 6 });
  });

  await test("ledger: with LEDGER_KEY, someone without the key can't rebuild the chain after an edit", () => {
    const dir = tmp("sd-ledk-");
    const key = crypto.randomBytes(32).toString("hex");
    const L = createLedger(dir, { key });
    L.record("credit", "a_x", { n: 600 });
    L.record("royale", "a_x", { n: 10 });
    assert.ok(verifyLedger(L.file, key).ok);
    assert.ok(!verifyLedger(L.file, "").ok, "unkeyed check fails on a keyed chain");
    assert.ok(!verifyLedger(L.file, "wrong-key").ok);
    // an attacker edits and recomputes with plain SHA-256: still caught
    const lines = fs.readFileSync(L.file, "utf8").trim().split("\n").map((l) => JSON.parse(l));
    lines[0].data.n = 60000;
    let prev = lines[0].prev;
    for (const e of lines) {
      const { h, ...entry } = e;
      entry.prev = prev;
      e.prev = prev;
      e.h = crypto.createHash("sha256").update(`${prev}\n${JSON.stringify(entry)}`).digest("hex");
      prev = e.h;
    }
    fs.writeFileSync(L.file, `${lines.map((e) => JSON.stringify(e)).join("\n")}\n`);
    assert.ok(!verifyLedger(L.file, key).ok);
  });

  await test("ledger: nothing secret is written (no purchase tokens)", () => {
    // checked again in the refund test below on a real ledger
    const dir = tmp("sd-ledn-");
    const L = createLedger(dir);
    L.record("credit", "a_x", { tok: "abcd1234abcd1234" });
    assert.ok(!/tok-[a-z]+-\d+/.test(fs.readFileSync(L.file, "utf8")));
  });
}

async function refundTests() {
  const { privateKey: saPriv, publicKey: saPub } = crypto.generateKeyPairSync("rsa", { modulusLength: 2048 });
  const google = H.fakeGoogle(saPub);
  await new Promise((r) => google.srv.listen(0, "127.0.0.1", r));
  const gport = google.srv.address().port;
  const dir = tmp("sd-ref-");
  const env = {
    ENTITLEMENT_PRIVATE_KEY: Sec.b64urlEncode(crypto.randomBytes(32)),
    PLAY_PACKAGE_NAME: "com.test.game",
    PLAY_SERVICE_ACCOUNT_JSON: JSON.stringify({ client_email: "sa@test.iam.gserviceaccount.com", private_key: saPriv.export({ format: "pem", type: "pkcs8" }) }),
    PLAY_API_BASE: `http://127.0.0.1:${gport}`,
    PLAY_TOKEN_URL: `http://127.0.0.1:${gport}/token`,
    DIAMOND_PRODUCTS: "dia_600:600",
    COIN_PRODUCTS: "coins_10k:10000",
    LEDGER_KEY: "test-ledger-key-0123456789"
  };
  const sec = S.createSecurity(env, { dataDir: dir });
  const { account } = sec.createAccount();
  const tag = S.accountTag(account.id);
  const buy = async (pack, token) => {
    google.products.set(`${pack}/${token}`, { purchaseState: 0, obfuscatedExternalAccountId: tag, quantity: 1 });
    return sec.verifyDiamonds(account, pack, token);
  };
  try {
    await test("refund: a refunded diamond pack is taken back once; what was spent is owed and paid from the next pack", async () => {
      assert.ok((await buy("dia_600", "tok-refund-0001")).added === 600);
      const w = sec.wallets.walletOf(account);
      assert.ok(sec.wallets.royale(account, 10).ok, "spend 540 of the 600");
      const left = w.dia;
      assert.ok(await sec.onRtdn({ kind: "voided", token: "tok-refund-0001" }));
      assert.strictEqual(w.dia, 0, "what was left is taken");
      assert.deepStrictEqual(sec.wallets.summary(account).owed, { dia: 600 - left });
      assert.ok(!(await sec.onRtdn({ kind: "voided", token: "tok-refund-0001" })), "only once");
      assert.strictEqual(sec.wallets.summary(account).owed.dia, 600 - left);
      // the next pack pays the debt first
      const r = await buy("dia_600", "tok-refund-0002");
      assert.ok(r.ok && w.dia === 600 - (600 - left), `dia ${w.dia}`);
      assert.ok(!sec.wallets.summary(account).owed, "debt paid");
      assert.ok(account.risk && account.risk.refunds === 1, "flagged for a look, not banned");
      assert.ok(!account.banned);
    });

    await test("refund: a coin pack refund found by the voided purchases check (no notification) is taken back", async () => {
      assert.ok((await buy("coins_10k", "tok-refund-0003")).added === 10000);
      const w = sec.wallets.walletOf(account);
      const before = w.coins;
      google.voided.push({ purchaseToken: "tok-refund-0003", voidedTimeMillis: String(Date.now()), voidedReason: 7, voidedSource: 1 });
      const n = await sec.checkVoided();
      assert.ok(n >= 1 && w.coins === before - 10000, `coins ${before} -> ${w.coins}`);
      assert.strictEqual(await sec.checkVoided(), 0, "already handled");
      assert.strictEqual(account.risk.refunds, 2);
    });

    await test("ledger: purchases, spins and refunds are all recorded, the chain checks out, no tokens in it", async () => {
      sec.store.save(true);
      const text = fs.readFileSync(path.join(dir, "ledger.jsonl"), "utf8");
      const types = text.trim().split("\n").map((l) => JSON.parse(l).type);
      for (const t of ["credit", "royale", "refund", "risk"]) assert.ok(types.includes(t), `${t} in ${types.join(",")}`);
      assert.ok(verifyLedger(path.join(dir, "ledger.jsonl"), env.LEDGER_KEY).ok);
      assert.ok(!/tok-refund/.test(text), "no raw purchase tokens");
    });
  } finally {
    google.srv.close();
  }
}

function jwt(privateKey, kid, claims) {
  const head = Buffer.from(JSON.stringify({ alg: "RS256", kid, typ: "JWT" })).toString("base64url");
  const body = Buffer.from(JSON.stringify(claims)).toString("base64url");
  const sig = crypto.sign("RSA-SHA256", Buffer.from(`${head}.${body}`), privateKey).toString("base64url");
  return `${head}.${body}.${sig}`;
}

function post(port, p, body, headers = {}) {
  return new Promise((resolve) => {
    const req = require("http").request({ host: "127.0.0.1", port, path: p, method: "POST", headers: { "Content-Type": "application/json", ...headers } }, (res) => {
      res.resume();
      res.on("end", () => resolve(res.statusCode));
    });
    req.on("error", () => resolve(0));
    req.end(JSON.stringify(body));
  });
}

async function rtdnServerTests() {
  const { privateKey: saPriv, publicKey: saPub } = crypto.generateKeyPairSync("rsa", { modulusLength: 2048 });
  const google = H.fakeGoogle(saPub);
  await new Promise((r) => google.srv.listen(0, "127.0.0.1", r));
  const gport = google.srv.address().port;
  // Google's OIDC signing keys (fake): one real key pair, published as a JWKS
  const { privateKey: oidcPriv, publicKey: oidcPub } = crypto.generateKeyPairSync("rsa", { modulusLength: 2048 });
  const { privateKey: evilPriv } = crypto.generateKeyPairSync("rsa", { modulusLength: 2048 });
  const jwk = oidcPub.export({ format: "jwk" });
  const certs = require("http").createServer((req, res) => {
    res.writeHead(200, { "Content-Type": "application/json", "Cache-Control": "public, max-age=3600" });
    res.end(JSON.stringify({ keys: [{ ...jwk, kid: "k1", alg: "RS256", use: "sig" }] }));
  });
  await new Promise((r) => certs.listen(0, "127.0.0.1", r));
  const AUD = "https://example.test/api/play/rtdn";
  const EMAIL = "rtdn-push@test.iam.gserviceaccount.com";
  const port = 9300 + Math.floor(Math.random() * 40);
  const dir = tmp("sd-rtdn-");
  const server = await H.startServer({
    DATA_DIR: dir,
    ENTITLEMENT_PRIVATE_KEY: Sec.b64urlEncode(crypto.randomBytes(32)),
    PLAY_PACKAGE_NAME: "com.test.game",
    PLAY_SERVICE_ACCOUNT_JSON: JSON.stringify({ client_email: "sa@test.iam.gserviceaccount.com", private_key: saPriv.export({ format: "pem", type: "pkcs8" }) }),
    PLAY_API_BASE: `http://127.0.0.1:${gport}`,
    PLAY_TOKEN_URL: `http://127.0.0.1:${gport}/token`,
    DIAMOND_PRODUCTS: "dia_600:600",
    RTDN_OIDC_AUDIENCE: AUD,
    RTDN_OIDC_EMAIL: EMAIL,
    GOOGLE_OIDC_CERTS_URL: `http://127.0.0.1:${certs.address().port}/certs`,
    RTDN_SECRET: ""
  }, port);
  const now = Math.floor(Date.now() / 1000);
  const good = { iss: "https://accounts.google.com", aud: AUD, email: EMAIL, email_verified: true, iat: now, exp: now + 3600 };
  const push = (token) => ({ message: { data: Buffer.from(JSON.stringify({ packageName: "com.test.game", voidedPurchaseNotification: { purchaseToken: token, productType: 2, refundType: 1 } })).toString("base64") } });
  try {
    await test("rtdn: pushes need a Google-signed token for our audience and service account", async () => {
      const body = push("tok-none-000001");
      assert.strictEqual(await post(port, "/api/play/rtdn", body), 403, "no token");
      const evilStatus = await post(port, "/api/play/rtdn", body, { Authorization: `Bearer ${jwt(evilPriv, "k1", good)}` });
      assert.strictEqual(evilStatus, 403, `signed with another key: ${evilStatus}`);
      assert.strictEqual(await post(port, "/api/play/rtdn", body, { Authorization: `Bearer ${jwt(oidcPriv, "k1", { ...good, aud: "https://evil.test/" })}` }), 403, "other audience");
      assert.strictEqual(await post(port, "/api/play/rtdn", body, { Authorization: `Bearer ${jwt(oidcPriv, "k1", { ...good, email: "someone@evil.test" })}` }), 403, "other account");
      assert.strictEqual(await post(port, "/api/play/rtdn", body, { Authorization: `Bearer ${jwt(oidcPriv, "k1", { ...good, exp: now - 600, iat: now - 4000 })}` }), 403, "expired");
      assert.strictEqual(await post(port, "/api/play/rtdn", body, { Authorization: `Bearer ${jwt(oidcPriv, "k1", { ...good, iss: "https://evil.test" })}` }), 403, "other issuer");
      assert.strictEqual(await post(port, "/api/play/rtdn", body, { Authorization: `Bearer ${jwt(oidcPriv, "k1", good)}` }), 204, "a real push");
    });

    await test("rtdn: a real refund push takes the diamonds back from the buyer's wallet", async () => {
      const c = await H.connect(port);
      const r = await c.call("hello", { newAccount: true, profile: { name: "Payer" } });
      const tag = S.accountTag(r.account.id);
      google.products.set("dia_600/tok-push-0000001", { purchaseState: 0, obfuscatedExternalAccountId: tag, quantity: 1 });
      const credited = await c.call("wallet:diamonds", { productId: "dia_600", token: "tok-push-0000001" });
      const pk = JSON.parse((await H.get(port, "/api/status")).body).secure.publicKey;
      const nacl = require("./vendor/nacl.min.js");
      const wal = (t) => Sec.verifyWallet(t, pk, (m, sig, k) => nacl.sign.detached.verify(m, sig, Sec.b64urlDecode(k)));
      assert.ok(credited.ok && credited.added === 600);
      assert.strictEqual(await post(port, "/api/play/rtdn", push("tok-push-0000001"), { Authorization: `Bearer ${jwt(oidcPriv, "k1", good)}` }), 204);
      let dia = 600;
      for (let i = 0; i < 30 && dia !== 0; i += 1) {
        await H.sleep(100);
        dia = wal((await c.call("wallet:sync", {})).wal).dia;
      }
      assert.strictEqual(dia, 0, "refunded diamonds are gone");
      c.close();
    });
  } finally {
    server.child.kill();
    certs.close();
    google.srv.close();
  }
}

async function deleteTests() {
  const port = 9350 + Math.floor(Math.random() * 40);
  const dir = tmp("sd-del-");
  const server = await H.startServer({ DATA_DIR: dir, ENTITLEMENT_PRIVATE_KEY: Sec.b64urlEncode(crypto.randomBytes(32)) }, port);
  try {
    await test("account delete: needs the typed confirmation, removes the account, signs other phones out, and can't be undone with an old wallet copy", async () => {
      const a = await H.connect(port);
      const r = await a.call("hello", { newAccount: true, profile: { name: "Leaver" } });
      const auth = { id: r.account.id, token: r.account.token };
      const b = await H.connect(port);
      await b.call("hello", { auth });
      const oldWallet = r.wal;
      assert.ok(!(await a.call("account:delete", {})).ok, "no confirmation");
      assert.ok(!(await a.call("account:delete", { confirm: "delete" })).ok, "exact word only");
      const del = await a.call("account:delete", { confirm: "DELETE" });
      assert.ok(del.ok, JSON.stringify(del));
      // the other phone is closed
      let closed = false;
      for (let i = 0; i < 20 && !closed; i += 1) {
        await H.sleep(50);
        closed = b.ws.readyState >= 2;
      }
      assert.ok(closed, "other sessions signed out");
      // the old secret no longer works
      const c = await H.connect(port);
      const again = await c.call("hello", { auth });
      assert.ok(!again.account && again.authError === "unknown", JSON.stringify(again));
      // a new account can't pull the deleted wallet back from a saved copy
      const n = await c.call("hello", { newAccount: true, profile: { name: "New" } });
      const s = await c.call("wallet:sync", { restore: oldWallet, events: [] });
      assert.ok(s.ok && !s.imported, JSON.stringify({ imported: s.imported }));
      assert.ok(n.account.id !== auth.id);
      a.close();
      c.close();
      // the ledger has the deletion, without the account id
      const text = fs.readFileSync(path.join(dir, "ledger.jsonl"), "utf8");
      assert.ok(/"type":"account-delete"/.test(text) && !text.includes(auth.id), "deleted id not in the ledger line");
    });
  } finally {
    server.child.kill();
  }
}

async function ssvTests() {
  // AdMob's signing keys (fake): an EC P-256 pair published like Google's file
  const { privateKey: adPriv, publicKey: adPub } = crypto.generateKeyPairSync("ec", { namedCurve: "prime256v1" });
  const { privateKey: evilPriv } = crypto.generateKeyPairSync("ec", { namedCurve: "prime256v1" });
  const keySrv = require("http").createServer((req, res) => {
    res.writeHead(200, { "Content-Type": "application/json" });
    res.end(JSON.stringify({ keys: [{ keyId: 3335741209, pem: adPub.export({ type: "spki", format: "pem" }), base64: "" }] }));
  });
  await new Promise((r) => keySrv.listen(0, "127.0.0.1", r));
  const port = 9400 + Math.floor(Math.random() * 40);
  const dir = tmp("sd-ssv-");
  const pk = Sec.b64urlEncode(crypto.randomBytes(32));
  const server = await H.startServer({ DATA_DIR: dir, ENTITLEMENT_PRIVATE_KEY: pk, ADS_SSV: "enforce", ADMOB_KEYS_URL: `http://127.0.0.1:${keySrv.address().port}/keys`, ADMOB_REWARDED_UNITS: "ca-app-pub-3940256099942544/5224354917" }, port);
  const callback = (user, placement, tx, opts = {}) => {
    const msg = new URLSearchParams({ ad_network: "5450213213286189855", ad_unit: opts.unit || "ca-app-pub-3940256099942544/5224354917", custom_data: placement, reward_amount: "1", reward_item: "Reward", timestamp: String(opts.ts || Date.now()), transaction_id: tx, user_id: user }).toString();
    const sig = crypto.sign("sha256", Buffer.from(msg), opts.key || adPriv).toString("base64url");
    return `/api/admob/ssv?${msg}&signature=${sig}&key_id=3335741209`;
  };
  try {
    await test("ads (enforce): an ad reward counts only after AdMob confirms it; forged, replayed, stale and other-unit callbacks give nothing", async () => {
      const c = await H.connect(port);
      const r = await c.call("hello", { newAccount: true, profile: { name: "Watcher" } });
      const tag = S.accountTag(r.account.id);
      const status = JSON.parse((await H.get(port, "/api/status")).body);
      const nacl = require("./vendor/nacl.min.js");
      const wal = (t) => Sec.verifyWallet(t, status.secure.publicKey, (m, sig, k) => nacl.sign.detached.verify(m, sig, Sec.b64urlDecode(k)));
      const keysNow = async () => wal((await c.call("wallet:sync", {})).wal).keys;
      const k0 = await keysNow();
      const ev = { id: "ev-ad-key-000001", at: Date.now(), k: "key", src: "ad", n: 1 };
      const s1 = await c.call("wallet:sync", { events: [ev] });
      assert.ok(!s1.done.includes(ev.id), "kept waiting for AdMob, not used up");
      assert.strictEqual(wal(s1.wal).keys, k0);
      // forged and wrong callbacks
      assert.strictEqual((await H.get(port, callback(tag, "key", "tx-evil-00000001", { key: evilPriv }))).status, 400, "signed by someone else");
      const tampered = callback(tag, "key", "tx-tamper-000001").replace("reward_amount=1", "reward_amount=99");
      assert.strictEqual((await H.get(port, tampered)).status, 400, "changed after signing");
      assert.strictEqual((await H.get(port, callback(tag, "key", "tx-old-000000001", { ts: Date.now() - 3 * 3600 * 1000 }))).status, 400, "too old");
      assert.strictEqual((await H.get(port, callback(tag, "key", "tx-unit-00000001", { unit: "ca-app-pub-0000000000000000/1111111111" }))).status, 400, "not our ad unit");
      assert.strictEqual(await keysNow(), k0, "still nothing");
      // the real one, then a replay of it
      assert.strictEqual((await H.get(port, callback(tag, "key", "tx-real-00000001"))).status, 200);
      assert.strictEqual((await H.get(port, callback(tag, "key", "tx-real-00000001"))).status, 200, "replay answered but ignored");
      const s2 = await c.call("wallet:sync", { events: [ev] });
      assert.ok(s2.done.includes(ev.id) && wal(s2.wal).keys === k0 + 1, JSON.stringify({ done: s2.done, keys: wal(s2.wal).keys }));
      // a second ad event with no second confirmation waits again
      const ev2 = { id: "ev-ad-key-000002", at: Date.now(), k: "key", src: "ad", n: 1 };
      const s3 = await c.call("wallet:sync", { events: [ev2] });
      assert.ok(!s3.done.includes(ev2.id) && wal(s3.wal).keys === k0 + 1, "the replay gave no second key");
      // an unconfirmed ad reward older than 10 minutes is refused for good
      const old = { id: "ev-ad-dbl-000003", at: Date.now() - 11 * 60 * 1000, k: "earn", src: "ad", n: 5000 };
      const s4 = await c.call("wallet:sync", { events: [old] });
      assert.ok(s4.done.includes(old.id) && wal(s4.wal).coins === wal(s3.wal).coins);
      c.close();
    });
  } finally {
    server.child.kill();
    keySrv.close();
  }
}

(async () => {
  await ledgerTests();
  await ssvTests();
  await deleteTests();
  await refundTests();
  await rtdnServerTests();
  console.log(`\n${counts.passed} passed, ${counts.failed} failed`);
  process.exit(counts.failed ? 1 : 0);
})();
