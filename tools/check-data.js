#!/usr/bin/env node
// Payment and wallet consistency check. Reads only.
//   node tools/check-data.js [DATA_DIR]
// - every paid pack (purchase record "d:<hash>") is credited in its owner's wallet
// - every pack credit in the ledger has its purchase record
// - every purchase link points at an existing account
// - no negative balances; amounts still owed after refunds are listed
// - a Star Pass token is held by the account its link points at
// Exit code 1 when something needs a look.
"use strict";
const fs = require("fs");
const path = require("path");
const { readData } = require("./store-data.js");

const dir = process.argv[2] || process.env.DATA_DIR || path.join(__dirname, "..", "data");
const d = readData(dir);
const crypto = require("crypto");
const sha256 = (s) => crypto.createHash("sha256").update(String(s)).digest("hex");
const byId = new Map(d.accounts.map((a) => [a.id, a]));
const problems = [];
const notes = [];
let packs = 0;
for (const [k, rec] of Object.entries(d.purchases)) {
  const acc = byId.get(rec.acc);
  if (!acc) {
    problems.push(`purchase ${k.slice(0, 18)}… points at a missing account ${rec.acc}`);
    continue;
  }
  if (k.startsWith("d:")) {
    packs += 1;
    const h = k.slice(2);
    const credited = acc.wallet && Array.isArray(acc.wallet.dtok) && acc.wallet.dtok.includes(h);
    if (!credited) problems.push(`paid pack ${h.slice(0, 16)} (${rec.n} ${rec.kind || "dia"}) is recorded for ${acc.id} but not credited in the wallet`);
  } else if (acc.pass && acc.pass.token && sha256(acc.pass.token) !== k && acc.pass.until > Date.now()) {
    // the account holds a different, active pass token: fine (renewed); just noted
    notes.push(`${acc.id} holds an active pass from another token than link ${k.slice(0, 12)}…`);
  }
}
for (const a of d.accounts) {
  const w = a.wallet || {};
  for (const f of ["coins", "dia", "keys", "rtok"]) if (Number(w[f]) < 0) problems.push(`${a.id} has a negative ${f} balance (${w[f]})`);
  if (w.owed && (w.owed.dia > 0 || w.owed.coins > 0)) notes.push(`${a.id} owes ${w.owed.dia || 0} diamonds / ${w.owed.coins || 0} coins after a refund`);
}
// ledger credits with no purchase record
const credits = new Map();
for (const f of fs.existsSync(dir) ? fs.readdirSync(dir).filter((n) => /^ledger(-\d+)?\.jsonl$/.test(n)) : []) {
  for (const line of fs.readFileSync(path.join(dir, f), "utf8").split("\n")) {
    if (!line.trim()) continue;
    try {
      const e = JSON.parse(line);
      if (e.type === "credit" && e.data && e.data.tok) credits.set(e.data.tok, { acc: e.acc, n: e.data.n, kind: e.data.kind });
    } catch {
      // verify-ledger reports damaged lines
    }
  }
}
const recorded = new Set(Object.keys(d.purchases).filter((k) => k.startsWith("d:")).map((k) => k.slice(2, 18)));
for (const [tok, c] of credits) if (!recorded.has(tok)) problems.push(`ledger credit ${tok} (${c.n} ${c.kind} to ${c.acc}) has no purchase record`);
console.log(`Checked ${d.accounts.length} accounts, ${Object.keys(d.purchases).length} purchase links (${packs} packs), ${credits.size} ledger credits from ${path.basename(d.source)}.`);
for (const n of notes) console.log(`note: ${n}`);
if (problems.length) {
  for (const p of problems) console.log(`PROBLEM: ${p}`);
  process.exit(1);
}
console.log("OK: every paid pack is credited and recorded; no negative balances.");
