// Star Defender game server: serves the game, runs online matches and keeps the
// live global leaderboard. Plain Node.js, no packages to install:
//   node server.js            (PORT=3000 node server.js to change the port)
// Players connect over a WebSocket at /ws. The page can be opened from this
// server, or from anywhere else (the Android app, another web host) with
// STAR_DEFENDER_SERVER in online-config.js pointing here.
"use strict";

const http = require("http");
const fs = require("fs");
const path = require("path");
const crypto = require("crypto");
const Arena = require("./arena-core.js");
const Board = require("./scoreboard-core.js");
const Sec = require("./security-core.js");
const Econ = require("./economy-core.js");
const Cloud = require("./cloud-core.js");
const { createSecurity, sameSecret, createOidcVerifier, createAdsVerifier } = require("./server-security.js");

const PORT = Number(process.env.PORT || 8767);
const TICK_RATE = 30;
const SEND_EVERY = 2; // snapshots at 15 Hz
const ROOT = __dirname;
const DATA_DIR = process.env.DATA_DIR || path.join(ROOT, "data");
const BOARD_FILE = path.join(DATA_DIR, "leaderboard.json");
const MAX_ENTRIES = 5000;
const MAX_MESSAGE = 64 * 1024;
const VERSION = "online-6";
const EMOTES = Arena.EMOTE_COUNT || 32; // quick-chat lines and meme sounds
// Abuse limits. Mobile carriers put many players behind one address, so the
// per-address limits are generous; TRUST_PROXY=1 reads the real address from
// X-Forwarded-For (Render and similar hosts set it).
const MAX_CONN_PER_IP = Math.max(4, Number(process.env.MAX_CONN_PER_IP) || 64);
const NEW_ACCOUNTS_PER_IP_HOUR = Math.max(2, Number(process.env.NEW_ACCOUNTS_PER_IP_HOUR) || 40);
const TRUST_PROXY = process.env.TRUST_PROXY === "1";
const ALLOWED_ORIGINS = String(process.env.ALLOWED_ORIGINS || "").split(",").map((s) => s.trim()).filter(Boolean);
const security = createSecurity(process.env, { dataDir: DATA_DIR });

// ---------------------------------------------------------------------------
// Static files
// ---------------------------------------------------------------------------
const TYPES = {
  ".html": "text/html; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".mp3": "audio/mpeg",
  ".json": "application/json; charset=utf-8",
  ".webmanifest": "application/manifest+json",
  ".png": "image/png",
  ".jpg": "image/jpeg",
  ".webp": "image/webp",
  ".svg": "image/svg+xml",
  ".ico": "image/x-icon",
  ".md": "text/plain; charset=utf-8",
  ".txt": "text/plain; charset=utf-8"
};
// Only the game's own files are served; the server's code, tests, tools,
// docs and data never are.
const PUBLIC_FILES = new Set(["/delete-account.html", "/privacy.html", "/terms.html", "/cloud-core.js", "/index.html", "/styles.css", "/manifest.webmanifest", "/sw.js", "/online-config.js", "/game.js", "/scoreboard-core.js", "/mission-core.js", "/progression-core.js", "/armory-core.js", "/arena-core.js", "/paradox-core.js", "/cyber-core.js", "/cyber.js", "/extras-core.js", "/extras.js", "/extras.css", "/story.js", "/security-core.js", "/economy-core.js", "/beat-core.js", "/boot.js", "/i18n.js", "/i18n-data.js", "/multiplayer-client.js", "/meme-sounds.js", "/lang-pick.js", "/late-load.js", "/lobby.js", "/menu4.js", "/lobby-icons.js", "/pilot.svg", "/hangar.webp", "/menu-art.webp"]);
// game art and language files (one level deep, plain file names only)
const PUBLIC_DIRS = /^\/(icons|monsters|sounds|vendor|menu|menu2|menu3|menu4|menu5|menu5\/zones|evo|evo3d|ships|modes|howto|i18n-lang)\/[a-zA-Z0-9._-]+$/;

function securityHeaders(res, html) {
  res.setHeader("X-Content-Type-Options", "nosniff");
  res.setHeader("Referrer-Policy", "no-referrer");
  res.setHeader("Permissions-Policy", "camera=(), microphone=(self), geolocation=()");
  // Behind Render (or any HTTPS proxy) browsers are told to use HTTPS only.
  if (TRUST_PROXY || process.env.HSTS === "1") res.setHeader("Strict-Transport-Security", "max-age=31536000; includeSubDomains");
  if (html) {
    res.setHeader("Content-Security-Policy", "default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline' https://fonts.googleapis.com; font-src 'self' data: https://fonts.gstatic.com; img-src 'self' data: blob:; media-src 'self' data: blob:; connect-src 'self' https: wss: ws:; worker-src 'self'; frame-ancestors 'self'; base-uri 'none'; form-action 'none'; object-src 'none'");
    res.setHeader("X-Frame-Options", "SAMEORIGIN");
  }
}

function clientIp(req) {
  if (TRUST_PROXY) {
    const xff = String(req.headers["x-forwarded-for"] || "").split(",").map((s) => s.trim()).filter(Boolean);
    if (xff.length) return xff[xff.length - 1];
  }
  return String(req.socket.remoteAddress || "");
}

function cors(res) {
  res.setHeader("Access-Control-Allow-Origin", process.env.CORS_ORIGIN || "*");
  res.setHeader("Access-Control-Allow-Methods", "GET, OPTIONS");
  res.setHeader("Access-Control-Allow-Headers", "Content-Type");
}

function sendJson(res, status, body) {
  cors(res);
  securityHeaders(res, false);
  res.writeHead(status, { "Content-Type": TYPES[".json"], "Cache-Control": "no-store" });
  res.end(JSON.stringify(body));
}

function serveStatic(req, res, pathname) {
  let rel;
  try {
    rel = decodeURIComponent(pathname);
  } catch {
    // a broken %-escape used to throw here and stop the whole server
    res.writeHead(400, { "Content-Type": "text/plain" });
    return res.end("Bad request");
  }
  if (rel === "/" || rel.endsWith("/")) rel = "/index.html";
  if (!PUBLIC_FILES.has(rel) && !PUBLIC_DIRS.test(rel)) return notFound(res);
  const file = path.normalize(path.join(ROOT, rel));
  if (!file.startsWith(ROOT + path.sep)) return notFound(res);
  if (rel === "/online-config.js") return serveConfig(req, res, file);
  fs.stat(file, (err, stat) => {
    if (err || !stat.isFile()) return notFound(res);
    const ext = path.extname(file).toLowerCase();
    securityHeaders(res, ext === ".html");
    res.writeHead(200, {
      "Content-Type": TYPES[ext] || "application/octet-stream",
      "Content-Length": stat.size,
      "Cache-Control": ext === ".html" || file.endsWith("sw.js") ? "no-cache" : "public, max-age=300"
    });
    if (req.method === "HEAD") return res.end();
    fs.createReadStream(file).pipe(res);
  });
}

// The page served by this server gets this server's public signing key, so
// the web version checks entitlements like the app does.
function serveConfig(req, res, file) {
  fs.readFile(file, "utf8", (err, text) => {
    if (err) return notFound(res);
    let body = text;
    // the page came from this server, so this server's own key is the one to trust
    // (it overrides any key written in the file, e.g. after the key was changed)
    if (!security.temporaryKey) body += `\nwindow.STAR_DEFENDER_PUBLIC_KEY = "${security.publicKey}";\n`;
    securityHeaders(res, false);
    res.writeHead(200, { "Content-Type": TYPES[".js"], "Cache-Control": "no-cache" });
    res.end(req.method === "HEAD" ? undefined : body);
  });
}

function notFound(res) {
  res.writeHead(404, { "Content-Type": "text/plain" });
  res.end("Not found");
}

// Google Play real-time developer notifications (Pub/Sub push).
// Preferred: Pub/Sub push authentication (RTDN_OIDC_AUDIENCE + RTDN_OIDC_EMAIL):
// every push must carry a Google-signed OIDC token for that service account.
// Fallback (older setups): the push URL carries ?token=<RTDN_SECRET>.
// With neither set, every push is refused. With both set, both must pass.
const oidc = createOidcVerifier(process.env);
async function rtdnAllowed(req, url) {
  const secret = String(process.env.RTDN_SECRET || "");
  if (!oidc.configured && !secret) return false;
  if (secret && !sameSecret(url.searchParams.get("token") || "", secret)) return false;
  if (oidc.configured) {
    try {
      const r = await oidc.verify(req.headers.authorization);
      if (!r.ok) {
        console.warn(`[rtdn] push refused: ${r.reason}`);
        return false;
      }
    } catch (error) {
      console.error(`[rtdn] could not check the push token: ${error.message}`);
      return false;
    }
  }
  return true;
}

function handleRtdn(req, res, url) {
  req.pause();
  rtdnAllowed(req, url).then((ok) => {
    if (!ok) {
      // read and drop the body (up to the same 64 KB limit), then say no
      let size = 0;
      req.on("data", (c) => {
        size += c.length;
        if (size > 65536) req.destroy();
      });
      req.on("end", () => {
        res.writeHead(403);
        res.end();
      });
      req.resume();
      return;
    }
    req.resume();
    readRtdn(req, res);
  });
}

function readRtdn(req, res) {
  let size = 0;
  const chunks = [];
  req.on("data", (c) => {
    size += c.length;
    if (size > 65536) {
      req.destroy();
      return;
    }
    chunks.push(c);
  });
  req.on("end", () => {
    const note = security.parseRtdn(Buffer.concat(chunks).toString("utf8"));
    // Answer at once so Pub/Sub doesn't retry; the check runs after.
    res.writeHead(note ? 204 : 400);
    res.end();
    if (note && (note.kind === "subscription" || note.kind === "voided")) {
      security.audit("rtdn", "", { kind: note.kind, type: note.type || undefined });
      security.onRtdn(note).then((changed) => {
        if (changed) refreshEntitlements();
      }).catch((error) => console.error("RTDN check failed:", error.message));
    }
  });
}

// AdMob server-side verification callback (see createAdsVerifier).
const adsSsv = createAdsVerifier(process.env);
const ssvLimit = new Map(); // address -> [times]
function handleSsv(req, res) {
  const ip = clientIp(req);
  const now = Date.now();
  const times = (ssvLimit.get(ip) || []).filter((t) => now - t < 60000);
  times.push(now);
  ssvLimit.set(ip, times);
  if (ssvLimit.size > 5000) ssvLimit.clear();
  if (adsSsv.mode === "off" || times.length > 120) {
    res.writeHead(adsSsv.mode === "off" ? 404 : 429);
    return res.end();
  }
  const raw = String(req.url || "").split("?")[1] || "";
  adsSsv.verify(raw).then((r) => {
    if (!r.ok) {
      console.warn(`[ads] AdMob callback refused: ${r.reason}`);
      res.writeHead(r.reason === "replayed" ? 200 : 400);
      return res.end();
    }
    const account = security.accountByTag(r.user);
    if (account) {
      security.wallets.adCredit(account, r.placement, r.tx);
      // a phone waiting for it gets its wallet back with the credit
      for (const c of clients) if (c.account === account) c.send("adok", { placement: r.placement });
    } else console.warn("[ads] AdMob callback for an unknown player");
    res.writeHead(200);
    res.end();
  }).catch((error) => {
    console.error(`[ads] could not check an AdMob callback: ${error.message}`);
    res.writeHead(500);
    res.end();
  });
}

