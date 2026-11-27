// Turns the SHA-256 fingerprint of your app's signing certificate into the
// form Play Integrity uses, for the server's INTEGRITY_CERT_SHA256 setting.
//
//   node tools/cert-digest.js 14:6D:E9:83:C5:73:06:50:D8:EE:B9:95:2F:34:FC:64:16:A0:83:42:E6:1D:BE:A8:8A:04:96:B2:3F:CF:44:E5
//
// Where to find the fingerprint: Play Console > Test and release > App
// integrity > App signing > "App signing key certificate" > SHA-256. (Use the
// app signing key, the one Google signs the installed app with, not only your
// upload key.) Several fingerprints can be given; the printed values go in
// INTEGRITY_CERT_SHA256, separated by commas.
"use strict";

const out = [];
for (const arg of process.argv.slice(2)) {
  const hex = arg.replace(/[^0-9a-fA-F]/g, "");
  if (hex.length !== 64) {
    console.error(`"${arg}" is not a SHA-256 fingerprint (64 hex digits).`);
    process.exit(1);
  }
  out.push(Buffer.from(hex, "hex").toString("base64url"));
}
if (!out.length) {
  console.error("Give the SHA-256 fingerprint from Play Console (see the comment at the top of this file).");
  process.exit(1);
}
console.log(`INTEGRITY_CERT_SHA256=${out.join(",")}`);
