// Rocket Guardian extras:
//   1. Captain Nova in flight: she comments on your play over the radio, gets
//      cocky when you're winning, panics at low hull, roasts silly deaths and
//      remembers your best moments.
//   2. Rewind: once per run, time runs back 3 seconds.
//   3. Real-world sync: night skies and Night Stalkers after dark, a golden
//      fleet on your birthday, festival events (Diwali, Holi, Christmas...).
//   4. Boss Forge: build a boss from parts, share its code, a friend fights it.
// The game calls in through window.RGX (see xHook in game.js) and this file
// reaches the game only through window.RGXHost.
(function () {
  "use strict";
  const XC = window.RGExtrasCore;
  if (!XC) return;
  const host = () => window.RGXHost || null;
  const $ = (id) => document.getElementById(id);
  const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
  const pick = (list) => list[Math.floor(Math.random() * list.length)];
  const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);
  const PLAY_URL = "https://play.google.com/store/apps/details?id=com.rocketguardian.game2026";

  // ---------------------------------------------------------------------------
  // Settings
  // ---------------------------------------------------------------------------
  function S() {
    const h = host();
    return h ? h.save : {};
  }
  function novaMode() {
    const m = S().novaMode;
    return m === "text" || m === "off" ? m : "voice";
  }
  function birthday() {
    return XC.cleanBirthday(S().birthday);
  }
  // For testing on any day: localStorage rgxTest = "night,diwali,bday"
  function testFlags() {
    try {
      return String(localStorage.getItem("rgxTest") || "");
    } catch {
      return "";
    }
  }
  function worldNow() {
    const w = XC.realWorld(new Date(), birthday());
    const t = testFlags();
    if (t) {
      if (/\bnight\b/.test(t)) w.night = 1;
      if (/\bday\b/.test(t)) w.night = 0;
      const f = XC.FESTIVALS.find((x) => new RegExp(`\\b${x.id}\\b`).test(t));
      if (f) w.festival = f;
      if (/\bbday\b/.test(t)) w.birthday = true;
    }
    return w;
  }

  // ---------------------------------------------------------------------------
  // Captain Nova on the radio
  // ---------------------------------------------------------------------------
  const nova = { el: null, text: null, hideTimer: 0, last: -99, voice: null };

  function buildComm() {
    if (nova.el) return;
    const el = document.createElement("div");
    el.id = "novaComm";
    el.className = "nova-comm";
    el.setAttribute("aria-live", "polite");
    el.innerHTML = '<div class="nc-face"><img src="pilot.svg" alt="" draggable="false"><i class="nc-wave"><b></b><b></b><b></b></i></div><div class="nc-body"><span class="nc-who">CAPTAIN NOVA</span><p class="nc-text"></p></div>';
    document.body.appendChild(el);
    nova.el = el;
    nova.text = el.querySelector(".nc-text");
  }

  function pickVoice() {
    const ss = window.speechSynthesis;
    if (!ss || nova.voice) return nova.voice;
    const list = ss.getVoices ? ss.getVoices() : [];
    const en = list.filter((v) => /^en/i.test(v.lang));
    nova.voice = en.find((v) => /female|samantha|zira|google uk english female|serena|karen|moira|tessa|veena/i.test(v.name)) || en.find((v) => /en-IN/i.test(v.lang)) || en[0] || null;
    return nova.voice;
  }

  function speak(text) {
    const h = host();
    if (novaMode() !== "voice" || !h || !h.sfxOn()) return;
    const plain = text.replace(/[*_]/g, "");
    try {
      const v = window.AndroidVoice;
      if (v && typeof v.speak === "function") {
        v.speak(plain);
        return;
      }
    } catch {
      // fall through to the browser voice
    }
    const ss = window.speechSynthesis;
    if (!ss || typeof window.SpeechSynthesisUtterance !== "function") return;
    try {
      ss.cancel();
      const u = new SpeechSynthesisUtterance(plain);
      const v = pickVoice();
      if (v) u.voice = v;
      u.rate = 1.08;
      u.pitch = 1.08;
      u.volume = 0.9;
      ss.speak(u);
    } catch {
      // no voice on this device: the text is enough
    }
  }

  // mood: calm | cocky | panic | roast | hype | warm
  function say(text, opt = {}) {
    if ((novaMode() === "off" && !opt.story) || !text) return false;
    const now = performance.now() / 1000;
    const gap = opt.force ? 0 : opt.prio >= 3 ? 2 : opt.prio === 2 ? 5 : 9;
    if (now - nova.last < gap) return false;
    // a meme line is playing: only urgent radio talks over it
    const hh = host();
    if (!opt.force && (opt.prio || 1) < 3 && hh && hh.talking && hh.talking()) return false;
    nova.last = now;
    buildComm();
    const h = host();
    nova.el.dataset.mood = opt.mood || "calm";
    nova.text.textContent = text;
    nova.el.classList.remove("on");
    void nova.el.offsetWidth;
    nova.el.classList.add("on");
    clearTimeout(nova.hideTimer);
    nova.hideTimer = setTimeout(() => nova.el.classList.remove("on"), clamp(1800 + text.length * 55, 3200, 6500));
    if (h) {
      h.beep(1320, 0.018, 0.05, "square");
      h.beep(1760, 0.014, 0.05, "square", 0.06);
    }
    speak(text);
    return true;
  }
  function hush() {
    if (nova.el) nova.el.classList.remove("on");
    try {
      if (window.AndroidVoice && window.AndroidVoice.stop) window.AndroidVoice.stop();
      else if (window.speechSynthesis) window.speechSynthesis.cancel();
    } catch {
      // nothing to stop
    }
  }

  // ---- her lines -------------------------------------------------------------
  const N = () => {
    const h = host();
    return h ? h.pilotName() : "pilot";
  };
  const L = {
    open: [
      () => `Engines hot, ${N()}. Try not to scratch the paint.`,
      () => "Flight control online. I've got snacks and zero faith in the enemy.",
      () => `${N()}, you're cleared for launch. Make it loud.`,
      () => "Radar's full of bad guys. Good. I was getting bored."
    ],
    night: [
      () => `Late-night flight, ${N()}? The dark side of the sector is awake too.`,
      () => "It's night where you are, so space just got darker. Watch for Night Stalkers. They pay well.",
      () => "Night shift. Lights low, eyes open. Stalkers hunt after dark."
    ],
    cocky: [
      () => "Is this even a challenge for you?",
      () => "Okay, show-off. Leave some for the rest of the fleet.",
      () => "They should be paying YOU to fly this sector.",
      () => "Not a scratch. I'm starting to think you're cheating.",
      () => "I'm writing this down. For the highlight reel.",
      () => "You're making my job very boring. Keep it up."
    ],
    combo: [
      () => "Combo twenty! Now you're just being rude to them.",
      () => "Look at that combo climb. Somebody's in the zone.",
      () => "Chain it, chain it, CHAIN IT!"
    ],
    combo50: [() => "FIFTY combo. I've never seen that. I'm framing it."],
    hit: [
      () => "Ouch. That one's going on your report card.",
      () => "Shields took that one. Your pride took more.",
      () => "Dodge. It's the thing where you don't get hit."
    ],
    low: [
      () => "Hull's under thirty percent! Do something heroic. Or careful. Careful is fine!",
      () => "Warning lights everywhere! I don't like this!",
      () => "We're leaking sparks, pilot! Evasive, NOW!"
    ],
    lowRewind: [
      () => "Hull's critical! You still have the REWIND. Use it!",
      () => "Mayday, mayday! Hit REWIND before it's too late!",
      () => "This is what the rewind is FOR. Press it!"
    ],
    crit: [
      () => "One more hit and you're space dust!",
      () => "I'm not ready to write your eulogy! MOVE!",
      () => "Critical! Critical! Why is everything red?!"
    ],
    boss: [
      (b) => `That's ${b}. Big, ugly, and in our way.`,
      (b) => `${b} on scope. Show it who owns this sector.`,
      (b) => `Here comes ${b}. I believe in you. Mostly.`
    ],
    bossDown: [
      (b) => `${b} is scrap metal! Textbook.`,
      (b) => `Down goes ${b}! Somebody get that boss a tissue.`,
      (b) => `${b}, deleted. You make it look easy.`
    ],
    bossClose: [(b, p) => `You beat ${b} with ${p} percent hull. My heart can't take this.`],
    bossClean: [(b) => `${b} didn't land a single hit. That was art.`],
    rewind: [
      () => "Did... did we just go back in time?! Okay. Second chance. Don't waste it.",
      () => "Rewinding! Three seconds of do-over. Make them count.",
      () => "Time just blinked. Try that bit again, genius."
    ],
    rewindAfter: [() => "And THAT is why we keep a rewind. Genius move.", () => "Rewind, then win. Smooth."],
    stalker: [() => "Contact! A Night Stalker. They only come out after dark. Big bounty.", () => "Something's cloaked out there... Night Stalker! Take it down for a bonus."],
    stalkerDown: [() => "Stalker down. The night belongs to you.", () => "Got the Stalker! Bounty's yours."],
    bday: [() => `Happy birthday, ${N()}! I ordered you something special. Watch for gold.`],
    goldFleet: [() => "GOLDEN FLEET inbound! Every ship is pure gold. Birthday rules: shoot them all!"],
    goldDown: [() => "Cha-ching! Birthday bonus.", () => "Gold in the bank. Happy birthday!"],
    roastRewind: [
      () => "You had a REWIND button. One job. ONE.",
      () => "Died with the rewind still charged. I'm putting that on a poster.",
      () => "The rewind was RIGHT THERE. Glowing. Begging."
    ],
    roastFast: [
      () => "That was the shortest flight in fleet history. Congratulations?",
      () => "Blink and you missed it. Literally, that's what you did.",
      () => "We barely left the hangar! The engines weren't even warm!"
    ],
    roastBoss: [
      (b) => `${b} sends its regards. I'd send flowers.`,
      (b) => `Lost to ${b}. It's going to be unbearable at parties now.`
    ],
    roastForge: [(by) => `${by}'s boss just paid for their dinner with your hull.`, (by) => `${by} is going to screenshot this. Rematch. Now.`],
    roast: [
      () => "Well. The enemy will be talking about that one for years.",
      () => "I've seen asteroids dodge better. And asteroids don't dodge.",
      () => "Bold strategy, flying into the bullets. Didn't work.",
      () => "Okay, walk it off. Then fly better.",
      () => "On the bright side, the explosion was beautiful."
    ],
    record: [(s) => `New personal record: ${s}! I knew you had it in you. Well, I hoped.`],
    remember: [
      (m) => `Remember when you ${m}? Let's do that again.`,
      (m) => `I still think about the time you ${m}. Top that.`,
      (m) => `Fleet's still talking about how you ${m}. No pressure.`
    ],
    forgeIn: [(by, n) => `Incoming: ${by}'s boss, ${n}. Make them regret building it.`],
    forgeWon: [(by) => `You beat ${by}'s boss! Send them a crying emoji.`],
    fest: {
      diwali: [() => `Happy Diwali, ${N()}! Shoot the floating diyas for bonus coins. Fireworks are on me.`],
      holi: [() => `Happy Holi! Colour balloons incoming. Pop them all for bonus coins.`],
      christmas: [() => `Merry Christmas, ${N()}! Gift boxes in the sector. Shoot them open.`],
      newyear: [() => `Happy New Year, ${N()}! Golden star crates are worth a fortune today.`],
      halloween: [() => "Happy Halloween! Ghost lanterns everywhere. Spooky AND profitable."],
      eid: [() => `Eid Mubarak, ${N()}! Moon lanterns in the sector. Collect them for bonus coins.`],
      republic: [() => `Happy Republic Day, ${N()}! Tricolour fireworks, and bonus crates to shoot.`],
      independence: [() => `Happy Independence Day, ${N()}! Tricolour sky today. Bonus crates inbound.`]
    }
  };
  function line(key, ...args) {
    const bank = L[key];
    return bank ? pick(bank)(...args) : "";
  }

  // ---- memories: her best moments with you ----------------------------------
  function remember(key, text) {
    const s = S();
    if (!Array.isArray(s.novaMem)) s.novaMem = [];
    s.novaMem = s.novaMem.filter((m) => m && m.k !== key);
    s.novaMem.push({ k: key, text, at: Date.now() });
    if (s.novaMem.length > 12) s.novaMem.splice(0, s.novaMem.length - 12);
    host() && host().saveGame();
  }
  function recall() {
    const list = Array.isArray(S().novaMem) ? S().novaMem : [];
    return list.length ? pick(list).text : "";
  }

  // ---------------------------------------------------------------------------
  // A run
  // ---------------------------------------------------------------------------
  let run = null;
  let pendingForge = null;
  let lastStats = null;

  function runStart(special) {
    const h = host();
    if (!h) return;
    hush();
    const forge = pendingForge && !special ? { ...pendingForge, spawned: false, won: false, wonAt: 0, warned: false } : null;
    pendingForge = null;
    run = {
      t: 0,
      special: Boolean(special),
      world: worldNow(),
      rw: { used: false, buf: [], acc: 0, anim: null, after: 0 },
      nv: { greeted: false, lowAt: -99, critAt: -99, cockyAt: 0, combo: 0, bossSeen: null, roasted: false, hitAt: -99 },
      fest: { next: 9, said: false },
      night: { next: 30 + Math.random() * 15, said: false },
      gold: { done: false },
      fw: [],
      snow: [],
      fwNext: 0.5,
      forge,
      story: !forge && window.RGStory ? window.RGStory.take(special) : null,
      kills: 0,
      // mission stats (see missionStats)
      ms: { spared: 0, noMercy: 0, terrified: 0, untouchable: 0, clutchRewind: 0, flawlessBoss: 0, lastStand: 0, speedKill: 0, multiKill: 0, storyClears: 0 },
      killTimes: [],
      rwAt: 0
    };
    lastStats = run.ms;
    rwButton(true);
  }

  function greet() {
    const w = run.world;
    if (run.forge) return say(line("forgeIn", run.forge.by, run.forge.design.name), { prio: 2, mood: "hype" });
    if (run.story) return say(`Chapter ${run.story.ch + 1}. ${window.RGStory.CHAPTERS[run.story.ch].goal.text}. Let's go.`, { prio: 2, mood: "calm", story: true });
    if (run.special) return say(line("open"), { mood: "calm" });
    if (w.birthday) return say(line("bday"), { prio: 2, mood: "warm" });
    if (w.festival && L.fest[w.festival.id]) return say(pick(L.fest[w.festival.id])(), { prio: 2, mood: "warm" });
    const mem = recall();
    if (mem && Math.random() < 0.45) return say(line("remember", mem), { mood: "warm" });
    if (w.night >= 0.6) return say(line("night"), { mood: "calm" });
    say(line("open"), { mood: "calm" });
  }

  function frozen() {
    return Boolean(run && run.rw.anim);
  }

  function update(dt) {
    const h = host();
    if (!run || !h) return;
    if (run.rw.anim) {
      stepRewind(dt);
      return;
    }
    const g = h.game;
    if (g.mode !== "play") return;
    run.t += dt;
    record(dt);
    {
      const M = run.ms;
      M.untouchable = Math.max(M.untouchable, Math.floor(Math.min(run.t, g.time - (g.lastHitAt ?? -1e9))));
      if (run.rwAt && g.shield > 0) M.clutchRewind = Math.max(M.clutchRewind, Math.floor(run.t - run.rwAt));
    }
    novaTick(h, g);
    if (!run.special && !run.forge && !run.story) worldTick(h, g);
    effectsTick(dt, h);
    if (run.forge) forgeTick(h, g);
    if (!run.special) panicTick(dt, h, g);
    if (window.RGStory && run.story) window.RGStory.update(run, dt);
    rwButton();
  }

  // ---------------------------------------------------------------------------
  // Enemies that panic. On a big combo (x10 and up, full panic at x15 / Fever)
  // the small fry lose their nerve: they stop firing, back off to the far edge
  // and cower, beg in little speech bubbles and call for backup. Weak ones
  // may raise a white flag: leave them alone for 2.5 s and they're SPARED
  // (bonus score); shoot them and it's NO MERCY. Bosses, mini-bosses and
  // special targets never panic. Solo runs only.
  // ---------------------------------------------------------------------------
  const PANIC_LINES = [
    "Please! I have a family!", "Not the face! Not the face!", "Bhaago!!", "Mummy!!", "I'm just an intern!",
    "Abort! ABORT!", "Is that... THE Guardian?!", "This is above my pay grade!", "Retreat! RETREAT!", "Bachao!",
    "They said this would be easy!", "Tell my wife I said hi!", "I want to go home!", "Why is it SO FAST?!",
    "I quit! I QUIT!", "Hide behind Gary!", "Today is my first day!", "Plan B! What's plan B?!"
  ];
  const SURRENDER_LINES = ["I surrender! Don't shoot!", "White flag! WHITE FLAG!", "I give up! Spare me!", "Peace! Peace!"];
  const BACKUP_LINES = ["BACKUP! WE NEED BACKUP!", "Send everyone! EVERYONE!", "Mayday! Mayday!"];
  const ARRIVE_LINES = ["We just got here?!", "You called US for THIS?!", "Wait, it's HIM?!"];
  function panicFresh() {
    return { level: 0, until: -99, bubble: null, nextBubble: 0, backupAt: -99, backupDue: 0, said: false, spared: 0, merciless: 0, flagged: 0 };
  }
  function eligible(e) {
    return !e.dead && !e.mon && !e.xgold && !e.xfest && !e.xnight && !e.story && !e.diver && e.kind !== "boss" && e.kind !== "elite" && e.kind !== "asteroid" && e.kind !== "treasure";
  }
  function bubble(e, text, life) {
    const h = host();
    if (!h || h.save.talkOff) return;
    run.pn.bubble = { e, text, at: run.t, life: life || 1.9 };
  }
  function panicTick(dt, h, g) {
    const P = run.pn || (run.pn = panicFresh());
    const W = h.W;
    const H = h.H;
    const want = g.combo >= 15 || g.fever ? 1 : g.combo >= 10 ? 0.55 : 0;
    if (want > 0) {
      P.until = run.t + 2.2;
      P.level = Math.max(want, P.level * 0.98);
    } else if (run.t > P.until) P.level = 0;
    const active = P.level > 0;
    const p = g.player;
    let cowering = 0;
    let flags = 0;
    for (const e of g.enemies) {
      if (e.dead) continue;
      if (e.flag) {
        flags += 1;
        flagTick(e, dt, h, g, P);
        continue;
      }
      if (!eligible(e)) continue;
      if (!active || e.x > W + 10) {
        if (e.fear) {
          e.fear = 0;
          e.fx = undefined;
        }
        continue;
      }
      if (!e.fear) {
        if (!e.wasScared) {
          e.wasScared = true;
          run.ms.terrified += 1;
        }
        e.fear = 0.0001;
        e.fearDelay = Math.random() * 0.5;
        e.fx = e.x;
      }
      e.fear += dt;
      if (e.fear < e.fearDelay) {
        e.fx = e.x;
        continue;
      }
      cowering += 1;
      // back off to the far edge, then tremble there; keep away from your line
      const edge = W * (0.7 + ((e.t * 7) % 1) * 0.12);
      e.fx += clamp(edge - e.fx, -60, 170 * P.level) * dt * 1.6;
      e.x = e.fx + Math.sin(run.t * 38 + e.t) * 2.2;
      const away = e.y >= p.y ? 1 : -1;
      if (Math.abs(e.y - p.y) < H * 0.3) e.y = clamp(e.y + away * 130 * P.level * dt, 34, H - 34);
      e.shot = Math.max(e.shot || 0, 0.6);
      // the weak ones may give up
      if (P.level >= 1 && e.fear > 1.4 && !e.flagTried) {
        e.flagTried = true;
        if (flags < 2 && (e.maxHp <= 90 || e.hp <= e.maxHp * 0.6) && Math.random() < 0.35) {
          e.flag = { t: 0, x: e.x, y: e.y < H / 2 ? 46 : H - 46 };
          e.noFire = true;
          flags += 1;
          P.flagged += 1;
          bubble(e, pick(SURRENDER_LINES), 2.2);
        }
      }
    }
    if (!active) return;
    if (!P.said && cowering >= 3) {
      P.said = true;
      say(pick(["Look at them run! You've scared the whole fleet.", "They're panicking! I'd panic too, honestly.", "Is that a white flag? Ha! They're terrified of you."]), { mood: "cocky" });
    }
    // one little bubble at a time, every few seconds
    if (cowering && run.t >= P.nextBubble && (!P.bubble || run.t - P.bubble.at > P.bubble.life)) {
      P.nextBubble = run.t + 3.2 + Math.random() * 2.8;
      const list = g.enemies.filter((e) => e.fear > 0.6 && !e.dead && !e.flag && e.x < W - 30);
      if (list.length) bubble(pick(list), pick(PANIC_LINES));
    }
    // a scared pilot calls for backup (they get scared too)
    if (P.level >= 1 && cowering >= 2 && !P.backupDue && run.t - P.backupAt > 32) {
      const caller = g.enemies.find((e) => e.fear > 1 && !e.dead && !e.flag && e.x < W - 30);
      if (caller) {
        P.backupAt = run.t;
        P.backupDue = run.t + 1.6;
        bubble(caller, pick(BACKUP_LINES), 1.8);
      }
    }
    if (P.backupDue && run.t >= P.backupDue) {
      P.backupDue = 0;
      let first = null;
      for (let i = 0; i < 3; i += 1) {
        const e = h.makeEnemy(W + 30 + i * 55, 60 + Math.random() * (H - 120), 19, 34 + g.wave * 6, i === 1 ? "hunter" : "drone");
        g.enemies.push(e);
        if (!first) first = e;
      }
      if (first) setTimeout(() => run && first && !first.dead && bubble(first, pick(ARRIVE_LINES), 2), 900);
    }
  }
  function flagTick(e, dt, h, g, P) {
    const F = e.flag;
    F.t += dt;
    if (!F.spared) {
      // drift out of your line of fire and wait
      e.x = F.x + Math.sin(run.t * 30) * 1.5;
      e.y += clamp(F.y - e.y, -90 * dt, 90 * dt);
      e.shot = 99;
      if (F.t >= 2.5) {
        F.spared = true;
        P.spared += 1;
        run.ms.spared += 1;
        h.award(250, `${e.id}:spared`);
        h.floater(e.x, e.y - 28, "SPARED +250", "#ffffff", 1.2, 16);
        h.ring(e.x, e.y, "#ffffff", 70, 0.4, 3);
        bubble(e, pick(["Thank you!! I'll tell everyone!", "You're a legend!", "I'm switching sides!", "Dhanyavaad!!"]), 1.8);
        if (P.spared === 1) say("Mercy. Respect, pilot.", { mood: "warm" });
      }
    } else {
      F.x += 420 * dt;
      e.x = F.x;
      if (e.x > h.W + 60) e.dead = true; // flew home
    }
  }

  function novaTick(h, g) {
    const v = run.nv;
    if (!v.greeted && run.t > 2.4) {
      v.greeted = true;
      greet();
    }
    const max = h.maxHealth() || 100;
    const hp = g.shield / max;
    if (hp > 0 && hp < 0.12 && run.t - v.critAt > 14) {
      v.critAt = run.t;
      v.lowAt = run.t;
      say(canRewind() ? line("lowRewind") : line("crit"), { prio: 3, mood: "panic" });
    } else if (hp > 0 && hp < 0.3 && run.t - v.lowAt > 25) {
      v.lowAt = run.t;
      say(canRewind() && Math.random() < 0.6 ? line("lowRewind") : line("low"), { prio: 2, mood: "panic" });
    }
    const boss = g.boss && !g.boss.dead ? g.boss : null;
    if (boss && boss.roared && v.bossSeen !== boss) {
      v.bossSeen = boss;
      boss.xSeenAt = run.t;
      if (!boss.forge) say(line("boss", h.bossLabel(boss)), { prio: 2, mood: "hype" });
    }
    if (g.combo >= 50 && v.combo < 50) {
      say(line("combo50"), { prio: 2, mood: "cocky" });
      remember("combo50", "hit a fifty combo");
    } else if (g.combo >= 20 && v.combo < 20) say(line("combo"), { mood: "cocky" });
    v.combo = g.combo;
    const clean = g.time - (g.lastHitAt ?? -1e9);
    if (clean > 45 && run.t - v.cockyAt > 50 && run.kills >= 10) {
      v.cockyAt = run.t;
      say(line("cocky"), { mood: "cocky" });
    }
    if (run.rw.after && run.t > run.rw.after) {
      run.rw.after = 0;
      if (g.shield > 0) say(line("rewindAfter"), { mood: "cocky" });
    }
  }

  function hit(amount) {
    if (!run) return;
    const v = run.nv;
    if (amount >= 25 && run.t - v.hitAt > 30 && Math.random() < 0.35) {
      v.hitAt = run.t;
      const h = host();
      if (h && h.game.shield > h.maxHealth() * 0.3) say(line("hit"), { mood: "roast" });
    }
  }

  function kill(e) {
    const h = host();
    if (!run || !h) return;
    run.kills += 1;
    const g = h.game;
    if (e.kind !== "asteroid") {
      run.killTimes.push(run.t);
      while (run.killTimes.length && run.t - run.killTimes[0] > 1) run.killTimes.shift();
      run.ms.multiKill = Math.max(run.ms.multiKill, run.killTimes.length);
    }
    if (e.kind === "boss") {
      // feats against a boss (the game counts the hits it landed)
      const pct = g.shield / (h.maxHealth() || 100);
      if ((g.bossHitsTaken || 0) === 0) run.ms.flawlessBoss += 1;
      if (pct > 0 && pct <= 0.15) run.ms.lastStand += 1;
      if (e.xSeenAt !== undefined && run.t - e.xSeenAt <= 40) run.ms.speedKill += 1;
    }
    if (e.flag && !e.flag.spared) {
      run.ms.noMercy += 1;
      h.floater(e.x, e.y - 28, "NO MERCY", "#ff5c7a", 1, 16);
      const P = run.pn;
      if (P && (P.merciless += 1) === 2) say(pick(["Ruthless. I like it. Kind of.", "They had a white flag! ...Okay, fair, they also had guns."]), { mood: "roast" });
    }
    if (window.RGStory && run.story) window.RGStory.kill(run, e);
    if (e.xgold) {
      h.award(1200, `${e.id}:gold`);
      h.floater(e.x, e.y - 30, "GOLD +1200", "#ffd56a", 1.2, 18);
      confetti(e.x, e.y, ["#ffd56a", "#fff3c4", "#ffb84a"]);
      if (Math.random() < 0.25) say(line("goldDown"), { mood: "warm" });
    }
    if (e.xnight) {
      h.award(900, `${e.id}:night`);
      h.floater(e.x, e.y - 30, "STALKER BOUNTY +900", "#c69bff", 1.3, 17);
      say(line("stalkerDown"), { mood: "cocky" });
    }
    if (e.xfest) {
      h.award(500, `${e.id}:fest`);
      h.floater(e.x, e.y - 26, "+500", festColors()[0], 1, 16);
      firework(e.x, e.y, festColors(), 26);
    }
    if (e.kind === "boss") {
      const label = e.forge && run.forge ? `${run.forge.by}'s boss ${run.forge.design.name}` : h.bossLabel(e);
      const pct = Math.max(1, Math.round((g.shield / (h.maxHealth() || 100)) * 100));
      if (e.forge && run.forge) {
        run.forge.won = true;
        run.forge.wonAt = run.t;
        remember(`forge:${run.forge.code}`, `beat ${label}`);
        say(line("forgeWon", run.forge.by), { prio: 3, mood: "cocky", force: true });
      } else if (pct <= 12) {
        remember(`close:${e.bossType}`, `beat ${label} with ${pct} percent hull`);
        say(line("bossClose", label, pct), { prio: 3, mood: "hype", force: true });
      } else if ((g.bossHitsTaken || 0) === 0) {
        remember(`clean:${e.bossType}`, `took down ${label} without a scratch`);
        say(line("bossClean", label), { prio: 3, mood: "cocky", force: true });
      } else say(line("bossDown", label), { prio: 2, mood: "cocky" });
    }
  }

  function roast() {
    const h = host();
    if (!run || run.nv.roasted || !h) return;
    run.nv.roasted = true;
    const g = h.game;
    const boss = g.boss && !g.boss.dead ? g.boss : null;
    let text;
    if (run.forge && !run.forge.won) text = line("roastForge", run.forge.by);
    else if (canRewind(true)) text = line("roastRewind");
    else if (run.t < 25) text = line("roastFast");
    else if (boss) text = line("roastBoss", h.bossLabel(boss));
    else text = line("roast");
    say(text, { prio: 3, mood: "roast", force: true });
  }

  // The ship is going down (a key revive may still save it): no roast yet.
  function dying() {
    if (run && !run.nv.roasted) say(pick(["Mayday! We're going down!", "No no no no!", "Hull breach! Hold on!"]), { prio: 3, mood: "panic", force: true });
  }

  function runEnd() {
    const h = host();
    if (!run || !h) return;
    const g = h.game;
    const s = S();
    const forgeWon = Boolean((run.forge && run.forge.won) || (run.story && run.story.done));
    if (run.story && window.RGStory) window.RGStory.runEnd(run);
    if (!run.special && g.score > 2000 && g.score > (s.best || 0) && forgeWon) remember("record", `set your record of ${Math.floor(g.score).toLocaleString()} points`);
    else if (!run.special && g.score > 2000 && g.score > (s.best || 0)) {
      remember("record", `set your record of ${Math.floor(g.score).toLocaleString()} points`);
      if (run.nv.roasted) setTimeout(() => say(line("record", Math.floor(g.score).toLocaleString()), { prio: 3, mood: "hype", force: true }), 4200);
      else {
        run.nv.roasted = true;
        say(line("record", Math.floor(g.score).toLocaleString()), { prio: 3, mood: "hype", force: true });
      }
    } else if (!forgeWon) roast();
    if (run.forge) finishForge(run.forge);
    run.rw.anim = null;
    rwButton(true);
    const ended = run;
    setTimeout(() => {
      if (run === ended) run = null;
    }, 0);
  }

  // ---------------------------------------------------------------------------
  // Rewind: keeps the last 3 seconds and plays them back once per run.
  // ---------------------------------------------------------------------------
  const RW_STEP = 0.15;
  const RW_KEEP = 20; // 3 seconds
  function canRewind(loose) {
    if (!run || run.special || run.rw.used || run.rw.anim) return false;
    return loose ? run.t > 6 : run.rw.buf.length >= 8;
  }
  function record(dt) {
    const R = run.rw;
    if (R.used) return;
    R.acc += dt;
    if (R.acc < RW_STEP) return;
    R.acc = 0;
    const g = host().game;
    const p = g.player;
    const shots = g.enemyShots;
    const snap = { px: p.x, py: p.y, shield: g.shield, fuel: g.fuel, shots: new Array(Math.min(shots.length, 160)), en: [] };
    for (let i = 0, j = Math.max(0, shots.length - 160); j < shots.length; i += 1, j += 1) snap.shots[i] = { ...shots[j] };
    for (const e of g.enemies) {
      if (snap.en.length >= 60) break;
      if (!e.dead) snap.en.push([e, e.x, e.y]);
    }
    R.buf.push(snap);
    if (R.buf.length > RW_KEEP) R.buf.shift();
  }
  function rewind() {
    const h = host();
    if (!h || !canRewind() || h.game.mode !== "play") return false;
    const R = run.rw;
    R.used = true;
    R.anim = { t: 0, dur: 0.85, frames: R.buf.slice() };
    R.buf = [];
    h.sweep(1400, 160, 0.05, 0.8, "sawtooth");
    h.beep(220, 0.04, 0.2, "triangle", 0.55);
    h.buzz([20, 40, 20, 40, 60]);
    say(line("rewind"), { prio: 3, mood: "hype", force: true });
    rwButton(true);
    return true;
  }
  function applyFrame(g, f, shots) {
    g.player.x = f.px;
    g.player.y = f.py;
    for (const [e, x, y] of f.en) {
      if (!e.dead) {
        e.x = x;
        e.y = y;
      }
    }
    g.enemyShots = shots;
  }
  function stepRewind(dt) {
    const h = host();
    const A = run.rw.anim;
    const g = h.game;
    A.t += dt;
    const k = Math.min(1, A.t / A.dur);
    const fr = A.frames;
    const i = Math.round((fr.length - 1) * (1 - k * (2 - k)));
    applyFrame(g, fr[i], fr[i].shots);
    if (k < 1) return;
    const f = fr[0];
    applyFrame(g, f, f.shots.map((s) => ({ ...s })));
    g.shield = Math.max(g.shield, f.shield);
    g.fuel = Math.max(g.fuel || 0, f.fuel || 0);
    g.player.inv = Math.max(g.player.inv || 0, 1.1);
    g.whiteFlash = Math.max(g.whiteFlash || 0, 0.55);
    h.ring(g.player.x, g.player.y, "#7fd8ff", 180, 0.5, 5);
    h.ring(g.player.x, g.player.y, "#ffffff", 110, 0.35, 3);
    h.floater(g.player.x + 30, g.player.y - 46, "REWIND", "#7fd8ff", 1.2, 20);
    run.rw.anim = null;
    run.rw.after = run.t + 7;
    run.rwAt = run.t;
  }

  // the button
  let rwEl = null;
  let rwState = "";
  function buildRw() {
    if (rwEl) return;
    rwEl = document.createElement("button");
    rwEl.id = "rwBtn";
    rwEl.type = "button";
    rwEl.className = "rw-btn";
    rwEl.hidden = true;
    rwEl.setAttribute("aria-label", "Rewind 3 seconds (once per run)");
    rwEl.innerHTML = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M11.5 6.5v11L3.5 12zM20.5 6.5v11L12.5 12z"/></svg><span>REWIND</span><i class="rw-fill"></i>';
    rwEl.addEventListener("pointerdown", (e) => {
      e.preventDefault();
      e.stopPropagation();
      rewind();
    });
    rwEl.addEventListener("click", (e) => {
      if (e.detail === 0) rewind();
    });
    document.body.appendChild(rwEl);
  }
  function rwButton(force) {
    buildRw();
    const h = host();
    let state = "off";
    if (run && !run.special && !run.rw.used && !run.rw.anim && h && h.game.mode === "play") {
      if (run.rw.buf.length < 8) state = "charge";
      else state = h.game.shield < h.maxHealth() * 0.3 ? "urgent" : "ready";
    }
    if (state === rwState && !force) return;
    rwState = state;
    rwEl.hidden = state === "off";
    rwEl.dataset.state = state;
  }
  document.addEventListener("keydown", (e) => {
    if ((e.key === "r" || e.key === "R") && !e.repeat && !(e.target && e.target.closest && e.target.closest("input, textarea, select"))) {
      if (rewind()) e.preventDefault();
    }
  });

  // ---------------------------------------------------------------------------
  // Real-world events
  // ---------------------------------------------------------------------------
  const FEST_COLORS = {
    lights: ["#ffb347", "#ffd56a", "#ff6a3d", "#fff3c4"],
    colors: ["#ff3fa4", "#3fd7ff", "#ffe23f", "#7dff5c", "#b45cff"],
    snow: ["#ffffff", "#ff5c5c", "#4cff8a", "#ffd56a"],
    gold: ["#ffd56a", "#fff3c4", "#ffffff"],
    spooky: ["#ff8a1c", "#b45cff", "#7dff5c"],
    moon: ["#bfe6ff", "#ffe9a8", "#7fd8ff"],
    tricolor: ["#ff9933", "#ffffff", "#138808", "#3f6bff"]
  };
  function festColors() {
    const f = run && run.world.festival;
    return FEST_COLORS[f ? f.theme : "gold"] || FEST_COLORS.gold;
  }

  function worldTick(h, g) {
    const w = run.world;
    const W = h.W;
    const H = h.H;
    if (w.night >= 0.6 && run.t >= run.night.next && !g.boss) {
      run.night.next = run.t + 40 + Math.random() * 25;
      const e = h.makeEnemy(W + 40, 70 + Math.random() * (H - 140), 22, Math.round((28 + g.wave * 6) * 3), "hunter");
      e.xnight = true;
      g.enemies.push(e);
      if (!run.night.said) {
        run.night.said = true;
        say(line("stalker"), { prio: 2, mood: "hype" });
      }
    }
    if (w.birthday && !run.gold.done && run.t >= 22 && !g.boss) {
      run.gold.done = true;
      for (let i = 0; i < 7; i += 1) {
        const row = i === 0 ? 0 : Math.ceil(i / 2) * (i % 2 ? -1 : 1);
        const e = h.makeEnemy(W + 40 + Math.abs(row) * 46, H / 2 + row * 44, 18, 30 + g.wave * 5, "treasure");
        e.xgold = true;
        e.noFire = true;
        e.quiet = true;
        g.enemies.push(e);
      }
      say(line("goldFleet"), { prio: 3, mood: "warm", force: true });
      h.flashEvent("GOLDEN FLEET: HAPPY BIRTHDAY!");
      for (let i = 0; i < 4; i += 1) setTimeout(() => run && firework(W * (0.3 + Math.random() * 0.6), H * (0.15 + Math.random() * 0.35), FEST_COLORS.gold, 40), i * 260);
    }
    if (w.festival && run.t >= run.fest.next && !g.boss) {
      run.fest.next = run.t + 13 + Math.random() * 8;
      const n = 1 + Math.floor(Math.random() * 3);
      for (let i = 0; i < n; i += 1) {
        const e = h.makeEnemy(W + 40 + i * 60, 60 + Math.random() * (H - 120), 16, 20 + g.wave * 4, "treasure");
        e.xfest = w.festival.theme;
        e.noFire = true;
        e.quiet = true;
        g.enemies.push(e);
      }
      if (!run.fest.said) {
        run.fest.said = true;
        h.flashEvent(`${w.festival.name.toUpperCase()} EVENT: SHOOT THE ${festTargetName(w.festival.theme)}`);
      }
    }
  }
  function festTargetName(theme) {
    return { lights: "DIYAS", colors: "BALLOONS", snow: "GIFT BOXES", gold: "STAR CRATES", spooky: "GHOST LANTERNS", moon: "MOON LANTERNS", tricolor: "STAR CRATES" }[theme] || "CRATES";
  }

  // fireworks, confetti and snow: a small particle set of their own
  function fwBudget() {
    const h = host();
    return h && h.lite ? 70 : 170;
  }
  function firework(x, y, colors, n) {
    const out = run && run.fw;
    if (!out) return;
    n = Math.min(n, fwBudget() - out.length);
    for (let i = 0; i < n; i += 1) {
      const a = (i / n) * Math.PI * 2 + Math.random() * 0.2;
      const s = 60 + Math.random() * 90;
      out.push({ x, y, vx: Math.cos(a) * s, vy: Math.sin(a) * s, life: 1.1 + Math.random() * 0.5, max: 1.6, c: colors[i % colors.length], kind: 0 });
    }
  }
  function confetti(x, y, colors) {
    const out = run && run.fw;
    if (!out) return;
    for (let i = 0; i < 18 && out.length < fwBudget(); i += 1) out.push({ x, y, vx: (Math.random() - 0.5) * 240, vy: -60 - Math.random() * 160, life: 1.2, max: 1.2, c: pick(colors), kind: 1, rot: Math.random() * 6 });
  }
  function effectsTick(dt, h) {
    const w = run.world;
    const celebrate = !run.special && !run.forge && (w.festival || (w.birthday && run.gold.done));
    if (celebrate) {
      run.fwNext -= dt;
      if (run.fwNext <= 0) {
        run.fwNext = h.lite ? 2.6 : 1.3 + Math.random();
        firework(h.W * (0.2 + Math.random() * 0.7), h.H * (0.12 + Math.random() * 0.4), w.festival ? festColors() : FEST_COLORS.gold, h.lite ? 22 : 36);
      }
    }
    if (w.festival && w.festival.theme === "snow" && !run.special && !run.forge) {
      while (run.snow.length < (h.lite ? 30 : 70)) run.snow.push({ x: Math.random() * h.W, y: Math.random() * h.H, s: 18 + Math.random() * 30, r: 1 + Math.random() * 1.8 });
      for (const f of run.snow) {
        f.x -= f.s * 1.6 * dt;
        f.y += f.s * dt;
        if (f.y > h.H + 4) f.y = -4;
        if (f.x < -4) f.x = h.W + 4;
      }
    }
    const P = run.fw;
    for (let i = P.length - 1; i >= 0; i -= 1) {
      const p = P[i];
      p.life -= dt;
      if (p.life <= 0) {
        P[i] = P[P.length - 1];
        P.pop();
        continue;
      }
      p.vy += (p.kind ? 220 : 40) * dt;
      p.vx *= 1 - 0.9 * dt;
      p.x += p.vx * dt;
      p.y += p.vy * dt;
      if (p.kind) p.rot += dt * 8;
    }
  }

  // ---------------------------------------------------------------------------
  // Drawing (world coordinates)
  // ---------------------------------------------------------------------------
  let moonImg = null;
  function moon() {
    if (moonImg) return moonImg;
    const c = document.createElement("canvas");
    c.width = c.height = 160;
    const x = c.getContext("2d");
    const glow = x.createRadialGradient(80, 80, 10, 80, 80, 80);
    glow.addColorStop(0, "rgba(220,235,255,0.55)");
    glow.addColorStop(0.35, "rgba(160,190,255,0.16)");
    glow.addColorStop(1, "rgba(120,150,255,0)");
    x.fillStyle = glow;
    x.fillRect(0, 0, 160, 160);
    const body = x.createRadialGradient(72, 72, 4, 80, 80, 26);
    body.addColorStop(0, "#fbfdff");
    body.addColorStop(1, "#c9d6ee");
    x.fillStyle = body;
    x.beginPath();
    x.arc(80, 80, 26, 0, Math.PI * 2);
    x.fill();
    x.fillStyle = "rgba(140,155,190,0.35)";
    for (const [cx, cy, r] of [[72, 74, 5], [88, 86, 4], [84, 70, 3], [70, 90, 3]]) {
      x.beginPath();
      x.arc(cx, cy, r, 0, Math.PI * 2);
      x.fill();
    }
    moonImg = c;
    return c;
  }

  function drawBack(ctx) {
    const h = host();
    if (!run || !h) return;
    if (run.story && window.RGStory) window.RGStory.draw("back", ctx, run);
    const n = run.world.night;
    if (n > 0) {
      ctx.save();
      ctx.fillStyle = `rgba(2,4,22,${(0.34 * n).toFixed(3)})`;
      ctx.fillRect(0, 0, h.W, h.H);
      ctx.globalAlpha = n;
      ctx.drawImage(moon(), h.W * 0.8 - 80, h.H * 0.17 - 80);
      ctx.restore();
    }
    if (run.fw.length) {
      ctx.save();
      ctx.globalCompositeOperation = "lighter";
      for (const p of run.fw) {
        if (p.kind) continue;
        const a = clamp(p.life / p.max, 0, 1);
        ctx.globalAlpha = a;
        ctx.fillStyle = p.c;
        ctx.fillRect(p.x - 1.6, p.y - 1.6, 3.2, 3.2);
        ctx.globalAlpha = a * 0.25;
        ctx.fillRect(p.x - p.vx * 0.05 - 1, p.y - p.vy * 0.05 - 1, 2, 2);
      }
      ctx.restore();
    }
    if (run.snow.length) {
      ctx.save();
      ctx.fillStyle = "rgba(255,255,255,0.75)";
      for (const f of run.snow) ctx.fillRect(f.x, f.y, f.r, f.r);
      ctx.restore();
    }
  }

  function drawMarks(ctx) {
    const h = host();
    if (!run || !h) return;
    const g = h.game;
    const t = g.time;
    if (run.pn) drawPanic(ctx, g, h);
    if (run.story && window.RGStory) window.RGStory.draw("marks", ctx, run);
    for (const e of g.enemies) {
      if (e.dead || !(e.xgold || e.xnight || e.xfest)) continue;
      ctx.save();
      ctx.translate(e.x, e.y);
      if (e.xgold) {
        ctx.globalCompositeOperation = "lighter";
        const grd = ctx.createRadialGradient(0, 0, e.r * 0.4, 0, 0, e.r * 2.4);
        grd.addColorStop(0, "rgba(255,214,106,0.55)");
        grd.addColorStop(1, "rgba(255,180,60,0)");
        ctx.fillStyle = grd;
        ctx.fillRect(-e.r * 2.4, -e.r * 2.4, e.r * 4.8, e.r * 4.8);
        ctx.strokeStyle = "rgba(255,236,170,0.9)";
        ctx.lineWidth = 2;
        ctx.beginPath();
        ctx.arc(0, 0, e.r * 1.35, t * 3, t * 3 + 1.4);
        ctx.stroke();
      } else if (e.xnight) {
        const cloak = 0.45 + 0.35 * Math.max(0, Math.sin(t * 2.3 + e.t));
        ctx.fillStyle = `rgba(8,0,22,${cloak.toFixed(2)})`;
        ctx.beginPath();
        ctx.arc(0, 0, e.r * 1.45, 0, Math.PI * 2);
        ctx.fill();
        ctx.globalCompositeOperation = "lighter";
        ctx.strokeStyle = "rgba(180,110,255,0.55)";
        ctx.lineWidth = 1.5;
        ctx.beginPath();
        ctx.arc(0, 0, e.r * 1.5, 0, Math.PI * 2);
        ctx.stroke();
        for (const s of [-1, 1]) {
          ctx.fillStyle = "rgba(255,60,90,0.95)";
          ctx.fillRect(-e.r * 0.55 - 3, s * e.r * 0.28 - 1.5, 6, 3);
          ctx.fillStyle = "rgba(255,60,90,0.25)";
          ctx.fillRect(-e.r * 0.55 - 7, s * e.r * 0.28 - 4, 14, 8);
        }
      } else {
        drawFestTarget(ctx, e, t);
      }
      ctx.restore();
    }
  }

  // white flags and the little panic bubbles
  function drawPanic(ctx, g, h) {
    for (const e of g.enemies) {
      if (e.dead || !e.flag || e.flag.spared) continue;
      const wave = Math.sin(run.t * 9) * 3;
      const px = e.x + e.r * 0.2;
      const py = e.y - e.r - 4;
      ctx.save();
      ctx.strokeStyle = "#d9dde6";
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.moveTo(px, e.y - e.r * 0.4);
      ctx.lineTo(px, py - 22);
      ctx.stroke();
      ctx.fillStyle = "#ffffff";
      ctx.beginPath();
      ctx.moveTo(px, py - 22);
      ctx.quadraticCurveTo(px + 9, py - 24 + wave, px + 18, py - 20);
      ctx.lineTo(px + 18, py - 10);
      ctx.quadraticCurveTo(px + 9, py - 14 + wave, px, py - 12);
      ctx.closePath();
      ctx.fill();
      // the 2.5 s mercy timer
      ctx.strokeStyle = "rgba(255,255,255,0.8)";
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.arc(e.x, e.y, e.r + 7, -Math.PI / 2, -Math.PI / 2 + Math.PI * 2 * Math.min(1, e.flag.t / 2.5));
      ctx.stroke();
      ctx.restore();
    }
    const B = run.pn.bubble;
    if (!B) return;
    const age = run.t - B.at;
    if (age > B.life || !B.e || (B.e.dead && !(B.e.flag && B.e.flag.spared))) {
      run.pn.bubble = null;
      return;
    }
    const size = h.H < 560 ? 12 : 14;
    ctx.save();
    ctx.font = `800 ${size}px system-ui, sans-serif`;
    const w = ctx.measureText(B.text).width + 16;
    const bh = size + 12;
    const x = clamp(B.e.x - w / 2, h.W * 0.2, h.W * 0.9 - w);
    const y = clamp(B.e.y - B.e.r - bh - 14, h.H * 0.17, h.H * 0.8 - bh);
    ctx.globalAlpha = Math.min(1, age * 8, (B.life - age) * 4);
    ctx.fillStyle = "rgba(255,255,255,0.95)";
    ctx.beginPath();
    if (ctx.roundRect) ctx.roundRect(x, y, w, bh, 8);
    else ctx.rect(x, y, w, bh);
    ctx.fill();
    ctx.beginPath();
    const tx = clamp(B.e.x, x + 10, x + w - 10);
    ctx.moveTo(tx - 5, y + bh);
    ctx.lineTo(B.e.x, Math.min(B.e.y - B.e.r, y + bh + 9));
    ctx.lineTo(tx + 5, y + bh);
    ctx.fill();
    ctx.fillStyle = "#14102a";
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    ctx.fillText(B.text, x + w / 2, y + bh / 2 + 1);
    ctx.restore();
  }

  function drawFestTarget(ctx, e, t) {
    const theme = e.xfest;
    const cs = FEST_COLORS[theme] || FEST_COLORS.gold;
    const r = e.r;
    ctx.globalCompositeOperation = "lighter";
    const grd = ctx.createRadialGradient(0, 0, 2, 0, 0, r * 2.2);
    grd.addColorStop(0, cs[0] + "aa");
    grd.addColorStop(1, cs[0] + "00");
    ctx.fillStyle = grd;
    ctx.fillRect(-r * 2.2, -r * 2.2, r * 4.4, r * 4.4);
    ctx.globalCompositeOperation = "source-over";
    if (theme === "lights") {
      // a diya: clay bowl and a flickering flame
      ctx.fillStyle = "#b5532a";
      ctx.beginPath();
      ctx.ellipse(0, r * 0.35, r * 1.05, r * 0.5, 0, 0, Math.PI);
      ctx.fill();
      ctx.fillStyle = "#e07a3a";
      ctx.fillRect(-r * 1.05, r * 0.25, r * 2.1, r * 0.2);
      const f = 1 + Math.sin(t * 18 + e.t) * 0.12;
      ctx.fillStyle = "#ffd56a";
      ctx.beginPath();
      ctx.ellipse(0, -r * 0.2, r * 0.28, r * 0.6 * f, 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = "#fff6d8";
      ctx.beginPath();
      ctx.ellipse(0, -r * 0.05, r * 0.12, r * 0.3 * f, 0, 0, Math.PI * 2);
      ctx.fill();
    } else if (theme === "colors" || theme === "spooky" || theme === "moon") {
      const c = theme === "colors" ? cs[Math.abs(Math.floor(e.t * 10)) % cs.length] : cs[0];
      ctx.fillStyle = c;
      ctx.beginPath();
      ctx.ellipse(0, -r * 0.1, r * 0.85, r, 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = "rgba(255,255,255,0.45)";
      ctx.beginPath();
      ctx.ellipse(-r * 0.3, -r * 0.45, r * 0.18, r * 0.3, -0.4, 0, Math.PI * 2);
      ctx.fill();
      ctx.strokeStyle = "rgba(255,255,255,0.6)";
      ctx.beginPath();
      ctx.moveTo(0, r * 0.9);
      ctx.lineTo(Math.sin(t * 3) * 3, r * 1.6);
      ctx.stroke();
      if (theme === "spooky") {
        ctx.fillStyle = "#1a0f00";
        ctx.fillRect(-r * 0.4, -r * 0.3, r * 0.22, r * 0.22);
        ctx.fillRect(r * 0.18, -r * 0.3, r * 0.22, r * 0.22);
      }
    } else {
      // a gift box / star crate
      ctx.rotate(Math.sin(t * 2 + e.t) * 0.15);
      ctx.fillStyle = cs[1] || cs[0];
      ctx.fillRect(-r * 0.8, -r * 0.7, r * 1.6, r * 1.4);
      ctx.fillStyle = cs[0];
      ctx.fillRect(-r * 0.15, -r * 0.7, r * 0.3, r * 1.4);
      ctx.fillRect(-r * 0.8, -r * 0.12, r * 1.6, r * 0.24);
      ctx.strokeStyle = "rgba(255,255,255,0.7)";
      ctx.lineWidth = 1.2;
      ctx.strokeRect(-r * 0.8, -r * 0.7, r * 1.6, r * 1.4);
    }
  }

  function drawFront(ctx) {
    const h = host();
    if (!run || !h) return;
    if (run.story && window.RGStory) window.RGStory.draw("front", ctx, run);
    if (run.fw.length) {
      ctx.save();
      for (const p of run.fw) {
        if (!p.kind) continue;
        ctx.globalAlpha = clamp(p.life / p.max, 0, 1);
        ctx.fillStyle = p.c;
        ctx.save();
        ctx.translate(p.x, p.y);
        ctx.rotate(p.rot);
        ctx.fillRect(-3, -1.5, 6, 3);
        ctx.restore();
      }
      ctx.restore();
    }
    const A = run.rw.anim;
    if (!A) return;
    const W = h.W;
    const H = h.H;
    const k = Math.min(1, A.t / A.dur);
    ctx.save();
    ctx.fillStyle = `rgba(30,110,255,${(0.16 + 0.06 * Math.sin(A.t * 40)).toFixed(3)})`;
    ctx.fillRect(0, 0, W, H);
    ctx.fillStyle = "rgba(200,230,255,0.06)";
    for (let y = (A.t * 260) % 6; y < H; y += 6) ctx.fillRect(0, y, W, 2);
    // the ship's path, unwinding
    ctx.globalCompositeOperation = "lighter";
    ctx.strokeStyle = "rgba(127,216,255,0.75)";
    ctx.lineWidth = 3;
    ctx.beginPath();
    const fr = A.frames;
    const upto = Math.round((fr.length - 1) * (1 - k * (2 - k)));
    for (let i = 0; i <= upto; i += 1) {
      if (i === 0) ctx.moveTo(fr[i].px, fr[i].py);
      else ctx.lineTo(fr[i].px, fr[i].py);
    }
    ctx.stroke();
    ctx.globalCompositeOperation = "source-over";
    ctx.font = "800 30px system-ui, sans-serif";
    ctx.textAlign = "center";
    ctx.fillStyle = "rgba(0,10,30,0.55)";
    ctx.fillText("◀◀  REWIND", W / 2 + 2, H * 0.6 + 2);
    ctx.fillStyle = "#bfeaff";
    ctx.fillText("◀◀  REWIND", W / 2, H * 0.6);
    ctx.font = "700 13px system-ui, sans-serif";
    ctx.fillStyle = "rgba(191,234,255,0.85)";
    ctx.fillText(`-${(3 * k).toFixed(1)} s`, W / 2, H * 0.6 + 22);
    ctx.restore();
  }

  // ---------------------------------------------------------------------------
  // Boss Forge: the fight
  // ---------------------------------------------------------------------------
  const FORGE_BOSS_AT = 20;
  function spawn() {
    const h = host();
    if (run && run.story && window.RGStory) return window.RGStory.spawn(run);
    if (!run || !run.forge || !h) return false;
    const F = run.forge;
    if (F.spawned) return true;
    if (run.t >= FORGE_BOSS_AT - 5 && !F.warned) {
      F.warned = true;
      h.flashEvent(`${F.by.toUpperCase()}'S BOSS IS COMING: ${F.design.name.toUpperCase()}`);
    }
    if (run.t < FORGE_BOSS_AT - 4) return false; // warm-up: normal enemies, so a few guns join
    if (run.t >= FORGE_BOSS_AT && h.game.enemies.filter((e) => e.kind !== "asteroid").length === 0 || run.t >= FORGE_BOSS_AT + 5) {
      F.spawned = true;
      const d = F.design;
      h.spawnForgeBoss({ body: d.body, name: d.name, tier: (XC.SIZES[d.size] || XC.SIZES.warship).tier, hpScale: 9 }, XC.traitsOf(d), d.hue);
    }
    return true;
  }
  function forgeTick(h, g) {
    const F = run.forge;
    if (F.won) {
      g.pendingPerks = 0;
      if (!g.bossDeath && run.t - F.wonAt > 1.2) {
        F.ended = true;
        h.endRun();
      }
    }
  }
  function finishForge(F) {
    const h = host();
    if (F.test) return h.toast({ title: F.won ? "Test: boss beaten" : "Test: boss won", text: "" });
    const won = Boolean(F.won);
    h.request("forge:finish", { ticket: F.ticket, won }).then((r) => {
      if (!r || !r.ok) {
        if (r && r.error) h.toast({ title: "Boss Forge", text: r.error });
        return;
      }
      if (r.counted === false) return h.toast({ title: "Fight too short", text: "Fights under 25 seconds don't count." });
      if (won) h.toast({ title: `You beat ${F.design.name}!`, text: r.coins ? `+${r.coins} coins for your first win against it.` : "Already beaten before: bragging rights only.", tone: "gold" });
      else h.toast({ title: `${F.design.name} wins`, text: r.bounty ? `${F.by} earns ${r.bounty} coins from your defeat. Rematch?` : `${F.by}'s boss stays undefeated. Rematch?` });
    });
  }

  // ---------------------------------------------------------------------------
  // Boss Forge: the workshop
  // ---------------------------------------------------------------------------
  const forge = { el: null, tab: "build", d: null, raf: 0, mine: [], replace: "", fight: null, busy: false };
  function freshDesign() {
    return { body: "carrier", size: "warship", gun: "", armor: "", move: "", hue: 0, name: "" };
  }
  function buildForge() {
    if (forge.el) return;
    const el = document.createElement("div");
    el.id = "forgeModal";
    el.className = "forge";
    el.hidden = true;
    el.setAttribute("role", "dialog");
    el.setAttribute("aria-modal", "true");
    el.setAttribute("aria-labelledby", "fgTitle");
    el.innerHTML = `
      <div class="fg-card">
        <header class="fg-head">
          <h2 id="fgTitle">BOSS FORGE</h2>
          <nav class="fg-tabs" role="tablist">
            <button type="button" data-tab="build" role="tab">Build</button>
            <button type="button" data-tab="mine" role="tab">My bosses</button>
            <button type="button" data-tab="fight" role="tab">Fight a friend</button>
          </nav>
          <button type="button" class="fg-close" aria-label="Close">✕</button>
        </header>
        <section class="fg-pane" data-pane="build">
          <div class="fg-stage">
            <div class="fg-viewbox"><canvas class="fg-view" width="10" height="10"></canvas></div>
            <div class="fg-meter"><span>POWER</span><b class="fg-pw">0</b><small>/ ${XC.BUDGET}</small><i><em></em></i></div>
            <input class="fg-name" maxlength="18" placeholder="Name your boss" autocomplete="off" spellcheck="false">
            <div class="fg-hues"></div>
          </div>
          <div class="fg-parts"></div>
          <footer class="fg-foot"><p class="fg-msg" aria-live="polite"></p><button type="button" class="fg-save">Forge &amp; get code</button></footer>
        </section>
        <section class="fg-pane" data-pane="mine"><div class="fg-mine"></div></section>
        <section class="fg-pane" data-pane="fight">
          <div class="fg-fight">
            <p class="fg-lead">Got a code from a friend? Beat their boss for coins. Lose, and <b>they</b> get the coins.</p>
            <div class="fg-codeline"><input class="fg-code" maxlength="9" placeholder="XXXX-XXXX" autocomplete="off" autocapitalize="characters" spellcheck="false"><button type="button" class="fg-find">Find boss</button></div>
            <p class="fg-fmsg" aria-live="polite"></p>
            <div class="fg-foe" hidden></div>
          </div>
        </section>
      </div>`;
    document.body.appendChild(el);
    forge.el = el;
    el.addEventListener("click", onForgeClick);
    el.querySelector(".fg-name").addEventListener("input", (e) => {
      forge.d.name = XC.cleanName(e.target.value);
      refreshBuild();
    });
    el.querySelector(".fg-code").addEventListener("keydown", (e) => {
      if (e.key === "Enter") findFoe();
    });
    el.addEventListener("keydown", (e) => {
      if (e.key === "Escape") {
        e.stopPropagation();
        closeForge();
      }
    });
  }

  function partChip(slot, id, p, on) {
    return `<button type="button" class="fg-chip${on ? " on" : ""}" data-slot="${slot}" data-id="${id}" title="${esc(p.text || "")}"><b>${esc(p.name)}</b>${p.text ? `<small>${esc(p.text)}</small>` : ""}<em>${p.cost ? `${p.cost}⚡` : "free"}</em></button>`;
  }
  function renderParts() {
    const d = forge.d;
    const box = forge.el.querySelector(".fg-parts");
    let html = `<h3>Body <small>its attack pattern</small></h3><div class="fg-grid">${Object.entries(XC.BODIES).map(([id, p]) => partChip("body", id, p, d.body === id)).join("")}</div>`;
    html += `<h3>Size</h3><div class="fg-row">${Object.entries(XC.SIZES).map(([id, p]) => partChip("size", id, p, d.size === id)).join("")}</div>`;
    for (const [slot, def] of Object.entries(XC.SLOTS)) {
      html += `<h3>${esc(def.name)}</h3><div class="fg-row">${partChip(slot, "", { name: "None", cost: 0 }, !d[slot])}${Object.entries(def.parts).map(([id, p]) => partChip(slot, id, p, d[slot] === id)).join("")}</div>`;
    }
    box.innerHTML = html;
    forge.el.querySelector(".fg-hues").innerHTML = XC.HUES.map((hu) => `<button type="button" class="fg-hue${d.hue === hu ? " on" : ""}" data-hue="${hu}" style="--sw:${host().skinGlow(d.body, hu)}" aria-label="Colour ${hu}"></button>`).join("");
    refreshBuild();
  }
  function refreshBuild() {
    const d = forge.d;
    const cost = XC.costOf(d);
    const el = forge.el;
    el.querySelector(".fg-pw").textContent = String(cost);
    const m = el.querySelector(".fg-meter");
    m.style.setProperty("--p", `${Math.min(100, (cost / XC.BUDGET) * 100)}%`);
    m.classList.toggle("over", cost > XC.BUDGET);
    const check = XC.cleanDesign(d);
    const msg = el.querySelector(".fg-msg");
    msg.textContent = check.ok ? `Losers pay you ${XC.bountyOf(d)} coins each.` : check.error;
    msg.classList.toggle("bad", !check.ok && cost > XC.BUDGET);
    el.querySelector(".fg-save").disabled = !check.ok || forge.busy;
    el.querySelector(".fg-save").textContent = forge.replace ? "Save changes (new code)" : "Forge & get code";
  }

  function onForgeClick(e) {
    const t = e.target.closest("button");
    if (!t) {
      if (e.target === forge.el) closeForge();
      return;
    }
    const h = host();
    if (t.classList.contains("fg-close")) return closeForge();
    if (t.dataset.tab) return setTab(t.dataset.tab);
    if (t.dataset.slot) {
      forge.d[t.dataset.slot] = t.dataset.id;
      h && h.beep(880, 0.02, 0.05, "triangle");
      return renderParts();
    }
    if (t.dataset.hue) {
      forge.d.hue = Number(t.dataset.hue);
      return renderParts();
    }
    if (t.classList.contains("fg-save")) return saveDesign();
    if (t.classList.contains("fg-find")) return findFoe();
    if (t.classList.contains("fg-launch")) return launchFight();
    const code = t.dataset.code;
    if (t.classList.contains("fg-share") && code) {
      const m = forge.mine.find((x) => x.code === code);
      if (m) shareBoss(m.code, m.design);
      return;
    }
    if (t.classList.contains("fg-edit") && code) {
      const m = forge.mine.find((x) => x.code === code);
      if (m) {
        forge.d = { ...m.design };
        forge.replace = code;
        forge.el.querySelector(".fg-name").value = forge.d.name;
        setTab("build");
      }
      return;
    }
    if (t.classList.contains("fg-del") && code) {
      if (t.dataset.sure !== "1") {
        t.dataset.sure = "1";
        t.textContent = "Tap again to delete";
        return;
      }
      h.request("forge:delete", { code }).then((r) => {
        if (r && r.ok) forge.mine = r.mine || [];
        renderMine(r && !r.ok ? r.error : "");
      });
    }
  }

  function setTab(tab) {
    forge.tab = tab;
    for (const b of forge.el.querySelectorAll(".fg-tabs button")) b.classList.toggle("on", b.dataset.tab === tab);
    for (const p of forge.el.querySelectorAll(".fg-pane")) p.hidden = p.dataset.pane !== tab;
    if (tab === "build") renderParts();
    if (tab === "mine") loadMine();
  }

  function needOnline(where) {
    const h = host();
    if (h && h.online()) return true;
    if (h) h.connect();
    if (where) {
      where.textContent = h && !h.signedIn() ? "Sign in (Settings > Account) to forge and fight bosses." : "Connect to the internet to use the Boss Forge.";
      where.classList.add("bad");
    }
    return false;
  }

  function saveDesign() {
    const h = host();
    const msg = forge.el.querySelector(".fg-msg");
    const check = XC.cleanDesign(forge.d);
    if (!check.ok) return;
    if (!needOnline(msg)) return;
    forge.busy = true;
    refreshBuild();
    msg.textContent = "Forging...";
    h.request("forge:save", { design: check.design, by: h.pilotName(), replace: forge.replace }).then((r) => {
      forge.busy = false;
      if (!r || !r.ok) {
        msg.textContent = (r && r.error) || "Couldn't forge it. Try again.";
        msg.classList.add("bad");
        return refreshBuild();
      }
      forge.mine = r.mine || [];
      forge.replace = "";
      h.sound && h.sound("power");
      h.toast({ title: `${check.design.name} is forged!`, text: `Boss code ${XC.showCode(r.code)}. Send it to a friend.`, tone: "gold" });
      setTab("mine");
      shareBoss(r.code, check.design);
    });
  }

  function loadMine() {
    const box = forge.el.querySelector(".fg-mine");
    if (!needOnline(null)) {
      box.innerHTML = `<p class="fg-empty">${host() && !host().signedIn() ? "Sign in (Settings > Account) to forge bosses." : "Connect to the internet to see your bosses."}</p>`;
      return;
    }
    box.innerHTML = '<p class="fg-empty">Loading...</p>';
    host().request("forge:mine", {}).then((r) => {
      if (r && r.ok) {
        forge.mine = r.mine || [];
        const news = forge.mine.reduce((a, m) => a + (m.news || 0), 0);
        if (news) host().toast({ title: "Boss bounty!", text: `Your bosses earned ${news} coins while you were away.`, tone: "gold" });
      }
      renderMine(r && !r.ok ? r.error : "");
    });
  }

  function renderMine(err) {
    const box = forge.el.querySelector(".fg-mine");
    if (err) {
      box.innerHTML = `<p class="fg-empty bad">${esc(err)}</p>`;
      return;
    }
    if (!forge.mine.length) {
      box.innerHTML = '<p class="fg-empty">No bosses yet. Build one, then send its code to your friends. Every time a friend loses to it, you earn coins.</p>';
      return;
    }
    box.innerHTML = forge.mine.map((m) => {
      const d = m.design;
      const body = XC.BODIES[d.body] ? XC.BODIES[d.body].name : d.body;
      const mods = XC.traitsOf(d).map((id) => {
        for (const s of Object.values(XC.SLOTS)) if (s.parts[id]) return s.parts[id].name;
        return id;
      });
      return `<article class="fg-boss" style="--h:${d.hue}deg">
        <canvas class="fg-mini" data-body="${esc(d.body)}" data-hue="${d.hue}" width="10" height="10"></canvas>
        <div class="fg-bi"><b>${esc(d.name)}</b><small>${esc(XC.SIZES[d.size].name)} ${esc(body)}${mods.length ? ` · ${esc(mods.join(", "))}` : ""}</small>
          <span class="fg-code-big">${XC.showCode(m.code)}</span>
          <span class="fg-stats"><i>${m.plays} fights</i><i>${m.losses} lost to it</i><i>${m.wins} beat it</i><i class="gold">${m.earned} coins earned</i></span></div>
        <div class="fg-bact"><button type="button" class="fg-share" data-code="${m.code}">Share</button><button type="button" class="fg-edit" data-code="${m.code}">Edit</button><button type="button" class="fg-del" data-code="${m.code}">Delete</button></div>
      </article>`;
    }).join("") + (forge.mine.length < XC.MAX_DESIGNS ? "" : `<p class="fg-empty">You can keep ${XC.MAX_DESIGNS} bosses.</p>`);
    paintMinis(box);
  }

  function paintMinis(root) {
    const h = host();
    if (!h) return;
    for (const c of root.querySelectorAll("canvas.fg-mini")) {
      const dpr = Math.min(2, window.devicePixelRatio || 1);
      const w = c.clientWidth || 96;
      const hh = c.clientHeight || 72;
      c.width = Math.round(w * dpr);
      c.height = Math.round(hh * dpr);
      const x = c.getContext("2d");
      x.setTransform(dpr, 0, 0, dpr, 0, 0);
      h.drawBossPreview(x, c.dataset.body, Number(c.dataset.hue) || 0, w / 2, hh / 2, Math.min(w, hh) / 190, 1.2);
    }
  }

  function findFoe() {
    const h = host();
    const msg = forge.el.querySelector(".fg-fmsg");
    msg.classList.remove("bad");
    const code = XC.cleanCode(forge.el.querySelector(".fg-code").value);
    const foe = forge.el.querySelector(".fg-foe");
    if (!code) {
      msg.textContent = "Boss codes have 8 letters and numbers, like ABCD-2345.";
      msg.classList.add("bad");
      return;
    }
    if (!needOnline(msg)) return;
    msg.textContent = "Looking for that boss...";
    h.request("forge:start", { code }).then((r) => {
      if (!r || !r.ok) {
        msg.textContent = (r && r.error) || "Couldn't find it.";
        msg.classList.add("bad");
        foe.hidden = true;
        return;
      }
      msg.textContent = "";
      forge.fight = r;
      const d = r.design;
      const body = XC.BODIES[d.body] ? XC.BODIES[d.body] : { name: d.body, text: "" };
      const mods = [];
      for (const [slot, def] of Object.entries(XC.SLOTS)) if (d[slot] && def.parts[d[slot]]) mods.push(`<li><b>${esc(def.parts[d[slot]].name)}</b> ${esc(def.parts[d[slot]].text)}</li>`);
      foe.innerHTML = `<canvas class="fg-mini big" data-body="${esc(d.body)}" data-hue="${d.hue}" width="10" height="10"></canvas>
        <div class="fg-fi"><small>${esc(r.by)}'s boss</small><b>${esc(d.name)}</b><span>${esc(XC.SIZES[d.size].name)} ${esc(body.name)}: ${esc(body.text)}</span>
        <ul>${mods.join("") || "<li>No mods: pure muscle.</li>"}</ul>
        <p class="fg-stakes">${r.beaten ? "You've beaten it before. A win now is for glory." : `Win: <b class="gold">+${r.prize} coins</b>.`} Lose: <b>${esc(r.by)}</b> gets ${r.bounty} coins.</p>
        <button type="button" class="fg-launch">Launch fight</button></div>`;
      foe.hidden = false;
      paintMinis(foe);
    });
  }

  function launchFight() {
    const r = forge.fight;
    if (!r) return;
    pendingForge = { ticket: r.ticket, code: r.code, design: r.design, by: r.by, bounty: r.bounty };
    closeForge();
    const start = $("startBtn");
    if (start) start.click();
  }

  // preview loop while the workshop is open
  function previewLoop(ts) {
    if (!forge.el || forge.el.hidden) {
      forge.raf = 0;
      return;
    }
    forge.raf = requestAnimationFrame(previewLoop);
    if (forge.tab !== "build") return;
    const c = forge.el.querySelector(".fg-view");
    const w = c.clientWidth;
    const hh = c.clientHeight;
    if (!w || !hh) return;
    const dpr = Math.min(2, window.devicePixelRatio || 1);
    if (c.width !== Math.round(w * dpr) || c.height !== Math.round(hh * dpr)) {
      c.width = Math.round(w * dpr);
      c.height = Math.round(hh * dpr);
    }
    const x = c.getContext("2d");
    x.setTransform(1, 0, 0, 1, 0, 0);
    x.clearRect(0, 0, c.width, c.height);
    x.setTransform(dpr, 0, 0, dpr, 0, 0);
    const d = forge.d;
    const size = (XC.SIZES[d.size] || XC.SIZES.warship).tier;
    const scale = (Math.min(w, hh) / 230) * (0.82 + size * 0.09) * (d.armor === "giant" ? 1.1 : 1);
    const t = ts / 1000;
    host().drawBossPreview(x, d.body, d.hue, w / 2 + Math.sin(t * 0.8) * 6, hh / 2 + Math.sin(t * 1.3) * 5, scale, t);
    // the mods, shown as auras
    x.save();
    x.globalCompositeOperation = "lighter";
    const cx = w / 2;
    const cy = hh / 2;
    const R = 64 * scale;
    if (d.armor === "shielded") {
      x.strokeStyle = `rgba(99,215,255,${0.35 + 0.2 * Math.sin(t * 3)})`;
      x.lineWidth = 3;
      x.beginPath();
      x.arc(cx, cy, R * 1.35, 0, Math.PI * 2);
      x.stroke();
    }
    const auras = { venomous: "157,255,74", frost: "191,246,255", storm: "255,246,168", vampiric: "255,92,138", volatile: "255,179,71" };
    if (auras[d.gun]) {
      for (let i = 0; i < 6; i += 1) {
        const a = t * 1.4 + (i / 6) * Math.PI * 2;
        x.fillStyle = `rgba(${auras[d.gun]},0.8)`;
        x.beginPath();
        x.arc(cx + Math.cos(a) * R * 1.15, cy + Math.sin(a) * R * 0.8, 3, 0, Math.PI * 2);
        x.fill();
      }
    }
    x.restore();
  }

  function openForge(tab) {
    const h = host();
    if (!h) return;
    buildForge();
    if (!forge.d) forge.d = freshDesign();
    forge.el.hidden = false;
    forge.el.querySelector(".fg-name").value = forge.d.name;
    setTab(tab || "build");
    if (!forge.raf) forge.raf = requestAnimationFrame(previewLoop);
    if (!h.online()) h.connect();
  }
  function closeForge() {
    if (forge.el) forge.el.hidden = true;
  }

  // ---- sharing ------------------------------------------------------------------
  function shareCard(code, d) {
    const c = document.createElement("canvas");
    c.width = 1080;
    c.height = 600;
    const x = c.getContext("2d");
    const bg = x.createLinearGradient(0, 0, 1080, 600);
    bg.addColorStop(0, "#070b1a");
    bg.addColorStop(1, "#1a0b24");
    x.fillStyle = bg;
    x.fillRect(0, 0, 1080, 600);
    for (let i = 0; i < 90; i += 1) {
      x.fillStyle = `rgba(255,255,255,${(0.2 + ((i * 37) % 60) / 100).toFixed(2)})`;
      x.fillRect((i * 151) % 1080, (i * 97) % 600, 2, 2);
    }
    host().drawBossPreview(x, d.body, d.hue, 300, 300, 2.3, 1.1);
    x.textAlign = "left";
    x.fillStyle = "#7fd8ff";
    x.font = "700 30px system-ui, sans-serif";
    x.fillText("ROCKET GUARDIAN · BOSS FORGE", 560, 120);
    x.fillStyle = "#ffffff";
    x.font = "900 64px system-ui, sans-serif";
    x.fillText(d.name.toUpperCase(), 560, 200, 480);
    x.fillStyle = "#c9d6ee";
    x.font = "500 30px system-ui, sans-serif";
    x.fillText(`${XC.SIZES[d.size].name} ${XC.BODIES[d.body].name}`, 560, 248, 480);
    x.fillStyle = "#ffd56a";
    x.font = "600 30px system-ui, sans-serif";
    x.fillText("Can you beat my boss?", 560, 340);
    x.fillStyle = "rgba(255,255,255,0.08)";
    x.fillRect(560, 370, 440, 110);
    x.fillStyle = "#ffffff";
    x.font = "900 72px ui-monospace, monospace";
    x.fillText(XC.showCode(code), 584, 452);
    x.fillStyle = "#9aa8c7";
    x.font = "500 24px system-ui, sans-serif";
    x.fillText("Menu › Boss Forge › Fight a friend", 560, 530);
    return c.toDataURL("image/png");
  }
  function shareBoss(code, d) {
    const h = host();
    const text = `I forged a boss in Rocket Guardian: ${d.name}. Beat it if you can! Boss code: ${XC.showCode(code)} (Menu > Boss Forge > Fight a friend) ${PLAY_URL}`;
    try {
      if (window.AndroidShare && typeof window.AndroidShare.shareImage === "function") {
        window.AndroidShare.shareImage(shareCard(code, d), text);
        return;
      }
    } catch {
      // fall through
    }
    if (navigator.share) {
      navigator.share({ text }).catch(() => {});
      return;
    }
    const done = () => h.toast({ title: "Copied", text: `Boss code ${XC.showCode(code)} and invite copied. Paste it to a friend.` });
    try {
      navigator.clipboard.writeText(text).then(done, () => h.toast({ title: "Your boss code", text: XC.showCode(code) }));
    } catch {
      h.toast({ title: "Your boss code", text: XC.showCode(code) });
    }
  }

  // ---------------------------------------------------------------------------
  // Settings rows and menu buttons
  // ---------------------------------------------------------------------------
  function wireSettings() {
    const bl = $("bloomToggle");
    if (bl) {
      bl.checked = S().bloom !== false;
      bl.addEventListener("change", () => {
        S().bloom = bl.checked;
        host() && host().saveGame();
      });
      $("settingsBtn") && $("settingsBtn").addEventListener("click", () => setTimeout(() => { bl.checked = S().bloom !== false; }, 50));
    }
    const bg = $("bgSelect");
    if (bg) {
      const STYLES = ["premium", "horizon", "nova", "zones", "deep", "rift", "classic"];
      // Guardian Deep Space becomes everyone's background once
      if (S() && !S().premBg) {
        S().premBg = 1; S().hznBg = 1;
        if (!S().bgStyle || ["classic", "nova", "horizon"].includes(S().bgStyle)) S().bgStyle = "premium";
        host() && host().saveGame();
      }
      const val = () => (STYLES.includes(S().bgStyle) ? S().bgStyle : "premium");
      bg.value = val();
      bg.addEventListener("change", () => {
        S().bgStyle = STYLES.includes(bg.value) ? bg.value : "premium";
        host() && host().saveGame();
      });
      $("settingsBtn") && $("settingsBtn").addEventListener("click", () => setTimeout(() => { bg.value = val(); }, 50));
    }
    const sel = $("novaSelect");
    const mo = $("bdayMonth");
    const day = $("bdayDay");
    if (!sel || !mo || !day) return;
    if (!day.options.length) {
      day.innerHTML = '<option value="">Day</option>' + Array.from({ length: 31 }, (_, i) => `<option value="${i + 1}">${i + 1}</option>`).join("");
    }
    const sync = () => {
      sel.value = novaMode();
      const b = birthday();
      mo.value = b ? String(Number(b.slice(0, 2))) : "";
      day.value = b ? String(Number(b.slice(3))) : "";
    };
    sync();
    sel.addEventListener("change", () => {
      S().novaMode = sel.value;
      host() && host().saveGame();
      if (sel.value !== "off") say(sel.value === "voice" ? "Radio check. You'll hear me in flight." : "Text only. I'll keep my voice down.", { force: true, mood: "calm" });
      else hush();
    });
    const saveBday = () => {
      const b = mo.value && day.value ? XC.cleanBirthday(`${mo.value}-${day.value}`) : "";
      S().birthday = b;
      host() && host().saveGame();
    };
    mo.addEventListener("change", saveBday);
    day.addEventListener("change", saveBday);
    $("settingsBtn") && $("settingsBtn").addEventListener("click", () => setTimeout(sync, 50));
  }

  function wireMenu() {
    const b = $("forgeBtn");
    if (b) b.addEventListener("click", () => openForge());
  }


  // ---------------------------------------------------------------------------
  // Pilot profile: create your pilot (name + portrait) after signing in, and
  // edit it any time from the pilot plate on the menu.
  // ---------------------------------------------------------------------------
  const AVATARS = [
    { name: "Azure", ring: "#6fd0ff" },
    { name: "Violet", ring: "#8f7bff" },
    { name: "Neon", ring: "#ff4fc8" },
    { name: "Inferno", ring: "#ff6a3d" },
    { name: "Toxic", ring: "#7dff4f" },
    { name: "Emerald", ring: "#3dffa8" },
    { name: "Gold", ring: "#ffc83d" },
    { name: "Shadow", ring: "#c9d0dc" }
  ];
  const AV_SRC = "menu3/avatars8.webp?v=1";
  // Banners: the strip behind your pilot (profile card and the menu plate).
  // A few are earned: reach a level, or clear story chapters.
  const BANNERS = [
    { name: "Nebula Gate" }, { name: "Star Citadel" }, { name: "Sky Isles" }, { name: "Launch Pad" },
    { name: "Crimson Rift" }, { name: "Emerald Deep" }, { name: "Mars Run" }, { name: "Cyber Grid" },
    { name: "Time Warp", lv: 5 }, { name: "Squadron" }, { name: "Victory", lv: 10 }, { name: "Dragon Forge", story: 3 },
    { name: "Sunset Isles", lv: 20 }, { name: "Duel" }
  ];
  const BN_SRC = "menu3/banners.webp?v=1";
  const pilot = { el: null, mode: "create", av: 0, bn: 0 };
  function pilotLevel() {
    const m = /(\d+)/.exec((($("axLv") || {}).textContent || ""));
    return m ? Number(m[1]) : 1;
  }
  function bannerLock(i) {
    const b = BANNERS[i];
    if (b.lv && pilotLevel() < b.lv) return `Lv ${b.lv}`;
    if (b.story && (Number(S().storyClears) || 0) < b.story) return `Story ${b.story}`;
    return "";
  }
  function bnIndex() {
    const i = Math.floor(Number(S().pilotBanner));
    return i >= 0 && i < BANNERS.length && !bannerLock(i) ? i : 0;
  }
  function bnStyle(i, shade) {
    const pos = `background-position:center,0 ${(i / (BANNERS.length - 1)) * 100}%`;
    const g = shade || "linear-gradient(transparent, transparent)";
    return `background-image:${g},url(${BN_SRC});background-size:100% 100%,100% ${BANNERS.length * 100}%;${pos}`;
  }
  function avIndex() {
    const i = Math.floor(Number(S().pilotAvatar));
    return i >= 0 && i < AVATARS.length ? i : 0;
  }
  function avStyle(i) {
    // one strip of 8 portraits; show the i-th
    return `background-image:url(${AV_SRC});background-size:800% 100%;background-position:${(i / (AVATARS.length - 1)) * 100}% 0;--ring:${AVATARS[i].ring}`;
  }
  function cleanPilotName(v) {
    return String(v || "").replace(/[^\p{L}\p{N} _.-]/gu, "").replace(/\s+/g, " ").trim().slice(0, 16);
  }
  function applyAvatar() {
    const i = avIndex();
    const bi = bnIndex();
    if (S().pilotMade) {
      document.querySelectorAll(".m3-profile").forEach((b) => {
        if (b.dataset.bn === String(bi)) return;
        b.dataset.bn = String(bi);
        b.classList.add("has-banner");
        b.style.setProperty("--pl-banner", `url(${BN_SRC})`);
        b.style.setProperty("--pl-bnpos", `0 ${(bi / (BANNERS.length - 1)) * 100}%`);
        b.style.setProperty("--pl-bnsize", `100% ${BANNERS.length * 100}%`);
      });
    }
    document.querySelectorAll(".m3-avatar").forEach((img) => {
      if (!S().pilotMade && !S().pilotAvatar) return;
      if (img.dataset.av === String(i)) return;
      img.dataset.av = String(i);
      img.src = AV_SRC;
      img.style.objectFit = "cover";
      img.style.objectPosition = `${(i / (AVATARS.length - 1)) * 100}% 0`;
      img.style.boxShadow = `0 0 0 calc(0.4 * var(--h)) ${AVATARS[i].ring}, 0 0 calc(1.6 * var(--h)) ${AVATARS[i].ring}aa`;
    });
  }
  function buildPilot() {
    if (pilot.el) return;
    const el = document.createElement("div");
    el.id = "pilotModal";
    el.className = "pilot-modal";
    el.hidden = true;
    el.setAttribute("role", "dialog");
    el.setAttribute("aria-modal", "true");
    el.setAttribute("aria-labelledby", "plTitle");
    el.innerHTML = `
      <div class="pl-card">
        <button type="button" class="pl-close" aria-label="Close">✕</button>
        <div class="pl-show">
          <div class="pl-banner"></div>
          <div class="pl-big"></div>
          <b class="pl-name" data-no-i18n>Pilot</b>
          <span class="pl-rank"></span>
          <div class="pl-stats"></div>
        </div>
        <div class="pl-form">
          <h2 id="plTitle">CREATE YOUR PILOT</h2>
          <p class="pl-lead">This is how other pilots see you on leaderboards and in online battles.</p>
          <label class="pl-field"><span>Pilot name</span>
            <input class="pl-input arcade-input" maxlength="16" placeholder="Your pilot name" autocomplete="nickname" spellcheck="false">
          </label>
          <span class="pl-label">Choose your look</span>
          <div class="pl-avs" role="radiogroup" aria-label="Pilot portrait">
            ${AVATARS.map((a, i) => `<button type="button" class="pl-av" data-av="${i}" role="radio" aria-label="${a.name}" style="${avStyle(i)}"><i>${a.name}</i></button>`).join("")}
          </div>
          <span class="pl-label pl-bnlabel">Banner <em class="pl-bnname"></em></span>
          <div class="pl-bns" role="radiogroup" aria-label="Pilot banner">
            ${BANNERS.map((b, i) => `<button type="button" class="pl-bn" data-bn="${i}" role="radio" aria-label="${b.name}" style="${bnStyle(i)}"><i></i></button>`).join("")}
          </div>
          <p class="pl-msg" aria-live="polite"></p>
          <div class="pl-foot">
            <button type="button" class="pl-skip">Skip for now</button>
            <button type="button" class="pl-go">Create pilot</button>
          </div>
        </div>
      </div>`;
    document.body.appendChild(el);
    pilot.el = el;
    const input = el.querySelector(".pl-input");
    input.addEventListener("input", refreshPilot);
    input.addEventListener("keydown", (e) => {
      if (e.key === "Enter") savePilot();
    });
    el.addEventListener("click", (e) => {
      const av = e.target.closest(".pl-av");
      if (av) {
        pilot.av = Number(av.dataset.av) || 0;
        tap(880);
        return refreshPilot();
      }
      const bn = e.target.closest(".pl-bn");
      if (bn) {
        const i = Number(bn.dataset.bn) || 0;
        const lock = bannerLock(i);
        const msg = el.querySelector(".pl-msg");
        if (lock) {
          msg.textContent = BANNERS[i].story ? `${BANNERS[i].name}: clear ${BANNERS[i].story} story chapters to unlock.` : `${BANNERS[i].name}: reach level ${BANNERS[i].lv} to unlock.`;
          msg.classList.remove("bad");
          tap(440);
          return;
        }
        pilot.bn = i;
        tap(940);
        return refreshPilot();
      }
      if (e.target.closest(".pl-go")) return savePilot();
      if (e.target.closest(".pl-skip, .pl-close")) return closePilot(true);
      if (e.target === el && pilot.mode === "edit") closePilot(false);
    });
    el.addEventListener("keydown", (e) => {
      if (e.key === "Escape") {
        e.stopPropagation();
        closePilot(true);
      }
    });
  }
  function tap(f) {
    const h = host();
    if (h) h.beep(f || 990, 0.012, 0.05, "sine");
  }
  function refreshPilot() {
    const el = pilot.el;
    if (!el) return;
    const name = cleanPilotName(el.querySelector(".pl-input").value);
    el.querySelector(".pl-big").setAttribute("style", avStyle(pilot.av));
    el.querySelector(".pl-name").textContent = name || "Your name";
    el.querySelectorAll(".pl-av").forEach((b) => {
      const on = Number(b.dataset.av) === pilot.av;
      b.classList.toggle("on", on);
      b.setAttribute("aria-checked", on ? "true" : "false");
    });
    el.style.setProperty("--ring", AVATARS[pilot.av].ring);
    el.querySelector(".pl-banner").setAttribute("style", bnStyle(pilot.bn, "linear-gradient(180deg, transparent 55%, rgba(10,15,28,.9))"));
    el.querySelector(".pl-bnname").textContent = BANNERS[pilot.bn].name;
    el.querySelectorAll(".pl-bn").forEach((b) => {
      const i = Number(b.dataset.bn);
      const lock = bannerLock(i);
      b.classList.toggle("on", i === pilot.bn);
      b.classList.toggle("locked", Boolean(lock));
      b.setAttribute("aria-checked", i === pilot.bn ? "true" : "false");
      b.querySelector("i").textContent = lock ? `🔒 ${lock}` : "";
    });
    const msg = el.querySelector(".pl-msg");
    msg.textContent = name.length && name.length < 3 ? "At least 3 letters or numbers." : "";
    msg.classList.toggle("bad", Boolean(msg.textContent));
  }
  function openPilot(mode) {
    buildPilot();
    const el = pilot.el;
    const h = host();
    pilot.mode = mode === "edit" ? "edit" : "create";
    pilot.av = avIndex();
    pilot.bn = bnIndex();
    const create = pilot.mode === "create";
    el.querySelector("#plTitle").textContent = create ? "CREATE YOUR PILOT" : "PILOT PROFILE";
    el.querySelector(".pl-go").textContent = create ? "Create pilot" : "Save";
    el.querySelector(".pl-skip").hidden = !create;
    el.querySelector(".pl-close").hidden = create;
    const current = h ? h.pilotName() : "";
    el.querySelector(".pl-input").value = current && current !== "pilot" ? current : "";
    const txt = (id) => (($(id) || {}).textContent || "").trim();
    el.querySelector(".pl-rank").textContent = [txt("lbRank") || "Rookie", txt("axLv") || "Lv. 1"].join(" · ");
    const st = S();
    const stats = [["Best", txt("lbBest") || "First flight"], ["Story", `${Number(st.storyClears) || 0} cleared`]];
    el.querySelector(".pl-stats").innerHTML = stats.map(([k, v]) => `<span><small>${esc(k)}</small><b>${esc(v)}</b></span>`).join("");
    el.hidden = false;
    refreshPilot();
    if (!(h && h.touch)) setTimeout(() => el.querySelector(".pl-input").focus(), 60);
  }
  function savePilot() {
    const el = pilot.el;
    const h = host();
    if (!el || !h) return;
    const name = cleanPilotName(el.querySelector(".pl-input").value);
    if (name.length < 3) {
      const msg = el.querySelector(".pl-msg");
      msg.textContent = "Pick a name with at least 3 letters or numbers.";
      msg.classList.add("bad");
      el.querySelector(".pl-input").focus();
      return;
    }
    const was = pilot.mode;
    h.setPilotName(name);
    S().pilotAvatar = pilot.av;
    S().pilotBanner = pilot.bn;
    S().pilotMade = 1;
    h.saveGame();
    applyAvatar();
    tap(1320);
    el.hidden = true;
    if (was === "create") h.toast({ title: `Welcome, ${name}!`, text: "Your pilot is ready. Tap your portrait any time to change it." });
  }
  function closePilot(skipped) {
    const el = pilot.el;
    if (!el) return;
    el.hidden = true;
    if (skipped && pilot.mode === "create") {
      // keep the auto callsign; don't ask again (the portrait still opens it)
      S().pilotMade = 1;
      const h = host();
      if (h) h.saveGame();
    }
  }
  // first time on the menu after signing in (or choosing guest): create a pilot
  function pilotWatch() {
    const h = host();
    // a battle started underneath: step aside (it asks again next time on the menu)
    if (h && pilot.el && !pilot.el.hidden && h.game.mode !== "menu") pilot.el.hidden = true;
    if (h && !S().pilotMade && h.game.mode === "menu" && S().loginSeen && !S().loggedOut) {
      const busy = document.querySelector(".login-screen:not([hidden]), .key-modal:not([hidden]), .spin-modal:not([hidden]), .royale-reveal:not([hidden]), .rg-brief:not([hidden]), .forge:not([hidden]), .pilot-modal:not([hidden])");
      const boot = window.SDBoot && window.SDBoot.isOpen && window.SDBoot.isOpen();
      const overlay = [...document.querySelectorAll(".overlay.active")].some((o) => o.id !== "menu");
      if (!busy && !boot && !overlay) openPilot("create");
    }
    applyAvatar();
    setTimeout(pilotWatch, 1500);
  }
  function wirePilot() {
    // the pilot plate on the menu opens the profile (the gear still opens Settings)
    document.addEventListener("click", (e) => {
      const b = e.target.closest && e.target.closest(".m3-profile, .lb-pilot, .ax-plate");
      if (!b) return;
      e.preventDefault();
      e.stopImmediatePropagation();
      tap();
      openPilot("edit");
    }, true);
    setTimeout(pilotWatch, 2500);
  }

  window.RGX = { runStart, update, frozen, hit, kill, dying, runEnd, spawn, drawBack, drawMarks, drawFront, rewind, openForge, say, _state: () => run,
    missionStats: () => ({ ...(run ? run.ms : lastStats || {}) }),
    speaking: () => Boolean(nova.el && nova.el.classList.contains("on")),
    openPilot,
    // test hook (only with the rgxTest flag set): queue a forge fight without the server
    _testForge(design, by) {
      if (!testFlags()) return false;
      pendingForge = { ticket: "test", code: "TEST2345", design, by: by || "Tester", bounty: 50, test: true };
      return true;
    } };

  function init() {
    wireSettings();
    wireMenu();
    wirePilot();
    buildRw();
    if (window.speechSynthesis && window.speechSynthesis.addEventListener) window.speechSynthesis.addEventListener("voiceschanged", () => { nova.voice = null; });
  }
  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", init);
  else init();
})();

// ---- Living menu: the lobby art leans with the mouse or the phone's tilt ----
(function menuParallax() {
  const lobby = document.getElementById("artLobby");
  if (!lobby || !lobby.classList.contains("alive")) return;
  if (window.matchMedia && matchMedia("(prefers-reduced-motion: reduce)").matches) return;
  let tx = 0, ty = 0, x = 0, y = 0, raf = 0;
  const clamp = (v) => Math.max(-1, Math.min(1, v));
  const kick = () => { if (!raf) raf = requestAnimationFrame(step); };
  function step() {
    raf = 0;
    x += (tx - x) * 0.08;
    y += (ty - y) * 0.08;
    lobby.style.setProperty("--px", x.toFixed(3));
    lobby.style.setProperty("--py", y.toFixed(3));
    if (Math.abs(tx - x) > 0.002 || Math.abs(ty - y) > 0.002) kick();
  }
  window.addEventListener("pointermove", (e) => {
    if (e.pointerType === "touch") return;
    tx = clamp((e.clientX / innerWidth - 0.5) * 2);
    ty = clamp((e.clientY / innerHeight - 0.5) * 2);
    kick();
  }, { passive: true });
  window.addEventListener("deviceorientation", (e) => {
    if (e.beta == null || e.gamma == null) return;
    const a = (screen.orientation && screen.orientation.angle) || window.orientation || 0;
    let px, py;
    if (a === 90) { px = e.beta / 18; py = -e.gamma / 18 - 2; }
    else if (a === 270 || a === -90) { px = -e.beta / 18; py = e.gamma / 18 - 2; }
    else { px = e.gamma / 18; py = (e.beta - 45) / 18; }
    tx = clamp(px);
    ty = clamp(py);
    kick();
  }, { passive: true });
})();