const server = http.createServer((req, res) => {
  const url = new URL(req.url, "http://localhost");
  if (req.method === "OPTIONS") {
    cors(res);
    res.writeHead(204);
    return res.end();
  }
  if (url.pathname === "/api/status") {
    return sendJson(res, 200, { game: "star-defender", version: VERSION, online: clients.size, rooms: rooms.size, players: board.size, searching: queue.size, duelsMade: matchesMade, secure: { accounts: true, signing: !security.temporaryKey, publicKey: security.temporaryKey ? "" : security.publicKey, wallet: true } });
    // (which protections are switched on, e.g. owner login or Play Integrity, is no longer public:
    // it only helps an attacker choose where to push)
  }
  if (url.pathname === "/api/leaderboard") {
    const lists = publicLists(Board.boardLists(board, Date.now(), 50));
    delete lists._full;
    return sendJson(res, 200, lists);
  }
  if (url.pathname === "/api/play/rtdn" && req.method === "POST") return handleRtdn(req, res, url);
  if (url.pathname === "/api/admob/ssv" && req.method === "GET") return handleSsv(req, res);
  if (req.method !== "GET" && req.method !== "HEAD") {
    res.writeHead(405);
    return res.end();
  }
  serveStatic(req, res, url.pathname);
});

// ---------------------------------------------------------------------------
// Minimal WebSocket (RFC 6455) so the server needs no packages
// ---------------------------------------------------------------------------
const GUID = "258EAFA5-E914-47DA-95CA-C5AB0DC85B11";
let nextConn = 1;

class Conn {
  constructor(socket, ip = "") {
    this.id = `c${(nextConn++).toString(36)}${crypto.randomBytes(2).toString("hex")}`;
    this.socket = socket;
    this.buf = Buffer.alloc(0);
    this.frags = [];
    this.fragOp = 0;
    this.open = true;
    this.lastSeen = Date.now();
    this.lastMsg = Date.now();
    this.playerId = "";
    this.profile = Arena.cleanProfile({});
    this.roomCode = "";
    this.watchRooms = false;
    this.watchBoard = false;
    this.lastScoreAt = 0;
    this.rate = { at: Date.now(), n: 0 };
    this.ip = ip;
    this.account = null; // set by a valid "hello" with account credentials
    this.fragBytes = 0;
    // per-kind limits on top of the overall flood guard
    this.limits = {
      room: Sec.bucket(2, 6), // create / join / queue / quick
      profile: Sec.bucket(4, 8),
      pass: Sec.bucket(0.2, 2),
      owner: Sec.bucket(3, 10),
      ownerLogin: Sec.bucket(1 / 60, 5),
      run: Sec.bucket(0.5, 3),
      wallet: Sec.bucket(2, 12),
      integrity: Sec.bucket(0.1, 3),
      account: Sec.bucket(0.02, 3),
      auth: Sec.bucket(0.2, 6), // sign-in: nonce, Google, confirm, logout
      cloud: Sec.bucket(0.2, 5),
      cyber: Sec.bucket(0.5, 6), // Cyber Infiltration: start / finish / title
      forge: Sec.bucket(0.5, 6) // Boss Forge: save / delete / start / finish
    };
    socket.on("data", (chunk) => this.onData(chunk));
    socket.on("close", () => this.closed());
    socket.on("error", () => this.closed());
  }

  onData(chunk) {
    this.buf = this.buf.length ? Buffer.concat([this.buf, chunk]) : chunk;
    if (this.buf.length > MAX_MESSAGE * 2) return this.close(1009);
    for (;;) {
      if (this.buf.length < 2) return;
      const b0 = this.buf[0];
      const b1 = this.buf[1];
      const fin = (b0 & 0x80) !== 0;
      const op = b0 & 0x0f;
      const masked = (b1 & 0x80) !== 0;
      let len = b1 & 0x7f;
      let off = 2;
      if (len === 126) {
        if (this.buf.length < 4) return;
        len = this.buf.readUInt16BE(2);
        off = 4;
      } else if (len === 127) {
        if (this.buf.length < 10) return;
        if (this.buf.readUInt32BE(2) !== 0) return this.close(1009);
        len = this.buf.readUInt32BE(6);
        off = 10;
      }
      if (len > MAX_MESSAGE) return this.close(1009);
      if (!masked) return this.close(1002);
      if (this.buf.length < off + 4 + len) return;
      const mask = this.buf.subarray(off, off + 4);
      off += 4;
      const payload = Buffer.from(this.buf.subarray(off, off + len));
      for (let i = 0; i < len; i += 1) payload[i] ^= mask[i & 3];
      this.buf = this.buf.subarray(off + len);
      this.lastSeen = Date.now();
      if (op === 0x8) return this.close(1000);
      if (op === 0x9) {
        this.frame(0xa, payload);
        continue;
      }
      if (op === 0xa) continue;
      if (op === 0x1 || op === 0x2 || op === 0x0) {
        this.lastMsg = Date.now();
        if (op !== 0x0) this.fragOp = op;
        // a message split into many fragments is held to the same size limit
        this.fragBytes += payload.length;
        if (this.fragBytes > MAX_MESSAGE) return this.close(1009);
        this.frags.push(payload);
        if (fin) {
          const message = Buffer.concat(this.frags);
          this.frags = [];
          this.fragBytes = 0;
          if (this.fragOp === 0x1) this.onText(message.toString("utf8"));
        }
        continue;
      }
      return this.close(1002);
    }
  }

  frame(op, payload) {
    if (!this.open || this.socket.destroyed) return;
    const len = payload.length;
    let head;
    if (len < 126) {
      head = Buffer.from([0x80 | op, len]);
    } else if (len < 65536) {
      head = Buffer.alloc(4);
      head[0] = 0x80 | op;
      head[1] = 126;
      head.writeUInt16BE(len, 2);
    } else {
      head = Buffer.alloc(10);
      head[0] = 0x80 | op;
      head[1] = 127;
      head.writeUInt32BE(0, 2);
      head.writeUInt32BE(len, 6);
    }
    this.socket.write(Buffer.concat([head, payload]));
  }

  send(t, d, id) {
    if (!this.open) return;
    // Under backpressure, skip frequent updates rather than queue them.
    if (t === "state" && this.socket.writableLength > 256 * 1024) return;
    const body = id === undefined ? { t, d } : { t, d, id };
    this.frame(0x1, Buffer.from(JSON.stringify(body)));
  }

  onText(text) {
    const now = Date.now();
    if (now - this.rate.at > 1000) {
      this.rate = { at: now, n: 0 };
    }
    this.rate.n += 1;
    // flood guard: past 90 messages a second they are ignored, and a client that
    // keeps hammering (300+ in a second) is disconnected so it can't slow the server
    if (this.rate.n > 300) {
      console.log(`[flood] closed a connection from ${this.ip || "?"} (${this.rate.n} messages in a second)`);
      return this.close(1008);
    }
    if (this.rate.n > 90) return;
    let msg;
    try {
      msg = JSON.parse(text);
    } catch {
      return;
    }
    if (!msg || typeof msg.t !== "string") return;
    try {
      handle(this, msg.t, msg.d || {}, (reply) => this.send("reply", reply, msg.id));
    } catch (error) {
      console.error("message error", msg.t, error);
    }
  }

  close(code = 1000) {
    if (!this.open) return;
    try {
      const body = Buffer.alloc(2);
      body.writeUInt16BE(code, 0);
      this.frame(0x8, body);
    } catch {
      // socket already gone
    }
    this.open = false;
    this.socket.end();
    setTimeout(() => this.socket.destroy(), 800);
    this.closed();
  }

  closed() {
    this.open = false;
    if (!clients.has(this)) return;
    clients.delete(this);
    const n = (ipConns.get(this.ip) || 1) - 1;
    if (n > 0) ipConns.set(this.ip, n);
    else ipConns.delete(this.ip);
    queue.delete(this);
    if (!holdSeat(this)) leaveRoom(this);
    live.delete(this.playerId);
    onlineChanged();
  }
}

const ipConns = new Map(); // address -> open connections

server.on("upgrade", (req, socket) => {
  let url;
  try {
    url = new URL(req.url, "http://localhost");
  } catch {
    socket.destroy();
    return;
  }
  const key = req.headers["sec-websocket-key"];
  if (url.pathname !== "/ws" || String(req.headers.upgrade || "").toLowerCase() !== "websocket" || !key) {
    socket.destroy();
    return;
  }
  // Optional: only pages from these origins may connect (the Android app's
  // file:// page sends "null"; list it too if you set this).
  if (ALLOWED_ORIGINS.length && !ALLOWED_ORIGINS.includes(String(req.headers.origin || "null"))) {
    socket.destroy();
    return;
  }
  const ip = clientIp(req);
  if ((ipConns.get(ip) || 0) >= MAX_CONN_PER_IP) {
    socket.destroy();
    return;
  }
  ipConns.set(ip, (ipConns.get(ip) || 0) + 1);
  const accept = crypto.createHash("sha1").update(key + GUID).digest("base64");
  socket.write(
    "HTTP/1.1 101 Switching Protocols\r\n" +
    "Upgrade: websocket\r\n" +
    "Connection: Upgrade\r\n" +
    `Sec-WebSocket-Accept: ${accept}\r\n\r\n`
  );
  socket.setNoDelay(true);
  socket.setTimeout(0);
  const conn = new Conn(socket, ip);
  clients.add(conn);
  conn.send("welcome", { id: conn.id, version: VERSION, online: clients.size });
  onlineChanged();
});

// ---------------------------------------------------------------------------
// Lobby, rooms and matchmaking
// ---------------------------------------------------------------------------
const clients = new Set();
const rooms = new Map(); // code -> { arena, members:Set<Conn>, lastVersion, tick }

function profileFrom(d) {
  return Arena.cleanProfile(d && typeof d === "object" ? d : {});
}

// What other players see is checked against the server's records: the Star
// Pass flag comes from the verified subscription, and a restricted skin
// (Star Pass or owner-only) the account isn't entitled to shows as the default.
function enforceProfile(conn, prof) {
  const who = security.who(conn.account);
  const out = { ...prof, pass: who.pass };
  if (!Sec.mayUse("skin", out.skin, who, security.policy())) out.skin = "nova";
  if (!Sec.mayUse("ship", out.ship, who, security.policy())) out.ship = "balanced";
  return out;
}

function sendEntitlement(conn) {
  if (!conn.account) return;
  conn.send("ent", { ent: security.entitlement(conn.account), role: security.isOwner(conn.account) ? "owner" : "player", rating: conn.account.rating });
}

// A changed wallet (online match coins, owner tools) goes to every connection
// of that account, and what others see of the pilot is checked again.
function sendWallet(accountId) {
  for (const c of clients) {
    if (!c.account || c.account.id !== accountId) continue;
    c.send("wal", { wal: security.wallets.token(c.account) });
    refreshProfile(c);
  }
}

function refreshProfile(conn) {
  conn.profile = enforceProfile(conn, conn.profile);
  const entry = roomOf(conn);
  if (entry) Arena.setProfile(entry.arena, conn.id, conn.profile);
}

