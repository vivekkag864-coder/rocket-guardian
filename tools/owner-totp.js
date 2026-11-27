// Makes the OWNER_TOTP_SECRET setting: two-step login for the owner tools.
//
//   node tools/owner-totp.js
//
// It prints a new secret and an otpauth:// link. Add it to an authenticator
// app (Google Authenticator, Microsoft Authenticator, 1Password...): choose
// "enter a setup key" and type the secret, or turn the link into a QR code
// on your own computer. Then put the OWNER_TOTP_SECRET=... line in your
// server's environment settings (never in the app or the repository).
//
// From then on the owner login needs the owner password AND the 6-digit code
// the app shows. Each code works once. Keep the secret somewhere safe (a
// password manager): it is the only way to set up the authenticator again.
//
//   node tools/owner-totp.js --check SECRET
// prints the current code for a secret, to test that your app shows the same.
"use strict";
const crypto = require("crypto");
const { base32Decode, totpCode } = require("../server-security.js");

function base32Encode(bytes) {
  const A = "ABCDEFGHIJKLMNOPQRSTUVWXYZ234567";
  let out = "";
  let buf = 0;
  let bits = 0;
  for (const b of bytes) {
    buf = (buf << 8) | b;
    bits += 8;
    while (bits >= 5) {
      bits -= 5;
      out += A[(buf >> bits) & 31];
    }
  }
  if (bits > 0) out += A[(buf << (5 - bits)) & 31];
  return out;
}

const args = process.argv.slice(2);
if (args[0] === "--check") {
  const secret = base32Decode(args[1] || "");
  if (secret.length < 10) {
    console.error("That isn't a valid secret.");
    process.exit(1);
  }
  const step = Math.floor(Date.now() / 30000);
  console.log(`Code now: ${totpCode(secret, step)} (next: ${totpCode(secret, step + 1)})`);
  process.exit(0);
}

const secret = base32Encode(crypto.randomBytes(20)); // 160 bits, as RFC 4226 recommends
const label = encodeURIComponent("Star Defender:owner");
console.log("New two-step login secret for the owner tools.\n");
console.log(`Setup key for your authenticator app:\n  ${secret.replace(/(.{4})/g, "$1 ").trim()}\n`);
console.log(`Or this link (as a QR code):\n  otpauth://totp/${label}?secret=${secret}&issuer=${encodeURIComponent("Star Defender")}&algorithm=SHA1&digits=6&period=30\n`);
console.log("Put this line in the server's environment settings:");
console.log(`  OWNER_TOTP_SECRET=${secret}`);
console.log(`\nCheck: the app should show ${totpCode(base32Decode(secret), Math.floor(Date.now() / 30000))} right now.`);
