# Star Defender: online play, live scoreboard and deployment

Star Defender connects to the internet by itself. When it finds its game server, players get:

- **Quick Match 1v1** (the QUICK MATCH button on the main menu): one tap puts you in the matchmaking queue. You're paired with the waiting pilot whose rating is closest to yours, and the duel starts by itself 3 seconds later. With two pilots searching, it usually takes under a second.
- **Co-op Quick Match** (Multiplayer screen, Co-op picked): one tap joins an open co-op game, or opens one that other pilots can join. Public games start on their own 10 seconds after a second pilot arrives.
- **Private rooms** with a 5-letter code to share with friends.
- **Co-op** (up to 4 pilots): shared lives, waves, bosses on waves 5 and 10, and a win when the wave 10 boss goes down.
- **1v1 (two pilots, including every Quick Match): best of 5 rounds.** Each pilot has one life per round, and the first to win 3 rounds wins the match. A round that lasts 45 seconds goes to whoever has more hull left, and an even round counts for nobody. After 5 rounds, more round wins takes the match; equal is a draw. A round ends with a short break showing who won it, then a 3-second countdown, with both pilots back on their sides at full hull.
- **PvP with 3 or 4 pilots**: first to 8 kills, or the best score after 2:30. Rivals start on opposite sides of the arena, facing each other (pilots in seats 1 and 3 on the left, 2 and 4 on the right). Each side keeps to its own half, and monsters fly down the middle lane, so neither side meets them first. A power-up dropped by a monster drifts toward the side of the pilot who shot it.
- **Meme sounds.** In a match, the 🔊 Memes button in the chat bar opens 9 meme clips. Tap one and both players hear it, with the line in a bubble over your ship. Each pilot can send one every 8 seconds, only one clip per pilot plays at a time, and the panel has a switch to turn meme sounds off. The clips are packed in `meme-sounds.js` (made from `sounds/` by `node tools/build-meme-sounds.js`).
- **Every gun is open online.** Any pilot can fly any of the 121 guns in online matches (the 21 main guns and the 100 Star Armory guns), even guns they haven't bought and without a Star Pass, so duels come down to skill. Tap the Gun button on the Quick Match screen or in a room to open the gun picker, and switch during a match with the Weapon button (C on a keyboard): it steps through the 21 main guns plus the Armory gun you picked. The gun you equip for solo play is separate and stays as it was.
- Each pilot's own skin, live scores for everyone in the match, quick-chat emotes and coins at the end.
- **A live global Score Board**: today, this week and all time (best single flight), plus a "Live now" tab with every pilot who is flying at that moment. During a solo run a chip shows your place today and who you're about to pass.

Challenge runs and online matches don't go on the leaderboard; normal runs do.

## How the game finds its server

The game tries these, in order:

1. The address in `online-config.js` (`window.STAR_DEFENDER_SERVER`).
2. The server the page was opened from (when you open the game from `http://your-server/`).
3. On claude.ai, the published game uses claude.ai's own shared room instead (see below).

If none of them answer, the game plays offline: single player works as normal, and the Score Board shows your own scores against AI rivals, labelled **AI**.

## Run the server on your computer

You only need Node.js 18 or newer. There is nothing to install.

```bash
node server.js
```

Then open `http://localhost:8767`. Use `PORT=3000 node server.js` for another port (on Windows PowerShell: `$env:PORT=3000; node server.js`).

To try two players, open the address in two browser tabs, or on a phone on the same Wi-Fi at `http://<your-computer-ip>:8767`.

## Put it online (free, about 10 minutes)

Any Node.js host with WebSockets works. With **Render**:

1. Put this folder in a GitHub repository.
2. On render.com: **New > Blueprint**, choose the repository. `render.yaml` sets everything up (start command `node server.js`, health check `/api/status`).
3. When it's live you get an address like `https://star-defender.onrender.com`. Open it: that is the full game, already online.

Railway, Fly.io and Heroku-style hosts also work (`Procfile` included). The host must set `PORT`, and WebSockets must be on.

### Connect the Android app (or any other copy of the game)

Edit `online-config.js`:

```js
window.STAR_DEFENDER_SERVER = "https://star-defender.onrender.com";
```

Every copy of the game with that line connects to your server: the Android app, a copy on another website, or one on a phone.

### Things to know about free hosting

- **Free servers sleep.** On Render's free plan the server sleeps after 15 minutes without players, and the first player then waits up to a minute for it to wake. A paid plan keeps it awake.
- **The leaderboard is saved to `data/leaderboard.json`.** Many free hosts wipe files when the server restarts. To keep scores across restarts, attach a disk and set `DATA_DIR` to its folder (on Render: Disks, then `DATA_DIR=/var/data`).
- **Scores are checked, not proven.** The server rejects impossible scores (too many points for the flight time) and limits how often a pilot can submit, but a determined cheater could still fake a run. For a casual game that is usually fine.

