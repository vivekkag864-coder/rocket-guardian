// Sign-in tests: Google ID token checks, device sessions (access + rotating
// refresh tokens), guest accounts, linking, conflicts, switching, logout,
// reinstall / new device, deletion and Star Pass restore by account.
// A real server, a fake Google (its own signing key). Run: node auth.test.js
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
const { createGoogleVerifier, createAuth } = require("./server-auth.js");

const { test, counts } = H.makeTest();
const { sleep, connect } = H;
const CLIENT = "test-web-client.apps.googleusercontent.com";
const PASS = "star_pass_monthly";

// ---- a fake Google identity provider -------------------------------------
const gkey = crypto.generateKeyPairSync("rsa", { modulusLength: 2048 });
const other = crypto.generateKeyPairSync("rsa", { modulusLength: 2048 });
const KID = "test-kid-1";
const jwk = { ...gkey.publicKey.export({ format: "jwk" }), kid: KID, alg: "RS256", use: "sig" };
let certFetches = 0;
const certs = http.createServer((req, res) => {
  certFetches += 1;
  res.writeHead(200, { "Content-Type": "application/json", "Cache-Control": "public, max-age=3600" });
  res.end(JSON.stringify({ keys: [jwk] }));
});
const b64 = (o) => Buffer.from(JSON.stringify(o)).toString("base64url");
function idToken(claims = {}, opts = {}) {
  const now = Math.floor(Date.now() / 1000);
  const head = { alg: opts.alg || "RS256", kid: opts.kid || KID, typ: "JWT" };
  const body = { iss: "https://accounts.google.com", aud: CLIENT, sub: "1000001", email: "pilot@example.com", email_verified: true, iat: now, exp: now + 3600, ...claims };
  const data = `${b64(head)}.${b64(body)}`;
  const sig = crypto.sign("RSA-SHA256", Buffer.from(data), opts.key || gkey.privateKey).toString("base64url");
  return `${data}.${sig}`;
}

