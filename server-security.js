// Server-only security for Star Defender: accounts, the owner role, signed
// entitlements, server-side inventory grants, leaderboard run tickets and
// Google Play subscription checks. Uses only node:crypto and fetch, so the
// server still needs no packages.
//
// Secrets come only from environment variables (see SECURITY.md); nothing
// secret is written to the repository or sent to a game client.
"use strict";

const fs = require("fs");
const path = require("path");
const crypto = require("crypto");
const Sec = require("./security-core.js");
const { createWallets } = require("./server-wallet.js");
const { createForge } = require("./server-forge.js");
const Econ = require("./economy-core.js");
const { createLedger } = require("./server-ledger.js");
const { createAuth, createGoogleVerifier, createFacebookVerifier } = require("./server-auth.js");

const ID_RE = /^a_[a-z2-7]{20}$/;

function b32(bytes) {
  const A = "abcdefghijklmnopqrstuvwxyz234567";
  let out = "";
  let buf = 0;
  let bits = 0;
  for (const b of bytes) {
    buf = (buf << 8) | b;
    bits += 8;
    while (bits >= 5) {
      bits -= 5;
      out += A[(buf >> bits) & 31];
    }
  }
  return out;
}

function sha256(text) {
  return crypto.createHash("sha256").update(String(text)).digest("hex");
}

function sameSecret(a, b) {
  const x = Buffer.from(String(a));
  const y = Buffer.from(String(b));
  if (x.length !== y.length) {
    crypto.timingSafeEqual(x, x); // keep timing similar
    return false;
  }
  return crypto.timingSafeEqual(x, y);
}

// The tag Google Play stores with a purchase (obfuscatedAccountId): a hash of
// the account id, so no personal data goes to Google, and the server can tell
// which account a purchase was made for. The game computes the same thing.
function accountTag(accountId) {
  return crypto.createHash("sha512").update(String(accountId)).digest("hex").slice(0, 64);
}

// ---------------------------------------------------------------------------
// Signing key for entitlements (Ed25519). ENTITLEMENT_PRIVATE_KEY is the
// base64url 32-byte seed printed by tools/make-keys.js. Without it the server
// makes a temporary key, which no app trusts, so restricted items stay locked
// (it fails closed) until the real key is set.
// ---------------------------------------------------------------------------
function loadSigningKey(env) {
  const raw = String(env.ENTITLEMENT_PRIVATE_KEY || "").trim();
  let privateKey;
  let temporary = false;
  if (raw) {
    const seed = Buffer.from(raw.replace(/-/g, "+").replace(/_/g, "/"), "base64");
    if (seed.length !== 32) throw new Error("ENTITLEMENT_PRIVATE_KEY must be the 32-byte key from tools/make-keys.js");
    const der = Buffer.concat([Buffer.from("302e020100300506032b657004220420", "hex"), seed]);
    privateKey = crypto.createPrivateKey({ key: der, format: "der", type: "pkcs8" });
  } else {
    privateKey = crypto.generateKeyPairSync("ed25519").privateKey;
    temporary = true;
  }
  const spki = crypto.createPublicKey(privateKey).export({ format: "der", type: "spki" });
  const publicRaw = spki.subarray(spki.length - 32);
  return { privateKey, publicKey: Sec.b64urlEncode(publicRaw), temporary };
}

function signPayload(key, payload) {
  const body = Sec.tokenBody(payload);
  const sig = crypto.sign(null, Buffer.from(body), key.privateKey);
  return `${body}.${Sec.b64urlEncode(sig)}`;
}

function verifyWithNode(publicKeyB64) {
  const raw = Buffer.from(Sec.b64urlDecode(publicKeyB64));
  const der = Buffer.concat([Buffer.from("302a300506032b6570032100", "hex"), raw]);
  const pub = crypto.createPublicKey({ key: der, format: "der", type: "spki" });
  return (message, signature) => crypto.verify(null, Buffer.from(message), pub, Buffer.from(signature));
}

// ---------------------------------------------------------------------------
// Owner password: OWNER_PASSWORD_HASH = "scrypt$<salt b64>$<hash b64>" made by
// tools/owner-password.js. Only the hash is ever stored.
// ---------------------------------------------------------------------------
function hashPassword(password, salt = crypto.randomBytes(16)) {
  const hash = crypto.scryptSync(String(password), salt, 32, { N: 16384, r: 8, p: 1 });
  return `scrypt$${salt.toString("base64")}$${hash.toString("base64")}`;
}

function checkPassword(password, stored) {
  const parts = String(stored || "").split("$");
  if (parts.length !== 3 || parts[0] !== "scrypt") return false;
  const salt = Buffer.from(parts[1], "base64");
  const want = Buffer.from(parts[2], "base64");
  if (!salt.length || want.length !== 32) return false;
  const got = crypto.scryptSync(String(password || ""), salt, 32, { N: 16384, r: 8, p: 1 });
  return crypto.timingSafeEqual(got, want);
}

// ---------------------------------------------------------------------------
// Owner two-step login: a 6-digit code from an authenticator app (TOTP, RFC
// 6238: SHA-1, 30-second steps). OWNER_TOTP_SECRET is the base32 secret
// printed by tools/owner-totp.js. Each code works once.
// ---------------------------------------------------------------------------
function base32Decode(text) {
  const A = "ABCDEFGHIJKLMNOPQRSTUVWXYZ234567";
  const clean = String(text || "").toUpperCase().replace(/[^A-Z2-7]/g, "");
  const out = [];
  let buf = 0;
  let bits = 0;
  for (const ch of clean) {
    buf = (buf << 5) | A.indexOf(ch);
    bits += 5;
    if (bits >= 8) {
      bits -= 8;
      out.push((buf >> bits) & 255);
    }
  }
  return Buffer.from(out);
}

function totpCode(secret, step, digits = 6) {
  const msg = Buffer.alloc(8);
  msg.writeUInt32BE(Math.floor(step / 4294967296), 0);
  msg.writeUInt32BE(step % 4294967296, 4);
  const h = crypto.createHmac("sha1", secret).update(msg).digest();
  const off = h[h.length - 1] & 15;
  const bin = ((h[off] & 0x7f) << 24) | (h[off + 1] << 16) | (h[off + 2] << 8) | h[off + 3];
  return String(bin % 10 ** digits).padStart(digits, "0");
}

// The time step the code belongs to (one step either side for clock drift),
// or -1. Steps at or before `lastStep` were used already.
function checkTotp(secret, code, now = Date.now(), lastStep = -1) {
  const c = String(code || "").replace(/\s/g, "");
  if (!/^\d{6}$/.test(c) || !secret || !secret.length) return -1;
  const step = Math.floor(now / 30000);
  for (const s of [step - 1, step, step + 1]) {
    if (s <= lastStep) continue;
    if (sameSecret(totpCode(secret, s), c)) return s;
  }
  return -1;
}

// ---------------------------------------------------------------------------
// The store: accounts, purchase-token bindings and item policy overrides, in
// DATA_DIR/accounts.json (written atomically: a temporary file, then a
// rename). Account tokens are stored only as SHA-256 hashes. Every hour a copy
// goes to DATA_DIR/backups/ (the newest BACKUP_KEEP copies are kept); if
// accounts.json is ever unreadable the newest good backup is loaded instead,
// and the broken file is set aside rather than overwritten.
// ---------------------------------------------------------------------------
function readStoreFile(file) {
  const data = JSON.parse(fs.readFileSync(file, "utf8"));
  if (!data || typeof data !== "object" || !Array.isArray(data.accounts)) throw new Error("not an accounts file");
  return data;
}

