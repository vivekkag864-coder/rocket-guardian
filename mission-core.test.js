const assert = require("assert");
const Mission = require("./mission-core");

function test(name, fn) {
  try {
    fn();
    console.log(`ok - ${name}`);
  } catch (error) {
    console.error(`not ok - ${name}`);
    throw error;
  }
}

const DAY1 = Date.UTC(2026, 7, 22, 10);
const BIG = { distance: 1e7, kills: 1e5, bossKills: 50, grazes: 1e4, surges: 50, dashes: 1e4, wave: 99, combo: 99, score: 1e8, objectsCollected: 1e4, asteroidsDodged: 1e4, sector: 4, altitude: 1e8, fuelLeft: 99, discoveries: 3, collisions: 0, destinationMars: 1, spared: 99, noMercy: 99, terrified: 999, untouchable: 999, clutchRewind: 999, flawlessBoss: 9, lastStand: 9, speedKill: 9, multiKill: 99, perfectDodges: 99, storyClears: 9 };

test("generates one easy, medium, and hard daily mission", () => {
  const state = Mission.ensureState({}, DAY1);
  assert.deepStrictEqual(state.daily.missions.map((m) => m.difficulty), ["Easy", "Medium", "Hard"]);
  assert.strictEqual(state.daily.missions.length, 3);
  assert.strictEqual(new Set(state.daily.missions.map((m) => m.type)).size, 3);
});

test("rotates daily missions by date", () => {
  const first = Mission.ensureState({}, DAY1);
  const second = Mission.ensureState(first, DAY1 + 86400000);
  assert.notStrictEqual(first.daily.key, second.daily.key);
  const days = new Set();
  for (let i = 0; i < 6; i += 1) days.add(Mission.ensureState({}, DAY1 + i * 86400000).daily.missions.map((m) => m.type).join());
  assert.ok(days.size >= 4, "mission mix should change from day to day");
});

test("one-flight missions complete from gameplay stats", () => {
  let state = Mission.ensureState({}, DAY1);
  state = Mission.updateAll(state, BIG, false);
  for (const m of state.daily.missions) {
    if (!m.cumulative && !m.endOnly && m.objective !== "flights") assert.strictEqual(m.completed, true, m.type);
  }
});

test("cumulative missions add up across flights", () => {
  let state = Mission.ensureState({}, DAY1);
  state.daily.missions[0] = { ...state.daily.missions[0], type: "killsTotal", objective: "kills", cumulative: true, base: 0, current: 0, required: 100, completed: false };
  state = Mission.updateAll(state, { kills: 40 }, false);
  assert.strictEqual(state.daily.missions[0].current, 40);
  state = Mission.updateAll(state, { kills: 60 }, true);
  assert.strictEqual(state.daily.missions[0].completed, false);
  assert.strictEqual(state.daily.missions[0].base, 60);
  state = Mission.updateAll(state, { kills: 30 }, false);
  state = Mission.updateAll(state, { kills: 45 }, true);
  assert.strictEqual(state.daily.missions[0].current, 105);
  assert.strictEqual(state.daily.missions[0].completed, true);
});

test("fuel objective only completes at end of flight", () => {
  let state = Mission.ensureState({}, DAY1);
  state.active = [{ id: "fuel-test", name: "Fuel", description: "Fuel", type: "fuel", difficulty: "Easy", objective: "fuelLeft", current: 0, required: 25, reward: { coins: 1, xp: 1 }, completed: false, claimed: false }];
  state = Mission.updateAll(state, { fuelLeft: 80 }, false);
  assert.strictEqual(state.active[0].completed, false);
  state = Mission.updateAll(state, { fuelLeft: 80 }, true);
  assert.strictEqual(state.active[0].completed, true);
});

test("claims completed mission once only", () => {
  let state = Mission.ensureState({}, DAY1);
  state = Mission.updateAll(state, BIG, true);
  const id = state.daily.missions.find((m) => m.completed).id;
  const first = Mission.claim(state, id, DAY1);
  assert.strictEqual(first.ok, true);
  const second = Mission.claim(first.state, id, DAY1);
  assert.strictEqual(second.ok, false);
  assert.strictEqual(second.reason, "already_claimed");
});

test("claiming every daily builds a streak with a bonus", () => {
  let state = Mission.ensureState({}, DAY1);
  state = Mission.updateAll(state, BIG, true);
  state = Mission.updateAll(state, BIG, true);
  state = Mission.updateAll(state, BIG, true);
  let last = null;
  for (const m of state.daily.missions) {
    if (!m.completed) state.daily.missions = state.daily.missions.map((x) => x.id === m.id ? { ...x, completed: true } : x);
  }
  for (const m of state.daily.missions) {
    last = Mission.claim(state, m.id, DAY1);
    state = last.state;
  }
  assert.strictEqual(last.dailyBonus, true);
  assert.strictEqual(state.streak, 1);
  assert.strictEqual(last.streakDay, 1);
  assert.ok(last.streakReward.coins > 0);
  // Two days later without claiming, the streak is gone.
  const later = Mission.ensureState(state, DAY1 + 2 * 86400000 + 3600000);
  assert.strictEqual(later.streak, 0);
});

