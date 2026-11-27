// Persistent player data in a Turso database (hosted SQLite), reached over
// HTTPS with Turso's SQL-over-HTTP API: no npm package, no disk. This is for
// hosts whose own files don't survive a restart, such as Render's free plan.
// Turn it on with:
//
//   STORE=turso
//   TURSO_DATABASE_URL=https://<database>-<organization>.turso.io   (libsql:// works too)
//   TURSO_AUTH_TOKEN=<database token>                               (secret)
//
// Same interface as the other stores (state, touch, save, flush, backup,
// restoredFrom, close), plus `ready`: a promise the server waits for before it
// accepts players, so nobody plays against an empty copy of the data.
//
// - Everything is loaded into memory once at start. Saves write only the rows
//   that changed since the last save, all in one transaction (all or nothing).
// - save()/flush() return a promise of true (written) or false (not written;
//   the rows stay marked and the next save tries again).
// - flush() is awaited before a paid pack is consumed at Google, so a credit
//   is in the database before Google forgets the purchase.
// - state.extra holds other server data that must survive restarts (the
//   leaderboard), saved as kv rows "x:<name>".
// - Backups: Turso keeps point-in-time restore on its side (see Turso's
//   dashboard); backup() here does nothing.
"use strict";

const ID_RE = /^a_[a-z2-7]{20}$/;
const SCHEMA_VERSION = 1;
const CHUNK = 250; // statements per transaction when a lot changed at once

