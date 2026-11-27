# Beat Battle: the music-powered combat system

Star Defender is an HTML5 canvas game in plain JavaScript (no Unity or other
engine). It runs in an Android WebView, on the web and on claude.ai. The music
is **made live by the game's own synthesizer** (Web Audio API). There are no
music files, so there is nothing to license, and nothing goes missing.

## What the player gets

| Feature | Where | How it works |
|---|---|---|
| **Music styles** | Settings > ♪ Music & Beat | Six original tracks: *Rocket Party* (arcade pop), *Masala Dhol* (bhangra), *Mirrorball Rush* (disco funk), *Midnight Drift* (phonk), *Neon Overdrive* (EDM), *Boss Brawl* (boss battles). **Auto mix** plays the run songs in turn. Bosses always get Boss Brawl. |
| **Sections and drops** | Every song | Each song follows a hand-made beat map: intro 4 bars, groove 8, build 4 (rising sweep + snare roll), **drop 8** (everything plays, crash), break 4. That is a drop about every minute. Boss Brawl: groove 4, build 4, drop 8. |
| **Smooth changes** | Automatically | Songs change only on a bar line. Volume glides; music dips while a meme clip plays. |
| **Beat Charge** | Meter at the bottom of the screen, OD button | Fills from kills (drone 4, elite 14, boss 25…), damage to bosses and mini-bosses (a whole hull = 35), and rhythm taps (PERFECT +2.5, GREAT +1.2, up to ×2 with a streak). **Capped at 12 per second from all sources.** |
| **Rhythm combos** | Fire button / Space, Dash / Shift | A tap within 75 ms of the beat is PERFECT, within 150 ms GREAT, otherwise MISS. Each beat counts once (mashing does nothing). A MISS breaks the streak; MISS is only shown when it breaks a streak of 2+. Rhythm only fills the meter while you are fighting (hit an enemy in the last 3 s). Moving and shooting work exactly the same if you ignore the beat. |
| **Overdrive** | V key or OD button, when the meter is full | 8 s: +30% damage, +25% fire rate, **Beat Guard** (hits do 40% less, and every beat clears enemy shots within 90 px). The music jumps to its drop, with a shockwave and rainbow trail. Then a 15 s cooldown. The meter is spent; it can't be restarted while running or cooling, and the meter doesn't fill during it. |
| **Music drops** | Arena | A shockwave and light bursts; light beams sweep during drops and Overdrive. |
| **Boss drop barrage** | Boss fights, natural drops only | The boss telegraphs for a full bar (4 beats, countdown shown) with **two green SAFE lanes**, then fires two slow rings (165 px/s) with those lanes open. Never during the boss's entrance and never from an Overdrive drop. |
| **Disco arena** | Background | Edge lights pulse on every beat in the track's colours (Disco: magenta/gold/cyan/green; Phonk: purple/red; EDM: cyan/blue). Beams appear during drops. |
| **Settings** (saved on the phone) | Music & Beat screen | Track, Play/Pause preview, music volume, effects volume, beat timing offset (−200…+200 ms for Bluetooth), Music on, Beat Battle on/off, Reduced flashing. The pause screen has a Music on/off button. Graphics > Battery saver turns off beams and extra particles. |

| **Beat notes** | On the Beat meter | Notes slide in from both ends of the meter and meet at the ◇ in the middle on the beat. Bar starts are taller and coloured. The ◇ lights up in the grade's colour when you tap. With a playlist song, the notes are that song's own beats (not a guess). |
| **Ring on Fire** | Touch screens | A ring closes in on the Fire button and lands on it on the beat. Settings: "Beat notes (and the ring on Fire)" turns both off. |
| **Groove** | Rhythm taps | 4 taps in a row on the beat (PERFECT or GREAT) start GROOVE: kills score ×1.5 while you keep tapping on the beat. It ends about 2 beats after your last good tap, or at once on a MISS. Solo runs only, never online. |
| **The arena hears the song** | Background | The music goes through an analyser (Web Audio `AnalyserNode`), so the game reacts to the real sound: an equalizer along the bottom (and faintly the top), the edge lights and the bounce follow the real kick drum, and the stars rush forward on every kick. Measured on "Tere Liye": 13 kicks found in 13 beats. Battery saver turns off the equalizer; Reduced flashing tones everything down. |
| **Monsters dance** | Enemies | Ordinary enemies squash on every beat (bosses and mini-bosses only a little), their glow and their shots flare, and your rocket's engine flares. Only the drawing changes: hitboxes stay the same. |