function createStore(dataDir, opts = {}) {
  const file = path.join(dataDir, "accounts.json");
  const backupDir = path.join(dataDir, "backups");
  const keep = Math.max(1, Math.min(1000, Number(opts.backupKeep) || 48));
  const every = Math.max(60000, Number(opts.backupEvery) || 3600000);
  // restored: wallets of lost accounts already brought back (old id -> new id)
  const state = { accounts: new Map(), purchases: new Map(), policy: {}, salt: "", restored: {}, meta: {} };
  let dirty = false;
  let lastBackup = 0;
  let data = null;
  let restoredFrom = "";
  if (fs.existsSync(file)) {
    try {
      data = readStoreFile(file);
    } catch (error) {
      // Never start empty over a damaged file: keep it, use the newest backup.
      const aside = `${file}.damaged-${Date.now()}`;
      try {
        fs.renameSync(file, aside);
      } catch {
        // leave it where it is
      }
      console.error(`[security] accounts.json could not be read (${error.message}); it was moved to ${path.basename(aside)}.`);
      let names = [];
      try {
        names = fs.readdirSync(backupDir).filter((n) => /^accounts-\d+\.json$/.test(n)).sort().reverse();
      } catch {
        names = [];
      }
      for (const n of names) {
        try {
          data = readStoreFile(path.join(backupDir, n));
          restoredFrom = n;
          console.error(`[security] Loaded the backup ${n} instead.`);
          break;
        } catch {
          // try an older one
        }
      }
      if (!data) console.error("[security] No usable backup was found: starting with no accounts.");
      dirty = Boolean(data);
    }
  }
  if (data) {
    for (const a of Array.isArray(data.accounts) ? data.accounts : []) if (a && ID_RE.test(a.id) && typeof a.tokenHash === "string") state.accounts.set(a.id, a);
    for (const [k, v] of Object.entries(data.purchases || {})) if (v && typeof v.acc === "string") state.purchases.set(k, v);
    if (data.policy && typeof data.policy === "object") state.policy = data.policy;
    if (data.restored && typeof data.restored === "object") state.restored = data.restored;
    if (data.meta && typeof data.meta === "object") state.meta = data.meta;
    state.salt = typeof data.salt === "string" ? data.salt : "";
  }
  if (!state.salt) {
    state.salt = crypto.randomBytes(16).toString("hex");
    dirty = true;
  }

  function backup(now) {
    try {
      fs.mkdirSync(backupDir, { recursive: true, mode: 0o700 });
      const stamp = new Date(now).toISOString().replace(/[^0-9]/g, "").slice(0, 14);
      fs.copyFileSync(file, path.join(backupDir, `accounts-${stamp}.json`));
      fs.chmodSync(path.join(backupDir, `accounts-${stamp}.json`), 0o600);
      const names = fs.readdirSync(backupDir).filter((n) => /^accounts-\d+\.json$/.test(n)).sort();
      for (const n of names.slice(0, Math.max(0, names.length - keep))) fs.unlinkSync(path.join(backupDir, n));
      lastBackup = now;
    } catch (error) {
      console.error("Could not back up accounts:", error.message);
    }
  }

  function save(force) {
    if (!dirty && !force) return true;
    dirty = false;
    try {
      fs.mkdirSync(dataDir, { recursive: true });
      const tmp = `${file}.tmp`;
      fs.writeFileSync(tmp, JSON.stringify({ saved: Date.now(), salt: state.salt, policy: state.policy, restored: state.restored, meta: state.meta, accounts: [...state.accounts.values()], purchases: Object.fromEntries(state.purchases) }), { mode: 0o600 });
      fs.renameSync(tmp, file);
      const now = Date.now();
      if (now - lastBackup >= every) backup(now);
      return true;
    } catch (error) {
      dirty = true; // try again next time
      console.error("Could not save accounts:", error.message);
      return false;
    }
  }
  return { kind: "json", state, save, flush: () => save(true), touch: () => (dirty = true), backup: () => backup(Date.now()), restoredFrom };
}

