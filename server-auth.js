// Player sign-in for Rocket Guardian (Star Defender): Google and Facebook
// accounts, guest accounts and per-device sessions.
//
// Facebook Login
//   The Android app gets a Facebook user access token from Meta's official
//   Facebook Login SDK (android/FacebookLoginBridge.kt). The server never
//   trusts it as is: it asks Meta's Graph API (debug_token, with this app's
//   own app token) whether the token is valid, was issued to THIS app and to
//   which user, and when it expires, then reads the user's id and name with an
//   appsecret_proof. The player is identified by that app-scoped Facebook user
//   id. No Facebook password ever reaches the game or this server, and the
//   access token is not stored. Needs FACEBOOK_APP_ID and FACEBOOK_APP_SECRET.
//
// Google Sign-In
//   The Android app gets a Google ID token through Credential Manager
//   (android/GoogleSignInBridge.kt) for a one-time nonce this server issued to
//   the connection. The server checks the token itself: Google's signature
//   (keys from GOOGLE_OIDC_CERTS_URL), the issuer, the audience (one of
//   GOOGLE_CLIENT_IDS, your OAuth web client id), the expiry and the nonce.
//   The player is identified by the token's `sub` (Google's permanent,
//   never-reused account id), never by the email address. No Google password
//   or extra Google permission is ever involved.
//
// Accounts
//   One Google `sub` belongs to at most one player account. A guest account
//   can be linked to Google (its progress stays exactly where it is). Two
//   accounts are never merged: when a guest with progress signs in to a
//   Google account that already has its own player, the player chooses which
//   one to load, and the other stays safe (the guest keeps its recovery code).
//
// Sessions (one per device)
//   refresh token: 256-bit random, stored only as a hash, changes on every
//     use. Presenting an old one again after the short retry window means it
//     was copied: that device session is ended at once.
//   access token: 256-bit random, stored as a hash, valid 15 minutes; used to
//     reconnect without spending the refresh token.
//   A session unused for SESSION_DAYS (default 60) ends.
//   The account's recovery code (the older id + secret) still works as a
//   last resort, so no existing player loses their account.
"use strict";
const crypto = require("crypto");

const sha256 = (s) => crypto.createHash("sha256").update(String(s)).digest("hex");
const rand = () => crypto.randomBytes(32).toString("base64url");
const SID_RE = /^s_[A-Za-z0-9_-]{16,32}$/;
const TOKEN_RE = /^[A-Za-z0-9_-]{40,64}$/;

function same(a, b) {
  const x = Buffer.from(String(a));
  const y = Buffer.from(String(b));
  return x.length === y.length && crypto.timingSafeEqual(x, y);
}

