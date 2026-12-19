// Starts the real server on a spare port and plays through it with two clients.
const assert = require("assert");
const { spawn } = require("child_process");
const os = require("os");
const path = require("path");
const fs = require("fs");

const PORT = 20000 + Math.floor(Math.random() * 20000);
const DATA = fs.mkdtempSync(path.join(os.tmpdir(), "sd-test-"));
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

function client() {
  const ws = new WebSocket(`ws://localhost:${PORT}/ws`);
  const c = { last: {}, waiting: new Map(), n: 0 };
  ws.onmessage = (ev) => {
    const m = JSON.parse(ev.data);
    if (m.t === "reply") {
      c.waiting.get(m.id)?.(m.d);
      c.waiting.delete(m.id);
      return;
    }
    c.last[m.t] = m.d;
  };
  c.send = (t, d) => ws.send(JSON.stringify({ t, d }));
  c.req = (t, d) => new Promise((res) => {
    const id = ++c.n;
    c.waiting.set(id, res);
    ws.send(JSON.stringify({ t, d, id }));
  });
  c.ready = new Promise((r) => (ws.onopen = r));
  c.close = () => ws.close();
  return c;
}

(async () => {
  const srv = spawn(process.execPath, [path.join(__dirname, "server.js")], { env: { ...process.env, PORT: String(PORT), DATA_DIR: DATA }, stdio: "ignore" });
  try {
    for (let i = 0; i < 40; i += 1) {
      try {
        await fetch(`http://localhost:${PORT}/api/status`);
        break;
      } catch {
        await sleep(100);
      }
    }
    const status = await (await fetch(`http://localhost:${PORT}/api/status`)).json();
    assert.strictEqual(status.game, "star-defender");
    console.log("ok - server answers /api/status");
    assert.strictEqual((await fetch(`http://localhost:${PORT}/index.html`)).status, 200);
    assert.strictEqual((await fetch(`http://localhost:${PORT}/data/leaderboard.json`)).status, 404);
    console.log("ok - serves the game and hides private files");

    const a = client();
    const b = client();
    await Promise.all([a.ready, b.ready]);
    // each pilot gets a server-issued account on first hello
    const ha = await a.req("hello", { id: "pilot-a", profile: { name: "Vivek" }, newAccount: true });
    const hb = await b.req("hello", { id: "pilot-b", profile: { name: "Rahul" }, newAccount: true });
    assert.ok(ha.account && hb.account && ha.account.id !== hb.account.id);
    const qa = await a.req("quick", { mode: "coop" });
    const qb = await b.req("quick", { mode: "coop" });
    assert.ok(qa.ok && qb.ok);
    assert.strictEqual(qa.room.code, qb.room.code);
    console.log("ok - quick match puts two pilots in one room");

    assert.strictEqual((await b.req("start", {})).ok, false);
    assert.strictEqual((await a.req("start", {})).ok, true);
    await sleep(3600);
    assert.strictEqual(a.last.state.s, "playing");
    assert.strictEqual(a.last.state.p.length, 2);
    console.log("ok - the host starts the match and both get live state");

    // scores need a run ticket; the server measures the run itself
    const ta = await a.req("run:start", {});
    const tb = await b.req("run:start", {});
    assert.ok(ta.ok && tb.ok);
    // posted right after the ticket with no live checkpoints yet, so it has to fit the
    // checkpoint grace (security-core BEAT_GRACE); a real run reports as it grows
    const s1 = await a.req("score", { score: 5000, wave: 2, duration: 90, ticket: ta.ticket });
    assert.ok(s1.ok);
    const s2 = await b.req("score", { score: 90000000, wave: 5, duration: 5, ticket: tb.ticket });
    assert.strictEqual(s2.ok, false);
    const s3 = await b.req("score", { score: 5000, wave: 2, duration: 30 });
    assert.strictEqual(s3.ok, false, "no ticket, no score");
    const board = await (await fetch(`http://localhost:${PORT}/api/leaderboard`)).json();
    assert.strictEqual(board.all[0].name, "Vivek");
    assert.strictEqual(board.all.length, 1);
    console.log("ok - leaderboard keeps plausible scores and rejects impossible ones");
    a.close();
    b.close();
  } finally {
    srv.kill("SIGTERM");
    await sleep(200);
    fs.rmSync(DATA, { recursive: true, force: true });
  }
})().catch((error) => {
  console.error("not ok - server test");
  console.error(error);
  process.exit(1);
});