function createTursoStore(env = {}, opts = {}) {
  const fetchImpl = opts.fetch || globalThis.fetch;
  const log = opts.log || console;
  const base = String(env.TURSO_DATABASE_URL || "").trim().replace(/^libsql:\/\//i, "https://").replace(/\/+$/, "");
  const token = String(env.TURSO_AUTH_TOKEN || "").trim();
  const okUrl = /^https:\/\/[a-z0-9.-]+(:\d+)?$/i.test(base) || (opts.allowHttp && /^http:\/\/127\.0\.0\.1:\d+$/.test(base));
  if (!okUrl) throw new Error("STORE=turso needs TURSO_DATABASE_URL like https://<database>-<organization>.turso.io");
  if (token.length < 20) throw new Error("STORE=turso needs TURSO_AUTH_TOKEN (a database token from the Turso dashboard)");
  const url = `${base}/v2/pipeline`;
  const host = base.replace(/^https?:\/\//, "");

  // ---- SQL over HTTP --------------------------------------------------------
  const val = (v) => {
    if (v === null || v === undefined) return { type: "null" };
    if (typeof v === "number") return Number.isInteger(v) ? { type: "integer", value: String(v) } : { type: "float", value: v };
    return { type: "text", value: String(v) };
  };
  const stmt = (sql, args = []) => ({ sql, args: args.map(val) });
  const cell = (v) => (!v || v.type === "null" ? null : v.type === "integer" ? Number(v.value) : v.value);

  async function pipeline(requests) {
    const res = await fetchImpl(url, {
      method: "POST",
      headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" },
      body: JSON.stringify({ requests: [...requests, { type: "close" }] }),
      signal: AbortSignal.timeout(20000)
    });
    if (res.status === 401 || res.status === 403) throw new Error("the database refused the token (TURSO_AUTH_TOKEN)");
    if (!res.ok) throw new Error(`database HTTP ${res.status}`);
    const body = await res.json();
    return Array.isArray(body && body.results) ? body.results : [];
  }
  const failed = (r) => (r && r.error && r.error.message) || "no reply";

  async function query(sql, args) {
    const [r] = await pipeline([{ type: "execute", stmt: stmt(sql, args) }]);
    if (!r || r.type !== "ok") throw new Error(failed(r));
    const res = r.response && r.response.result;
    if (!res) return [];
    const cols = (res.cols || []).map((c) => c.name);
    return (res.rows || []).map((row) => Object.fromEntries(cols.map((c, i) => [c, cell(row[i])])));
  }

  // All of `stmts` or none of them.
  async function transaction(stmts) {
    const steps = [{ stmt: stmt("BEGIN") }];
    stmts.forEach((s, i) => steps.push({ stmt: s, condition: { type: "ok", step: i } }));
    const commit = steps.length;
    steps.push({ stmt: stmt("COMMIT"), condition: { type: "ok", step: commit - 1 } });
    steps.push({ stmt: stmt("ROLLBACK"), condition: { type: "not", cond: { type: "ok", step: commit } } });
    const [r] = await pipeline([{ type: "batch", batch: { steps } }]);
    if (!r || r.type !== "ok") throw new Error(failed(r));
    const out = r.response && r.response.result;
    if (!out || !out.step_results || !out.step_results[commit]) {
      const e = out && Array.isArray(out.step_errors) ? out.step_errors.find(Boolean) : null;
      throw new Error(e && e.message ? e.message : "the save was not committed");
    }
  }

  // ---- state ----------------------------------------------------------------
  const state = { accounts: new Map(), purchases: new Map(), policy: {}, salt: "", restored: {}, meta: {}, extra: {} };
  const written = { accounts: new Map(), purchases: new Map(), kv: new Map() }; // what the database holds now (JSON text)
  let dirty = false;
  let loaded = false;
  let inflight = null;

  async function load() {
    await transaction([
      stmt("CREATE TABLE IF NOT EXISTS schema_version (v INTEGER NOT NULL)"),
      stmt("CREATE TABLE IF NOT EXISTS accounts (id TEXT PRIMARY KEY, data TEXT NOT NULL, updated INTEGER NOT NULL)"),
      stmt("CREATE TABLE IF NOT EXISTS purchases (k TEXT PRIMARY KEY, acc TEXT NOT NULL, data TEXT NOT NULL, updated INTEGER NOT NULL)"),
      stmt("CREATE INDEX IF NOT EXISTS purchases_acc ON purchases(acc)"),
      stmt("CREATE TABLE IF NOT EXISTS kv (k TEXT PRIMARY KEY, v TEXT NOT NULL)")
    ]);
    const ver = await query("SELECT v FROM schema_version");
    if (!ver.length) await query("INSERT INTO schema_version (v) VALUES (?)", [SCHEMA_VERSION]);
    for (const r of await query("SELECT id, data FROM accounts")) {
      try {
        const a = JSON.parse(r.data);
        if (a && ID_RE.test(a.id)) {
          state.accounts.set(a.id, a);
          written.accounts.set(a.id, r.data);
        }
      } catch {
        log.error(`[store] account row ${r.id} could not be read and was skipped (it stays in the database).`);
      }
    }
    for (const r of await query("SELECT k, data FROM purchases")) {
      try {
        state.purchases.set(r.k, JSON.parse(r.data));
        written.purchases.set(r.k, r.data);
      } catch {
        log.error(`[store] purchase row ${r.k} could not be read and was skipped.`);
      }
    }
    for (const r of await query("SELECT k, v FROM kv")) {
      written.kv.set(r.k, r.v);
      try {
        const v = JSON.parse(r.v);
        if (r.k === "policy" && v && typeof v === "object") state.policy = v;
        else if (r.k === "restored" && v && typeof v === "object") state.restored = v;
        else if (r.k === "meta" && v && typeof v === "object") state.meta = v;
        else if (r.k === "salt" && typeof v === "string") state.salt = v;
        else if (r.k.startsWith("x:")) state.extra[r.k.slice(2)] = v;
      } catch {
        // skipped
      }
    }
    if (!state.salt) {
      state.salt = require("crypto").randomBytes(16).toString("hex");
      dirty = true;
    }
    loaded = true;
    log.log(`[store] Turso ${host}: ${state.accounts.size} accounts, ${state.purchases.size} purchase links loaded.`);
    if (dirty) await save(true);
  }

  // Retries while the database can't be reached (a cold start, a network
  // blip). Gives up after `tries`, and the server exits so the host restarts it.
  async function loadWithRetry(tries = 8) {
    for (let i = 1; ; i += 1) {
      try {
        return await load();
      } catch (error) {
        if (i >= tries) throw new Error(`[store] The Turso database could not be loaded: ${error.message}`);
        log.error(`[store] Turso not ready (${error.message}); trying again (${i}/${tries - 1}).`);
        await new Promise((r) => setTimeout(r, Math.min(15000, 1000 * 2 ** i)));
      }
    }
  }

  function changes() {
    const now = Date.now();
    const stmts = [];
    const after = [];
    for (const [id, a] of state.accounts) {
      const text = JSON.stringify(a);
      if (written.accounts.get(id) !== text) {
        stmts.push(stmt("INSERT INTO accounts (id, data, updated) VALUES (?, ?, ?) ON CONFLICT(id) DO UPDATE SET data = excluded.data, updated = excluded.updated", [id, text, now]));
        after.push(() => written.accounts.set(id, text));
      }
    }
    for (const id of [...written.accounts.keys()]) {
      if (!state.accounts.has(id)) {
        stmts.push(stmt("DELETE FROM accounts WHERE id = ?", [id]));
        after.push(() => written.accounts.delete(id));
      }
    }
    for (const [k, p] of state.purchases) {
      const text = JSON.stringify(p);
      if (written.purchases.get(k) !== text) {
        stmts.push(stmt("INSERT INTO purchases (k, acc, data, updated) VALUES (?, ?, ?, ?) ON CONFLICT(k) DO UPDATE SET acc = excluded.acc, data = excluded.data, updated = excluded.updated", [k, String(p.acc || ""), text, now]));
        after.push(() => written.purchases.set(k, text));
      }
    }
    for (const k of [...written.purchases.keys()]) {
      if (!state.purchases.has(k)) {
        stmts.push(stmt("DELETE FROM purchases WHERE k = ?", [k]));
        after.push(() => written.purchases.delete(k));
      }
    }
    const kv = [["policy", state.policy], ["restored", state.restored], ["meta", state.meta], ["salt", state.salt]];
    for (const [name, v] of Object.entries(state.extra)) kv.push([`x:${name}`, v]);
    for (const [k, v] of kv) {
      const text = JSON.stringify(v === undefined ? null : v);
      if (written.kv.get(k) !== text) {
        stmts.push(stmt("INSERT INTO kv (k, v) VALUES (?, ?) ON CONFLICT(k) DO UPDATE SET v = excluded.v", [k, text]));
        after.push(() => written.kv.set(k, text));
      }
    }
    return { stmts, after };
  }

  // Write what changed since the last save. One save at a time; a save asked
  // for while another runs waits for it, then writes what is left.
  function save(force) {
    if (!loaded) return Promise.resolve(false);
    if (inflight) return inflight.then(() => (dirty || force ? save(force) : true));
    if (!dirty && !force) return Promise.resolve(true);
    dirty = false;
    const { stmts, after } = changes();
    if (!stmts.length) return Promise.resolve(true);
    inflight = (async () => {
      try {
        for (let i = 0; i < stmts.length; i += CHUNK) {
          await transaction(stmts.slice(i, i + CHUNK));
          for (const f of after.slice(i, i + CHUNK)) f();
        }
        return true;
      } catch (error) {
        dirty = true; // what wasn't written stays different from `written`: next save tries again
        log.error(`[store] Could not save to Turso: ${error.message}`);
        return false;
      } finally {
        inflight = null;
      }
    })();
    return inflight;
  }

  const ready = loadWithRetry(opts.tries || 8);
  ready.catch(() => {}); // the server handles it (exits so the host restarts)

  return {
    kind: "turso",
    file: host,
    state,
    ready,
    save,
    flush: () => save(true),
    touch: () => (dirty = true),
    backup: () => "",
    restoredFrom: "",
    close: () => save(true)
  };
}

module.exports = { createTursoStore, SCHEMA_VERSION };
