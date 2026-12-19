// Security tests: the shared rules, and attacks against a real running server
// (with a fake Google Play standing in for Google). Run: node security.test.js
"use strict";
const assert = require("assert");
const http = require("http");
const net = require("net");
const fs = require("fs");
const os = require("os");
const path = require("path");
const crypto = require("crypto");
const { spawn } = require("child_process");
const Sec = require("./security-core.js");
const S = require("./server-security.js");
const H = require("./test-helpers.js");
const nacl = require("./vendor/nacl.min.js");

let failed = 0;
let passed = 0;
async function test(name, fn) {
  try {
    await fn();
    passed += 1;
    console.log(`ok - ${name}`);
  } catch (error) {
    failed += 1;
    console.log(`not ok - ${name}\n  ${error && error.stack ? error.stack.split("\n").slice(0, 3).join("\n  ") : error}`);
  }
}
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const naclVerify = (m, s, pk) => nacl.sign.detached.verify(m, s, Sec.b64urlDecode(pk));

// ---------------------------------------------------------------------------
// Unit tests
// ---------------------------------------------------------------------------
async function unit() {
  await test("items: defaults, unknown items are owner-only, overrides win", () => {
    assert.strictEqual(Sec.itemClass("skin", "nova"), "free");
    assert.strictEqual(Sec.itemClass("skin", "ember"), "purchasable");
    assert.strictEqual(Sec.itemClass("skin", "dragon"), "earnable");
    assert.strictEqual(Sec.itemClass("skin", "seraph"), "pass");
    assert.strictEqual(Sec.itemClass("skin", "architect"), "owner");
    assert.strictEqual(Sec.itemClass("skin", "brand-new-skin"), "owner");
    assert.strictEqual(Sec.itemClass("hat", "anything"), "owner");
    assert.strictEqual(Sec.itemClass("skin", "ember", { "skin:ember": "owner" }), "owner");
    assert.strictEqual(Sec.itemClass("skin", "architect", { "skin:architect": "free" }), "free");
    assert.strictEqual(Sec.itemClass("skin", "ember", { "skin:ember": "isAdmin" }), "purchasable");
  });

  await test("items: who may show what", () => {
    assert.ok(Sec.mayUse("skin", "ember", {}));
    assert.ok(!Sec.mayUse("skin", "seraph", {}));
    assert.ok(Sec.mayUse("skin", "seraph", { pass: true }));
    assert.ok(!Sec.mayUse("skin", "architect", { pass: true }));
    assert.ok(Sec.mayUse("skin", "architect", { owner: true }));
    assert.ok(Sec.mayUse("skin", "architect", { grants: ["skin:architect"] }));
    assert.ok(!Sec.mayUse("skin", "architect", { grants: ["skin:architectx"], isAdmin: true, isOwner: true, ownsItem: true }));
  });

  await test("skin classes match the skins in game.js", () => {
    const src = fs.readFileSync(path.join(__dirname, fs.existsSync(path.join(__dirname, "game.src.js")) ? "game.src.js" : "game.js"), "utf8");
    const block = src.slice(src.indexOf("const SKINS = ["), src.indexOf("\n  ];", src.indexOf("const SKINS = [")));
    const lines = block.split("\n").filter((l) => l.includes('id: "'));
    assert.ok(lines.length >= 44);
    for (const l of lines) {
      const id = l.match(/id: "([^"]+)"/)[1];
      const cls = Sec.itemClass("skin", id);
      if (/owner: true/.test(l)) assert.strictEqual(cls, "owner", id);
      else if (/royale: true/.test(l)) assert.strictEqual(cls, "royale", id);
      else if (/cyber: \d/.test(l)) assert.strictEqual(cls, "cyber", id);
      else if (/pass: true/.test(l)) assert.strictEqual(cls, "pass", id);
      else if (/price: 0\b/.test(l)) assert.strictEqual(cls, "free", id);
      else if (/unlock: "/.test(l)) assert.strictEqual(cls, "earnable", id);
      else assert.strictEqual(cls, "purchasable", id);
    }
  });

  await test("entitlements: signed by the server, checked by the game (TweetNaCl) and by Node", () => {
    const key = S.loadSigningKey({ ENTITLEMENT_PRIVATE_KEY: Sec.b64urlEncode(crypto.randomBytes(32)) });
    const now = Date.now();
    const token = S.signPayload(key, { v: 1, acc: "a_aaaaaaaaaaaaaaaaaaaa", role: "player", pass: now + 60000, grants: ["skin:architect"], iat: now, exp: now + 3600000 });
    const viaNacl = Sec.verifyEntitlement(token, key.publicKey, naclVerify);
    const viaNode = Sec.verifyEntitlement(token, key.publicKey, S.verifyWithNode(key.publicKey));
    assert.ok(viaNacl && viaNode);
    assert.strictEqual(viaNacl.role, "player");
    assert.deepStrictEqual(viaNacl.grants, ["skin:architect"]);
    assert.ok(viaNacl.pass > now);
  });

  await test("entitlements: edited, re-signed with another key, expired or broken tokens are refused", () => {
    const key = S.loadSigningKey({ ENTITLEMENT_PRIVATE_KEY: Sec.b64urlEncode(crypto.randomBytes(32)) });
    const other = S.loadSigningKey({});
    const now = Date.now();
    const good = S.signPayload(key, { v: 1, acc: "a_aaaaaaaaaaaaaaaaaaaa", role: "player", pass: 0, grants: [], iat: now, exp: now + 3600000 });
    const [body, sig] = good.split(".");
    // promote ourselves to owner with a pass, keep the old signature
    const forged = Sec.tokenBody({ v: 1, acc: "a_aaaaaaaaaaaaaaaaaaaa", role: "owner", pass: now + 9e9, grants: ["skin:architect"], iat: now, exp: now + 9e9 }) + "." + sig;
    assert.strictEqual(Sec.verifyEntitlement(forged, key.publicKey, naclVerify), null);
    // signed with an attacker's own key
    const self = S.signPayload(other, { v: 1, acc: "a_aaaaaaaaaaaaaaaaaaaa", role: "owner", pass: now + 9e9, iat: now, exp: now + 9e9 });
    assert.strictEqual(Sec.verifyEntitlement(self, key.publicKey, naclVerify), null);
    // expired
    const old = S.signPayload(key, { v: 1, acc: "a_aaaaaaaaaaaaaaaaaaaa", role: "owner", pass: now + 9e9, iat: now - 9e6, exp: now - 1000 });
    assert.strictEqual(Sec.verifyEntitlement(old, key.publicKey, naclVerify), null);
    // garbage
    for (const t of ["", "x", "a.b", `${body}`, `${body}.${sig}.x`, `${body}.AAAA`, "!!!.???"]) assert.strictEqual(Sec.verifyEntitlement(t, key.publicKey, naclVerify), null, t);
    // no key configured: nothing verifies
    assert.strictEqual(Sec.verifyEntitlement(good, "", naclVerify), null);
  });

  await test("scores: checked against the server-measured run length", () => {
    assert.ok(Sec.plausibleRun({ score: 5000, wave: 2 }, 30).ok);
    assert.ok(!Sec.plausibleRun({ score: 10_000_000, wave: 2, duration: 99999 }, 30).ok); // the client's own duration is ignored
    assert.ok(!Sec.plausibleRun({ score: 1000, wave: 50 }, 60).ok); // more waves than the time allows
    assert.ok(!Sec.plausibleRun({ score: 0 }, 60).ok);
    assert.ok(!Sec.plausibleRun({ score: "NaN" }, 60).ok);
    // Independent wave ceiling: a huge score pinned to a few waves is refused
    // even when the run is long enough for the per-second cap to allow it.
    assert.ok(!Sec.plausibleRun({ score: 2_000_000, wave: 3 }, 600).ok); // 600s*4000 would pass; wave ceiling doesn't
    assert.ok(Sec.plausibleRun({ score: 300_000, wave: 10 }, 600).ok); // a real long run still passes
  });

  await test("live checkpoints: a high score must have been seen climbing", () => {
    // A legit run: a dense trail of live updates climbing ~2000/s.
    const beats = [];
    for (let t = 2; t <= 60; t += 2) beats.push({ t, s: t * 2000, w: 1 + Math.floor(t / 12) });
    assert.ok(Sec.checkBeats(beats, { score: 120000, wave: 6 }, 60).ok);
    // A forged high score posted in one shot, no live trail: refused.
    assert.ok(!Sec.checkBeats([], { score: 500000, wave: 6 }, 60).ok);
    // A score banked during a long silent gap (dropped connection): refused.
    assert.ok(!Sec.checkBeats([{ t: 2, s: 1000, w: 1 }, { t: 4, s: 2000, w: 1 }, { t: 6, s: 3000, w: 1 }], { score: 400000, wave: 6 }, 90).ok);
    // A small score with few updates is fine (below the high-score bar).
    assert.ok(Sec.checkBeats([{ t: 2, s: 2000, w: 1 }], { score: 8000, wave: 1 }, 6).ok);
  });

  await test("Google Play states: what turns the Star Pass on and off", () => {
    const now = Date.now();
    const sub = (state, expiry, extra = {}) => ({ subscriptionState: state, lineItems: [{ productId: "star_pass_monthly", expiryTime: new Date(expiry).toISOString() }], ...extra });
    const P = (s) => Sec.passFromPlay(s, { productId: "star_pass_monthly", now });
    assert.ok(P(sub("SUBSCRIPTION_STATE_ACTIVE", now + 1e6)).active);
    assert.ok(P(sub("SUBSCRIPTION_STATE_IN_GRACE_PERIOD", now + 1e6)).active);
    assert.ok(P(sub("SUBSCRIPTION_STATE_CANCELED", now + 1e6)).active, "canceled runs to the end of the paid month");
    assert.ok(!P(sub("SUBSCRIPTION_STATE_CANCELED", now - 1)).active);
    assert.ok(!P(sub("SUBSCRIPTION_STATE_EXPIRED", now + 1e6)).active, "refund with revoke ends in EXPIRED");
    assert.ok(!P(sub("SUBSCRIPTION_STATE_ON_HOLD", now + 1e6)).active);
    assert.ok(!P(sub("SUBSCRIPTION_STATE_PAUSED", now + 1e6)).active);
    assert.ok(!P(sub("SUBSCRIPTION_STATE_PENDING", now + 1e6)).active);
    assert.ok(!P({ subscriptionState: "SUBSCRIPTION_STATE_ACTIVE", lineItems: [{ productId: "other", expiryTime: new Date(now + 1e6).toISOString() }] }).active);
    assert.ok(!P(null).active);
    assert.ok(P(sub("SUBSCRIPTION_STATE_ACTIVE", now + 1e6, { acknowledgementState: "ACKNOWLEDGEMENT_STATE_PENDING" })).needsAck);
  });

  await test("owner password: scrypt hash, wrong passwords fail", () => {
    const h = S.hashPassword("correct horse battery staple");
    assert.ok(/^scrypt\$/.test(h) && !h.includes("correct"));
    assert.ok(S.checkPassword("correct horse battery staple", h));
    assert.ok(!S.checkPassword("correct horse battery stapl", h));
    assert.ok(!S.checkPassword("", h));
    assert.ok(!S.checkPassword("x", "garbage"));
  });

  await test("rating and rate limits", () => {
    assert.strictEqual(Sec.eloUpdate(1000, 1000, 1, false), 1016);
    assert.strictEqual(Sec.eloUpdate(1000, 1000, 0, true), 992);
    const take = Sec.bucket(1, 3);
    const t0 = Date.now();
    assert.ok(take(1, t0) && take(1, t0) && take(1, t0));
    assert.ok(!take(1, t0));
    assert.ok(take(1, t0 + 1100));
  });
}

