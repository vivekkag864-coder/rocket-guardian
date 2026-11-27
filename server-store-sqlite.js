// Persistent player data in SQLite (Node's built-in node:sqlite: no npm
// package). The same interface as the JSON store in server-security.js
// (state, touch, save, flush, backup, restoredFrom), so nothing else in the
// server changes. Turn it on with STORE=sqlite; DATA_DIR must be a persistent
// disk.
//
// - One row per account and per purchase link, written in one transaction.
//   Only rows that changed since the last save are written.
// - synchronous=FULL with a write-ahead log: a committed save survives a crash
//   or a power cut.
// - flush() saves at once. It is used before a paid pack is consumed at
//   Google, so a credit is on disk before Google forgets the purchase.
// - Migration: the first start with an empty database imports accounts.json
//   in one transaction. accounts.json is left as it is, so going back is
//   STORE=json. tools/store-export.js writes the database back out as
//   accounts.json.
// - Backups: a consistent copy (VACUUM INTO) every BACKUP_EVERY_MS (1 hour),
//   keeping BACKUP_KEEP (48). If the database is damaged at start, it is set
//   aside and the newest good backup is used.
"use strict";

const fs = require("fs");
const path = require("path");
const crypto = require("crypto");

const ID_RE = /^a_[a-z2-7]{20}$/;
const SCHEMA_VERSION = 1;

function openDb(file) {
  // Loaded on demand so the JSON store never needs it.
  const { DatabaseSync } = require("node:sqlite");
  const db = new DatabaseSync(file);
  db.exec("PRAGMA journal_mode=WAL; PRAGMA synchronous=FULL; PRAGMA foreign_keys=ON; PRAGMA busy_timeout=5000;");
  return db;
}

function healthy(file) {
  let db;
  try {
    db = openDb(file);
    const row = db.prepare("PRAGMA quick_check").get();
    const ok = row && Object.values(row)[0] === "ok";
    db.close();
    return ok;
  } catch {
    try {
      if (db) db.close();
    } catch {
      // ignore
    }
    return false;
  }
}

function migrate(db) {
  db.exec(`CREATE TABLE IF NOT EXISTS schema_version (v INTEGER NOT NULL);
    CREATE TABLE IF NOT EXISTS accounts (id TEXT PRIMARY KEY, data TEXT NOT NULL, updated INTEGER NOT NULL);
    CREATE TABLE IF NOT EXISTS purchases (k TEXT PRIMARY KEY, acc TEXT NOT NULL, data TEXT NOT NULL, updated INTEGER NOT NULL);
    CREATE INDEX IF NOT EXISTS purchases_acc ON purchases(acc);
    CREATE TABLE IF NOT EXISTS kv (k TEXT PRIMARY KEY, v TEXT NOT NULL);`);
  const row = db.prepare("SELECT v FROM schema_version").get();
  if (!row) db.prepare("INSERT INTO schema_version (v) VALUES (?)").run(SCHEMA_VERSION);
  // Later schema changes go here, one numbered step each, and only add
  // (tables, columns): a step never drops or rewrites player data.
}

