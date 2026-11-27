# Royale Wheel upgrade (November 2026)

The existing Royale Wheel was upgraded in place. No new wheel, no prize
removed, no change to prices, purchases, player progress, package name,
multiplayer or production settings. Git tag `pre-royale-upgrade` marks the
state before the upgrade.

## What the wheel already did (kept as it was)

- The server takes the diamonds and picks every prize (`server-wallet.js`,
  `Econ.royalePick`). The phone only shows the result.
- An item you already own leaves the wheel, so it can't be won twice.
- The odds of every prize are listed in the wheel window.
- A pity counter guarantees the grand prize; there is a free daily spin,
  milestones (Royal Fortune) and the Token Exchange.
- Every spin is written to the signed ledger.

## Files changed

| File | Change |
|---|---|
| `economy-core.js` | 10 Legendary rockets added to the prize list and the Token Exchange; `royaleRarity()`; `ROCKET_COLLECTION`; the token weight raised so the overall chance of an exclusive stays the same (11.1% a spin) |
| `security-core.js` | The 10 rockets listed as Royale-only (the Star Pass doesn't unlock them) |
| `server-wallet.js` | Spin ids (a retried spin isn't charged twice); reward history (last 40 batches) |
| `server.js` | Passes the spin id; returns history |
| `game.js` | The 10 rockets (body, engine, idle animation, firing signature, trail); the redesigned wheel; the showcase reveal with Equip / View; rarity everywhere; collection and history panels; spin ids with automatic retry |
| `index.html`, `styles.css` | Rarity legend, collection, history, showcase layout, rarity looks |
| `wallet.test.js` | 2 new tests (spin-id replay, collection odds) |

## New features

- **Legendary Rocket Collection:** Plasma, Inferno, Phantom, Celestial, Venom,
  Shadow, Solar, Frost, Alien and Galaxy. Each has its own:
  - body frame and skin effect, wings or pet;
  - engine (plasma rings, fire tongues, ghost wisps, starlight, venom drops,
    dark smoke, solar blaze, ice shards, tractor rings, stars);
  - idle animation (orbiting plasma orbs, rising embers, spectral echo, star
    ring, venom drips, shadow tendrils, solar flares, circling ice, saucer
    lights, a turning galaxy);
  - effect on every shot, trail, kill effect and reveal colour.
- **Rarity:** Common, Rare, Epic, Legendary and Mythic (Cosmic counts as
  Mythic). Each has its own colour on the wheel rim, the prize list, results
  and the reveal. The rarity of a prize follows its real odds.
- **Wheel:**
  - gold 3D bezel and glass gloss;
  - prize-type colours with glowing rarity bands;
  - a slow idle turn with breathing rim lights;
  - a light chase while spinning;
  - the slice under the pointer lights up;
  - the pointer kicks on every tick;
  - the won slice pulses;
  - a gold jackpot flash and lights on Legendary or Mythic wins.
- **Showcase reveal:** the rocket assembles out of light, locks with a flash,
  its engines ignite and it turns on a ring of light, with its name and
  rarity. **Equip** and **View in Hangar** buttons (only for items you own).
- **Collection panel:** 0/10 progress with 3, 6 and 10 markers. Tap an owned
  rocket to equip it. A one-time celebration when all ten are collected.
- **Your recent spins:** the last 10 batches from the server, with the best
  prize of each.
- **Rarity legend:** the chance of each rarity on your next spin.

## Fairness and security

- **Unchanged:** the server picks every prize, items you own are never
  duplicated, every prize's odds are shown, and the chance of an exclusive is
  the same as before.
- **New, spin ids:** each spin sends a random id. If the reply is lost (a bad
  connection), the phone asks again with the same id. The server returns the
  same prizes and doesn't take diamonds again. The last 6 ids per player are
  kept.
- **New, history:** reward history is stored on the server (last 40 batches),
  not on the phone.
- **Double taps:** the spin buttons stay locked while a spin is running, as
  before.
- **Rocket odds:** each Legendary rocket is about 1 spin in 1,285. That is
  rarer than other exclusives and more common than Mythic, and it is shown in
  the odds list. Rockets can also be traded for 120 Royale Tokens.

## Performance

- The wheel only animates while its window is open, and it stays still on
  low quality.
- The rockets' extra engine details follow the game's quality setting.
- The showcase stops drawing when it closes.

## Tests run

- `npm test`: all suites pass, including the 2 new ones (a lost reply is
  retried with the same id and charged once; collection odds and no
  duplicates).
- In a browser, against a real local server and a fake Google Play
  (`royale2.js`), 5 runs in a row:
  - buy diamonds;
  - spin with the first reply lost on purpose: the same spin id was sent
    twice, and diamonds 600 → 540 (charged once, 1 spin counted);
  - a 10+1 batch;
  - history, rarity labels, the Legendary showcase, Equip and View in
    Hangar.
- The existing Royale test (18/18), layout, crash hunt, store, ads, login and
  the other regression suites.
- All 163 guns played and all 50 languages loaded with no errors.
- One note: the existing Store browser test failed once (its packs didn't
  appear in time) in the full run, then passed 3 out of 3 on its own. My new
  Royale test had the same kind of failure until it waited for the window to
  open: the test's tap on the menu chip sometimes lands while the menu is
  still settling. That points to test timing, not the game, but it isn't
  proven.

## Not done or not tested

- New sounds: the wheel uses the game's existing sounds (tick, title hit,
  victory, thunder). No new sound files were made.
- Not tested on a real Android phone or with real Google Play purchases.
- Themed events, optional challenges, collection milestone prizes, badges,
  profile decorations and engine skins sold separately weren't added. Prizes
  for milestones would need new server rewards and a decision about what
  they give.
- The new on-screen text is English in the other languages until translated.