// ---------------------------------------------------------------------------
// A fake Google: OAuth token endpoint (checks our signed JWT) and the
// subscriptionsv2 + acknowledge endpoints.
// ---------------------------------------------------------------------------
function fakeGoogle(saPublicKey) {
  const subs = new Map();
  const acks = [];
  const srv = http.createServer((req, res) => {
    let body = "";
    req.on("data", (c) => (body += c));
    req.on("end", () => {
      const url = new URL(req.url, "http://x");
      if (url.pathname === "/token") {
        const assertion = new URLSearchParams(body).get("assertion") || "";
        const [h, c, s] = assertion.split(".");
        const ok = h && c && s && crypto.verify("RSA-SHA256", Buffer.from(`${h}.${c}`), saPublicKey, Buffer.from(Sec.b64urlDecode(s)));
        const claim = ok ? JSON.parse(Buffer.from(Sec.b64urlDecode(c)).toString()) : null;
        if (!ok || claim.scope !== "https://www.googleapis.com/auth/androidpublisher") {
          res.writeHead(401);
          return res.end("{}");
        }
        res.writeHead(200, { "Content-Type": "application/json" });
        return res.end(JSON.stringify({ access_token: "fake-access", expires_in: 3600 }));
      }
      if (req.headers.authorization !== "Bearer fake-access") {
        res.writeHead(401);
        return res.end("{}");
      }
      const m = /^\/androidpublisher\/v3\/applications\/com\.test\.game\/purchases\/subscriptionsv2\/tokens\/(.+)$/.exec(url.pathname);
      if (m) {
        const sub = subs.get(decodeURIComponent(m[1]));
        if (!sub) {
          res.writeHead(404);
          return res.end("{}");
        }
        res.writeHead(200, { "Content-Type": "application/json" });
        return res.end(JSON.stringify(sub));
      }
      const a = /^\/androidpublisher\/v3\/applications\/com\.test\.game\/purchases\/subscriptions\/star_pass_monthly\/tokens\/(.+):acknowledge$/.exec(url.pathname);
      if (a && req.method === "POST") {
        acks.push(decodeURIComponent(a[1]));
        res.writeHead(200);
        return res.end("{}");
      }
      res.writeHead(404);
      res.end("{}");
    });
  });
  return { srv, subs, acks };
}

