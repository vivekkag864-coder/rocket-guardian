const assert = require("assert");
const Board = require("./scoreboard-core");

function test(name, fn) {
  try {
    fn();
    console.log(`ok - ${name}`);
  } catch (error) {
    console.error(`not ok - ${name}`);
    throw error;
  }
}

test("sorts by total score descending and assigns ranks", () => {
  const rows = Board.rankEntries([
    { id: "a", name: "A", avatar: "A", totalScore: 100, highestScore: 100, updatedAt: 3 },
    { id: "b", name: "B", avatar: "B", totalScore: 500, highestScore: 500, updatedAt: 2 },
    { id: "c", name: "C", avatar: "C", totalScore: 250, highestScore: 250, updatedAt: 1 }
  ]);
  assert.deepStrictEqual(rows.map((row) => row.id), ["b", "c", "a"]);
  assert.deepStrictEqual(rows.map((row) => row.rank), [1, 2, 3]);
});

test("handles tied total scores with consistent competition ranking", () => {
  const rows = Board.rankEntries([
    { id: "a", name: "A", avatar: "A", totalScore: 300, highestScore: 500, updatedAt: 3 },
    { id: "b", name: "B", avatar: "B", totalScore: 300, highestScore: 200, updatedAt: 2 },
    { id: "c", name: "C", avatar: "C", totalScore: 100, highestScore: 100, updatedAt: 1 }
  ]);
  assert.deepStrictEqual(rows.map((row) => row.rank), [1, 1, 3]);
});

test("paginates leaderboard rows and returns total players", () => {
  const entries = Array.from({ length: 18 }, (_, index) => ({
    id: `p${index}`,
    name: `P${index}`,
    avatar: "P",
    totalScore: 1000 - index,
    highestScore: 1000 - index,
    updatedAt: index
  }));
  const page = Board.getLeaderboardPage(entries, 2, 8, "p10");
  assert.strictEqual(page.page, 2);
  assert.strictEqual(page.totalPages, 3);
  assert.strictEqual(page.totalPlayers, 18);
  assert.strictEqual(page.rows.length, 8);
  assert.strictEqual(page.currentRank, 11);
});

test("applies valid score events to current player immediately", () => {
  const seen = new Set();
  const player = Board.createPlayer("me", "You", "Y");
  const result = Board.applyScoreEvent([], player, {
    source: "enemy:drone",
    amount: 110,
    eventId: "enemy-1",
    runScore: 110,
    timestamp: 100
  }, seen);
  assert.strictEqual(result.ok, true);
  assert.strictEqual(result.entries[0].totalScore, 110);
  assert.strictEqual(result.entries[0].highestScore, 110);
  assert.strictEqual(seen.has("enemy-1"), true);
});

test("mini-boss kills are a valid score source", () => {
  assert.strictEqual(Board.validateScoreEvent({ source: "enemy:elite", amount: 700, eventId: "elite-1" }, new Set()).ok, true);
  assert.strictEqual(Board.validateScoreEvent({ source: "enemy:dragon", amount: 700, eventId: "elite-2" }, new Set()).reason, "invalid_source");
});

test("rejects duplicate score events", () => {
  const seen = new Set(["enemy-1"]);
  const player = Board.createPlayer("me", "You", "Y");
  const result = Board.applyScoreEvent([], player, {
    source: "enemy:drone",
    amount: 110,
    eventId: "enemy-1",
    runScore: 110,
    timestamp: 100
  }, seen);
  assert.strictEqual(result.ok, false);
  assert.strictEqual(result.reason, "duplicate_event");
});

test("rejects invalid score event amounts and sources", () => {
  assert.strictEqual(Board.validateScoreEvent({ source: "shop", amount: 10, eventId: "x" }).ok, false);
  assert.strictEqual(Board.validateScoreEvent({ source: "enemy:boss", amount: 10001, eventId: "x" }).ok, false);
  assert.strictEqual(Board.validateScoreEvent({ source: "enemy:hunter", amount: -1, eventId: "x" }).ok, false);
});

test("accepts treasure ship score events", () => {
  assert.strictEqual(Board.validateScoreEvent({ source: "enemy:treasure", amount: 650, eventId: "treasure-1" }).ok, true);
});

test("normalizes duplicate players to one highest score row", () => {
  const rows = Board.normalizeWorld([
    { id: "me", name: "You", avatar: "Y", totalScore: 50, highestScore: 100 },
    { id: "me", name: "You", avatar: "Y", totalScore: 150, highestScore: 120 }
  ], "me");
  assert.strictEqual(rows.length, 1);
  assert.strictEqual(rows[0].totalScore, 150);
  assert.strictEqual(rows[0].highestScore, 150);
  assert.strictEqual(rows[0].current, true);
});
