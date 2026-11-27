// The Turso store (server-store-turso.js): player data in a hosted database
// over HTTPS, for free hosting without a disk. Runs against tools/fake-turso.js
// (Turso's HTTP API in front of real SQLite). Run: node turso.test.js
"use strict";
const assert = require("assert");
const fs = require("fs");
const os = require("os");
const path = require("path");
const crypto = require("crypto");
const H = require("./test-helpers.js");
const { startFakeTurso } = require("./tools/fake-turso.js");
const { createTursoStore } = require("./server-store-turso.js");

const { test, counts } = H.makeTest();
const { sleep, connect } = H;
const TOKEN = "fake-turso-token-0123456789abcdef";
const quiet = { log() {}, error() {} };
// a valid, unique account id for each n (a_ + 20 letters)
const acc = (n, extra = {}) => ({ id: `a_${crypto.createHash("sha256").update(String(n)).digest("hex").slice(0, 20).replace(/[0-9]/g, (d) => "ghijklmnop"[d])}`, tokenHash: "x", coins: n, ...extra });

(async () => {
  const t = await startFakeTurso({ token: TOKEN });
  const env = { TURSO_DATABASE_URL: t.url, TURSO_AUTH_TOKEN: TOKEN };
  const open = (o = {}) => createTursoStore(env, { allowHttp: true, log: quiet, ...o });

  await test("turso: an empty database is set up and loads; settings for a real https URL are checked", async () => {
    const s = open();
    await s.ready;
    assert.strictEqual(s.kind, "turso");
    assert.strictEqual(s.state.accounts.size, 0);
    assert.ok(/^[0-9a-f]{32}$/.test(s.state.salt), "a salt is made and saved");
    assert.throws(() => createTursoStore({ TURSO_DATABASE_URL: "http://evil.example", TURSO_AUTH_TOKEN: TOKEN }), /TURSO_DATABASE_URL/);
    assert.throws(() => createTursoStore({ TURSO_DATABASE_URL: "https://db-org.turso.io", TURSO_AUTH_TOKEN: "" }), /TURSO_AUTH_TOKEN/);
    const ok = createTursoStore({ TURSO_DATABASE_URL: "libsql://game-vivek.turso.io", TURSO_AUTH_TOKEN: TOKEN }, { log: quiet, tries: 1, fetch: async () => ({ ok: false, status: 503 }) });
    assert.strictEqual(ok.file, "game-vivek.turso.io", "libsql:// is accepted as https://");
    await ok.ready.catch(() => {});
  });

  await test("turso: saves write only what changed, and a fresh start (a wiped host) loads everything back", async () => {
    const s = open();
    await s.ready;
    s.state.accounts.set(acc(1).id, acc(1));
    s.state.accounts.set(acc(2).id, acc(2));
    s.state.purchases.set("tok-1", { acc: acc(1).id, kind: "pack" });
    s.state.policy.someItem = "pass";
    s.state.extra.board = { saved: 1, entries: [{ id: acc(1).id, best: 999 }] };
    s.touch();
    assert.strictEqual(await s.save(), true);
    const w1 = t.writes;
    s.touch();
    assert.strictEqual(await s.save(), true);
    assert.strictEqual(t.writes, w1, "nothing changed: nothing written");
    s.state.accounts.get(acc(2).id).coins = 222;
    s.touch();
    await s.save();
    assert.strictEqual(t.writes - w1, 1, "one changed account: one row written");
    const again = open();
    await again.ready;
    assert.strictEqual(again.state.accounts.size, 2);
    assert.strictEqual(again.state.accounts.get(acc(2).id).coins, 222);
    assert.strictEqual(again.state.purchases.get("tok-1").acc, acc(1).id);
    assert.strictEqual(again.state.policy.someItem, "pass");
    assert.strictEqual(again.state.salt, s.state.salt);
    assert.strictEqual(again.state.extra.board.entries[0].best, 999, "the leaderboard survives too");
  });

  await test("turso: deleting an account deletes its row", async () => {
    const s = open();
    await s.ready;
    s.state.accounts.delete(acc(1).id);
    s.touch();
    await s.save();
    const again = open();
    await again.ready;
    assert.ok(!again.state.accounts.has(acc(1).id) && again.state.accounts.has(acc(2).id));
  });

  await test("turso: a save is all or nothing; a failed save writes nothing and is retried by the next one", async () => {
    const s = open();
    await s.ready;
    s.state.accounts.set(acc(3).id, acc(3));
    s.state.accounts.set(acc(4).id, acc(4));
    s.state.purchases.set("tok-2", { acc: acc(3).id });
    t.failSql = /INSERT INTO purchases/; // fails after the accounts were inserted
    s.touch();
    assert.strictEqual(await s.save(), false);
    t.failSql = null;
    const mid = open();
    await mid.ready;
    assert.ok(!mid.state.accounts.has(acc(3).id) && !mid.state.purchases.has("tok-2"), "rolled back: none of it was kept");
    assert.strictEqual(await s.save(), true, "the next save writes it all");
    const after = open();
    await after.ready;
    assert.ok(after.state.accounts.has(acc(3).id) && after.state.accounts.has(acc(4).id) && after.state.purchases.has("tok-2"));
  });

  await test("turso: database unreachable during a save: false, then saved once it is back", async () => {
    const s = open();
    await s.ready;
    s.state.accounts.get(acc(4).id).coins = 4444;
    s.touch();
    t.down = true;
    assert.strictEqual(await s.save(), false);
    t.down = false;
    assert.strictEqual(await s.save(), true);
    const after = open();
    await after.ready;
    assert.strictEqual(after.state.accounts.get(acc(4).id).coins, 4444);
  });

  await test("turso: saves that overlap run one after another and nothing is lost", async () => {
    const s = open();
    await s.ready;
    const runs = [];
    for (let i = 0; i < 6; i += 1) {
      s.state.accounts.set(acc(100 + i).id, acc(100 + i));
      s.touch();
      runs.push(s.save());
    }
    assert.ok((await Promise.all(runs)).every(Boolean));
    const after = open();
    await after.ready;
    for (let i = 0; i < 6; i += 1) assert.ok(after.state.accounts.has(acc(100 + i).id));
  });

  await test("turso: a big change (900 accounts) is written in chunks", async () => {
    const s = open();
    await s.ready;
    for (let i = 0; i < 900; i += 1) s.state.accounts.set(acc(1000 + i).id, acc(1000 + i));
    s.touch();
    assert.strictEqual(await s.flush(), true);
    const after = open();
    await after.ready;
    assert.ok(after.state.accounts.size >= 900);
  });

  await test("turso: a wrong token or a database that stays down: start-up fails with a clear message (the server then exits)", async () => {
    const bad = createTursoStore({ ...env, TURSO_AUTH_TOKEN: "wrong-token-0123456789abcdef" }, { allowHttp: true, log: quiet, tries: 1 });
    await assert.rejects(bad.ready, /refused the token/);
    t.down = true;
    const down = open({ tries: 2 });
    await assert.rejects(down.ready, /could not be loaded/);
    t.down = false;
  });

  await test("turso: the database is down at start, then comes back: the store waits and loads", async () => {
    t.down = true;
    const s = open({ tries: 5 });
    setTimeout(() => (t.down = false), 2500);
    await s.ready;
    assert.ok(s.state.accounts.size > 0);
  });

  // ---- the real server on top of it ------------------------------------------
  await test("e2e: server on Turso: a pilot and its server wallet survive a restart on a wiped host; the leaderboard is saved in the database", async () => {
    const port = 9800 + Math.floor(Math.random() * 50);
    const seed = require("./security-core.js").b64urlEncode(crypto.randomBytes(32));
    const mk = () => ({ DATA_DIR: fs.mkdtempSync(path.join(os.tmpdir(), "sd-turso-")), STORE: "turso", TURSO_DATABASE_URL: t.url, TURSO_AUTH_TOKEN: TOKEN, TURSO_ALLOW_LOCAL: "1", ENTITLEMENT_PRIVATE_KEY: seed, MAX_CONN_PER_IP: "100", NEW_ACCOUNTS_PER_IP_HOUR: "100" });
    let server = await H.startServer(mk(), port);
    let id;
    let token;
    try {
      const c = await connect(port);
      const h = await c.call("hello", { newAccount: true, profile: { name: "Persist" } });
      id = h.account.id;
      token = h.account.token;
      await c.call("wallet:sync", { events: [{ id: `ev-${crypto.randomBytes(6).toString("hex")}`, at: Date.now(), k: "earn", src: "run", n: 1500 }] });
      await sleep(300);
    } finally {
      server.child.kill("SIGTERM"); // Render stops the service: it saves first
      await new Promise((r) => server.child.once("exit", r));
    }
    const boardRow = t.db.prepare("SELECT v FROM kv WHERE k = 'x:board'").get();
    assert.ok(boardRow && Array.isArray(JSON.parse(boardRow.v).entries), "the leaderboard was saved in the database on shutdown");
    server = await H.startServer(mk(), port); // new empty DATA_DIR = the free host wiped its files
    try {
      const c = await connect(port);
      const back = await c.call("hello", { auth: { id, token }, newAccount: false });
      assert.strictEqual(back.account && back.account.id, id, "the same pilot signs back in");
      const Sec = require("./security-core.js");
      const nacl = require("./vendor/nacl.min.js");
      const S = require("./server-security.js");
      const key = S.loadSigningKey({ ENTITLEMENT_PRIVATE_KEY: seed });
      const w = Sec.verifyWallet(back.wal, key.publicKey, (m, s, pk) => nacl.sign.detached.verify(m, s, Sec.b64urlDecode(pk)));
      assert.strictEqual(w.coins, 1500, "server wallet kept");
    } finally {
      server.child.kill("SIGTERM");
      await new Promise((r) => server.child.once("exit", r));
    }
  });

  await test("e2e: the server lets nobody in until the database has loaded", async () => {
    const port = 9860 + Math.floor(Math.random() * 30);
    t.down = true;
    const { spawn } = require("child_process");
    const child = spawn(process.execPath, ["server.js"], { cwd: __dirname, env: { ...process.env, PORT: String(port), DATA_DIR: fs.mkdtempSync(path.join(os.tmpdir(), "sd-turso-")), STORE: "turso", TURSO_DATABASE_URL: t.url, TURSO_AUTH_TOKEN: TOKEN, TURSO_ALLOW_LOCAL: "1" }, stdio: "ignore" });
    try {
      await sleep(2500);
      const before = await fetch(`http://127.0.0.1:${port}/api/status`).then(() => "up").catch(() => "closed");
      assert.strictEqual(before, "closed", "not listening while the database is down");
      t.down = false;
      let after = "closed";
      for (let i = 0; i < 30 && after !== "up"; i += 1) {
        await sleep(1000);
        after = await fetch(`http://127.0.0.1:${port}/api/status`).then((r) => (r.ok ? "up" : "closed")).catch(() => "closed");
      }
      assert.strictEqual(after, "up", "listening once it loaded");
    } finally {
      t.down = false;
      child.kill("SIGTERM");
    }
  });

  await t.close();
  console.log(`\n${counts.passed} passed, ${counts.failed} failed`);
  process.exit(counts.failed ? 1 : 0);
})();