// ---------------------------------------------------------------------------
// Google ID tokens
// ---------------------------------------------------------------------------
function createGoogleVerifier(env = {}, fetchImpl = globalThis.fetch) {
  const clientIds = String(env.GOOGLE_CLIENT_IDS || "").split(",").map((s) => s.trim()).filter(Boolean);
  const certsUrl = String(env.GOOGLE_OIDC_CERTS_URL || "https://www.googleapis.com/oauth2/v3/certs");
  const configured = clientIds.length > 0;
  let keys = null;
  let keysUntil = 0;
  async function loadKeys(force) {
    if (!force && keys && Date.now() < keysUntil) return keys;
    const res = await fetchImpl(certsUrl, { signal: AbortSignal.timeout(8000) });
    if (!res.ok) throw new Error(`Google keys ${res.status}`);
    const body = await res.json();
    const map = new Map();
    for (const k of Array.isArray(body.keys) ? body.keys : []) {
      if (!k || k.kty !== "RSA" || typeof k.kid !== "string") continue;
      try {
        map.set(k.kid, crypto.createPublicKey({ key: { kty: "RSA", n: k.n, e: k.e }, format: "jwk" }));
      } catch {
        // skip a key we can't read
      }
    }
    const age = /max-age=(\d+)/.exec(String((res.headers && res.headers.get && res.headers.get("cache-control")) || ""));
    keys = map;
    keysUntil = Date.now() + Math.min(24 * 3600, Math.max(300, age ? Number(age[1]) : 3600)) * 1000;
    return keys;
  }
  // -> { ok, sub, email, emailVerified, name } or { ok:false, reason }
  async function verify(idToken, nonce, now = Date.now()) {
    if (!configured) return { ok: false, reason: "not configured" };
    const m = /^([A-Za-z0-9_-]+)\.([A-Za-z0-9_-]+)\.([A-Za-z0-9_-]+)$/.exec(String(idToken || ""));
    if (!m || idToken.length > 4096) return { ok: false, reason: "bad token" };
    let head;
    let claims;
    try {
      head = JSON.parse(Buffer.from(m[1], "base64url").toString("utf8"));
      claims = JSON.parse(Buffer.from(m[2], "base64url").toString("utf8"));
    } catch {
      return { ok: false, reason: "bad token" };
    }
    if (!head || head.alg !== "RS256" || typeof head.kid !== "string") return { ok: false, reason: "bad algorithm" };
    let ks;
    try {
      ks = await loadKeys(false);
      if (!ks.has(head.kid)) ks = await loadKeys(true); // Google rotated its keys
    } catch {
      return { ok: false, reason: "network" };
    }
    const pub = ks.get(head.kid);
    if (!pub) return { ok: false, reason: "unknown key" };
    if (!crypto.verify("RSA-SHA256", Buffer.from(`${m[1]}.${m[2]}`), pub, Buffer.from(m[3], "base64url"))) return { ok: false, reason: "bad signature" };
    const sec = Math.floor(now / 1000);
    if (!["https://accounts.google.com", "accounts.google.com"].includes(claims.iss)) return { ok: false, reason: "issuer" };
    const auds = Array.isArray(claims.aud) ? claims.aud : [claims.aud];
    if (!auds.some((a) => clientIds.includes(a))) return { ok: false, reason: "audience" };
    if (!(Number(claims.exp) > sec)) return { ok: false, reason: "expired" };
    if (!(Number(claims.iat) < sec + 300)) return { ok: false, reason: "issued in the future" };
    if (!nonce || typeof claims.nonce !== "string" || !same(claims.nonce, nonce)) return { ok: false, reason: "nonce" };
    const sub = String(claims.sub || "");
    if (!/^[0-9A-Za-z_-]{1,255}$/.test(sub)) return { ok: false, reason: "subject" };
    return {
      ok: true,
      sub,
      email: claims.email_verified === true && typeof claims.email === "string" ? claims.email.slice(0, 254) : "",
      emailVerified: claims.email_verified === true,
      name: typeof claims.name === "string" ? claims.name.slice(0, 60) : ""
    };
  }
  return { configured, clientId: clientIds[0] || "", verify };
}

