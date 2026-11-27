// Helpers for the server tests: a small WebSocket client, HTTP helpers, a
// server launcher and a fake Google (OAuth, Play subscriptions and Play
// Integrity) so no test ever talks to the real Google.
"use strict";
const http = require("http");
const path = require("path");
const fs = require("fs");
const crypto = require("crypto");
const { spawn } = require("child_process");
const Sec = require("./security-core.js");

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

function makeTest() {
  const counts = { passed: 0, failed: 0 };
  async function test(name, fn) {
    try {
      await fn();
      counts.passed += 1;
      console.log(`ok - ${name}`);
    } catch (error) {
      counts.failed += 1;
      console.log(`not ok - ${name}\n  ${error && error.stack ? error.stack.split("\n").slice(0, 4).join("\n  ") : error}`);
    }
  }
  return { test, counts };
}

// Fake Google. Integrity tokens in tests are base64url(JSON verdict): the
// fake "decodes" them the way Google would decrypt a real one.
function fakeGoogle(saPublicKey) {
  const subs = new Map();
  const products = new Map();
  const voided = [];
  const consumed = [];
  const acks = [];
  const decoded = [];
  const scopes = ["https://www.googleapis.com/auth/androidpublisher", "https://www.googleapis.com/auth/playintegrity"];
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
        if (!ok || !scopes.includes(claim.scope)) {
          res.writeHead(401);
          return res.end("{}");
        }
        res.writeHead(200, { "Content-Type": "application/json" });
        return res.end(JSON.stringify({ access_token: claim.scope.endsWith("playintegrity") ? "fake-integrity" : "fake-access", expires_in: 3600 }));
      }
      const auth = req.headers.authorization;
      if (url.pathname === "/v1/com.test.game:decodeIntegrityToken" && req.method === "POST") {
        if (auth !== "Bearer fake-integrity") {
          res.writeHead(401);
          return res.end("{}");
        }
        let verdict = null;
        try {
          verdict = JSON.parse(Buffer.from(Sec.b64urlDecode(JSON.parse(body).integrity_token)).toString());
        } catch {
          verdict = null;
        }
        if (!verdict) {
          res.writeHead(400);
          return res.end("{}");
        }
        decoded.push(verdict);
        res.writeHead(200, { "Content-Type": "application/json" });
        return res.end(JSON.stringify({ tokenPayloadExternal: verdict }));
      }
      if (auth !== "Bearer fake-access") {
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
      if (url.pathname === "/androidpublisher/v3/applications/com.test.game/purchases/voidedpurchases") {
        const since = Number(url.searchParams.get("startTime")) || 0;
        res.writeHead(200, { "Content-Type": "application/json" });
        return res.end(JSON.stringify({ voidedPurchases: voided.filter((v) => Number(v.voidedTimeMillis) >= since) }));
      }
      // one-time products (diamond packs)
      const pc = /^\/androidpublisher\/v3\/applications\/com\.test\.game\/purchases\/products\/([^/]+)\/tokens\/(.+):consume$/.exec(url.pathname);
      if (pc && req.method === "POST") {
        consumed.push(decodeURIComponent(pc[2]));
        res.writeHead(200);
        return res.end("{}");
      }
      const pg = /^\/androidpublisher\/v3\/applications\/com\.test\.game\/purchases\/products\/([^/]+)\/tokens\/(.+)$/.exec(url.pathname);
      if (pg) {
        const p = products.get(`${decodeURIComponent(pg[1])}/${decodeURIComponent(pg[2])}`);
        if (!p) {
          res.writeHead(404);
          return res.end("{}");
        }
        res.writeHead(200, { "Content-Type": "application/json" });
        return res.end(JSON.stringify(p));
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
  return { srv, subs, products, consumed, voided, acks, decoded };
}

// A verdict as Google would return it for our real app on a real phone.
function goodVerdict(nonce, extra = {}) {
  return {
    requestDetails: { requestPackageName: "com.test.game", nonce, timestampMillis: String(Date.now()) },
    appIntegrity: { appRecognitionVerdict: "PLAY_RECOGNIZED", packageName: "com.test.game", certificateSha256Digest: ["cert-abc"], versionCode: "50" },
    deviceIntegrity: { deviceRecognitionVerdict: ["MEETS_DEVICE_INTEGRITY"] },
    accountDetails: { appLicensingVerdict: "LICENSED" },
    ...extra
  };
}

const integrityToken = (verdict) => Sec.b64urlEncode(Buffer.from(JSON.stringify(verdict)));

function connect(port) {
  return new Promise((resolve, reject) => {
    const ws = new WebSocket(`ws://127.0.0.1:${port}/ws`);
    const waiting = new Map();
    const inbox = [];
    let seq = 0;
    const c = {
      ws,
      inbox,
      closed: false,
      call(t, d = {}) {
        const id = ++seq;
        ws.send(JSON.stringify({ t, d, id }));
        return new Promise((res) => {
          const timer = setTimeout(() => res({ timeout: true }), 5000);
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
    ws.onclose = () => (c.closed = true);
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

async function startServer(env, port) {
  const child = spawn(process.execPath, [path.join(__dirname, "server.js")], { env: { ...process.env, ...env, PORT: String(port) }, stdio: ["ignore", "pipe", "pipe"] });
  let log = "";
  child.stdout.on("data", (c) => (log += c));
  child.stderr.on("data", (c) => (log += c));
  for (let i = 0; i < 80; i += 1) {
    const r = await get(port, "/api/status");
    if (r.status === 200) return { child, log: () => log };
    await sleep(100);
  }
  child.kill();
  throw new Error(`server did not start:\n${log}`);
}

// What the server keeps on disk, whichever store it uses (STORE=sqlite or the
// JSON file): `raw` = the bytes of every data file (to prove a secret is in
// none of them), `text` = the stored records as JSON text.
function storedData(dir) {
  const names = ["accounts.json", "game.db", "game.db-wal"].filter((n) => fs.existsSync(path.join(dir, n)));
  const raw = names.map((n) => fs.readFileSync(path.join(dir, n), "latin1")).join("\n");
  const { readData } = require("./tools/store-data.js");
  let text = "";
  try {
    text = JSON.stringify(readData(dir));
  } catch {
    text = "";
  }
  return { raw, text, files: names };
}

module.exports = { sleep, makeTest, fakeGoogle, goodVerdict, integrityToken, connect, get, startServer, storedData };
