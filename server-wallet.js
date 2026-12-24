// Server wallets for Star Defender: coins, revive keys, shop items and upgrade
// levels live on the server, per account. The game shows the wallet the
// server signed; buying and upgrading happen here, and the price comes from
// economy-core.js, never from the game.
//
// Rewards the server can't watch being earned (single-player runs, missions,
// level-ups, the daily spin; also everything earned offline) arrive as events
// from the game. Those are counted up to a daily limit that matches real
// play, with unused allowance carried over a few days so offline play still
// counts when the phone reconnects. Coins from online matches are counted by
// the server itself from the match it ran.
"use strict";

const crypto = require("crypto");
const Econ = require("./economy-core.js");
const Cy = require("./cyber-core.js");
const Sec = require("./security-core.js");

const DAY = 86400000;
const SEEN_MAX = 2000;
const PLURAL = { skin: "skins", weapon: "weapons", ship: "ships", drone: "drones" };

function envLimits(env = {}) {
  return Econ.limits({
    dailyCoins: env.DAILY_COIN_CAP,
    passFactor: env.PASS_COIN_FACTOR,
    bankDays: env.COIN_BANK_DAYS,
    cratesPerDay: env.CRATES_PER_DAY,
    keysPerDay: env.KEYS_PER_DAY,
    spinsPerDay: env.SPINS_PER_DAY,
    onlineDaily: env.ONLINE_COIN_CAP,
    matchCoins: env.MATCH_COIN_CAP,
    pairGames: env.PAIR_GAMES_PER_DAY,
    legacyCoins: env.LEGACY_COIN_CAP,
    legacyKeys: env.LEGACY_KEY_CAP,
    legacyItemValue: env.LEGACY_ITEM_VALUE_CAP
  });
}

function dayKey(now) {
  return new Date(now).toISOString().slice(0, 10);
}

// An allowance that refills at `perDay` up to `cap`.
function refill(b, perDay, cap, now) {
  const n = Number(b.n) || 0;
  const at = Number(b.at) || now;
  b.n = Math.min(cap, n + (Math.max(0, now - at) / DAY) * perDay);
  b.at = now;
  return b;
}

