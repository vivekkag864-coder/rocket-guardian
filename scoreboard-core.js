(function (root, factory) {
  const api = factory();
  if (typeof module === "object" && module.exports) module.exports = api;
  root.StarDefenderScoreboard = api;
})(typeof globalThis !== "undefined" ? globalThis : this, function () {
  const PAGE_SIZE = 8;
  const MAX_SCORE_EVENT = 10000;

  const SEED_PLAYERS = [
    ["orion", "Orion", "O", 18240, 6200],
    ["luna", "Luna", "L", 17880, 5900],
    ["vega", "Vega", "V", 16640, 5400],
    ["atlas", "Atlas", "A", 15110, 5100],
    ["nova", "Nova", "N", 13890, 4800],
    ["zen", "Zen", "Z", 12450, 4300],
    ["iris", "Iris", "I", 11820, 4100],
    ["cosmo", "Cosmo", "C", 10600, 3900],
    ["ray", "Ray", "R", 9600, 3500],
    ["sol", "Sol", "S", 8900, 3300],
    ["echo", "Echo", "E", 7800, 2900],
    ["kira", "Kira", "K", 6700, 2600]
  ];

  function createPlayer(id, name, avatar) {
    const cleanId = String(id || "").replace(/[^a-zA-Z0-9_-]/g, "").slice(0, 36);
    const safeId = cleanId || `pilot-${Date.now().toString(36)}`;
    const cleanName = String(name || "Pilot").trim().replace(/\s+/g, " ").slice(0, 18);
    const safeName = cleanName || "Pilot";
    const cleanAvatar = String(avatar || safeName[0] || "P").trim().slice(0, 2).toUpperCase();
    return { id: safeId, name: safeName, avatar: cleanAvatar || "P" };
  }

  function createSeedWorld(currentPlayer) {
    const player = createPlayer(currentPlayer?.id, currentPlayer?.name, currentPlayer?.avatar);
    const seeded = SEED_PLAYERS.map(([id, name, avatar, totalScore, highestScore]) => ({
      id,
      name,
      avatar,
      totalScore,
      highestScore,
      updatedAt: 1700000000000 + totalScore
    }));
    seeded.push({ ...player, totalScore: 0, highestScore: 0, updatedAt: Date.now(), current: true });
    return normalizeWorld(seeded, player.id);
  }

  function normalizeWorld(entries, currentPlayerId) {
    const byId = new Map();
    for (const entry of Array.isArray(entries) ? entries : []) {
      const player = createPlayer(entry.id, entry.name, entry.avatar);
      const totalScore = normalizeScore(entry.totalScore);
      const highestScore = Math.max(normalizeScore(entry.highestScore), totalScore);
      const existing = byId.get(player.id);
      const merged = {
        ...player,
        totalScore: Math.max(totalScore, existing?.totalScore || 0),
        highestScore: Math.max(highestScore, existing?.highestScore || 0),
        updatedAt: Number.isFinite(entry.updatedAt) ? entry.updatedAt : Date.now(),
        current: player.id === currentPlayerId || Boolean(entry.current)
      };
      byId.set(player.id, merged);
    }
    return [...byId.values()];
  }

  function normalizeScore(score) {
    return Number.isInteger(score) && score >= 0 && score <= 999999999 ? score : 0;
  }

  function rankEntries(entries) {
    const sorted = [...normalizeWorld(entries)].sort((a, b) =>
      b.totalScore - a.totalScore ||
      b.highestScore - a.highestScore ||
      a.updatedAt - b.updatedAt ||
      a.id.localeCompare(b.id)
    );
    let lastScore = null;
    let lastRank = 0;
    return sorted.map((entry, index) => {
      const rank = entry.totalScore === lastScore ? lastRank : index + 1;
      lastScore = entry.totalScore;
      lastRank = rank;
      return { ...entry, rank };
    });
  }

  function getLeaderboardPage(entries, page, pageSize = PAGE_SIZE, currentPlayerId) {
    const ranked = rankEntries(entries).map((entry) => ({ ...entry, current: entry.id === currentPlayerId || entry.current }));
    const safeSize = Math.max(1, Math.min(25, Number.parseInt(pageSize, 10) || PAGE_SIZE));
    const totalPlayers = ranked.length;
    const totalPages = Math.max(1, Math.ceil(totalPlayers / safeSize));
    const safePage = Math.max(1, Math.min(totalPages, Number.parseInt(page, 10) || 1));
    const start = (safePage - 1) * safeSize;
    const current = ranked.find((entry) => entry.id === currentPlayerId || entry.current) || null;
    return {
      rows: ranked.slice(start, start + safeSize),
      page: safePage,
      pageSize: safeSize,
      totalPages,
      totalPlayers,
      currentRank: current ? current.rank : null,
      current
    };
  }

  function validateScoreEvent(event, seenEventIds) {
    if (!event || typeof event !== "object") return { ok: false, reason: "missing_event" };
    if (!["enemy:drone", "enemy:hunter", "enemy:boss", "enemy:elite", "enemy:treasure", "enemy:charger", "enemy:shielder", "enemy:asteroid", "graze", "surge", "multikill", "dare", "formation"].includes(event.source)) return { ok: false, reason: "invalid_source" };
    if (!Number.isInteger(event.amount) || event.amount <= 0 || event.amount > MAX_SCORE_EVENT) return { ok: false, reason: "invalid_amount" };
    if (!event.eventId || typeof event.eventId !== "string") return { ok: false, reason: "missing_event_id" };
    if (seenEventIds && seenEventIds.has(event.eventId)) return { ok: false, reason: "duplicate_event" };
    return { ok: true };
  }

  function applyScoreEvent(entries, currentPlayer, event, seenEventIds) {
    const validation = validateScoreEvent(event, seenEventIds);
    if (!validation.ok) return { ok: false, reason: validation.reason, entries };
    const player = createPlayer(currentPlayer?.id, currentPlayer?.name, currentPlayer?.avatar);
    const normalized = normalizeWorld(entries, player.id);
    let found = false;
    const updated = normalized.map((entry) => {
      if (entry.id !== player.id) return entry;
      found = true;
      const totalScore = normalizeScore(entry.totalScore) + event.amount;
      return {
        ...entry,
        ...player,
        totalScore,
        highestScore: Math.max(normalizeScore(entry.highestScore), normalizeScore(event.runScore)),
        updatedAt: Number.isFinite(event.timestamp) ? event.timestamp : Date.now(),
        current: true
      };
    });
    if (!found) {
      updated.push({
        ...player,
        totalScore: event.amount,
        highestScore: normalizeScore(event.runScore),
        updatedAt: Number.isFinite(event.timestamp) ? event.timestamp : Date.now(),
        current: true
      });
    }
    if (seenEventIds) seenEventIds.add(event.eventId);
    return { ok: true, entries: updated };
  }

  // ---------------------------------------------------------------------------
  // Live leaderboard (best single-run scores), shared by the game server, the
  // claude.ai shared board and the offline board.
  // ---------------------------------------------------------------------------
  const DAY_MS = 86400000;
  const MAX_RUN_SCORE = 50000000;

  // Offline sparring partners. They are always labelled as AI in the game.
  const AI_RIVALS = [
    ["ai-orion", "Orion", "O", "falcon", 18240, 9],
    ["ai-luna", "Luna", "L", "aurora", 15880, 8],
    ["ai-vega", "Vega", "V", "viper", 12640, 7],
    ["ai-atlas", "Atlas", "A", "phoenix", 9900, 6],
    ["ai-nova", "Nova", "N", "neon", 7600, 5],
    ["ai-zen", "Zen", "Z", "chrome", 5200, 4],
    ["ai-iris", "Iris", "I", "ember", 3400, 3],
    ["ai-cosmo", "Cosmo", "C", "toxic", 1800, 2]
  ];

  function dayKey(now = Date.now()) {
    return new Date(now).toISOString().slice(0, 10);
  }

  function weekKey(now = Date.now()) {
    const d = new Date(now);
    const jan = new Date(Date.UTC(d.getUTCFullYear(), 0, 1));
    const week = Math.ceil((((d - jan) / DAY_MS) + jan.getUTCDay() + 1) / 7);
    return `${d.getUTCFullYear()}-W${String(week).padStart(2, "0")}`;
  }

  function cleanName(value, fallback = "Pilot") {
    const text = String(value == null ? "" : value).replace(/[^\p{L}\p{N} _.-]/gu, "").replace(/\s+/g, " ").trim().slice(0, 16);
    return text || fallback;
  }

  function cleanKey(value, max = 40) {
    return String(value == null ? "" : value).replace(/[^a-zA-Z0-9_-]/g, "").slice(0, max);
  }

  function int(value, max = MAX_RUN_SCORE) {
    const n = Math.floor(Number(value));
    return Number.isFinite(n) && n > 0 ? Math.min(n, max) : 0;
  }

  // A stored leaderboard entry, from untrusted input.
  function sanitizeEntry(raw = {}) {
    const name = cleanName(raw.name);
    return {
      id: cleanKey(raw.id) || "pilot",
      name,
      avatar: cleanName(raw.avatar, name[0] || "P").slice(0, 2).toUpperCase(),
      skin: cleanKey(raw.skin, 24) || "nova",
      pass: Boolean(raw.pass),
      best: int(raw.best),
      bestWave: int(raw.bestWave, 999) || 1,
      bestAt: Number.isFinite(raw.bestAt) ? raw.bestAt : 0,
      runs: int(raw.runs, 1e7),
      total: int(raw.total, 1e12),
      day: typeof raw.day === "string" ? raw.day.slice(0, 10) : "",
      dayBest: int(raw.dayBest),
      dayWave: int(raw.dayWave, 999),
      week: typeof raw.week === "string" ? raw.week.slice(0, 8) : "",
      weekBest: int(raw.weekBest),
      weekWave: int(raw.weekWave, 999),
      updatedAt: Number.isFinite(raw.updatedAt) ? raw.updatedAt : 0
    };
  }

  // Is this run plausible? (score per second of flight is capped generously)
  function plausibleRun(run = {}) {
    const score = int(run.score);
    const seconds = Math.max(0, Number(run.duration) || 0);
    if (!score) return false;
    return score <= seconds * 4000 + 20000;
  }

  // Fold one finished run into a pilot's entry.
  function applyRun(entry, run = {}, profile = {}, now = Date.now()) {
    const base = sanitizeEntry({ ...(entry || {}), id: profile.id || entry?.id });
    const score = int(run.score);
    const wave = int(run.wave, 999) || 1;
    const day = dayKey(now);
    const week = weekKey(now);
    const name = cleanName(profile.name, base.name);
    const next = {
      ...base,
      name,
      avatar: (cleanName(profile.avatar, "") || name[0] || base.avatar).slice(0, 2).toUpperCase(),
      skin: cleanKey(profile.skin, 24) || base.skin,
      pass: profile.pass === undefined ? base.pass : Boolean(profile.pass),
      runs: base.runs + 1,
      total: base.total + score,
      updatedAt: now
    };
    if (score > base.best) {
      next.best = score;
      next.bestWave = wave;
      next.bestAt = now;
    }
    if (base.day !== day) {
      next.day = day;
      next.dayBest = 0;
      next.dayWave = 0;
    }
    if (score > next.dayBest) {
      next.dayBest = score;
      next.dayWave = wave;
    }
    if (base.week !== week) {
      next.week = week;
      next.weekBest = 0;
      next.weekWave = 0;
    }
    if (score > next.weekBest) {
      next.weekBest = score;
      next.weekWave = wave;
    }
    return next;
  }

  function row(entry, score, wave) {
    return { id: entry.id, name: entry.name, avatar: entry.avatar, skin: entry.skin, pass: entry.pass, ai: Boolean(entry.ai), score, wave: wave || 1, at: entry.updatedAt };
  }

  function rankRows(rows) {
    const sorted = rows.filter((r) => r.score > 0).sort((a, b) => b.score - a.score || (a.at || 0) - (b.at || 0) || a.id.localeCompare(b.id));
    let last = null;
    let lastRank = 0;
    return sorted.map((r, i) => {
      const rank = r.score === last ? lastRank : i + 1;
      last = r.score;
      lastRank = rank;
      return { ...r, rank };
    });
  }

  // The three boards from a set of entries. Rows past `limit` are dropped,
  // but `rankOf` still finds a pilot's place in the full list.
  function boardLists(entries, now = Date.now(), limit = 50) {
    const list = Array.isArray(entries) ? entries : [...entries.values()];
    const day = dayKey(now);
    const week = weekKey(now);
    const all = rankRows(list.map((e) => row(e, e.best, e.bestWave)));
    const today = rankRows(list.filter((e) => e.day === day).map((e) => row(e, e.dayBest, e.dayWave)));
    const weekRows = rankRows(list.filter((e) => e.week === week).map((e) => row(e, e.weekBest, e.weekWave)));
    return {
      day,
      week,
      players: all.length,
      todayPlayers: today.length,
      all: all.slice(0, limit),
      today: today.slice(0, limit),
      weekly: weekRows.slice(0, limit),
      _full: { all, today, weekly: weekRows }
    };
  }

  function rankOf(rows, id) {
    const hit = rows.find((r) => r.id === id);
    return hit ? hit.rank : null;
  }

  // Where would `score` place on a ranked list? (1 = top)
  function placeFor(rows, score, selfId) {
    let place = 1;
    for (const r of rows) {
      if (r.id === selfId) continue;
      if (r.score > score) place += 1;
    }
    return place;
  }

  // The next pilot above `score` on a ranked list (for "pass Luna" hints).
  function nextAbove(rows, score, selfId) {
    let target = null;
    for (const r of rows) {
      if (r.id === selfId || r.score <= score) continue;
      if (!target || r.score < target.score) target = r;
    }
    return target;
  }

  // Offline board: AI rivals (scores drift a little each day) plus the pilot.
  function rivalEntries(now = Date.now()) {
    const day = dayKey(now);
    const week = weekKey(now);
    const seed = Number(day.replace(/-/g, ""));
    return AI_RIVALS.map(([id, name, avatar, skin, best, wave], i) => {
      const jitter = ((seed * (i + 7)) % 37) / 100;
      const dayBest = Math.round(best * (0.35 + jitter));
      return { id, name, avatar, skin, pass: false, ai: true, best, bestWave: wave, runs: 40, total: best * 30, day, dayBest, dayWave: Math.max(1, wave - 2), week, weekBest: Math.round(best * (0.7 + jitter / 2)), weekWave: Math.max(1, wave - 1), updatedAt: 1700000000000 + i };
    });
  }

  return {
    DAY_MS,
    MAX_RUN_SCORE,
    AI_RIVALS,
    dayKey,
    weekKey,
    cleanName,
    sanitizeEntry,
    plausibleRun,
    applyRun,
    rankRows,
    boardLists,
    rankOf,
    placeFor,
    nextAbove,
    rivalEntries,
    PAGE_SIZE,
    MAX_SCORE_EVENT,
    createPlayer,
    createSeedWorld,
    normalizeWorld,
    rankEntries,
    getLeaderboardPage,
    validateScoreEvent,
    applyScoreEvent
  };
});