// Wallet requests may carry events (rewards earned since the last sync).
// With INTEGRITY_MODE=enforce they only count from an app that passed the
// Play Integrity check; they stay in the game's outbox until then.
function walletEvents(conn, d) {
  const events = Array.isArray(d.events) ? d.events : [];
  const legacy = d.legacy && typeof d.legacy === "object" ? d.legacy : null;
  const restore = typeof d.restore === "string" && d.restore.length < 30000 ? d.restore : "";
  if (!events.length && !legacy && !restore) return { done: [], capped: 0 };
  if (!security.integrityOk(conn.account)) return { done: [], capped: 0, integrity: true };
  const res = security.wallets.sync(conn.account, events, legacy, Date.now(), restore);
  if (res.imported || res.done.length) refreshProfile(conn);
  return res;
}

function walletReply(conn, res, extra = {}) {
  return { ok: true, ...extra, done: res.done, capped: res.capped || 0, integrity: res.integrity || undefined, imported: res.imported || undefined, wal: security.wallets.token(conn.account), login: security.wallets.loginState(conn.account) };
}

// After a change on the server (owner tools, a Google notification), every
// connected player gets fresh entitlements and a re-checked profile.
function refreshEntitlements(accountId) {
  for (const c of clients) {
    if (!c.account || (accountId && c.account.id !== accountId)) continue;
    sendEntitlement(c);
    c.profile = enforceProfile(c, c.profile);
    const entry = roomOf(c);
    if (entry) Arena.setProfile(entry.arena, c.id, c.profile);
  }
}

function openRooms() {
  const list = [];
  for (const r of rooms.values()) {
    const a = r.arena;
    if (!a.isPublic) continue;
    const joinable = a.players.length < Arena.MAX_PLAYERS && (a.status === "lobby" || a.status === "ended" || (a.status === "playing" && a.mode === "coop"));
    if (!joinable) continue;
    const host = a.players.find((p) => p.id === a.hostId);
    list.push({ code: a.code, mode: a.mode, status: a.status, n: a.players.length, max: Arena.MAX_PLAYERS, host: host ? host.name : "", wave: a.wave });
  }
  return list.slice(0, 30);
}

let onlineTimer = null;
function onlineChanged() {
  if (onlineTimer) return;
  onlineTimer = setTimeout(() => {
    onlineTimer = null;
    const rooms = openRooms();
    const playing = [...clients].filter((c) => c.roomCode).length;
    for (const c of clients) {
      c.send("online", { count: clients.size, playing, rooms: c.watchRooms ? rooms : undefined });
    }
    // send the "players online" tick less often as the crowd grows, so a big
    // lobby doesn't spend the server's time on constant broadcasts
  }, clients.size < 200 ? 400 : Math.min(10000, clients.size * 2 + 2000));
}

function makeRoom(mode, isPublic, extra = {}) {
  const code = Arena.makeCode((c) => rooms.has(c));
  const arena = Arena.createRoom({ code, mode, isPublic, pvpTime: Number(process.env.PVP_SECONDS) || 0, roundTime: Number(process.env.ROUND_SECONDS) || 0, ...extra });
  const entry = { arena, members: new Set(), lastVersion: -1, tick: 0, away: null, lastPingPush: 0 };
  rooms.set(code, entry);
  return entry;
}

function joinRoom(conn, entry) {
  if (conn.roomCode && conn.roomCode !== entry.arena.code) leaveRoom(conn);
  const result = Arena.addPlayer(entry.arena, conn.id, conn.profile);
  if (!result.ok) return result;
  queue.delete(conn);
  entry.members.add(conn);
  conn.roomCode = entry.arena.code;
  // A private key for this seat: if the connection drops mid-duel, the same
  // player can take the seat back for a few seconds.
  conn.seat = crypto.randomBytes(12).toString("base64url");
  conn.send("seat", { code: entry.arena.code, token: conn.seat });
  const me = entry.arena.players.find((p) => p.id === conn.id);
  if (me && Number.isFinite(conn.rtt)) me.ping = conn.rtt;
  live.delete(conn.playerId);
  pushRoom(entry);
  onlineChanged();
  return { ok: true, room: Arena.roomInfo(entry.arena), you: conn.id };
}

function leaveRoom(conn) {
  const entry = rooms.get(conn.roomCode);
  conn.roomCode = "";
  conn.seat = "";
  if (!entry) return;
  entry.members.delete(conn);
  Arena.removePlayer(entry.arena, conn.id);
  if (!entry.members.size) rooms.delete(entry.arena.code);
  else pushRoom(entry);
  if (conn.open) conn.send("room", null);
  onlineChanged();
}

function pushRoom(entry) {
  entry.lastVersion = entry.arena.version;
  const info = Arena.roomInfo(entry.arena);
  if (entry.away) info.wait = { id: entry.away.id, name: entry.away.name, left: Math.max(0, Math.ceil((entry.away.until - Date.now()) / 1000)) };
  for (const m of entry.members) m.send("room", info);
}

// ---------------------------------------------------------------------------
// Reconnecting: a duel pauses for up to 10 seconds while a player who lost
// their connection comes back. Anyone else leaving ends it as before.
// ---------------------------------------------------------------------------
const HOLD_SEAT_MS = 10000;

function holdSeat(conn) {
  const entry = rooms.get(conn.roomCode);
  if (!entry || !conn.seat || conn.leaving) return false;
  const a = entry.arena;
  if (a.mode !== "pvp" || (a.status !== "playing" && a.status !== "countdown")) return false;
  if (entry.away) return false;
  const p = a.players.find((x) => x.id === conn.id);
  if (!p) return false;
  entry.members.delete(conn);
  if (!entry.members.size) {
    entry.members.add(conn);
    return false;
  }
  conn.roomCode = "";
  p.away = true;
  p.input = { dx: 0, dy: 0, fire: false };
  entry.away = { id: conn.id, token: conn.seat, until: Date.now() + HOLD_SEAT_MS, name: p.name, shown: -1 };
  a.version += 1;
  pushRoom(entry);
  onlineChanged();
  return true;
}

function resumeSeat(conn, resume) {
  if (!resume || typeof resume !== "object") return null;
  const entry = rooms.get(String(resume.code || "").toUpperCase());
  if (!entry || !entry.away || entry.away.token !== String(resume.token || "")) return null;
  const a = entry.arena;
  const p = a.players.find((x) => x.id === entry.away.id);
  if (!p) return null;
  if (conn.roomCode && conn.roomCode !== a.code) leaveRoom(conn);
  queue.delete(conn);
  conn.id = entry.away.id;
  conn.seat = entry.away.token;
  conn.roomCode = a.code;
  entry.away = null;
  entry.members.add(conn);
  p.away = false;
  p.inv = Math.max(p.inv, 1.5);
  a.version += 1;
  pushRoom(entry);
  onlineChanged();
  return entry;
}

function roomOf(conn) {
  return rooms.get(conn.roomCode) || null;
}

function quickMatch(conn, mode) {
  const want = mode === "pvp" ? "pvp" : "coop";
  if (want === "pvp") {
    const waiting = [...queue.entries()].filter(([c]) => c !== conn && c.open).sort((x, y) => x[1].since - y[1].since)[0];
    if (waiting) {
      const entry = startDuel(waiting[0], waiting[1], conn, { rating: conn.account ? conn.account.rating : 1000, since: Date.now() });
      return { ok: true, room: Arena.roomInfo(entry.arena), you: conn.id };
    }
  }
  let best = null;
  for (const r of rooms.values()) {
    const a = r.arena;
    if (!a.isPublic || a.mode !== want || a.players.length >= Arena.MAX_PLAYERS) continue;
    const ok = a.status === "lobby" || a.status === "ended" || (a.status === "playing" && a.mode === "coop");
    if (!ok) continue;
    // Prefer games that are waiting to start, then the fullest one.
    const score = (a.status === "lobby" ? 10 : 0) + a.players.length;
    if (!best || score > best.score) best = { r, score };
  }
  return joinRoom(conn, best ? best.r : makeRoom(want, true));
}

// ---------------------------------------------------------------------------
// Quick Match queue: 1v1 duels. Players are paired with the closest rating;
// the allowed gap widens the longer someone waits, and after 6 seconds anyone
// will do. A pair is taken out of the queue at once and dropped into its own
// 2-seat room that starts by itself.
// ---------------------------------------------------------------------------
const queue = new Map(); // conn -> { rating, since }

function cleanRating(v) {
  const n = Math.round(Number(v));
  return Number.isFinite(n) ? Math.max(100, Math.min(4000, n)) : 1000;
}

function ratingWindow(entry, now) {
  const waited = (now - entry.since) / 1000;
  return waited >= 6 ? Infinity : 150 + 150 * waited;
}

function rivalCard(conn, entry) {
  const p = conn.profile || {};
  return { name: p.name || "Pilot", avatar: p.avatar || "", skin: p.skin || "nova", rating: entry.rating };
}

function startDuel(a, ea, b, eb) {
  queue.delete(a);
  queue.delete(b);
  if (a.roomCode) leaveRoom(a);
  if (b.roomCode) leaveRoom(b);
  const entry = makeRoom("pvp", false, { duel: true, max: 2 });
  joinRoom(a, entry);
  joinRoom(b, entry);
  const now = Date.now();
  for (const [c, e] of [[a, ea], [b, eb]]) {
    const p = entry.arena.players.find((x) => x.id === c.id);
    if (p) {
      p.rating = e.rating;
      p.ready = true;
    }
  }
  // who is who for the rating update when the duel ends
  entry.accounts = { [a.id]: a.account ? a.account.id : "", [b.id]: b.account ? b.account.id : "" };
  Arena.start(entry.arena);
  pushRoom(entry);
  a.send("matched", { room: Arena.roomInfo(entry.arena), you: a.id, rival: rivalCard(b, eb), waited: now - ea.since });
  b.send("matched", { room: Arena.roomInfo(entry.arena), you: b.id, rival: rivalCard(a, ea), waited: now - eb.since });
  matchesMade += 1;
  return entry;
}

let matchesMade = 0;

function pairQueue() {
  if (!queue.size) return;
  const now = Date.now();
  for (const c of [...queue.keys()]) if (!c.open || !clients.has(c)) queue.delete(c);
  const list = [...queue.entries()].sort((x, y) => x[1].since - y[1].since);
  const used = new Set();
  for (const [a, ea] of list) {
    if (used.has(a)) continue;
    let best = null;
    for (const [b, eb] of list) {
      if (b === a || used.has(b)) continue;
      const gap = Math.abs(ea.rating - eb.rating);
      if (gap > Math.max(ratingWindow(ea, now), ratingWindow(eb, now))) continue;
      if (!best || gap < best.gap || (gap === best.gap && eb.since < best.eb.since)) best = { b, eb, gap };
    }
    if (!best) continue;
    used.add(a);
    used.add(best.b);
    startDuel(a, ea, best.b, best.eb);
  }
  // Someone on an older version of the game waiting alone in a public PvP room.
  for (const [a, ea] of list) {
    if (used.has(a) || !queue.has(a) || now - ea.since < 1200) continue;
    let room = null;
    for (const r of rooms.values()) {
      const ar = r.arena;
      if (ar.isPublic && ar.mode === "pvp" && !ar.duel && (ar.status === "lobby" || ar.status === "ended") && ar.players.length === 1) room = r;
    }
    if (!room) break;
    used.add(a);
    const res = joinRoom(a, room);
    if (res.ok) {
      Arena.start(room.arena);
      pushRoom(room);
      const other = [...room.members].find((m) => m !== a);
      a.send("matched", { room: Arena.roomInfo(room.arena), you: a.id, rival: other ? rivalCard(other, { rating: 1000 }) : { name: "Pilot", rating: 1000 }, waited: now - ea.since });
    }
  }
}
setInterval(pairQueue, 200);