// ---------------------------------------------------------------------------
// Google Play Developer API (purchases.subscriptionsv2), with a service
// account. PLAY_SERVICE_ACCOUNT_JSON is the service account key (the JSON text,
// or the same base64-encoded). PLAY_API_BASE / PLAY_TOKEN_URL exist only so the
// tests can point at a fake Google.
// ---------------------------------------------------------------------------
function createPlay(env, fetchImpl = globalThis.fetch) {
  const packageName = String(env.PLAY_PACKAGE_NAME || "").trim();
  let sa = null;
  const raw = String(env.PLAY_SERVICE_ACCOUNT_JSON || "").trim();
  if (raw) {
    try {
      sa = JSON.parse(raw.startsWith("{") ? raw : Buffer.from(raw, "base64").toString("utf8"));
    } catch {
      console.error("PLAY_SERVICE_ACCOUNT_JSON is not valid JSON; Star Pass checks are off.");
    }
  }
  const apiBase = String(env.PLAY_API_BASE || "https://androidpublisher.googleapis.com").replace(/\/$/, "");
  const tokenUrl = String(env.PLAY_TOKEN_URL || (sa && sa.token_uri) || "https://oauth2.googleapis.com/token");
  const configured = Boolean(packageName && sa && sa.client_email && sa.private_key && typeof fetchImpl === "function");
  const integrityBase = String(env.INTEGRITY_API_BASE || "https://playintegrity.googleapis.com").replace(/\/$/, "");
  const cache = new Map(); // scope -> { token, until }

  async function timed(url, opts) {
    const ctl = new AbortController();
    const timer = setTimeout(() => ctl.abort(), 8000);
    try {
      return await fetchImpl(url, { ...opts, signal: ctl.signal });
    } finally {
      clearTimeout(timer);
    }
  }

  async function accessToken(scope = "https://www.googleapis.com/auth/androidpublisher") {
    const hit = cache.get(scope);
    if (hit && hit.token && Date.now() < hit.until) return hit.token;
    const now = Math.floor(Date.now() / 1000);
    const head = Sec.b64urlEncode(Buffer.from(JSON.stringify({ alg: "RS256", typ: "JWT" })));
    const claim = Sec.b64urlEncode(Buffer.from(JSON.stringify({ iss: sa.client_email, scope, aud: tokenUrl, iat: now, exp: now + 3600 })));
    const sig = crypto.sign("RSA-SHA256", Buffer.from(`${head}.${claim}`), sa.private_key);
    const res = await timed(tokenUrl, {
      method: "POST",
      headers: { "Content-Type": "application/x-www-form-urlencoded" },
      body: `grant_type=${encodeURIComponent("urn:ietf:params:oauth:grant-type:jwt-bearer")}&assertion=${head}.${claim}.${Sec.b64urlEncode(sig)}`
    });
    if (!res.ok) throw new Error(`Google sign-in failed (${res.status})`);
    const data = await res.json();
    const got = { token: String(data.access_token || ""), until: Date.now() + Math.max(60, Number(data.expires_in) || 3600) * 1000 - 60000 };
    if (!got.token) throw new Error("Google sign-in gave no token");
    cache.set(scope, got);
    return got.token;
  }

  async function getSubscription(purchaseToken) {
    const url = `${apiBase}/androidpublisher/v3/applications/${encodeURIComponent(packageName)}/purchases/subscriptionsv2/tokens/${encodeURIComponent(purchaseToken)}`;
    const res = await timed(url, { headers: { Authorization: `Bearer ${await accessToken()}` } });
    if (res.status === 404 || res.status === 410) return null; // unknown or long expired token
    if (!res.ok) throw new Error(`Google Play check failed (${res.status})`);
    return res.json();
  }

  async function acknowledge(productId, purchaseToken) {
    const url = `${apiBase}/androidpublisher/v3/applications/${encodeURIComponent(packageName)}/purchases/subscriptions/${encodeURIComponent(productId)}/tokens/${encodeURIComponent(purchaseToken)}:acknowledge`;
    const res = await timed(url, { method: "POST", headers: { Authorization: `Bearer ${await accessToken()}`, "Content-Type": "application/json" }, body: "{}" });
    return res.ok;
  }

  // One-time products (diamond packs): Google's record of a purchase, and
  // "consume" so the player can buy the same pack again.
  async function getProduct(productId, purchaseToken) {
    const url = `${apiBase}/androidpublisher/v3/applications/${encodeURIComponent(packageName)}/purchases/products/${encodeURIComponent(productId)}/tokens/${encodeURIComponent(purchaseToken)}`;
    const res = await timed(url, { headers: { Authorization: `Bearer ${await accessToken()}` } });
    if (res.status === 404 || res.status === 410) return null;
    if (!res.ok) throw new Error(`Google Play check failed (${res.status})`);
    return res.json();
  }

  async function consumeProduct(productId, purchaseToken) {
    const url = `${apiBase}/androidpublisher/v3/applications/${encodeURIComponent(packageName)}/purchases/products/${encodeURIComponent(productId)}/tokens/${encodeURIComponent(purchaseToken)}:consume`;
    const res = await timed(url, { method: "POST", headers: { Authorization: `Bearer ${await accessToken()}`, "Content-Type": "application/json" }, body: "{}" });
    return res.ok;
  }

  // Play Integrity: Google decodes the token the app got and says whether the
  // app is the real one from Google Play, on a real device.
  async function decodeIntegrity(integrityToken) {
    const url = `${integrityBase}/v1/${encodeURIComponent(packageName)}:decodeIntegrityToken`;
    const res = await timed(url, {
      method: "POST",
      headers: { Authorization: `Bearer ${await accessToken("https://www.googleapis.com/auth/playintegrity")}`, "Content-Type": "application/json" },
      body: JSON.stringify({ integrity_token: integrityToken })
    });
    if (!res.ok) throw new Error(`Play Integrity check failed (${res.status})`);
    const data = await res.json();
    return data && data.tokenPayloadExternal ? data.tokenPayloadExternal : null;
  }

  // Refunded, charged-back and cancelled purchases since `startTime` (ms),
  // subscriptions included (type=1). Pages through Google's answer.
  async function listVoided(startTime) {
    const out = [];
    let page = "";
    for (let i = 0; i < 20; i += 1) {
      const q = new URLSearchParams({ startTime: String(Math.floor(startTime)), type: "1", maxResults: "1000" });
      if (page) q.set("token", page);
      const url = `${apiBase}/androidpublisher/v3/applications/${encodeURIComponent(packageName)}/purchases/voidedpurchases?${q}`;
      const res = await timed(url, { headers: { Authorization: `Bearer ${await accessToken()}` } });
      if (!res.ok) throw new Error(`Google Play voided list failed (${res.status})`);
      const body = await res.json();
      for (const v of Array.isArray(body.voidedPurchases) ? body.voidedPurchases : []) if (v && typeof v.purchaseToken === "string") out.push({ token: v.purchaseToken, at: Number(v.voidedTimeMillis) || 0, reason: Number(v.voidedReason) || 0, source: Number(v.voidedSource) || 0 });
      page = body.tokenPagination && body.tokenPagination.nextPageToken;
      if (!page) break;
    }
    return out;
  }

  return { configured, packageName, getSubscription, acknowledge, decodeIntegrity, getProduct, consumeProduct, listVoided };
}

// Does Google's integrity verdict say: our app, from Google Play, on a real
// device, for this nonce, just now? Returns { ok, why }.
function judgeIntegrity(verdict, { packageName, nonce, now = Date.now(), certs = [], device = "device", licensed = false }) {
  if (!verdict || typeof verdict !== "object") return { ok: false, why: "no verdict" };
  const req = verdict.requestDetails || {};
  const app = verdict.appIntegrity || {};
  const dev = verdict.deviceIntegrity || {};
  const acct = verdict.accountDetails || {};
  if (req.requestPackageName !== packageName) return { ok: false, why: "different app" };
  if (!nonce || !sameSecret(String(req.nonce || "").replace(/=+$/, ""), String(nonce).replace(/=+$/, ""))) return { ok: false, why: "wrong nonce" };
  const at = Number(req.timestampMillis) || 0;
  if (!(Math.abs(now - at) < 10 * 60 * 1000)) return { ok: false, why: "old verdict" };
  if (app.appRecognitionVerdict !== "PLAY_RECOGNIZED") return { ok: false, why: `app ${app.appRecognitionVerdict || "unknown"}` };
  if (app.packageName && app.packageName !== packageName) return { ok: false, why: "different app" };
  if (certs.length) {
    const have = (Array.isArray(app.certificateSha256Digest) ? app.certificateSha256Digest : []).map((c) => String(c).replace(/=+$/, ""));
    if (!have.some((c) => certs.includes(c))) return { ok: false, why: "different signing key" };
  }
  const verdicts = Array.isArray(dev.deviceRecognitionVerdict) ? dev.deviceRecognitionVerdict : [];
  const needed = device === "strong" ? "MEETS_STRONG_INTEGRITY" : device === "basic" ? "MEETS_BASIC_INTEGRITY" : "MEETS_DEVICE_INTEGRITY";
  const okDevice = verdicts.includes(needed) || (needed === "MEETS_BASIC_INTEGRITY" && verdicts.includes("MEETS_DEVICE_INTEGRITY")) || (needed !== "MEETS_STRONG_INTEGRITY" && verdicts.includes("MEETS_STRONG_INTEGRITY"));
  if (!okDevice) return { ok: false, why: `device ${verdicts.join("+") || "unknown"}` };
  if (licensed && acct.appLicensingVerdict !== "LICENSED") return { ok: false, why: `licence ${acct.appLicensingVerdict || "unknown"}` };
  return { ok: true, why: "ok" };
}

// Real-time developer notifications arrive as Pub/Sub pushes:
// { message: { data: base64(JSON) } }. Returns the purchase token and kind.
function parseRtdn(body, packageName) {
  let outer = body;
  if (typeof outer === "string") {
    try {
      outer = JSON.parse(outer);
    } catch {
      return null;
    }
  }
  const data = outer && outer.message && outer.message.data;
  if (typeof data !== "string" || data.length > 16384) return null;
  let inner;
  try {
    inner = JSON.parse(Buffer.from(data, "base64").toString("utf8"));
  } catch {
    return null;
  }
  if (!inner || (packageName && inner.packageName !== packageName)) return null;
  if (inner.testNotification) return { kind: "test" };
  if (inner.subscriptionNotification && typeof inner.subscriptionNotification.purchaseToken === "string") {
    return { kind: "subscription", type: Number(inner.subscriptionNotification.notificationType) || 0, token: inner.subscriptionNotification.purchaseToken };
  }
  if (inner.voidedPurchaseNotification && typeof inner.voidedPurchaseNotification.purchaseToken === "string") {
    return { kind: "voided", token: inner.voidedPurchaseNotification.purchaseToken };
  }
  return { kind: "other" };
}