### Server settings

| Variable | Default | What it does |
| --- | --- | --- |
| `PORT` | 8767 | Port to listen on (hosts set this for you) |
| `DATA_DIR` | `./data` | Where the leaderboard file is kept |
| `CORS_ORIGIN` | `*` | Which web pages may call `/api/` |
| `PVP_SECONDS` | 150 | Length of a PvP match with 3 or 4 pilots |
| `ROUND_SECONDS` | 45 | Length of one round of a 1v1 |

Security settings (accounts, owner tools, server-checked Star Pass) are listed in `SECURITY.md`. Without them the server still runs: players get accounts automatically, but restricted items stay locked and the Star Pass falls back to the old on-phone check.

The server has no dependencies (`server.js` with `server-security.js` and the shared `*-core.js` files), and the game talks to it over a WebSocket at `/ws`. The game needs the server's address in `online-config.js`, and for secure mode the server's public key too.

`GET /api/status` and `GET /api/leaderboard` return JSON, which is handy for checking the server is up. `/api/status` also shows how many pilots are searching right now (`searching`) and how many duels the queue has made since it started (`duelsMade`).

## Quick Match 1v1: how it works

**On the main menu**, QUICK MATCH opens the search screen: your card, a radar, and the rival's card. It shows the time searched, pilots online, and your connection (bars and ping). Then:

1. **Searching for players...** The game asks the server to queue you. If you aren't online yet, it keeps trying by itself; there is never a dead loading screen, and Cancel always works.
2. **Opponent found!** The rival's name, ship and rating appear on your card's opposite side.
3. **Battle starting! 3, 2, 1**, over the arena, then the duel runs. No ready buttons.

**Matching by skill.** Every pilot has a duel rating (starts at 1000, saved on the device, shown on the search screen and after each duel). The queue pairs the closest ratings first. The allowed gap starts at 150 and widens by 150 every second spent waiting; after 6 seconds anyone is a match, so nobody waits for a perfect rival when someone is there. Wins and losses move the rating (standard Elo, 32 points at stake; a rival who quits gives half).

**Nobody around?** After 6 seconds (right away when offline) the search screen offers **Practice vs Bot while you wait**. The practice match runs on your device against a bot that is always named "Practice Bot" and tagged BOT; it never counts as a real player, and gives no coins or rating. The search keeps going during practice (a pill at the top shows it, with a Stop button). The moment a real rival is found, the practice stops and the real duel starts.

**The queue (server.js).**
- One queue entry per connection. Searching first takes you out of any room you're in, so you can't be in two games or queued twice. A pair is removed from the queue the instant it is matched.
- Each pair gets its own 2-seat room that only those two can be in. Players who cancel or close the game leave the queue at once.
- The game re-confirms its place every 6 seconds and after a reconnect, so a lost message never strands a player.
- Older versions of the game that still use the old PvP quick match are paired with queued players too.
- Rooms nobody is connected to are cleaned up every 10 seconds.

**Connections.**
- Pages in a match send a tiny heartbeat every second and ping every 3 seconds. The ping shows in the HUD and on the search screen, colored green (under 120 ms), yellow (under 250 ms) or red. Each pilot's ping also shows in the room lobby.
- Lost connection mid-duel: the duel pauses and the server holds the seat for 10 seconds. The rival sees "<name> lost connection · waiting 8s". The player who dropped sees "Reconnecting..." while the game retries every 0.7 seconds. If they make it back, they take the same seat and the duel carries on. If not, the rival wins ("Your rival left the match").
- A player who goes silent without disconnecting (no heartbeat for 6 seconds) is treated the same way.

**Rematch.** The results of a Quick Match duel have a small **Rematch** button. Tapping it raises your ready flag in the same 2-seat room; your rival sees "<name> wants a rematch!" and an **Accept rematch** button. When both flags are up, the room starts a fresh best of 5 with the same pair (rounds back to 0–0, rating moves again after it). Tapping again takes the request back. If the rival leaves, the button turns grey ("<name> left") and the big button becomes **Find a new rival**, which goes straight back into the queue. Nothing starts unless both players tap, and the rule lives in `arena-core.js` (`wantsRematch`), so it works the same on the server and on claude.ai. Older servers (without the "rematch" feature) don't show the button.

**Network use.** About 15 small state updates a second during a match (positions are rounded, bullets trimmed), controls only when they change (and at most every 40 ms), and nothing at all while waiting except the 1-second heartbeat and queue updates. That is light on mobile data.

**On claude.ai** there is no server: searching pilots publish their rating and search time in the shared room. Every searching page runs the same pairing over the same list, so both sides agree on the pair without messaging. The pilot with the smaller id hosts the duel in a room whose code both work out from the pair. If the other side doesn't show up within 7 seconds, both go back to searching.

