// Star Armory: 100 extra guns for Star Pass members, built from 10 new kinds of
// ammo and 10 firing patterns. Pure data, no DOM. The game reads the full
// stats; the online arena (arena-core.js, on the server and in browser-hosted
// rooms) reads simple stand-ins from standIn(), so every gun also works online.
(function (root, factory) {
  const api = factory();
  if (typeof module === "object" && module.exports) module.exports = api;
  root.StarArmory = api;
})(typeof globalThis !== "undefined" ? globalThis : this, function () {
  "use strict";

  // Each ammo sets the base stats of its guns (for the Pistol pattern) and what
  // the rounds do. `online` is how the simple online projectile copies it.
  const AMMO = [
    {
      id: "cluster", name: "Cluster Bomblets", short: "Cluster", colors: ["#ffb347", "#ffc86b", "#ff9a3c"],
      damage: 30, rate: 0.42, speed: 560, size: 7, range: 1, sound: "dash",
      desc: "Shells burst into four bomblets as they reach an enemy (or the end of their flight), and every bomblet blasts a small area.",
      traits: ["Splits into bomblets", "Area damage"], online: { splash: 50 }
    },
    {
      id: "acid", name: "Corrosive Acid", short: "Acid", colors: ["#a6ff3d", "#c8ff5c", "#7dff6a"],
      damage: 20, rate: 0.24, speed: 600, size: 6, range: 1, sound: "laser",
      desc: "Acid keeps eating the target after it lands, and corroded enemies take 25% more damage from everything.",
      traits: ["Poison over time", "Corrodes: +25% damage taken"], online: { freeze: 0.8 }
    },
    {
      id: "mine", name: "Proximity Mines", short: "Mine", colors: ["#ff4d6d", "#ff6b81", "#ff3d5a"],
      damage: 56, rate: 0.72, speed: 430, size: 8, range: 1, sound: "disc",
      desc: "Mines glide out, park in space and arm. Any enemy that comes close sets off a big blast.",
      traits: ["Parks and waits", "Big blast"], online: { splash: 70, speed: 0.62, range: 1.25 }
    },
    {
      id: "ricochet", name: "Ricochet Rounds", short: "Ricochet", colors: ["#d6ecff", "#bfe1ff", "#e8f3ff"],
      damage: 23, rate: 0.24, speed: 820, size: 4.5, range: 1.1, sound: "laser",
      desc: "Hard slugs bounce off each target toward the next closest enemy, two more times.",
      traits: ["Bounces to 2 more enemies"], online: { pierce: 2 }
    },
    {
      id: "pulse", name: "Shock Pulse", short: "Pulse", colors: ["#5cf2d6", "#7dfbe4", "#3ddcc8"],
      damage: 26, rate: 0.34, speed: 520, size: 9, range: 0.85, sound: "arc",
      desc: "A widening shock wave that passes through every enemy in its path and knocks them back.",
      traits: ["Passes through all", "Knockback"], online: { pierce: 6, size: 1.35 }
    },
    {
      id: "sticky", name: "Sticky Charges", short: "Sticky", colors: ["#ff8a3d", "#ffa05c", "#ff7a2e"],
      damage: 30, rate: 0.46, speed: 600, size: 6, range: 1, sound: "disc",
      desc: "Charges stick to whatever they hit and blow up a moment later, hurting everything close by.",
      traits: ["Sticks, then explodes", "Area damage"], online: { splash: 48 }
    },
    {
      id: "fork", name: "Fork Bolts", short: "Fork", colors: ["#d58bff", "#e3a8ff", "#c070ff"],
      damage: 24, rate: 0.27, speed: 700, size: 4.5, range: 1, sound: "laser",
      desc: "Bolts fork into two (and single-lane bolts fork again), so one shot fills the lane ahead.",
      traits: ["Forks in flight"], online: { pierce: 1 }
    },
    {
      id: "needle", name: "Mark Needles", short: "Needle", colors: ["#ff5ca8", "#ff7dbb", "#ff3d94"],
      damage: 8, rate: 0.09, speed: 1000, size: 2.5, range: 1.15, sound: "laser",
      desc: "Very fast needles mark their target. Every fifth needle in the same enemy sets off a critical burst.",
      traits: ["Marks targets", "5th hit bursts"], online: {}
    },
    {
      id: "bubble", name: "Trap Bubbles", short: "Bubble", colors: ["#8fd8ff", "#a8e4ff", "#7ac8ff"],
      damage: 26, rate: 0.45, speed: 360, size: 11, range: 1.3, sound: "seeker",
      desc: "Slow bubbles trap small enemies so they can't move or shoot, then pop. Bosses are slowed instead.",
      traits: ["Traps small enemies", "Slows bosses"], online: { freeze: 1.4 }
    },
    {
      id: "emp", name: "EMP Rounds", short: "EMP", colors: ["#f2ff5c", "#e6ff7a", "#fff23d"],
      damage: 28, rate: 0.34, speed: 640, size: 6, range: 1, sound: "arc",
      desc: "Each hit lets out an EMP pulse that wipes nearby enemy bullets, breaks shields and jams guns.",
      traits: ["Clears enemy bullets", "Breaks shields", "Jams guns"], online: { splash: 40 }
    }
  ];

  // Firing patterns. The numbers multiply the ammo's base stats; total damage
  // stays close to the Pistol so no pattern is simply better than another.
  const PATTERNS = [
    { id: "pistol", label: "Pistol", shots: 1, dmg: 1, rate: 1, speed: 1, size: 1, range: 1, desc: "One steady shot.", trait: "" },
    { id: "twin", label: "Twin", shots: 2, dmg: 0.58, rate: 1, speed: 1, size: 0.9, range: 1, layout: "parallel", desc: "Two shots side by side.", trait: "Twin barrels" },
    { id: "fan", label: "Fan", shots: 3, dmg: 0.5, rate: 1.05, speed: 1, size: 0.9, range: 1, spread: 0.16, desc: "A three-shot fan.", trait: "3-shot fan" },
    { id: "storm", label: "Storm", shots: 5, dmg: 0.34, rate: 1.2, speed: 1, size: 0.8, range: 0.8, spread: 0.2, desc: "A wide five-shot spray for close range.", trait: "5-shot spray" },
    { id: "rapid", label: "Rapid", shots: 1, dmg: 0.5, rate: 0.5, speed: 1.1, size: 0.8, range: 1, desc: "Fires twice as fast, with lighter rounds.", trait: "Rapid fire" },
    { id: "heavy", label: "Heavy", shots: 1, dmg: 2.2, rate: 2, speed: 0.75, size: 1.55, range: 1, desc: "One huge, slow round that hits very hard.", trait: "Heavy rounds" },
    { id: "burst", label: "Burst", shots: 3, dmg: 0.42, rate: 1.15, speed: 1, size: 0.85, range: 1, layout: "burst", desc: "A tight three-round volley.", trait: "3-round volley" },
    { id: "cross", label: "Cross", shots: 3, dmg: 0.46, rate: 1.05, speed: 1, size: 0.9, range: 1, spread: 0.5, layout: "cross", desc: "Shoots straight ahead and diagonally up and down.", trait: "Covers 3 angles" },
    { id: "sniper", label: "Sniper", shots: 1, dmg: 2, rate: 1.7, speed: 1.7, size: 0.9, range: 1.45, pierce: 1, desc: "A long-range shot that flies fast and pierces one extra enemy.", trait: "Long range" },
    { id: "gatling", label: "Gatling", shots: 1, dmg: 0.38, rate: 0.6, speed: 1.05, size: 0.8, range: 1, layout: "barrels", spin: 0.5, desc: "Twin barrels that spin up the longer you fire.", trait: "Spins up" }
  ];

  // [name, short HUD name] for each ammo, in PATTERNS order.
  const NAMES = {
    cluster: [["Cluster Pistol", "Cluster"], ["Twin Hailstorm", "Hailstorm"], ["Scatter Mortar", "Mortar"], ["Carpet Bomber", "Carpet"], ["Popcorn Repeater", "Popcorn"], ["Mother Shell", "Mother"], ["Triple Clutch", "Clutch"], ["Crossfire Mortar", "Crossfire"], ["Long Fuse Rifle", "Long Fuse"], ["Firecracker Gatling", "Firecracker"]],
    acid: [["Acid Spitter", "Spitter"], ["Twin Venom", "Venom"], ["Toxic Fan", "Toxic Fan"], ["Acid Rain", "Acid Rain"], ["Bile Repeater", "Bile"], ["Corroder", "Corroder"], ["Venom Burst", "V-Burst"], ["Viper Cross", "Viper"], ["Etcher Rifle", "Etcher"], ["Sludge Gatling", "Sludge"]],
    mine: [["Mine Layer", "Mines"], ["Twin Minelayer", "Twin Mines"], ["Minefield Fan", "Minefield"], ["Mine Storm", "Mine Storm"], ["Mine Sprinkler", "Sprinkler"], ["Doom Mine", "Doom Mine"], ["Mine Volley", "M-Volley"], ["Tripwire Cross", "Tripwire"], ["Deep Mine Rifle", "Deep Mine"], ["Mine Gatling", "M-Gatling"]],
    ricochet: [["Ricochet Pistol", "Ricochet"], ["Twin Bouncer", "Bouncer"], ["Pinball Fan", "Pinball"], ["Bounce Storm", "B-Storm"], ["Rattler", "Rattler"], ["Wrecking Ball", "Wrecker"], ["Trick Shot Burst", "Trick Shot"], ["Ricochet Cross", "R-Cross"], ["Bankshot Rifle", "Bankshot"], ["Pinball Gatling", "P-Gatling"]],
    pulse: [["Pulse Pistol", "Pulse"], ["Twin Pulser", "Pulser"], ["Shock Fan", "Shock Fan"], ["Thunderclap", "Clap"], ["Ripple Repeater", "Ripple"], ["Sonic Boom", "Sonic"], ["Echo Burst", "Echo"], ["Pulse Cross", "P-Cross"], ["Resonance Rifle", "Resonance"], ["Shockwave Gatling", "S-Gatling"]],
    sticky: [["Sticky Pistol", "Sticky"], ["Twin Limpets", "Limpets"], ["Glue Fan", "Glue Fan"], ["Sticky Storm", "St-Storm"], ["Tick Repeater", "Tick"], ["Big Bertha Charge", "Bertha"], ["Limpet Burst", "L-Burst"], ["Sticky Cross", "St-Cross"], ["Timebomb Rifle", "Timebomb"], ["Sticky Gatling", "St-Gatling"]],
    fork: [["Fork Pistol", "Fork"], ["Twin Forks", "Twin Fork"], ["Branch Fan", "Branch"], ["Fractal Storm", "Fractal"], ["Splinter Repeater", "Splinter"], ["Great Fork", "Great Fork"], ["Fork Burst", "F-Burst"], ["Trident Cross", "Trident"], ["Fractal Rifle", "F-Rifle"], ["Fork Gatling", "F-Gatling"]],
    needle: [["Needler", "Needler"], ["Twin Stingers", "Stingers"], ["Quill Fan", "Quill"], ["Porcupine", "Porcupine"], ["Hornet Repeater", "Hornet"], ["Harpoon", "Harpoon"], ["Sting Burst", "Sting"], ["Needle Cross", "N-Cross"], ["Marksman Needle", "Marksman"], ["Needle Gatling", "N-Gatling"]],
    bubble: [["Bubble Blaster", "Bubbles"], ["Twin Bubbles", "Twin Bub"], ["Foam Fan", "Foam"], ["Bubble Storm", "Bub Storm"], ["Fizz Repeater", "Fizz"], ["Giant Bubble", "Giant Bub"], ["Bubble Burst", "Bub Burst"], ["Bubble Cross", "Bub Cross"], ["Bubble Sniper", "Bub Snipe"], ["Bubble Gatling", "Bub Gat"]],
    emp: [["EMP Pistol", "EMP"], ["Twin Jammers", "Jammers"], ["Static Fan", "Static"], ["Blackout Storm", "Blackout"], ["Spark Repeater", "Spark"], ["Overload Cannon", "Overload"], ["Surge Burst", "Surge"], ["Circuit Cross", "Circuit"], ["Ion Rifle", "Ion Rifle"], ["Static Gatling", "St-Gat"]]
  };

  function round(v, places = 0) {
    const k = 10 ** places;
    return Math.round(v * k) / k;
  }

  const GUNS = [];
  for (const ammo of AMMO) {
    PATTERNS.forEach((pat, i) => {
      const [name, short] = NAMES[ammo.id][i];
      GUNS.push({
        id: `${ammo.id}-${pat.id}`,
        name,
        short,
        price: null,
        pass: true,
        armory: true,
        ammo: ammo.id,
        ammoName: ammo.name,
        ammoShort: ammo.short,
        pattern: pat.id,
        patternName: pat.label,
        kind: ammo.id,
        layout: pat.layout || "",
        spin: pat.spin || 0,
        color: ammo.colors[i % ammo.colors.length],
        damage: Math.max(2, Math.round(ammo.damage * pat.dmg)),
        rate: round(ammo.rate * pat.rate, 3),
        speed: Math.round(ammo.speed * pat.speed),
        size: round(ammo.size * pat.size, 1),
        range: round(ammo.range * pat.range, 2),
        shots: pat.shots,
        spread: pat.spread || 0,
        pierce: pat.pierce || 0,
        sound: ammo.sound,
        desc: `${ammo.desc} ${pat.desc}`,
        traits: [...ammo.traits, pat.trait].filter(Boolean)
      });
    });
  }

  // Online stand-in: one simple projectile per shot, with splash, pierce or a
  // slow standing in for the ammo's effect. Damage per second is kept inside
  // the range of the original guns online, so no gun wins a duel by itself.
  // Guns whose online round also splashes or slows sit lower in the range.
  const ONLINE_DPS = [85, 170];
  const ONLINE_DPS_PLAIN = 105;
  function standIn(gun) {
    const ammo = AMMO.find((a) => a.id === gun.ammo) || AMMO[0];
    const on = ammo.online || {};
    const rate = gun.layout === "barrels" ? round(gun.rate * 0.75, 3) : gun.rate;
    const floor = on.splash || on.freeze ? ONLINE_DPS[0] : ONLINE_DPS_PLAIN;
    let damage = Math.max(2, Math.round(gun.damage * 0.92));
    const dps = (damage * gun.shots) / rate;
    if (dps > ONLINE_DPS[1]) damage = Math.max(2, Math.floor((ONLINE_DPS[1] * rate) / gun.shots));
    else if (dps < floor) damage = Math.ceil((floor * rate) / gun.shots);
    const out = {
      damage,
      rate,
      speed: Math.round(Math.max(260, Math.min(1500, gun.speed * (on.speed || 1)))),
      size: round(Math.max(2.5, Math.min(16, gun.size * (on.size || 1))), 1),
      shots: gun.shots,
      spread: gun.layout === "burst" ? 0.03 : gun.layout === "parallel" ? 0 : gun.spread || 0,
      range: round(Math.max(0.5, Math.min(2.2, gun.range * (on.range || 1) * 1.05)), 2),
      color: gun.color
    };
    const pierce = (gun.pierce || 0) + (on.pierce || 0);
    if (pierce) out.pierce = pierce;
    if (on.splash) out.splash = Math.round(on.splash * (gun.pattern === "heavy" ? 1.3 : gun.shots >= 3 ? 0.75 : 1));
    if (on.freeze) out.freeze = on.freeze;
    out.look = gun.ammo;
    return out;
  }

  return {
    AMMO,
    PATTERNS,
    GUNS,
    standIn,
    ONLINE_DPS,
    ONLINE_DPS_PLAIN
  };
});
