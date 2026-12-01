// Rocket Guardian story mode: Captain Nova's story, one chapter a day.
// Season 1, "The Silent Signal": 7 chapters. Chapter 1 is open from the
// start; each next chapter opens on the next calendar day after you finish
// the one before it (a missed day costs nothing: the chapter just waits).
// A chapter = an intro scene, a run with one goal and story beats over the
// radio, then an outro scene that ends on a cliffhanger.
// Runs inside extras.js's run (window.RGX); progress is kept on the phone.
(function () {
  "use strict";
  const XC = window.RGExtrasCore;
  if (!XC) return;
  const host = () => window.RGXHost || null;
  const $ = (id) => document.getElementById(id);
  const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);
  const say = (text, mood) => window.RGX && window.RGX.say(text, { prio: 3, force: true, mood: mood || "calm", story: true });

  // ---------------------------------------------------------------------------
  // The story
  // who: nova | signal | raju | hive | orion
  // goal: kills n | survive s | stalkers n | cargo n | boss {...}
  // beats: [when, line, mood]; when = seconds into the run, "p0.5" = half the
  // goal done, "boss" = the boss arrives, "boss50" = the boss at half health
  // ---------------------------------------------------------------------------
  const CHAPTERS = [
    {
      title: "First Light",
      tag: "A signal no one can explain",
      goal: { type: "kills", n: 25, text: "Clear the approach lane" },
      intro: [
        ["nova", "Morning, pilot. Coffee's terrible, radar's worse, and something past Sector 9 keeps pinging us."],
        ["nova", "Every night at 03:17, the same signal. No ship. No station. Just... a voice."],
        ["signal", "...guardian... can you hear... turn ba—"],
        ["nova", "Command says it's static. Command also said the Hive was 'not a threat'. So."],
        ["nova", "Clear the drones off the approach lane and get me close enough to record it properly. Twenty-five kills. Easy."]
      ],
      beats: [[8, "Lane's busy today. Somebody doesn't want us out here."], ["p0.5", "Halfway. The signal's getting louder... and it's on OUR frequency."], ["p0.85", "Almost there. Keep them off me while I tune in."]],
      done: "That's the lane clear. Recording... now.",
      outro: [
        ["signal", "...Guardian. Turn back. Whatever you do... don't follow the white ship."],
        ["nova", "Okay. That's not static."],
        ["nova", "Pilot... I ran a voice match on the recording."],
        ["nova", "It's YOUR voice."]
      ],
      hook: "Who sent a message in your voice?"
    },
    {
      title: "Echo",
      tag: "Into the asteroid storm",
      goal: { type: "survive", n: 90, text: "Survive while Nova triangulates" },
      intro: [
        ["nova", "I didn't sleep. I played that recording four hundred times. It's you. Same voice. Same habit of saying 'easy' right before things get hard."],
        ["nova", "The signal came from inside an asteroid storm. We're going in."],
        ["nova", "No heroics. Survive ninety seconds while I triangulate."]
      ],
      beats: [[10, "Storm's thick. Stay sharp."], [32, "Triangulating... the source isn't fixed. It's moving."], [56, "It's moving TOWARD us."], [80, "Ten more seconds!"]],
      done: "Got it! Triangulation locked.",
      outro: [
        ["nova", "This is weird. The Hive ships out there... they're not attacking the station."],
        ["nova", "They're running. Every single one is flying AWAY from the signal."],
        ["nova", "Whatever is out there, pilot... the monsters are scared of it."]
      ],
      hook: "What scares a fleet of monsters?"
    },
    {
      title: "Night Shift",
      tag: "Hunt the Night Stalkers",
      goal: { type: "stalkers", n: 3, text: "Take down Night Stalkers" },
      intro: [
        ["nova", "New plan. Night Stalkers fly the deep routes. If anything has seen the source, it's them."],
        ["nova", "Their black boxes keep flight logs. Shoot down three and I'll pull the data."],
        ["nova", "They cloak. They bite. Try not to let them do either."]
      ],
      beats: [[5, "Contact. Stalker on scope: the cloaked one with red eyes."], ["p0.34", "One black box. Reading it now..."], ["p0.67", "Two. These logs all end at the same coordinates."]],
      done: "Three! Downloading the logs...",
      outro: [
        ["nova", "The coordinates point to a wreck. Registration... RG-07."],
        ["nova", "RG-07 was the Orion. My brother's ship."],
        ["nova", "It vanished three years ago. They told me there was nothing left."],
        ["nova", "Pilot... the flight log has an entry from LAST WEEK."]
      ],
      hook: "Is Orion still alive?"
    },
    {
      title: "The Smuggler",
      tag: "A deal with Raju-bhai",
      goal: { type: "cargo", n: 4, text: "Crack open cargo ships" },
      intro: [
        ["nova", "Command won't fund a trip to a ghost ship. So we do this the other way."],
        ["raju", "Arre, Captain Nova! Long time! You want to go to the Dead Zone? That costs money, madam."],
        ["nova", "Raju runs fuel through the outer belt. He's a crook. He's also the only one who flies there."],
        ["raju", "Four cargo ships cross the lane today. Crack them open, keep the cargo, I give you the route. Deal?"],
        ["nova", "...Deal. You heard the man, pilot. Four cargo ships."]
      ],
      beats: [[6, "Raju's cargo runners carry gold. Hit them before they're gone."], ["p0.5", "Two down. I can hear Raju counting money from here."], ["p0.75", "One more!"]],
      done: "That's four. Raju, the route. Now.",
      outro: [
        ["raju", "Okay, okay, a deal is a deal. The route is in your computer."],
        ["raju", "But Captain... I have seen the white ship. It doesn't fly like a man any more."],
        ["raju", "The Hive put something inside it. Your brother is not flying that ship. That ship is flying HIM."],
        ["nova", "...Thanks, Raju."]
      ],
      hook: "Who controls the white ship?"
    },
    {
      title: "Hive Mother",
      tag: "The one who holds the leash",
      goal: { type: "boss", body: "carrier", name: "Mother Vex", size: 1, hue: 0, traits: ["spawner"], text: "Defeat Mother Vex" },
      intro: [
        ["nova", "The route runs through a nest. A Hive Mother sits right on top of it. Mother Vex."],
        ["nova", "She's the one who rewires captured ships. If anyone put a leash on Orion, it's her."],
        ["nova", "Clear the guards. And when she shows up... make it personal."]
      ],
      beats: [[5, "Nest guards incoming."], ["boss", "Big signature rising. Here she comes!"], ["boss50", "She's hurt! Keep the pressure on!"]],
      done: "Mother Vex is down!",
      outro: [
        ["hive", "Little... guardian. You think... I made him?"],
        ["hive", "I only obeyed. HE is coming. The one in the white ship."],
        ["hive", "And he... remembers... his sister."],
        ["nova", "...He remembers me."]
      ],
      hook: "The white ship is coming."
    },
    {
      title: "Hold the Line",
      tag: "Evacuate the station",
      goal: { type: "survive", n: 120, text: "Hold the line during the evacuation", heavy: true },
      intro: [
        ["nova", "Long-range radar just lit up. A fleet is heading for the station. Hundreds of ships."],
        ["nova", "At the back of it... a white ship. RG-07. Orion."],
        ["nova", "The station has no shields. You're the shield. Hold the line for two minutes while we evacuate."]
      ],
      beats: [[10, "First wave hitting the lane!"], [40, "Evacuation at forty percent. You're doing great."], [70, "Seventy percent! Don't let them through!"], [100, "Last shuttles launching... twenty more seconds!"]],
      done: "Everyone's out! You held the line!",
      outro: [
        ["orion", "Hello, little sister."],
        ["nova", "Orion?! Orion, it's me! Come home!"],
        ["orion", "Home is gone, Nova. There is only the Signal now. You'll hear it too."],
        ["orion", "Send your pilot. I want to meet the one who has been killing my children."]
      ],
      hook: "Orion wants a duel."
    },
    {
      title: "Orion",
      tag: "Bring him home",
      goal: { type: "boss", body: "titan", name: "Orion RG-07", size: 2, hue: 200, traits: ["shielded", "berserk"], text: "Defeat Orion" },
      intro: [
        ["nova", "This is it. He's waiting at the edge of Sector 9."],
        ["nova", "Pilot... aim for the Hive armour, not the cockpit. If there's any of my brother left in there, I want him back."],
        ["nova", "And if there isn't... do what you have to."]
      ],
      beats: [[6, "Escorts first. Stay calm."], ["boss", "There he is. Orion."], ["boss50", "His armour's cracking! I can see the cockpit!"]],
      done: "Orion's down! The armour's gone... I've got a life signal!",
      outro: [
        ["orion", "...Nova? Where... where am I?"],
        ["nova", "Orion! You're safe. You're coming home."],
        ["orion", "No. Listen. The Signal... it was never a distress call."],
        ["orion", "It was an INVITATION. Something out there has been calling us for years."],
        ["orion", "And your pilot's voice is in it... because your pilot already ANSWERED."],
        ["nova", "...Pilot? What is he talking about?"]
      ],
      hook: "End of Season 1. The story continues in Season 2."
    },
    // ------------------------------------------------------------------ Season 2
    {
      season: 2,
      title: "Dark Water",
      tag: "Sensors dead. Fly blind.",
      goal: { type: "dark", n: 20, text: "Fight in total darkness" },
      intro: [
        ["nova", "Orion's in the med bay. He keeps saying one word in his sleep: 'Answer.'"],
        ["nova", "Meanwhile a whole fleet went dark in the Abyss sector. No lights. No sensors. Nothing."],
        ["nova", "Our sensors die in there too. You'll only see what's right next to you. I'll ping sonar when I can."],
        ["nova", "Twenty kills in the dark. Watch for the sonar pulse: it shows you everything for a moment."]
      ],
      beats: [[6, "Sonar ping... contacts everywhere."], ["p0.5", "Halfway. Something big just moved under us."], ["p0.9", "Almost out. Don't look back."]],
      done: "We're out of the dark!",
      outro: [
        ["nova", "Pilot, the sonar caught a shape down there. Too big for a ship. Too regular for a rock."],
        ["signal", "...you came closer. good. come closer."],
        ["nova", "It's not a recording any more. It's talking BACK."]
      ],
      hook: "The Signal is awake."
    },
    {
      season: 2,
      title: "Cargo of Hope",
      tag: "Escort the refugee shuttle",
      goal: { type: "escort", n: 60, text: "Keep the shuttle alive" },
      intro: [
        ["nova", "Kepler colony is evacuating. Everyone there has the same dream: a white door in space, opening."],
        ["raju", "Captain! My cousin is on that shuttle! Fifty families! The Hive is diving at it like crazy!"],
        ["nova", "The shuttle needs sixty seconds to charge its jump drive. Divers will go for IT, not you."],
        ["nova", "Shoot the divers before they reach it. If the shuttle goes, the mission goes with it."]
      ],
      beats: [[5, "Divers incoming! They're heading straight for the shuttle!"], [30, "Jump drive at fifty percent!"], [50, "Ten seconds! Hold!"]],
      done: "Jump! They made it!",
      outro: [
        ["raju", "Captain... thank you. My cousin says the drones weren't attacking. They were trying to STOP the shuttle."],
        ["nova", "Stop it from what?"],
        ["raju", "From flying into the white door. Everyone on board wanted to. Even the children."]
      ],
      hook: "Something is calling people in."
    },
    {
      season: 2,
      title: "Event Horizon",
      tag: "Fight the pull of a black hole",
      goal: { type: "gravity", n: 75, text: "Resist the black hole" },
      intro: [
        ["nova", "The white door has coordinates. It sits right next to a black hole."],
        ["nova", "Of course it does."],
        ["nova", "The pull is strong. Fly AGAINST it and survive seventy-five seconds while I scan the door. Touch the core and you're done."]
      ],
      beats: [[8, "Gravity's dragging you in! Keep pushing away!"], [40, "Scan at fifty percent. The door is... breathing?"], [65, "Ten more seconds!"]],
      done: "Scan complete. Get out of there!",
      outro: [
        ["nova", "The scan's back. The door isn't a door."],
        ["nova", "It's an EYE."],
        ["orion", "Nova. I remember now. I looked into it. And it looked into me."]
      ],
      hook: "What is watching from the black hole?"
    },
    {
      season: 2,
      title: "Breadcrumbs",
      tag: "Collect the Signal's data cores",
      goal: { type: "cores", n: 8, text: "Fly through data cores" },
      intro: [
        ["orion", "When it had me, it hid pieces of itself in my ship. Data cores. They drifted out when you freed me."],
        ["orion", "Collect eight. They're the only map of what it is."],
        ["nova", "Fly THROUGH the glowing cores. Miss too many and they're gone for good."]
      ],
      beats: [[5, "First core on scope. Blue glow: fly into it."], ["p0.5", "Four cores. The data is... a list of names."], ["p0.875", "One more!"]],
      done: "All eight! Decoding...",
      outro: [
        ["nova", "It's a list of everyone who ever heard the signal. Pilots. Colonists. Orion."],
        ["nova", "The last name on the list is yours, pilot."],
        ["nova", "And the date next to it... is TOMORROW."]
      ],
      hook: "Why is your name on the list?"
    },
    {
      season: 2,
      title: "Minefield",
      tag: "Thousands of mines, one way through",
      goal: { type: "mines", n: 60, text: "Cross the minefield" },
      intro: [
        ["nova", "Command finally believes us. They're sending a strike team to the eye."],
        ["nova", "Problem: the Hive mined the whole route. Thousands of mines."],
        ["nova", "Lead them through: survive sixty seconds. Shoot the mines, or dodge them. You can't shoot them all."]
      ],
      beats: [[6, "Mines ahead! Touch one and it blows."], [30, "Halfway through the field."], [52, "I can see open space!"]],
      done: "Clear! The strike team is right behind you.",
      outro: [
        ["nova", "Pilot... the strike team just turned around. All of them. They're flying INTO the eye."],
        ["nova", "They stopped answering. They're humming. All of them, the same tune."],
        ["signal", "...not long now, guardian. you will hum too."]
      ],
      hook: "The strike team is gone."
    },
    {
      season: 2,
      title: "Blitz",
      tag: "45 kills. 60 seconds. Go.",
      goal: { type: "blitz", n: 45, s: 60, text: "Break the swarm", heavy: true },
      intro: [
        ["nova", "Last chance before the eye opens all the way. The swarm guarding it is huge."],
        ["orion", "Thin the swarm and I can fly a beacon into the eye and blind it. Give me a gap."],
        ["nova", "Forty-five kills in sixty seconds. Fast. FAST."]
      ],
      beats: [[4, "Go go go!"], [30, "Thirty seconds left! Keep the pressure on!"], ["p0.8", "Almost there!"], [50, "Ten seconds!"]],
      done: "Gap open! Orion, GO!",
      outro: [
        ["orion", "Beacon's in! The eye is... closing..."],
        ["nova", "We did it! It's—"],
        ["signal", "...no. you did exactly what I wanted."],
        ["nova", "Pilot, something is coming OUT."]
      ],
      hook: "Something is coming out of the eye."
    },
    {
      season: 2,
      title: "Echo",
      tag: "Face the copy of yourself",
      goal: { type: "boss", body: "phoenix", name: "ECHO", size: 3, hue: 260, traits: ["blink", "storm"], text: "Defeat Echo" },
      intro: [
        ["nova", "It took the shape of a ship. YOUR ship, pilot. Same wings. Same guns. Same voice."],
        ["echo", "Hello, guardian. I am Echo. I am what you become when you answer."],
        ["nova", "It's a copy of you. Every move you've made, it learned. Every dodge, every trick."],
        ["nova", "So surprise it."]
      ],
      beats: [[6, "Its escorts first."], ["boss", "There it is. ECHO."], ["boss50", "It's flickering! It can't copy you fast enough!"]],
      done: "Echo's down! It's... smiling?",
      outro: [
        ["echo", "Well flown, guardian. But I was only the echo."],
        ["echo", "The voice that sent me is still coming. And it knows your name."],
        ["nova", "Pilot... look at the radar."],
        ["nova", "That's not a ship. That's a PLANET. And it's moving toward us."]
      ],
      hook: "End of Season 2. Season 3, The Voice, is coming."
    }
  ];
  const SEASONS = { 1: "The Silent Signal", 2: "The Invitation" };
  const WHO = {
    nova: { name: "CAPTAIN NOVA", color: "#69d0ff" },
    signal: { name: "UNKNOWN SIGNAL", color: "#c69bff" },
    raju: { name: "RAJU-BHAI", color: "#ffb347" },
    hive: { name: "MOTHER VEX", color: "#9dff4a" },
    orion: { name: "ORION", color: "#ffffff" },
    echo: { name: "ECHO", color: "#c69bff" }
  };
  const BOSS_FACE = { hive: ["carrier", 0], orion: ["titan", 200], echo: ["phoenix", 260] };

  // ---------------------------------------------------------------------------
  // Progress: save.story.done[i] = the local date chapter i was finished
  // ---------------------------------------------------------------------------
  function S() {
    const h = host();
    const s = h ? h.save : {};
    if (!s.story || typeof s.story !== "object") s.story = { done: {} };
    if (!s.story.done || typeof s.story.done !== "object") s.story.done = {};
    return s.story;
  }
  const today = () => XC.ymd(new Date());
  function testing() {
    try {
      return /\bstory\b/.test(String(localStorage.getItem("rgxTest") || ""));
    } catch {
      return false;
    }
  }
  // done | open | wait (opens tomorrow) | locked
  function state(i) {
    const d = S().done;
    if (d[i]) return "done";
    if (i === 0) return "open";
    const prev = d[i - 1];
    if (!prev) return "locked";
    if (prev >= today() && !testing()) return "wait";
    return "open";
  }
  function untilMidnight() {
    const n = new Date();
    const m = new Date(n.getFullYear(), n.getMonth(), n.getDate() + 1);
    const mins = Math.max(1, Math.round((m - n) / 60000));
    return mins >= 60 ? `${Math.floor(mins / 60)}h ${mins % 60}m` : `${mins}m`;
  }
  function nextOpen() {
    for (let i = 0; i < CHAPTERS.length; i += 1) if (state(i) === "open") return i;
    return -1;
  }

  // ---------------------------------------------------------------------------
  // The chapter run (called from extras.js)
  // ---------------------------------------------------------------------------
  let pending = null;
  function take(special) {
    const p = pending;
    pending = null;
    if (!p || special) return null;
    return { ch: p.ch, n: 0, beats: {}, done: false, failed: "", endAt: 0, boss: null, bossAt: 0, spawnNext: 4, pill: null, objs: [], objNext: 3, ping: 0, pingNext: 2, shuttle: null };
  }
  function goalCount(st) {
    const g = CHAPTERS[st.ch].goal;
    return g.type === "boss" ? 1 : g.n;
  }
  const TIMED = { survive: 1, escort: 1, gravity: 1, mines: 1 };
  function pill(run) {
    let el = $("storyObj");
    if (!el) {
      el = document.createElement("div");
      el.id = "storyObj";
      el.className = "story-obj";
      document.body.appendChild(el);
    }
    const st = run.story;
    const C = CHAPTERS[st.ch];
    const g = C.goal;
    let prog = TIMED[g.type] ? `${Math.min(g.n, Math.floor(run.t))} / ${g.n} s` : g.type === "boss" ? (st.done ? "done" : st.boss ? "engaged" : "incoming") : `${st.n} / ${g.n}`;
    if (g.type === "escort" && st.shuttle) prog += ` · shuttle ${Math.max(0, Math.ceil(st.shuttle.hp))}%`;
    if (g.type === "blitz") prog += ` · ${Math.max(0, Math.ceil(g.s - run.t))} s`;
    const txt = `<b>CH ${st.ch + 1}</b><span>${esc(g.text)}</span><em>${prog}</em>`;
    if (el.dataset.txt !== txt) {
      el.dataset.txt = txt;
      el.innerHTML = txt;
    }
    el.classList.toggle("ok", st.done);
    el.classList.toggle("bad", Boolean(st.failed) || (g.type === "escort" && st.shuttle && st.shuttle.hp < 35) || (g.type === "blitz" && g.s - run.t < 10 && !st.done));
    el.hidden = false;
  }
  function hidePill() {
    const el = $("storyObj");
    if (el) el.hidden = true;
  }

  function update(run, dt) {
    const h = host();
    const st = run.story;
    if (!h || !st) return;
    const g = h.game;
    const C = CHAPTERS[st.ch];
    const G = C.goal;
    if (TIMED[G.type] && !st.done && !st.failed) st.n = Math.floor(run.t);
    if (!st.done && !st.failed) mechanics(run, dt, h, g, G);
    // the chapter's own arrivals
    if (!st.done && run.t >= st.spawnNext && !g.boss) {
      if (G.type === "stalkers") {
        st.spawnNext = run.t + 14;
        const e = h.makeEnemy(h.W + 40, 70 + Math.random() * (h.H - 140), 22, Math.round((28 + g.wave * 6) * 3), "hunter");
        e.xnight = true;
        g.enemies.push(e);
      } else if (G.type === "cargo") {
        st.spawnNext = run.t + 11;
        const e = h.makeEnemy(h.W + 40, 60 + Math.random() * (h.H - 120), 20, 40 + g.wave * 8, "treasure");
        e.story = true;
        g.enemies.push(e);
      } else if (G.heavy) {
        st.spawnNext = run.t + 9;
        for (let i = 0; i < 3; i += 1) g.enemies.push(h.makeEnemy(h.W + 30 + i * 60, 60 + Math.random() * (h.H - 120), 19, 34 + g.wave * 6, i === 1 ? "hunter" : "drone"));
      } else st.spawnNext = 1e9;
    }
    if (st.boss && !st.boss.dead && st.boss.hp < st.boss.maxHp * 0.5) beat(run, "boss50");
    // beats
    for (const [when, line, mood] of C.beats) {
      if (typeof when === "number" && run.t >= when) beatLine(st, String(when), line, mood);
      else if (typeof when === "string" && when[0] === "p" && st.n / goalCount(st) >= Number(when.slice(1))) beatLine(st, when, line, mood);
    }
    if (!st.done && !st.failed && G.type !== "boss" && st.n >= G.n) complete(run);
    if ((st.done || st.failed) && st.endAt && run.t >= st.endAt && !g.bossDeath) {
      st.endAt = 0;
      g.pendingPerks = 0;
      h.endRun();
    }
    if (st.done) g.pendingPerks = 0;
    pill(run);
  }

  // ---------------------------------------------------------------------------
  // Season 2 level mechanics
  // ---------------------------------------------------------------------------
  function fail(run, why, line) {
    const h = host();
    const st = run.story;
    if (st.done || st.failed) return;
    st.failed = why;
    st.endAt = run.t + 2.4;
    h.flashEvent(`MISSION FAILED: ${why.toUpperCase()}`);
    say(line, "panic");
    h.buzz([60, 40, 120]);
  }
  function mechanics(run, dt, h, g, G) {
    const st = run.story;
    const p = g.player;
    const W = h.W;
    const H = h.H;
    if (G.type === "dark") {
      st.pingNext -= dt;
      if (st.pingNext <= 0) {
        st.pingNext = 4.5;
        st.ping = 1;
        h.beep(520, 0.03, 0.5, "sine");
      }
      st.ping = Math.max(0, st.ping - dt / 1.1);
    } else if (G.type === "escort") {
      if (!st.shuttle) st.shuttle = { x: W * 0.3, y: H * 0.5, hp: 100, hitAt: -9 };
      const S2 = st.shuttle;
      S2.y = H * 0.5 + Math.sin(run.t * 0.55) * H * 0.3;
      S2.x = W * 0.3 + Math.sin(run.t * 0.4) * W * 0.04;
      // divers: drones that fly at the shuttle
      st.objNext -= dt;
      if (st.objNext <= 0) {
        st.objNext = Math.max(1.4, 3.6 - run.t / 30);
        const e = h.makeEnemy(W + 30, 50 + Math.random() * (H - 100), 17, 26 + g.wave * 5, "drone");
        e.diver = true;
        e.noFire = true;
        g.enemies.push(e);
      }
      for (const e of g.enemies) {
        if (!e.diver || e.dead) continue;
        const dx = S2.x - e.x;
        const dy = S2.y - e.y;
        const d = Math.hypot(dx, dy) || 1;
        if (e.dvx === undefined) {
          e.dvx = e.x;
          e.dvy = e.y;
        }
        const sp = 120 + Math.min(80, run.t * 1.5);
        e.dvx += (dx / d) * sp * dt;
        e.dvy += (dy / d) * sp * dt;
        e.x = e.dvx;
        e.y = e.dvy;
        if (d < e.r + 28) {
          e.dead = true;
          S2.hp -= 18;
          S2.hitAt = run.t;
          h.burst(e.x, e.y, "#ff8a5c", 16);
          h.ring(S2.x, S2.y, "#ff5c7a", 60, 0.3, 3);
          h.impact(4, 0.04);
          if (S2.hp > 0 && S2.hp < 40 && !st.warned) {
            st.warned = true;
            say("The shuttle can't take much more! Protect it!", "panic");
          }
        }
      }
      // stray enemy fire hurts it too
      for (const sh of g.enemyShots) {
        if (!sh.dead && Math.hypot(sh.x - S2.x, sh.y - S2.y) < 30) {
          sh.dead = true;
          S2.hp -= 3;
          S2.hitAt = run.t;
        }
      }
      if (S2.hp <= 0) {
        h.burst(S2.x, S2.y, "#ffffff", 40);
        h.ring(S2.x, S2.y, "#ffb347", 140, 0.6, 5);
        fail(run, "the shuttle was lost", "No! The shuttle... Raju's cousin was on that...");
      }
    } else if (G.type === "gravity") {
      const hx = W * 0.8;
      const hy = H * 0.5;
      const dx = hx - p.x;
      const dy = hy - p.y;
      const d = Math.max(30, Math.hypot(dx, dy));
      const pull = (55 + Math.min(35, run.t * 0.5)) * Math.min(1.8, 260 / d);
      p.x += (dx / d) * pull * dt;
      p.y += (dy / d) * pull * dt;
      // enemies and their shots swirl in too
      for (const e of g.enemies) {
        if (e.dead || e.kind === "boss") continue;
        const ex = hx - e.x;
        const ey = hy - e.y;
        const ed = Math.max(30, Math.hypot(ex, ey));
        e.y += (ey / ed) * 40 * dt;
        if (ed < 50) {
          e.dead = true;
          h.burst(e.x, e.y, "#c69bff", 10);
        }
      }
      if (d < 64) {
        h.hurt(22);
        p.x -= (dx / d) * 120;
        p.y -= (dy / d) * 60;
        h.ring(p.x, p.y, "#c69bff", 80, 0.3, 4);
      }
    } else if (G.type === "cores") {
      st.objNext -= dt;
      if (st.objNext <= 0) {
        st.objNext = 5.2;
        st.objs.push({ x: W + 30, y: 70 + Math.random() * (H - 140), vx: -95 - Math.random() * 40, t: Math.random() * 9 });
      }
      for (const c of st.objs) {
        c.x += c.vx * dt;
        c.t += dt;
        if (!c.got && Math.hypot(c.x - p.x, c.y - p.y) < 40) {
          c.got = true;
          st.n += 1;
          h.floater(c.x, c.y - 26, `CORE ${st.n}/${G.n}`, "#7fd8ff", 1, 16);
          h.ring(c.x, c.y, "#7fd8ff", 90, 0.45, 4);
          h.beep(1046, 0.04, 0.12, "triangle");
          h.beep(1568, 0.03, 0.14, "triangle", 0.08);
        }
      }
      const lost = st.objs.filter((c) => !c.got && c.x < -30).length;
      st.objs = st.objs.filter((c) => !c.got && c.x >= -30);
      if (lost) {
        st.missed = (st.missed || 0) + lost;
        if (st.missed === 2) say("We lost a core! Fly through them, don't let them pass!", "panic");
        if (st.missed >= 5) fail(run, "too many cores lost", "That's five cores gone. The map's incomplete...");
      }
    } else if (G.type === "mines") {
      st.objNext -= dt;
      if (st.objNext <= 0) {
        st.objNext = Math.max(0.45, 1.15 - run.t / 90);
        st.objs.push({ x: W + 20, y: 30 + Math.random() * (H - 60), vx: -80 - Math.random() * 70, r: 13, t: Math.random() * 9 });
      }
      for (const m of st.objs) {
        m.x += m.vx * dt;
        m.t += dt;
        if (m.gone) continue;
        for (const b of g.bullets) {
          if (b.life > 0 && Math.abs(b.x - m.x) < m.r + 6 && Math.abs(b.y - m.y) < m.r + 6) {
            b.life = 0;
            m.gone = true;
            h.burst(m.x, m.y, "#ff6a3d", 14);
            h.ring(m.x, m.y, "#ffb347", 50, 0.3, 3);
            break;
          }
        }
        if (!m.gone && Math.hypot(m.x - p.x, m.y - p.y) < m.r + p.r) {
          m.gone = true;
          h.hurt(20);
          h.burst(m.x, m.y, "#ff3f3f", 22);
          h.ring(m.x, m.y, "#ff6a3d", 90, 0.4, 5);
          h.impact(7, 0.06);
        }
      }
      st.objs = st.objs.filter((m) => !m.gone && m.x > -30);
    } else if (G.type === "blitz") {
      if (run.t >= G.s && st.n < G.n) fail(run, "out of time", "Time's up... the swarm closed the gap.");
    }
  }

  // drawing (world coordinates), called from extras.js
  function draw(layer, ctx, run) {
    const h = host();
    const st = run.story;
    if (!h || !st) return;
    const G = CHAPTERS[st.ch].goal;
    const W = h.W;
    const H = h.H;
    const t = run.t;
    const p = h.game.player;
    if (layer === "back" && G.type === "gravity") {
      const hx = W * 0.8;
      const hy = H * 0.5;
      ctx.save();
      const halo = ctx.createRadialGradient(hx, hy, 30, hx, hy, 320);
      halo.addColorStop(0, "rgba(255,200,120,0.0)");
      halo.addColorStop(0.15, "rgba(255,180,100,0.85)");
      halo.addColorStop(0.3, "rgba(255,110,60,0.45)");
      halo.addColorStop(0.55, "rgba(198,120,255,0.22)");
      halo.addColorStop(1, "rgba(80,40,160,0)");
      ctx.fillStyle = halo;
      ctx.fillRect(hx - 320, hy - 320, 640, 640);
      ctx.globalCompositeOperation = "lighter";
      for (let i = 0; i < 5; i += 1) {
        ctx.strokeStyle = `rgba(255,${170 + i * 16},${110 + i * 28},${0.75 - i * 0.11})`;
        ctx.lineWidth = 4.5 - i * 0.6;
        ctx.beginPath();
        ctx.ellipse(hx, hy, 80 + i * 26, 22 + i * 8, -0.25, t * (0.8 + i * 0.25), t * (0.8 + i * 0.25) + Math.PI * 1.4);
        ctx.stroke();
      }
      ctx.globalCompositeOperation = "source-over";
      ctx.fillStyle = "#000";
      ctx.beginPath();
      ctx.arc(hx, hy, 46, 0, Math.PI * 2);
      ctx.fill();
      ctx.strokeStyle = "rgba(255,210,150,0.8)";
      ctx.lineWidth = 2;
      ctx.stroke();
      ctx.restore();
    }
    if (layer === "marks") {
      if (G.type === "cores") {
        for (const c of st.objs) {
          ctx.save();
          ctx.translate(c.x, c.y);
          ctx.globalCompositeOperation = "lighter";
          const pulse = 1 + Math.sin(c.t * 5) * 0.12;
          const glow = ctx.createRadialGradient(0, 0, 2, 0, 0, 34 * pulse);
          glow.addColorStop(0, "rgba(127,216,255,0.9)");
          glow.addColorStop(1, "rgba(127,216,255,0)");
          ctx.fillStyle = glow;
          ctx.fillRect(-36, -36, 72, 72);
          ctx.rotate(c.t * 1.5);
          ctx.strokeStyle = "#dff4ff";
          ctx.lineWidth = 2.5;
          ctx.beginPath();
          for (let i = 0; i < 6; i += 1) {
            const a = (i / 6) * Math.PI * 2;
            ctx[i ? "lineTo" : "moveTo"](Math.cos(a) * 13, Math.sin(a) * 13);
          }
          ctx.closePath();
          ctx.stroke();
          ctx.restore();
        }
      }
      if (G.type === "mines") {
        for (const m of st.objs) {
          ctx.save();
          ctx.translate(m.x, m.y);
          ctx.rotate(m.t);
          ctx.fillStyle = "#2a2f3a";
          ctx.strokeStyle = "#5b6478";
          ctx.lineWidth = 2;
          for (let i = 0; i < 8; i += 1) {
            const a = (i / 8) * Math.PI * 2;
            ctx.beginPath();
            ctx.moveTo(Math.cos(a) * m.r * 0.7, Math.sin(a) * m.r * 0.7);
            ctx.lineTo(Math.cos(a) * (m.r + 6), Math.sin(a) * (m.r + 6));
            ctx.stroke();
          }
          ctx.beginPath();
          ctx.arc(0, 0, m.r, 0, Math.PI * 2);
          ctx.fill();
          ctx.stroke();
          const blink = Math.sin(m.t * 8) > 0;
          ctx.fillStyle = blink ? "#ff3f3f" : "#7a1a1a";
          ctx.beginPath();
          ctx.arc(0, 0, 4, 0, Math.PI * 2);
          ctx.fill();
          if (blink) {
            ctx.globalCompositeOperation = "lighter";
            ctx.fillStyle = "rgba(255,60,60,0.35)";
            ctx.beginPath();
            ctx.arc(0, 0, 11, 0, Math.PI * 2);
            ctx.fill();
          }
          ctx.restore();
        }
      }
    }
    if (layer === "front" && G.type === "escort" && st.shuttle) drawShuttle(ctx, st.shuttle, t);
    if (layer === "front" && G.type === "dark") {
      // the dark: a pool of light around your ship; the sonar pulse lifts it
      const dark = 0.93 - st.ping * 0.6;
      ctx.save();
      const g2 = ctx.createRadialGradient(p.x, p.y, 70, p.x, p.y, 230);
      g2.addColorStop(0, "rgba(1,3,10,0)");
      g2.addColorStop(1, `rgba(1,3,10,${dark.toFixed(3)})`);
      ctx.fillStyle = g2;
      ctx.fillRect(0, 0, W, H);
      if (st.ping > 0) {
        const r = (1 - st.ping) * Math.hypot(W, H);
        ctx.strokeStyle = `rgba(127,216,255,${(st.ping * 0.7).toFixed(3)})`;
        ctx.lineWidth = 3;
        ctx.beginPath();
        ctx.arc(p.x, p.y, r, 0, Math.PI * 2);
        ctx.stroke();
      }
      ctx.restore();
    }
  }

  function drawShuttle(ctx, S2, t) {
    ctx.save();
    ctx.translate(S2.x, S2.y);
    const hurt = t - S2.hitAt < 0.15;
    // engine glow
    ctx.globalCompositeOperation = "lighter";
    const flame = ctx.createRadialGradient(-34, 0, 2, -34, 0, 30);
    flame.addColorStop(0, "rgba(160,220,255,0.9)");
    flame.addColorStop(1, "rgba(80,160,255,0)");
    ctx.fillStyle = flame;
    ctx.fillRect(-64, -30, 60, 60);
    ctx.globalCompositeOperation = "source-over";
    // hull
    const body = ctx.createLinearGradient(0, -16, 0, 16);
    body.addColorStop(0, hurt ? "#ffb0b0" : "#f4f7fb");
    body.addColorStop(1, hurt ? "#c05050" : "#9aa8bf");
    ctx.fillStyle = body;
    ctx.beginPath();
    ctx.moveTo(40, 0);
    ctx.quadraticCurveTo(30, -15, 0, -15);
    ctx.lineTo(-30, -12);
    ctx.lineTo(-34, 0);
    ctx.lineTo(-30, 12);
    ctx.lineTo(0, 15);
    ctx.quadraticCurveTo(30, 15, 40, 0);
    ctx.fill();
    ctx.fillStyle = "#ff7a2f";
    ctx.fillRect(-26, -3, 40, 6);
    ctx.fillStyle = "#1c2a44";
    ctx.beginPath();
    ctx.ellipse(22, -4, 9, 5, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = "#7fd8ff";
    for (let i = 0; i < 4; i += 1) ctx.fillRect(-18 + i * 9, -10, 4, 3);
    // health
    const w = 64;
    ctx.fillStyle = "rgba(0,0,0,0.55)";
    ctx.fillRect(-w / 2, 24, w, 6);
    ctx.fillStyle = S2.hp > 40 ? "#6fe0b0" : "#ff5468";
    ctx.fillRect(-w / 2, 24, (w * Math.max(0, S2.hp)) / 100, 6);
    ctx.font = "800 10px system-ui, sans-serif";
    ctx.textAlign = "center";
    ctx.fillStyle = "#dff4ff";
    ctx.fillText("SHUTTLE", 0, 42);
    ctx.restore();
  }
  function beatLine(st, key, line, mood) {
    if (st.beats[key]) return;
    st.beats[key] = true;
    say(line, mood);
  }
  function beat(run, key) {
    const C = CHAPTERS[run.story.ch];
    const b = C.beats.find((x) => x[0] === key);
    if (b) beatLine(run.story, key, b[1], b[2] || "hype");
  }

  // boss chapters: guards first, then the boss
  function spawn(run) {
    const h = host();
    const st = run.story;
    const G = CHAPTERS[st.ch].goal;
    if (G.type !== "boss" || st.done) return st.done;
    if (st.boss) return true;
    if (run.t < 18) return false;
    if (run.t >= 22 && (h.game.enemies.filter((e) => e.kind !== "asteroid").length === 0 || run.t >= 27)) {
      const b = h.spawnForgeBoss({ body: G.body, name: G.name, tier: G.size, hpScale: 5 }, G.traits || [], G.hue || 0);
      if (b) {
        b.forge = false;
        b.storyBoss = true;
        st.boss = b;
        beat(run, "boss");
        h.flashEvent(G.name.toUpperCase());
      }
    }
    return true;
  }

  function kill(run, e) {
    const st = run.story;
    if (!st || st.done) return;
    const G = CHAPTERS[st.ch].goal;
    if ((G.type === "kills" || G.type === "dark" || G.type === "blitz") && e.kind !== "asteroid") st.n += 1;
    else if (G.type === "stalkers" && e.xnight) st.n += 1;
    else if (G.type === "cargo" && e.kind === "treasure") st.n += 1;
    else if (G.type === "boss" && e.storyBoss) {
      st.n = 1;
      complete(run);
    }
  }

  function complete(run) {
    const h = host();
    const st = run.story;
    if (st.done) return;
    st.done = true;
    st.endAt = run.t + 2.6;
    const C = CHAPTERS[st.ch];
    const first = !S().done[st.ch];
    S().done[st.ch] = S().done[st.ch] || today();
    if (run.ms && first) run.ms.storyClears += 1; // replays don't count for missions
    h.saveGame();
    if (first) h.award(1500, `story:${st.ch}:${Date.now()}`);
    h.flashEvent(`CHAPTER ${st.ch + 1} COMPLETE`);
    say(C.done, "hype");
    h.sound && h.sound("power");
    refreshDot();
  }

  // the run is over: the outro (a win) or a nudge to retry
  function runEnd(run) {
    const st = run.story;
    hidePill();
    if (!st) return;
    if (st.done) setTimeout(() => playScene(st.ch, "outro"), 1400);
    else {
      const h = host();
      h && h.toast({ title: `Chapter ${st.ch + 1} failed`, text: st.failed ? `Mission failed: ${st.failed}. Try again from Story.` : "Nova's still waiting. Try it again from Story." });
    }
  }

  // ---------------------------------------------------------------------------
  // Scenes
  // ---------------------------------------------------------------------------
  let scene = null;
  function buildScene() {
    let el = $("storyScene");
    if (el) return el;
    el = document.createElement("div");
    el.id = "storyScene";
    el.className = "story-scene";
    el.hidden = true;
    el.setAttribute("role", "dialog");
    el.setAttribute("aria-modal", "true");
    el.innerHTML = `
      <div class="ss-stars"></div>
      <header class="ss-top"><span class="ss-chap"></span><button type="button" class="ss-skip">Skip ›</button></header>
      <div class="ss-stage">
        <div class="ss-face"></div>
        <div class="ss-box">
          <span class="ss-who"></span>
          <p class="ss-text" aria-live="polite"></p>
          <span class="ss-next">Tap to continue ▸</span>
        </div>
      </div>
      <div class="ss-end" hidden></div>`;
    document.body.appendChild(el);
    el.addEventListener("pointerdown", (e) => {
      if (e.target.closest("button")) return;
      e.preventDefault();
      advance();
    });
    el.querySelector(".ss-skip").addEventListener("click", () => finishScene());
    el.addEventListener("keydown", (e) => {
      if (e.key === "Enter" || e.key === " ") {
        e.preventDefault();
        advance();
      } else if (e.key === "Escape") finishScene();
    });
    return el;
  }

  function face(who) {
    const box = $("storyScene").querySelector(".ss-face");
    box.dataset.who = who;
    if (who === "nova") box.innerHTML = '<img src="pilot.svg" alt="" draggable="false">';
    else if (who === "signal") box.innerHTML = '<i class="ss-glitch"></i><i class="ss-glitch b"></i><b>?</b>';
    else if (who === "raju") box.innerHTML = '<svg viewBox="0 0 100 100" aria-hidden="true"><circle cx="50" cy="38" r="17" fill="#3a2a1c"/><path d="M28 30h44l-6-12H34z" fill="#1d1d1d"/><rect x="24" y="28" width="52" height="5" rx="2" fill="#111"/><path d="M38 42q12 7 24 0" stroke="#ffb347" stroke-width="2.5" fill="none"/><rect x="36" y="34" width="11" height="5" rx="2" fill="#111"/><rect x="53" y="34" width="11" height="5" rx="2" fill="#111"/><path d="M14 100q4-36 36-38 32 2 36 38z" fill="#5a3b22"/><path d="M42 62l8 18 8-18" fill="#ffb347"/></svg>';
    else {
      box.innerHTML = '<canvas width="10" height="10"></canvas>';
      const c = box.querySelector("canvas");
      const h = host();
      const dpr = Math.min(2, window.devicePixelRatio || 1);
      const w = box.clientWidth || 160;
      const hh = box.clientHeight || 160;
      c.width = Math.round(w * dpr);
      c.height = Math.round(hh * dpr);
      const x = c.getContext("2d");
      x.setTransform(dpr, 0, 0, dpr, 0, 0);
      const [body, hue] = BOSS_FACE[who] || BOSS_FACE.orion;
      if (h) h.drawBossPreview(x, body, hue, w / 2, hh / 2, Math.min(w, hh) / 190, 1.2);
    }
  }

  function playScene(ch, part, then) {
    const el = buildScene();
    const C = CHAPTERS[ch];
    scene = { ch, part, lines: C[part], i: -1, then, typing: 0, full: "" };
    el.hidden = false;
    el.querySelector(".ss-end").hidden = true;
    el.querySelector(".ss-stage").hidden = false;
    el.querySelector(".ss-skip").hidden = false;
    el.querySelector(".ss-chap").textContent = `CHAPTER ${ch + 1} · ${C.title.toUpperCase()}`;
    el.tabIndex = -1;
    el.focus();
    advance();
  }

  function advance() {
    if (!scene) return;
    const el = $("storyScene");
    const t = el.querySelector(".ss-text");
    if (scene.typing) {
      // first tap finishes the line
      clearInterval(scene.typing);
      scene.typing = 0;
      t.textContent = scene.full;
      return;
    }
    scene.i += 1;
    if (scene.i >= scene.lines.length) return finishScene();
    const [who, text] = scene.lines[scene.i];
    const W = WHO[who] || WHO.nova;
    el.dataset.who = who;
    el.style.setProperty("--who", W.color);
    el.querySelector(".ss-who").textContent = W.name;
    face(who);
    scene.full = text;
    t.textContent = "";
    let n = 0;
    const h = host();
    scene.typing = setInterval(() => {
      n += 2;
      t.textContent = text.slice(0, n);
      if (n % 6 === 0 && h) h.beep(who === "signal" ? 300 + Math.random() * 600 : 900, 0.008, 0.02, "square");
      if (n >= text.length) {
        clearInterval(scene.typing);
        scene.typing = 0;
      }
    }, 28);
  }

  function finishScene() {
    if (!scene) return;
    clearInterval(scene.typing);
    const s = scene;
    scene = null;
    const el = $("storyScene");
    el.querySelector(".ss-skip").hidden = true;
    if (s.part === "intro") return showLaunch(s.ch);
    // the outro ends on the hook and what comes next
    const end = el.querySelector(".ss-end");
    el.querySelector(".ss-stage").hidden = true;
    const last = s.ch === CHAPTERS.length - 1;
    end.innerHTML = `<small>CHAPTER ${s.ch + 1} COMPLETE</small><h2>${esc(CHAPTERS[s.ch].hook)}</h2>
      <p>${last ? "You finished Season 2. Season 3 is on its way." : `Chapter ${s.ch + 2}, <b>${esc(CHAPTERS[s.ch + 1].title)}</b>, opens tomorrow.`}</p>
      <div class="ss-acts"><button type="button" class="ss-close">Continue</button></div>`;
    end.hidden = false;
    end.querySelector(".ss-close").addEventListener("click", closeScene);
  }

  function showLaunch(ch) {
    const el = $("storyScene");
    const C = CHAPTERS[ch];
    const end = el.querySelector(".ss-end");
    el.querySelector(".ss-stage").hidden = true;
    const G = C.goal;
    const how = TIMED[G.type] ? ` for ${G.n} seconds` : G.type === "boss" ? "" : G.type === "blitz" ? `: ${G.n} kills in ${G.s} seconds` : G.type === "dark" ? `: ${G.n} kills` : `: ${G.n}`;
    end.innerHTML = `<small>${C.season === 2 ? "SEASON 2 · " : ""}CHAPTER ${ch + 1} · MISSION</small><h2>${esc(G.text)}${how}</h2>
      <p>${S().done[ch] ? "Replay: no reward this time, all the story." : "First clear: <b class=\"gold\">+1,500 score</b> and the next chapter tomorrow."}</p>
      <div class="ss-acts"><button type="button" class="ss-go">Launch mission</button><button type="button" class="ss-back">Not now</button></div>`;
    end.hidden = false;
    end.querySelector(".ss-go").addEventListener("click", () => {
      closeScene();
      closeHub();
      pending = { ch };
      const b = $("startBtn");
      if (b) b.click();
    });
    end.querySelector(".ss-back").addEventListener("click", closeScene);
  }

  function closeScene() {
    const el = $("storyScene");
    if (el) el.hidden = true;
    if (scene) clearInterval(scene.typing);
    scene = null;
    if ($("storyHub") && !$("storyHub").hidden) renderHub();
  }

  // ---------------------------------------------------------------------------
  // The chapter list
  // ---------------------------------------------------------------------------
  function buildHub() {
    let el = $("storyHub");
    if (el) return el;
    el = document.createElement("div");
    el.id = "storyHub";
    el.className = "story-hub";
    el.hidden = true;
    el.setAttribute("role", "dialog");
    el.setAttribute("aria-modal", "true");
    el.setAttribute("aria-labelledby", "shTitle");
    el.innerHTML = `
      <div class="sh-card">
        <header class="sh-head">
          <img src="pilot.svg" alt="" draggable="false">
          <div><h2 id="shTitle">CAPTAIN NOVA'S STORY</h2><small>2 seasons · 14 chapters · a new chapter every day</small></div>
          <button type="button" class="sh-close" aria-label="Close">✕</button>
        </header>
        <div class="sh-list"></div>
      </div>`;
    document.body.appendChild(el);
    el.addEventListener("click", (e) => {
      const b = e.target.closest("button");
      if (e.target === el || (b && b.classList.contains("sh-close"))) return closeHub();
      if (b && b.dataset.ch) {
        const i = Number(b.dataset.ch);
        if (state(i) === "open" || state(i) === "done") playScene(i, "intro");
      }
    });
    el.addEventListener("keydown", (e) => {
      if (e.key === "Escape" && (!$("storyScene") || $("storyScene").hidden)) closeHub();
    });
    return el;
  }
  function renderHub() {
    const el = buildHub();
    el.querySelector(".sh-list").innerHTML = CHAPTERS.map((C, i) => {
      const s = state(i);
      const badge = s === "done" ? "✓ Done · replay" : s === "open" ? "Play now" : s === "wait" ? `Opens in ${untilMidnight()}` : "Locked";
      const hide = s === "locked" || s === "wait";
      return `<button type="button" class="sh-ch" data-state="${s}" ${hide ? "disabled" : `data-ch="${i}"`}>
        <span class="sh-n">${String(i + 1).padStart(2, "0")}</span>${i === 0 || (C.season || 1) !== (CHAPTERS[i - 1].season || 1) ? `<i class="sh-season">Season ${C.season || 1} · ${esc(SEASONS[C.season || 1])}</i>` : ""}
        <b>${hide ? "???" : esc(C.title)}</b>
        <small>${hide ? (s === "wait" ? "Come back tomorrow" : `Finish chapter ${i} first`) : esc(C.tag)}</small>
        <em>${badge}</em>
      </button>`;
    }).join("");
  }
  function openHub() {
    const el = buildHub();
    renderHub();
    el.hidden = false;
    el.tabIndex = -1;
    el.focus();
  }
  function closeHub() {
    const el = $("storyHub");
    if (el) el.hidden = true;
    refreshDot();
  }
  function refreshDot() {
    const d = $("storyDot");
    if (d) d.hidden = nextOpen() < 0;
  }

  function init() {
    const b = $("storyBtn");
    if (b) b.addEventListener("click", openHub);
    setTimeout(refreshDot, 1500);
    document.addEventListener("visibilitychange", () => !document.hidden && refreshDot());
  }
  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", init);
  else init();

  window.RGStory = { take, update, spawn, kill, runEnd, draw, openHub, playScene, CHAPTERS, state, _testDone: (i) => { S().done[i] = "2000-01-01"; } };
})();