// ---------------------------------------------------------------------------
// Facebook user access tokens
// ---------------------------------------------------------------------------
function createFacebookVerifier(env = {}, fetchImpl = globalThis.fetch) {
  const appId = String(env.FACEBOOK_APP_ID || "").trim();
  const secret = String(env.FACEBOOK_APP_SECRET || "").trim();
  const graph = String(env.FACEBOOK_GRAPH_URL || "https://graph.facebook.com/v21.0").replace(/\/+$/, "");
  const configured = /^\d{5,20}$/.test(appId) && secret.length >= 16;
  async function getJson(url) {
    const res = await fetchImpl(url, { signal: AbortSignal.timeout(8000) });
    let body = null;
    try {
      body = await res.json();
    } catch {
      body = null;
    }
    return { status: res.status, body };
  }
  // -> { ok, id, name } or { ok:false, reason }
  async function verify(accessToken, now = Date.now()) {
    if (!configured) return { ok: false, reason: "not configured" };
    const token = String(accessToken || "");
    if (!/^[A-Za-z0-9_\-.|]{20,1024}$/.test(token)) return { ok: false, reason: "bad token" };
    let dbg;
    let me;
    try {
      dbg = await getJson(`${graph}/debug_token?input_token=${encodeURIComponent(token)}&access_token=${encodeURIComponent(`${appId}|${secret}`)}`);
      const d = dbg.body && dbg.body.data;
      if (!d || typeof d !== "object") return { ok: false, reason: dbg.status >= 500 ? "network" : "bad token" };
      if (d.is_valid !== true) return { ok: false, reason: "expired" };
      if (String(d.app_id || "") !== appId) return { ok: false, reason: "audience" };
      if (d.type && d.type !== "USER") return { ok: false, reason: "token type" };
      const exp = Number(d.expires_at || 0);
      if (exp && exp * 1000 <= now) return { ok: false, reason: "expired" };
      const uid = String(d.user_id || "");
      if (!/^\d{1,30}$/.test(uid)) return { ok: false, reason: "subject" };
      const proof = crypto.createHmac("sha256", secret).update(token).digest("hex");
      me = await getJson(`${graph}/me?fields=id,name&access_token=${encodeURIComponent(token)}&appsecret_proof=${proof}`);
      if (!me.body || String(me.body.id || "") !== uid) return { ok: false, reason: me.status >= 500 ? "network" : "subject" };
      return { ok: true, id: uid, name: typeof me.body.name === "string" ? me.body.name.slice(0, 60) : "" };
    } catch {
      return { ok: false, reason: "network" };
    }
  }
  return { configured, appId: configured ? appId : "", verify };
}