Beat Battle is for normal solo runs. Challenges keep their own rules.

## Online matches (Quick Match 1v1, rooms)

The server (or the room host's browser) runs the match simulation in
`arena-core.js`. **It is the only authority** for Beat Charge, Overdrive,
damage and cooldowns:

- The meter fills from hits and kills **the server sees**: 0.35 per point of
  damage dealt to the rival, 0.25 per hit on an enemy, kills 6–30. It is capped
  at 14 per second.
- A client only sends "o" (asking for Overdrive) with its input. The server
  starts Overdrive only if that pilot's meter is full and they are not running
  or cooling down: 7 s, ×1.3 damage, ×1.25 fire rate, 40% less damage taken,
  then a 14 s cooldown. Everyone sees it (an event in the snapshot).
- **Rhythm taps give no charge online.** PERFECT/GREAT still show, but only as
  feedback, so nobody's own audio timing decides anything.
- **One timeline:** the server picks the song from the room code when a match
  starts and runs a match music clock (`mt`), which keeps running through round
  breaks. Every snapshot carries the song and the clock. Clients smooth the clock
  over many snapshots and snap their music to it if they drift more than about
  70 ms. That also covers late joining and reconnecting, because the position
  always comes from the server. Measured in a test: two clients 4 ms apart.
- **Limit:** online gameplay events are never tied to the beat, because network
  delay and jitter (tens of milliseconds) are too big for fair beat-exact
  judging. So drops online are visual only, and there are no boss drop attacks
  online. Snapshots stay backward compatible: old clients ignore the new fields.

## Files

| File | |
|---|---|
| `beat-core.js` | **New.** Shared rules: timing windows, charge caps, rhythm-once-per-beat, Overdrive start/tick/cooldown, beat maps (sections), the online song pick. Pure logic, used by the game and by the online simulation. |
| `beat-core.test.js` | **New.** 19 tests (5 on finding the beat of uploaded songs), including the online authority (no Overdrive without a full meter, per-second cap, boost/guard/cooldown, snapshot fields, clock through round breaks, bot). |
| `arena-core.js` | Beat Charge / Overdrive per pilot, the `o` input, the match song and music clock, snapshot fields (charge, od, cooldown, `mt`, `ms`), the practice bot uses Overdrive. |
| `game.js` | Three new songs (disco, phonk, EDM) and sections in the synth; the music clock with beat ring buffer and the OnBeat / OnMeasure / OnSectionChange / OnMusicDrop events; Beat Charge, rhythm, Overdrive, Beat Guard, boss drop barrage; disco arena lights; HUD meter; online sync; the Music & Beat screen; the effects-volume bus; audio pauses when the app goes to the background. |
| `multiplayer-client.js` | Sends the `o` flag (server and room-host modes). |
| `server.js` | Serves `beat-core.js`. |
| `index.html`, `styles.css` | The Music & Beat screen, the OD button, the pause-screen music button. |
| `sw.js`, `tools/build-android-assets.js`, `package.json` | The new file in the offline cache, the Android build and the tests. |

## Your playlist (the player's own songs)

**Settings > 🎵 Upload your playlist** (also in ♪ Music & Beat): **＋ Add songs**
opens the phone's file picker (MP3, M4A/AAC, OGG/Opus, WAV, FLAC, whatever
the phone can play). The limits are 15 songs, 40 MB and 15 minutes per song.

- **The beat is found once, when a song is added** (`beat-core.js`
  `analyzeSongAsync`, a few seconds for a 4-minute song, with the progress
  shown in the list):
  1. an onset envelope, with the bass counted extra;
  2. the tempo, from autocorrelation scored at the beat and at its doubles and
     halves, so a syncopated kick doesn't fool it;
  3. every beat's time, from a dynamic-programming beat tracker that follows
     the song if it drifts;
  4. the downbeat (the strongest bass);
  5. a beat map from the loudness of each bar. Loud stretches are drops, the 2
     bars before them are the build, quiet bars are breaks.

  A song with no clear beat gets a steady 120 BPM, and the list says so.
