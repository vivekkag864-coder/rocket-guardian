// Build the shipped client: minify game.src.js (readable source) -> game.js (served).
// Edit game.src.js, then run:  node tools/build-client.js
// Only the minified game.js is in the server's public whitelist, so players never
// see the readable source. Remember to bump game.js?v= in index.html and the
// CACHE name in sw.js so clients fetch the new file.
const { minify } = require("terser");
const fs = require("fs");
const src = fs.readFileSync(__dirname + "/../game.src.js", "utf8");
minify(src, { compress: { drop_debugger: true, passes: 2 }, mangle: true, format: { comments: false } })
  .then((r) => {
    if (r.error) { console.error(r.error); process.exit(1); }
    fs.writeFileSync(__dirname + "/../game.js", r.code);
    console.log(`game.js built: ${r.code.length} bytes (${Math.round(100 - r.code.length / src.length * 100)}% smaller than source)`);
  })
  .catch((e) => { console.error(e); process.exit(1); });