// Tell searching players how the search is going.
setInterval(() => {
  if (!queue.size) return;
  const now = Date.now();
  const playing = [...clients].filter((c) => c.roomCode).length;
  for (const [c, e] of queue) c.send("queue", { searching: queue.size, online: clients.size, playing, waited: now - e.since });
}, 1000);

// Clean up rooms nobody is connected to any more.
setInterval(() => {
  for (const [code, entry] of rooms) {
    for (const m of [...entry.members]) if (!m.open || !clients.has(m)) entry.members.delete(m);
    if (!entry.members.size) rooms.delete(code);
  }
}, 10000);

// ---------------------------------------------------------------------------
// Leaderboard and live runs
// ---------------------------------------------------------------------------
const board = new Map(); // playerId -> entry
const live = new Map(); // playerId -> live run
let boardDirty = false;
let boardChanged = false;

// The leaderboard lives in the player database when it is a hosted one
// (STORE=turso: no disk), otherwise in leaderboard.json next to it.
const boardInStore = () => security.store.kind === "turso";
function loadBoard() {
  try {
    const data = boardInStore() ? security.store.state.extra.board || { entries: [] } : JSON.parse(fs.readFileSync(BOARD_FILE, "utf8"));
    for (const raw of Array.isArray(data.entries) ? data.entries : []) {
      const e = Board.sanitizeEntry(raw);
      if (!e.id || !(e.best > 0)) continue;
      // Entries from before accounts were written under ids anyone could
      // claim: keep the scores, but drop the Star Pass crown and restricted
      // skins they can't prove.
      if (!/^a_/.test(e.id)) {
        e.pass = false;
        if (!Sec.mayUse("skin", e.skin, {})) e.skin = "nova";
        e.legacy = true;
      }
      board.set(e.id, e);
    }
    console.log(`Leaderboard: ${board.size} pilots loaded`);
  } catch {
    // first start, or no data folder yet
  }
}

function saveBoard() {
  if (!boardDirty) return;
  boardDirty = false;
  if (boardInStore()) {
    security.store.state.extra.board = { saved: Date.now(), entries: [...board.values()] };
    security.store.touch();
    return;
  }
  try {
    fs.mkdirSync(DATA_DIR, { recursive: true });
    const tmp = `${BOARD_FILE}.tmp`;
    fs.writeFileSync(tmp, JSON.stringify({ saved: Date.now(), entries: [...board.values()] }));
    fs.renameSync(tmp, BOARD_FILE);
  } catch (error) {
    console.error("Could not save the leaderboard:", error.message);
  }
}

function trimBoard() {
  if (board.size <= MAX_ENTRIES) return;
  const sorted = [...board.values()].sort((a, b) => a.best - b.best);
  for (const e of sorted.slice(0, board.size - MAX_ENTRIES)) board.delete(e.id);
}

// Public rows never carry the account id (an id used to be enough to take
// over an entry); each row gets an opaque id instead, and the owner a badge.
function publicRow(r) {
  const out = { ...r, id: security.publicId(r.id) };
  if (security.isListedOwner(r.id)) out.owner = true;
  return out;
}

function publicLists(lists) {
  return { ...lists, all: lists.all.map(publicRow), today: lists.today.map(publicRow), weekly: lists.weekly.map(publicRow) };
}

function boardFor(conn, lists) {
  const full = lists._full;
  const pub = publicLists(lists);
  const me = conn.account ? conn.account.id : "";
  return {
    day: lists.day,
    week: lists.week,
    players: lists.players,
    todayPlayers: lists.todayPlayers,
    all: pub.all,
    today: pub.today,
    weekly: pub.weekly,
    selfId: me ? security.publicId(me) : "",
    me: me ? {
      all: Board.rankOf(full.all, me),
      today: Board.rankOf(full.today, me),
      weekly: Board.rankOf(full.weekly, me),
      best: board.get(me)?.best || 0
    } : null
  };
}

function liveList() {
  const now = Date.now();
  const list = [];
  for (const [id, run] of live) {
    if (now - run.updatedAt > 8000) {
      live.delete(id);
      continue;
    }
    list.push({ id: security.publicId(id), name: run.name, avatar: run.avatar, skin: run.skin, pass: run.pass, score: run.score, wave: run.wave, sector: run.sector, since: run.startedAt });
  }
  return list.sort((a, b) => b.score - a.score).slice(0, 25);
}

let lastLiveJson = "";
setInterval(() => {
  const watchers = [...clients].filter((c) => c.watchBoard);
  if (boardChanged && watchers.length) {
    boardChanged = false;
    const lists = Board.boardLists(board, Date.now(), 50);
    for (const c of watchers) c.send("board", boardFor(c, lists));
  }
  const list = liveList();
  const json = JSON.stringify(list);
  if (json !== lastLiveJson) {
    lastLiveJson = json;
    for (const c of watchers) c.send("live", list);
  }
}, 1000);

setInterval(saveBoard, 10000);
// A hosted database (STORE=turso) is saved every 30 s by default to stay well
// inside its free monthly write allowance; paid packs are always saved at once.
setInterval(() => {
  const r = security.store.save();
  if (r && typeof r.catch === "function") r.catch(() => {});
}, Math.max(5000, Number(process.env.STORE_SAVE_MS) || (security.store.kind === "turso" ? 30000 : 10000)));
// Star Passes about to renew or end are checked with Google again.
setInterval(() => {
  security.recheckPasses().then((n) => {
    if (n) refreshEntitlements();
  }).catch(() => {});
}, 30 * 60 * 1000);
// Refunds and chargebacks Google may not have sent a notification for.
setInterval(() => {
  security.checkVoided().then((n) => {
    if (n) refreshEntitlements();
  }).catch(() => {});
}, 6 * 3600 * 1000);

// ---------------------------------------------------------------------------
// Messages
// ---------------------------------------------------------------------------
// Finish a verified Google sign-in on this connection (see server-auth.js).
function finishGoogle(conn, g, decision, reply, provider = "google", intent = "signin") {
  if (conn.roomCode || queue.has(conn)) return reply({ ok: false, error: "Finish your match first." });
  const cur = conn.account;
  const r = security.auth.signIn(cur, g, decision, Date.now(), provider, intent);
  if (!r.ok && r.conflict) {
    conn.gPending = { g, provider, at: Date.now() };
    const sum = (a) => {
      const w = security.wallets.summary(a) || {};
      return { coins: w.coins || 0, dia: w.dia || 0, items: (w.skins || []).length + (w.weapons || []).length + (w.ships || []).length, name: a.name || "Pilot", pass: Boolean(security.passActive(a)) };
    };
    // "google" names the existing pilot's summary (kept for older game versions)
    return reply({ ok: false, conflict: true, provider, google: sum(r.other), guest: sum(cur) });
  }
  if (!r.ok) return reply({ ok: false, taken: Boolean(r.taken), error: r.error || "Sign-in failed." });
  conn.account = r.account;
  conn.playerId = r.account.id;
  conn.sid = r.session ? r.session.sid : "";
  conn.account.seen = Date.now();
  security.store.touch();
  const listed = security.isListedOwner(r.account.id);
  reply({
    ok: true,
    how: r.how,
    provider,
    account: { id: r.account.id, role: security.isOwner(r.account) ? "owner" : "player", rating: r.account.rating, session: r.session, google: security.auth.view(r.account), ownerLogin: security.ownerNeedsLogin && listed, ownerPassword: security.ownerNeedsPassword && listed, ownerCode: security.ownerNeedsCode && listed },
    ent: security.entitlement(r.account),
    wal: security.wallets.token(r.account)
  });
}

const FEATURES = ["queue", "resume", "rematch", "armory", "accounts", "wallet", "integrity", "recovery", "beats", "sessions", "cloud", "facebook", "link", "cyber", "forge"];
const newAccounts = new Map(); // address -> [times]
const OWNER_ACTIONS = new Set(["owner:status", "owner:find", "owner:grant", "owner:revoke", "owner:policy", "owner:ban", "owner:board-remove", "owner:wallet", "owner:wallet-adjust"]);
// Things a banned account may still do: say hello, look at boards, leave.
const BANNED_OK = new Set(["hello", "watch", "leave", "unqueue", "ping", "hb", "ent:refresh", "account:delete", "auth:logout"]);

const MAX_ACCOUNTS = Math.max(100, Number(process.env.MAX_ACCOUNTS) || 200000);
const ownerFails = new Map(); // address or account -> [times]

function ownerTriesLeft(keys) {
  const now = Date.now();
  for (const k of keys) {
    const list = (ownerFails.get(k) || []).filter((t) => now - t < 3600000);
    ownerFails.set(k, list);
    if (list.length >= 10) return false;
  }
  return true;
}

function mayCreateAccount(ip) {
  if (security.accounts.size >= MAX_ACCOUNTS) return false;
  const now = Date.now();
  const list = (newAccounts.get(ip) || []).filter((t) => now - t < 3600000);
  if (list.length >= NEW_ACCOUNTS_PER_IP_HOUR) return false;
  list.push(now);
  newAccounts.set(ip, list);
  return true;
}
setInterval(() => {
  const now = Date.now();
  for (const [ip, list] of newAccounts) if (!list.some((t) => now - t < 3600000)) newAccounts.delete(ip);
}, 600000);

