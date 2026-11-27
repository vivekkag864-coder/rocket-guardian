#!/usr/bin/env node
// Write the SQLite database out as an accounts.json (the JSON store's format),
// for going back to STORE=json or for an offsite copy. Reads only.
//   node tools/store-export.js [DATA_DIR] [out-file]
// Default out-file: DATA_DIR/accounts-export-<time>.json (never overwrites accounts.json).
"use strict";
const fs = require("fs");
const path = require("path");
const { readData } = require("./store-data.js");

const dir = process.argv[2] || process.env.DATA_DIR || path.join(__dirname, "..", "data");
const out = process.argv[3] || path.join(dir, `accounts-export-${new Date().toISOString().replace(/[^0-9]/g, "").slice(0, 14)}.json`);
const d = readData(dir);
if (fs.existsSync(out)) {
  console.error(`${out} already exists; pick another name.`);
  process.exit(1);
}
fs.writeFileSync(out, JSON.stringify({ saved: Date.now(), salt: d.salt, policy: d.policy, restored: d.restored, meta: d.meta, accounts: d.accounts, purchases: d.purchases }), { mode: 0o600 });
console.log(`Wrote ${d.accounts.length} accounts and ${Object.keys(d.purchases).length} purchase links from ${path.basename(d.source)} to ${out}.`);
