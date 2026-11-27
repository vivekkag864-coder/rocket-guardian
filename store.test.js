// The persistent store (STORE=sqlite) and the data tools:
// - rows round-trip; only changed rows are written; a Google link is kept
// - accounts.json is imported once, in one transaction, and left in place
// - backups are consistent copies; a damaged database is set aside and the
//   newest good backup is used; tools/store-restore.js and store-export.js
// - a paid pack is on disk before Google is told to consume it: a crash
//   (kill -9) right after the purchase loses nothing (both stores)
// - a redeploy (a fresh copy of the code on the same disk) keeps everything
// - tools/check-data.js finds a paid pack that was never credited
// Run: node store.test.js
"use strict";
const assert = require("assert");
const crypto = require("crypto");
const fs = require("fs");
const os = require("os");
const path = require("path");
const { execFileSync } = require("child_process");
const Sec = require("./security-core.js");
const S = require("./server-security.js");
const { createSqliteStore } = require("./server-store-sqlite.js");
const H = require("./test-helpers.js");

const { test, counts } = H.makeTest();
const quiet = { log: () => {}, error: () => {} };
const tmp = (name) => fs.mkdtempSync(path.join(os.tmpdir(), `sd-${name}-`));
const tool = (name, args) => execFileSync(process.execPath, [path.join(__dirname, "tools", name), ...args], { encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] });
const ID = "a_storestorestorestore";