function createSqliteStore(dataDir, opts = {}) {
  fs.mkdirSync(dataDir, { recursive: true, mode: 0o700 });
  const file = path.join(dataDir, "game.db");
  const backupDir = path.join(dataDir, "backups");
  const keep = Math.max(1, Math.min(1000, Number(opts.backupKeep) || 48));
  const every = Math.max(60000, Number(opts.backupEvery) || 3600000);
  const log = opts.log || console;
  let restoredFrom = "";

  // A damaged database is set aside, never overwritten; the newest good
  // backup takes its place.
  if (fs.existsSync(file) && !healthy(file)) {
    const aside = `${file}.damaged-${Date.now()}`;
    for (const ext of ["", "-wal", "-shm"]) {
      try {
        if (fs.existsSync(file + ext)) fs.renameSync(file + ext, aside + ext);
      } catch {
        // leave it
      }
    }
    log.error(`[store] game.db failed its check; it was moved to ${path.basename(aside)}.`);
    let names = [];
    try {
      names = fs.readdirSync(backupDir).filter((n) => /^game-\d+\.db$/.test(n)).sort().reverse();
    } catch {
      names = [];
    }
    for (const n of names) {
      if (!healthy(path.join(backupDir, n))) continue;
      fs.copyFileSync(path.join(backupDir, n), file);
      restoredFrom = n;
      log.error(`[store] Loaded the backup ${n} instead.`);
      break;
    }
    if (!restoredFrom) log.error("[store] No usable backup was found: starting with an empty database.");
  }

  const db = openDb(file);
  try {
    fs.chmodSync(file, 0o600);
  } catch {
    // not supported here
  }
  migrate(db);
  const putAccount = db.prepare("INSERT INTO accounts (id, data, updated) VALUES (?, ?, ?) ON CONFLICT(id) DO UPDATE SET data = excluded.data, updated = excluded.updated");
  const delAccount = db.prepare("DELETE FROM accounts WHERE id = ?");
  const putPurchase = db.prepare("INSERT INTO purchases (k, acc, data, updated) VALUES (?, ?, ?, ?) ON CONFLICT(k) DO UPDATE SET acc = excluded.acc, data = excluded.data, updated = excluded.updated");
  const delPurchase = db.prepare("DELETE FROM purchases WHERE k = ?");
  const putKv = db.prepare("INSERT INTO kv (k, v) VALUES (?, ?) ON CONFLICT(k) DO UPDATE SET v = excluded.v");


  const state = { accounts: new Map(), purchases: new Map(), policy: {}, salt: "", restored: {}, meta: {} };
  const written = { accounts: new Map(), purchases: new Map(), kv: new Map() }; // what is on disk now (JSON text)
  let dirty = false;
  let lastBackup = 0;

  const count = db.prepare("SELECT COUNT(*) AS n FROM accounts").get().n;
  const kvCount = db.prepare("SELECT COUNT(*) AS n FROM kv").get().n;
  const legacy = path.join(dataDir, "accounts.json");
  if (!count && !kvCount && fs.existsSync(legacy)) {
    // One-time import from the JSON store, in one transaction.
    let data = null;
    try {
      data = JSON.parse(fs.readFileSync(legacy, "utf8"));
    } catch (error) {
      log.error(`[store] accounts.json could not be read for the import (${error.message}); nothing was imported.`);
    }
    if (data && Array.isArray(data.accounts)) {
      for (const a of data.accounts) if (a && ID_RE.test(a.id) && typeof a.tokenHash === "string") state.accounts.set(a.id, a);
      for (const [k, v] of Object.entries(data.purchases || {})) if (v && typeof v.acc === "string") state.purchases.set(k, v);
      if (data.policy && typeof data.policy === "object") state.policy = data.policy;
      if (data.restored && typeof data.restored === "object") state.restored = data.restored;
      if (data.meta && typeof data.meta === "object") state.meta = data.meta;
      state.salt = typeof data.salt === "string" ? data.salt : "";
      state.meta.importedFrom = `accounts.json (${state.accounts.size} accounts, ${new Date().toISOString()})`;
      dirty = true;
      save(true);
      log.log(`[store] Imported ${state.accounts.size} accounts and ${state.purchases.size} purchase links from accounts.json (the file was left as it is).`);
    }
  } else {
    for (const r of db.prepare("SELECT id, data FROM accounts").all()) {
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
    for (const r of db.prepare("SELECT k, data FROM purchases").all()) {
      try {
        state.purchases.set(r.k, JSON.parse(r.data));
        written.purchases.set(r.k, r.data);
      } catch {
        log.error(`[store] purchase row ${r.k} could not be read and was skipped.`);
      }
    }
    for (const r of db.prepare("SELECT k, v FROM kv").all()) {
      written.kv.set(r.k, r.v);
      try {
        const v = JSON.parse(r.v);
        if (r.k === "policy" && v && typeof v === "object") state.policy = v;
        else if (r.k === "restored" && v && typeof v === "object") state.restored = v;
        else if (r.k === "meta" && v && typeof v === "object") state.meta = v;
        else if (r.k === "salt" && typeof v === "string") state.salt = v;
      } catch {
        // skipped
      }
    }
  }
  if (!state.salt) {
    state.salt = crypto.randomBytes(16).toString("hex");
    dirty = true;
  }

  // Write what changed since the last save, all in one transaction.
  function save(force) {
    if (!dirty && !force) return true;
    dirty = false;
    const now = Date.now();
    const ops = [];
    for (const [id, a] of state.accounts) {
      const text = JSON.stringify(a);
      if (written.accounts.get(id) !== text) ops.push(() => putAccount.run(id, text, now), () => written.accounts.set(id, text));
    }
    for (const id of written.accounts.keys()) if (!state.accounts.has(id)) ops.push(() => delAccount.run(id), () => written.accounts.delete(id));
    for (const [k, p] of state.purchases) {
      const text = JSON.stringify(p);
      if (written.purchases.get(k) !== text) ops.push(() => putPurchase.run(k, String(p.acc || ""), text, now), () => written.purchases.set(k, text));
    }
    for (const k of written.purchases.keys()) if (!state.purchases.has(k)) ops.push(() => delPurchase.run(k), () => written.purchases.delete(k));
    for (const [k, v] of [["policy", state.policy], ["restored", state.restored], ["meta", state.meta], ["salt", state.salt]]) {
      const text = JSON.stringify(v);
      if (written.kv.get(k) !== text) ops.push(() => putKv.run(k, text), () => written.kv.set(k, text));
    }
    if (!ops.length) return true;
    try {
      db.exec("BEGIN IMMEDIATE");
      for (let i = 0; i < ops.length; i += 2) ops[i]();
      db.exec("COMMIT");
      for (let i = 1; i < ops.length; i += 2) ops[i]();
    } catch (error) {
      try {
        db.exec("ROLLBACK");
      } catch {
        // already rolled back
      }
      dirty = true; // try again next time
      log.error(`[store] Could not save: ${error.message}`);
      return false;
    }
    if (now - lastBackup >= every) backup(now);
    return true;
  }

  function backup(now = Date.now()) {
    try {
      fs.mkdirSync(backupDir, { recursive: true, mode: 0o700 });
      const stamp = new Date(now).toISOString().replace(/[^0-9]/g, "").slice(0, 17);
      const target = path.join(backupDir, `game-${stamp}.db`);
      if (fs.existsSync(target)) fs.unlinkSync(target);
      db.exec(`VACUUM INTO '${target.replace(/'/g, "''")}'`);
      fs.chmodSync(target, 0o600);
      lastBackup = now;
      const names = fs.readdirSync(backupDir).filter((n) => /^game-\d+\.db$/.test(n)).sort();
      for (const n of names.slice(0, Math.max(0, names.length - keep))) fs.unlinkSync(path.join(backupDir, n));
      return target;
    } catch (error) {
      log.error(`[store] Could not back up: ${error.message}`);
      return "";
    }
  }

  return {
    kind: "sqlite",
    file,
    state,
    save,
    flush: () => save(true),
    touch: () => (dirty = true),
    backup: () => backup(Date.now()),
    restoredFrom,
    close: () => {
      save(true);
      db.close();
    }
  };
}

module.exports = { createSqliteStore, SCHEMA_VERSION };
