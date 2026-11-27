#!/usr/bin/env node
// Check the economy audit trail: node tools/verify-ledger.js [DATA_DIR]
// Reads the rotated ledger-*.jsonl files (oldest first) and ledger.jsonl.
// If the server runs with LEDGER_KEY, run this with the same LEDGER_KEY in the
// environment (never type it on the command line, where it lands in history).
"use strict";
const fs = require("fs");
const path = require("path");
const { verifyLedger } = require("../server-ledger.js");

const dir = process.argv[2] || process.env.DATA_DIR || path.join(__dirname, "..", "data");
let files = [];
try {
  files = fs.readdirSync(dir).filter((n) => /^ledger-\d+\.jsonl$/.test(n)).sort().map((n) => path.join(dir, n));
} catch {
  console.error(`No folder ${dir}`);
  process.exit(2);
}
if (fs.existsSync(path.join(dir, "ledger.jsonl"))) files.push(path.join(dir, "ledger.jsonl"));
if (!files.length) {
  console.log("No ledger yet.");
  process.exit(0);
}
const res = verifyLedger(files, process.env.LEDGER_KEY || "");
if (res.ok) {
  console.log(`OK: ${res.lines} entries, chain intact${process.env.LEDGER_KEY ? " (keyed)" : " (unkeyed: set LEDGER_KEY on the server for a keyed chain)"}.`);
} else {
  console.error(`BROKEN at entry ${res.badLine} in ${path.basename(res.file)}: ${res.reason}.`);
  process.exit(1);
}