## On claude.ai (the published game page)

On the published claude.ai page, the game uses claude.ai's shared room instead of a server:

- Multiplayer: one player's browser hosts each match, and up to 4 people who have the page open can join it.
- Score Board: scores are saved with the page, and "Live now" shows the pilots who have it open.

Only people the page is shared with can take part. People you share it with as **Viewer** can play multiplayer but can't post scores. Give them **Contributor** access if they should appear on the board.

## Guns, Upgrades, Challenges and Skins

- **Shop (Hangar):** three tabs for Skins, Guns and Ships. Tap a card to see it live in the preview; skins fly with their own trail, guns fire at practice targets so you can watch how they work before you buy.
- **14 coin-shop guns** (21 with the Star Pass): the 7 originals plus Helix Wave (weaving twin bolts), Flak Cannon (bursts into shrapnel), Ricochet Disc (bounces off the edges), Seeker Swarm (homing missiles), Arc Coil (chain lightning), Nova Flamer (burns through shields) and Railgun (pierces a whole lane). Each gun can be upgraded to level 8.
- **Prices:** coin-shop skins cost 8,000 to 259,000 coins and coin-shop guns 15,000 to 500,000 (Nova Wing and the Laser stay free). Each item keeps its old price as `basePrice` in `game.js`, which still sets the gun tiers, gun upgrade costs, what the supply crate can give and the coins paid when a challenge gun is already owned.
- **13 upgrades:** Rocket Systems (speed, fuel, hull, fire rate, discovery, coins) and Combat Tech: Targeting Optics (critical hits), Reactive Armor, Nano Repair, Chrono Capacitor, Dash Coolant, Tractor Beam and Salvage Drone (drops fuel cells).
- **8 challenges:** Rock Breaker, Time Bender, Time Attack, Solar Storm, Event Horizon, Ghost Run, Glass Cannon and Boss Rush. Each has its own rules and one goal. First clears pay big coin rewards, two give a free gun, and three unlock the Mythic skins Storm Caller, Crimson Revenant and Cosmic Dragon. Challenge runs have no fuel limit.
- **18 skins** (31 with the Star Pass) across six ship shapes, with surface effects (neon, ice, glass, fire, void cracks, aurora, gold, lightning, dragon scales) and matching engine trails.

Online matches use simplified versions of the newer guns, because every online shot is a plain projectile.

### Star Armory (Star Pass)

100 more guns for Star Pass members, defined in `armory-core.js`. Each one pairs one of **10 new kinds of ammo** with one of **10 firing patterns**:

| Ammo | What it does |
|---|---|
| Cluster Bomblets | Bursts into 4 bomblets near an enemy (6 for the Heavy), each blasting a small area |
| Corrosive Acid | Poison over time; corroded enemies take 25% more damage from everything; eats 2 shield layers |
| Proximity Mines | Park about 185 px out, arm, and blow up when an enemy comes close (or after about 3.6 s) |
| Ricochet Rounds | Bounce to the next closest enemy, 2 more times (3 from level 4) |
| Shock Pulse | A widening wave that passes through every enemy and knocks small ones back |
| Sticky Charges | Stick to an enemy and explode 0.65 s later, hurting everything close by |
| Fork Bolts | Split into two in flight (single-lane patterns split again) |
| Mark Needles | Every 5th needle in the same enemy sets off a critical burst |
| Trap Bubbles | Hold small enemies in place (no moving, no shooting) for about 1.3 s, then pop; bosses are slowed instead, and a trapped enemy gets a short break before it can be trapped again |
| EMP Rounds | A pulse around each hit that wipes enemy bullets, breaks shields and jams guns for a moment |

Patterns: Pistol, Twin, Fan, Storm (5-shot spray), Rapid, Heavy, Burst, Cross (ahead and both diagonals), Sniper (long range, +1 pierce) and Gatling (spins up). Damage is set so that no pattern is simply better than the Pistol of the same ammo; every gun upgrades to level 8 with coins like the others.

In the Hangar the Guns tab has a row of groups (Main guns, then one chip per ammo), so you browse 10 guns at a time. Online, each Armory gun uses a plain projectile stand-in (splash, pierce or a slow in place of the ammo effect) whose damage per second stays inside the range of the other online guns, and it keeps its ammo's look.

**Deploying:** `armory-core.js` must sit next to `arena-core.js` on the server and in the app's assets (the Android asset build copies it). Without it the game and server still run, just without the Armory guns; an older server turns an Armory gun into the Laser online.

## Missions and the Star Atlas

