#!/usr/bin/env node
// Look for secrets that must never be in the repository: private keys,
// service-account files, signing passwords, real AdMob ids, API keys.
//   node tools/secret-scan.js            the files git tracks
//   node tools/secret-scan.js --history  every version of every file ever committed
// Exits 1 when something is found (so CI fails). Google's public AdMob test
// ids and the obvious placeholders in the docs are allowed.
"use strict";
const { execFileSync } = require("child_process");

const RULES = [
  ["private key", /-----BEGIN (?:RSA |EC |OPENSSH |DSA |ENCRYPTED )?PRIVATE KEY-----/],
  ["service account key", /"type"\s*:\s*"service_account"[\s\S]{0,400}"private_key"/],
  ["Google API key", /AIza[0-9A-Za-z_-]{35}/],
  ["GitHub token", /gh[pousr]_[A-Za-z0-9]{36,}/],
  ["AdMob id (real)", /ca-app-pub-(?!3940256099942544)(?!1234567890123456)(?!0000000000000000)\d{16}[~/]\d{10}/],
  ["signing password", /\b(?:storePassword|keyPassword)\s*(?:=\s*"[^"$.]{4,}"|=(?!\s)(?!\.\.\.)[^\s(]{4,}$)/m],
  ["server signing key", /ENTITLEMENT_PRIVATE_KEY\s*[=:]\s*["']?[A-Za-z0-9_-]{40,}/],
  ["owner password hash", /scrypt\$[A-Za-z0-9+/=_-]{16,}\$[A-Za-z0-9+/=_-]{40,}/],
  ["ledger key", /LEDGER_KEY\s*[=:]\s*["']?[A-Za-z0-9_-]{24,}/],
  ["database token", /TURSO_AUTH_TOKEN\s*[=:]\s*["']?[A-Za-z0-9._-]{24,}/],
  ["JWT / access token", /\beyJhbGciOi[A-Za-z0-9_-]{10,}\.eyJ[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,}/],
  ["Google OAuth client secret", /GOCSPX-[A-Za-z0-9_-]{20,}/],
  ["Facebook app secret", /FACEBOOK_APP_SECRET\s*[=:]\s*["']?[0-9a-f]{32}/i],
  ["Render API key", /\brnd_[A-Za-z0-9]{24,}/]
];
// Test files make throwaway keys at run time; fixtures below are fake.
const ALLOW_FILES = /(^|\/)(\w+\.test\.js|test-helpers\.js|tools\/secret-scan\.js)$/;

function scanText(name, text, out) {
  if (ALLOW_FILES.test(name.replace(/@[0-9a-f]{8}$/, ""))) return;
  for (const [what, re] of RULES) {
    const m = re.exec(text);
    if (m) out.push(`${name}: ${what} (${m[0].slice(0, 24)}...)`);
  }
}

const out = [];
const git = (args) => execFileSync("git", args, { encoding: "utf8", maxBuffer: 1 << 30 });
if (process.argv.includes("--history")) {
  const seen = new Set();
  for (const line of git(["rev-list", "--all", "--objects"]).split("\n")) {
    const [sha, ...rest] = line.split(" ");
    const name = rest.join(" ");
    if (!name || seen.has(sha)) continue;
    seen.add(sha);
    let type;
    try {
      type = git(["cat-file", "-t", sha]).trim();
    } catch {
      continue;
    }
    if (type !== "blob") continue;
    const size = Number(git(["cat-file", "-s", sha]));
    if (size > 5e6) continue;
    scanText(`${name}@${sha.slice(0, 8)}`, git(["cat-file", "-p", sha]), out);
  }
} else {
  const fs = require("fs");
  for (const name of git(["ls-files"]).split("\n").filter(Boolean)) {
    let text;
    try {
      if (fs.statSync(name).size > 5e6) continue;
      text = fs.readFileSync(name, "utf8");
    } catch {
      continue;
    }
    scanText(name, text, out);
  }
}
if (out.length) {
  console.error(`Possible secrets found (${out.length}):\n  ${out.join("\n  ")}\nIf one is real: remove it, rotate it (treat it as leaked), and see SECURITY_REPORT.md.`);
  process.exit(1);
}
console.log("Secret scan: nothing found.");