// ---------------------------------------------------------------------------
// Pub/Sub push authentication (Google's documented way): each push carries an
// OIDC token signed by Google for the service account set on the
// subscription. We check the signature with Google's published keys, the
// issuer, the audience, the service account email and the expiry.
// RTDN_OIDC_AUDIENCE: the audience set on the push subscription (by default
// the push URL). RTDN_OIDC_EMAIL: the push subscription's service account.
// ---------------------------------------------------------------------------
function createOidcVerifier(env = {}, fetchImpl = globalThis.fetch) {
  const audience = String(env.RTDN_OIDC_AUDIENCE || "").trim();
  const email = String(env.RTDN_OIDC_EMAIL || "").trim().toLowerCase();
  const certsUrl = String(env.GOOGLE_OIDC_CERTS_URL || "https://www.googleapis.com/oauth2/v3/certs");
  const configured = Boolean(audience && email);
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
        map.set(k.kid, crypto.createPublicKey({ key: { kty: k.kty, n: k.n, e: k.e }, format: "jwk" }));
      } catch {
        // skip a key we can't read
      }
    }
    const age = /max-age=(\d+)/.exec(String(res.headers.get("cache-control") || ""));
    keys = map;
    keysUntil = Date.now() + Math.min(24 * 3600, Math.max(300, age ? Number(age[1]) : 3600)) * 1000;
    return keys;
  }
  async function verify(authHeader, now = Date.now()) {
    if (!configured) return { ok: false, reason: "not configured" };
    const m = /^Bearer ([A-Za-z0-9_-]+)\.([A-Za-z0-9_-]+)\.([A-Za-z0-9_-]+)$/.exec(String(authHeader || ""));
    if (!m) return { ok: false, reason: "no token" };
    let head;
    let claims;
    try {
      head = JSON.parse(Buffer.from(m[1], "base64url").toString("utf8"));
      claims = JSON.parse(Buffer.from(m[2], "base64url").toString("utf8"));
    } catch {
      return { ok: false, reason: "bad token" };
    }
    if (!head || head.alg !== "RS256" || typeof head.kid !== "string") return { ok: false, reason: "bad algorithm" };
    let ks = await loadKeys(false);
    if (!ks.has(head.kid)) ks = await loadKeys(true); // Google rotated its keys
    const pub = ks.get(head.kid);
    if (!pub) return { ok: false, reason: "unknown key" };
    const good = crypto.verify("RSA-SHA256", Buffer.from(`${m[1]}.${m[2]}`), pub, Buffer.from(m[3], "base64url"));
    if (!good) return { ok: false, reason: "bad signature" };
    const sec = Math.floor(now / 1000);
    if (!["https://accounts.google.com", "accounts.google.com"].includes(claims.iss)) return { ok: false, reason: "issuer" };
    const auds = Array.isArray(claims.aud) ? claims.aud : [claims.aud];
    if (!auds.includes(audience)) return { ok: false, reason: "audience" };
    if (String(claims.email || "").toLowerCase() !== email || claims.email_verified !== true) return { ok: false, reason: "email" };
    if (!(Number(claims.exp) > sec - 60) || !(Number(claims.iat) < sec + 300)) return { ok: false, reason: "expired" };
    return { ok: true };
  }
  return { configured, verify };
}

// ---------------------------------------------------------------------------
// AdMob rewarded ads, server-side verification (SSV). AdMob calls
// GET /api/admob/ssv?...&signature=...&key_id=... after a player earns a
// reward. The signature (ECDSA P-256 / SHA-256) covers everything before
// "&signature=" and is checked with Google's published keys.
// ADS_SSV: off (default), log (check and log, still trust the app), enforce
// (rewards from ads count only after AdMob confirmed them here).
// ---------------------------------------------------------------------------
function createAdsVerifier(env = {}, fetchImpl = globalThis.fetch) {
  const mode = ["off", "log", "enforce"].includes(String(env.ADS_SSV || "")) ? String(env.ADS_SSV) : "off";
  const keysUrl = String(env.ADMOB_KEYS_URL || "https://www.gstatic.com/admob/reward/verifier-keys.json");
  const units = String(env.ADMOB_REWARDED_UNITS || "").split(",").map((s) => s.trim()).filter(Boolean);
  let keys = null;
  let keysUntil = 0;
  const seenTx = new Map(); // transaction_id -> time (replays)
  async function loadKeys(force) {
    if (!force && keys && Date.now() < keysUntil) return keys;
    const res = await fetchImpl(keysUrl, { signal: AbortSignal.timeout(8000) });
    if (!res.ok) throw new Error(`AdMob keys ${res.status}`);
    const body = await res.json();
    const map = new Map();
    for (const k of Array.isArray(body.keys) ? body.keys : []) {
      if (!k || k.keyId === undefined || typeof k.pem !== "string") continue;
      try {
        map.set(String(k.keyId), crypto.createPublicKey(k.pem));
      } catch {
        // skip
      }
    }
    keys = map;
    keysUntil = Date.now() + 24 * 3600 * 1000;
    return keys;
  }
  // rawQuery: the query string exactly as AdMob sent it (no leading "?")
  async function verify(rawQuery, now = Date.now()) {
    const q = String(rawQuery || "");
    if (q.length > 4096) return { ok: false, reason: "too long" };
    const i = q.indexOf("&signature=");
    if (i < 0) return { ok: false, reason: "no signature" };
    const message = q.slice(0, i);
    const params = new URLSearchParams(q);
    const sig = params.get("signature") || "";
    const keyId = params.get("key_id") || "";
    if (!sig || !keyId) return { ok: false, reason: "no signature" };
    let ks = await loadKeys(false);
    if (!ks.has(keyId)) ks = await loadKeys(true);
    const pub = ks.get(keyId);
    if (!pub) return { ok: false, reason: "unknown key" };
    let good = false;
    try {
      good = crypto.verify("sha256", Buffer.from(message), pub, Buffer.from(sig, "base64url"));
    } catch {
      good = false;
    }
    if (!good) return { ok: false, reason: "bad signature" };
    const ts = Number(params.get("timestamp")) || 0;
    if (Math.abs(now - ts) > 3600 * 1000) return { ok: false, reason: "too old" };
    const tx = String(params.get("transaction_id") || "");
    if (!/^[A-Za-z0-9_.:-]{8,100}$/.test(tx)) return { ok: false, reason: "no transaction id" };
    if (seenTx.has(tx)) return { ok: false, reason: "replayed" };
    for (const [t, at] of seenTx) if (now - at > 2 * 3600 * 1000) seenTx.delete(t);
    seenTx.set(tx, now);
    const unit = String(params.get("ad_unit") || "");
    if (units.length && !units.includes(unit)) return { ok: false, reason: "other ad unit" };
    return { ok: true, tx, user: String(params.get("user_id") || ""), placement: String(params.get("custom_data") || "").replace(/[^a-z]/g, "").slice(0, 20), unit };
  }
  return { mode, verify };
}