(async () => {
  await new Promise((r) => certs.listen(0, "127.0.0.1", r));
  const certsUrl = `http://127.0.0.1:${certs.address().port}/certs`;

  // ======================================================================
  // Unit: Google ID token verification
  // ======================================================================
  const V = createGoogleVerifier({ GOOGLE_CLIENT_IDS: CLIENT, GOOGLE_OIDC_CERTS_URL: certsUrl });
  await test("google: a correct token is accepted and identified by sub, not email", async () => {
    const r = await V.verify(idToken({ nonce: "n-123" }), "n-123");
    assert.ok(r.ok, JSON.stringify(r));
    assert.strictEqual(r.sub, "1000001");
    assert.strictEqual(r.email, "pilot@example.com");
  });
  await test("google: wrong audience, issuer, expiry, nonce, signature, algorithm or a changed payload are refused", async () => {
    const cases = [
      [idToken({ nonce: "n", aud: "someone-else.apps.googleusercontent.com" }), "n", "audience"],
      [idToken({ nonce: "n", iss: "https://evil.example.com" }), "n", "issuer"],
      [idToken({ nonce: "n", exp: Math.floor(Date.now() / 1000) - 10 }), "n", "expired"],
      [idToken({ nonce: "n", iat: Math.floor(Date.now() / 1000) + 3600 }), "n", "issued in the future"],
      [idToken({ nonce: "n" }), "other-nonce", "nonce"],
      [idToken({}), "n", "nonce"],
      [idToken({ nonce: "n" }, { key: other.privateKey }), "n", "bad signature"],
      [idToken({ nonce: "n" }, { kid: "unknown" }), "n", "unknown key"],
      [idToken({ nonce: "n" }, { alg: "none" }), "n", "bad algorithm"],
      ["not.a.token!", "n", "bad token"]
    ];
    for (const [tok, nonce, why] of cases) {
      const r = await V.verify(tok, nonce);
      assert.ok(!r.ok && r.reason === why, `${why}: ${JSON.stringify(r)}`);
    }
    // a valid token whose payload was edited (sub swapped) fails the signature
    const [h, , s] = idToken({ nonce: "n" }).split(".");
    const forged = `${h}.${b64({ iss: "https://accounts.google.com", aud: CLIENT, sub: "victim", iat: 1, exp: 9e9, nonce: "n" })}.${s}`;
    assert.strictEqual((await V.verify(forged, "n")).reason, "bad signature");
  });
  await test("google: unverified email is not stored; Google unreachable says so (network)", async () => {
    const r = await V.verify(idToken({ nonce: "n", email_verified: false }), "n");
    assert.ok(r.ok && r.email === "");
    const off = createGoogleVerifier({ GOOGLE_CLIENT_IDS: CLIENT, GOOGLE_OIDC_CERTS_URL: "http://127.0.0.1:1/none" });
    assert.strictEqual((await off.verify(idToken({ nonce: "n" }), "n")).reason, "network");
    assert.strictEqual((await createGoogleVerifier({}).verify(idToken({ nonce: "n" }), "n")).reason, "not configured");
  });

  // ======================================================================
  // Unit: sessions
  // ======================================================================
  await test("sessions: access token works 15 minutes; the refresh token rotates; an old one inside 2 minutes is a retry", () => {
    const accounts = new Map();
    const audits = [];
    const A = createAuth({ accounts, audit: (t) => audits.push(t), createAccount: () => null });
    const a = { id: "a_testtesttesttesttest", tokenHash: "x" };
    accounts.set(a.id, a);
    const t0 = Date.now();
    const s = A.issue(a, t0);
    assert.strictEqual(A.resume({ id: a.id, sid: s.sid, access: s.access }, t0 + 60e3).how, "access");
    assert.strictEqual(A.resume({ id: a.id, sid: s.sid, access: s.access }, t0 + 16 * 60e3).error, "session", "access expired");
    const r1 = A.resume({ id: a.id, sid: s.sid, refresh: s.refresh }, t0 + 16 * 60e3);
    assert.ok(r1.account === a && r1.session && r1.session.refresh !== s.refresh, "rotated");
    // the reply was lost: the old token again within 2 minutes is a retry
    const r2 = A.resume({ id: a.id, sid: s.sid, refresh: s.refresh }, t0 + 16 * 60e3 + 30e3);
    assert.strictEqual(r2.how, "retry");
    // r1's token is now the "previous" one; much later it comes back: theft, session ended
    const r3 = A.resume({ id: a.id, sid: s.sid, refresh: r1.session.refresh }, t0 + 40 * 60e3);
    assert.strictEqual(r3.error, "revoked");
    assert.ok(audits.includes("refresh-reuse"));
    assert.strictEqual(A.resume({ id: a.id, sid: s.sid, refresh: r2.session.refresh }, t0 + 41 * 60e3).error, "session", "the whole session is gone");
  });
  await test("sessions: unused for 60 days they end; at most 8 per account; another account's session id is refused", () => {
    const accounts = new Map();
    const A = createAuth({ accounts, createAccount: () => null });
    const a = { id: "a_aaaaaaaaaaaaaaaaaaaa" };
    const b = { id: "a_bbbbbbbbbbbbbbbbbbbb" };
    accounts.set(a.id, a);
    accounts.set(b.id, b);
    const t0 = Date.now();
    const s = A.issue(a, t0);
    assert.strictEqual(A.resume({ id: a.id, sid: s.sid, refresh: s.refresh }, t0 + 61 * 86400e3).error, "expired");
    for (let i = 0; i < 12; i += 1) A.issue(a, t0 + i);
    assert.ok(a.sessions.length <= 8);
    const sb = A.issue(b, t0);
    assert.strictEqual(A.resume({ id: a.id, sid: sb.sid, refresh: sb.refresh }, t0).error, "session");
    assert.ok(A.revoke(b, sb.sid));
    assert.strictEqual(A.resume({ id: b.id, sid: sb.sid, refresh: sb.refresh }, t0).error, "session", "logged out");
  });

  // ======================================================================
  // End to end: a real server
  // ======================================================================
  const { privateKey: saPriv, publicKey: saPub } = crypto.generateKeyPairSync("rsa", { modulusLength: 2048 });
  const play = H.fakeGoogle(saPub);
  await new Promise((r) => play.srv.listen(0, "127.0.0.1", r));
  const gport = play.srv.address().port;
  const seed = Sec.b64urlEncode(crypto.randomBytes(32));
  const key = S.loadSigningKey({ ENTITLEMENT_PRIVATE_KEY: seed });
  const naclVerify = (m, s, pk) => nacl.sign.detached.verify(m, s, Sec.b64urlDecode(pk));
  const ent = (t) => Sec.verifyEntitlement(t, key.publicKey, naclVerify);
  const wal = (t) => Sec.verifyWallet(t, key.publicKey, naclVerify);
  const port = 9600 + Math.floor(Math.random() * 40);
  const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), "sd-auth-"));
  const env = {
    DATA_DIR: dataDir,
    ENTITLEMENT_PRIVATE_KEY: seed,
    GOOGLE_CLIENT_IDS: CLIENT,
    GOOGLE_OIDC_CERTS_URL: certsUrl,
    PLAY_PACKAGE_NAME: "com.test.game",
    PLAY_SERVICE_ACCOUNT_JSON: JSON.stringify({ client_email: "sa@test.iam.gserviceaccount.com", private_key: saPriv.export({ format: "pem", type: "pkcs8" }) }),
    PLAY_API_BASE: `http://127.0.0.1:${gport}`,
    PLAY_TOKEN_URL: `http://127.0.0.1:${gport}/token`,
    // these tests hold many connections from one address (production keeps the defaults)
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
  // sign in with Google on a connection (as the app does): nonce, token, server check
  const google = async (c, sub, extra = {}) => {
    const n = await pace(c, "auth:nonce", {});
    assert.ok(n.ok && n.nonce, JSON.stringify(n));
    return pace(c, "auth:google", { idToken: idToken({ sub, nonce: n.nonce, ...extra }) });
  };
  const guest = async (name) => {
    const c = await connect(port);
    const r = await c.call("hello", { newAccount: true, profile: { name } });
    return { c, id: r.account.id, token: r.account.token, session: r.account.session, r };
  };
  const earn = (c, n) => c.call("wallet:sync", { events: [{ id: `ev-${crypto.randomBytes(6).toString("hex")}`, at: Date.now(), k: "earn", src: "run", n }] });
  try {
    await test("e2e: the server tells the game its Google client id (public) and every new guest gets a device session", async () => {
      const g = await guest("Guesty");
      assert.strictEqual(g.r.googleClientId, CLIENT);
      assert.ok(g.session && g.session.sid && g.session.refresh && g.session.access, JSON.stringify(g.r.account));
      assert.ok(g.r.features.includes("sessions"));
      const again = await connect(port);
      const r = await again.call("hello", { auth: { id: g.id, sid: g.session.sid, access: g.session.access }, newAccount: false });
      assert.strictEqual(r.account.id, g.id, "reconnect with the access token");
      assert.ok(!r.account.session, "access token: nothing rotated");
      const r2 = await (await connect(port)).call("hello", { auth: { id: g.id, sid: g.session.sid, refresh: g.session.refresh }, newAccount: false });
      assert.ok(r2.account.id === g.id && r2.account.session && r2.account.session.refresh !== g.session.refresh, "refresh rotated");
    });

    let alice = null;
    await test("e2e: new Google account: one player, one sub; signing in again (reinstall, new phone) never makes a second player", async () => {
      const c = await connect(port);
      await c.call("hello", { newAccount: false, profile: { name: "Alice" } });
      const r = await google(c, "sub-alice");
      assert.ok(r.ok && r.how === "created" && r.account.google.linked && r.account.google.email === "pilot@example.com", JSON.stringify(r));
      alice = { id: r.account.id, session: r.account.session };
      // reinstall: a fresh install has nothing; it signs in with the same Google account
      const c2 = await connect(port);
      await c2.call("hello", { newAccount: false });
      const r2 = await google(c2, "sub-alice");
      assert.ok(r2.ok && r2.account.id === alice.id && r2.how === "switched", JSON.stringify(r2));
      // another phone, same again
      const c3 = await connect(port);
      const r3 = await google(c3, "sub-alice");
      assert.strictEqual(r3.account.id, alice.id);
    });

    await test("e2e: a guest links Google later: same player id, coins kept; the Google account can't be linked to a second player", async () => {
      const g = await guest("Linker");
      await earn(g.c, 2500);
      const r = await google(g.c, "sub-bob");
      assert.ok(r.ok && r.how === "linked" && r.account.id === g.id, JSON.stringify(r));
      assert.strictEqual(wal(r.wal).coins, 2500, "progress kept");
      // a different guest WITHOUT progress signing in to the same Google account just loads it
      const g2 = await guest("Empty");
      const r2 = await google(g2.c, "sub-bob");
      assert.ok(r2.ok && r2.how === "switched" && r2.account.id === g.id);
    });

    await test("e2e: conflict: a guest with progress meets a Google account that already has a player; nothing is merged or lost", async () => {
      const g = await guest("Conflicted");
      await earn(g.c, 900);
      const r = await google(g.c, "sub-bob");
      assert.ok(!r.ok && r.conflict && r.google.coins === 2500 && r.guest.coins === 900, JSON.stringify(r));
      const keep = await pace(g.c, "auth:confirm", { choice: "keep" });
      assert.ok(keep.ok && keep.kept);
      const still = await pace(g.c, "wallet:sync", {});
      assert.strictEqual(wal(still.wal).acc, g.id, "kept the guest");
      // again, and this time load the Google player
      const r2 = await google(g.c, "sub-bob");
      assert.ok(r2.conflict);
      const sw = await pace(g.c, "auth:confirm", { choice: "switch" });
      assert.ok(sw.ok && sw.how === "switched" && wal(sw.wal).coins === 2500, JSON.stringify(sw));
      // the guest's progress is still there under its recovery code
      const back = await (await connect(port)).call("hello", { auth: { id: g.id, token: g.token }, newAccount: false });
      assert.strictEqual(wal(back.wal).coins, 900);
      // a stale confirm does nothing
      assert.ok(!(await pace(g.c, "auth:confirm", { choice: "switch" })).ok);
    });

    await test("e2e: account switching between two Google accounts on one phone", async () => {
      const c = await connect(port);
      await c.call("hello", { newAccount: false });
      const a = await google(c, "sub-alice");
      const b = await google(c, "sub-carol");
      assert.ok(b.ok && b.how === "created" && b.account.id !== a.account.id);
      const back = await google(c, "sub-alice");
      assert.strictEqual(back.account.id, alice.id);
    });

    await test("e2e: replay and forgery: a nonce works once; a token for another nonce, app or a forged sub is refused", async () => {
      const c = await connect(port);
      await c.call("hello", { newAccount: false });
      const n = await pace(c, "auth:nonce", {});
      const tok = idToken({ sub: "sub-alice", nonce: n.nonce });
      const ok = await pace(c, "auth:google", { idToken: tok });
      assert.ok(ok.ok);
      const replay = await pace(c, "auth:google", { idToken: tok });
      assert.ok(!replay.ok, "the same token again: refused (nonce used)");
      const n2 = await pace(c, "auth:nonce", {});
      assert.ok(!(await pace(c, "auth:google", { idToken: tok })).ok, "old token, new nonce: refused");
      const n3 = await pace(c, "auth:nonce", {});
      assert.ok(!(await pace(c, "auth:google", { idToken: idToken({ sub: "sub-alice", nonce: n3.nonce, aud: "other-app" }) })).ok, "another app's token");
      const n4 = await pace(c, "auth:nonce", {});
      assert.ok(!(await pace(c, "auth:google", { idToken: idToken({ sub: "sub-alice", nonce: n4.nonce }, { key: other.privateKey }) })).ok, "forged");
      assert.ok(n2.ok);
      // the client can't pick its own account by sending an id: hello with a made-up session
      const r = await (await connect(port)).call("hello", { auth: { id: alice.id, sid: "s_madeupmadeupmadeup1", refresh: "x".repeat(43) }, newAccount: false });
      assert.ok(!r.account && r.authError === "session");
    });

    await test("e2e: logout ends this phone's session (other phones stay signed in); no account is made after it", async () => {
      const c = await connect(port);
      const r = await google(c, "sub-alice");
      const s = r.account.session;
      const c2 = await connect(port);
      const r2 = await google(c2, "sub-alice");
      const out = await pace(c, "auth:logout", { sid: s.sid });
      assert.ok(out.ok);
      const h = await (await connect(port)).call("hello", { auth: { id: alice.id, sid: s.sid, refresh: s.refresh }, newAccount: false });
      assert.ok(!h.account && h.authError === "session", JSON.stringify(h));
      const h2 = await (await connect(port)).call("hello", { auth: { id: alice.id, sid: r2.account.session.sid, access: r2.account.session.access }, newAccount: false });
      assert.strictEqual(h2.account.id, alice.id, "the other phone is still signed in");
    });

    await test("e2e: a new recovery code (the old one may have leaked) ends every other phone's session", async () => {
      const g = await guest("Rotator");
      const other = await connect(port);
      const o = await other.call("hello", { auth: { id: g.id, token: g.token }, newAccount: false });
      assert.ok(o.account.session);
      const rot = await pace(g.c, "account:rotate", {});
      assert.ok(rot.ok && rot.token);
      const again = await (await connect(port)).call("hello", { auth: { id: g.id, sid: o.account.session.sid, refresh: o.account.session.refresh }, newAccount: false });
      assert.ok(!again.account, "the other phone's session is gone");
      const mine = await (await connect(port)).call("hello", { auth: { id: g.id, sid: g.session.sid, access: g.session.access }, newAccount: false });
      assert.strictEqual(mine.account.id, g.id, "this phone stays signed in");
      const old = await (await connect(port)).call("hello", { auth: { id: g.id, token: g.token }, newAccount: false });
      assert.ok(!old.account && old.authError === "unknown", "the old code no longer works");
    });

    await test("e2e: Star Pass follows the account: bought, uninstalled, reinstalled, same Google account: premium is back at once", async () => {
      const c = await connect(port);
      const r = await google(c, "sub-dave");
      const id = r.account.id;
      play.subs.set("tok-dave-pass-000001", { subscriptionState: "SUBSCRIPTION_STATE_ACTIVE", lineItems: [{ productId: PASS, expiryTime: new Date(Date.now() + 30 * 86400000).toISOString() }], externalAccountIdentifiers: { obfuscatedExternalAccountId: S.accountTag(id) }, acknowledgementState: "ACKNOWLEDGEMENT_STATE_ACKNOWLEDGED" });
      const v = await pace(c, "pass:verify", { productId: PASS, tokens: ["tok-dave-pass-000001"] });
      assert.ok(v.ok && ent(v.ent).pass > Date.now(), JSON.stringify(v));
      // reinstall: no saved data at all, sign in with Google: no purchase token is sent
      const fresh = await connect(port);
      await fresh.call("hello", { newAccount: false });
      const back = await google(fresh, "sub-dave");
      assert.ok(back.ok && back.account.id === id && ent(back.ent).pass > Date.now(), "premium restored from the account");
      // a different Google account on the same phone does NOT get it
      const eve = await google(fresh, "sub-eve");
      assert.ok(eve.ok && !(ent(eve.ent).pass > Date.now()), "no premium for another account");
      // and sending dave's purchase token from eve's account gives nothing either
      const steal = await pace(fresh, "pass:verify", { productId: PASS, tokens: ["tok-dave-pass-000001"] });
      assert.ok(!(ent(steal.ent).pass > Date.now()), JSON.stringify(steal));
    });

    await test("e2e: account deletion removes the Google link; the same Google account then starts a brand-new player", async () => {
      const c = await connect(port);
      const r = await google(c, "sub-frank");
      const del = await pace(c, "account:delete", { confirm: "DELETE" });
      assert.ok(del.ok);
      const old = await (await connect(port)).call("hello", { auth: { id: r.account.id, sid: r.account.session.sid, refresh: r.account.session.refresh }, newAccount: false });
      assert.ok(!old.account, "the deleted account's session is gone");
      const c2 = await connect(port);
      await c2.call("hello", { newAccount: false });
      const again = await google(c2, "sub-frank");
      assert.ok(again.ok && again.how === "created" && again.account.id !== r.account.id);
    });

    await test("e2e: the server keeps only a hash of the Google sub and of every token; data survives a restart", async () => {
      server.child.kill();
      await sleep(400);
      const { raw } = H.storedData(dataDir);
      for (const leak of ["sub-alice", "sub-bob", alice.session.refresh, alice.session.access]) assert.ok(!raw.includes(leak), `not stored: ${leak.slice(0, 12)}`);
      const again = await H.startServer(env, port);
      try {
        const c = await connect(port);
        await c.call("hello", { newAccount: false });
        const r = await google(c, "sub-alice");
        assert.strictEqual(r.account.id, alice.id, "the link survives a restart");
      } finally {
        again.child.kill();
      }
    });

    await test("e2e: Google sign-in switched off on the server: a clear message, guests still play", async () => {
      const p2 = port + 50;
      const s2 = await H.startServer({ DATA_DIR: fs.mkdtempSync(path.join(os.tmpdir(), "sd-auth2-")), ENTITLEMENT_PRIVATE_KEY: seed }, p2);
      try {
        const c = await connect(p2);
        const h = await c.call("hello", { newAccount: true });
        assert.ok(h.account && !h.googleClientId);
        const n = await c.call("auth:nonce", {});
        assert.ok(!n.ok && /isn't set up/.test(n.error));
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
    play.srv.close();
    certs.close();
  }
  console.log(`\n${counts.passed} passed, ${counts.failed} failed`);
  process.exit(counts.failed ? 1 : 0);
})();
