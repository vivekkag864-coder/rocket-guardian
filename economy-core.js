// Star Defender economy rules shared by the server and the game: shop prices,
// how much each kind of reward can pay at most, the daily limit on coins the
// server didn't see being earned (offline play), the one-time import of coins
// and items saved on the phone before accounts had wallets, and how the game
// shows a wallet while some rewards are still waiting to reach the server.
// Pure logic: no keys, no network, no DOM. The server decides; the game only
// shows what the server signed plus what is still on its way.
(function (root, factory) {
  const api = factory(root);
  if (typeof module === "object" && module.exports) module.exports = api;
  root.StarEconomy = api;
})(typeof globalThis !== "undefined" ? globalThis : this, function (root) {
  "use strict";

  function load(name, file) {
    if (root && root[name]) return root[name];
    if (typeof require === "function") {
      try {
        return require(file);
      } catch (err) {
        return null;
      }
    }
    return null;
  }
  const Prog = load("StarDefenderProgression", "./progression-core.js");
  const Armory = load("StarArmory", "./armory-core.js");

  // ---------------------------------------------------------------------------
  // Prices. These must match the shop in game.js (economy-core.test.js checks).
  // [coin price, original price]; the original price still sets a gun's
  // upgrade cost and what a supply crate can give.
  // ---------------------------------------------------------------------------
  const SKINS = {
    ember: [8000, 120], toxic: [13500, 220], royal: [22000, 360], ghost: [31000, 520], solar: [44500, 760],
    viper: [55500, 950], stingray: [73000, 1250], synthwave: [93000, 1600], glacier: [107000, 1850], glass: [121500, 2100],
    phoenix: [161500, 2800], void: [184500, 3200], aurora: [207500, 3600], emperor: [259000, 4500],
    // 20 skins with pets, kill explosions, beat pulse and speed ghosts
    skybat: [30000, 530], flutter: [50000, 880], ufobuddy: [70000, 1230], spooky: [95000, 1670], zeus: [120000, 2110], portalist: [145000, 2540], seraphine: [170000, 2980],
    comboking: [195000, 3420], neonwing: [220000, 3860], ghostking: [245000, 4300], firewing: [270000, 4740], galaxyknight: [295000, 5180], cherryblossom: [320000, 5610], voidreaper: [345000, 6050],
    stormrider: [370000, 6490], royalwings: [395000, 6930], alienoverlord: [420000, 7370], popstar: [450000, 7890], legend: [475000, 8330], ultimate: [500000, 8770],
    lovebug: [25000, 440], snowflake: [45000, 790], bubblepop: [65000, 1140], robobuddy: [85000, 1490], luckycoin: [110000, 1930], djbeat: [135000, 2370], binaryghost: [160000, 2810],
    speeddemon: [185000, 3250], starguard: [210000, 3680], dragontamer: [235000, 4120], blackholeship: [260000, 4560], partyrocket: [285000, 5000], thundergod: [310000, 5440], cupid: [335000, 5880],
    arcadeking: [360000, 6320], nightrider: [385000, 6750], spacewhale: [410000, 7190], maharaja: [440000, 7720], unicorn: [470000, 8250], infinitybeat: [500000, 8770],
    // 50 more ships, 20,000 to 500,000 coins.
    sparrow: [20000, 350], mango: [30000, 530], coral: [39500, 690], mint: [49500, 870], cobalt: [59000, 1040],
    rustbucket: [69000, 1210], lime: [79000, 1390], bubblegum: [88500, 1550], desert: [98500, 1730], midnight: [108000, 1890],
    jade: [118000, 2070], sunset: [128000, 2250], arctic: [137500, 2410], copper: [147500, 2590], shadowfox: [157000, 2750],
    thunderbird: [167000, 2930], pixel: [176500, 3100], ironclad: [186500, 3270], ocean: [196500, 3450], lava: [206000, 3610],
    orchid: [216000, 3790], titanium: [225500, 3960], spectre: [235500, 4130], goldwing: [245500, 4310], cyberwolf: [255000, 4470],
    rosegold: [265000, 4650], nebulaxe: [274500, 4820], blizzard: [284500, 4990], hornet: [294500, 5170], eclipse: [304000, 5330],
    toxicwasp: [314000, 5510], crystal: [323500, 5680], warhammer: [333500, 5850], starling: [343500, 6030], hellfire: [353000, 6190],
    glitch: [363000, 6370], saturn: [372500, 6540], valkyrie: [382500, 6710], obsidian: [392000, 6880], rainbow: [402000, 7050],
    typhoon: [412000, 7230], pharaoh: [421500, 7390], phantasm: [431500, 7570], dragonlord: [441000, 7740], supernova: [451000, 7910],
    quasar: [461000, 8090], celestia: [470500, 8250], darkmatter: [480500, 8430], omega: [490000, 8600], infinity: [500000, 8770],
    // Legend Fleet: eight ships on four new hulls
    stinghornet: [520000, 9000], nightlance: [560000, 9600], lunacrescent: [600000, 10300], tritonheavy: [650000, 11100],
    infernohornet: [700000, 12000], solarhalberd: [760000, 13000], voidcrescent: [820000, 14000], auroratrident: [900000, 15200],
    // Transforming Fleet: twenty two-form ships
    lunarmorph: [360000, 6300], voidleviathan: [680000, 11600], celestialdragon: [700000, 12000], mechaphoenix: [1150000, 19400],
    quantumnexus: [370000, 6500], alienhive: [220000, 3900], gravitycore: [380000, 6600], stardustmirage: [230000, 4000],
    thunderwraith: [720000, 12300], solarsentinel: [1200000, 20200], vortexphantom: [740000, 12600], infernodragon: [390000, 6800],
    quantumspinner: [240000, 4200], stellarwing: [760000, 13000], nebulacore: [400000, 7000], mechafalcon: [250000, 4400],
    gravition: [780000, 13300], turbomatrix: [410000, 7200], phoenixx: [800000, 13600], galaxyvoyager: [260000, 4600],
    // Experimental Fleet: ten painted ships
    quantumblade: [330000, 5800], starnexus: [190000, 3400],
    celestialwing: [640000, 10900], zerocore: [350000, 6100], dragonfury: [1050000, 17800],
    meteorjelly: [200000, 3600], shadowtriangle: [340000, 5900], scorpionstrike: [660000, 11200],
    phoenixblaze: [1100000, 18600],
    // Arcade Fleet: three painted ships
    rgseraph: [48000, 840], rgvanguard: [62000, 1090], rgzenith: [75000, 1310]
  };
  const EARNABLE_SKINS = ["storm", "revenant", "dragon"];
  // Cyber Infiltration skins: the server adds them after replaying a cleared mission
  const CYBER_SKINS = ["cipherwraith", "quantumphantom", "nightmarevector", "omegabreaker"];
  const WEAPONS = {
    plasma: [15000, 180], rockets: [64500, 260], shotgun: [89500, 300], lightning: [139500, 380], freeze: [170500, 430],
    beam: [251500, 560], helix: [201500, 480], flak: [251500, 560], disc: [288500, 620], seeker: [326000, 680],
    arc: [375500, 760], flame: [425500, 840], rail: [500000, 960],
    // nine more guns
    fireball: [205000, 470], quantum: [345000, 700],
    cluster: [115000, 340], fractal: [155000, 400], whip: [185000, 450], ricochet: [230000, 520], spiral: [265000, 580],
    pulse: [310000, 650], turret: [360000, 720], hydra: [410000, 800], saw: [460000, 880],
    // Legend Arsenal
    cometlance: [540000, 1000], teslaweb: [590000, 1050], galaxywheel: [640000, 1100], blacklotus: [700000, 1150], ionmortar: [760000, 1200], cometswarm: [830000, 1300],
    // Nova Arsenal: six guns with their own models on the rocket
    gaussrail: [900000, 1400], teslaarc: [980000, 1480], cryolance: [1060000, 1560], blackhole: [1140000, 1640], prismsplit: [1220000, 1720], sawripper: [1300000, 1800],
    // Neo Arsenal: ten guns with brand-new animations
    wreckcomet: [1380000, 1880], skyhammer: [1460000, 1960], bubblejail: [1540000, 2040], timebreaker: [1620000, 2120], thorngarden: [1700000, 2200], riftgate: [1780000, 2280], krakenhook: [1860000, 2360], festival: [1940000, 2440], error404: [2020000, 2520], bassdropper: [2100000, 2600]
  };
  // Star Pass guns (no coin price). The 100 Star Armory guns are pass guns too.
  const PASS_WEAPONS = ["singularity", "prism", "starfall", "novabomb", "boomerang", "gatling", "stormcloud"];
  // ---------------------------------------------------------------------------
  // Royale: a prize wheel paid with diamonds (diamonds are bought in Google
  // Play; the server checks every purchase). The server picks every prize, so
  // the game can't be edited to win. Prizes already owned are left out of the
  // draw, and the grand prize is guaranteed by spin `pity`. The game shows the
  // odds below before every spin (Google Play requires it for paid random
  // items).
  // ---------------------------------------------------------------------------
  const ROYALE_SKINS = ["royalemperor", "royalknight", "royalphoenix", "royalwarlord", "royalfortune", "royalcelestia", "royalfrost", "royalthunder", "royalgalaxy", "royalshogun", "royalpharaoh", "royalcyber", "royalinferno", "royalvalkyrie", "royalsphinx", "royalaurora", "royalnecro",
    // the Legendary Rocket Collection (wheel and Token Exchange)
    "rkplasma", "rkinferno", "rkphantom", "rkcelestial", "rkvenom", "rkshadow", "rksolar", "rkfrost", "rkalien", "rkgalaxy"];
  const ROYALE_WEAPONS = ["crownlance", "dragonroar", "thunderking", "royalgatling", "blacksuncannon", "phoenixswarm", "kingsprism", "royalnova", "crownstorm", "evodragon", "evostar", "evovoid", "crownhelix", "kingsdisc", "royalmeteor", "frostcrown", "royalboomerang", "royalfireball", "royalhydra", "royalspiral", "royalwhip", "royalfractal", "royalquantum", "royalpulse", "royalhalo", "mythicverdict", "mythicserpent", "mythicblades", "cosmicbigbang", "cosmicchrono", "cosmicphoenix"];
  // Evo guns: only from the Royale wheel (diamonds), won at level 1, then
  // evolved to level 7 with diamonds. costs[n] = diamonds from level n+1 to n+2.
  const EVO_GUNS = ["evodragon", "evostar", "evovoid"];
  const EVO = { max: 7, costs: [40, 60, 90, 130, 180, 250] };
  function evoCost(level) {
    const lv = Math.max(1, Math.floor(Number(level) || 1));
    return lv >= EVO.max ? null : EVO.costs[lv - 1];
  }
  const ROYALE_SHIPS = ["royalflagship", "royaldreadnought", "royalphantom", "royaltitan", "mythicark", "mythicvoid", "cosmicthrone"];
  // Mythic: the rarest Royale prizes. Only from a wheel spin (never in the
  // Token Exchange, never from milestones, never from the Star Pass).
  const MYTHIC = ["mythicverdict", "mythicserpent", "mythicblades", "mythicark", "mythicvoid"];
  // Cosmic: above Mythic, the rarest things in the game (about 1 spin in
  // 5,000 each). Wheel only, like Mythic.
  const COSMIC = ["cosmicbigbang", "cosmicchrono", "cosmicphoenix", "cosmicthrone"];
  // Drone pets: a companion drone that flies with your rocket and helps in solo
  // runs. Only from the Royale wheel or the Token Exchange; won at level 1,
  // then levelled up to 10 with diamonds (DRONE.costs[n] = level n+1 to n+2).
  const ROYALE_DRONES = ["dronefalcon", "droneaegis", "dronemedic", "dronemagnet", "dronenova"];
  const DRONE = { max: 10, costs: [30, 40, 55, 70, 90, 110, 135, 160, 190] };
  function droneCost(level) {
    const lv = Math.max(1, Math.floor(Number(level) || 1));
    return lv >= DRONE.max ? null : DRONE.costs[lv - 1];
  }
  // Daily login calendar: one claim a day (server's UTC day). Each day you play
  // you get the next day's reward; after day 7 it starts again. Missing a day
  // doesn't reset it.
  const LOGIN = [
    { coins: 1000 },
    { coins: 2000 },
    { keys: 1 },
    { coins: 3000 },
    { rtok: 3 },
    { coins: 5000, keys: 1 },
    { coins: 8000, keys: 2, big: true },
    { coins: 6000 },
    { rtok: 5 },
    { coins: 10000, keys: 2 },
    { keys: 3 },
    { coins: 12000, rtok: 8 },
    { coins: 15000, keys: 3 },
    { coins: 25000, keys: 5, rtok: 25, dia: 100, big: true }
  ];

  // What an item costs in the Token Exchange (null: not sold there).
  function exchangePrice(kind, item) {
    const X = ROYALE.exchange;
    if (MYTHIC.includes(item) || COSMIC.includes(item)) return null;
    if (kind === "skin" || kind === "ship") return null; // ships are out of the game
    if (item === "crownlance") return X.grand;
    if (kind === "weapon" && ROYALE_WEAPONS.includes(item)) return EVO_GUNS.includes(item) ? X.evo : X.weapon;
    if (kind === "drone" && ROYALE_DRONES.includes(item)) return X.drone;
    return null;
  }

  function royaleShipCost(level) {
    const lv = Math.max(0, Math.floor(Number(level) || 0));
    return lv >= ROYALE.shipMax ? null : ROYALE.shipBase + lv * ROYALE.shipStep;
  }
  // Like Free Fire's Luck Royale: exclusive items are rare drops (all of them
  // together about 1 spin in 11; one particular item a few hundred spins), and
  // most spins give Royale Tokens. Tokens buy the exact item you want in the
  // Token Exchange, so every spin moves you toward it. The grand prize is
  // also guaranteed by spin `pity`.
  const ROYALE = {
    spinCost: 60,
    // Like Free Fire's Diamond Royale: 60 a spin, or 600 for 10 spins plus 1 free.
    tenCost: 600,
    tenBonus: 1,
    pity: 120,
    prizes: [
      { id: "royalemperor", kind: "skin", item: "royalemperor", w: 0.25, grand: true },
      { id: "royalknight", kind: "skin", item: "royalknight", w: 0.35 },
      { id: "royalphoenix", kind: "skin", item: "royalphoenix", w: 0.35 },
      { id: "royalwarlord", kind: "skin", item: "royalwarlord", w: 0.35 },
      { id: "royalcelestia", kind: "skin", item: "royalcelestia", w: 0.3 },
      { id: "royalfrost", kind: "skin", item: "royalfrost", w: 0.3 },
      { id: "royalthunder", kind: "skin", item: "royalthunder", w: 0.3 },
      { id: "royalgalaxy", kind: "skin", item: "royalgalaxy", w: 0.25 },
      { id: "crownlance", kind: "weapon", item: "crownlance", w: 0.35 },
      { id: "dragonroar", kind: "weapon", item: "dragonroar", w: 0.35 },
      { id: "thunderking", kind: "weapon", item: "thunderking", w: 0.35 },
      { id: "royalgatling", kind: "weapon", item: "royalgatling", w: 0.35 },
      { id: "blacksuncannon", kind: "weapon", item: "blacksuncannon", w: 0.35 },
      { id: "phoenixswarm", kind: "weapon", item: "phoenixswarm", w: 0.35 },
      { id: "kingsprism", kind: "weapon", item: "kingsprism", w: 0.35 },
      { id: "royalnova", kind: "weapon", item: "royalnova", w: 0.35 },
      { id: "crownstorm", kind: "weapon", item: "crownstorm", w: 0.35 },
      { id: "crownhelix", kind: "weapon", item: "crownhelix", w: 0.35 },
      { id: "kingsdisc", kind: "weapon", item: "kingsdisc", w: 0.35 },
      { id: "royalmeteor", kind: "weapon", item: "royalmeteor", w: 0.35 },
      { id: "frostcrown", kind: "weapon", item: "frostcrown", w: 0.35 },
      { id: "evodragon", kind: "weapon", item: "evodragon", w: 0.25 },
      { id: "evostar", kind: "weapon", item: "evostar", w: 0.25 },
      { id: "evovoid", kind: "weapon", item: "evovoid", w: 0.25 },
      { id: "royalflagship", kind: "ship", item: "royalflagship", w: 0.3 },
      { id: "royaldreadnought", kind: "ship", item: "royaldreadnought", w: 0.25 },
      { id: "royalphantom", kind: "ship", item: "royalphantom", w: 0.25 },
      { id: "royalshogun", kind: "skin", item: "royalshogun", w: 0.3 },
      { id: "royalpharaoh", kind: "skin", item: "royalpharaoh", w: 0.3 },
      { id: "royalcyber", kind: "skin", item: "royalcyber", w: 0.3 },
      { id: "royalinferno", kind: "skin", item: "royalinferno", w: 0.3 },
      { id: "royalboomerang", kind: "weapon", item: "royalboomerang", w: 0.3 },
      { id: "royalfireball", kind: "weapon", item: "royalfireball", w: 0.3 },
      { id: "royalhydra", kind: "weapon", item: "royalhydra", w: 0.3 },
      { id: "royalspiral", kind: "weapon", item: "royalspiral", w: 0.3 },
      { id: "royalvalkyrie", kind: "skin", item: "royalvalkyrie", w: 0.3 },
      { id: "royalsphinx", kind: "skin", item: "royalsphinx", w: 0.3 },
      { id: "royalaurora", kind: "skin", item: "royalaurora", w: 0.3 },
      { id: "royalnecro", kind: "skin", item: "royalnecro", w: 0.25 },
      { id: "royalwhip", kind: "weapon", item: "royalwhip", w: 0.3 },
      { id: "royalfractal", kind: "weapon", item: "royalfractal", w: 0.3 },
      { id: "royalquantum", kind: "weapon", item: "royalquantum", w: 0.3 },
      { id: "royalpulse", kind: "weapon", item: "royalpulse", w: 0.3 },
      { id: "royalhalo", kind: "weapon", item: "royalhalo", w: 0.3 },
      { id: "royaltitan", kind: "ship", item: "royaltitan", w: 0.25 },
      { id: "dronefalcon", kind: "drone", item: "dronefalcon", w: 0.35 },
      { id: "droneaegis", kind: "drone", item: "droneaegis", w: 0.3 },
      { id: "dronemedic", kind: "drone", item: "dronemedic", w: 0.3 },
      { id: "dronemagnet", kind: "drone", item: "dronemagnet", w: 0.35 },
      { id: "dronenova", kind: "drone", item: "dronenova", w: 0.25 },
      // Legendary Rocket Collection: ten rockets, each about 1 spin in 1,000
      { id: "rkplasma", kind: "skin", item: "rkplasma", w: 0.12, legendary: true },
      { id: "rkinferno", kind: "skin", item: "rkinferno", w: 0.12, legendary: true },
      { id: "rkphantom", kind: "skin", item: "rkphantom", w: 0.12, legendary: true },
      { id: "rkcelestial", kind: "skin", item: "rkcelestial", w: 0.12, legendary: true },
      { id: "rkvenom", kind: "skin", item: "rkvenom", w: 0.12, legendary: true },
      { id: "rkshadow", kind: "skin", item: "rkshadow", w: 0.12, legendary: true },
      { id: "rksolar", kind: "skin", item: "rksolar", w: 0.12, legendary: true },
      { id: "rkfrost", kind: "skin", item: "rkfrost", w: 0.12, legendary: true },
      { id: "rkalien", kind: "skin", item: "rkalien", w: 0.12, legendary: true },
      { id: "rkgalaxy", kind: "skin", item: "rkgalaxy", w: 0.12, legendary: true },
      // Mythic: the rarest of all (each about 1 spin in 1,600), wheel only
      { id: "mythicverdict", kind: "weapon", item: "mythicverdict", w: 0.08, mythic: true },
      { id: "mythicserpent", kind: "weapon", item: "mythicserpent", w: 0.08, mythic: true },
      { id: "mythicblades", kind: "weapon", item: "mythicblades", w: 0.08, mythic: true },
      { id: "mythicark", kind: "ship", item: "mythicark", w: 0.08, mythic: true },
      { id: "mythicvoid", kind: "ship", item: "mythicvoid", w: 0.08, mythic: true },
      // Cosmic: above Mythic (each about 1 spin in 5,000), wheel only
      { id: "cosmicbigbang", kind: "weapon", item: "cosmicbigbang", w: 0.028, cosmic: true },
      { id: "cosmicchrono", kind: "weapon", item: "cosmicchrono", w: 0.028, cosmic: true },
      { id: "cosmicphoenix", kind: "weapon", item: "cosmicphoenix", w: 0.028, cosmic: true },
      { id: "cosmicthrone", kind: "ship", item: "cosmicthrone", w: 0.028, cosmic: true },
      // most spins: Royale Tokens (saved up and traded in the Token Exchange)
      // (tok1 is weighted so that, with every exclusive still to win, about 1 spin
      // in 9 gives one, as before the drones, the November items and the
      // Legendary Rocket Collection came in)
      { id: "tok1", kind: "tokens", n: 1, w: 86.6 },
      { id: "tok3", kind: "tokens", n: 3, w: 14 },
      { id: "tok10", kind: "tokens", n: 10, w: 1.5 },
      { id: "coins3k", kind: "coins", n: 3000, w: 15 },
      { id: "coins8k", kind: "coins", n: 8000, w: 6 },
      { id: "key1", kind: "keys", n: 1, w: 8 },
      { id: "key2", kind: "keys", n: 2, w: 3 },
      { id: "dia30", kind: "diamonds", n: 30, w: 3 }
    ],
    // Token Exchange prices (Royale Tokens). The milestone skin isn't sold.
    exchange: { grand: 300, skin: 120, weapon: 100, evo: 150, ship: 150, drone: 130 },
    // The Royal Flagship levels up with diamonds: level n -> n+1 costs
    // shipBase + n * shipStep (40, 60, ... 220; 1,300 in all to level 10).
    // One free spin a day (server's UTC day).
    freePerDay: 1,
    // and up to 2 more a day for watching a rewarded ad
    // Royal Fortune: rewards for reaching a total number of spins. "evo" gives
    // an Evo gun you don't have yet (or evoRefund diamonds if you have them all).
    milestones: [
      { at: 10, kind: "coins", n: 10000 },
      { at: 25, kind: "diamonds", n: 120 },
      { at: 50, kind: "skin", item: "royalfortune" },
      { at: 100, kind: "evo" }
    ],
    evoRefund: 750,
    shipMax: 10,
    shipBase: 40,
    shipStep: 20,
    shipBoost: 0.035
  };

  // Ships are out of the game. Their prizes leave the wheel and the guns and
  // drones share their chance, so a spin wins an exclusive as often as before.
  (function () {
    const ship = (p) => p.kind === "skin" || p.kind === "ship";
    const rare = (p) => p.mythic || p.cosmic;
    const sum = (list) => list.reduce((s, p) => s + p.w, 0);
    const gone = ROYALE.prizes.filter(ship);
    const share = ROYALE.prizes.filter((p) => !ship(p) && !rare(p) && (p.kind === "weapon" || p.kind === "drone"));
    const k = (sum(share) + sum(gone)) / sum(share);
    for (const p of share) p.w = Math.round(p.w * k * 1000) / 1000;
    ROYALE.prizes = ROYALE.prizes.filter((p) => !ship(p));
    ROYALE.prizes.find((p) => p.id === "crownlance").grand = true;
    ROYALE.milestones = ROYALE.milestones.map((m) => (m.kind === "skin" ? { at: m.at, kind: "diamonds", n: 250 } : m));
  })();

  // Rarity of a prize, for how the wheel shows it. It follows the real odds:
  // Common (most tokens, small coin prizes), Rare, Epic (Royale exclusives),
  // Legendary (the grand prize, Evo guns, the Rocket Collection), Mythic
  // (Mythic and Cosmic items).
  function royaleRarity(p) {
    if (!p) return "common";
    if (p.mythic || p.cosmic) return "mythic";
    if (p.grand || p.legendary || EVO_GUNS.includes(p.item)) return "legendary";
    if (["skin", "weapon", "ship", "drone"].includes(p.kind)) return "epic";
    if (p.kind === "diamonds" || p.id === "tok10" || p.id === "coins8k" || p.id === "key2") return "rare";
    return "common";
  }

  // The chance of each prize right now: items the player owns are left out and
  // the rest share their chance.
  function royaleOdds(owned = {}) {
    const has = (p) => (p.kind === "skin" && (owned.skins || []).includes(p.item)) || (p.kind === "weapon" && (owned.weapons || []).includes(p.item)) || (p.kind === "ship" && (owned.ships || []).includes(p.item)) || (p.kind === "drone" && (owned.drones || []).includes(p.item));
    const pool = ROYALE.prizes.filter((p) => !has(p));
    const total = pool.reduce((s, p) => s + p.w, 0);
    return pool.map((p) => ({ ...p, pct: total ? (p.w / total) * 100 : 0 }));
  }

  // One spin. `sinceGrand` is how many spins have gone by without the grand
  // prize; at pity - 1 the next spin gives it (if not owned yet).
  function royalePick(owned, rand, sinceGrand) {
    const odds = royaleOdds(owned);
    const grand = odds.find((p) => p.grand);
    if (grand && sinceGrand >= ROYALE.pity - 1) return grand;
    let r = rand() * 100;
    for (const p of odds) {
      r -= p.pct;
      if (r < 0) return p;
    }
    return odds[odds.length - 1];
  }

  // Diamond packs: Google Play product ids -> diamonds, set on the server as
  // DIAMOND_PRODUCTS="pack_id:amount,other_id:amount" (the ids you create in
  // Play Console). Nothing is sold until it is set.
  function diamondProducts(text) {
    const out = {};
    for (const part of String(text || "").split(",")) {
      const m = /^\s*([a-z0-9][a-z0-9_.]{0,99})\s*:\s*(\d{1,6})\s*$/.exec(part);
      if (m && Number(m[2]) > 0) out[m[1]] = Number(m[2]);
    }
    return out;
  }

  const SHIPS = {
    fast: 180, tank: 260, attack: 320,
    scout: 20000, ironshell: 30000, striker: 39500, rapidwasp: 49500, pathfinder: 59000, dart: 69000,
    bulwark: 79000, hammerhead: 88500, buzzsaw: 98500, ranger: 108000, kestrel: 118000, rhino: 128000,
    lancer: 137500, bastion: 147500, vanguard: 157000, cometblade: 167000, fortress: 176500, ravager: 186500,
    moth: 196500, sentinel: 206000, phantomjet: 216000, behemoth: 225500, raptor: 235500, citadel: 245500,
    paladin: 255000, hyperion: 265000, colossus: 274500, executioner: 284500, gatlingstorm: 294500, warden: 304000,
    lightspeed: 314000, mammoth: 323500, falchion: 333500, aegis: 343500, centurion: 353000, quicksilver: 363000,
    ironwall: 372500, annihilator: 382500, hailstorm: 392000, guardian: 402000, afterburner: 412000, titanbreaker: 421500,
    shadowlance: 431500, bulwarkprime: 441000, commander: 451000, warpracer: 461000, juggernaut: 470500, doombringer: 480500,
    bulletstorm: 490000, sovereign: 500000
  };
  const FREE = { skin: "nova", weapon: "laser", ship: "balanced" };
  const KINDS = ["skin", "weapon", "ship"];
  const MAX_WEAPON_LEVEL = 8;
  const KEY_PRICE = 5000;
  const KEY_BUNDLE = { count: 3, price: 14000 };
  // A challenge's first clear gives this item.
  const CHALLENGES = {
    rockbreaker: { weapon: "flak" },
    horizon: { weapon: "seeker" },
    ghostrun: { skin: "mechaphoenix" },
    glasscannon: { skin: "solarsentinel" },
    bossrush: { skin: "dragonfury" },
    // campaign chapters (first clear)
    camp2: { skin: "alienhive" },
    camp3: { weapon: "teslaweb" },
    camp4: { skin: "stardustmirage" },
    camp5: { skin: "phoenixblaze", weapon: "blacklotus" },
    camp6: { skin: "quantumspinner" },
    camp7: { weapon: "cometlance" },
    camp8: { skin: "mechafalcon" },
    camp9: { weapon: "novabomb" },
    camp10: { skin: "thunderwraith", weapon: "galaxywheel" },
    camp11: { skin: "shadowtriangle" },
    camp12: { weapon: "prism" },
    camp13: { skin: "gravitycore" },
    camp14: { weapon: "cometswarm" },
    camp15: { skin: "voidleviathan", weapon: "singularity" },
    camp16: { skin: "infernodragon" },
    camp17: { weapon: "ionmortar" },
    camp18: { skin: "turbomatrix" },
    camp19: { weapon: "rail" },
    camp20: { skin: "celestialdragon", weapon: "starfall" }
  };
  // A supply crate gives a skin or gun up to these original prices.
  const CRATE = { skinBase: 2500, weaponBase: 900 };

  const ARMORY_IDS = Armory && Array.isArray(Armory.GUNS) ? Armory.GUNS.map((g) => g.id) : [];
  const ALL_WEAPONS = new Set(["laser", ...Object.keys(WEAPONS), ...PASS_WEAPONS, ...ARMORY_IDS, ...ROYALE_WEAPONS]);

  // ---------------------------------------------------------------------------
  // Limits. The server can change these with environment variables (see
  // SECURITY.md); the game uses the defaults only to show offline rewards.
  // ---------------------------------------------------------------------------
  // The most one reward of each kind can pay (Star Pass bonus included).
  // "ad": coins from a rewarded ad (doubling a run's coins, at most 10,000).
  const EARN = { run: 40000, mission: 20000, challenge: 20000, level: 12000, crate: 1600, spin: 4000, paradox: 40000, galaxy: 3000, chest: 500, ad: 10000 };
  const DEFAULTS = {
    dailyCoins: 100000, // coins a day from rewards the server didn't see
    passFactor: 1.5, // Star Pass earns 50% more, so it gets a higher limit
    bankDays: 3, // unused allowance carries over this many days (offline play)
    startDays: 1,
    cratesPerDay: 3,
    keysPerDay: 6, // from level-ups, spins and rewarded ads (3 a day) together
    spinsPerDay: 15, // Daily Spin prizes a day: 1 free + 5 by ad + pilot-level spins
    onlineDaily: 60000, // coins a day from online matches (counted by the server)
    matchCoins: 5000, // most one online match can pay
    pairGames: 5, // paid and rated games a day between the same two accounts
    legacyCoins: 100000, // one-time import from the old on-phone save
    legacyKeys: 10,
    legacyItemValue: 2500000
  };

  function limits(overrides) {
    const out = { ...DEFAULTS };
    if (overrides && typeof overrides === "object") {
      for (const k of Object.keys(DEFAULTS)) {
        const v = Number(overrides[k]);
        if (Number.isFinite(v) && v >= 0) out[k] = v;
      }
    }
    return out;
  }

  // ---------------------------------------------------------------------------
  // Items.
  // ---------------------------------------------------------------------------
  function cleanId(id) {
    return String(id == null ? "" : id).replace(/[^a-zA-Z0-9_-]/g, "").slice(0, 32);
  }

  function price(kind, id) {
    if (kind === "skin") return SKINS[id] ? SKINS[id][0] : null;
    if (kind === "weapon") return WEAPONS[id] ? WEAPONS[id][0] : null;
    if (kind === "ship") return Object.prototype.hasOwnProperty.call(SHIPS, id) ? SHIPS[id] : null;
    return null;
  }

  function basePrice(kind, id) {
    if (kind === "skin") return SKINS[id] ? SKINS[id][1] : null;
    if (kind === "weapon") return WEAPONS[id] ? WEAPONS[id][1] : null;
    return null;
  }

  // EVO Ship Store: spacecraft bought only with diamonds (one time each).
  const EVO_SHIPS = {
    evo_voidemperor: 5000, evo_starvortex: 3500, evo_crimsonphantom: 3000, evo_solardrake: 4000,
    evo_nebulaking: 4500, evo_quantumreaper: 5500, evo_celestialdestroyer: 6000,
    // the Indian collection
    evo_garuda: 5500, evo_sudarshan: 6500, evo_vajra: 4000, evo_trishul: 4500,
    evo_pushpak: 6000, evo_agneyastra: 3500, evo_airavat: 5000, evo_varuna: 4000
  };
  function evoShipPrice(id) {
    return Object.prototype.hasOwnProperty.call(EVO_SHIPS, id) ? EVO_SHIPS[id] : null;
  }
  // Evolving an EVO ship costs diamonds too: a share of its price per form.
  const EVO_STAGE_COST = { 2: 0.4, 3: 0.7 };
  function evoStageCost(id, toStage) {
    const p = evoShipPrice(id);
    if (p == null || !EVO_STAGE_COST[toStage]) return null;
    return Math.round((p * EVO_STAGE_COST[toStage]) / 50) * 50;
  }

  // Can this be in a wallet at all (bought, or earned in play)?
  function walletItem(kind, id) {
    if (kind === "skin") return Boolean(SKINS[id]) || EARNABLE_SKINS.includes(id) || ROYALE_SKINS.includes(id) || CYBER_SKINS.includes(id) || evoShipPrice(id) != null;
    if (kind === "weapon") return Boolean(WEAPONS[id]) || ROYALE_WEAPONS.includes(id);
    if (kind === "ship") return Object.prototype.hasOwnProperty.call(SHIPS, id) || ROYALE_SHIPS.includes(id);
    if (kind === "drone") return ROYALE_DRONES.includes(id);
    return false;
  }

  function knownWeapon(id) {
    return ALL_WEAPONS.has(id);
  }

  function passWeapon(id) {
    return PASS_WEAPONS.includes(id) || ARMORY_IDS.includes(id);
  }

  function crateItem(kind, id) {
    if (kind === "skin") return Boolean(SKINS[id]) && SKINS[id][1] <= CRATE.skinBase;
    if (kind === "weapon") return Boolean(WEAPONS[id]) && WEAPONS[id][1] <= CRATE.weaponBase;
    return false;
  }

  // Same formula as game.js weaponUpgradeCost (the laser's original price is 0;
  // guns without a coin price count as 900).
  function weaponUpgradeCost(id, level) {
    const base = id === "laser" ? 0 : WEAPONS[id] ? WEAPONS[id][1] : 900;
    const lv = Math.max(0, Math.floor(Number(level) || 0));
    return 90 + base + lv * 80 + lv * lv * 16;
  }

  function rocketUpgrade(id) {
    return Prog && Array.isArray(Prog.UPGRADES) ? Prog.UPGRADES.find((u) => u.id === id) || null : null;
  }

  function rocketUpgradeCost(id, level) {
    const u = rocketUpgrade(id);
    return u && Prog ? Prog.upgradeCost(u, Math.max(0, Math.floor(Number(level) || 0))) : null;
  }

  // Coins for an online match (the same rule game.js uses).
  function onlineCoins(res, playerId, passOn) {
    if (!res || !Array.isArray(res.players)) return 0;
    const mine = res.players.find((p) => p && p.id === playerId);
    if (!mine) return 0;
    const pass = passOn ? 1.5 : 1;
    const real = res.time >= 30 && res.reason !== "opponent_left" && res.reason !== "empty";
    const draw = res.rounds ? Boolean(res.draw) : res.mode === "pvp" && res.players[1] && res.players[0].score === res.players[1].score && res.players[0].kills === res.players[1].kills;
    const bonus = !real ? 0 : res.mode === "coop" ? (res.win ? 250 : (res.wave || 0) * 12) : mine.place === 1 && !draw ? 120 : 30;
    const base = Math.floor((Number(mine.score) || 0) / 100) + (Number(mine.kills) || 0) * 4 + bonus;
    return Math.max(10, Math.floor(base * pass));
  }

  // ---------------------------------------------------------------------------
  // Wallet events: what the game sends for rewards earned and keys spent while
  // the server wasn't watching. Each has a random id so a resend after a lost
  // reply is never counted twice.
  //   { id, k:"earn", src, n }               coins from a reward
  //   { id, k:"key", src, n }                revive keys from a level-up or spin
  //   { id, k:"item", kind, item, src, ch? } a crate or challenge item
  //   { id, k:"spend", coins, keys }         a revive paid for during a run
  // ---------------------------------------------------------------------------
  const ID_RE = /^[A-Za-z0-9_-]{8,40}$/;

  function int(v, lo, hi) {
    const n = Math.floor(Number(v));
    if (!Number.isFinite(n)) return lo;
    return Math.max(lo, Math.min(hi, n));
  }

  function cleanEvent(e) {
    if (!e || typeof e !== "object" || !ID_RE.test(String(e.id || ""))) return null;
    const at = int(e.at, 0, 1e14);
    if (e.k === "earn") {
      const src = String(e.src || "");
      if (!Object.prototype.hasOwnProperty.call(EARN, src)) return null;
      const n = int(e.n, 0, EARN[src]);
      return n > 0 ? { id: e.id, k: "earn", src, n, at } : null;
    }
    if (e.k === "key") {
      const src = e.src === "spin" ? "spin" : e.src === "level" ? "level" : e.src === "ad" ? "ad" : "";
      const n = int(e.n, 0, 3);
      return src && n > 0 ? { id: e.id, k: "key", src, n, at } : null;
    }
    if (e.k === "item") {
      const kind = String(e.kind || "");
      const item = cleanId(e.item);
      const src = e.src === "crate" ? "crate" : e.src === "challenge" ? "challenge" : "";
      if (!src || !KINDS.includes(kind) || !walletItem(kind, item)) return null;
      if (src === "crate" && !crateItem(kind, item)) return null;
      const ch = src === "challenge" ? cleanId(e.ch) : "";
      if (src === "challenge" && !(CHALLENGES[ch] && CHALLENGES[ch][kind] === item)) return null;
      return { id: e.id, k: "item", kind, item, src, ch, at };
    }
    if (e.k === "spend") {
      const coins = int(e.coins, 0, 1e6);
      const keys = int(e.keys, 0, 10);
      return coins > 0 || keys > 0 ? { id: e.id, k: "spend", coins, keys, at } : null;
    }
    return null;
  }

  // ---------------------------------------------------------------------------
  // The wallet the server keeps (and signs for the game).
  // ---------------------------------------------------------------------------
  function emptyWallet() {
    return { coins: 0, keys: 0, dia: 0, rtok: 0, skins: [], weapons: [], ships: [], drones: [], wlv: {}, upg: {}, slv: {}, elv: {}, dlv: {}, imp: false };
  }

  function cleanList(kind, list, max = 600) {
    const out = [];
    for (const v of Array.isArray(list) ? list : []) {
      const id = cleanId(v);
      if (walletItem(kind, id) && !out.includes(id)) out.push(id);
      if (out.length >= max) break;
    }
    return out;
  }

  function cleanLevels(map, ok, max) {
    const out = {};
    if (!map || typeof map !== "object") return out;
    let n = 0;
    for (const k of Object.keys(map)) {
      if (n >= 200) break;
      const id = cleanId(k);
      const lv = int(map[k], 0, typeof max === "function" ? max(id) : max);
      if (lv > 0 && ok(id)) {
        out[id] = lv;
        n += 1;
      }
    }
    return out;
  }

  const upgradeMax = (id) => {
    const u = rocketUpgrade(id);
    return u ? u.max : 0;
  };

  // A signed wallet as the game reads it (after the signature check).
  function cleanWallet(w) {
    const src = w && typeof w === "object" ? w : {};
    return {
      coins: int(src.coins, 0, 1e9),
      keys: int(src.keys, 0, 1e4),
      dia: int(src.dia, 0, 1e7),
      rtok: int(src.rtok, 0, 1e7),
      skins: cleanList("skin", src.skins),
      weapons: cleanList("weapon", src.weapons),
      ships: cleanList("ship", src.ships),
      drones: cleanList("drone", src.drones),
      wlv: cleanLevels(src.wlv, knownWeapon, MAX_WEAPON_LEVEL),
      upg: cleanLevels(src.upg, (id) => Boolean(rocketUpgrade(id)), upgradeMax),
      slv: cleanLevels(src.slv, (id) => ROYALE_SHIPS.includes(id), ROYALE.shipMax),
      elv: cleanLevels(src.elv, (id) => EVO_GUNS.includes(id), EVO.max),
      dlv: cleanLevels(src.dlv, (id) => ROYALE_DRONES.includes(id), DRONE.max),
      imp: Boolean(src.imp)
    };
  }

  // ---------------------------------------------------------------------------
  // The one-time import of what an older version saved on the phone. Anyone
  // can edit that save, so it is capped: coins, keys, and items up to a total
  // shop value (cheapest first). Weapon and rocket upgrade levels come along
  // for the guns that made it in.
  // ---------------------------------------------------------------------------
  const EARNABLE_VALUE = 150000;

  function importLegacy(legacy, lim) {
    const L = limits(lim);
    const src = legacy && typeof legacy === "object" ? legacy : {};
    const out = emptyWallet();
    out.coins = int(src.coins, 0, L.legacyCoins);
    out.keys = int(src.keys, 0, L.legacyKeys);
    const items = [];
    for (const kind of KINDS) {
      const list = cleanList(kind, src[kind === "skin" ? "skins" : kind === "weapon" ? "weapons" : "ships"]);
      for (const id of list) {
        // Royale prizes only ever come from a server-run Royale spin.
        if (ROYALE_SKINS.includes(id) || CYBER_SKINS.includes(id) || ROYALE_WEAPONS.includes(id) || ROYALE_SHIPS.includes(id)) continue;
        items.push({ kind, id, value: price(kind, id) == null ? EARNABLE_VALUE : price(kind, id) });
      }
    }
    items.sort((a, b) => a.value - b.value);
    let spent = 0;
    for (const it of items) {
      if (spent + it.value > L.legacyItemValue) continue;
      spent += it.value;
      out[it.kind === "skin" ? "skins" : it.kind === "weapon" ? "weapons" : "ships"].push(it.id);
    }
    const levels = cleanLevels(src.wlv, knownWeapon, MAX_WEAPON_LEVEL);
    for (const id of Object.keys(levels)) if (id === "laser" || out.weapons.includes(id)) out.wlv[id] = levels[id];
    out.upg = cleanLevels(src.upg, (id) => Boolean(rocketUpgrade(id)), upgradeMax);
    return out;
  }

  // ---------------------------------------------------------------------------
  // What the game shows: the server's signed wallet (or, before the first
  // sync, the capped import of the old save) plus rewards still waiting to be
  // sent. Waiting rewards are capped the same way the server caps them, so
  // editing them in the saved data shows nothing the server would not accept.
  // ---------------------------------------------------------------------------
  function walletView(wallet, opts = {}) {
    const L = limits(opts.limits);
    const base = wallet ? cleanWallet(wallet) : opts.legacy ? importLegacy(opts.legacy, L) : emptyWallet();
    const view = {
      coins: base.coins,
      keys: base.keys,
      dia: base.dia || 0,
      rtok: base.rtok || 0,
      skins: [FREE.skin, ...base.skins.filter((s) => s !== FREE.skin)],
      weapons: [FREE.weapon, ...base.weapons.filter((w) => w !== FREE.weapon)],
      ships: [FREE.ship, ...base.ships.filter((s) => s !== FREE.ship)],
      wlv: { ...base.wlv },
      upg: { ...base.upg },
      slv: { ...(base.slv || {}) },
      elv: { ...(base.elv || {}) },
      drones: [...(base.drones || [])],
      dlv: { ...(base.dlv || {}) },
      pendingCoins: 0
    };
    const coinRoom = L.dailyCoins * L.bankDays * (opts.pass ? L.passFactor : 1);
    let crates = 0;
    let keys = 0;
    for (const raw of Array.isArray(opts.outbox) ? opts.outbox : []) {
      const e = cleanEvent(raw);
      if (!e) continue;
      if (e.k === "earn") {
        const n = Math.max(0, Math.min(e.n, coinRoom - view.pendingCoins));
        view.pendingCoins += n;
        view.coins += n;
      } else if (e.k === "key") {
        const n = Math.max(0, Math.min(e.n, L.keysPerDay * 2 - keys));
        keys += n;
        view.keys += n;
      } else if (e.k === "spend") {
        view.coins -= Math.min(view.coins, e.coins);
        view.keys -= Math.min(view.keys, e.keys);
      } else if (e.k === "item") {
        const list = view[e.kind === "skin" ? "skins" : e.kind === "weapon" ? "weapons" : "ships"];
        if (list.includes(e.item)) continue;
        if (e.src === "crate") {
          if (crates >= L.cratesPerDay * 2) continue;
          crates += 1;
        }
        list.push(e.item);
      }
    }
    return view;
  }

  return {
    SKINS,
    EVO_SHIPS,
    evoShipPrice,
    EVO_STAGE_COST,
    evoStageCost,
    EARNABLE_SKINS,
    CYBER_SKINS,
    ROYALE,
    ROYALE_SKINS,
    ROYALE_WEAPONS,
    ROYALE_SHIPS,
    ROYALE_DRONES,
    MYTHIC,
    COSMIC,
    DRONE,
    droneCost,
    LOGIN,
    royaleShipCost,
    exchangePrice,
    EVO_GUNS,
    EVO,
    evoCost,
    royaleOdds,
    royalePick,
    royaleRarity,
    ROCKET_COLLECTION: ["rkplasma", "rkinferno", "rkphantom", "rkcelestial", "rkvenom", "rkshadow", "rksolar", "rkfrost", "rkalien", "rkgalaxy"],
    diamondProducts,
    WEAPONS,
    PASS_WEAPONS,
    SHIPS,
    FREE,
    KINDS,
    MAX_WEAPON_LEVEL,
    KEY_PRICE,
    KEY_BUNDLE,
    CHALLENGES,
    CRATE,
    EARN,
    DEFAULTS,
    limits,
    cleanId,
    price,
    basePrice,
    walletItem,
    knownWeapon,
    passWeapon,
    crateItem,
    weaponUpgradeCost,
    rocketUpgrade,
    rocketUpgradeCost,
    onlineCoins,
    cleanEvent,
    emptyWallet,
    cleanWallet,
    importLegacy,
    walletView
  };
});
