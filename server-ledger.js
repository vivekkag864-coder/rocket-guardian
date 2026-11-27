// Tamper-evident audit trail for the economy and payments.
//
// Every purchase credit, refund, Royale spin, upgrade, owner change and
// account deletion is appended as one JSON line to DATA_DIR/ledger.jsonl.
// Each line carries the hash of the line before it, so changing, removing or
// reordering any line breaks the chain from that point on, and
// node tools/verify-ledger.js shows where.
//
// With LEDGER_KEY set (a long random secret, kept only in the server's
// environment) the chain uses HMAC-SHA256: someone who can edit the file but
// doesn't have the key can't rebuild a valid chain after editing it.
// Without it the chain is plain SHA-256 (it still catches accidental damage
// and careless edits, but not a careful attacker who recomputes it).
//
// Nothing secret is written: account ids, item ids, amounts, and hashes of
// purchase tokens, never the tokens themselves.
"use strict";
const fs = require("fs");
const path = require("path");
const crypto = require("crypto");

const MAX_BYTES = 20 * 1024 * 1024;
const GENESIS = "0".repeat(64);

function digest(key, prev, body) {
  const text = `${prev}\n${body}`;
  return key ? crypto.createHmac("sha256", key).update(text).digest("hex") : crypto.createHash("sha256").update(text).digest("hex");
}

// The last line of a file without reading all of it.
function lastLine(file) {
  let fd;
  try {
    fd = fs.openSync(file, "r");
    const size = fs.fstatSync(fd).size;
    if (!size) return "";
    const len = Math.min(size, 65536);
    const buf = Buffer.alloc(len);
    fs.readSync(fd, buf, 0, len, size - len);
    const lines = buf.toString("utf8").split("\n").filter(Boolean);
    return lines[lines.length - 1] || "";
  } catch {
    return "";
  } finally {
    if (fd !== undefined) fs.closeSync(fd);
  }
}

function createLedger(dataDir, opts = {}) {
  const key = String(opts.key || "");
  const file = path.join(dataDir, "ledger.jsonl");
  const log = opts.log || ((m) => console.error(m));
  let prev = GENESIS;
  let seq = 0;
  const tail = lastLine(file);
  if (tail) {
    try {
      const e = JSON.parse(tail);
      if (typeof e.h === "string" && Number.isInteger(e.seq)) {
        prev = e.h;
        seq = e.seq;
      }
    } catch {
      log("[ledger] the last line of ledger.jsonl is damaged; new lines continue a fresh chain (verify-ledger will show the break).");
    }
  }

  function rotate() {
    try {
      if (fs.statSync(file).size < MAX_BYTES) return;
      const stamp = new Date().toISOString().replace(/[^0-9]/g, "").slice(0, 14);
      fs.renameSync(file, path.join(dataDir, `ledger-${stamp}.jsonl`));
      // the new file's first line still points at the old file's last hash
    } catch {
      // no file yet
    }
  }

  // Append one entry. type: a short name ("buy", "refund", ...); acc: the
  // account id (or ""); data: small plain values only.
  function record(type, acc, data = {}) {
    try {
      fs.mkdirSync(dataDir, { recursive: true, mode: 0o700 });
      rotate();
      seq += 1;
      const entry = { seq, at: Date.now(), type: String(type).slice(0, 40), acc: String(acc || "").slice(0, 40), data, prev };
      const body = JSON.stringify(entry);
      const h = digest(key, prev, body);
      fs.appendFileSync(file, `${JSON.stringify({ ...entry, h })}\n`, { mode: 0o600 });
      prev = h;
      return h;
    } catch (error) {
      log(`[ledger] could not write: ${error.message}`);
      return "";
    }
  }

  return { record, file, keyed: Boolean(key) };
}

// Check a ledger file (or several in order: rotated files, then the current
// one). Returns { ok, lines, badLine, reason }.
function verifyLedger(files, key = "") {
  let prev = null;
  let lines = 0;
  let lastSeq = 0;
  for (const f of [].concat(files)) {
    const text = fs.readFileSync(f, "utf8");
    for (const raw of text.split("\n")) {
      if (!raw) continue;
      lines += 1;
      let e;
      try {
        e = JSON.parse(raw);
      } catch {
        return { ok: false, lines, badLine: lines, file: f, reason: "not valid JSON" };
      }
      const { h, ...entry } = e;
      if (prev === null) prev = entry.prev;
      if (entry.prev !== prev) return { ok: false, lines, badLine: lines, file: f, reason: "the chain is broken here (a line before it was changed, removed or reordered)" };
      if (digest(key, entry.prev, JSON.stringify(entry)) !== h) return { ok: false, lines, badLine: lines, file: f, reason: "this line was changed" };
      if (entry.seq !== lastSeq + 1 && lastSeq !== 0) return { ok: false, lines, badLine: lines, file: f, reason: `line number jumps from ${lastSeq} to ${entry.seq}` };
      lastSeq = entry.seq;
      prev = h;
    }
  }
  return { ok: true, lines };
}

module.exports = { createLedger, verifyLedger, GENESIS };