- **Playing:** the songs play one after another, gapless (the next song is
  decoded 25 s before the end), in order or shuffled, with ⏭ Next song. The
  beat clock follows **the song's own beats**, so PERFECT/GREAT, Beat Charge,
  the arena lights, the drops and the boss drop barrages all follow the music.
  Overdrive can't jump the song, so the next bar is treated as a drop for the
  arena. The playlist keeps playing between runs and in menus. If music is off,
  the beat continues silently.
- **The game moves to the beat** (Settings: "Game moves to the beat", on by
  default). Ordinary enemies fire on the beat or the half beat (measured in a
  test: a median of 4 ms from the beat you hear; 72 ms with the setting off,
  which is random), new enemies arrive on the beat, the camera kicks on every
  beat, harder on the first beat of a bar, and the arena lights get stronger in
  the song's loud parts. Bosses and elites keep their own attack patterns. An
  enemy never waits more than 0.7 s for a beat, so difficulty is unchanged.
- **The beat finder** (version 2): spectral flux (a 512-point FFT, weighted
  towards the bass) fused with the loudness envelope, then the same tempo and
  beat-tracking steps. A check moves the grid half a beat if the bass is
  clearly stronger between the found beats. Songs analysed by the old version
  are redone automatically when the playlist loads.
- **Fixing a song's beat by hand.** Each song in the list has **Beat ×2**
  (it was found at half speed), **Beat ÷2** (found at double speed) and
  **Shift ½** (it is on the off-beat), plus **↺ As found** to undo. The fix is
  worked out from the first analysis (`beat-core.js` `fixBeats`), so it can
  always be undone, and it is saved with the song. A song playing right now
  switches to the fixed beats at once. **Tick on every beat it found** plays a
  click on each beat in the Music & Beat screen (not in a run), to check by ear.
- **Stored on the phone only** (IndexedDB, with Cache Storage as a second
  place), never uploaded. After saving, the game reads the song back to be
  sure, asks the browser to keep the storage, and the list shows "saved on this
  device ✓". If storage is blocked (some embedded browsers), the songs work
  until the game is closed, and the list says so.
- **Online matches** use the match song, so both pilots hear the same beat.
  The playlist comes back after the match.
- **Android:** a WebView shows no file picker unless the app handles it.
  `android/MainActivity.kt` now does (`onShowFileChooser` → the system picker
  for audio). If the picker opens but songs don't arrive on a particular phone,
  set `s.allowContentAccess = true` in `MainActivity.kt` (the picked songs come
  in as `content://` files). This was not tried on a device.

## Adding licensed music files later (optional)

The system does not need audio files. If you want real recorded tracks:

1. Put the file in `sounds/` (for example `sounds/track-neon.mp3`) and add it to
   `CORE` in `sw.js` and to `COPY` in `tools/build-android-assets.js`.
2. Give the song in `FUN_SONGS` (game.js) its exact `bpm`, the beat map in
   `sections` (bars per section, measured from the file) and a `file` field.
3. Play it from `updateMusic` with an `AudioBufferSourceNode` started on a
   scheduled bar line, and keep pushing beats from the same clock. Beat
   detection then comes from your hand-made beat map, not from analysing the audio.

Only use music you have a licence for.

## Test it

- `npm test` runs all Node suites (including `beat-core.test.js`).
- Browser checks run in Chromium: tempo, cap, rhythm, Overdrive, guard, barrage
  lanes, settings saving, music-off silent clock, reduced flashing, frame rate,
  and online two-client sync and server authority.
- On a phone: Settings > ♪ Music & Beat, press Play to hear each track. In a run,
  tap Fire on the beat and watch for PERFECT/GREAT above the meter. Fill the
  meter and tap OD, and the music drops. At wave 5, wait for a drop in the boss
  fight: the green SAFE lanes appear 4 beats before the barrage. With Bluetooth
  headphones, move Beat timing to the right until PERFECT feels right.