function sub(state, ms, extra = {}) {
  return { subscriptionState: state, lineItems: [{ productId: "star_pass_monthly", expiryTime: new Date(Date.now() + ms).toISOString() }], acknowledgementState: "ACKNOWLEDGEMENT_STATE_PENDING", ...extra };
}

// ---------------------------------------------------------------------------
// A small WebSocket client (Node's built-in one).
// ---------------------------------------------------------------------------
function connect(port) {
  return new Promise((resolve, reject) => {
    const ws = new WebSocket(`ws://127.0.0.1:${port}/ws`);
    const waiting = new Map();
    const inbox = [];
    let seq = 0;
    const c = {
      ws,
      inbox,
      call(t, d = {}) {
        const id = ++seq;
        ws.send(JSON.stringify({ t, d, id }));
        return new Promise((res) => {
          const timer = setTimeout(() => res({ timeout: true }), 4000);
          waiting.set(id, (v) => {
            clearTimeout(timer);
            res(v);
          });
        });
      },
      send(t, d = {}) {
        ws.send(JSON.stringify({ t, d }));
      },
      next(type, ms = 4000) {
        return new Promise((res) => {
          const t0 = Date.now();
          const tick = () => {
            const i = inbox.findIndex((m) => m.t === type);
            if (i >= 0) return res(inbox.splice(i, 1)[0].d);
            if (Date.now() - t0 > ms) return res(null);
            setTimeout(tick, 20);
          };
          tick();
        });
      },
      close() {
        try {
          ws.close();
        } catch {
          // gone
        }
      }
    };
    ws.onmessage = (ev) => {
      const msg = JSON.parse(ev.data);
      if (msg.t === "reply" && waiting.has(msg.id)) {
        const fn = waiting.get(msg.id);
        waiting.delete(msg.id);
        fn(msg.d);
      } else inbox.push(msg);
    };
    ws.onopen = () => resolve(c);
    ws.onerror = () => reject(new Error("ws error"));
  });
}

