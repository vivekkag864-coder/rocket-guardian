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
  const SEASON = "Season 1 · The Silent Signal";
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
    }
  ];
  const WHO = {
    nova: { name: "CAPTAIN NOVA", color: "#69d0ff" },
    signal: { name: "UNKNOWN SIGNAL", color: "#c69bff" },
    raju: { name: "RAJU-BHAI", color: "#ffb347" },
    hive: { name: "MOTHER VEX", color: "#9dff4a" },
    orion: { name: "ORION", color: "#ffffff" }
  };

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
    return { ch: p.ch, n: 0, beats: {}, done: false, endAt: 0, boss: null, bossAt: 0, spawnNext: 4, pill: null };
  }
  function goalCount(st) {
    const g = CHAPTERS[st.ch].goal;
    return g.type === "boss" ? 1 : g.n;
  }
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
    const prog = g.type === "survive" ? `${Math.min(g.n, Math.floor(run.t))} / ${g.n} s` : g.type === "boss" ? (st.done ? "done" : st.boss ? "engaged" : "incoming") : `${st.n} / ${g.n}`;
    const txt = `<b>CH ${st.ch + 1}</b><span>${esc(g.text)}</span><em>${prog}</em>`;
    if (el.dataset.txt !== txt) {
      el.dataset.txt = txt;
      el.innerHTML = txt;
    }
    el.classList.toggle("ok", st.done);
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
    if (G.type === "survive" && !st.done) st.n = Math.floor(run.t);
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
      } else if (G.type === "survive" && G.heavy) {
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
    if (!st.done && G.type !== "boss" && st.n >= G.n) complete(run);
    if (st.done && st.endAt && run.t >= st.endAt && !g.bossDeath) {
      st.endAt = 0;
      g.pendingPerks = 0;
      h.endRun();
    }
    if (st.done) g.pendingPerks = 0;
    pill(run);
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
    if (G.type === "kills" && e.kind !== "asteroid") st.n += 1;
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
      h && h.toast({ title: `Chapter ${st.ch + 1} failed`, text: "Nova's still waiting. Try it again from Story." });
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
      if (h) h.drawBossPreview(x, who === "hive" ? "carrier" : "titan", who === "hive" ? 0 : 200, w / 2, hh / 2, Math.min(w, hh) / 190, 1.2);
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
      <p>${last ? "You finished Season 1. Season 2 is on its way." : `Chapter ${s.ch + 2}, <b>${esc(CHAPTERS[s.ch + 1].title)}</b>, opens tomorrow.`}</p>
      <div class="ss-acts"><button type="button" class="ss-close">Continue</button></div>`;
    end.hidden = false;
    end.querySelector(".ss-close").addEventListener("click", closeScene);
  }

  function showLaunch(ch) {
    const el = $("storyScene");
    const C = CHAPTERS[ch];
    const end = el.querySelector(".ss-end");
    el.querySelector(".ss-stage").hidden = true;
    end.innerHTML = `<small>CHAPTER ${ch + 1} · MISSION</small><h2>${esc(C.goal.text)}${C.goal.type === "survive" ? ` for ${C.goal.n} seconds` : C.goal.type === "boss" ? "" : `: ${C.goal.n}`}</h2>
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
          <div><h2 id="shTitle">CAPTAIN NOVA'S STORY</h2><small>${esc(SEASON)} · a new chapter every day</small></div>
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
        <span class="sh-n">${String(i + 1).padStart(2, "0")}</span>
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

  window.RGStory = { take, update, spawn, kill, runEnd, openHub, playScene, CHAPTERS, state, _testDone: (i) => { S().done[i] = "2000-01-01"; } };
})();