function createWallets({ env = {}, sign, verify = () => null, accountExists = () => true, restored = {}, passActive, touch, log = console.log, audit = () => {} }) {
  const L = envLimits(env);
  // The one-time import of an old on-phone save is a door into the wallet for
  // made-up saves, so it is CLOSED unless the server says otherwise:
  //   LEGACY_IMPORT_UNTIL=<date>  open until then;  =open  always open (tests only).
  // Accounts made after the server wallet went live have no old save to bring.
  const IMPORT_CLOSED_FROM = Date.parse("2026-11-30T00:00:00Z");
  const importSetting = String(env.LEGACY_IMPORT_UNTIL || "").trim();
  const importUntil = importSetting === "open" ? 0 : Date.parse(importSetting) || IMPORT_CLOSED_FROM;

  function walletOf(account, now = Date.now()) {
    let w = account.wallet;
    if (!w || typeof w !== "object") {
      const factor = passActive(account) ? L.passFactor : 1;
      w = account.wallet = {
        rev: 0,
        ...Econ.emptyWallet(),
        bank: { n: L.dailyCoins * L.startDays * factor, at: now },
        crates: { n: L.cratesPerDay, at: now },
        keyb: { n: L.keysPerDay, at: now },
        spinb: { n: L.spinsPerDay, at: now },
        chal: [],
        chestAt: 0,
        seen: [],
        online: { day: "", n: 0 }
      };
      touch();
    }
    for (const k of ["skins", "weapons", "ships", "drones", "chal", "seen", "dtok"]) if (!Array.isArray(w[k])) w[k] = [];
    if (!Number.isFinite(w.dia) || w.dia < 0) w.dia = 0;
    if (!w.royale || typeof w.royale !== "object") w.royale = { p: 0, spins: 0 };
    if (!Number.isFinite(w.rtok) || w.rtok < 0) w.rtok = 0;
    for (const k of ["wlv", "upg", "slv", "elv", "dlv"]) if (!w[k] || typeof w[k] !== "object") w[k] = {};
    for (const k of ["bank", "crates", "keyb", "spinb"]) if (!w[k] || typeof w[k] !== "object") w[k] = { n: 0, at: now };
    if (!w.online || typeof w.online !== "object") w.online = { day: "", n: 0 };
    return w;
  }

  function changed(w) {
    w.rev = (Number(w.rev) || 0) + 1;
    touch();
  }

  // The signed snapshot the game shows (and keeps for offline play).
  function token(account) {
    const w = walletOf(account);
    const c = Econ.cleanWallet(w);
    return sign({ v: 1, kind: "wal", acc: account.id, rev: w.rev, coins: c.coins, keys: c.keys, dia: Math.floor(w.dia) || 0, rtok: c.rtok, skins: c.skins, weapons: c.weapons, ships: c.ships, drones: c.drones, wlv: c.wlv, upg: c.upg, slv: c.slv, elv: c.elv, dlv: c.dlv, imp: Boolean(w.imp), iat: Date.now() });
  }

  function owns(account, kind, id) {
    if (Econ.FREE[kind] === id) return true;
    const w = walletOf(account);
    return w[PLURAL[kind]].includes(id);
  }

  // What other players may see: the items in this wallet (for enforceProfile
  // and the leaderboard, via security-core mayUse).
  function owned(account) {
    if (!account || !account.wallet || !account.wallet.imp) return null; // no wallet yet: older game
    const w = account.wallet;
    return { skin: [Econ.FREE.skin, ...w.skins], ship: [Econ.FREE.ship, ...w.ships], weapon: [Econ.FREE.weapon, ...w.weapons] };
  }

  // One-time import of the old on-phone save, capped (economy-core).
  function importOnce(account, w, legacy, now) {
    if (w.imp) return null;
    w.imp = true;
    w.impAt = now;
    if (importUntil && now > importUntil) {
      changed(w);
      log(`[wallet] ${account.id}: import window closed, nothing imported`);
      return { coins: 0, items: 0 };
    }
    const got = Econ.importLegacy(legacy, L);
    w.coins += got.coins;
    w.keys += got.keys;
    let items = 0;
    for (const kind of Econ.KINDS) {
      for (const id of got[PLURAL[kind]]) {
        if (!w[PLURAL[kind]].includes(id)) {
          w[PLURAL[kind]].push(id);
          items += 1;
        }
      }
    }
    for (const [id, lv] of Object.entries(got.wlv)) w.wlv[id] = Math.max(w.wlv[id] || 0, lv);
    for (const [id, lv] of Object.entries(got.upg)) w.upg[id] = Math.max(w.upg[id] || 0, lv);
    changed(w);
    log(`[wallet] ${account.id}: imported ${got.coins} coins, ${got.keys} keys, ${items} items from the old save`);
    return { coins: got.coins, items };
  }

  // If the server lost its data (a host without a disk, a bad restore), the
  // game still has the last wallet this server signed for its old account.
  // That wallet is brought back in full, once, and only for an account the
  // server doesn't have any more (a live account's wallet can't be copied).
  function restoreOnce(account, w, token, now) {
    if (w.imp) return null;
    const p = verify(token);
    if (!p || typeof p.acc !== "string" || p.acc === account.id) return { refused: "not a wallet from this server" };
    if (accountExists(p.acc)) return { refused: "that account still exists" };
    if (restored[p.acc]) return { refused: "already brought back" };
    const got = Econ.cleanWallet(p);
    restored[p.acc] = account.id;
    w.imp = true;
    w.impAt = now;
    w.coins += got.coins;
    w.keys += got.keys;
    let items = 0;
    for (const kind of Econ.KINDS) {
      for (const id of got[PLURAL[kind]]) {
        if (!w[PLURAL[kind]].includes(id)) {
          w[PLURAL[kind]].push(id);
          items += 1;
        }
      }
    }
    for (const [id, lv] of Object.entries(got.wlv)) w.wlv[id] = Math.max(w.wlv[id] || 0, lv);
    for (const [id, lv] of Object.entries(got.upg)) w.upg[id] = Math.max(w.upg[id] || 0, lv);
    changed(w);
    log(`[wallet] ${account.id}: brought back the wallet of lost account ${p.acc} (${got.coins} coins, ${items} items)`);
    return { coins: got.coins, items, restored: true };
  }

  // Events from the game. Returns the ids handled (counted, capped or
  // refused: the game can forget them all) and how many coins went over the
  // limit.
  function sync(account, events, legacy, now = Date.now(), restore = "") {
    const w = walletOf(account, now);
    const factor = passActive(account) ? L.passFactor : 1;
    refill(w.bank, L.dailyCoins * factor, L.dailyCoins * factor * L.bankDays, now);
    refill(w.crates, L.cratesPerDay, L.cratesPerDay * 2, now);
    refill(w.keyb, L.keysPerDay, L.keysPerDay * 2, now);
    refill(w.spinb, L.spinsPerDay, L.spinsPerDay * 2, now);
    let imported = null;
    if (typeof restore === "string" && restore) {
      const r = restoreOnce(account, w, restore, now);
      if (r && !r.refused) imported = r;
      else if (r && r.refused) log(`[wallet] ${account.id}: wallet restore refused (${r.refused})`);
    }
    if (!imported && legacy && typeof legacy === "object") imported = importOnce(account, w, legacy, now);
    const done = [];
    let capped = 0;
    let refused = 0;
    let credited = 0;
    let dirty = false;
    const seen = new Set(w.seen);
    // AdMob's confirmation can arrive a little after the game's event: the
    // event is left unanswered so the game sends it again, for 10 minutes.
    const adWaiting = (e, t) => t - (Number(e.at) || 0) < 10 * 60 * 1000 && (Number(e.at) || 0) <= t + 60000;
    const unsee = (id) => {
      seen.delete(id);
      w.seen = w.seen.filter((x) => x !== id);
      const i = done.lastIndexOf(id);
      if (i >= 0) done.splice(i, 1);
    };
    for (const raw of (Array.isArray(events) ? events : []).slice(0, 200)) {
      const id = raw && typeof raw.id === "string" && raw.id.length <= 40 ? raw.id : "";
      if (!id) continue;
      if (seen.has(id)) {
        done.push(id);
        continue;
      }
      const e = Econ.cleanEvent(raw);
      seen.add(id);
      w.seen.push(id);
      done.push(id);
      dirty = true;
      if (!e) {
        refused += 1;
        continue;
      }
      if (e.k === "earn") {
        if (e.src === "chest" && (!passActive(account) || now - (w.chestAt || 0) < 20 * 3600 * 1000)) {
          refused += 1;
          continue;
        }
        if (e.src === "chest") w.chestAt = now;
        if (e.src === "spin" && !takeSpin(w)) {
          refused += 1;
          continue;
        }
        if (e.src === "ad" && !useAdCredit(w, ["double", "coins"], now)) {
          if (adWaiting(e, now)) unsee(id);
          else refused += 1;
          continue;
        }
        const n = Math.max(0, Math.min(e.n, Math.floor(w.bank.n)));
        w.bank.n -= n;
        w.coins += n;
        credited += n;
        capped += e.n - n;
      } else if (e.k === "key") {
        if (e.src === "spin" && !takeSpin(w)) {
          refused += 1;
          continue;
        }
        if (e.src === "ad" && !useAdCredit(w, "key", now)) {
          if (adWaiting(e, now)) unsee(id);
          else refused += 1;
          continue;
        }
        const n = Math.max(0, Math.min(e.n, Math.floor(w.keyb.n)));
        w.keyb.n -= n;
        w.keys += n;
        if (n < e.n) refused += 1;
      } else if (e.k === "spend") {
        w.coins -= Math.min(w.coins, e.coins);
        w.keys -= Math.min(w.keys, e.keys);
      } else if (e.k === "item") {
        const list = w[PLURAL[e.kind]];
        if (list.includes(e.item)) continue;
        if (e.src === "crate") {
          if (w.crates.n < 1) {
            refused += 1;
            continue;
          }
          w.crates.n -= 1;
        } else if (e.src === "challenge") {
          if (w.chal.includes(e.ch)) {
            refused += 1;
            continue;
          }
          w.chal.push(e.ch);
        }
        list.push(e.item);
      }
    }
    if (w.seen.length > SEEN_MAX) w.seen = w.seen.slice(-SEEN_MAX);
    if (dirty) changed(w);
    if (dirty || imported) audit("sync", account.id, { coins: credited, capped, refused, events: done.length, imported: imported ? { coins: imported.coins || 0, keys: imported.keys || 0 } : undefined, balance: { coins: w.coins, keys: w.keys, dia: w.dia } });
    if (capped > 0) log(`[wallet] ${account.id}: ${capped} coins over the daily limit`);
    return { done, capped, refused, credited, imported };
  }

  // One Daily Spin prize (more spins than a day can give are refused, even
  // from a changed app that hands itself spins).
  function takeSpin(w) {
    if (w.spinb.n < 1) return false;
    w.spinb.n -= 1;
    return true;
  }

  function fail(error) {
    return { ok: false, error };
  }

  // Rewarded ads AdMob confirmed to the server (ADS_SSV). With ADS_SSV=enforce
  // a reward from an ad counts only against one of these, once.
  const adsEnforce = String(env.ADS_SSV || "") === "enforce";
  function adDay(w, now) {
    const day = dayKey(now);
    if (!w.ads || w.ads.day !== day) w.ads = { day, list: [] };
    return w.ads;
  }
  function adCredit(account, placement, tx, now = Date.now()) {
    const w = walletOf(account, now);
    const d = adDay(w, now);
    if (d.list.length >= 30) return false;
    d.list.push({ p: String(placement || "").slice(0, 20), tx: String(tx).slice(0, 100), used: 0 });
    changed(w);
    audit("ad-reward", account.id, { placement: String(placement || "").slice(0, 20) });
    return true;
  }
  function useAdCredit(w, placement, now) {
    if (!adsEnforce) return true;
    const d = adDay(w, now);
    const ok = Array.isArray(placement) ? placement : [placement];
    const c = d.list.find((x) => !x.used && ok.includes(x.p));
    if (!c) return false;
    c.used = now;
    return true;
  }

  function buy(account, kind, id, policy) {
    const w = walletOf(account);
    if (!Econ.KINDS.includes(kind)) return fail("Unknown item.");
    const item = Econ.cleanId(id);
    const cost = Econ.price(kind, item);
    if (cost == null) return fail("That item isn't sold for coins.");
    if (kind !== "weapon" && Sec.itemClass(kind, item, policy) !== "purchasable") return fail("That item isn't for sale.");
    if (owns(account, kind, item)) return { ok: true, already: true };
    if (w.coins < cost) return fail(`You need ${(cost - w.coins).toLocaleString("en-US")} more coins.`);
    w.coins -= cost;
    w[PLURAL[kind]].push(item);
    changed(w);
    audit("buy", account.id, { kind, item, coins: cost, balance: w.coins });
    return { ok: true, spent: cost };
  }

  function upgrade(account, kind, id) {
    const w = walletOf(account);
    const item = Econ.cleanId(id);
    let cost;
    let max;
    let map;
    if (kind === "weapon") {
      if (!Econ.knownWeapon(item)) return fail("Unknown gun.");
      const mayUse = item === Econ.FREE.weapon || w.weapons.includes(item) || (Econ.passWeapon(item) && passActive(account));
      if (!mayUse) return fail("You don't own that gun.");
      map = w.wlv;
      max = Econ.MAX_WEAPON_LEVEL;
      cost = Econ.weaponUpgradeCost(item, map[item] || 0);
    } else if (kind === "rocket") {
      const u = Econ.rocketUpgrade(item);
      if (!u) return fail("Unknown upgrade.");
      map = w.upg;
      max = u.max;
      cost = Econ.rocketUpgradeCost(item, map[item] || 0);
    } else return fail("Unknown upgrade.");
    if ((map[item] || 0) >= max) return fail("Already at the top level.");
    if (w.coins < cost) return fail(`You need ${(cost - w.coins).toLocaleString("en-US")} more coins.`);
    w.coins -= cost;
    map[item] = (map[item] || 0) + 1;
    changed(w);
    audit("upgrade", account.id, { kind, item, level: map[item], coins: cost, balance: w.coins });
    return { ok: true, spent: cost, level: map[item] };
  }

  function buyKeys(account, count) {
    const w = walletOf(account);
    const n = Number(count) === Econ.KEY_BUNDLE.count ? Econ.KEY_BUNDLE.count : Number(count) === 1 ? 1 : 0;
    if (!n) return fail("Unknown key bundle.");
    const cost = n === 1 ? Econ.KEY_PRICE : Econ.KEY_BUNDLE.price;
    if (w.coins < cost) return fail(`You need ${(cost - w.coins).toLocaleString("en-US")} more coins.`);
    w.coins -= cost;
    w.keys += n;
    changed(w);
    audit("keys", account.id, { n, coins: cost, balance: w.coins });
    return { ok: true, spent: cost, keys: w.keys };
  }

  // Diamonds from a Google Play purchase the server has already checked with
  // Google. Each purchase (by its token's hash) is credited once, ever.
  function creditDiamonds(account, tokenHash, amount) {
    const w = walletOf(account);
    const n = Math.max(0, Math.min(1e6, Math.floor(Number(amount) || 0)));
    if (!tokenHash || !n) return fail("Nothing to add.");
    if (w.dtok.includes(tokenHash)) return { ok: true, already: true, dia: w.dia };
    w.dtok.push(tokenHash);
    if (w.dtok.length > 5000) w.dtok = w.dtok.slice(-5000);
    const paid = payOwed(w, "dia", n);
    w.dia += n - paid;
    changed(w);
    audit("credit", account.id, { kind: "dia", n, owedPaid: paid || undefined, tok: tokenHash.slice(0, 16), balance: w.dia });
    log(`[wallet] ${account.id}: +${n} diamonds from a Google Play purchase`);
    return { ok: true, added: n, dia: w.dia };
  }

  // Coins bought in Google Play (a coin pack). Each purchase counts once; it
  // is not limited by the daily allowance for coins earned offline.
  function creditCoins(account, tokenHash, amount) {
    const w = walletOf(account);
    const n = Math.max(0, Math.min(1e7, Math.floor(Number(amount) || 0)));
    if (!tokenHash || !n) return fail("Nothing to add.");
    if (w.dtok.includes(tokenHash)) return { ok: true, already: true, coins: w.coins };
    w.dtok.push(tokenHash);
    if (w.dtok.length > 5000) w.dtok = w.dtok.slice(-5000);
    const paid = payOwed(w, "coins", n);
    w.coins += n - paid;
    changed(w);
    audit("credit", account.id, { kind: "coins", n, owedPaid: paid || undefined, tok: tokenHash.slice(0, 16), balance: w.coins });
    log(`[wallet] ${account.id}: +${n} coins from a Google Play purchase`);
    return { ok: true, added: n, coins: w.coins };
  }

  // What a refund takes back that the wallet didn't have any more (spent
  // already) is owed, and comes out of the next purchase of the same kind.
  function payOwed(w, kind, n) {
    if (!w.owed || !w.owed[kind]) return 0;
    const pay = Math.min(n, w.owed[kind]);
    w.owed[kind] -= pay;
    return pay;
  }

  // Google refunded or charged back a coin or diamond pack: take it back.
  // Never below zero; the rest is owed. Returns what was taken and owed.
  function refund(account, kind, n, tokenHash, reason = "voided") {
    const w = walletOf(account);
    const field = kind === "coins" ? "coins" : "dia";
    const amount = Math.max(0, Math.floor(Number(n) || 0));
    const taken = Math.min(w[field], amount);
    w[field] -= taken;
    const owed = amount - taken;
    if (owed > 0) {
      if (!w.owed || typeof w.owed !== "object") w.owed = {};
      w.owed[field] = (w.owed[field] || 0) + owed;
    }
    changed(w);
    audit("refund", account.id, { kind: field, n: amount, taken, owed, reason, tok: String(tokenHash || "").slice(0, 16), balance: w[field] });
    log(`[wallet] ${account.id}: refund of ${amount} ${field} (${reason}): took ${taken}, owed ${owed}`);
    return { taken, owed };
  }

  // Royale spins: the server takes the diamonds and picks every prize.
  function royale(account, count, rand = () => crypto.randomInt(0, 1e9) / 1e9, now = Date.now(), sid = "") {
    const w = walletOf(account);
    // A retried spin (the reply was lost on a bad connection) carries the same
    // spin id: it gets the same prizes back and is not charged again.
    const spinId = typeof sid === "string" && /^[A-Za-z0-9_-]{8,40}$/.test(sid) ? sid : "";
    if (!Array.isArray(w.royale.recent)) w.royale.recent = [];
    if (spinId) {
      const seen = w.royale.recent.find((x) => x && x.sid === spinId);
      if (seen) return { ok: true, spent: 0, replay: true, results: seen.results, dia: w.dia, ...royaleState(account, now) };
    }
    const free = count === "free";
    const n = free ? 1 : Number(count) === 10 ? 10 : Number(count) === 1 ? 1 : 0;
    if (!n) return fail("Pick 1 or 10 spins.");
    if (free && w.royale.freeDay === dayKey(now)) return fail("Today's free spin is used. Come back tomorrow!");
    const cost = free ? 0 : n === 10 ? Econ.ROYALE.tenCost : Econ.ROYALE.spinCost;
    if (w.dia < cost) return fail(`You need ${(cost - w.dia).toLocaleString("en-US")} more diamonds.`);
    w.dia -= cost;
    if (free) w.royale.freeDay = dayKey(now);
    const draws = n === 10 ? 10 + (Econ.ROYALE.tenBonus || 0) : n;
    const results = [];
    for (let i = 0; i < draws; i += 1) {
      const p = Econ.royalePick({ skins: w.skins, weapons: w.weapons, ships: w.ships, drones: w.drones }, rand, w.royale.p || 0);
      w.royale.spins = (w.royale.spins || 0) + 1;
      w.royale.p = p.grand ? 0 : (w.royale.p || 0) + 1;
      if (p.kind === "skin" || p.kind === "weapon" || p.kind === "ship" || p.kind === "drone") {
        const list = w[PLURAL[p.kind]];
        if (!list.includes(p.item)) list.push(p.item);
      } else if (p.kind === "coins") w.coins += p.n;
      else if (p.kind === "keys") w.keys += p.n;
      else if (p.kind === "diamonds") w.dia += p.n;
      else if (p.kind === "tokens") w.rtok = (w.rtok || 0) + p.n;
      results.push({ id: p.id, kind: p.kind, item: p.item || undefined, n: p.n || undefined, grand: Boolean(p.grand) || undefined, mythic: Boolean(p.mythic) || undefined, cosmic: Boolean(p.cosmic) || undefined });
    }
    if (spinId) {
      w.royale.recent.push({ sid: spinId, results });
      if (w.royale.recent.length > 6) w.royale.recent.splice(0, w.royale.recent.length - 6);
    }
    // reward history: the last 40 spin batches
    if (!Array.isArray(w.royale.hist)) w.royale.hist = [];
    w.royale.hist.push({ at: now, n: draws, free: free || undefined, won: results.map((r) => r.id) });
    if (w.royale.hist.length > 40) w.royale.hist.splice(0, w.royale.hist.length - 40);
    changed(w);
    log(`[wallet] ${account.id}: royale x${n}${free ? " (free)" : ""} for ${cost} diamonds -> ${results.map((r) => r.id).join(",")}`);
    audit("royale", account.id, { n, dia: cost, free: free || undefined, won: results.map((r) => r.id), balance: w.dia });
    return { ok: true, spent: cost, results, dia: w.dia, ...royaleState(account, now) };
  }

  // Token Exchange: Royale Tokens (won on the wheel) buy one exclusive item.
  function royaleExchange(account, kind, id, now = Date.now()) {
    const w = walletOf(account);
    if (!Econ.KINDS.includes(kind) && kind !== "drone") return fail("Unknown item.");
    const item = Econ.cleanId(id);
    const price = Econ.exchangePrice(kind, item);
    if (price == null) return fail("That item isn't in the Token Exchange.");
    const list = w[PLURAL[kind]];
    if (list.includes(item)) return fail("You already have it.");
    if ((w.rtok || 0) < price) return fail(`You need ${(price - (w.rtok || 0)).toLocaleString("en-US")} more Royale Tokens.`);
    w.rtok -= price;
    list.push(item);
    changed(w);
    audit("exchange", account.id, { kind, item, tokens: price, balance: w.rtok });
    log(`[wallet] ${account.id}: traded ${price} Royale Tokens for ${kind}:${item}`);
    return { ok: true, spent: price, ...royaleState(account, now) };
  }

  // Royal Fortune: claim the reward for a spin milestone once it's reached.
  function royaleClaim(account, at, rand = () => crypto.randomInt(0, 1e9) / 1e9, now = Date.now()) {
    const w = walletOf(account);
    const m = Econ.ROYALE.milestones.find((x) => x.at === Number(at));
    if (!m) return fail("Unknown reward.");
    if (!Array.isArray(w.royale.claimed)) w.royale.claimed = [];
    if (w.royale.claimed.includes(m.at)) return fail("Already claimed.");
    if ((w.royale.spins || 0) < m.at) return fail(`Spin ${m.at - (w.royale.spins || 0)} more times first.`);
    let prize;
    if (m.kind === "coins") {
      w.coins += m.n;
      prize = { kind: "coins", n: m.n };
    } else if (m.kind === "diamonds") {
      w.dia += m.n;
      prize = { kind: "diamonds", n: m.n };
    } else if (m.kind === "skin") {
      if (!w.skins.includes(m.item)) w.skins.push(m.item);
      prize = { kind: "skin", item: m.item };
    } else {
      const left = Econ.EVO_GUNS.filter((g) => !w.weapons.includes(g));
      if (left.length) {
        const g = left[Math.min(left.length - 1, Math.floor(rand() * left.length))];
        w.weapons.push(g);
        prize = { kind: "weapon", item: g };
      } else {
        w.dia += Econ.ROYALE.evoRefund;
        prize = { kind: "diamonds", n: Econ.ROYALE.evoRefund };
      }
    }
    w.royale.claimed.push(m.at);
    changed(w);
    log(`[wallet] ${account.id}: royal fortune ${m.at} -> ${prize.item || prize.n} ${prize.kind}`);
    audit("fortune", account.id, { at: m.at, prize });
    return { ok: true, prize, ...royaleState(account, now) };
  }

  // The Royal Flagship (a Royale prize) levels up with diamonds.
  function shipUp(account, id) {
    const w = walletOf(account);
    const ship = Econ.cleanId(id);
    if (!Econ.ROYALE_SHIPS.includes(ship)) return fail("Only Royale ships level up with diamonds.");
    if (!w.ships.includes(ship)) return fail("Win this ship in the Royale first.");
    const lv = w.slv[ship] || 0;
    const cost = Econ.royaleShipCost(lv);
    if (cost == null) return fail("Already at the top level.");
    if (w.dia < cost) return fail(`You need ${(cost - w.dia).toLocaleString("en-US")} more diamonds.`);
    w.dia -= cost;
    w.slv[ship] = lv + 1;
    changed(w);
    log(`[wallet] ${account.id}: ${ship} to level ${lv + 1} for ${cost} diamonds`);
    audit("shipup", account.id, { item: ship, level: lv + 1, dia: cost, balance: w.dia });
    return { ok: true, spent: cost, level: lv + 1, dia: w.dia };
  }

  // A drone pet (a Royale prize) levels up with diamonds (owning it is level 1).
  function droneUp(account, id) {
    const w = walletOf(account);
    const drone = Econ.cleanId(id);
    if (!Econ.ROYALE_DRONES.includes(drone)) return fail("Unknown drone.");
    if (!w.drones.includes(drone)) return fail("Win this drone in the Royale first.");
    const lv = Math.max(1, w.dlv[drone] || 1);
    const cost = Econ.droneCost(lv);
    if (cost == null) return fail("Already at the top level.");
    if (w.dia < cost) return fail(`You need ${(cost - w.dia).toLocaleString("en-US")} more diamonds.`);
    w.dia -= cost;
    w.dlv[drone] = lv + 1;
    changed(w);
    log(`[wallet] ${account.id}: ${drone} to level ${lv + 1} for ${cost} diamonds`);
    audit("droneup", account.id, { item: drone, level: lv + 1, dia: cost, balance: w.dia });
    return { ok: true, spent: cost, level: lv + 1, dia: w.dia };
  }

  // Daily login calendar: one claim per server (UTC) day, the next day of
  // the 7-day calendar each time.
  function loginState(account, now = Date.now()) {
    const w = walletOf(account);
    const L7 = Econ.LOGIN;
    const l = w.login && typeof w.login === "object" ? w.login : { n: 0, last: "" };
    return { ready: l.last !== dayKey(now), next: (Number(l.n) || 0) % L7.length, n: Number(l.n) || 0 };
  }
  function loginClaim(account, now = Date.now()) {
    const w = walletOf(account);
    if (!w.login || typeof w.login !== "object") w.login = { n: 0, last: "" };
    const today = dayKey(now);
    if (w.login.last === today) return fail("Today's reward is already claimed. Come back tomorrow!");
    const day = (Number(w.login.n) || 0) % Econ.LOGIN.length;
    const r = Econ.LOGIN[day];
    w.coins += r.coins || 0;
    w.keys += r.keys || 0;
    w.rtok = (w.rtok || 0) + (r.rtok || 0);
    if (r.dia) w.dia = (Number(w.dia) || 0) + r.dia;
    w.login.n = (Number(w.login.n) || 0) + 1;
    w.login.last = today;
    changed(w);
    log(`[wallet] ${account.id}: login day ${day + 1}`);
    audit("login", account.id, { day: day + 1, coins: r.coins || 0, keys: r.keys || 0, rtok: r.rtok || 0, dia: r.dia || 0 });
    return { ok: true, day, reward: { coins: r.coins || 0, keys: r.keys || 0, rtok: r.rtok || 0, dia: r.dia || 0 }, login: loginState(account, now) };
  }

  // EVO Ship Store: unlock an EVO spacecraft with diamonds, exactly once.
  function buyEvoShip(account, id) {
    const w = walletOf(account);
    const ship = Econ.cleanId(id);
    const cost = Econ.evoShipPrice(ship);
    if (cost == null) return fail("That ship is not in the EVO Store.");
    if (w.skins.includes(ship)) return fail("You already own this ship.");
    if (w.dia < cost) return fail(`You need ${(cost - w.dia).toLocaleString("en-US")} more diamonds.`);
    w.dia -= cost;
    w.skins.push(ship);
    changed(w);
    log(`[wallet] ${account.id}: EVO ship ${ship} for ${cost} diamonds`);
    audit("evoship", account.id, { item: ship, dia: cost, balance: w.dia });
    return { ok: true, spent: cost, dia: w.dia };
  }

  // Evolve an owned EVO ship to its next form with diamonds (forms 2 and 3).
  function evoStage(account, id) {
    const w = walletOf(account);
    const ship = Econ.cleanId(id);
    if (Econ.evoShipPrice(ship) == null) return fail("That ship is not in the EVO Store.");
    if (!w.skins.includes(ship)) return fail("Unlock this ship first.");
    if (!w.evst || typeof w.evst !== "object") w.evst = {};
    const cur = Math.max(1, Math.min(3, Math.floor(Number(w.evst[ship]) || 1)));
    if (cur >= 3) return fail("Already in its Ultimate Form.");
    const cost = Econ.evoStageCost(ship, cur + 1);
    if (cost == null) return fail("Can't evolve this ship.");
    if (w.dia < cost) return fail(`You need ${(cost - w.dia).toLocaleString("en-US")} more diamonds.`);
    w.dia -= cost;
    w.evst[ship] = cur + 1;
    changed(w);
    log(`[wallet] ${account.id}: EVO ship ${ship} evolved to form ${cur + 1} for ${cost} diamonds`);
    audit("evostage", account.id, { item: ship, stage: cur + 1, dia: cost, balance: w.dia });
    return { ok: true, spent: cost, stage: cur + 1, dia: w.dia };
  }

  // Evolve an Evo gun one level with diamonds (the level lives in elv;
  // owning the gun is level 1).
  function evolve(account, id) {
    const w = walletOf(account);
    const gun = Econ.cleanId(id);
    if (!Econ.EVO_GUNS.includes(gun)) return fail("Only Evo guns evolve.");
    if (!w.weapons.includes(gun)) return fail("Win this Evo gun in the Royale first.");
    const lv = Math.max(1, w.elv[gun] || 1);
    const cost = Econ.evoCost(lv);
    if (cost == null) return fail("Already at the max level.");
    if (w.dia < cost) return fail(`You need ${(cost - w.dia).toLocaleString("en-US")} more diamonds.`);
    w.dia -= cost;
    w.elv[gun] = lv + 1;
    changed(w);
    log(`[wallet] ${account.id}: ${gun} evolved to level ${lv + 1} for ${cost} diamonds`);
    audit("evolve", account.id, { item: gun, level: lv + 1, dia: cost, balance: w.dia });
    return { ok: true, spent: cost, level: lv + 1, dia: w.dia };
  }

  function royaleState(account, now = Date.now()) {
    const w = walletOf(account);
    const hist = Array.isArray(w.royale.hist) ? w.royale.hist.slice(-40).map((h) => ({ at: h.at, n: h.n, free: h.free, won: Array.isArray(h.won) ? h.won.slice(0, 11) : [] })) : [];
    return { dia: w.dia, rtok: w.rtok || 0, sinceGrand: w.royale.p || 0, pity: Econ.ROYALE.pity, spins: w.royale.spins || 0, claimed: Array.isArray(w.royale.claimed) ? [...w.royale.claimed] : [], freeReady: w.royale.freeDay !== dayKey(now), hist };
  }

  // Coins from an online match the server ran. Capped per match and per day.
  function creditOnline(account, n, now = Date.now()) {
    const w = walletOf(account, now);
    const day = dayKey(now);
    if (w.online.day !== day) w.online = { day, n: 0 };
    const pay = Math.max(0, Math.min(Math.floor(Number(n) || 0), L.matchCoins, L.onlineDaily - w.online.n));
    if (pay > 0) {
      w.online.n += pay;
      w.coins += pay;
      changed(w);
      audit("match", account.id, { coins: pay, balance: w.coins });
    }
    return pay;
  }

  // Owner tools: look at a wallet, add or take coins, give or remove an item
  // (for support, like restoring a player's purchases).
  function summary(account) {
    const w = walletOf(account);
    return { rev: w.rev, coins: w.coins, keys: w.keys, dia: w.dia, skins: w.skins.slice(), weapons: w.weapons.slice(), ships: w.ships.slice(), imported: Boolean(w.imp), bank: Math.floor(w.bank.n), owed: w.owed && (w.owed.dia || w.owed.coins) ? { ...w.owed } : undefined };
  }

  function adjust(account, { coins, keys, diamonds, item, on, by } = {}) {
    const w = walletOf(account);
    const dc = Math.floor(Number(coins) || 0);
    const dk = Math.floor(Number(keys) || 0);
    const dd = Math.floor(Number(diamonds) || 0);
    if (Math.abs(dc) > 1e8 || Math.abs(dk) > 1e4 || Math.abs(dd) > 1e6) return fail("Too much at once.");
    w.coins = Math.max(0, w.coins + dc);
    w.keys = Math.max(0, w.keys + dk);
    w.dia = Math.max(0, w.dia + dd);
    if (item) {
      const m = /^(skin|weapon|ship):([a-zA-Z0-9_-]{1,32})$/.exec(String(item));
      if (!m || !Econ.walletItem(m[1], m[2])) return fail("Use an item like skin:ember, weapon:plasma or ship:tank.");
      const list = w[PLURAL[m[1]]];
      const i = list.indexOf(m[2]);
      if (on && i < 0) list.push(m[2]);
      if (!on && i >= 0) list.splice(i, 1);
    }
    changed(w);
    audit("owner-adjust", account.id, { by: String(by || ""), coins: dc, keys: dk, dia: dd, item: item || undefined, on: item ? Boolean(on) : undefined });
    return { ok: true, wallet: summary(account) };
  }

  // ---------------------------------------------------------------------------
  // Cyber Infiltration. The server hands out a mission (a random seed for one
  // tier), keeps it, and later replays the player's recorded moves with
  // cyber-core. Only a replay that clears every stage pays, each mission
  // ticket pays once, the first clear of a tier pays its cosmetics, and later
  // clears pay a few coins a limited number of times a day.
  // ---------------------------------------------------------------------------
  const CYBER_TICKET_LIFE = 3 * 3600 * 1000;
  const cyberTimeScale = Math.max(0, Number(env.CYBER_MIN_TIME_SCALE ?? 1));
  function cyberOf(w) {
    if (!w.cyber || typeof w.cyber !== "object") w.cyber = {};
    const c = w.cyber;
    for (const k of ["clr", "fx", "titles", "badges", "runs"]) if (!Array.isArray(c[k])) c[k] = [];
    if (!c.best || typeof c.best !== "object") c.best = {};
    return c;
  }
  function cyberState(account, now = Date.now()) {
    const c = cyberOf(walletOf(account, now));
    const day = dayKey(now);
    return {
      cleared: c.clr.slice(),
      best: { ...c.best },
      fx: c.fx.slice(),
      titles: c.titles.slice(),
      badges: c.badges.slice(),
      title: c.title || "",
      repeatsLeft: c.day === day ? Math.max(0, Cy.REPEATS_PER_DAY - (c.reps || 0)) : Cy.REPEATS_PER_DAY,
      open: Math.min(Cy.TIERS.length, (c.clr.length ? Math.max(...c.clr) : 0) + 1)
    };
  }
  function cyberStart(account, tier, newId, now = Date.now()) {
    const w = walletOf(account, now);
    const c = cyberOf(w);
    const t = Cy.tierOf(tier);
    if (!t) return fail("Unknown protocol.");
    const open = (c.clr.length ? Math.max(...c.clr) : 0) + 1;
    if (t.id > open) return fail("Clear the protocol before this one first.");
    c.runs = c.runs.filter((r) => now - r.at < CYBER_TICKET_LIFE).slice(-2); // at most 3 open missions
    const run = { id: newId(), seed: newId(), tier: t.id, at: now };
    c.runs.push(run);
    changed(w);
    return { ok: true, ticket: run.id, seed: run.seed, tier: t.id, timer: t.timer };
  }
  function cyberFinish(account, ticket, moves, now = Date.now()) {
    const w = walletOf(account, now);
    const c = cyberOf(w);
    const id = typeof ticket === "string" ? ticket.slice(0, 64) : "";
    const i = c.runs.findIndex((r) => r.id === id);
    if (i < 0) return fail("This mission isn't open (already claimed, expired or from another account).");
    const run = c.runs[i];
    c.runs.splice(i, 1); // one claim per ticket, whatever happens next
    changed(w);
    if (now - run.at > CYBER_TICKET_LIFE) return fail("This mission expired.");
    const v = Cy.verify(run.seed, run.tier, moves);
    if (!v.ok) {
      audit("cyber-refused", account.id, { tier: run.tier, why: v.why });
      return fail(`Mission not accepted (${v.why}).`);
    }
    const seconds = (now - run.at) / 1000;
    // the clock is shown on the phone; the server also refuses a timed protocol that
    // took far longer than its limit (20 minutes of pauses allowed, e.g. a phone call)
    const tdef = Cy.tierOf(run.tier);
    if (tdef.timer && seconds > tdef.timer + 1200) {
      audit("cyber-refused", account.id, { tier: run.tier, why: "over time", seconds: Math.round(seconds) });
      return fail("Mission not accepted (the protocol's time limit ran out).");
    }
    if (seconds < Cy.minSeconds(run.tier, v.moves) * cyberTimeScale) {
      audit("cyber-refused", account.id, { tier: run.tier, why: "too fast", seconds });
      return fail("Mission not accepted (finished faster than a human can).");
    }
    const first = !c.clr.includes(run.tier);
    const reward = Cy.REWARDS[run.tier];
    const got = { first, coins: 0, skin: "", fx: "", title: "", badge: "" };
    if (first) {
      c.clr.push(run.tier);
      c.clr.sort((a, b) => a - b);
      w.coins += reward.coins;
      got.coins = reward.coins;
      if (reward.skin && !w.skins.includes(reward.skin)) {
        w.skins.push(reward.skin);
        got.skin = reward.skin;
      }
      if (reward.fx && !c.fx.includes(reward.fx)) c.fx.push((got.fx = reward.fx));
      if (reward.title && !c.titles.includes(reward.title)) c.titles.push((got.title = reward.title));
      if (reward.badge && !c.badges.includes(reward.badge)) c.badges.push((got.badge = reward.badge));
    } else {
      const day = dayKey(now);
      if (c.day !== day) {
        c.day = day;
        c.reps = 0;
      }
      if (c.reps < Cy.REPEATS_PER_DAY) {
        c.reps += 1;
        got.coins = Cy.REPEAT_COINS(run.tier);
        w.coins += got.coins;
      }
    }
    c.best[run.tier] = Math.max(c.best[run.tier] || 0, v.score);
    changed(w);
    log(`[cyber] ${account.id}: cleared protocol ${run.tier}${first ? " (first)" : ""}, score ${v.score}, +${got.coins} coins${got.skin ? `, skin ${got.skin}` : ""}`);
    audit("cyber-clear", account.id, { tier: run.tier, first, score: v.score, coins: got.coins, skin: got.skin || undefined, moves: v.moves, seconds: Math.round(seconds) });
    return { ok: true, score: v.score, reward: got };
  }
  function cyberTitle(account, title) {
    const w = walletOf(account);
    const c = cyberOf(w);
    const t = String(title || "");
    if (t && !c.titles.includes(t)) return fail("You haven't earned that title.");
    c.title = t;
    changed(w);
    return { ok: true };
  }

  return { limits: L, walletOf, token, cyberState, cyberStart, cyberFinish, cyberTitle, owns, owned, sync, buy, upgrade, buyKeys, buyEvoShip, evoStage, creditOnline, creditDiamonds, creditCoins, refund, adCredit, royale, royaleState, royaleClaim, royaleExchange, shipUp, droneUp, loginState, loginClaim, evolve, summary, adjust };
}

module.exports = { createWallets, envLimits, dayKey };
