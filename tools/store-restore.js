#!/usr/bin/env node
// Put a backup back in place. STOP THE SERVER FIRST.
//   node tools/store-restore.js DATA_DIR backups/game-<time>.db
// The current game.db (and its -wal/-shm files) is kept as game.db.before-restore-<time>.
"use strict";
const fs = require("fs");
const path = require("path");

const dir = process.argv[2];
const backup = process.argv[3];
if (!dir || !backup) {
  console.error("Usage: node tools/store-restore.js DATA_DIR path/to/game-<time>.db");
  process.exit(2);
}
const src = path.isAbsolute(backup) ? backup : path.join(dir, backup);
const { DatabaseSync } = require("node:sqlite");
const check = new DatabaseSync(src, { readOnly: true });
const ok = Object.values(check.prepare("PRAGMA integrity_check").get())[0] === "ok";
const n = check.prepare("SELECT COUNT(*) AS n FROM accounts").get().n;
check.close();
if (!ok) {
  console.error(`${src} fails its integrity check; nothing was changed.`);
  process.exit(1);
}
const db = path.join(dir, "game.db");
const stamp = new Date().toISOString().replace(/[^0-9]/g, "").slice(0, 14);
for (const ext of ["", "-wal", "-shm"]) if (fs.existsSync(db + ext)) fs.renameSync(db + ext, `${db}.before-restore-${stamp}${ext}`);
fs.copyFileSync(src, db);
fs.chmodSync(db, 0o600);
console.log(`Restored ${n} accounts from ${path.basename(src)}. The previous database was kept as game.db.before-restore-${stamp}. Start the server again.`);