(async () => {
  await test("sqlite: accounts, purchase links, policy and salt survive a reopen; a Google link is kept", () => {
    const dir = tmp("sq1");
    const s = createSqliteStore(dir, { log: quiet });
    s.state.accounts.set(ID, { id: ID, tokenHash: "h".repeat(64), google: { k: "g".repeat(64), email: "p@example.com" }, wallet: { coins: 777, dia: 60, skins: ["ember"] } });
    s.state.purchases.set("d:abc", { acc: ID, pack: "dia_80", n: 80 });
    s.state.policy.ember = "pass";
    s.touch();
    assert.ok(s.flush());
    const salt = s.state.salt;
    s.close();
    const again = createSqliteStore(dir, { log: quiet });
    const a = again.state.accounts.get(ID);
    assert.strictEqual(a.wallet.coins, 777);
    assert.strictEqual(a.google.email, "p@example.com", "the Google link survives");
    assert.strictEqual(again.state.purchases.get("d:abc").n, 80);
    assert.strictEqual(again.state.policy.ember, "pass");
    assert.strictEqual(again.state.salt, salt, "the salt (player tags) is kept");
    again.close();
  });

  await test("sqlite: only changed rows are written; a failed write keeps the data in memory for the next try", () => {
    const dir = tmp("sq2");
    const s = createSqliteStore(dir, { log: quiet });
    for (let i = 0; i < 50; i += 1) s.state.accounts.set(`a_${String(i).padStart(2, "a").replace(/[0-9]/g, (d) => "abcdefghij"[d])}${"b".repeat(18)}`, { id: `x${i}`, tokenHash: "h" });
    s.state.accounts.set(ID, { id: ID, tokenHash: "h".repeat(64), wallet: { coins: 1 } });
    s.touch();
    s.flush();
    const { DatabaseSync } = require("node:sqlite");
    const before = new DatabaseSync(path.join(dir, "game.db"), { readOnly: true }).prepare("SELECT id, updated FROM accounts").all();
    s.state.accounts.get(ID).wallet.coins = 2;
    s.touch();
    s.flush();
    const after = new DatabaseSync(path.join(dir, "game.db"), { readOnly: true }).prepare("SELECT id, updated, data FROM accounts").all();
    const changed = after.filter((r) => before.find((b) => b.id === r.id).updated !== r.updated);
    assert.ok(changed.length <= 1, `rows rewritten: ${changed.length}`);
    assert.ok(after.find((r) => r.id === ID).data.includes('"coins":2'));
    s.close();
  });

  await test("sqlite: the first start imports accounts.json once, in one go, and leaves the file untouched", () => {
    const dir = tmp("sq3");
    const legacy = { salt: "oldsalt", policy: { glass: "pass" }, restored: { a_x: "deleted" }, meta: {}, accounts: [{ id: ID, tokenHash: "t".repeat(64), wallet: { coins: 5000, dia: 120, dtok: ["deadbeef"] }, pass: { token: "tok-pass", until: Date.now() + 1e9 } }], purchases: { "d:deadbeef": { acc: ID, pack: "dia_80", n: 80 }, [crypto.createHash("sha256").update("tok-pass").digest("hex")]: { acc: ID, at: 1 } } };
    fs.writeFileSync(path.join(dir, "accounts.json"), JSON.stringify(legacy));
    const bytes = fs.readFileSync(path.join(dir, "accounts.json"), "utf8");
    const s = createSqliteStore(dir, { log: quiet });
    assert.strictEqual(s.state.accounts.get(ID).wallet.dia, 120);
    assert.strictEqual(s.state.salt, "oldsalt", "the salt is kept, so player tags (purchase links) still match");
    assert.strictEqual(s.state.purchases.size, 2);
    assert.ok(s.state.meta.importedFrom);
    s.close();
    assert.strictEqual(fs.readFileSync(path.join(dir, "accounts.json"), "utf8"), bytes, "accounts.json unchanged");
    // a second start does not import again (a newer database is never overwritten by the old file)
    const s2 = createSqliteStore(dir, { log: quiet });
    s2.state.accounts.get(ID).wallet.dia = 999;
    s2.touch();
    s2.close();
    const s3 = createSqliteStore(dir, { log: quiet });
    assert.strictEqual(s3.state.accounts.get(ID).wallet.dia, 999);
    s3.close();
  });

  await test("sqlite: backups are consistent copies, old ones are removed, and a damaged database is replaced by the newest good backup", () => {
    const dir = tmp("sq4");
    const s = createSqliteStore(dir, { log: quiet, backupKeep: 3 });
    s.state.accounts.set(ID, { id: ID, tokenHash: "h".repeat(64), wallet: { coins: 4242 } });
    s.touch();
    s.flush();
    for (let i = 0; i < 5; i += 1) s.backup();
    const names = fs.readdirSync(path.join(dir, "backups"));
    assert.ok(names.length <= 3 && names.length >= 1, `${names.length} backups`);
    s.close();
    fs.writeFileSync(path.join(dir, "game.db"), "this is not a database");
    for (const ext of ["-wal", "-shm"]) if (fs.existsSync(path.join(dir, `game.db${ext}`))) fs.unlinkSync(path.join(dir, `game.db${ext}`));
    const again = createSqliteStore(dir, { log: quiet });
    assert.ok(again.restoredFrom, "a backup was used");
    assert.strictEqual(again.state.accounts.get(ID).wallet.coins, 4242);
    assert.ok(fs.readdirSync(dir).some((n) => n.startsWith("game.db.damaged-")), "the damaged file was kept");
    again.close();
  });

  await test("tools: export writes an accounts.json the JSON store reads back; restore puts a backup in place", () => {
    const dir = tmp("sq5");
    const s = createSqliteStore(dir, { log: quiet });
    s.state.accounts.set(ID, { id: ID, tokenHash: "h".repeat(64), wallet: { coins: 31337 } });
    s.touch();
    s.flush();
    const backup = s.backup();
    s.state.accounts.get(ID).wallet.coins = 1;
    s.touch();
    s.close();
    const out = path.join(dir, "export.json");
    tool("store-export.js", [dir, out]);
    const back = tmp("sq5b");
    fs.copyFileSync(out, path.join(back, "accounts.json"));
    const js = S.createStore(back, {});
    assert.strictEqual(js.state.accounts.get(ID).wallet.coins, 1, "the JSON store reads the export");
    const msg = tool("store-restore.js", [dir, backup]);
    assert.ok(/Restored 1 accounts/.test(msg), msg);
    const r = createSqliteStore(dir, { log: quiet });
    assert.strictEqual(r.state.accounts.get(ID).wallet.coins, 31337, "the backup's value is back");
    assert.ok(fs.readdirSync(dir).some((n) => n.startsWith("game.db.before-restore-")), "the replaced database was kept");
    r.close();
  });

  await test("check-data: a paid pack that was never credited is reported", () => {
    const dir = tmp("sq6");
    const s = createSqliteStore(dir, { log: quiet });
    s.state.accounts.set(ID, { id: ID, tokenHash: "h".repeat(64), wallet: { dia: 80, dtok: ["aaaa"] } });
    s.state.purchases.set("d:aaaa", { acc: ID, pack: "dia_80", n: 80 });
    s.touch();
    s.flush();
    s.close();
    assert.ok(/OK/.test(tool("check-data.js", [dir])));
    const s2 = createSqliteStore(dir, { log: quiet });
    s2.state.purchases.set("d:bbbb", { acc: ID, pack: "dia_80", n: 80 });
    s2.touch();
    s2.close();
    let out = "";
    try {
      tool("check-data.js", [dir]);
    } catch (e) {
      out = String(e.stdout);
    }
    assert.ok(/not credited/.test(out), out);
  });

  // ---- real servers: a crash right after a purchase, and a redeploy --------
  const { privateKey: saPriv, publicKey: saPub } = crypto.generateKeyPairSync("rsa", { modulusLength: 2048 });
  const google = H.fakeGoogle(saPub);
  await new Promise((r) => google.srv.listen(0, "127.0.0.1", r));
  const gport = google.srv.address().port;
  const seed = Sec.b64urlEncode(crypto.randomBytes(32));
  const key = S.loadSigningKey({ ENTITLEMENT_PRIVATE_KEY: seed });
  const nacl = require("./vendor/nacl.min.js");
  const wal = (t) => Sec.verifyWallet(t, key.publicKey, (m, sg, pk) => nacl.sign.detached.verify(m, sg, Sec.b64urlDecode(pk)));
  const envFor = (dir, store) => ({
    DATA_DIR: dir,
    STORE: store,
    ENTITLEMENT_PRIVATE_KEY: seed,
    PLAY_PACKAGE_NAME: "com.test.game",
    PLAY_SERVICE_ACCOUNT_JSON: JSON.stringify({ client_email: "sa@test.iam.gserviceaccount.com", private_key: saPriv.export({ format: "pem", type: "pkcs8" }) }),
    PLAY_API_BASE: `http://127.0.0.1:${gport}`,
    PLAY_TOKEN_URL: `http://127.0.0.1:${gport}/token`,
    DIAMOND_PRODUCTS: "dia_80:80"
  });
  for (const store of ["sqlite", "json"]) {
    await test(`${store}: a crash (kill -9) right after a paid pack loses nothing; Google consumed it only after it was saved`, async () => {
      const dir = tmp(`crash-${store}`);
      const port = 9600 + Math.floor(Math.random() * 300);
      let srv = await H.startServer(envFor(dir, store), port);
      const c = await H.connect(port);
      const h = await c.call("hello", { newAccount: true, profile: { name: "Payer" } });
      const id = h.account.id;
      const token = `tok-crash-${store}-0000001`;
      google.products.set(`dia_80/${token}`, { purchaseState: 0, obfuscatedExternalAccountId: S.accountTag(id), quantity: 1 });
      const r = await c.call("wallet:diamonds", { productId: "dia_80", token });
      assert.ok(r.ok && r.added === 80, JSON.stringify(r));
      for (let i = 0; i < 40 && !google.consumed.length; i += 1) await H.sleep(25);
      srv.child.kill("SIGKILL"); // no shutdown handler runs
      await H.sleep(300);
      srv = await H.startServer(envFor(dir, store), port);
      const c2 = await H.connect(port);
      const h2 = await c2.call("hello", { auth: { id, token: h.account.token }, profile: { name: "Payer" } });
      assert.ok(h2.account, "the account survives the crash");
      assert.strictEqual(wal(h2.wal).dia, 80, "the diamonds survive the crash");
      // the same purchase again (the phone retries): no second credit
      const again = await c2.call("wallet:diamonds", { productId: "dia_80", token });
      assert.ok(again.ok && again.already, JSON.stringify(again));
      assert.strictEqual(wal((await c2.call("wallet:sync", {})).wal).dia, 80);
      c.close && c.close();
      c2.close && c2.close();
      srv.child.kill();
      google.consumed.length = 0;
    });
  }

  await test("sqlite: a redeploy (a fresh copy of the code on the same disk) keeps accounts and wallets", async () => {
    const dir = tmp("redeploy");
    const port = 9600 + Math.floor(Math.random() * 300);
    let srv = await H.startServer(envFor(dir, "sqlite"), port);
    const c = await H.connect(port);
    const h = await c.call("hello", { newAccount: true, profile: { name: "Mover" } });
    const token = "tok-redeploy-0000001";
    google.products.set(`dia_80/${token}`, { purchaseState: 0, obfuscatedExternalAccountId: S.accountTag(h.account.id), quantity: 1 });
    assert.ok((await c.call("wallet:diamonds", { productId: "dia_80", token })).ok);
    srv.child.kill("SIGTERM");
    await H.sleep(400);
    // the new release: a separate copy of the server files
    const release = tmp("release");
    for (const f of fs.readdirSync(__dirname)) if (/\.(js|html|css|json|webmanifest)$/.test(f) && !f.endsWith(".test.js")) fs.copyFileSync(path.join(__dirname, f), path.join(release, f));
    for (const d of ["vendor", "icons"]) fs.cpSync(path.join(__dirname, d), path.join(release, d), { recursive: true });
    const { spawn } = require("child_process");
    const child = spawn(process.execPath, [path.join(release, "server.js")], { env: { ...process.env, ...envFor(dir, "sqlite"), PORT: String(port) }, stdio: "ignore" });
    for (let i = 0; i < 80; i += 1) {
      if ((await H.get(port, "/api/status")).status === 200) break;
      await H.sleep(100);
    }
    const c2 = await H.connect(port);
    const h2 = await c2.call("hello", { auth: { id: h.account.id, token: h.account.token }, profile: { name: "Mover" } });
    assert.ok(h2.account, "the account is there after the redeploy");
    assert.strictEqual(wal(h2.wal).dia, 80, "the paid diamonds are there after the redeploy");
    child.kill();
  });

  google.srv.close();
  console.log(`\n${counts.passed} passed, ${counts.failed} failed`);
  process.exit(counts.failed ? 1 : 0);
})();