function handle(conn, t, d, reply) {
  if (conn.account) conn.account.seen = Date.now(); // still here (saved with the next write)
  if (conn.account && conn.account.banned && !BANNED_OK.has(t)) {
    if (typeof reply === "function") reply({ ok: false, error: "This account can't play online." });
    return;
  }
  if (t.startsWith("owner:") && t !== "owner:login") return handleOwner(conn, t, d, reply);
  switch (t) {
    case "hello": {
      // Who is this? A server-issued account (id + secret token), checked here
      // on every connection. A client without one can ask for a new one.
      let created = null;
      let authError = "";
      let session = null;
      // A device session first (short-lived access token, or the rotating
      // refresh token), then the account's recovery secret (older games).
      let account = null;
      if (d.auth && d.auth.sid) {
        const r = security.auth.resume(d.auth);
        if (r && r.account) {
          account = r.account;
          session = r.session || null;
        } else if (r && r.error) authError = r.error === "revoked" || r.error === "expired" ? r.error : "session";
      }
      if (!account && d.auth && d.auth.token) {
        account = security.authenticate(d.auth);
        if (account) {
          authError = "";
          session = security.auth.issue(account, Date.now(), "code");
        } else authError = "unknown";
      }
      // Switching to another account on an open connection (a recovery code)
      // isn't allowed in the middle of a match or a Quick Match search.
      if (account && conn.account && account !== conn.account && (conn.roomCode || queue.has(conn))) authError = "busy";
      else if (account) conn.account = account;
      else if (d.auth && !authError) authError = "unknown";
      if (!conn.account && d.newAccount) {
        if (mayCreateAccount(conn.ip)) {
          created = security.createAccount();
          conn.account = created.account;
          session = security.auth.issue(created.account, Date.now(), "guest");
        } else authError = authError || "busy";
      }
      if (conn.account) {
        conn.account.name = Board.cleanName(d.profile && d.profile.name, conn.account.name || "Pilot");
        security.store.touch();
      }
      conn.playerId = conn.account ? conn.account.id : "";
      conn.sid = conn.account ? (session && session.sid) || (account === conn.account && d.auth && d.auth.sid) || conn.sid || "" : "";
      conn.profile = enforceProfile(conn, profileFrom(d.profile));
      const base = { ok: true, you: conn.id, online: clients.size, version: VERSION, features: FEATURES, googleClientId: security.google.clientId || undefined, facebookAppId: security.facebook.appId || undefined };
      if (conn.account) {
        const listed = security.isListedOwner(conn.account.id);
        base.account = { id: conn.account.id, role: security.isOwner(conn.account) ? "owner" : "player", rating: conn.account.rating, ownerLogin: security.ownerNeedsLogin && listed, ownerPassword: security.ownerNeedsPassword && listed, ownerCode: security.ownerNeedsCode && listed };
        if (created) base.account.token = created.token; // sent once, only to its owner
        if (session && conn.account === account) base.account.session = session;
        else if (session && created) base.account.session = session;
        base.account.google = security.auth.view(conn.account);
        base.ent = security.entitlement(conn.account);
        base.wal = security.wallets.token(conn.account);
        base.integrity = { mode: security.integrityMode, ok: security.integrityMode === "off" || Boolean(conn.account.integrity && conn.account.integrity.ok && conn.account.integrity.until > Date.now()) };
      }
      if (authError) base.authError = authError;
      const resumed = resumeSeat(conn, d.resume);
      if (resumed) {
        conn.send("seat", { code: resumed.arena.code, token: conn.seat });
        // the seat's own id (conn.id changed to it when the seat was taken back)
        reply({ ...base, you: conn.id, resumed: true, room: Arena.roomInfo(resumed.arena) });
        return;
      }
      const entry = roomOf(conn);
      if (entry) Arena.setProfile(entry.arena, conn.id, conn.profile);
      reply({ ...base, resumed: false });
      return;
    }
    case "profile": {
      if (!conn.limits.profile()) return;
      conn.profile = enforceProfile(conn, profileFrom(d));
      if (conn.account) conn.account.name = conn.profile.name;
      const entry = roomOf(conn);
      if (entry) Arena.setProfile(entry.arena, conn.id, conn.profile);
      return;
    }
    case "ent:refresh":
      if (!conn.account) return reply({ ok: false, error: "No account." });
      reply({ ok: true, ent: security.entitlement(conn.account), role: security.isOwner(conn.account) ? "owner" : "player", rating: conn.account.rating });
      return;
    case "pass:verify": {
      // The app sends the purchase tokens Google Play gave it; only Google's
      // answer (checked here with the developer's service account) counts.
      if (!conn.account) return reply({ ok: false, error: "No account." });
      // per connection and per account, so reconnecting doesn't get around it
      if (!conn.limits.pass() || Date.now() - (conn.account.passCheckAt || 0) < 5000) return reply({ ok: false, error: "Too many checks. Try again in a moment." });
      conn.account.passCheckAt = Date.now();
      if (String(d.productId || security.productId) !== security.productId) return reply({ ok: false, error: "Unknown product." });
      security.verifyPass(conn.account, d.tokens).then((res) => {
        conn.profile = enforceProfile(conn, conn.profile);
        const entry = roomOf(conn);
        if (entry) Arena.setProfile(entry.arena, conn.id, conn.profile);
        reply({ ...res, ent: security.entitlement(conn.account) });
      }).catch(() => reply({ ok: false, error: "Couldn't check the Star Pass right now." }));
      return;
    }
    case "owner:login": {
      if (!conn.account) return reply({ ok: false, error: "No account." });
      const keys = [`ip:${conn.ip}`, `acc:${conn.account.id}`];
      if (!conn.limits.ownerLogin() || !ownerTriesLeft(keys)) return reply({ ok: false, error: "Too many tries. Wait a while." });
      const res = security.ownerLogin(conn.account, String(d.password || "").slice(0, 200), String(d.code || "").slice(0, 12));
      if (!res.ok) for (const k of keys) ownerFails.get(k).push(Date.now());
      console.log(`[owner] login ${res.ok ? "ok" : "refused"} for ${conn.account.id} from ${conn.ip}`);
      if (res.ok) refreshEntitlements(conn.account.id);
      reply({ ok: res.ok, error: res.error, until: res.until, ent: res.ok ? security.entitlement(conn.account) : undefined });
      return;
    }
    case "run:start":
      if (!conn.account || !conn.limits.run()) return reply({ ok: false });
      reply({ ok: true, ticket: security.startRun(conn.account) });
      return;
    // ---- Wallet: coins, keys, items and upgrades live here ----------------
    case "wallet:sync": {
      if (!conn.account) return reply({ ok: false, error: "No account." });
      if (!conn.limits.wallet()) return reply({ ok: false, error: "Slow down a little." });
      reply(walletReply(conn, walletEvents(conn, d)));
      return;
    }
    case "wallet:buy":
    case "wallet:upgrade":
    case "wallet:keys": {
      if (!conn.account) return reply({ ok: false, error: "No account." });
      if (!conn.limits.wallet()) return reply({ ok: false, error: "Slow down a little." });
      const synced = walletEvents(conn, d);
      const W = security.wallets;
      const res = t === "wallet:buy" ? W.buy(conn.account, String(d.kind || ""), d.id, security.policy()) : t === "wallet:upgrade" ? W.upgrade(conn.account, String(d.kind || ""), d.id) : W.buyKeys(conn.account, d.count);
      if (res.ok && t === "wallet:buy") refreshProfile(conn);
      if (res.ok) console.log(`[wallet] ${conn.account.id} ${t.slice(7)} ${d.kind || ""}:${d.id || d.count || ""} for ${res.spent || 0}`);
      reply({ ...walletReply(conn, synced), ok: res.ok, error: res.error, spent: res.spent, already: res.already || undefined });
      return;
    }
    // ---- Royale and diamonds ----------------------------------------------
    case "diamond:packs":
      if (!conn.account) return reply({ ok: false, error: "No account." });
      reply({ ok: true, packs: security.diamondPacks(), coinPacks: security.coinPacks(), ...security.wallets.royaleState(conn.account) });
      return;
    case "wallet:diamonds": {
      if (!conn.account) return reply({ ok: false, error: "No account." });
      if (!conn.limits.wallet()) return reply({ ok: false, error: "Slow down a little." });
      const synced = walletEvents(conn, d);
      security.verifyDiamonds(conn.account, d.productId, d.token).then((res) => {
        reply({ ...walletReply(conn, synced), ok: res.ok, error: res.error, kind: res.kind, added: res.added, already: res.already, pending: res.pending });
      }).catch(() => reply({ ok: false, error: "Couldn't check the purchase right now." }));
      return;
    }
    case "wallet:royale": {
      if (!conn.account) return reply({ ok: false, error: "No account." });
      if (!conn.limits.wallet()) return reply({ ok: false, error: "Slow down a little." });
      const synced = walletEvents(conn, d);
      const res = security.wallets.royale(conn.account, d.count === "free" ? d.count : Number(d.count), undefined, undefined, typeof d.sid === "string" ? d.sid : "");
      if (res.ok) refreshProfile(conn);
      reply({ ...walletReply(conn, synced), ok: res.ok, error: res.error, spent: res.spent, replay: res.replay, results: res.results, sinceGrand: res.sinceGrand, pity: Econ.ROYALE.pity, spins: res.spins, claimed: res.claimed, freeReady: res.freeReady, hist: res.hist });
      return;
    }
    case "wallet:royaletrade": {
      if (!conn.account) return reply({ ok: false, error: "No account." });
      if (!conn.limits.wallet()) return reply({ ok: false, error: "Slow down a little." });
      const synced = walletEvents(conn, d);
      const res = security.wallets.royaleExchange(conn.account, String(d.kind || ""), d.id);
      if (res.ok) refreshProfile(conn);
      reply({ ...walletReply(conn, synced), ok: res.ok, error: res.error, spent: res.spent, spins: res.spins, claimed: res.claimed, freeReady: res.freeReady });
      return;
    }
    case "wallet:royaleclaim": {
      if (!conn.account) return reply({ ok: false, error: "No account." });
      if (!conn.limits.wallet()) return reply({ ok: false, error: "Slow down a little." });
      const synced = walletEvents(conn, d);
      const res = security.wallets.royaleClaim(conn.account, d.at);
      if (res.ok) refreshProfile(conn);
      reply({ ...walletReply(conn, synced), ok: res.ok, error: res.error, prize: res.prize, spins: res.spins, claimed: res.claimed, freeReady: res.freeReady });
      return;
    }
    case "wallet:evoship": {
      if (!conn.account) return reply({ ok: false, error: "No account." });
      if (!conn.limits.wallet()) return reply({ ok: false, error: "Slow down a little." });
      const synced = walletEvents(conn, d);
      const res = security.wallets.buyEvoShip(conn.account, d.id);
      if (res.ok) refreshProfile(conn);
      reply({ ...walletReply(conn, synced), ok: res.ok, error: res.error, spent: res.spent });
      return;
    }
    case "wallet:evostage": {
      if (!conn.account) return reply({ ok: false, error: "No account." });
      if (!conn.limits.wallet()) return reply({ ok: false, error: "Slow down a little." });
      const synced = walletEvents(conn, d);
      const res = security.wallets.evoStage(conn.account, d.id);
      reply({ ...walletReply(conn, synced), ok: res.ok, error: res.error, spent: res.spent, stage: res.stage });
      return;
    }
    case "wallet:evolve": {
      if (!conn.account) return reply({ ok: false, error: "No account." });
      if (!conn.limits.wallet()) return reply({ ok: false, error: "Slow down a little." });
      const synced = walletEvents(conn, d);
      const res = security.wallets.evolve(conn.account, d.id);
      reply({ ...walletReply(conn, synced), ok: res.ok, error: res.error, spent: res.spent, level: res.level });
      return;
    }
    case "wallet:droneup": {
      if (!conn.account) return reply({ ok: false, error: "No account." });
      if (!conn.limits.wallet()) return reply({ ok: false, error: "Slow down a little." });
      const synced = walletEvents(conn, d);
      const res = security.wallets.droneUp(conn.account, d.id);
      reply({ ...walletReply(conn, synced), ok: res.ok, error: res.error, spent: res.spent, level: res.level });
      return;
    }
    case "wallet:login": {
      if (!conn.account) return reply({ ok: false, error: "No account." });
      if (!conn.limits.wallet()) return reply({ ok: false, error: "Slow down a little." });
      const synced = walletEvents(conn, d);
      const res = security.wallets.loginClaim(conn.account);
      reply({ ...walletReply(conn, synced), ok: res.ok, error: res.error, day: res.day, reward: res.reward });
      return;
    }
    case "wallet:shipup": {
      if (!conn.account) return reply({ ok: false, error: "No account." });
      if (!conn.limits.wallet()) return reply({ ok: false, error: "Slow down a little." });
      const synced = walletEvents(conn, d);
      const res = security.wallets.shipUp(conn.account, d.id);
      reply({ ...walletReply(conn, synced), ok: res.ok, error: res.error, spent: res.spent, level: res.level });
      return;
    }
    // ---- Play Integrity ----------------------------------------------------
    // ---- Cyber Infiltration: the server hands out missions and replays them --
    case "cyber:state": {
      if (!conn.account) return reply({ ok: false, error: "Sign in to save hacking progress." });
      reply({ ok: true, cyber: security.wallets.cyberState(conn.account) });
      return;
    }
    case "cyber:start": {
      if (!conn.account) return reply({ ok: false, error: "Sign in to save hacking progress." });
      if (!conn.limits.cyber()) return reply({ ok: false, error: "Slow down a little." });
      const res = security.wallets.cyberStart(conn.account, Number(d.tier), () => crypto.randomBytes(12).toString("hex"));
      reply({ ...res, cyber: security.wallets.cyberState(conn.account) });
      return;
    }
    case "cyber:finish": {
      if (!conn.account) return reply({ ok: false, error: "Sign in to save hacking progress." });
      if (!conn.limits.cyber()) return reply({ ok: false, error: "Slow down a little." });
      if (!security.integrityOk(conn.account)) return reply({ ok: false, integrity: true, error: "Rewards need the official app from Google Play." });
      const res = security.wallets.cyberFinish(conn.account, d.ticket, d.log);
      if (res.ok && res.reward && res.reward.skin) refreshProfile(conn);
      reply({ ...walletReply(conn, { done: [] }), ok: res.ok, error: res.error, score: res.score, reward: res.reward, cyber: security.wallets.cyberState(conn.account) });
      return;
    }
    case "cyber:title": {
      if (!conn.account) return reply({ ok: false, error: "No account." });
      if (!conn.limits.cyber()) return reply({ ok: false, error: "Slow down a little." });
      const res = security.wallets.cyberTitle(conn.account, Arena.cleanText(d.title, 24, ""));
      reply({ ...res, cyber: security.wallets.cyberState(conn.account) });
      return;
    }
    // ---- Boss Forge: build a boss, share its code, friends fight it --------
    case "forge:mine": {
      if (!conn.account) return reply({ ok: false, error: "Sign in to forge bosses." });
      if (!conn.limits.forge()) return reply({ ok: false, error: "Slow down a little." });
      reply(security.forge.mine(conn.account));
      return;
    }
    case "forge:save": {
      if (!conn.account) return reply({ ok: false, error: "Sign in to forge bosses." });
      if (!conn.limits.forge()) return reply({ ok: false, error: "Slow down a little." });
      reply(security.forge.save(conn.account, d.design, Arena.cleanText(d.by, 18, ""), typeof d.replace === "string" ? d.replace.slice(0, 12) : ""));
      return;
    }
    case "forge:delete": {
      if (!conn.account) return reply({ ok: false, error: "No account." });
      if (!conn.limits.forge()) return reply({ ok: false, error: "Slow down a little." });
      reply(security.forge.remove(conn.account, String(d.code || "").slice(0, 12)));
      return;
    }
    case "forge:start": {
      if (!conn.account) return reply({ ok: false, error: "Sign in to take on a friend's boss." });
      if (!conn.limits.forge()) return reply({ ok: false, error: "Slow down a little." });
      reply(security.forge.start(conn.account, String(d.code || "").slice(0, 16)));
      return;
    }
    case "forge:finish": {
      if (!conn.account) return reply({ ok: false, error: "No account." });
      if (!conn.limits.forge()) return reply({ ok: false, error: "Slow down a little." });
      if (!security.integrityOk(conn.account)) return reply({ ok: false, integrity: true, error: "Rewards need the official app from Google Play." });
      const res = security.forge.finish(conn.account, d.ticket, d.won === true);
      reply({ ...walletReply(conn, { done: [] }), ...res });
      return;
    }
    case "integrity:nonce":
      if (!conn.account) return reply({ ok: false, error: "No account." });
      if (security.integrityMode === "off") return reply({ ok: true, mode: "off" });
      if (!conn.limits.integrity()) return reply({ ok: false, error: "Slow down a little." });
      reply({ ok: true, mode: security.integrityMode, nonce: security.integrityNonce(conn.account) });
      return;
    case "integrity:verify": {
      if (!conn.account) return reply({ ok: false, error: "No account." });
      if (security.integrityMode === "off") return reply({ ok: true, mode: "off" });
      security.checkIntegrity(conn.account, d.token).then((res) => reply(res)).catch(() => reply({ ok: false, error: "Couldn't check the app right now." }));
      return;
    }
    // ---- Account recovery: a new secret (recovery code) --------------------
    case "account:rotate": {
      if (!conn.account) return reply({ ok: false, error: "No account." });
      if (!conn.limits.account()) return reply({ ok: false, error: "Slow down a little." });
      const token = security.rotateToken(conn.account);
      if (!token) return reply({ ok: false, error: "Too many new codes. Try again in an hour." });
      console.log(`[account] new recovery code for ${conn.account.id}`);
      // a new code means the old one may have leaked: every other phone's session ends too
      conn.account.sessions = (conn.account.sessions || []).filter((s) => s && s.sid === conn.sid);
      security.store.touch();
      security.audit("recovery-rotate", conn.account.id, { kept: conn.account.sessions.length });
      // other devices still signed in with the old code are signed out
      for (const c of clients) if (c !== conn && c.account === conn.account) c.close(4001);
      reply({ ok: true, id: conn.account.id, token });
      return;
    }
    // ---- Cloud save (progress and settings; never coins, items or the pass) ----
    case "cloud:get": {
      if (!conn.account) return reply({ ok: false, error: "No account." });
      if (!conn.limits.cloud()) return reply({ ok: false, error: "Slow down a little." });
      const c = conn.account.cloud;
      reply({ ok: true, rev: c ? c.rev : 0, data: c ? c.data : null });
      return;
    }
    case "cloud:put": {
      if (!conn.account) return reply({ ok: false, error: "No account." });
      if (!conn.limits.cloud()) return reply({ ok: false, error: "Slow down a little." });
      const cur = conn.account.cloud || null;
      const base = Math.floor(Number(d.base) || 0);
      // someone else (another phone) saved in between: the game merges and tries again
      if ((cur ? cur.rev : 0) !== base) return reply({ ok: false, conflict: true, rev: cur ? cur.rev : 0, data: cur ? cur.data : null });
      const data = Cloud.clean(d.data);
      if (!data) return reply({ ok: false, error: "That save doesn't look right." });
      Cloud.limitGrowth(data, cur ? { p: cur.data && cur.data.p, savedAt: cur.savedAt } : null);
      conn.account.cloud = { rev: base + 1, savedAt: Date.now(), data };
      security.store.touch();
      reply({ ok: true, rev: base + 1 });
      return;
    }
    // ---- Sign-in -------------------------------------------------------------
    case "auth:nonce": {
      if (!conn.limits.auth()) return reply({ ok: false, error: "Slow down a little." });
      if (!security.google.configured) return reply({ ok: false, error: "Google sign-in isn't set up on the server yet." });
      conn.gNonce = { n: crypto.randomBytes(24).toString("base64url"), at: Date.now() };
      reply({ ok: true, nonce: conn.gNonce.n, clientId: security.google.clientId });
      return;
    }
    case "auth:google": {
      if (!conn.limits.auth()) return reply({ ok: false, error: "Slow down a little." });
      if (conn.roomCode || queue.has(conn)) return reply({ ok: false, error: "Finish your match first." });
      const nonce = conn.gNonce && Date.now() - conn.gNonce.at < 5 * 60 * 1000 ? conn.gNonce.n : "";
      conn.gNonce = null; // one try per nonce
      if (!nonce) return reply({ ok: false, error: "The sign-in took too long. Please try again." });
      security.google.verify(d.idToken, nonce).then((g) => {
        if (!g.ok) {
          if (g.reason !== "network") security.audit("google-refused", conn.account ? conn.account.id : "", { reason: g.reason });
          return reply({ ok: false, error: g.reason === "network" ? "Couldn't reach Google. Check your connection and try again." : g.reason === "expired" ? "That sign-in expired. Please try again." : "Google sign-in failed. Please try again." });
        }
        if (d.intent === "link" && !conn.account) return reply({ ok: false, error: "Sign in first." });
        finishGoogle(conn, g, "", reply, "google", d.intent === "link" ? "link" : "signin");
      }).catch(() => reply({ ok: false, error: "Google sign-in failed. Please try again." }));
      return;
    }
    case "auth:facebook": {
      if (!conn.limits.auth()) return reply({ ok: false, error: "Slow down a little." });
      if (!security.facebook.configured) return reply({ ok: false, error: "Facebook login isn't set up on the server yet." });
      if (conn.roomCode || queue.has(conn)) return reply({ ok: false, error: "Finish your match first." });
      const intent = d.intent === "link" ? "link" : "signin";
      if (intent === "link" && !conn.account) return reply({ ok: false, error: "Sign in first." });
      security.facebook.verify(d.accessToken).then((f) => {
        if (!f.ok) {
          if (f.reason !== "network") security.audit("facebook-refused", conn.account ? conn.account.id : "", { reason: f.reason });
          return reply({ ok: false, error: f.reason === "network" ? "Couldn't reach Facebook. Check your connection and try again." : f.reason === "expired" ? "Your Facebook session has expired. Please log in to Facebook again." : "Facebook login failed. Please try again." , reason: f.reason === "expired" ? "expired" : undefined });
        }
        finishGoogle(conn, f, "", reply, "facebook", intent);
      }).catch(() => reply({ ok: false, error: "Facebook login failed. Please try again." }));
      return;
    }
    case "auth:unlink": {
      if (!conn.limits.auth()) return reply({ ok: false, error: "Slow down a little." });
      if (!conn.account) return reply({ ok: false, error: "Sign in first." });
      const provider = d.provider === "facebook" ? "facebook" : d.provider === "google" ? "google" : "";
      if (!provider) return reply({ ok: false, error: "Unknown sign-in." });
      const r = security.auth.unlink(conn.account, provider);
      if (!r.ok) return reply(r);
      reply({ ok: true, account: { id: conn.account.id, google: security.auth.view(conn.account) } });
      return;
    }
    case "auth:confirm": {
      // the player chose which player to load after a conflict
      if (!conn.limits.auth()) return reply({ ok: false, error: "Slow down a little." });
      const p = conn.gPending && Date.now() - conn.gPending.at < 5 * 60 * 1000 ? conn.gPending : null;
      conn.gPending = null;
      if (!p) return reply({ ok: false, error: "That choice timed out. Please sign in again." });
      if (d.choice !== "switch") return reply({ ok: true, kept: true });
      finishGoogle(conn, p.g, "switch", reply, p.provider || "google", "signin");
      return;
    }
    case "auth:logout": {
      if (!conn.limits.auth()) return reply({ ok: false, error: "Slow down a little." });
      if (conn.account && d.sid) security.auth.revoke(conn.account, String(d.sid));
      if (conn.account) security.audit("logout", conn.account.id, {});
      conn.sid = "";
      queue.delete(conn);
      leaveRoom(conn);
      conn.account = null;
      conn.playerId = "";
      reply({ ok: true });
      return;
    }
    case "account:delete": {
      // Google Play: a player who has an account must be able to delete it.
      if (!conn.account) return reply({ ok: false, error: "No account." });
      if (!conn.limits.account()) return reply({ ok: false, error: "Slow down a little." });
      if (d.confirm !== "DELETE") return reply({ ok: false, error: "Type DELETE to confirm." });
      if (security.isListedOwner(conn.account.id)) return reply({ ok: false, error: "The owner account can't be deleted from the game. Remove it from OWNER_ACCOUNT_IDS first." });
      const acc = conn.account;
      for (const c of clients) {
        if (c.account !== acc) continue;
        queue.delete(c);
        leaveRoom(c);
      }
      if (board.delete(acc.id)) {
        boardDirty = true;
        boardChanged = true;
      }
      const ok = security.deleteAccount(acc);
      console.log(`[account] deleted ${ok ? "an account" : "nothing"} on request`);
      reply({ ok });
      for (const c of clients) if (c.account === acc) {
        c.account = null;
        if (c !== conn) c.close(4002);
      }
      conn.playerId = "";
      return;
    }
    case "watch": {
      conn.watchRooms = Boolean(d.rooms);
      const was = conn.watchBoard;
      conn.watchBoard = Boolean(d.board);
      if (conn.watchRooms) conn.send("online", { count: clients.size, rooms: openRooms() });
      if (conn.watchBoard && !was) {
        const lists = Board.boardLists(board, Date.now(), 50);
        conn.send("board", boardFor(conn, lists));
        conn.send("live", liveList());
      }
      return;
    }
    case "quick":
      if (!conn.limits.room()) return reply({ ok: false, error: "Slow down a little." });
      reply(quickMatch(conn, d.mode));
      return;
    case "queue": {
      // Quick Match 1v1. One queue entry per connection; leaving any room first
      // means a player can never sit in two games at once.
      const entry = roomOf(conn);
      if (entry && (entry.arena.status === "playing" || entry.arena.status === "countdown")) return reply({ ok: false, error: "You're already in a match." });
      if (conn.account && !security.integrityOk(conn.account)) return reply({ ok: false, integrity: true, error: "Ranked Quick Match needs the official app from Google Play." });
      if (entry) leaveRoom(conn);
      const was = queue.get(conn);
      if (!was && !conn.limits.room()) return reply({ ok: false, error: "Slow down a little." });
      // The server's own rating for the account; a guest (an older game
      // version without an account) is matched as 1000 and isn't rated.
      queue.set(conn, { rating: conn.account ? cleanRating(conn.account.rating) : 1000, since: was ? was.since : Date.now() });
      reply({ ok: true, searching: true, already: Boolean(was), searchingNow: queue.size, online: clients.size });
      pairQueue();
      return;
    }
    case "unqueue":
      queue.delete(conn);
      reply({ ok: true });
      return;
    case "create":
      if (!conn.limits.room()) return reply({ ok: false, error: "Slow down a little." });
      reply(joinRoom(conn, makeRoom(d.mode, Boolean(d.isPublic))));
      return;
    case "join": {
      if (!conn.limits.room()) return reply({ ok: false, error: "Slow down a little." });
      const code = String(d.code || "").trim().toUpperCase().slice(0, 12);
      const entry = rooms.get(code);
      if (!entry) return reply({ ok: false, error: "No room with that code." });
      reply(joinRoom(conn, entry));
      return;
    }
    case "leave":
      queue.delete(conn);
      leaveRoom(conn);
      reply({ ok: true });
      return;
    case "ready": {
      const entry = roomOf(conn);
      if (entry) Arena.setReady(entry.arena, conn.id, d.ready);
      return;
    }
    case "mode": {
      const entry = roomOf(conn);
      if (entry && entry.arena.hostId === conn.id) Arena.setMode(entry.arena, d.mode);
      return;
    }
    case "start": {
      const entry = roomOf(conn);
      if (!entry) return reply({ ok: false, error: "Not in a room." });
      if (entry.arena.hostId !== conn.id) return reply({ ok: false, error: "Only the host can start." });
      const ok = Arena.start(entry.arena);
      reply(ok ? { ok: true } : { ok: false, error: entry.arena.mode === "pvp" ? "PvP needs two pilots." : "Can't start right now." });
      return;
    }
    case "input": {
      const entry = roomOf(conn);
      if (entry) Arena.setInput(entry.arena, conn.id, d);
      return;
    }
    case "emote": {
      const entry = roomOf(conn);
      const k = Math.floor(Number(d.k));
      if (!entry || !(k >= 0 && k < EMOTES)) return;
      const now = Date.now();
      if (now - (conn.lastEmote || 0) < 1200) return;
      conn.lastEmote = now;
      for (const m of entry.members) m.send("emote", { id: conn.id, k });
      return;
    }
    // VOICE CHAT: the server only passes WebRTC set-up messages between the
    // pilots of one room (offer/answer/network candidates, mic on/off). The voice
    // itself goes phone to phone; the server never sees or stores any audio.
    case "voice": {
      const entry = roomOf(conn);
      if (!entry || !d || typeof d !== "object") return;
      const k = String(d.k || "");
      if (!["on", "here", "off", "offer", "answer", "ice"].includes(k)) return;
      let raw = "";
      try { raw = JSON.stringify(d); } catch { return; }
      if (raw.length > 16000) return;
      const now = Date.now();
      if (!conn.voiceWin || now - conn.voiceWin > 10000) { conn.voiceWin = now; conn.voiceN = 0; }
      conn.voiceN = (conn.voiceN || 0) + 1;
      if (conn.voiceN > 120) return;
      const out = { id: conn.id, k };
      if (k === "offer" || k === "answer") out.sdp = String(d.sdp || "").slice(0, 15000);
      if (k === "ice" && d.c && typeof d.c === "object") out.c = { candidate: String(d.c.candidate || "").slice(0, 600), sdpMid: d.c.sdpMid == null ? null : String(d.c.sdpMid).slice(0, 40), sdpMLineIndex: Number.isInteger(d.c.sdpMLineIndex) ? d.c.sdpMLineIndex : null };
      for (const m of entry.members) if (m !== conn) m.send("voice", out);
      return;
    }
    case "score": {
      const now = Date.now();
      if (!conn.account) return reply({ ok: false, error: "Update the game to post scores." });
      const acc = conn.account;
      if (now - (acc.lastScoreAt || 0) < 4000 || now - conn.lastScoreAt < 4000) return reply({ ok: false, error: "Too fast." });
      if (!security.integrityOk(acc)) return reply({ ok: false, integrity: true, error: "The leaderboard needs the official app from Google Play." });
      // The run's length is measured by the server from the ticket handed out
      // when it started; each ticket posts one score. The live updates sent
      // during the run must show the score growing in real time.
      const used = security.useTicket(acc, d.ticket);
      if (used === null) return reply({ ok: false, error: "No run ticket for this score." });
      const seconds = used.seconds;
      let check = Sec.plausibleRun(d, seconds);
      if (check.ok) {
        const beats = Sec.checkBeats(used.beats, d, seconds);
        if (!beats.ok) check = { ok: false, why: beats.why };
      }
      if (!check.ok) {
        console.log(`[score] refused for ${acc.id}: ${check.why} (score ${Math.floor(Number(d.score)) || 0}, ${Math.round(seconds)}s)`);
        return reply({ ok: false, error: "Score rejected." });
      }
      conn.lastScoreAt = now;
      acc.lastScoreAt = now;
      const skin = Sec.mayUse("skin", d.skin, security.who(acc), security.policy()) ? d.skin : conn.profile.skin;
      const prev = board.get(acc.id);
      const next = Board.applyRun(prev, { ...d, duration: check.seconds }, { id: acc.id, ...conn.profile, name: d.name || conn.profile.name, avatar: d.avatar, skin, pass: conn.profile.pass }, now);
      board.set(acc.id, next);
      trimBoard();
      boardDirty = true;
      boardChanged = true;
      live.delete(acc.id);
      const lists = Board.boardLists(board, now, 50);
      reply({ ok: true, entry: publicRow({ ...next }), board: boardFor(conn, lists) });
      return;
    }
    case "live": {
      if (!conn.account || conn.roomCode) return;
      if (typeof d.ticket === "string") security.beat(conn.account, d.ticket, d.score, d.wave);
      const prev = live.get(conn.playerId);
      const liveSkin = Arena.cleanId(d.skin || conn.profile.skin, 24);
      live.set(conn.playerId, {
        name: Board.cleanName(d.name || conn.profile.name),
        avatar: conn.profile.avatar,
        skin: Sec.mayUse("skin", liveSkin, security.who(conn.account), security.policy()) ? liveSkin : "nova",
        pass: conn.profile.pass,
        score: Math.max(0, Math.min(Board.MAX_RUN_SCORE, Math.floor(Number(d.score) || 0))),
        wave: Math.max(1, Math.min(999, Math.floor(Number(d.wave) || 1))),
        sector: Arena.cleanText(d.sector, 24, ""),
        startedAt: prev?.startedAt || Date.now(),
        updatedAt: Date.now()
      });
      return;
    }
    case "live:end":
      live.delete(conn.playerId);
      return;
    case "ping": {
      reply({ t: d.t });
      const rtt = Math.round(Number(d.rtt));
      if (!Number.isFinite(rtt) || rtt < 0) return;
      conn.rtt = Math.min(9999, rtt);
      const entry = roomOf(conn);
      const p = entry && entry.arena.players.find((x) => x.id === conn.id);
      if (!p) return;
      const before = p.ping;
      p.ping = conn.rtt;
      const now = Date.now();
      if (!Number.isFinite(before) || (Math.abs(before - p.ping) > 25 && now - entry.lastPingPush > 2500)) {
        entry.lastPingPush = now;
        entry.arena.version += 1;
      }
      return;
    }
    case "hb":
      return;
    default:
  }
}