test("claiming a contract opens the next tier", () => {
  let state = Mission.ensureState({}, DAY1);
  state = Mission.updateAll(state, BIG, true);
  const c = state.active[0];
  assert.strictEqual(c.completed, true);
  const res = Mission.claim(state, c.id, DAY1);
  assert.strictEqual(res.ok, true);
  const next = res.state.active[0];
  assert.notStrictEqual(next.id, c.id);
  assert.strictEqual(next.tier, 2);
  assert.strictEqual(next.claimed, false);
});

test("one daily reroll per day", () => {
  const state = Mission.ensureState({}, DAY1);
  const id = state.daily.missions[1].id;
  const first = Mission.reroll(state, id, DAY1);
  assert.strictEqual(first.ok, true);
  assert.notStrictEqual(first.state.daily.missions[1].type, state.daily.missions[1].type);
  assert.strictEqual(first.state.daily.missions[1].difficulty, "Medium");
  const second = Mission.reroll(first.state, first.state.daily.missions[0].id, DAY1);
  assert.strictEqual(second.ok, false);
});

test("weekly mission requires all objectives", () => {
  let state = Mission.ensureState({}, DAY1);
  state = Mission.updateAll(state, BIG, true);
  assert.strictEqual(state.weekly.mission.completed, true);
  const fresh = Mission.ensureState({}, DAY1);
  const partial = Mission.updateAll(fresh, { distance: 10 }, true);
  assert.strictEqual(partial.weekly.mission.completed, false);
});

test("the mission board has 1,000 missions in 50 chapters", () => {
  assert.strictEqual(Mission.CAMPAIGN_SIZE, 1000);
  assert.strictEqual(Mission.CHAPTERS, 50);
  const ids = new Set();
  for (let i = 0; i < 1000; i += 1) {
    const m = Mission.campaignMission(i);
    ids.add(m.id);
    assert.ok(m.required > 0 && m.reward.coins > 0, `mission ${i}`);
    assert.ok(m.description && !m.description.includes("{"), `mission ${i} text`);
  }
  assert.strictEqual(ids.size, 1000);
  assert.ok(Mission.campaignMission(999).required >= Mission.campaignMission(0).required);
});

test("board missions progress, claim once and unlock the next chapter", () => {
  let camp = Mission.ensureCampaign({});
  assert.strictEqual(Mission.campaignActive(camp).length, 20);
  const up = Mission.updateCampaign(camp, BIG, true);
  camp = up.camp;
  assert.ok(up.done.length >= 16);
  let unlocked = null;
  for (const i of Mission.campaignClaimable(camp)) {
    const res = Mission.claimCampaign(camp, i);
    assert.strictEqual(res.ok, true);
    camp = res.camp;
    if (res.unlockedChapter) unlocked = res.unlockedChapter;
  }
  assert.strictEqual(unlocked, 1);
  assert.strictEqual(camp.unlocked, 1);
  assert.strictEqual(Mission.claimCampaign(camp, 0).reason, "already_claimed");
  assert.strictEqual(Mission.claimCampaign(camp, 45).reason, "locked");
  const saved = Mission.ensureCampaign(JSON.parse(JSON.stringify(camp)));
  assert.strictEqual(saved.total, camp.total);
});

test("a fully claimed chapter opens its chest once", () => {
  let camp = Mission.ensureCampaign({});
  for (let i = 0; i < 20; i += 1) camp.progress[i] = Mission.campaignMission(i).required;
  for (let i = 0; i < 20; i += 1) camp = Mission.claimCampaign(camp, i).camp;
  const first = Mission.claimChapterChest(camp, 0);
  assert.strictEqual(first.ok, true);
  assert.strictEqual(Mission.claimChapterChest(first.camp, 0).reason, "already_claimed");
});

test("a save without mission data loads instead of throwing (which would wipe the save)", () => {
  const state = Mission.ensureState(null);
  assert.ok(state && state.daily && Array.isArray(state.daily.missions));
  const Prog = require("./progression-core.js");
  const prog = Prog.ensureProgression(null);
  assert.ok(prog && prog.upgrades && typeof prog.xp === "number");
});

test("every mission type and weekly operation can be completed and reads cleanly", () => {
  for (const [type, t] of Object.entries(Mission.TYPES || {})) {
    for (const level of ["Easy", "Medium", "Hard", "Extreme", "Legendary"]) {
      assert.ok(t.req[["Easy", "Medium", "Hard", "Extreme", "Legendary"].indexOf(level)] > 0, `${type} ${level}`);
    }
  }
  // the new skill missions appear in the daily rotation over a few weeks
  const seen = new Set();
  for (let d = 0; d < 60; d += 1) for (const m of Mission.ensureState({}, DAY1 + d * 86400000).daily.missions) {
    seen.add(m.type);
    assert.ok(!m.description.includes("{"), `${m.type} text`);
    const done = Mission.updateAll({ ...Mission.ensureState({}, DAY1 + d * 86400000) }, BIG, true);
    for (const x of done.daily.missions) if (x.type !== "flights") assert.ok(x.completed, `${x.type} completes`);
  }
  for (const t of ["spare", "terrify", "untouchable", "clutch", "matrix"]) assert.ok(seen.has(t), `${t} shows up in dailies`);
  for (let w = 0; w < 40; w += 1) {
    const s = Mission.updateAll(Mission.ensureState({}, DAY1 + w * 7 * 86400000), BIG, true);
    assert.ok(s.weekly.mission.completed, `${s.weekly.mission.name} completes`);
  }
});
