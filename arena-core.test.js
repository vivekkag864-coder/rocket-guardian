const assert = require("assert");
const Arena = require("./arena-core");

function test(name, fn) {
  try {
    fn();
    console.log(`ok - ${name}`);
  } catch (error) {
    console.error(`not ok - ${name}`);
    throw error;
  }
}

function run(room, seconds, dt = 1 / 30) {
  for (let t = 0; t < seconds; t += dt) Arena.tick(room, dt);
}

test("co-op room starts after the countdown and spawns enemies", () => {
  const room = Arena.createRoom({ code: "TEST1", mode: "coop" });
  assert.ok(Arena.addPlayer(room, "a", { name: "Vivek", weapon: "plasma" }).ok);
  assert.strictEqual(room.hostId, "a");
  assert.ok(Arena.start(room));
  assert.strictEqual(room.status, "countdown");
  run(room, Arena.COUNTDOWN + 0.2);
  assert.strictEqual(room.status, "playing");
  run(room, 4);
  assert.ok(room.enemies.length > 0);
  assert.strictEqual(room.lives, 3);
});

test("shooting enemies scores for the shooter and the team", () => {
  const room = Arena.createRoom({ code: "TEST2", mode: "coop" });
  Arena.addPlayer(room, "a", {});
  Arena.start(room);
  run(room, Arena.COUNTDOWN + 0.1);
  room.enemies.push({ id: 999, kind: "drone", x: 300, y: room.players[0].y, r: 17, hp: 10, maxHp: 10, t: 0, slow: 0, shot: 9, phase: 0 });
  Arena.setInput(room, "a", { dx: 0, dy: 0, f: 1 });
  run(room, 1);
  assert.ok(room.players[0].score >= 110);
  assert.strictEqual(room.score, room.players[0].score);
});

test("pvp needs two pilots; with three it ends on the clock", () => {
  const room = Arena.createRoom({ code: "TEST3", mode: "pvp", pvpTime: 3 });
  Arena.addPlayer(room, "a", {});
  assert.strictEqual(Arena.start(room), false);
  Arena.addPlayer(room, "b", {});
  Arena.addPlayer(room, "c", {});
  assert.ok(Arena.start(room));
  assert.strictEqual(room.rounds, null);
  run(room, Arena.COUNTDOWN + 3.3);
  assert.strictEqual(room.status, "ended");
  assert.strictEqual(room.results.mode, "pvp");
  assert.strictEqual(room.results.players.length, 3);
});

test("rivals start on opposite sides, face each other and keep to their half", () => {
  const room = Arena.createRoom({ code: "TESTS", mode: "pvp" });
  Arena.addPlayer(room, "a", {});
  Arena.addPlayer(room, "b", {});
  Arena.start(room);
  run(room, Arena.COUNTDOWN + 0.2);
  const [a, b] = room.players;
  assert.ok(a.x < Arena.W / 2 && b.x > Arena.W / 2);
  Arena.setInput(room, "a", { dx: 1, f: 1 });
  Arena.setInput(room, "b", { dx: -1, f: 1 });
  run(room, 3);
  assert.ok(a.x <= Arena.W / 2 - 50 + 0.01 && b.x >= Arena.W / 2 + 50 - 0.01);
  assert.ok(room.bullets.filter((x) => x.owner === "a").every((x) => x.vx > 0));
  assert.ok(room.bullets.filter((x) => x.owner === "b").every((x) => x.vx < 0));
});

test("a 1v1 is best of 5 rounds: first to 3 round wins", () => {
  const room = Arena.createRoom({ code: "TESTR", mode: "pvp" });
  Arena.addPlayer(room, "a", { weapon: "rail" });
  Arena.addPlayer(room, "b", {});
  Arena.start(room);
  assert.strictEqual(room.rounds.bestOf, 5);
  const shootDown = () => {
    run(room, room.countdown + 2.6);
    const [a, b] = room.players;
    b.y = a.y;
    b.inv = 0;
    b.health = 5;
    room.enemies = [];
    room.spawnTimer = 99;
    Arena.setInput(room, "a", { f: 1 });
    run(room, 0.8);
    Arena.setInput(room, "a", {});
  };
  shootDown();
  assert.strictEqual(room.players[0].wins, 1);
  assert.strictEqual(room.status, "countdown");
  assert.strictEqual(room.rounds.round, 2);
  assert.strictEqual(room.players[1].alive, true);
  assert.strictEqual(room.players[1].health, room.players[1].maxHealth);
  shootDown();
  shootDown();
  assert.strictEqual(room.status, "ended");
  assert.strictEqual(room.results.reason, "rounds");
  assert.strictEqual(room.results.winner, "a");
  assert.strictEqual(room.results.rounds.played, 3);
  assert.deepStrictEqual(room.results.players.map((p) => p.wins), [3, 0]);
});