// ---------------------------------------------------------------------------
// Owner tools. Every request is checked here on the server: the account must
// be an owner account (OWNER_ACCOUNT_IDS) and, when OWNER_PASSWORD_HASH is
// set, have logged in with the owner password in the last 30 minutes. What the
// game shows or hides is only for convenience.
// ---------------------------------------------------------------------------
function handleOwner(conn, t, d, reply) {
  const respond = typeof reply === "function" ? reply : () => {};
  if (!OWNER_ACTIONS.has(t)) return respond({ ok: false, error: "Unknown request." });
  if (!conn.limits.owner()) return respond({ ok: false, error: "Slow down a little." });
  if (!security.isOwner(conn.account)) {
    console.log(`[owner] refused ${t} from ${conn.account ? conn.account.id : "a guest"} (${conn.ip})`);
    return respond({ ok: false, error: "Owner only." });
  }
  const who = conn.account.id;
  const target = () => security.accounts.get(String(d.account || ""));
  switch (t) {
    case "owner:status":
      return respond({ ok: true, online: clients.size, rooms: rooms.size, accounts: security.accounts.size, passes: [...security.accounts.values()].filter((a) => security.passActive(a)).length, board: board.size, policy: security.policy(), playChecks: security.playConfigured, signing: !security.temporaryKey });
    case "owner:find":
      return respond({ ok: true, accounts: security.findAccounts(d.q) });
    case "owner:grant":
    case "owner:revoke": {
      const ok = security.grant(d.account, d.item, t === "owner:grant");
      console.log(`[owner] ${who} ${t === "owner:grant" ? "granted" : "revoked"} ${d.item} ${ok ? "for" : "FAILED for"} ${d.account}`);
      if (ok) security.audit(t === "owner:grant" ? "owner-grant" : "owner-revoke", String(d.account), { by: who, item: String(d.item).slice(0, 60) });
      if (ok) refreshEntitlements(String(d.account));
      return respond(ok ? { ok: true, account: security.publicAccount(target()) } : { ok: false, error: "Unknown account or item." });
    }
    case "owner:policy": {
      const ok = security.setPolicy(d.item, d.cls === null ? null : String(d.cls || ""));
      console.log(`[owner] ${who} set ${d.item} to ${d.cls} ${ok ? "" : "(FAILED)"}`);
      if (ok) security.audit("owner-policy", "", { by: who, item: String(d.item).slice(0, 60), cls: d.cls === null ? null : String(d.cls || "").slice(0, 20) });
      if (ok) refreshEntitlements();
      return respond(ok ? { ok: true, policy: security.policy() } : { ok: false, error: "Use an item like skin:architect and one of: free, earnable, purchasable, pass, owner, default." });
    }
    case "owner:ban": {
      const a = target();
      if (!a || a.id === who) return respond({ ok: false, error: "Unknown account." });
      a.banned = Boolean(d.banned);
      security.store.touch();
      console.log(`[owner] ${who} ${a.banned ? "banned" : "unbanned"} ${a.id}`);
      security.audit(a.banned ? "owner-ban" : "owner-unban", a.id, { by: who });
      if (a.banned) {
        board.delete(a.id);
        boardDirty = true;
        boardChanged = true;
        for (const c of clients) if (c.account === a) {
          queue.delete(c);
          leaveRoom(c);
        }
      }
      refreshEntitlements(a.id);
      return respond({ ok: true, account: security.publicAccount(a) });
    }
    case "owner:wallet": {
      const a = target();
      if (!a) return respond({ ok: false, error: "Unknown account." });
      return respond({ ok: true, account: a.id, wallet: security.wallets.summary(a) });
    }
    case "owner:wallet-adjust": {
      const a = target();
      if (!a) return respond({ ok: false, error: "Unknown account." });
      const res = security.wallets.adjust(a, { coins: d.coins, keys: d.keys, diamonds: d.diamonds, item: d.item, on: d.on !== false, by: who });
      console.log(`[owner] ${who} wallet change for ${a.id}: coins ${Number(d.coins) || 0}, keys ${Number(d.keys) || 0}, diamonds ${Number(d.diamonds) || 0}${d.item ? `, ${d.on === false ? "removed" : "gave"} ${d.item}` : ""} ${res.ok ? "" : "(FAILED)"}`);
      if (res.ok) sendWallet(a.id);
      return respond(res);
    }
    case "owner:board-remove": {
      const id = String(d.account || "");
      const had = board.delete(id);
      if (had) {
        boardDirty = true;
        boardChanged = true;
      }
      console.log(`[owner] ${who} removed ${id} from the leaderboard (${had ? "done" : "not found"})`);
      return respond({ ok: had });
    }
    default:
      return respond({ ok: false, error: "Unknown request." });
  }
}

