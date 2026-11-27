// Shared by the store tools: read DATA_DIR without changing anything.
// Returns { source, accounts: [...], purchases: { key: rec }, policy, salt, restored, meta }.
"use strict";
const fs = require("fs");
const path = require("path");

function readData(dir) {
  const db = path.join(dir, "game.db");
  if (fs.existsSync(db)) {
    const { DatabaseSync } = require("node:sqlite");
    const con = new DatabaseSync(db, { readOnly: true });
    const out = { source: db, accounts: [], purchases: {}, policy: {}, salt: "", restored: {}, meta: {} };
    for (const r of con.prepare("SELECT data FROM accounts").all()) out.accounts.push(JSON.parse(r.data));
    for (const r of con.prepare("SELECT k, data FROM purchases").all()) out.purchases[r.k] = JSON.parse(r.data);
    for (const r of con.prepare("SELECT k, v FROM kv").all()) out[r.k] = JSON.parse(r.v);
    con.close();
    return out;
  }
  const file = path.join(dir, "accounts.json");
  if (!fs.existsSync(file)) throw new Error(`No game.db or accounts.json in ${dir}`);
  const d = JSON.parse(fs.readFileSync(file, "utf8"));
  return { source: file, accounts: d.accounts || [], purchases: d.purchases || {}, policy: d.policy || {}, salt: d.salt || "", restored: d.restored || {}, meta: d.meta || {} };
}

module.exports = { readData };
