// Facebook Login and account linking for Rocket Guardian: the server's check
// of Facebook access tokens (against a stand-in for Meta's Graph API that
// behaves like the real one), first login, login on another phone, guest
// upgrade, linking Google + Facebook to one pilot, conflicts, unlinking,
// expired sessions, logout and switching, deletion, and requests that must be
// refused. Run: node facebook.test.js
"use strict";
const assert = require("assert");
const fs = require("fs");
const os = require("os");
const path = require("path");
const http = require("http");
const crypto = require("crypto");
const Sec = require("./security-core.js");
const S = require("./server-security.js");
const nacl = require("./vendor/nacl.min.js");
const H = require("./test-helpers.js");
const { createFacebookVerifier } = require("./server-auth.js");

const { test, counts } = H.makeTest();
const { sleep, connect } = H;
const APP_ID = "123456789012345";
const APP_SECRET = "test-app-secret-0123456789abcdef";
const CLIENT = "test-web-client.apps.googleusercontent.com";

// ---- a stand-in for Meta's Graph API ------------------------------------
// tokens: access token -> { user, name, app, valid, exp }
const tokens = new Map();
let graphDown = false;
let graphCalls = 0;
const graph = http.createServer((req, res) => {
  graphCalls += 1;
  const u = new URL(req.url, "http://x");
  const send = (code, body) => {
    res.writeHead(code, { "Content-Type": "application/json" });
    res.end(JSON.stringify(body));
  };
  if (graphDown) return send(503, { error: { message: "down" } });
  if (u.pathname.endsWith("/debug_token")) {
    if (u.searchParams.get("access_token") !== `${APP_ID}|${APP_SECRET}`) return send(400, { error: { message: "bad app token" } });
    const t = tokens.get(u.searchParams.get("input_token"));
    if (!t) return send(200, { data: { is_valid: false, error: { message: "Invalid OAuth access token." } } });
    return send(200, { data: { app_id: t.app || APP_ID, type: "USER", application: "Rocket Guardian", expires_at: t.exp, is_valid: t.valid !== false, user_id: t.user, scopes: ["public_profile"] } });
  }
  if (u.pathname.endsWith("/me")) {
    const tok = u.searchParams.get("access_token");
    const t = tokens.get(tok);
    const proof = crypto.createHmac("sha256", APP_SECRET).update(String(tok)).digest("hex");
    if (!t) return send(400, { error: { message: "Invalid OAuth access token." } });
    if (u.searchParams.get("appsecret_proof") !== proof) return send(400, { error: { message: "Invalid appsecret_proof" } });
    return send(200, { id: t.user, name: t.name });
  }
  send(404, {});
});
function fbToken(user, extra = {}) {
  const tok = `EAAG${crypto.randomBytes(24).toString("hex")}`;
  tokens.set(tok, { user, name: `Pilot ${user}`, exp: Math.floor(Date.now() / 1000) + 3600, ...extra });
  return tok;
}

// ---- a stand-in for Google's sign-in keys (for linking tests) -------------
const gkey = crypto.generateKeyPairSync("rsa", { modulusLength: 2048 });
const jwk = { ...gkey.publicKey.export({ format: "jwk" }), kid: "k1", alg: "RS256", use: "sig" };
const certs = http.createServer((req, res) => {
  res.writeHead(200, { "Content-Type": "application/json", "Cache-Control": "max-age=3600" });
  res.end(JSON.stringify({ keys: [jwk] }));
});
const b64 = (o) => Buffer.from(JSON.stringify(o)).toString("base64url");
function idToken(claims) {
  const now = Math.floor(Date.now() / 1000);
  const data = `${b64({ alg: "RS256", kid: "k1", typ: "JWT" })}.${b64({ iss: "https://accounts.google.com", aud: CLIENT, email: "g@example.com", email_verified: true, iat: now, exp: now + 3600, ...claims })}`;
  return `${data}.${crypto.sign("RSA-SHA256", Buffer.from(data), gkey.privateKey).toString("base64url")}`;
}