// ---------------------------------------------------------------------------
// Duel ratings live on the server, per account, and change once per finished
// duel (the status change to "ended" happens once). Guests aren't rated.
// ---------------------------------------------------------------------------
// Two accounts that keep playing each other (one losing on purpose to push
// the other's rating, or both farming coins) only get PAIR_GAMES_PER_DAY rated
// and paid duels a day against each other; after that the duels still play,
// unrated and unpaid.
const pairGames = new Map(); // "a|b" -> [times]
setInterval(() => {
  const now = Date.now();
  for (const [k, list] of pairGames) if (!list.some((t) => now - t < 86400000)) pairGames.delete(k);
}, 3600000);

function pairCounts(id1, id2, now = Date.now()) {
  const key = [id1, id2].sort().join("|");
  const list = (pairGames.get(key) || []).filter((t) => now - t < 86400000);
  pairGames.set(key, list);
  if (list.length >= security.wallets.limits.pairGames) return false;
  list.push(now);
  return true;
}

function rateDuel(entry) {
  const a = entry.arena;
  const res = a.results;
  if (!a.duel || a.practice || !res || res.mode !== "pvp" || !entry.accounts) return;
  const seats = Object.keys(entry.accounts);
  if (seats.length !== 2) return;
  const [s1, s2] = seats;
  const acc1 = security.accounts.get(entry.accounts[s1]);
  const acc2 = security.accounts.get(entry.accounts[s2]);
  if (!acc1 || !acc2 || acc1 === acc2) return;
  if (!pairCounts(acc1.id, acc2.id)) {
    entry.unpaid = true;
    res.ratings = { [s1]: { rating: acc1.rating || 1000, delta: 0, capped: true }, [s2]: { rating: acc2.rating || 1000, delta: 0, capped: true } };
    a.version += 1;
    console.log(`[duel] ${acc1.id} vs ${acc2.id}: daily limit for this pair reached, not rated or paid`);
    return;
  }
  const quit = res.reason === "opponent_left";
  const outcome = (seat) => (res.draw ? 0.5 : res.winner === seat ? 1 : 0);
  const r1 = acc1.rating || 1000;
  const r2 = acc2.rating || 1000;
  acc1.rating = Sec.eloUpdate(r1, r2, outcome(s1), quit);
  acc2.rating = Sec.eloUpdate(r2, r1, outcome(s2), quit);
  for (const [acc, seat] of [[acc1, s1], [acc2, s2]]) {
    acc.games = (acc.games || 0) + 1;
    if (outcome(seat) === 1) acc.wins = (acc.wins || 0) + 1;
  }
  res.ratings = { [s1]: { rating: acc1.rating, delta: acc1.rating - r1 }, [s2]: { rating: acc2.rating, delta: acc2.rating - r2 } };
  a.version += 1;
  security.store.touch();
}