- **Mission Board:** 1,000 missions in 50 chapters of 20, across five acts that get harder as you go. Claim 16 missions in a chapter to open the next one; clear all 20 to open the chapter chest (every tenth chest also gives a title). Missions cover kills, bosses, grazes, Chrono Surge, dashes, waves, combos, score, distance, sectors, fuel and more, and some add up over several flights. Each one is built from its number, so the save only stores what you've done.
- **Daily and weekly:** three new daily missions every day (one free swap), a 7-day streak bonus for clearing them on consecutive days, one of three weekly expeditions, and contracts that never expire.
- **Star Atlas:** 10,000 objects to discover. The first 24 are hand-made landmarks; the rest are planets, moons, stars, comets, nebulae, stations, wrecks, creatures and stranger things, each with its own name, artwork, rarity and short story. Your scanner picks up objects as you fly, and waves, sector warps, treasure ships and bosses turn up more (bosses find the rare ones). Each sector's 2,500 objects are split into 25 regions; filling a region of 100 pays a bonus. You can search what you've found, and the Recent finds view shows your latest discoveries.

## Revive keys, Fever, bullet time and music

- **Revive keys:** when your rocket is going down, time slows to a crawl for 4 seconds while it tumbles and burns. Double-tap the screen (double-click or press Space on a computer) to use a key and fly on with full health, a blast that clears the area and 3 seconds of protection. Keys cost 5,000 coins each, or 3 for 14,000, from the key button on the menu. If you have the coins but no key, the double-tap buys one on the spot. Each extra revive in the same run costs one more key (1, then 2, then 3, at most 3 revives a run). You also get a key every 10 pilot levels, and the daily wheel has a rare key prize. Keys are off in challenges and multiplayer.
- **Fever mode:** reach a x15 combo for 8 seconds of Fever: double score, 35% faster rainbow shots that pierce, hyperspeed stars and a pulsing rainbow screen edge. After a Fever ends, the next one can start 10 seconds later.
- **Bullet time:** dodging an enemy shot by a hair slows time for a moment ("PERFECT DODGE"), and destroying a boss slows time while the camera leans in on the explosion.
- **Low hull:** below 25% hull you hear a heartbeat and the screen edges pulse red.
- **Music:** a live synth soundtrack that follows the action: calm in the menus, drums and bass in a run, faster and fuller for bosses, Chrono Surge and Fever. Turn it off in Settings > Music.
- **Smoother play:** frame timing is evened out, the ship glides into movement instead of snapping, screen shake is a smooth rumble, and mission tracking runs 4 times a second instead of every frame.

## Balance

- Each wave lasts at least 12 seconds (it needs its score target too) and at most 32 seconds, so waves, wave repairs, upgrades and coins can't pile up.
- Enemies hit harder as the waves climb, and armour plus shield plates can block at most 55% of a hit.
- Nano Repair and Nano Swarm stop repairing for 3 seconds after every hit.
- A run pauses itself if nothing is touched for 20 seconds, so score, missions and rewards only count while you're flying.

## Ship parts and secret builds

Destroyed enemies sometimes drop ship parts (bosses always drop two, and your first part shows up within the first few kills). Fly into one and the crate breaks open: the part flies to its own spot on your rocket on a tractor beam and is welded on with a clunk. It stays there, moves and tilts with the ship, and fires from where it is mounted:

- **W Wing Blades:** glowing blades bolted over the wings, fanning out past them. +8% speed and +5% damage per level.
- **C Side Cannons:** barrels on the wings that fire alongside your main gun (2, 4 or 6 cannons).
- **S Shield Plates:** a glowing shield arc in front of the ship. 12% less damage from every hit per level.
- **D Combat Drones:** 1 to 3 drone turrets docked on the hull that swivel to aim and shoot the nearest enemy.
- **E Booster Engines:** extra engine pods mounted beside the main engine. +6% speed and a 12% faster dash per level.

Each part goes up to level 3, and parts last for the run. Combine them to discover 8 secret builds, each with its own power: Gunship, Fortress, Interceptor, Hive Mind, Phoenix Frame, Glass Dart, Bulwark and Star Destroyer. The game remembers which builds you have found, and the game-over screen shows the count. Parts are off in challenges, online matches and local co-op.

## Upgrades during a run, levels and the daily spin

- **Run upgrades:** at wave 2, then every third wave, and after every boss, you get a free upgrade automatically. The game never stops for it: the upgrade's name appears above your ship. There are 19 to collect, from Common to Legendary: extra damage and fire rate, Twin Barrels, Crit Matrix, Chain Spark, Detonators (enemies explode), Vampire Rounds, Nano Swarm, Shield Pulse, Wingman Drones, Phoenix Core (rise once from destruction), Overdrive and more. They last for that run only. The icons under the hull bar show what you have, and the pause screen lists them. Upgrades are off in challenges, online matches and local co-op, so those stay fair.
- **Multi-kills:** destroy enemies in quick succession for DOUBLE KILL, TRIPLE KILL, QUAD KILL, RAMPAGE, UNSTOPPABLE and GODLIKE, each with bonus score and Surge charge.
- **Personal best:** the moment you pass your best score, the game tells you and throws confetti.
- **Pilot level:** every run, mission and discovery gives XP. Each level pays coins, every second level gives a free spin, and every fifth level opens a supply crate with a new skin or gun. The game-over screen shows the run summary and fills your XP bar.
- **Daily spin:** one free spin of the prize wheel every day, plus the spins you earn from levels. Prizes are coins (up to a 2,000 jackpot), XP, a supply crate, or a Head Start or Revive that kicks in on your next run.