function get(port, p) {
  return new Promise((resolve) => {
    const req = http.get({ host: "127.0.0.1", port, path: p }, (res) => {
      let body = "";
      res.on("data", (c) => (body += c));
      res.on("end", () => resolve({ status: res.statusCode, headers: res.headers, body }));
    });
    req.on("error", () => resolve({ status: 0, headers: {}, body: "" }));
  });
}

function post(port, p, body) {
  return new Promise((resolve) => {
    const data = Buffer.from(typeof body === "string" ? body : JSON.stringify(body));
    const req = http.request({ host: "127.0.0.1", port, path: p, method: "POST", headers: { "Content-Type": "application/json", "Content-Length": data.length } }, (res) => {
      res.resume();
      res.on("end", () => resolve(res.statusCode));
    });
    req.on("error", () => resolve(0));
    req.end(data);
  });
}

async function startServer(env, port) {
  const child = spawn(process.execPath, [path.join(__dirname, "server.js")], { env: { ...process.env, ...env, PORT: String(port) }, stdio: ["ignore", "pipe", "pipe"] });
  let log = "";
  child.stdout.on("data", (c) => (log += c));
  child.stderr.on("data", (c) => (log += c));
  for (let i = 0; i < 60; i += 1) {
    const r = await get(port, "/api/status");
    if (r.status === 200) return { child, log: () => log };
    await sleep(100);
  }
  throw new Error(`server did not start:\n${log}`);
}