// Coins for an online match go straight into the wallets of the players in
// it, counted from the match the server ran (economy-core onlineCoins), with
// a per-match and per-day limit. The results say what each player got.
function payMatch(entry) {
  const a = entry.arena;
  const res = a.results;
  if (!res || a.practice || entry.unpaid) return;
  const coins = {};
  const paid = new Set();
  for (const c of entry.members) {
    if (!c.account || paid.has(c.account.id) || !res.players.some((p) => p.id === c.id)) continue;
    paid.add(c.account.id);
    const n = Econ.onlineCoins(res, c.id, security.passActive(c.account));
    coins[c.id] = security.wallets.creditOnline(c.account, n);
  }
  if (!Object.keys(coins).length) return;
  res.coins = coins;
  a.version += 1;
  for (const id of paid) sendWallet(id);
}

// ---------------------------------------------------------------------------
// Match loop
// ---------------------------------------------------------------------------
let last = Date.now();
setInterval(() => {
  const now = Date.now();
  const dt = Math.min(0.1, (now - last) / 1000);
  last = now;
  for (const entry of rooms.values()) {
    const a = entry.arena;
    const before = a.status;
    if (entry.away) {
      const left = entry.away.until - now;
      if (left <= 0) {
        // They didn't make it back in time: the rival wins.
        const gone = entry.away.id;
        entry.away = null;
        Arena.removePlayer(a, gone);
        pushRoom(entry);
        onlineChanged();
      } else {
        entry.tick += 1;
        const sec = Math.ceil(left / 1000);
        if (sec !== entry.away.shown) {
          entry.away.shown = sec;
          pushRoom(entry);
        }
        // keep the waiting player's screen fed while the match is paused
        if (entry.tick % 15 === 0) {
          const snap = Arena.encodeSnapshot(a);
          for (const m of entry.members) m.send("state", snap);
        }
        continue;
      }
    }
    Arena.tick(a, dt);
    entry.tick += 1;
    if (before !== "ended" && a.status === "ended") {
      entry.unpaid = false;
      rateDuel(entry);
      payMatch(entry);
    }
    if (a.version !== entry.lastVersion) pushRoom(entry);
    if (before !== a.status && (a.status === "ended" || before === "ended")) onlineChanged();
    const active = a.status === "playing" || a.status === "countdown" || (a.status === "ended" && before !== "ended");
    if (active && (entry.tick % SEND_EVERY === 0 || a.status !== before)) {
      const snap = Arena.encodeSnapshot(a);
      for (const m of entry.members) m.send("state", snap);
    }
  }
}, 1000 / TICK_RATE);

// In a match, a player who has sent nothing for 6 seconds (lost signal, app
// closed without saying goodbye) is treated as disconnected: a duel pauses and
// holds their seat for 10 seconds, then the rival wins. Pages in a match send
// a heartbeat every second, so this never hits a player who is just idle.
setInterval(() => {
  const now = Date.now();
  for (const c of clients) {
    if (!c.roomCode) continue;
    const entry = rooms.get(c.roomCode);
    if (!entry) continue;
    const limit = entry.arena.status === "playing" ? 6000 : entry.arena.status === "countdown" ? 10000 : 0;
    if (limit && now - c.lastMsg > limit) c.close(1001);
  }
}, 1000);

// Drop connections that went quiet (phones that slept, lost Wi-Fi).
setInterval(() => {
  const now = Date.now();
  for (const c of clients) {
    if (now - c.lastSeen > 45000) c.close(1001);
    else c.frame(0x9, Buffer.alloc(0));
  }
}, 15000);

function shutdown() {
  boardDirty = true;
  saveBoard();
  // a hosted database saves over the network: wait for it (at most 8 s)
  const done = () => process.exit(0);
  Promise.race([Promise.resolve(security.store.save(true)), new Promise((r) => setTimeout(r, 8000))]).then(done, done);
}
process.on("SIGTERM", shutdown);
process.on("SIGINT", shutdown);
// A crash still saves what it can first (then exits so the host restarts it).
process.on("uncaughtException", (error) => {
  console.error("[fatal]", error && error.stack ? error.stack : error);
  try {
    security.store.save(true);
  } catch {
    // nothing more to do
  }
  process.exit(1);
});

// Players are let in only once the player data is loaded (a hosted database
// loads over the network). If it can't be loaded, exit so the host restarts.
Promise.resolve(security.store.ready).then(
  () => {
    loadBoard();
    server.listen(PORT, () => {
      console.log(`Star Defender server running on http://localhost:${PORT}`);
      const kind = security.store.kind;
      console.log(`[store] ${kind === "turso" ? `Turso database ${security.store.file}` : kind === "sqlite" ? `SQLite database ${security.store.file} in ${DATA_DIR}` : `JSON file accounts.json in ${DATA_DIR}`}`);
    });
  },
  (error) => {
    console.error(error && error.message ? error.message : error);
    process.exit(1);
  }
);
