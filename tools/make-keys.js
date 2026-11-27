// Makes the signing key pair for entitlements and wallets (Star Pass, coins,
// shop items, owner items).
//
//   node tools/make-keys.js                 (writes keys/entitlement-private.env)
//   node tools/make-keys.js --out <file>    (writes the private key there)
//   node tools/make-keys.js --print         (old behaviour: prints both, avoid)
//
// The PRIVATE key is written to a file only you can read (keys/ is in
// .gitignore). Copy the ENTITLEMENT_PRIVATE_KEY=... line from it into your
// server's environment settings (Render > your service > Environment), then
// move the file somewhere safe off this computer (a password manager). Never
// commit it, never put it in the app.
//
// The PUBLIC key is printed: it goes in online-config.js (it is public: it can
// only check signatures, not make them).
//
// Run it once. Making a new pair later logs every player's entitlement and
// signed wallet out until they reconnect (they get new ones automatically).
"use strict";
const crypto = require("crypto");
const fs = require("fs");
const path = require("path");
const Sec = require("../security-core.js");

const args = process.argv.slice(2);
const print = args.includes("--print");
const outAt = args.indexOf("--out");
const out = outAt >= 0 && args[outAt + 1] ? path.resolve(args[outAt + 1]) : path.join(__dirname, "..", "keys", "entitlement-private.env");

const { privateKey, publicKey } = crypto.generateKeyPairSync("ed25519");
const pkcs8 = privateKey.export({ format: "der", type: "pkcs8" });
const spki = publicKey.export({ format: "der", type: "spki" });
const seed = pkcs8.subarray(pkcs8.length - 32);
const pub = spki.subarray(spki.length - 32);
const privateLine = `ENTITLEMENT_PRIVATE_KEY=${Sec.b64urlEncode(seed)}`;
const publicLine = `window.STAR_DEFENDER_PUBLIC_KEY = "${Sec.b64urlEncode(pub)}";`;

if (print) {
  console.log("Server environment (secret, keep private):");
  console.log(privateLine);
  console.log("");
} else {
  if (fs.existsSync(out)) {
    console.error(`${out} already exists. Not overwriting it: a new key would sign every player out.`);
    console.error("Move it away first if you really want a new pair.");
    process.exit(1);
  }
  fs.mkdirSync(path.dirname(out), { recursive: true });
  fs.writeFileSync(out, `# Star Defender signing key. SECRET: server environment only.\n${privateLine}\n`, { mode: 0o600 });
  console.log(`Private key written to ${out} (readable only by you).`);
  console.log("Copy its ENTITLEMENT_PRIVATE_KEY=... line into the server's environment settings.");
  console.log("");
}
console.log("online-config.js (public):");
console.log(publicLine);