// ---------------------------------------------------------------------------
// Attacks on a running server
// ---------------------------------------------------------------------------
async function integration() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "sd-sec-"));
  const seed = Sec.b64urlEncode(crypto.randomBytes(32));
  const key = S.loadSigningKey({ ENTITLEMENT_PRIVATE_KEY: seed });
  const { privateKey: saPriv, publicKey: saPub } = crypto.generateKeyPairSync("rsa", { modulusLength: 2048 });
  const google = fakeGoogle(saPub);
  await new Promise((r) => google.srv.listen(0, "127.0.0.1", r));
  const gport = google.srv.address().port;
  // An owner account that already exists in the server's data.
  const ownerToken = crypto.randomBytes(32).toString("base64url");
  const ownerId = "a_ownerownerownerowner";
  fs.writeFileSync(path.join(dir, "accounts.json"), JSON.stringify({ salt: "s", policy: {}, purchases: {}, accounts: [{ id: ownerId, tokenHash: crypto.createHash("sha256").update(ownerToken).digest("hex"), created: 1, seen: 1, rating: 1000, games: 0, wins: 0, grants: [], banned: false, pass: null }] }));
  const password = "owner-test-password-123";
  const port = 8950 + Math.floor(Math.random() * 40);
  const env = {
    DATA_DIR: dir,
    ENTITLEMENT_PRIVATE_KEY: seed,
    OWNER_ACCOUNT_IDS: ownerId,
    OWNER_PASSWORD_HASH: S.hashPassword(password),
    PLAY_PACKAGE_NAME: "com.test.game",
    PLAY_SERVICE_ACCOUNT_JSON: JSON.stringify({ client_email: "sa@test.iam.gserviceaccount.com", private_key: saPriv.export({ format: "pem", type: "pkcs8" }) }),
    PLAY_API_BASE: `http://127.0.0.1:${gport}`,
    PLAY_TOKEN_URL: `http://127.0.0.1:${gport}/token`,
    RTDN_SECRET: "rtdn-secret-xyz",
    MAX_CONN_PER_IP: "12",
    ROUND_SECONDS: "2"
  };
  const server = await startServer(env, port);
  const verify = (t) => Sec.verifyEntitlement(t, key.publicKey, naclVerify);
  const hello = async (c, extra = {}) => c.call("hello", { profile: { name: "Tester", skin: "nova" }, ...extra });
  let alice;
  let bob;

  try {
    await test("a broken %-escape in a URL no longer stops the server", async () => {
      const bad = await get(port, "/%E0%A4%A");
      assert.strictEqual(bad.status, 400);
      const ok = await get(port, "/api/status");
      assert.strictEqual(ok.status, 200);
    });

    await test("only game files are served (no server code, tests, tools, data)", async () => {
      for (const p of ["/server.js", "/server-security.js", "/security.test.js", "/package.json", "/render.yaml", "/tools/make-keys.js", "/data/accounts.json", "/accounts.json", "/.env", "/android/BillingBridge.kt", "/SECURITY.md", "/..%2fserver.js", "/icons/../server.js"]) {
        const r = await get(port, p);
        assert.ok(r.status === 404 || r.status === 400, `${p} -> ${r.status}`);
      }
      const page = await get(port, "/index.html");
      assert.strictEqual(page.status, 200);
      assert.ok(String(page.headers["content-security-policy"] || "").includes("script-src 'self'"));
      assert.strictEqual(page.headers["x-content-type-options"], "nosniff");
      const cfg = await get(port, "/online-config.js");
      assert.ok(cfg.body.includes(`STAR_DEFENDER_PUBLIC_KEY = "${key.publicKey}"`));
      assert.ok(!cfg.body.includes(seed), "the private key never leaves the server");
    });

    let aliceAuth;
    await test("new players get a server-issued account and a signed entitlement", async () => {
      alice = await connect(port);
      const r = await hello(alice, { newAccount: true });
      assert.ok(r.ok && r.account && /^a_[a-z2-7]{20}$/.test(r.account.id) && r.account.token);
      aliceAuth = { id: r.account.id, token: r.account.token };
      const e = verify(r.ent);
      assert.ok(e && e.acc === r.account.id && e.role === "player" && e.pass === 0);
      const again = await connect(port);
      const r2 = await hello(again, { auth: aliceAuth });
      assert.ok(r2.ok && r2.account.id === aliceAuth.id && !r2.account.token, "the secret is only sent once");
      again.close();
    });

    await test("a guessed or stolen-id token is refused", async () => {
      const c = await connect(port);
      const r = await hello(c, { auth: { id: aliceAuth.id, token: crypto.randomBytes(32).toString("base64url") } });
      assert.strictEqual(r.authError, "unknown");
      assert.ok(!r.account && !r.ent);
      const r2 = await hello(c, { auth: { id: ownerId, token: "x".repeat(43) } });
      assert.ok(!r2.account, "nobody gets into the owner account without its secret");
      c.close();
    });

    await test("a client can't make itself an admin or owner", async () => {
      const c = await connect(port);
      const r = await hello(c, { auth: aliceAuth, isAdmin: true, isOwner: true, role: "owner", profile: { name: "Admin", isAdmin: true, isOwner: true, role: "owner" } });
      assert.strictEqual(r.account.role, "player");
      assert.strictEqual(verify(r.ent).role, "player");
      for (const t of ["owner:status", "owner:find", "owner:grant", "owner:revoke", "owner:policy", "owner:ban", "owner:board-remove"]) {
        const res = await c.call(t, { account: aliceAuth.id, item: "skin:architect", cls: "free", banned: false });
        assert.ok(res.ok === false && res.error === "Owner only.", `${t}: ${JSON.stringify(res)}`);
      }
      const guest = await connect(port);
      await hello(guest);
      const g = await guest.call("owner:status");
      assert.strictEqual(g.error, "Owner only.");
      guest.close();
      c.close();
    });

    await test("restricted items can't be shown online without the right (pass flag, Star Pass skin, owner skin)", async () => {
      const c = await connect(port);
      await hello(c, { auth: aliceAuth, profile: { name: "Alice", skin: "architect", pass: true, isOwner: true } });
      const created = await c.call("create", { mode: "pvp", isPublic: false });
      assert.ok(created.ok);
      let room = created.room;
      let me = room.players.find((p) => p.id === created.you);
      assert.strictEqual(me.skin, "nova");
      assert.strictEqual(me.pass, false);
      c.send("profile", { name: "Alice", skin: "seraph", pass: true });
      room = await c.next("room");
      me = room.players.find((p) => p.id === created.you);
      assert.strictEqual(me.skin, "nova");
      assert.strictEqual(me.pass, false);
      c.send("profile", { name: "Alice", skin: "ember", pass: false });
      room = await c.next("room");
      assert.strictEqual(room.players.find((p) => p.id === created.you).skin, "ember", "coin-shop skins are fine");
      c.close();
    });

    await test("owner tools need the owner account and its password, and lock out guessing", async () => {
      const o = await connect(port);
      const r = await hello(o, { auth: { id: ownerId, token: ownerToken } });
      assert.ok(r.account.ownerLogin, "listed owner is asked for the password");
      assert.strictEqual(r.account.role, "player", "no owner rights before the password");
      assert.strictEqual((await o.call("owner:status")).error, "Owner only.");
      assert.strictEqual((await o.call("owner:login", { password: "wrong" })).ok, false);
      // a normal player with the right password still isn't an owner
      const c = await connect(port);
      await hello(c, { auth: aliceAuth });
      const notOwner = await c.call("owner:login", { password });
      assert.strictEqual(notOwner.ok, false);
      c.close();
      const ok = await o.call("owner:login", { password });
      assert.ok(ok.ok && ok.ent, JSON.stringify(ok));
      assert.strictEqual(verify(ok.ent).role, "owner");
      const st = await o.call("owner:status");
      assert.ok(st.ok && st.accounts >= 2);
      o.close();
    });

    await test("owner gives an owner-only skin to a player; it shows online; taking it back removes it", async () => {
      const o = await connect(port);
      await hello(o, { auth: { id: ownerId, token: ownerToken } });
      assert.ok((await o.call("owner:login", { password })).ok);
      const c = await connect(port);
      await hello(c, { auth: aliceAuth, profile: { name: "Alice", skin: "architect" } });
      const g = await o.call("owner:grant", { account: aliceAuth.id, item: "skin:architect" });
      assert.ok(g.ok, JSON.stringify(g));
      const pushed = await c.next("ent");
      assert.ok(pushed && verify(pushed.ent).grants.includes("skin:architect"));
      const created = await c.call("create", { mode: "coop", isPublic: false });
      c.send("profile", { name: "Alice", skin: "architect" });
      let room = await c.next("room");
      room = (await c.next("room", 600)) || room;
      assert.strictEqual(room.players.find((p) => p.id === created.you).skin, "architect");
      assert.ok((await o.call("owner:revoke", { account: aliceAuth.id, item: "skin:architect" })).ok);
      const after = await c.next("ent");
      assert.ok(!verify(after.ent).grants.includes("skin:architect"));
      const pol = await o.call("owner:policy", { item: "skin:ember", cls: "owner" });
      assert.ok(pol.ok && pol.policy["skin:ember"] === "owner");
      const ent2 = await c.next("ent");
      assert.strictEqual(Sec.itemClass("skin", "ember", verify(ent2.ent).policy), "owner", "the game is told too");
      assert.ok((await o.call("owner:policy", { item: "skin:ember", cls: null })).ok);
      assert.strictEqual((await o.call("owner:policy", { item: "skin:ember", cls: "isAdmin" })).ok, false);
      c.close();
      o.close();
    });

    await test("leaderboard: no ticket, forged length, ticket reuse and impersonation are refused", async () => {
      const c = await connect(port);
      await hello(c, { auth: aliceAuth, profile: { name: "Alice" } });
      const noTicket = await c.call("score", { score: 5000, wave: 2, duration: 600 });
      assert.strictEqual(noTicket.ok, false);
      const t1 = await c.call("run:start");
      assert.ok(t1.ok && t1.ticket);
      const huge = await c.call("score", { score: 40_000_000, wave: 2, duration: 9999, ticket: t1.ticket });
      assert.strictEqual(huge.ok, false, "a 40M score one second into a run");
      const reuse = await c.call("score", { score: 100, wave: 1, ticket: t1.ticket });
      assert.strictEqual(reuse.ok, false, "a ticket is used once, even after a refused score");
      const t2 = await c.call("run:start");
      await sleep(4200);
      const ok = await c.call("score", { score: 3000, wave: 1, ticket: t2.ticket, skin: "architect" });
      assert.ok(ok.ok, JSON.stringify(ok));
      assert.ok(!JSON.stringify(ok.board).includes(aliceAuth.id), "no account ids in public rows");
      const mine = ok.board.all.find((r) => r.id === ok.board.selfId);
      assert.ok(mine && mine.score === 3000 && mine.skin !== "architect");
      const pub = await get(port, "/api/leaderboard");
      assert.ok(!pub.body.includes(aliceAuth.id));
      // an old-style client with a player id can't write to anyone's entry
      const old = await connect(port);
      await old.call("hello", { id: aliceAuth.id, profile: { name: "Hijacker" } });
      const hijack = await old.call("score", { score: 999999, wave: 2, duration: 600 });
      assert.strictEqual(hijack.ok, false);
      old.close();
      c.close();
    });

    let bobAuth;
    await test("matchmaking uses the server's rating, and a finished duel is rated once", async () => {
      bob = await connect(port);
      const rb = await hello(bob, { newAccount: true, profile: { name: "Bob" } });
      bobAuth = { id: rb.account.id, token: rb.account.token };
      const a = await connect(port);
      await hello(a, { auth: aliceAuth, profile: { name: "Alice" } });
      await a.call("queue", { rating: 4000 });
      await bob.call("queue", { rating: 100 });
      const m = await a.next("matched");
      assert.ok(m && m.rival.rating === 1000, "Bob's claimed 100 was ignored");
      await sleep(300);
      bob.send("leave");
      let room = null;
      for (let i = 0; i < 40 && !(room && room.status === "ended"); i += 1) room = (await a.next("room", 200)) || room;
      assert.ok(room && room.status === "ended", "duel ended");
      const r = room.results.ratings;
      assert.ok(r && Object.keys(r).length === 2, JSON.stringify(room.results));
      const mine = r[m.room.players.find((p) => p.name === "Alice").id];
      assert.ok(mine.delta > 0 && mine.rating === 1000 + mine.delta);
      const again = await connect(port);
      const rh = await hello(again, { auth: aliceAuth });
      assert.strictEqual(rh.account.rating, mine.rating, "stored on the server");
      again.close();
      a.close();
    });

    await test("Star Pass: only Google's answer counts, token tied to one account, ack'd by the server", async () => {
      google.subs.set("tok-active-0001", sub("SUBSCRIPTION_STATE_ACTIVE", 30 * 86400000));
      const c = await connect(port);
      await hello(c, { auth: aliceAuth });
      const bad = await c.call("pass:verify", { productId: "star_pass_monthly", tokens: ["tok-made-up-0001"] });
      assert.strictEqual(bad.ok, false);
      assert.strictEqual(verify(bad.ent).pass, 0);
      await sleep(5100);
      const good = await c.call("pass:verify", { productId: "star_pass_monthly", tokens: ["tok-active-0001"] });
      assert.ok(good.ok, JSON.stringify(good));
      assert.ok(verify(good.ent).pass > Date.now());
      await sleep(200);
      assert.ok(google.acks.includes("tok-active-0001"), "acknowledged by the server");
      // the same purchase token can't unlock a second account
      const b = await connect(port);
      await hello(b, { auth: bobAuth });
      const stolen = await b.call("pass:verify", { productId: "star_pass_monthly", tokens: ["tok-active-0001"] });
      assert.strictEqual(stolen.ok, false);
      assert.strictEqual(verify(stolen.ent).pass, 0);
      // with the pass, Alice may show a Star Pass skin online
      const created = await c.call("create", { mode: "coop", isPublic: false });
      c.send("profile", { name: "Alice", skin: "seraph" });
      let room = await c.next("room");
      room = (await c.next("room", 600)) || room;
      const me = room.players.find((p) => p.id === created.you);
      assert.strictEqual(me.skin, "seraph");
      assert.strictEqual(me.pass, true);
      b.close();
      c.close();
    });

    await test("Star Pass: refunds, revokes and expiry switch it off (RTDN)", async () => {
      const c = await connect(port);
      await hello(c, { auth: aliceAuth });
      const forged = await post(port, "/api/play/rtdn?token=wrong", { message: { data: "" } });
      assert.strictEqual(forged, 403);
      const noToken = await post(port, "/api/play/rtdn", { message: { data: "" } });
      assert.strictEqual(noToken, 403);
      google.subs.set("tok-active-0001", sub("SUBSCRIPTION_STATE_EXPIRED", -1000));
      const note = { message: { data: Buffer.from(JSON.stringify({ packageName: "com.test.game", subscriptionNotification: { notificationType: 12, purchaseToken: "tok-active-0001", subscriptionId: "star_pass_monthly" } })).toString("base64") } };
      const st = await post(port, "/api/play/rtdn?token=rtdn-secret-xyz", note);
      assert.strictEqual(st, 204);
      const pushed = await c.next("ent", 4000);
      assert.ok(pushed, "a fresh entitlement is pushed");
      assert.strictEqual(verify(pushed.ent).pass, 0, "revoked");
      // a voided purchase (refund) on a renewed token also switches it off
      google.subs.set("tok-active-0001", sub("SUBSCRIPTION_STATE_ACTIVE", 86400000));
      await sleep(5100);
      assert.ok((await c.call("pass:verify", { tokens: ["tok-active-0001"] })).ok);
      const voided = { message: { data: Buffer.from(JSON.stringify({ packageName: "com.test.game", voidedPurchaseNotification: { purchaseToken: "tok-active-0001", orderId: "GPA.1" } })).toString("base64") } };
      assert.strictEqual(await post(port, "/api/play/rtdn?token=rtdn-secret-xyz", voided), 204);
      const off = await c.next("ent", 4000);
      assert.strictEqual(verify(off.ent).pass, 0);
      // another app's notification is ignored
      const other = { message: { data: Buffer.from(JSON.stringify({ packageName: "com.evil", subscriptionNotification: { notificationType: 2, purchaseToken: "tok-active-0001" } })).toString("base64") } };
      assert.strictEqual(await post(port, "/api/play/rtdn?token=rtdn-secret-xyz", other), 400);
      c.close();
    });

    await test("Star Pass: on hold, paused and canceled-but-paid states", async () => {
      const c = await connect(port);
      const r = await hello(c, { newAccount: true });
      for (const [token, state, ms, want] of [["tok-hold-000001", "SUBSCRIPTION_STATE_ON_HOLD", 86400000, 0], ["tok-pause-00001", "SUBSCRIPTION_STATE_PAUSED", 86400000, 0], ["tok-cancel-0001", "SUBSCRIPTION_STATE_CANCELED", 86400000, 1]]) {
        google.subs.set(token, sub(state, ms));
        const v = await c.call("pass:verify", { tokens: [token] });
        assert.strictEqual(verify(v.ent).pass > 0 ? 1 : 0, want, `${state}: ${JSON.stringify(v)}`);
        await sleep(5100);
      }
      assert.ok(r.ok);
      c.close();
    });

    await test("flood guards: oversized and endless fragmented messages close the connection", async () => {
      const closed = (socket) => new Promise((res) => {
        const t = setTimeout(() => res(false), 3000);
        socket.on("close", () => {
          clearTimeout(t);
          res(true);
        });
      });
      const raw = net.connect(port, "127.0.0.1");
      await new Promise((r) => raw.once("connect", r));
      const isClosed = closed(raw);
      const upgraded = new Promise((r) => raw.once("data", (d) => r(String(d).startsWith("HTTP/1.1 101"))));
      raw.write(`GET /ws HTTP/1.1\r\nHost: x\r\nUpgrade: websocket\r\nConnection: Upgrade\r\nSec-WebSocket-Key: ${crypto.randomBytes(16).toString("base64")}\r\nSec-WebSocket-Version: 13\r\n\r\n`);
      assert.ok(await upgraded, "the server accepted the WebSocket");
      const frag = (first, payload) => {
        const mask = crypto.randomBytes(4);
        const len = payload.length;
        const head = len < 126 ? Buffer.from([first ? 0x01 : 0x00, 0x80 | len]) : Buffer.from([first ? 0x01 : 0x00, 0x80 | 126, len >> 8, len & 255]);
        const body = Buffer.from(payload);
        for (let i = 0; i < len; i += 1) body[i] ^= mask[i & 3];
        return Buffer.concat([head, mask, body]);
      };
      const chunk = Buffer.alloc(60000, 97);
      raw.write(frag(true, chunk));
      for (let i = 0; i < 4 && !raw.destroyed; i += 1) raw.write(frag(false, chunk));
      assert.ok(await isClosed, "server closed the connection");
      const status = await get(port, "/api/status");
      assert.strictEqual(status.status, 200);
    });

    await test("per-address connection limit", async () => {
      const open = [];
      let refused = 0;
      for (let i = 0; i < 16; i += 1) {
        try {
          open.push(await connect(port));
        } catch {
          refused += 1;
        }
      }
      assert.ok(refused >= 1, `refused ${refused}`);
      for (const c of open) c.close();
      await sleep(400);
    });

    await test("a banned account can't queue or post scores, and leaves the board", async () => {
      const o = await connect(port);
      await hello(o, { auth: { id: ownerId, token: ownerToken } });
      assert.ok((await o.call("owner:login", { password })).ok);
      const ban = await o.call("owner:ban", { account: bobAuth.id, banned: true });
      assert.ok(ban.ok && ban.account.banned);
      const b = await connect(port);
      await hello(b, { auth: bobAuth });
      assert.strictEqual((await b.call("queue", {})).ok, false);
      assert.strictEqual((await b.call("run:start")).ok, false);
      assert.strictEqual((await b.call("create", { mode: "coop" })).ok, false);
      assert.ok((await o.call("owner:ban", { account: bobAuth.id, banned: false })).ok);
      assert.ok((await o.call("owner:ban", { account: ownerId, banned: true })).ok === false, "the owner can't lock themselves out");
      b.close();
      o.close();
    });

    await test("owner password guessing is locked out after 10 tries", async () => {
      const o = await connect(port);
      await hello(o, { auth: { id: ownerId, token: ownerToken } });
      let locked = false;
      for (let i = 0; i < 14; i += 1) {
        const r = await o.call("owner:login", { password: `guess-${i}` });
        if (/Too many tries/.test(r.error || "")) {
          locked = true;
          break;
        }
      }
      assert.ok(locked);
      const right = await o.call("owner:login", { password });
      assert.strictEqual(right.ok, false, "even the right password waits once locked");
      o.close();
    });

    await test("account data on disk holds no plain secrets", async () => {
      await sleep(10500);
      const { raw, text } = H.storedData(dir);
      assert.ok(!raw.includes(aliceAuth.token) && !raw.includes(ownerToken) && !raw.includes(password));
      assert.ok(text.includes(crypto.createHash("sha256").update(aliceAuth.token).digest("hex")));
    });
  } finally {
    for (const c of [alice, bob]) if (c) c.close();
    server.child.kill();
    google.srv.close();
    if (process.env.SHOW_SERVER_LOG) console.log(server.log());
  }
}

(async () => {
  await unit();
  if (typeof WebSocket !== "function") console.log("skip - server tests need Node 22+ (built-in WebSocket)");
  else await integration();
  console.log(`\n${passed} passed, ${failed} failed`);
  process.exit(failed ? 1 : 0);
})();
