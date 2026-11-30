"use strict";
// Boss Forge on the server. Players build a boss from parts and share a code;
// a friend fights it. The server keeps the designs, hands out fight tickets
// and pays coins:
//   - the forger, when a challenger loses (once per challenger per design,
//     at most BOUNTY_DAILY coins a day);
//   - the challenger, the first time they beat a design (at most WIN_DAILY a day).
// Nobody can fight their own boss, a ticket pays once, and a fight shorter
// than MIN_FIGHT_SECONDS pays nothing (the boss only arrives ~20 s in).
const X = require("./extras-core.js");

const TICKET_LIFE = 60 * 60 * 1000;

function dayKey(now) {
  return new Date(now).toISOString().slice(0, 10);
}

function createForge({ accounts, wallets, extra, touch, audit = () => {}, log = () => {}, randInt, newId, minSeconds = X.MIN_FIGHT_SECONDS }) {
  if (!extra.forge || typeof extra.forge !== "object") extra.forge = {};
  const index = extra.forge; // code -> creator account id

  function forgeOf(account) {
    const w = wallets.walletOf(account);
    if (!w.forge || typeof w.forge !== "object") w.forge = {};
    const f = w.forge;
    if (!Array.isArray(f.mine)) f.mine = [];
    if (!Array.isArray(f.runs)) f.runs = [];
    if (!Array.isArray(f.beaten)) f.beaten = [];
    return { w, f };
  }
  function changed(w) {
    w.rev = (Number(w.rev) || 0) + 1;
    touch();
  }
  function fail(error) {
    return { ok: false, error };
  }
  function view(m) {
    return { code: m.code, design: { ...m.design }, by: m.by || "", plays: m.plays || 0, wins: m.wins || 0, losses: m.losses || 0, earned: m.earned || 0, news: m.news || 0, bounty: X.bountyOf(m.design), at: m.at };
  }

  function mine(account) {
    const { w, f } = forgeOf(account);
    const list = f.mine.map(view);
    // "news" = coins earned since the forger last looked
    let seen = false;
    for (const m of f.mine) if (m.news) { m.news = 0; seen = true; }
    if (seen) changed(w);
    return { ok: true, mine: list, max: X.MAX_DESIGNS };
  }

  function save(account, raw, by, replace) {
    const res = X.cleanDesign(raw);
    if (!res.ok) return res;
    const { w, f } = forgeOf(account);
    const old = replace ? f.mine.findIndex((m) => m.code === replace) : -1;
    if (old < 0 && f.mine.length >= X.MAX_DESIGNS) return fail(`You can keep ${X.MAX_DESIGNS} bosses. Delete one first.`);
    let code = "";
    if (!rebuilt) rebuild();
    for (let i = 0; i < 20 && (!code || index[code]); i += 1) code = X.makeCode(randInt);
    if (!code || index[code]) return fail("Try again in a moment.");
    const entry = { code, design: res.design, by: X.cleanName(by) || "A pilot", at: Date.now(), plays: 0, wins: 0, losses: 0, earned: 0, paid: [] };
    if (old >= 0) {
      delete index[f.mine[old].code];
      f.mine.splice(old, 1, entry);
    } else f.mine.push(entry);
    index[code] = account.id;
    changed(w);
    audit("forge-save", account.id, { code, cost: res.cost });
    return { ok: true, code, mine: f.mine.map(view) };
  }

  function remove(account, code) {
    const { w, f } = forgeOf(account);
    const i = f.mine.findIndex((m) => m.code === code);
    if (i < 0) return fail("That boss isn't yours.");
    delete index[code];
    f.mine.splice(i, 1);
    changed(w);
    return { ok: true, mine: f.mine.map(view) };
  }

  // Hosts whose store doesn't keep the extras (the local file stores) rebuild
  // the code index once from the accounts themselves.
  let rebuilt = false;
  function rebuild() {
    rebuilt = true;
    for (const a of accounts.values()) {
      const f = a && a.wallet && a.wallet.forge;
      if (f && Array.isArray(f.mine)) for (const m of f.mine) if (m && m.code && !index[m.code]) index[m.code] = a.id;
    }
  }

  function lookup(code) {
    const c = X.cleanCode(code);
    if (c && !index[c] && !rebuilt) rebuild();
    const owner = c && index[c] ? accounts.get(index[c]) : null;
    if (!owner) return null;
    const { w, f } = forgeOf(owner);
    const m = f.mine.find((x) => x.code === c);
    return m ? { owner, w, m } : null;
  }

  function start(account, code, now = Date.now()) {
    const hit = lookup(code);
    if (!hit) return fail("No boss has that code. Check it with your friend.");
    if (hit.owner.id === account.id) return fail("You can't fight your own boss. Send the code to a friend!");
    const { w, f } = forgeOf(account);
    f.runs = f.runs.filter((r) => now - r.at < TICKET_LIFE).slice(-2);
    const run = { id: newId(), code: hit.m.code, at: now };
    f.runs.push(run);
    changed(w);
    return { ok: true, ticket: run.id, code: hit.m.code, design: { ...hit.m.design }, by: hit.m.by, beaten: f.beaten.includes(hit.m.code), bounty: X.bountyOf(hit.m.design), prize: X.winRewardOf(hit.m.design) };
  }

  function finish(account, ticket, won, now = Date.now()) {
    const { w, f } = forgeOf(account);
    const id = typeof ticket === "string" ? ticket.slice(0, 64) : "";
    const i = f.runs.findIndex((r) => r.id === id);
    if (i < 0) return fail("This fight isn't open (already finished or expired).");
    const run = f.runs.splice(i, 1)[0];
    changed(w);
    const hit = lookup(run.code);
    if (!hit) return { ok: true, gone: true, coins: 0 };
    const seconds = (now - run.at) / 1000;
    const m = hit.m;
    m.plays = (m.plays || 0) + 1;
    const out = { ok: true, won: Boolean(won), coins: 0, bounty: 0 };
    if (seconds < minSeconds || seconds > TICKET_LIFE / 1000) {
      changed(hit.w);
      audit("forge-short", account.id, { code: run.code, seconds: Math.round(seconds) });
      return { ...out, counted: false };
    }
    const day = dayKey(now);
    if (won) {
      m.wins = (m.wins || 0) + 1;
      if (!f.beaten.includes(run.code)) {
        f.beaten.push(run.code);
        if (f.beaten.length > 300) f.beaten.splice(0, f.beaten.length - 300);
        if (f.winDay !== day) { f.winDay = day; f.winN = 0; }
        const pay = Math.max(0, Math.min(X.winRewardOf(m.design), X.WIN_DAILY - (f.winN || 0)));
        if (pay > 0) {
          f.winN = (f.winN || 0) + pay;
          w.coins += pay;
          out.coins = pay;
          changed(w);
        }
      }
    } else {
      m.losses = (m.losses || 0) + 1;
      if (!Array.isArray(m.paid)) m.paid = [];
      if (!m.paid.includes(account.id)) {
        const cf = forgeOf(hit.owner).f;
        if (cf.bountyDay !== day) { cf.bountyDay = day; cf.bountyN = 0; }
        const pay = Math.max(0, Math.min(X.bountyOf(m.design), X.BOUNTY_DAILY - (cf.bountyN || 0)));
        m.paid.push(account.id);
        if (m.paid.length > 500) m.paid.splice(0, m.paid.length - 500);
        if (pay > 0) {
          cf.bountyN = (cf.bountyN || 0) + pay;
          hit.w.coins += pay;
          m.earned = (m.earned || 0) + pay;
          m.news = (m.news || 0) + pay;
          out.bounty = pay;
        }
      }
    }
    changed(hit.w);
    audit("forge-fight", account.id, { code: run.code, owner: hit.owner.id, won: Boolean(won), coins: out.coins, bounty: out.bounty, seconds: Math.round(seconds) });
    log(`[forge] ${account.id} ${won ? "beat" : "lost to"} ${run.code}${out.bounty ? `, forger +${out.bounty}` : ""}${out.coins ? `, +${out.coins}` : ""}`);
    return { ...out, counted: true, beaten: f.beaten.includes(run.code) };
  }

  return { mine, save, remove, start, finish };
}

module.exports = { createForge };