## Bosses and mini-bosses

- **Bosses grow:** a boss comes every 5 waves, and each one in a run is a size class bigger than the last: Scout, Warship, Big, Giant, Colossal, Titan, then Behemoth (the biggest, which stays for the rest of the run). Bigger bosses have more hull, carry extra guns, fire bigger shots, explode bigger and are worth 50% more score per class. Giant and bigger bosses drop three ship parts instead of two. When a Colossal or Titan becomes enraged it calls in one or two mini-boss escorts.
- **Living aliens:** the bosses are creatures, not ships. The Hive Mother is a swollen bug with glowing egg sacs, snapping mandibles and four eyes; the Shard Hydra has a crystal-spined body and three serpent heads; the Void Leviathan is a kraken whose great eye fires its laser. They tear out of a rift in space and roar when they arrive, breathe, twitch, follow you with their eyes, open their jaws when they fire, burn red and shed embers when enraged, and shudder and sink as they die.
- **Five monsters, in order:** Hive Mother, Shard Hydra, Void Leviathan, Abyss Worm, Brood Queen, then round again (each time a size class bigger).
- **Attacks that hit your health:**
  - Hive Mother: acid shots keep burning your hull for a few seconds after they hit (the hull bar turns green and pulses).
  - Shard Hydra: its middle head lunges out to bite when you fly close (30 damage).
  - Void Leviathan: its tentacle slams along your lane after a one-second warning stripe (30 damage), and when its laser hits you it heals itself by 3.5% of its hull.
  - Abyss Worm: it circles, spits venom, and every few seconds locks on with a red line and lunges to bite. Its armoured body hurts to touch and takes half damage; its head is the weak spot.
  - Brood Queen: venom that keeps burning, webs that cut your speed in half until you wiggle the stick to shake them off, and spiderlings it hatches every few seconds.
  - Revives, revive keys and new runs clear venom and webs.
- **Health you can see:** every boss and mini-boss has its own health bar above it (bosses also keep the big bar at the top, with their size class and percent), a white trail shows the chunk you just knocked off, and damage numbers pop off them as you hit.
- **Mini-bosses:** from wave 3, most waves between bosses bring a mini-boss with its own size and hull: a Scorpion (three-way spread from its stinger), a Jelly Warden (rings of slow orbs) or a Hornet (fast twin shots that follow you). From wave 12 a second one can join. They hover in front of you, black holes and solar flares can't finish them for you, and if you leave one alone for about half a minute it pulls back. Each one drops a ship part and a power-up.
- Challenges keep their original bosses, so their records stay comparable.

## Draw with your trail (normal runs)

Your rocket leaves a glowing energy trail (the last 3.5 seconds of flight). When the trail closes into a shape, or shakes into a zigzag, it triggers a power, and the shape flashes in its colour:

- **Circle: Shield.** Close a round loop (at least about 70 units across; ovals count). For 4 seconds you can't be hurt, and enemy shots that touch the bubble are destroyed. Ready again after 9 seconds.
- **Triangle: Three-Way Strike.** Close a loop with three corners and straight sides. It fires three heavy piercing bolts (straight ahead and 18° up and down), each worth about 4 shots of your gun plus a bonus per wave, each going through up to 5 enemies. Ready again after 5 seconds.
- **Zigzag: Electric Barrier.** Make at least three quick turns of 35+ units (up and down, or back and forth) within about 2 seconds. A lightning wall 240 units tall appears in front of you for 4 seconds: enemy shots that reach it are destroyed, and enemies touching it take damage every second. Ready again after 10 seconds.

How shapes are read: the trail is evened out into 36 points, then the game looks at how much it turns all the way round, where the sharp corners are, how straight the sides between them are and how evenly the loop sits around its centre. A loop that isn't a shape yet stays on the trail, so you can still finish it. Squares, straight lines and small wiggles do nothing, and normal weaving doesn't set anything off by accident. If a shape is still recharging, the rocket says so and nothing fires. The three icons at the top left (under the THREAT badge on phones) show each shape's recharge. Paradox Mode keeps its own gesture powers, and challenges and online games don't have trail shapes.

## Boss armor, weak points and memory (normal runs)

