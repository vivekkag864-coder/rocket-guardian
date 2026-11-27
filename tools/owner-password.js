// Makes the OWNER_PASSWORD_HASH setting for the owner tools.
//
//   node tools/owner-password.js
//
// Type the password when asked (it isn't shown or saved anywhere). Put the
// printed OWNER_PASSWORD_HASH=... line in your server's environment settings.
// Use a long password you don't use anywhere else (16+ characters).
"use strict";
const readline = require("readline");
const { hashPassword } = require("../server-security.js");

const rl = readline.createInterface({ input: process.stdin, output: process.stdout, terminal: true });
const ask = (q) => new Promise((res) => {
  process.stdout.write(q);
  let text = "";
  const onData = (ch) => {
    const c = String(ch);
    if (c === "\n" || c === "\r" || c === "\u0004") {
      process.stdin.removeListener("data", onData);
      process.stdout.write("\n");
      res(text);
    } else if (c === "\u0003") process.exit(1);
    else if (c === "\u007f") text = text.slice(0, -1);
    else text += c;
  };
  if (process.stdin.isTTY) process.stdin.setRawMode(true);
  process.stdin.on("data", onData);
});

(async () => {
  const a = await ask("Owner password: ");
  const b = await ask("Again: ");
  if (process.stdin.isTTY) process.stdin.setRawMode(false);
  rl.close();
  if (a !== b) {
    console.error("The two passwords don't match.");
    process.exit(1);
  }
  if (a.length < 12) {
    console.error("Use at least 12 characters.");
    process.exit(1);
  }
  console.log(`OWNER_PASSWORD_HASH=${hashPassword(a)}`);
  process.exit(0);
})();