test("a round that runs out of time goes to the pilot with more hull", () => {
  const room = Arena.createRoom({ code: "TESTT", mode: "pvp", roundTime: 2 });
  Arena.addPlayer(room, "a", {});
  Arena.addPlayer(room, "b", {});
  Arena.start(room);
  run(room, room.countdown + 0.1);
  room.spawnTimer = 99;
  room.players[0].health = 40;
  run(room, 2.1);
  assert.strictEqual(room.players[1].wins, 1);
  assert.strictEqual(room.rounds.last.reason, "time");
});

test("pvp shots damage rivals and count kills", () => {
  const room = Arena.createRoom({ code: "TEST4", mode: "pvp" });
  Arena.addPlayer(room, "a", { weapon: "rail" });
  Arena.addPlayer(room, "b", {});
  Arena.start(room);
  run(room, Arena.COUNTDOWN + 2.6);
  const [a, b] = room.players;
  b.x = a.x + 120;
  b.y = a.y;
  b.inv = 0;
  b.health = 10;
  room.enemies = [];
  room.spawnTimer = 99;
  Arena.setInput(room, "a", { f: 1 });
  run(room, 0.5);
  assert.strictEqual(a.kills, 1);
  assert.strictEqual(a.wins, 1);
});

test("rooms hold four pilots and hand over the host", () => {
  const room = Arena.createRoom({ code: "TEST5", mode: "coop" });
  for (const id of ["a", "b", "c", "d"]) assert.ok(Arena.addPlayer(room, id, {}).ok);
  assert.strictEqual(Arena.addPlayer(room, "e", {}).ok, false);
  Arena.removePlayer(room, "a");
  assert.strictEqual(room.hostId, "b");
});

test("public rooms count down and start by themselves", () => {
  const room = Arena.createRoom({ code: "TEST6", mode: "coop", isPublic: true });
  Arena.addPlayer(room, "a", {});
  run(room, 2);
  assert.strictEqual(room.status, "lobby");
  Arena.addPlayer(room, "b", {});
  run(room, Arena.AUTO_START + 0.5);
  assert.notStrictEqual(room.status, "lobby");
});

test("snapshots round-trip and respect a size cap", () => {
  const room = Arena.createRoom({ code: "TEST7", mode: "coop" });
  Arena.addPlayer(room, "a", { weapon: "gatling" });
  Arena.addPlayer(room, "b", { weapon: "gatling" });
  Arena.start(room);
  run(room, Arena.COUNTDOWN + 0.1);
  for (const id of ["a", "b"]) Arena.setInput(room, id, { f: 1 });
  run(room, 6);
  const snap = Arena.decodeSnapshot(JSON.parse(JSON.stringify(Arena.encodeSnapshot(room))));
  assert.strictEqual(snap.players.length, 2);
  assert.ok(snap.bullets.length > 0);
  run(room, 0.2);
  const small = Arena.encodeSnapshot(room, 1500);
  assert.ok(JSON.stringify(small).length <= 1500);
});

test("names are cleaned", () => {
  assert.strictEqual(Arena.cleanProfile({ name: "<b>Vivek</b>!!" }).name, "bVivekb");
  assert.strictEqual(Arena.cleanProfile({ name: "" }).name, "Pilot");
  assert.strictEqual(Arena.cleanProfile({ weapon: "nope" }).weapon, "laser");
});

test("a finished 1v1 duel starts again only when both pilots ask for a rematch", () => {
  const room = Arena.createRoom({ code: "TESTR", mode: "pvp", duel: true, max: 2, roundTime: 2 });
  Arena.addPlayer(room, "a", {});
  Arena.addPlayer(room, "b", {});
  assert.ok(Arena.start(room));
  run(room, room.countdown + 0.1);
  room.spawnTimer = 99;
  Arena.removePlayer(room, "b");
  assert.strictEqual(room.status, "ended");
  Arena.addPlayer(room, "b", {});
  // one pilot asks: nothing happens yet
  Arena.setReady(room, "a", true);
  run(room, 1);
  assert.strictEqual(room.status, "ended");
  assert.strictEqual(Arena.roomInfo(room).players.find((p) => p.id === "a").ready, true);
  // asking and taking it back
  Arena.setReady(room, "a", false);
  Arena.setReady(room, "b", true);
  run(room, 1);
  assert.strictEqual(room.status, "ended");
  // both ask: a fresh best of 5 with the same pair
  Arena.setReady(room, "a", true);
  run(room, 0.1);
  assert.strictEqual(room.status, "countdown");
  assert.strictEqual(room.rounds.round, 1);
  assert.deepStrictEqual(room.players.map((p) => p.wins), [0, 0]);
  assert.strictEqual(room.results, null);
});

test("an ended room that is not a duel never restarts from ready flags", () => {
  const room = Arena.createRoom({ code: "TESTN", mode: "pvp" });
  Arena.addPlayer(room, "a", {});
  Arena.addPlayer(room, "b", {});
  Arena.start(room);
  run(room, room.countdown + 0.1);
  Arena.removePlayer(room, "b");
  Arena.addPlayer(room, "b", {});
  Arena.setReady(room, "a", true);
  Arena.setReady(room, "b", true);
  run(room, 1);
  assert.strictEqual(room.status, "ended");
});