(async () => {
  await new Promise((r) => graph.listen(0, "127.0.0.1", r));
  await new Promise((r) => certs.listen(0, "127.0.0.1", r));
  const graphUrl = `http://127.0.0.1:${graph.address().port}/v21.0`;
  const certsUrl = `http://127.0.0.1:${certs.address().port}/certs`;

  // ======================================================================
  // Unit: Facebook access token checks
  // ======================================================================
  const V = createFacebookVerifier({ FACEBOOK_APP_ID: APP_ID, FACEBOOK_APP_SECRET: APP_SECRET, FACEBOOK_GRAPH_URL: graphUrl });
  await test("facebook: a valid token for this app is accepted; the player is its app-scoped user id", async () => {
    const r = await V.verify(fbToken("5551001"));
    assert.ok(r.ok && r.id === "5551001" && r.name === "Pilot 5551001", JSON.stringify(r));
  });
  await test("facebook: tokens for another app, expired, revoked, unknown or malformed tokens are refused", async () => {
    assert.strictEqual((await V.verify(fbToken("1", { app: "999999999" }))).reason, "audience", "another app's token");
    assert.strictEqual((await V.verify(fbToken("2", { valid: false }))).reason, "expired", "revoked / logged out");
    assert.strictEqual((await V.verify(fbToken("3", { exp: Math.floor(Date.now() / 1000) - 10 }))).reason, "expired", "past expiry");
    assert.ok(!(await V.verify("EAAGunknown-token-0000000000")).ok, "unknown token");
    for (const bad of ["", "short", "x".repeat(2000), "has spaces in it 1234567890", "<script>alert(1)</script>"]) assert.ok(!(await V.verify(bad)).ok, bad.slice(0, 20));
  });
  await test("facebook: Meta unreachable is reported as a network problem, not a bad login", async () => {
    graphDown = true;
    try {
      assert.strictEqual((await V.verify(fbToken("4"))).reason, "network");
    } finally {
      graphDown = false;
    }
  });
  await test("facebook: switched off without FACEBOOK_APP_ID and FACEBOOK_APP_SECRET; no network call is made", async () => {
    const before = graphCalls;
    const off = createFacebookVerifier({ FACEBOOK_GRAPH_URL: graphUrl });
    assert.ok(!off.configured && !off.appId);
    assert.strictEqual((await off.verify(fbToken("5"))).reason, "not configured");
    assert.strictEqual(graphCalls, before);
  });

  // ======================================================================
  // End to end: a real server
  // ======================================================================
  const seed = Sec.b64urlEncode(crypto.randomBytes(32));
  const key = S.loadSigningKey({ ENTITLEMENT_PRIVATE_KEY: seed });
  const naclVerify = (m, s, pk) => nacl.sign.detached.verify(m, s, Sec.b64urlDecode(pk));
  const wal = (t) => Sec.verifyWallet(t, key.publicKey, naclVerify);
  const port = 9700 + Math.floor(Math.random() * 40);
  const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), "sd-fb-"));
  const env = {
    DATA_DIR: dataDir,
    ENTITLEMENT_PRIVATE_KEY: seed,
    GOOGLE_CLIENT_IDS: CLIENT,
    GOOGLE_OIDC_CERTS_URL: certsUrl,
    FACEBOOK_APP_ID: APP_ID,
    FACEBOOK_APP_SECRET: APP_SECRET,
    FACEBOOK_GRAPH_URL: graphUrl,
    MAX_CONN_PER_IP: "200",
    NEW_ACCOUNTS_PER_IP_HOUR: "100"
  };
  const server = await H.startServer(env, port);
  const pace = async (c, t, d) => {
    for (let i = 0; i < 30; i += 1) {
      const r = await c.call(t, d);
      if (!(r && r.ok === false && /slow down/i.test(String(r.error)))) return r;
      await sleep(700);
    }
    return { ok: false, error: "rate limited" };
  };
  const fb = (c, user, intent, extra) => pace(c, "auth:facebook", { accessToken: fbToken(user, extra), intent });
  const google = async (c, sub, intent) => {
    const n = await pace(c, "auth:nonce", {});
    return pace(c, "auth:google", { idToken: idToken({ sub, nonce: n.nonce }), intent });
  };
  const guest = async (name) => {
    const c = await connect(port);
    const r = await c.call("hello", { newAccount: true, profile: { name } });
    return { c, id: r.account.id, token: r.account.token, r };
  };
  const fresh = async () => {
    const c = await connect(port);
    await c.call("hello", { newAccount: false });
    return c;
  };
  const earn = (c, n) => c.call("wallet:sync", { events: [{ id: `ev-${crypto.randomBytes(6).toString("hex")}`, at: Date.now(), k: "earn", src: "run", n }] });

  try {
    await test("e2e: the server tells the game Facebook login is available (public app id only, never the secret)", async () => {
      const g = await guest("Hi");
      assert.strictEqual(g.r.facebookAppId, APP_ID);
      assert.ok(g.r.features.includes("facebook") && g.r.features.includes("link"));
      assert.ok(!JSON.stringify(g.r).includes(APP_SECRET));
    });

    let fay = null;
    await test("e2e: first-time Facebook login makes one pilot; logging in again on another phone loads the same pilot (no duplicate)", async () => {
      const r = await fb(await fresh(), "7000001");
      assert.ok(r.ok && r.how === "created" && r.account.google.facebook.linked && r.account.google.facebook.name === "Pilot 7000001", JSON.stringify(r));
      fay = { id: r.account.id };
      const again = await fb(await fresh(), "7000001");
      assert.ok(again.ok && again.how === "switched" && again.account.id === fay.id, JSON.stringify(again));
    });

    await test("e2e: guest upgrade: a guest with progress logs in with Facebook: same pilot id, coins kept", async () => {
      const g = await guest("Upgrader");
      await earn(g.c, 1800);
      const r = await fb(g.c, "7000002");
      assert.ok(r.ok && r.how === "linked" && r.account.id === g.id, JSON.stringify(r));
      assert.strictEqual(wal(r.wal).coins, 1800);
    });

    let both = null;
    await test("e2e: one pilot, two sign-ins: a Google pilot links Facebook from the Account screen; either one loads it anywhere", async () => {
      const c = await fresh();
      const g = await google(c, "g-sub-both");
      assert.ok(g.ok && g.how === "created");
      await earn(c, 4200);
      const l = await fb(c, "7000003", "link");
      assert.ok(l.ok && l.how === "linked" && l.account.id === g.account.id && l.account.google.linked && l.account.google.facebook.linked, JSON.stringify(l));
      both = g.account.id;
      const viaFb = await fb(await fresh(), "7000003");
      const viaG = await google(await fresh(), "g-sub-both");
      assert.ok(viaFb.account.id === both && viaG.account.id === both);
      assert.strictEqual(wal(viaFb.wal).coins, 4200);
    });

    await test("e2e: linking a Facebook account that already has its own pilot is refused; neither pilot changes", async () => {
      const c = await fresh();
      const g = await google(c, "g-sub-other");
      const r = await fb(c, "7000001", "link"); // belongs to fay
      assert.ok(!r.ok && r.taken && /another pilot/.test(r.error), JSON.stringify(r));
      const who = await pace(c, "wallet:sync", {});
      assert.strictEqual(wal(who.wal).acc, g.account.id, "still the same pilot");
      assert.strictEqual((await fb(await fresh(), "7000001")).account.id, fay.id, "fay unchanged");
    });

    await test("e2e: conflict: a guest with progress logs in with a Facebook account that has a pilot: the player chooses, nothing is merged or lost", async () => {
      const g = await guest("Torn");
      await earn(g.c, 650);
      const r = await fb(g.c, "7000003");
      assert.ok(!r.ok && r.conflict && r.provider === "facebook" && r.google.coins === 4200 && r.guest.coins === 650, JSON.stringify(r));
      const keep = await pace(g.c, "auth:confirm", { choice: "keep" });
      assert.ok(keep.ok && keep.kept);
      assert.strictEqual(wal((await pace(g.c, "wallet:sync", {})).wal).acc, g.id);
      await fb(g.c, "7000003");
      const sw = await pace(g.c, "auth:confirm", { choice: "switch" });
      assert.ok(sw.ok && sw.account.id === both && wal(sw.wal).coins === 4200, JSON.stringify(sw));
      const back = await (await connect(port)).call("hello", { auth: { id: g.id, token: g.token }, newAccount: false });
      assert.strictEqual(wal(back.wal).coins, 650, "the guest is still safe under its recovery code");
    });

    await test("e2e: unlinking: refused while it is the only sign-in method; allowed when another remains", async () => {
      const c = await fresh();
      await fb(c, "7000004");
      const only = await pace(c, "auth:unlink", { provider: "facebook" });
      assert.ok(!only.ok && /another sign-in/.test(only.error), JSON.stringify(only));
      const c2 = await fresh();
      await fb(c2, "7000003"); // the Google + Facebook pilot
      const u = await pace(c2, "auth:unlink", { provider: "facebook" });
      assert.ok(u.ok && !u.account.google.facebook.linked && u.account.google.linked, JSON.stringify(u));
      const viaFb = await fb(await fresh(), "7000003");
      assert.ok(viaFb.ok && viaFb.account.id !== both, "that Facebook account no longer opens the pilot");
      const viaG = await google(await fresh(), "g-sub-both");
      assert.strictEqual(viaG.account.id, both, "Google still does");
    });

    await test("e2e: an expired or revoked Facebook session gets a clear message and changes nothing", async () => {
      const g = await guest("Stale");
      const r = await fb(g.c, "7000005", "signin", { valid: false });
      assert.ok(!r.ok && r.reason === "expired" && /expired/.test(r.error), JSON.stringify(r));
      assert.strictEqual(wal((await pace(g.c, "wallet:sync", {})).wal).acc, g.id);
    });

    await test("e2e: logout and account switching: log out of the Facebook pilot, then a different Facebook account loads its own pilot", async () => {
      const c = await fresh();
      const a = await fb(c, "7000001");
      const out = await pace(c, "auth:logout", { sid: a.account.session.sid });
      assert.ok(out.ok);
      const r = await fb(c, "7000002");
      assert.ok(r.ok && r.account.id !== a.account.id);
      const old = await (await connect(port)).call("hello", { auth: { id: a.account.id, sid: a.account.session.sid, refresh: a.account.session.refresh }, newAccount: false });
      assert.ok(!old.account || old.account.id !== a.account.id, "the logged-out session can't come back");
    });

    await test("e2e: account deletion removes the Facebook link: the same Facebook account afterwards starts a brand-new pilot", async () => {
      const c = await fresh();
      const a = await fb(c, "7000006");
      await earn(c, 300);
      const del = await pace(c, "account:delete", { confirm: "DELETE" });
      assert.ok(del.ok, JSON.stringify(del));
      const r = await fb(await fresh(), "7000006");
      assert.ok(r.ok && r.how === "created" && r.account.id !== a.account.id);
      assert.strictEqual(wal(r.wal).coins || 0, 0);
    });

    await test("e2e: unauthorized requests are refused: unlink or link with no pilot, reading another pilot's cloud save", async () => {
      const c = await connect(port);
      await c.call("hello", { newAccount: false });
      assert.ok(!(await pace(c, "auth:unlink", { provider: "google" })).ok);
      assert.ok(!(await fb(c, "7000007", "link")).ok);
      const g = await guest("Mine");
      await pace(g.c, "cloud:put", { base: 0, data: { v: 1, at: Date.now(), xp: 10 } });
      const spy = await guest("Spy");
      const got = await pace(spy.c, "cloud:get", { id: g.id });
      assert.ok(!got.data || got.data.xp !== 10, "a pilot only ever reads its own cloud save");
      const none = await fresh();
      assert.ok(!(await pace(none, "cloud:get", {})).ok, "no pilot, no cloud save");
    });

    await test("e2e: rate limit: a burst of Facebook logins is slowed down", async () => {
      const c = await fresh();
      let slowed = false;
      for (let i = 0; i < 25 && !slowed; i += 1) {
        const r = await c.call("auth:facebook", { accessToken: "EAAGnot-a-real-token-000000000" });
        if (r && /slow down/i.test(String(r.error))) slowed = true;
      }
      assert.ok(slowed);
    });

    await test("e2e: no Facebook access token, app secret or user id is ever written to the server's data", async () => {
      const tok = fbToken("7000099");
      const r = await pace(await fresh(), "auth:facebook", { accessToken: tok });
      assert.ok(r.ok);
      await sleep(1500); // the store writes in the background
      const { raw, text } = H.storedData(dataDir);
      for (const secret of [tok, APP_SECRET, "7000099", "7000001"]) {
        assert.ok(!raw.includes(secret) && !text.includes(secret), `stored: ${secret.slice(0, 12)}`);
      }
    });

    await test("e2e: Facebook login switched off on the server: a clear message, guests and Google still work", async () => {
      const p2 = port + 50;
      const s2 = await H.startServer({ DATA_DIR: fs.mkdtempSync(path.join(os.tmpdir(), "sd-fb2-")), ENTITLEMENT_PRIVATE_KEY: seed }, p2);
      try {
        const c = await connect(p2);
        const h = await c.call("hello", { newAccount: true });
        assert.ok(h.account && !h.facebookAppId);
        const r = await c.call("auth:facebook", { accessToken: fbToken("1") });
        assert.ok(!r.ok && /isn't set up/.test(r.error));
      } finally {
        s2.child.kill();
      }
    });
  } finally {
    try {
      server.child.kill();
    } catch {
      // already stopped
    }
    graph.close();
    certs.close();
  }
  console.log(`\n${counts.passed} passed, ${counts.failed} failed`);
  process.exit(counts.failed ? 1 : 0);
})();
