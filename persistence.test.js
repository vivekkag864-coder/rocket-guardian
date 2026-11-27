// Server data survives a restart (a redeploy on a host with a disk):
// accounts and their secrets, wallets (coins and bought items), owner grants,
// Star Pass purchase links, ratings and the leaderboard. The server runs twice
// on the same DATA_DIR; nothing talks to the real Google (fake Google here).
// TEST_STORE=sqlite runs the same checks on the SQLite store (and its import
// of the starting accounts.json).
"use strict";
const assert = require("assert");
const crypto = require("crypto");
const fs = require("fs");
const os = require("os");
const path = require("path");
const Sec = require("./security-core.js");
const { sleep, makeTest, fakeGoogle, connect, startServer } = require("./test-helpers.js");

const { test, counts } = makeTest();

function sub(state, ms) {
  return { subscriptionState: state, lineItems: [{ productId: "star_pass_monthly", expiryTime: new Date(Date.now() + ms).toISOString() }], acknowledgementState: "ACKNOWLEDGEMENT_STATE_ACKNOWLEDGED" };
}

(async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "sd-persist-"));
  const seed = Sec.b64urlEncode(crypto.randomBytes(32));
  const { privateKey: saPriv, publicKey: saPub } = crypto.generateKeyPairSync("rsa", { modulusLength: 2048 });
  const google = fakeGoogle(saPub);
  await new Promise((r) => google.srv.listen(0, "127.0.0.1", r));
  const gport = google.srv.address().port;
  const ownerToken = crypto.randomBytes(32).toString("base64url");
  const ownerId = "a_ownerownerownerowner";
  fs.writeFileSync(path.join(dir, "accounts.json"), JSON.stringify({ salt: "s", policy: {}, purchases: {}, accounts: [{ id: ownerId, tokenHash: crypto.createHash("sha256").update(ownerToken).digest("hex"), created: 1, seen: 1, rating: 1000, games: 0, wins: 0, grants: [], banned: false, pass: null }] }));
  const port = 8900 + Math.floor(Math.random() * 40);
  const env = {
    DATA_DIR: dir,
    ENTITLEMENT_PRIVATE_KEY: seed,
    OWNER_ACCOUNT_IDS: ownerId,
    PLAY_PACKAGE_NAME: "com.test.game",
    PLAY_SERVICE_ACCOUNT_JSON: JSON.stringify({ client_email: "sa@test.iam.gserviceaccount.com", private_key: saPriv.export({ format: "pem", type: "pkcs8" }) }),
    PLAY_API_BASE: `http://127.0.0.1:${gport}`,
    PLAY_TOKEN_URL: `http://127.0.0.1:${gport}/token`,
    STORE: process.env.TEST_STORE || ""
  };
  const before = {};
  let server = null;
  try {
    // ---- first run: make data ----------------------------------------------
    server = await startServer(env, port);
    const p = await connect(port);
    const hp = await p.call("hello", { newAccount: true, profile: { name: "Keeper", skin: "nova" } });
    before.id = hp.account.id;
    before.token = hp.account.token;
    const o = await connect(port);
    await o.call("hello", { auth: { id: ownerId, token: ownerToken }, profile: { name: "Owner" } });
    const adj = await o.call("owner:wallet-adjust", { account: before.id, coins: 20000 });
    assert.ok(adj.ok, `coins given: ${JSON.stringify(adj)}`);
    const grant = await o.call("owner:grant", { account: before.id, item: "skin:architect" });
    assert.ok(grant.ok, `grant: ${JSON.stringify(grant)}`);
    await sleep(200);
    const buy = await p.call("wallet:buy", { kind: "skin", id: "ember" });
    assert.ok(buy.ok, `bought with coins: ${JSON.stringify(buy)}`);
    before.wal = Sec.verifyWallet(buy.wal, S_pub(seed), nodeVerify(seed));
    google.subs.set("tok-persist-0001", sub("SUBSCRIPTION_STATE_ACTIVE", 30 * 86400000));
    const pass = await p.call("pass:verify", { tokens: ["tok-persist-0001"] });
    assert.ok(pass.ok, `pass linked: ${JSON.stringify(pass)}`);
    // a leaderboard entry through a real run ticket
    const run = await p.call("run:start", {});
    assert.ok(run.ok && run.ticket, "run ticket");
    await sleep(5200);
    const sc = await p.call("score", { ticket: run.ticket, score: 120, wave: 1, kills: 1, name: "Keeper" });
    before.score = sc;
    p.close();
    o.close();
    await sleep(2500); // let the server write its files
    server.child.kill("SIGTERM");
    await new Promise((r) => server.child.once("exit", r));
    server = null;

    // ---- second run, same data folder (a redeploy with a disk) -----------
    server = await startServer(env, port);
    const p2 = await connect(port);
    const h2 = await p2.call("hello", { auth: { id: before.id, token: before.token }, profile: { name: "Keeper" } });

    await test("the account and its secret survive a restart", () => {
      assert.ok(h2.account, `logged back in: ${JSON.stringify(h2.authError || "")}`);
      assert.strictEqual(h2.account.id, before.id);
    });
    await test("the account secret is still never stored in plain text", () => {
      const files = env.STORE === "sqlite" ? ["game.db", "game.db-wal"] : ["accounts.json"];
      for (const f of files) if (fs.existsSync(path.join(dir, f))) assert.ok(!fs.readFileSync(path.join(dir, f)).includes(Buffer.from(before.token)), f);
    });
    await test("coins and items bought with coins survive a restart", () => {
      const w = Sec.verifyWallet(h2.wal, S_pub(seed), nodeVerify(seed));
      assert.ok(w, "a signed wallet comes back");
      assert.strictEqual(w.coins, before.wal.coins, "same coins");
      assert.ok(w.skins.includes("ember"), "the bought skin is still there");
    });
    await test("owner grants and the Star Pass link survive a restart", () => {
      const e = Sec.verifyEntitlement(h2.ent, S_pub(seed), nodeVerify(seed), Date.now());
      assert.ok(e, "a signed entitlement comes back");
      assert.ok(e.grants.includes("skin:architect"), "the owner's grant is still there");
      assert.ok(e.pass > Date.now(), "the Star Pass is still active without asking Google again");
    });
    await test("the leaderboard entry survives a restart", async () => {
      assert.ok(before.score && before.score.ok, `score accepted before the restart: ${JSON.stringify(before.score)}`);
      const res = await fetch(`http://127.0.0.1:${port}/api/leaderboard`);
      const lists = await res.json();
      const all = [].concat(...Object.values(lists).filter(Array.isArray));
      assert.ok(all.some((r) => r.name === "Keeper" && r.score >= 120), "Keeper is still on the board");
    });
    await test("a backup copy of the accounts is kept in the data folder", () => {
      const b = path.join(dir, "backups");
      const name = env.STORE === "sqlite" ? /^game-\d+\.db$/ : /^accounts-\d+\.json$/;
      assert.ok(fs.existsSync(b) && fs.readdirSync(b).some((n) => name.test(n)));
    });
    p2.close();
  } catch (error) {
    counts.failed += 1;
    console.log(`not ok - setup\n  ${error && error.stack ? error.stack.split("\n").slice(0, 4).join("\n  ") : error}`);
  } finally {
    if (server) {
      server.child.kill();
      await new Promise((r) => (server.child.exitCode !== null ? r() : server.child.once("exit", r)));
    }
    google.srv.close();
    try {
      fs.rmSync(dir, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 });
    } catch {
      // a temp folder left behind is harmless
    }
  }
  console.log(`\n${counts.passed} passed, ${counts.failed} failed`);
  if (counts.failed) process.exit(1);
})();

// the server's public key and a Node verifier, from the test seed
function S_pub(seed) {
  return require("./server-security.js").loadSigningKey({ ENTITLEMENT_PRIVATE_KEY: seed }).publicKey;
}
function nodeVerify(seed) {
  const pub = S_pub(seed);
  const raw = Buffer.from(Sec.b64urlDecode(pub));
  const der = Buffer.concat([Buffer.from("302a300506032b6570032100", "hex"), raw]);
  const key = crypto.createPublicKey({ key: der, format: "der", type: "spki" });
  return (message, signature) => crypto.verify(null, Buffer.from(message), key, Buffer.from(signature));
}