// ---------------------------------------------------------------------------
// Put it together.
// ---------------------------------------------------------------------------
function createSecurity(env = process.env, opts = {}) {
  const dataDir = opts.dataDir || env.DATA_DIR || path.join(__dirname, "data");
  // STORE=sqlite: the SQLite database (server-store-sqlite.js); otherwise the
  // JSON file. Both live in DATA_DIR, which must be a persistent disk.
  const storeOpts = { backupKeep: env.BACKUP_KEEP, backupEvery: opts.backupEvery || env.BACKUP_EVERY_MS };
  // STORE=turso: a hosted Turso database over HTTPS (server-store-turso.js),
  // for hosts without a persistent disk (Render's free plan).
  const storeKind = String(env.STORE || "").toLowerCase();
  const store =
    storeKind === "turso"
      ? require("./server-store-turso.js").createTursoStore(env, { fetch: opts.storeFetch, allowHttp: Boolean(opts.storeAllowHttp) || env.TURSO_ALLOW_LOCAL === "1", tries: opts.storeTries })
      : storeKind === "sqlite"
        ? require("./server-store-sqlite.js").createSqliteStore(dataDir, storeOpts)
        : createStore(dataDir, storeOpts);
  if (!store.ready) store.ready = Promise.resolve();
  if (!store.state.extra) store.state.extra = {};
  const ledger = createLedger(dataDir, { key: env.LEDGER_KEY });
  const audit = (type, acc, data) => ledger.record(type, acc, data);
  const key = loadSigningKey(env);
  const play = createPlay(env, opts.fetch);
  const productId = String(env.PLAY_PRODUCT_ID || "star_pass_monthly");
  // Diamond packs on sale: DIAMOND_PRODUCTS="pack_id:amount,..." (your Play
  // Console product ids). Empty: no diamonds are sold.
  const diamondPacks = Econ.diamondProducts(env.DIAMOND_PRODUCTS);
  // Coin packs on sale: COIN_PRODUCTS="pack_id:coins,..." (also Play Console
  // one-time products). An id can't be both a diamond and a coin pack.
  const coinPacks = Econ.diamondProducts(env.COIN_PRODUCTS);
  for (const id of Object.keys(coinPacks)) if (diamondPacks[id]) delete coinPacks[id];
  const ownerIds = new Set(String(env.OWNER_ACCOUNT_IDS || "").split(",").map((s) => s.trim()).filter((s) => ID_RE.test(s)));
  const ownerHash = String(env.OWNER_PASSWORD_HASH || "").trim();
  const ownerTotpRaw = String(env.OWNER_TOTP_SECRET || "").trim();
  const ownerTotp = base32Decode(ownerTotpRaw);
  const totpOn = ownerTotp.length >= 10;
  const totpBroken = Boolean(ownerTotpRaw) && !totpOn; // set but unusable: owner login fails closed
  const loginNeeded = Boolean(ownerHash || ownerTotpRaw);
  const totpSteps = new Map(); // accountId -> last used time step
  const ownerSessions = new Map(); // accountId -> until
  const tickets = new Map(); // accountId -> [{ id, at, beats }]
  const integrityMode = ["log", "enforce"].includes(String(env.INTEGRITY_MODE || "")) ? String(env.INTEGRITY_MODE) : "off";
  const integrityCerts = String(env.INTEGRITY_CERT_SHA256 || "").split(",").map((c) => c.trim().replace(/=+$/, "")).filter(Boolean);
  const integrityDevice = ["basic", "device", "strong"].includes(String(env.INTEGRITY_DEVICE || "")) ? String(env.INTEGRITY_DEVICE) : "device";
  const integrityLicensed = String(env.INTEGRITY_REQUIRE_LICENSED || "") === "1";
  const integrityHours = Math.max(1, Math.min(72, Number(env.INTEGRITY_HOURS) || 12));
  const nonces = new Map(); // accountId -> [{ n, at }]
  const ENT_DAYS = Math.max(1, Math.min(14, Number(env.ENTITLEMENT_DAYS) || 3));
  const TRANSFER_MS = 24 * 3600 * 1000;
  const { accounts, purchases } = store.state;
  if (key.temporary) console.warn("[security] ENTITLEMENT_PRIVATE_KEY is not set: using a temporary key, so Star Pass and owner items stay locked in the app. Run node tools/make-keys.js.");
  if (!play.configured) console.warn("[security] Google Play checks are off (PLAY_PACKAGE_NAME / PLAY_SERVICE_ACCOUNT_JSON not set).");
  if (!ownerIds.size && !ownerHash) console.warn("[security] No owner configured (OWNER_ACCOUNT_IDS / OWNER_PASSWORD_HASH): owner tools are off.");
  if (totpBroken) console.error("[security] OWNER_TOTP_SECRET is not a valid base32 secret: owner login is refused until it is fixed (node tools/owner-totp.js).");
  if (integrityMode !== "off" && !play.configured) console.error(`[security] INTEGRITY_MODE=${integrityMode} needs PLAY_PACKAGE_NAME and PLAY_SERVICE_ACCOUNT_JSON; integrity checks will fail until they are set.`);
  const nodeVerify = verifyWithNode(key.publicKey);
  const wallets = createWallets({
    env,
    sign: (payload) => signPayload(key, payload),
    verify: (token) => Sec.verifyWallet(token, key.publicKey, nodeVerify),
    accountExists: (id) => accounts.has(id),
    restored: store.state.restored,
    passActive: (a) => passActive(a),
    touch: () => store.touch(),
    audit
  });

  // Boss Forge: designs live on their forger's account; a small index maps
  // share codes to forgers (kept with the leaderboard-style extras).
  const forge = createForge({
    accounts,
    wallets,
    extra: store.state.extra,
    touch: () => store.touch(),
    audit,
    log: (m) => console.log(m),
    randInt: (n) => crypto.randomInt(0, n),
    newId: () => crypto.randomBytes(12).toString("hex"),
    // tests only: a shorter minimum fight
    minSeconds: env.FORGE_MIN_SECONDS !== undefined && env.FORGE_MIN_SECONDS !== "" ? Math.max(0, Number(env.FORGE_MIN_SECONDS) || 0) : undefined
  });

  function createAccount() {
    const id = `a_${b32(crypto.randomBytes(13)).slice(0, 20)}`;
    const token = crypto.randomBytes(32).toString("base64url");
    const now = Date.now();
    const account = { id, tokenHash: sha256(token), created: now, seen: now, rating: 1000, games: 0, wins: 0, grants: [], banned: false, pass: null };
    accounts.set(id, account);
    store.touch();
    return { account, token };
  }

  // Sign-in: Google accounts, guests and per-device sessions (server-auth.js).
  const google = opts.google || createGoogleVerifier(env, opts.fetch || globalThis.fetch);
  const facebook = opts.facebook || createFacebookVerifier(env, opts.fetch || globalThis.fetch);
  const auth = createAuth({
    accounts,
    env,
    touch: () => store.touch(),
    audit: (type, acc, data) => audit(type, acc, data),
    createAccount: () => createAccount(),
    hasProgress: (a) => {
      if (a.pass || (a.games || 0) > 0) return true;
      const w = a.wallet;
      if (!w || typeof w !== "object") return false;
      return (w.coins || 0) > 0 || (w.dia || 0) > 0 || (w.keys || 0) > 0 || ["skins", "weapons", "ships", "drones"].some((k) => Array.isArray(w[k]) && w[k].length > 0);
    }
  });
  if (!google.configured) console.warn("[security] Google Sign-In is off (GOOGLE_CLIENT_IDS not set): players play as guests.");
  if (!facebook.configured) console.warn("[security] Facebook Login is off (FACEBOOK_APP_ID / FACEBOOK_APP_SECRET not set).");

  function authenticate(auth) {
    if (!auth || typeof auth !== "object") return null;
    const id = String(auth.id || "");
    const token = String(auth.token || "");
    if (!ID_RE.test(id) || token.length < 32 || token.length > 64) return null;
    const account = accounts.get(id);
    if (!account || !sameSecret(sha256(token), account.tokenHash)) return null;
    account.seen = Date.now();
    return account;
  }

  function isOwner(account) {
    if (!account || account.banned) return false;
    const listed = ownerIds.has(account.id);
    if (!loginNeeded) return listed;
    const session = (ownerSessions.get(account.id) || 0) > Date.now();
    return ownerIds.size ? listed && session : session;
  }

  // An owner login is needed when OWNER_PASSWORD_HASH and/or OWNER_TOTP_SECRET
  // is set: the password, plus a fresh 6-digit code when two-step is on.
  function ownerLogin(account, password, code, now = Date.now()) {
    if (!account || !loginNeeded) return { ok: false, error: "Owner login is not set up." };
    if (ownerIds.size && !ownerIds.has(account.id)) return { ok: false, error: "This account is not an owner account." };
    const passOk = ownerHash ? checkPassword(password, ownerHash) : true;
    let step = 0;
    if (ownerTotpRaw) step = totpBroken ? -1 : checkTotp(ownerTotp, code, now, totpSteps.has(account.id) ? totpSteps.get(account.id) : -1);
    if (!passOk || step < 0) return { ok: false, error: ownerTotpRaw ? (ownerHash ? "Wrong password or code." : "Wrong code.") : "Wrong password." };
    if (ownerTotpRaw) totpSteps.set(account.id, step); // each code works once
    const until = now + 30 * 60 * 1000;
    ownerSessions.set(account.id, until);
    return { ok: true, until };
  }

  function passActive(account, now = Date.now()) {
    return Boolean(account && account.pass && account.pass.until > now && !account.banned);
  }

  function who(account) {
    return { owner: isOwner(account), pass: passActive(account), grants: account ? account.grants || [] : [], owned: account ? wallets.owned(account) : null };
  }

  function entitlement(account) {
    if (!account) return "";
    const now = Date.now();
    const owner = isOwner(account);
    const ownerUntil = loginNeeded ? ownerSessions.get(account.id) || 0 : 0;
    let exp = now + ENT_DAYS * 86400000;
    if (owner && ownerUntil) exp = Math.max(now + 60000, Math.min(exp, ownerUntil + ENT_DAYS * 86400000));
    return signPayload(key, {
      v: 1,
      acc: account.id,
      role: owner ? "owner" : "player",
      pass: passActive(account, now) ? account.pass.until : 0,
      grants: (account.grants || []).slice(0, 200),
      policy: store.state.policy,
      iat: now,
      exp
    });
  }

  // Leaderboard tickets: one per run, measured by the server's clock. While
  // the run goes on, the game's live score updates are kept with the ticket
  // (timed by the server), so the final score has to have grown in real time.
  function startRun(account) {
    const now = Date.now();
    const list = (tickets.get(account.id) || []).filter((t) => now - t.at < 3 * 3600 * 1000).slice(-2);
    const ticket = { id: crypto.randomBytes(12).toString("base64url"), at: now, beats: [], lastBeat: 0 };
    list.push(ticket);
    tickets.set(account.id, list);
    return ticket.id;
  }

  function beat(account, ticketId, score, wave, now = Date.now()) {
    if (!account || typeof ticketId !== "string") return false;
    const t = (tickets.get(account.id) || []).find((x) => sameSecret(x.id, ticketId));
    if (!t || now - t.lastBeat < 2500) return false;
    t.lastBeat = now;
    t.beats.push({ t: (now - t.at) / 1000, s: Math.max(0, Math.floor(Number(score) || 0)), w: Math.max(1, Math.floor(Number(wave) || 1)) });
    if (t.beats.length >= 1200) t.beats = t.beats.filter((_, i) => i % 2 === 1); // a very long run: keep every other one
    return true;
  }

  function useTicket(account, ticketId, now = Date.now()) {
    const list = tickets.get(account.id) || [];
    const i = list.findIndex((t) => sameSecret(t.id, String(ticketId || "")));
    if (i < 0) return null;
    const [t] = list.splice(i, 1);
    return { seconds: (now - t.at) / 1000, beats: t.beats || [] };
  }

  // ---- Play Integrity -------------------------------------------------------
  // INTEGRITY_MODE: off (default) | log (check and log, block nothing) |
  // enforce (leaderboard scores, ranked Quick Match and rewards from offline
  // play need a passing verdict from the last INTEGRITY_HOURS hours).
  function integrityNonce(account, now = Date.now()) {
    const list = (nonces.get(account.id) || []).filter((x) => now - x.at < 10 * 60 * 1000).slice(-2);
    const n = crypto.randomBytes(24).toString("base64url");
    list.push({ n, at: now });
    nonces.set(account.id, list);
    return n;
  }

  async function checkIntegrity(account, integrityToken, now = Date.now()) {
    if (integrityMode === "off") return { ok: true, mode: "off" };
    if (!play.configured) return { ok: false, error: "Integrity checks aren't set up on the server." };
    if (typeof integrityToken !== "string" || integrityToken.length < 20 || integrityToken.length > 20000) return { ok: false, error: "No integrity token." };
    let verdict;
    try {
      verdict = await play.decodeIntegrity(integrityToken);
    } catch {
      return { ok: false, error: "Couldn't reach Google. Try again in a moment." };
    }
    const sent = String((verdict && verdict.requestDetails && verdict.requestDetails.nonce) || "").replace(/=+$/, "");
    const list = nonces.get(account.id) || [];
    const i = list.findIndex((x) => now - x.at < 10 * 60 * 1000 && sameSecret(x.n, sent));
    // A verdict for a nonce this server didn't just hand to this account (a
    // replay, someone else's token) is refused and changes nothing.
    if (i < 0) return { ok: false, why: "wrong nonce", mode: integrityMode };
    const nonce = list.splice(i, 1)[0].n;
    const res = judgeIntegrity(verdict, { packageName: play.packageName, nonce, now, certs: integrityCerts, device: integrityDevice, licensed: integrityLicensed });
    account.integrity = { ok: res.ok, why: res.why, at: now, until: res.ok ? now + integrityHours * 3600 * 1000 : 0 };
    store.touch();
    if (!res.ok) console.log(`[integrity] ${account.id}: failed (${res.why})${integrityMode === "log" ? " - log only" : ""}`);
    return { ok: res.ok, why: res.ok ? undefined : res.why, until: account.integrity.until, mode: integrityMode };
  }

  function integrityOk(account, now = Date.now()) {
    if (integrityMode !== "enforce") return true;
    return Boolean(account && account.integrity && account.integrity.ok && account.integrity.until > now);
  }

  // ---- Account recovery -----------------------------------------------------
  // The recovery code is the account id and its secret. A new code replaces
  // the old one at once (every other device with the old one is signed out);
  // three new codes an hour at most.
  // The player asked to delete their account: the account, its wallet and
  // its secret go. Purchase records stay (only a hash of the purchase token
  // and a hash of the old account id) so a later refund or chargeback can
  // still be matched; see SECURITY_REPORT.md for what is kept and why.
  function deleteAccount(account) {
    if (!account || !accounts.has(account.id)) return false;
    const gone = `deleted:${sha256(account.id).slice(0, 16)}`;
    for (const rec of purchases.values()) if (rec && rec.acc === account.id) rec.acc = gone;
    accounts.delete(account.id);
    // a saved copy of the old signed wallet must never bring it back
    store.state.restored[account.id] = "deleted";
    store.touch();
    audit("account-delete", gone, {});
    return true;
  }

  // Find the account a Google Play / AdMob user tag belongs to.
  const tagIndex = new Map();
  function accountByTag(tag) {
    const t = String(tag || "");
    if (!/^[0-9a-f]{16,128}$/.test(t)) return null;
    let id = tagIndex.get(t);
    if (!id || !accounts.has(id)) {
      for (const a of accounts.values()) {
        const at = accountTag(a.id);
        tagIndex.set(at, a.id);
        if (at === t) id = a.id;
      }
    }
    return id ? accounts.get(id) || null : null;
  }

  function rotateToken(account, now = Date.now()) {
    account.rotations = (Array.isArray(account.rotations) ? account.rotations : []).filter((t) => now - t < 3600000);
    if (account.rotations.length >= 3) return null;
    account.rotations.push(now);
    const token = crypto.randomBytes(32).toString("base64url");
    account.tokenHash = sha256(token);
    store.touch();
    return token;
  }

  // Star Pass: check purchase tokens with Google and tie each one to a single
  // account. A token can move to a new account (a reinstall) once a day; the
  // old account then loses it.
  async function verifyPass(account, tokens) {
    if (!play.configured) return { ok: false, error: "Star Pass checks aren't set up on the server yet." };
    const list = (Array.isArray(tokens) ? tokens : [tokens]).map(String).filter((t) => t.length >= 10 && t.length <= 600 && /^[A-Za-z0-9._:-]+$/.test(t)).slice(0, 5);
    if (!list.length && account.pass && account.pass.token) list.push(account.pass.token);
    let best = null;
    let lastError = "";
    for (const token of list) {
      const h = sha256(token);
      const bound = purchases.get(h);
      let sub;
      try {
        sub = await play.getSubscription(token);
      } catch (error) {
        lastError = "Couldn't reach Google Play. Try again in a moment.";
        continue;
      }
      const res = Sec.passFromPlay(sub, { productId });
      // Bought for this account (the purchase carries this account's tag)?
      const tag = sub && sub.externalAccountIdentifiers ? sub.externalAccountIdentifiers.obfuscatedExternalAccountId : "";
      const forMe = Boolean(tag) && tag === accountTag(account.id);
      // A purchase moves to another account only when it was bought for that
      // account, or the account holding it has been away for 30 minutes (an
      // uninstalled game), or the link is a day old.
      const holder = bound && bound.acc !== account.id ? accounts.get(bound.acc) : null;
      const holderAway = !holder || Date.now() - (holder.seen || 0) > 30 * 60 * 1000;
      if (bound && bound.acc !== account.id && !forMe && !holderAway && Date.now() - bound.at < TRANSFER_MS) {
        lastError = "This Star Pass is already linked to another player.";
        continue;
      }
      if (!res.active) {
        if (account.pass && account.pass.token === token) {
          account.pass = { ...account.pass, until: 0, state: res.state || res.reason, checkedAt: Date.now() };
          store.touch();
        }
        lastError = "No active Star Pass on this purchase.";
        continue;
      }
      if (bound && bound.acc !== account.id) {
        const old = accounts.get(bound.acc);
        if (old && old.pass && old.pass.token === token) old.pass = null;
      }
      purchases.set(h, { acc: account.id, at: Date.now() });
      store.touch();
      if (res.needsAck) play.acknowledge(productId, token).catch(() => {});
      if (!best || res.until > best.until) best = { token, until: res.until, state: res.state };
    }
    if (best) {
      account.pass = { token: best.token, until: best.until, state: best.state, checkedAt: Date.now() };
      store.touch();
      return { ok: true, until: best.until };
    }
    return { ok: false, error: lastError || "No Star Pass purchase found." };
  }

  // Diamonds: check a one-time purchase with Google, make sure it was bought
  // for this account, credit it once (ever), then consume it so the pack can
  // be bought again. The game never decides how many diamonds anyone has.
  async function verifyDiamonds(account, pack, token) {
    if (!play.configured) return { ok: false, error: "Diamond purchases aren't set up on the server yet." };
    const id = String(pack || "");
    const kind = diamondPacks[id] ? "dia" : coinPacks[id] ? "coins" : "";
    const amount = diamondPacks[id] || coinPacks[id];
    if (!amount) return { ok: false, error: "That pack isn't on sale." };
    const t = String(token || "");
    if (t.length < 10 || t.length > 600 || !/^[A-Za-z0-9._:-]+$/.test(t)) return { ok: false, error: "That purchase doesn't look right." };
    const h = sha256(t);
    const key = `d:${h}`;
    const bound = purchases.get(key);
    if (bound && bound.acc !== account.id) return { ok: false, error: "This purchase belongs to another player." };
    if (bound && bound.pack && bound.pack !== id) return { ok: false, error: "That purchase is for a different pack." };
    if (bound) {
      // the credit must be saved before Google is told the pack was used
      Promise.resolve(store.flush()).then((ok) => {
        if (ok !== false) play.consumeProduct(id, t).catch(() => {});
      });
      return { ok: true, already: true };
    }
    let p;
    try {
      p = await play.getProduct(id, t);
    } catch {
      return { ok: false, error: "Couldn't reach Google Play. Try again in a moment." };
    }
    if (!p) return { ok: false, error: "Google Play doesn't know this purchase." };
    // purchaseState: 0 purchased, 1 cancelled, 2 pending
    if (Number(p.purchaseState) === 2) return { ok: false, pending: true, error: "The payment is still pending. Your diamonds arrive when it clears." };
    if (Number(p.purchaseState) !== 0) return { ok: false, error: "This purchase was cancelled." };
    const tag = String(p.obfuscatedExternalAccountId || "");
    if (!tag || tag !== accountTag(account.id)) return { ok: false, error: "This purchase was made for another player." };
    const qty = Math.max(1, Math.min(10, Math.floor(Number(p.quantity) || 1)));
    const res = kind === "coins" ? wallets.creditCoins(account, h, amount * qty) : wallets.creditDiamonds(account, h, amount * qty);
    if (!res.ok) return res;
    purchases.set(key, { acc: account.id, at: Date.now(), pack: id, n: amount * qty, kind });
    store.touch();
    // Save the credit to disk first. Only then let Google forget the purchase:
    // if the save fails, the purchase stays with Google and the next try
    // (the same token, recognised above) saves and consumes it.
    Promise.resolve(store.flush()).then((ok) => {
      if (ok !== false) play.consumeProduct(id, t).catch(() => {});
    });
    return { ok: true, kind, added: res.added || 0, already: res.already || undefined };
  }

  // A notification from Google (renewal, cancel, refund, revoke...): check the
  // token again and update whichever account holds it.
  // A coin or diamond pack Google refunded, charged back or cancelled: take
  // it back once, flag the account for a look, never ban automatically.
  function voidPack(token, reason) {
    const h = sha256(String(token || ""));
    const rec = purchases.get(`d:${h}`);
    if (!rec || rec.voided) return false;
    const account = accounts.get(rec.acc);
    rec.voided = Date.now();
    store.touch();
    if (!account) {
      audit("refund-orphan", rec.acc, { n: rec.n, kind: rec.kind || "dia", tok: h.slice(0, 16), reason });
      return true;
    }
    wallets.refund(account, rec.kind === "coins" ? "coins" : "dia", rec.n, h, reason);
    flagRisk(account, "refund", `${rec.kind === "coins" ? "coin" : "diamond"} pack refunded (${reason})`);
    store.flush();
    return true;
  }

  // Fraud signals: counted and kept for the owner to look at. Nothing here
  // takes action by itself.
  function flagRisk(account, kind, note) {
    if (!account.risk || typeof account.risk !== "object") account.risk = { refunds: 0, notes: [] };
    if (kind === "refund") account.risk.refunds = (account.risk.refunds || 0) + 1;
    account.risk.notes = [...(account.risk.notes || []), { at: Date.now(), kind, note: String(note).slice(0, 120) }].slice(-20);
    store.touch();
    audit("risk", account.id, { kind, note: String(note).slice(0, 120) });
    if (kind === "refund" && account.risk.refunds >= 3) console.warn(`[risk] account ${account.id} has ${account.risk.refunds} refunded purchases: worth a look (owner:find).`);
  }

  // Back-up for missed notifications: ask Google for refunds every few hours.
  async function checkVoided(now = Date.now()) {
    if (!play.configured || typeof play.listVoided !== "function") return 0;
    const meta = store.state.meta || (store.state.meta = {});
    const since = Math.max(now - 30 * 24 * 3600 * 1000, Number(meta.voidedAt) || now - 3 * 24 * 3600 * 1000);
    let list;
    try {
      list = await play.listVoided(since - 3600 * 1000);
    } catch (error) {
      console.error("[security] refund check failed:", error.message);
      return 0;
    }
    let n = 0;
    for (const v of list) {
      if (voidPack(v.token, `voided:${v.reason}`)) n += 1;
      else if (await onRtdn({ kind: "voided", token: v.token, fromPoll: true })) n += 1;
    }
    meta.voidedAt = now;
    store.touch();
    return n;
  }

  async function onRtdn(note) {
    if (!note || !note.token || !play.configured) return false;
    if (note.kind === "voided" && !note.fromPoll && voidPack(note.token, "rtdn")) return true;
    const bound = purchases.get(sha256(note.token));
    const account = bound && accounts.get(bound.acc);
    if (!account) return false;
    if (note.kind === "voided") {
      if (account.pass && account.pass.token === note.token) {
        if (account.pass.state === "VOIDED") return false;
        account.pass = { ...account.pass, until: 0, state: "VOIDED", checkedAt: Date.now() };
        audit("pass-voided", account.id, { tok: sha256(note.token).slice(0, 16) });
        flagRisk(account, "refund", "Star Pass refunded or revoked");
      }
      store.touch();
      return true;
    }
    let sub;
    try {
      sub = await play.getSubscription(note.token);
    } catch {
      return false;
    }
    const res = Sec.passFromPlay(sub, { productId });
    const cur = account.pass;
    // Only touch the pass this token belongs to (or a better one), never let an
    // old token's expiry switch off a newer subscription.
    if (!cur || cur.token === note.token || (res.active && res.until > (cur.until || 0))) {
      account.pass = { token: note.token, until: res.active ? res.until : 0, state: res.state || res.reason, checkedAt: Date.now() };
      store.touch();
    }
    return true;
  }

  // Passes about to run out (or not checked for a day) are checked again.
  async function recheckPasses(now = Date.now()) {
    if (!play.configured) return 0;
    let n = 0;
    for (const account of accounts.values()) {
      const p = account.pass;
      if (!p || !p.token) continue;
      const due = (p.until > 0 && p.until - now < 2 * 3600 * 1000) || now - (p.checkedAt || 0) > 24 * 3600 * 1000;
      if (!due || (p.until === 0 && now - (p.checkedAt || 0) < 24 * 3600 * 1000)) continue;
      await onRtdn({ kind: "subscription", token: p.token });
      n += 1;
      if (n >= 50) break;
    }
    return n;
  }

  function isListedOwner(id) {
    return ownerIds.has(String(id || ""));
  }

  function publicId(id) {
    return `p${sha256(`${store.state.salt}:${id}`).slice(0, 15)}`;
  }

  function findAccounts(q) {
    const text = String(q || "").trim().toLowerCase();
    const out = [];
    for (const a of accounts.values()) {
      if (!text || a.id.includes(text) || String(a.name || "").toLowerCase().includes(text)) out.push(publicAccount(a));
      if (out.length >= 20) break;
    }
    return out;
  }

  function publicAccount(a) {
    return { id: a.id, name: a.name || "", created: a.created, seen: a.seen, rating: a.rating, games: a.games, banned: Boolean(a.banned), pass: passActive(a) ? a.pass.until : 0, grants: a.grants || [], owner: ownerIds.has(a.id), risk: a.risk && (a.risk.refunds || (a.risk.notes || []).length) ? { refunds: a.risk.refunds || 0, notes: (a.risk.notes || []).slice(-5) } : undefined };
  }

  function setPolicy(item, cls) {
    const m = /^(skin|ship):([a-zA-Z0-9_-]{1,32})$/.exec(String(item || ""));
    if (!m) return false;
    if (cls === null || cls === "" || cls === "default") delete store.state.policy[item];
    else if (Sec.CLASSES.includes(cls)) store.state.policy[item] = cls;
    else return false;
    store.touch();
    return true;
  }

  function grant(accountId, item, on) {
    const a = accounts.get(String(accountId || ""));
    const m = /^(skin|ship):([a-zA-Z0-9_-]{1,32})$/.exec(String(item || ""));
    if (!a || !m) return false;
    const set = new Set(a.grants || []);
    if (on) set.add(item);
    else set.delete(item);
    a.grants = [...set].slice(0, 200);
    store.touch();
    return true;
  }

  return {
    forge,
    publicKey: key.publicKey,
    temporaryKey: key.temporary,
    playConfigured: play.configured,
    ownerConfigured: Boolean(ownerIds.size || ownerHash),
    ownerNeedsPassword: Boolean(ownerHash),
    ownerNeedsLogin: loginNeeded,
    ownerNeedsCode: Boolean(ownerTotpRaw),
    integrityMode,
    wallets,
    productId,
    accounts,
    store,
    createAccount,
    authenticate,
    auth,
    google,
    facebook,
    isOwner,
    ownerLogin,
    who,
    passActive,
    entitlement,
    startRun,
    beat,
    useTicket,
    integrityNonce,
    checkIntegrity,
    integrityOk,
    rotateToken,
    deleteAccount,
    accountByTag,
    verifyPass,
    verifyDiamonds,
    diamondPacks: () => Object.entries(diamondPacks).map(([id, amount]) => ({ id, amount })),
    coinPacks: () => Object.entries(coinPacks).map(([id, amount]) => ({ id, amount })),
    onRtdn,
    checkVoided,
    flagRisk,
    audit,
    ledgerFile: ledger.file,
    ledgerKeyed: ledger.keyed,
    recheckPasses,
    publicId,
    isListedOwner,
    findAccounts,
    publicAccount,
    setPolicy,
    grant,
    policy: () => store.state.policy,
    verifier: () => verifyWithNode(key.publicKey),
    parseRtdn: (body) => parseRtdn(body, play.packageName)
  };
}

module.exports = { createOidcVerifier, createAdsVerifier, createSecurity, hashPassword, checkPassword, accountTag, loadSigningKey, signPayload, verifyWithNode, parseRtdn, sameSecret, base32Decode, totpCode, checkTotp, judgeIntegrity, createStore };