// ---------------------------------------------------------------------------
// Sessions and account linking. `accounts` is the server's Map of accounts,
// `touch` marks the store dirty, `audit` writes to the ledger.
// ---------------------------------------------------------------------------
function createAuth({ accounts, touch = () => {}, audit = () => {}, createAccount, hasProgress = () => false, env = {} }) {
  const SESSION_MS = Math.max(1, Math.min(365, Number(env.SESSION_DAYS) || 60)) * 86400000;
  const ACCESS_MS = 15 * 60 * 1000;
  const RETRY_MS = 2 * 60 * 1000; // a refresh reply lost on a bad connection
  const MAX_SESSIONS = 8;

  function sessionsOf(a) {
    if (!Array.isArray(a.sessions)) a.sessions = [];
    return a.sessions;
  }

  function prune(a, now) {
    const list = sessionsOf(a).filter((s) => s && now - (s.used || s.created || 0) < SESSION_MS);
    list.sort((x, y) => (y.used || 0) - (x.used || 0));
    a.sessions = list.slice(0, MAX_SESSIONS);
  }

  function tokensFor(s, now) {
    const refresh = rand();
    const access = rand();
    s.ph = s.rh || "";
    s.pt = now;
    s.rh = sha256(refresh);
    s.ah = sha256(access);
    s.ax = now + ACCESS_MS;
    s.used = now;
    return { sid: s.sid, refresh, access, accessExp: s.ax };
  }

  // A new device session for this account.
  function issue(account, now = Date.now(), how = "") {
    prune(account, now);
    const s = { sid: `s_${crypto.randomBytes(16).toString("base64url")}`, created: now, used: now, how: String(how).slice(0, 12) };
    sessionsOf(account).unshift(s);
    sidIndex.set(s.sid, account.id);
    if (account.sessions.length > MAX_SESSIONS) account.sessions.length = MAX_SESSIONS;
    const t = tokensFor(s, now);
    touch();
    return t;
  }

  const sidIndex = new Map(); // sid -> account id
  function findSession(sid) {
    if (!SID_RE.test(String(sid || ""))) return null;
    const known = accounts.get(sidIndex.get(sid));
    const look = (a) => (a && Array.isArray(a.sessions) ? a.sessions.find((x) => x && x.sid === sid) : null);
    if (look(known)) return { a: known, s: look(known) };
    for (const a of accounts.values()) {
      for (const x of Array.isArray(a.sessions) ? a.sessions : []) if (x && x.sid) sidIndex.set(x.sid, a.id);
      const s = look(a);
      if (s) return { a, s };
    }
    return null;
  }

  // auth = { id, sid, access } | { id, sid, refresh }. Returns
  // { account, session? (new tokens when the refresh token was used), how }
  // or { error }.
  function resume(auth, now = Date.now()) {
    if (!auth || typeof auth !== "object" || !auth.sid) return null;
    const hit = findSession(auth.sid);
    if (!hit || (auth.id && hit.a.id !== auth.id)) return { error: "session" };
    const { a, s } = hit;
    if (now - (s.used || s.created || 0) >= SESSION_MS) {
      a.sessions = sessionsOf(a).filter((x) => x !== s);
      touch();
      return { error: "expired" };
    }
    if (typeof auth.access === "string" && TOKEN_RE.test(auth.access) && s.ah && same(sha256(auth.access), s.ah) && s.ax > now) {
      s.used = now;
      return { account: a, how: "access" };
    }
    if (typeof auth.refresh === "string" && TOKEN_RE.test(auth.refresh)) {
      const h = sha256(auth.refresh);
      if (s.rh && same(h, s.rh)) return { account: a, session: tokensFor(s, now), how: "refresh" };
      if (s.ph && same(h, s.ph)) {
        if (now - (s.pt || 0) <= RETRY_MS) return { account: a, session: tokensFor(s, now), how: "retry" };
        // an old refresh token came back: someone copied it. End the session.
        a.sessions = sessionsOf(a).filter((x) => x !== s);
        touch();
        audit("refresh-reuse", a.id, { sid: s.sid.slice(0, 8) });
        return { error: "revoked" };
      }
    }
    return { error: "session" };
  }

  function revoke(account, sid) {
    const before = sessionsOf(account).length;
    account.sessions = sessionsOf(account).filter((s) => s.sid !== sid);
    if (account.sessions.length !== before) touch();
    return account.sessions.length !== before;
  }

  function revokeAll(account) {
    account.sessions = [];
    touch();
  }

  // ---- Google and Facebook accounts ------------------------------------------
  // Each provider's permanent user id (Google `sub`, Facebook app-scoped id) is
  // stored only as a salted-by-name hash in account.google.k / account.facebook.k.
  const PROVIDERS = ["google", "facebook"];
  const NAME = { google: "Google", facebook: "Facebook" };
  const index = new Map(); // provider key hash -> account id
  const keyOf = (provider, uid) => sha256(`${provider}:${uid}`);
  const uidOf = (provider, info) => String(provider === "facebook" ? info.id : info.sub);
  const hasProvider = (a) => Boolean(a && PROVIDERS.some((p) => a[p] && a[p].k));
  function accountBy(provider, uid) {
    const k = keyOf(provider, uid);
    const id = index.get(k);
    if (id && accounts.has(id) && accounts.get(id)[provider] && accounts.get(id)[provider].k === k) return accounts.get(id);
    for (const a of accounts.values()) {
      for (const p of PROVIDERS) if (a[p] && a[p].k) index.set(a[p].k, a.id);
      if (a[provider] && a[provider].k === k) return a;
    }
    return null;
  }
  const accountByGoogle = (sub) => accountBy("google", sub);

  function linkProvider(account, provider, info, now = Date.now()) {
    const k = keyOf(provider, uidOf(provider, info));
    const other = accountBy(provider, uidOf(provider, info));
    if (other && other !== account) return { ok: false, taken: true, error: `This ${NAME[provider]} account already belongs to another pilot.` };
    if (account[provider] && account[provider].k !== k) return { ok: false, error: `This pilot is already linked to a different ${NAME[provider]} account.` };
    // only what the player needs to see which account is linked
    const shown = provider === "google" ? { email: info.email || "" } : { name: info.name || "" };
    account[provider] = { k, ...shown, at: (account[provider] && account[provider].at) || now };
    index.set(k, account.id);
    touch();
    audit(`${provider}-link`, account.id, {});
    return { ok: true };
  }
  const linkGoogle = (account, g, now) => linkProvider(account, "google", g, now);

  // Remove one sign-in method. A pilot always keeps at least one, so it can't
  // be locked out by accident.
  function unlink(account, provider) {
    if (!PROVIDERS.includes(provider) || !account[provider]) return { ok: false, error: "That account isn't linked." };
    if (!PROVIDERS.some((p) => p !== provider && account[p] && account[p].k)) return { ok: false, error: "Link another sign-in method first, so you can still get back to this pilot." };
    index.delete(account[provider].k);
    delete account[provider];
    touch();
    audit(`${provider}-unlink`, account.id, {});
    return { ok: true };
  }

  // What signing in with a provider means for this connection's account `cur`.
  //   intent "signin" (login screen) or "link" (Account screen: add this
  //   provider to the pilot that is signed in now).
  //   { action: "same" }                     already this pilot
  //   { action: "link" }                     add it to `cur` (a guest keeps all progress)
  //   { action: "switch", account }          load the pilot it belongs to
  //   { action: "create" }                   a new pilot for this account
  //   { action: "conflict", account }        guest with progress vs an existing pilot
  //   { action: "taken", account }           linking an account that has another pilot
  function plan(cur, uid, provider = "google", intent = "signin") {
    const linked = accountBy(provider, uid);
    if (linked) {
      if (cur === linked) return { action: "same", account: linked };
      if (intent === "link") return { action: "taken", account: linked };
      if (cur && !hasProvider(cur) && hasProgress(cur)) return { action: "conflict", account: linked };
      return { action: "switch", account: linked };
    }
    if (intent === "link") return cur ? { action: "link" } : { action: "create" };
    if (cur && !hasProvider(cur)) return { action: "link" };
    return { action: "create" };
  }

  // Carry out a plan (after the player confirmed a conflict). Returns the
  // account to use and new session tokens, or an error. Two pilots are never merged.
  function signIn(cur, info, decision, now = Date.now(), provider = "google", intent = "signin") {
    if (!PROVIDERS.includes(provider)) return { ok: false, error: "Unknown sign-in." };
    const p = plan(cur, uidOf(provider, info), provider, intent);
    if (p.action === "taken") return { ok: false, taken: true, error: `This ${NAME[provider]} account already belongs to another pilot. Sign in with it from the login screen to play that pilot.` };
    if (p.action === "conflict" && decision !== "switch") return { ok: false, conflict: true, other: p.account };
    if (p.action === "same") return { ok: true, account: cur, how: "same", session: issue(cur, now, provider) };
    if (p.action === "link") {
      const r = linkProvider(cur, provider, info, now);
      if (!r.ok) return r;
      return { ok: true, account: cur, how: "linked", session: issue(cur, now, provider) };
    }
    if (p.action === "switch" || p.action === "conflict") {
      const a = p.account;
      if (a.banned) return { ok: false, error: "This account can't play online." };
      if (provider === "google" && info.email && a.google) a.google.email = info.email;
      if (provider === "facebook" && info.name && a.facebook) a.facebook.name = info.name;
      audit(`${provider}-signin`, a.id, { from: cur ? "other" : "none" });
      return { ok: true, account: a, how: "switched", session: issue(a, now, provider) };
    }
    const made = createAccount();
    const r = linkProvider(made.account, provider, info, now);
    if (!r.ok) return r;
    audit(`${provider}-new`, made.account.id, {});
    return { ok: true, account: made.account, how: "created", session: issue(made.account, now, provider), recovery: made.token };
  }

  // the player's own view of who they're signed in as
  function view(account) {
    if (!account) return null;
    const g = account.google;
    const f = account.facebook;
    return {
      linked: Boolean(g),
      email: g ? g.email || "" : "",
      since: g ? g.at : 0,
      created: account.created || 0,
      facebook: { linked: Boolean(f), name: f ? f.name || "" : "", since: f ? f.at : 0 }
    };
  }

  return { issue, resume, revoke, revokeAll, plan, signIn, accountBy, accountByGoogle, linkGoogle, linkProvider, unlink, hasProvider, view, ACCESS_MS, SESSION_MS };
}

module.exports = { createGoogleVerifier, createFacebookVerifier, createAuth };
