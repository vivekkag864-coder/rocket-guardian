// Test-only: a perfect player for Cyber Infiltration (it reads the puzzles'
// hidden data, which the real game never shows). Used by cyber-core.test.js
// and cyber.test.js. Not served to players (the server serves a fixed list).
"use strict";
const assert = require("assert");
const C = require("./cyber-core.js");

// ---- solvers (they read the puzzle's hidden data: tests only) -------------
function gf2Solve(rows, cols, A, b) {
  // A: rows x cols over GF(2), solve A x = b; returns x or null
  const M = A.map((r, i) => [...r, b[i]]);
  const where = new Array(cols).fill(-1);
  let row = 0;
  for (let c = 0; c < cols && row < rows; c += 1) {
    let sel = -1;
    for (let i = row; i < rows; i += 1) if (M[i][c]) { sel = i; break; }
    if (sel < 0) continue;
    [M[row], M[sel]] = [M[sel], M[row]];
    where[c] = row;
    for (let i = 0; i < rows; i += 1) if (i !== row && M[i][c]) for (let j = c; j <= cols; j += 1) M[i][j] ^= M[row][j];
    row += 1;
  }
  for (let i = row; i < rows; i += 1) if (M[i][cols]) return null;
  return where.map((r) => (r >= 0 ? M[r][cols] : 0));
}
function firewallMoves(p) {
  const n = p.n;
  const cells = [...Array(n * n).keys()].filter((c) => !p.sealed.includes(c));
  const A = [...Array(n * n)].map(() => new Array(cells.length).fill(0));
  cells.forEach((c, j) => {
    const g = C.kinds.firewall.act(p, { layer: 0, grid: new Array(n * n).fill(0) }, [c]);
    // act on an all-zero grid can advance the layer when the flip clears it, so flip directly
    const one = new Array(n * n).fill(0);
    const x0 = c % n, y0 = Math.floor(c / n);
    for (const [dx, dy] of C.PATTERNS[p.pattern]) {
      let x = x0 + dx, y = y0 + dy;
      if (p.torus) { x = ((x % n) + n) % n; y = ((y % n) + n) % n; } else if (x < 0 || y < 0 || x >= n || y >= n) continue;
      one[y * n + x] ^= 1;
    }
    one.forEach((v, i) => (A[i][j] = v));
    void g;
  });
  const x = gf2Solve(n * n, cells.length, A, p.state.grid);
  assert.ok(x, "firewall layer must be solvable");
  return cells.filter((_, j) => x[j]).map((c) => [c]);
}
function bfs(p, start, moves, key, done) {
  const seen = new Map([[key(start), null]]);
  const q = [start];
  while (q.length) {
    const s = q.shift();
    if (done(s)) {
      const path = [];
      let k = key(s);
      while (seen.get(k)) {
        const [pk, mv] = seen.get(k);
        path.unshift(mv);
        k = pk;
      }
      return path;
    }
    for (const mv of moves) {
      const n = C.kinds[p.kind].act(p, s, mv);
      if (!n) continue;
      const nk = key(n);
      if (!seen.has(nk)) {
        seen.set(nk, [key(s), mv]);
        q.push(n);
      }
    }
  }
  return null;
}
// next move a perfect player would make (re-planned every move, so the AI's
// countermeasures are handled)
function nextMove(p) {
  const K = C.kinds[p.kind];
  switch (p.kind) {
    case "cipher": {
      const key = p.state.off.join(",");
      if (!p._plan || !p._plan.length || p._expect !== key) {
        const moves = [];
        for (let r = 0; r < p.n; r += 1) moves.push([r, 1], [r, -1]);
        p._plan = bfs(p, p.state, moves, (s) => s.off.join(","), (s) => K.done(p, s));
      }
      const mv = p._plan.shift();
      const nx = K.act(p, p.state, mv);
      p._expect = nx ? nx.off.join(",") : "";
      return mv;
    }
    case "firewall": {
      const key = p.state.layer + ":" + p.state.grid.join("");
      if (!p._plan || !p._plan.length || p._expect !== key) p._plan = firewallMoves(p);
      const mv = p._plan.shift();
      const nx = K.act(p, p.state, mv);
      p._expect = nx ? nx.layer + ":" + nx.grid.join("") : "";
      return mv;
    }
    case "circuit": {
      for (const c of p.path) if (!p.locked.includes(c) && C.rotMask(p.mask[c], p.state.rot[c]) !== p.mask[c]) return [c];
      throw new Error("circuit: nothing to turn but not solved");
    }
    case "pattern":
      return [p.qs[p.state.round].answer];
    case "logic":
      return p.code.slice();
    case "signal": {
      for (let i = 0; i < p.dials; i += 1) {
        const d = C.DIALS[i];
        const v = p.state.v[i];
        const t = p.target[i];
        if (v === t) continue;
        if (d.wrap) {
          const span = d.max - d.min + 1;
          const up = (((t - v) % span) + span) % span;
          return [i, up <= span / 2 ? 1 : -1];
        }
        return [i, t > v ? 1 : -1];
      }
      throw new Error("signal: solved?");
    }
    case "memory":
      return [p.expect[p.state.pos]];
    case "quantum": {
      // re-plan only when the AI has interfered (a countermeasure changes the board)
      const key = p.state.q.join("");
      if (!p._plan || !p._plan.length || p._expect !== key) {
        const moves = [...Array(p.n).keys()].map((i) => [i]);
        p._plan = bfs(p, p.state, moves, (s) => s.q.join(""), (s) => K.done(p, s));
      }
      const mv = p._plan.shift();
      const nx = K.act(p, p.state, mv);
      p._expect = nx ? nx.q.join("") : "";
      return mv;
    }
    case "hunt":
      return [p.keys.find((k) => !p.state.found.includes(k))];
    default:
      throw new Error(`no solver for ${p.kind}`);
  }
}
function autoplay(m, limit = 3000) {
  let guard = 0;
  while (!m.done && !m.failed && guard < limit) {
    const res = C.move(m, nextMove(m.p));
    assert.ok(res.ok, `solver move refused in ${m.p.kind}`);
    guard += 1;
  }
  return m;
}


module.exports = { nextMove, autoplay, firewallMoves };
