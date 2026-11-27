// A stand-in for a Turso database, for tests only: Turso's SQL-over-HTTP API
// (POST /v2/pipeline with execute / batch / close) in front of a real SQLite
// database (node:sqlite), so tests run genuine SQL and transactions.
//
//   const t = await startFakeTurso({ token });   t.url, t.db, t.close()
//   t.down = true            every request fails with HTTP 503
//   t.failSql = /regex/      any statement matching it fails (a mid-transaction error)
"use strict";
const http = require("http");
const { DatabaseSync } = require("node:sqlite");

function startFakeTurso({ token = "fake-turso-token-0123456789abcdef", file = ":memory:", port = 0 } = {}) {
  const db = new DatabaseSync(file);
  const t = { db, token, down: false, failSql: null, requests: 0, writes: 0 };
  const toJs = (v) => (!v || v.type === "null" ? null : v.type === "integer" ? Number(v.value) : v.type === "float" ? Number(v.value) : String(v.value));
  const toWire = (v) => (v === null || v === undefined ? { type: "null" } : typeof v === "number" || typeof v === "bigint" ? (Number.isInteger(Number(v)) ? { type: "integer", value: String(v) } : { type: "float", value: Number(v) }) : { type: "text", value: String(v) });
  function run(s) {
    const sql = String(s.sql || "");
    if (t.failSql && t.failSql.test(sql)) throw new Error(`forced failure: ${sql.slice(0, 40)}`);
    const args = (s.args || []).map(toJs);
    if (/^\s*(BEGIN|COMMIT|ROLLBACK)\b/i.test(sql)) {
      db.exec(sql);
      return { cols: [], rows: [], affected_row_count: 0 };
    }
    const st = db.prepare(sql);
    if (/^\s*(SELECT|PRAGMA)\b/i.test(sql)) {
      const rows = st.all(...args);
      const cols = rows.length ? Object.keys(rows[0]) : [];
      return { cols: cols.map((name) => ({ name })), rows: rows.map((r) => cols.map((c) => toWire(r[c]))), affected_row_count: 0 };
    }
    const r = st.run(...args);
    if (/^\s*(INSERT|UPDATE|DELETE)\b/i.test(sql)) t.writes += Number(r.changes || 0);
    return { cols: [], rows: [], affected_row_count: Number(r.changes || 0) };
  }
  function cond(c, results) {
    if (!c) return true;
    if (c.type === "ok") return results[c.step] != null;
    if (c.type === "error") return results[c.step] == null;
    if (c.type === "not") return !cond(c.cond, results);
    if (c.type === "and") return c.conds.every((x) => cond(x, results));
    if (c.type === "or") return c.conds.some((x) => cond(x, results));
    return false;
  }
  const server = http.createServer((req, res) => {
    let body = "";
    req.on("data", (d) => (body += d));
    req.on("end", () => {
      t.requests += 1;
      const send = (code, obj) => {
        res.writeHead(code, { "Content-Type": "application/json" });
        res.end(JSON.stringify(obj));
      };
      if (t.down) return send(503, { error: "down" });
      if (req.headers.authorization !== `Bearer ${t.token}`) return send(401, { error: "Unauthorized" });
      if (req.method !== "POST" || req.url !== "/v2/pipeline") return send(404, {});
      let msg;
      try {
        msg = JSON.parse(body);
      } catch {
        return send(400, { error: "bad json" });
      }
      const results = [];
      for (const r of msg.requests || []) {
        if (r.type === "close") {
          results.push({ type: "ok", response: { type: "close" } });
        } else if (r.type === "execute") {
          try {
            results.push({ type: "ok", response: { type: "execute", result: run(r.stmt) } });
          } catch (e) {
            results.push({ type: "error", error: { message: e.message, code: "SQLITE_ERROR" } });
          }
        } else if (r.type === "batch") {
          const stepResults = [];
          const stepErrors = [];
          for (const step of r.batch.steps || []) {
            if (!cond(step.condition, stepResults)) {
              stepResults.push(null);
              stepErrors.push(null);
              continue;
            }
            try {
              stepResults.push(run(step.stmt));
              stepErrors.push(null);
            } catch (e) {
              stepResults.push(null);
              stepErrors.push({ message: e.message, code: "SQLITE_ERROR" });
            }
          }
          results.push({ type: "ok", response: { type: "batch", result: { step_results: stepResults, step_errors: stepErrors } } });
        } else {
          results.push({ type: "error", error: { message: "unknown request" } });
        }
      }
      send(200, { baton: null, base_url: null, results });
    });
  });
  return new Promise((resolve) =>
    server.listen(port, "127.0.0.1", () => {
      t.url = `http://127.0.0.1:${server.address().port}`;
      t.close = () => new Promise((r) => server.close(r));
      t.server = server;
      resolve(t);
    })
  );
}

module.exports = { startFakeTurso };