- **Armor plates:** every boss wears armor plates: 2 on a Scout or Warship, 3 on Big and Giant, 4 on Colossal and Titan, 5 on the Behemoth. Each plate has 6% of the boss's hull and a health ring that turns yellow, then red. Shots that hit a plate damage the plate, not the boss. While any plate is left, the boss itself takes only 40% damage, from every weapon.
- **Weak point:** when the last plate breaks ("WEAK POINT EXPOSED"), a glowing core opens on the boss's front. It glows for about 2.6 seconds out of every 4.6, and hits on it while it glows count 2.5 times ("WEAK POINT!"). Below 35% hull the boss makes its last stand: the core opens more often (2.2 of every 3.6 seconds) and its attacks come faster.
- **Changing attacks:** on top of its normal fire, every boss uses counter attacks: Zone Sweep (a wall of shots across one lane, with a flashing warning stripe a second before and a gap to slip through), Predictive Lances (aimed where you're heading), Close-Quarters Burst (a ring of shots) and Hunter Missiles (homing). It picks what fits how you're flying right now, and never uses either of its last two attacks again, so the pattern keeps changing. They come every 5.8 seconds while it's armored, every 4.8 once the weak point is open, and every 3.8 in its last stand.
- **It remembers you:** each boss records how you fought it: the lane you stayed in, how close you came, and which of its attacks hit you. The next boss in the same run opens with a counter to that and says why ("IT REMEMBERS YOU: Zone Sweep - last fight you stayed near the bottom"). Memory resets when a run ends.
- The boss bar shows the plates left ("ARMOR PLATES 3/4"), then whether the weak point is open. Paradox Mode keeps its own adaptive bosses, and challenges and online games keep the classic ones.

## Every monster is different

- **Rolled fresh every time:** each boss and mini-boss gets its own alien name (on its health bar and its arrival card), its own colours (never close to the last monster's) and a mix of mutations that is never the same as the last monster's. The mutations are listed under its name and show on its body.
- **The further you travel, the harder they get:** the Threat level starts at 1 and goes up by one for every 30,000 km you travel in a run (about every 40 seconds at first, sooner later on because you fly faster as the waves climb), up to MAX at threat 15, where every monster is at full strength. A banner announces each new level, and the level shows next to the wave (in a small THREAT badge at the top left on phones).
  - Bosses carry 1 mutation at first, 2 from threat 4, 3 from threat 7 and 4 from threat 10.
  - Mini-bosses have none at first, then 1 from threat 3, 2 from threat 6 and 3 from threat 9.
  - Each level also adds 4% hull, 2.5% fire rate and 1.5% shot speed (at MAX: +56% hull, +35% fire rate, +21% shot speed). This comes on top of the boss size classes and the usual wave scaling.
- **Monsters hit hard:** everything a boss or mini-boss does to you hurts 1.6 times as much as before: its shots and venom, counter attacks, bites, tentacle slams, the laser, lightning strikes, death bursts and ramming into it. On top of that it's 3% more for every threat level after the first (about 2.3 times at MAX). For example, at wave 14 a plain enemy shot does 21, while a boss shot does about 33 at threat 1, 40 at threat 7 and 49 at MAX. Armor upgrades and Shield Plates still reduce it as usual. Challenges and online games keep the old numbers.
- **The 13 mutations:**
  - Armored: takes 30% less damage (steel plates on its back).
  - Swift: moves 35% faster, and its attacks and fire come faster (a monster never fires more than 1.5 times as fast as a classic one).
  - Venomous: every shot poisons you for a couple of seconds.
  - Regenerating: heals 1.2% of its hull a second once you stop hitting it for 2 seconds.
  - Shielded: a blue shield worth a quarter of its hull soaks damage first; it comes back once, 8 seconds after you break it.
  - Berserk: enrages at 75% hull instead of 50%.
  - Swarming: calls in drones every few seconds.
  - Blinking: flickers for half a second, then teleports near your height (never in the middle of a laser, bite or slam).
  - Frozen: its shots chill you, slowing you by 30% for 1.6 seconds.
  - Volatile: half a second after it dies it bursts into a slow ring of bullets.
  - Vampiric: heals 2% of its hull each time one of its shots hits you.
  - Giant: 20% bigger with 30% more hull (never bigger than the screen can hold).
  - Stormcaller: yellow circles appear where you are and lightning strikes them a second later, so fly out of them.
- **Fair play:** every mutation is shown before it matters (on the arrival card, the health bars and the monster itself), lightning and teleports always warn you first, and revives clear any lightning or death bursts that are on the way. Challenges and online games keep the classic monsters, so records and matches stay comparable for everyone.

## Paradox Mode

Tap **Paradox** next to Launch on the menu. The briefing shows your galaxy: standing, AI allies, the current galaxy mission, what the next bosses will be like, and how many forms and planet combos you have found. Paradox is a single-player mode; it is not available in online matches, co-op or challenges.

- **Dual Realities:** PHASE (the purple button, or X on a keyboard) jumps between the Prime and Inverse realities. Only enemies and shots in your reality can hurt you or be hit by you; the rest show as faint shadows. Inverse tints the whole view pink: its enemies have 20% more hull, but your plain shots bend toward them and everything scores 20% more. Phasing just before a shot hits you is a PHASE DODGE: bullet time and bonus energy. Bosses, asteroids and treasure ships live in both realities.
- **Ghost Self:** a translucent echo replays your flight path and fires your gun from 2.4 seconds ago, in the reality you were in then, so where you flew a moment ago still matters.
- **Gesture Powers:** your flight path is the controller. Fly a loop for a **Nova Shield**, shake up and down for a **Lightning Storm**, wiggle left and right for a **Cosmic Vortex**. Each costs Paradox energy (the bar under the reality badge), which fills slowly as you fly, faster in Inverse, and with every kill.
- **Living Planets:** enemies sometimes drop small worlds (Ember, Frost, Volt, Void, Terra). Up to three orbit your rocket; a fourth replaces the oldest. Pairs combine into named effects (Steam Burst, Plasma Storm, Thunder Glacier, Dark Eclipse and more), and three different worlds make Cosmic Harmony: every shot pierces and hits harder.
- **Evolution:** use three different powers close together (phase, gestures, your ghost scoring kills, planets) and the rocket transforms for 12 seconds: Chrono Phantom, Storm Titan, Void Leviathan, Solar Seraph, Nova Ascendant, or Paradox Prime, which hits both realities at once and doubles your score.
- **Adaptive bosses:** Paradox bosses have 30% more hull than normal ones and an adaptive shield that soaks up most damage beyond 7% of their hull per second, so even a fully powered rocket gets a real duel (weaker rockets are never slowed by it). They read how you have been flying all run: camping in one band brings a Zone Sweep across it, hanging back brings Hunter Missiles, pushing up close brings a Close-Quarters Burst, dodging up and down brings Predictive Lances, and phasing a lot brings a Reality Echo in both realities. They never use the same counter twice in a row, and they remember the counters that worked on you, so the next boss opens with one ("it remembers you from before"). A Paradox boss also anchors itself in one reality at a time and shifts every few seconds (its halo and health bar show which): only shots from that reality hurt it, so phase to follow it. Ally ships, gestures and Paradox Prime reach it from anywhere.
- **Changing galaxy:** every 4 waves a crossroads opens and the enemies hold off. Fly into one of the two portals to choose, or let it close. Choices are saved and change later runs: rescuing a colony gives you an AI ally ship (up to two, clearly labelled AI ALLY), raiding it pays coins, a star's fate changes which worlds drop, the hive's fate makes the next boss merciful (weaker) or vengeful (tougher, faster, more loot), a rift changes your ghost or lets enemies cross realities, and a beacon starts a galaxy mission: rescue 3 survivor pods, or destroy 40 enemies from the Inverse reality, for 1,500 coins. Your choices also set your galaxy standing, from Dread Raider to Legend of the Galaxy.
- **Fair play:** everything in Paradox is earned by playing. There are no timers to wait out and nothing to buy, the ally ships are computer-controlled and say so, and the galaxy is saved on your device with the rest of your progress.

## Star Pass (subscription)

One monthly subscription that **unlocks everything**:

- **Every skin, gun and ship in the game** the moment you subscribe, including the coin-shop items you have not bought yet and the three Mythic challenge skins. Nothing is left to grind for except upgrades (those still level up with coins, and the pass gives far more coins).
- **Premium collection of 25 Celestial skins** that only subscribers can fly: Celestial Seraph (golden halo), Black Sun (eclipse corona), Nebula Leviathan (living nebula hull), Prism Phantom (rainbow crystal), Cyber Ronin (moving circuit lines, glitch trail), Thunder Titan (lightning), Frost Wyrm (ice), Inferno King (fire), Sakura Spirit (orbiting petals, petal trail), Shadow Reaper (void cracks, shadow trail), Diamond Sovereign (rotating diamond aura), Galaxy Rider (galaxy hull), Toxic Overlord (acid circuits), Chroma King (cycles through every color), Hologram Ghost (flickering hologram with scan lines), Magma Behemoth (lava cracks and molten embers), Planet Keeper (three tiny planets orbit the ship), Zodiac Oracle (constellations and a comet trail), Comet Chaser (long comet tail), Candy Rocket (confetti trail), Emerald Empress (golden halo), Abyss Kraken (teal abyss cracks), Solar Phoenix (eclipse corona), Neon Samurai (hot neon outline) and Ruby Monarch (red fire veins).
- **The Star Armory:** 100 more guns with 10 new kinds of ammo (see Guns above).
- **7 exclusive guns:** Singularity Cannon (mini black holes), Prism Lance (splits into rainbow rays), Starfall (meteors on the nearest enemy), Nova Bomb (huge expanding shockwave), Star Boomerang (a blade that cuts going out and coming back), Gatling Laser (twin barrels that spin up the longer you fire) and Storm Cloud (a thundercloud that drifts forward zapping everything nearby).
- **15 premium abilities:** Unlock everything, Star Armory, Second Chance (one revive per run), Coin Booster (+50% coins from runs, challenges and missions), a 500-coin Daily Star Chest, Launch Boost (Power 2 and a shield at the start of every run), Pilot Magnet (power-ups and fuel cells fly to you from far away), a VIP Crown next to your name on the scoreboard, and:
  - **Elite Upgrades:** the free upgrades you get during a run are more often Epic or Legendary, and the first one is always Epic or better.
  - **Guardian Nova:** when your hull drops below 30%, a star blast wipes out enemy fire and hits every enemy on screen (once per wave).
  - **Double XP:** every run earns twice the pilot XP.
  - **Surge Master:** Chrono Surge starts every run half charged and lasts 1 second longer.
  - **Quick Dash:** your dash recharges 35% faster.
  - **Deep Scanner:** discoveries turn up about 40% more often, with better odds of rare ones.
  - **Premium Wheel:** two free spins every day, and coin prizes are doubled.

  The abilities that change a fight (Second Chance, Launch Boost, Guardian Nova, Surge Master, Quick Dash and Deep Scanner) work in normal runs, not in challenges, online matches or local co-op, so those stay fair.

The Hangar shows every exclusive with a live preview, and each locked item has an "Or unlock everything with Star Pass" button. If the subscription ends, anything the player did not buy or win goes back to the defaults; coins, upgrades and their own purchases stay.

There is **no free trial**: the pass only turns on after a real payment through Google Play Billing in the Android app (see `android/STAR_PASS_SETUP.md`). In a browser it can't be bought, and the Subscribe button says so.

## Play On Your Phone

1. Start the server on your computer with `node server.js`.
2. Connect your phone to the same Wi-Fi and open `http://<your-computer-ip>:8767` (for example `http://192.168.1.20:8767`).
3. The game plays sideways (landscape). Held upright, it asks you to turn the phone; "Full screen & rotate" locks it sideways where the browser allows. Installed as an app, it always opens in landscape. In the Android app, set `android:screenOrientation="sensorLandscape"` on the activity in `AndroidManifest.xml`.
4. Touch controls: put your left thumb anywhere on the left side and the joystick appears under it. Hold anywhere on the right side to fire, or use Auto. Dash, Surge and Weapon have their own buttons.
5. Settings has Auto fire, Vibration, Left-handed controls, Full screen and a Graphics option (choose Battery saver on older phones).

### Crash safety

- **The game loop can't freeze.** Each frame books the next one before it runs, so a frame that hits an error is skipped and the game keeps going. If a run keeps failing for about a second and a half, it ends normally with progress saved, and you can play again.
- **Start-up keeps going.** Billing, online play, menu badges and offline install each start on their own, so if one fails the game still opens.
- **Older and stripped-down WebViews.** Missing canvas rounded rectangles (Android System WebView before version 99) are filled in. The game also plays without storage (it just can't save), without sound, vibration, wake lock or WebSocket, and offline. It needs Android System WebView 85 or newer (from 2020).
- **The Android app side:** see `android/ANDROID_RELEASE.md` for R8 (Google Play's DEX code optimization numbers) and the WebView crash guards.

### Install it like an app

The game includes a web app manifest, icons and an offline service worker. In Chrome on Android, use the menu and choose "Add to Home screen" (on iPhone: Share, then "Add to Home Screen"). It then opens full screen without the browser bar. Offline play and the install prompt need the game to be served over `https://` (or `localhost`), so use your deployed URL for that. A plain Wi-Fi IP address still works for playing in the browser.

## Server authority

The server runs every online match: movement limits, firing rate, enemies, damage, scores, lives, respawns, starting, host changes and disconnects. Players only send their stick, fire button and emotes. The same rules (`arena-core.js`) run in the host's browser for matches on claude.ai.

### Lost connections

A player whose connection drops without closing the game (signal lost, phone put to sleep) doesn't leave a frozen ship behind:

- On the server, a player in a match who sends nothing for 6 seconds counts as disconnected. A PvP match then pauses and holds their seat for 10 seconds so they can reconnect; if they don't, the other pilot wins with "Your rival left the match". Co-op players are dropped straight away.
- On claude.ai, guests send a small heartbeat every second. The host drops a guest who goes quiet for 10 seconds in a match (30 seconds in the room's lobby).
- Every player's game watches the match: if no update arrives for 8 seconds, it treats the connection as lost. On the server it tries to take its seat back (see Quick Match above). On claude.ai it leaves and says "Lost touch with the host". Either way it then reconnects, and the player can rejoin with the room code.
- Closing the game in a match ends it straight away for the other side.
