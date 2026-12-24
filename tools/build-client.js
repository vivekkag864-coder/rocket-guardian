// Build the shipped client: minify game.src.js (readable source) -> game.js (served).
// Edit game.src.js, then run:  node tools/build-client.js
// Only the minified game.js is in the server's public whitelist, so players never
// see the readable source. Remember to bump game.js?v= in index.html and the
// CACHE name in sw.js so clients fetch the new file.
//
// The game is one big IIFE, so every name inside is already private; toplevel
// mangling and dropping console output remove the last readable handholds a
// cheater would use, without touching the window.* bridge names the Android app
// and server protocol depend on (those are string keys, left intact). No
// control-flow or string-array obfuscation: that kind bloats the file and slows
// the 60fps loop, and a determined cheater peels it off anyway. The real guard
// against a modified app is Play Integrity (INTEGRITY_MODE on the server).
const { minify } = require("terser");
const fs = require("fs");
const src = fs.readFileSync(__dirname + "/../game.src.js", "utf8");
minify(src, {
  compress: { drop_debugger: true, drop_console: true, passes: 3, pure_getters: true, booleans_as_integers: false },
  mangle: { toplevel: true },
  format: { comments: false, ascii_only: true }
})
  .then((r) => {
    if (r.error) { console.error(r.error); process.exit(1); }
    fs.writeFileSync(__dirname + "/../game.js", r.code);
    console.log(`game.js built: ${r.code.length} bytes (${Math.round(100 - r.code.length / src.length * 100)}% smaller than source)`);
  })
  .catch((e) => { console.error(e); process.exit(1); });
