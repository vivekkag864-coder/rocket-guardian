// Cyber Infiltration: the screens of the hacking mode. The rules live in
// cyber-core.js (shared with the server); this file draws them, takes touch
// input, keeps time, talks to the server through window.RGCyberHost, and
// never decides rewards itself.
(function () {
  "use strict";
  const C = window.RocketGuardianCyber;
  if (!C || typeof document === "undefined") return;
  const H = () => window.RGCyberHost || null;
  const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v));
  const lerp = (a, b, k) => a + (b - a) * k;
  const mod = (v, n) => ((v % n) + n) % n;
  const now = () => performance.now();

  // ---------------------------------------------------------------------------
  // Words
  // ---------------------------------------------------------------------------
  const KIND = {
    cipher: { name: "Alien Data Reconstruction", short: "CIPHER", rule: "Each ring is a reel of alien glyphs. Tap the left or right of a ring to turn it. When the glyph in the bright read slot of every ring matches the KEY column, the data decrypts.", coupled: "Linked rings (shown by the chain marks) turn together.", hidden: "Some rings are secretly linked. Watch what moves." },
    firewall: { name: "Multi-Layer Firewall", short: "FIREWALL", rule: "Every tap flips the node and the nodes in its pattern (shown below). Switch every node off to break the layer; the next layer then rises.", torus: "Patterns wrap around the edges.", locks: "Sealed nodes can't be tapped, but they still flip.", hidden: "The flip pattern is undocumented. Test a node, learn the shape." },
    circuit: { name: "Circuit Routing", short: "CIRCUIT", rule: "Tap a tile to turn it clockwise. Route power from the source on the left to the core on the right. Lit conduits carry power.", locks: "Bolted tiles can't turn.", counter: "The AI turns a tile of its own every few moves." },
    pattern: { name: "Pattern Recognition", short: "PATTERN", rule: "Values are hex digits 0 to B; after B they wrap to 0. Find the rule behind the five values and pick the one that comes next. A wrong pick raises the trace." },
    logic: { name: "Security Sequence", short: "SEQUENCE", rule: "Deduce the access code. No symbol repeats. After each transmission: ● a right symbol in the right place, ○ a right symbol in the wrong place.", lie: "This AI lies once: one answer's ● count is off by one." },
    signal: { name: "Signal Interception", short: "SIGNAL", rule: "Tune your carrier (cyan) until it lies exactly over the intercepted signal (amber). Frequency, phase and gain each change its shape.", harmonic: "A harmonic is mixed in: tune HARM too.", counter: "" },
    memory: { name: "Memory Encryption", short: "MEMORY", rule: "Watch the nodes light up, then repeat the sequence. A wrong node raises the trace and the sequence plays again.", reverse: "Enter the sequence in REVERSE order." },
    quantum: { name: "Quantum Network", short: "QUANTUM", rule: "Tap a qubit to flip it between |0⟩ and |1⟩. A solid link needs equal qubits, a dashed ≠ link needs different ones. Satisfy every link.", entangle: "Entangled pairs (violet arcs) flip together.", counter: "The AI flips qubits of its own every few moves." },
    hunt: { name: "Hidden-Code Discovery", short: "HUNT", rule: "Encryption keys hide in the grid. Probe a cell: it shows the distance (steps across and down added) to the nearest key you haven't found. Find every key before the probes run out.", hidden: "The distance metric is unknown. Deduce it from the readings." }
  };
  const FX_NAMES = { datastream: "Data Stream engine", glitchfire: "Glitch Fire engine", holoscan: "Holo Scan cockpit" };
  const AI_LINES = {
    start: ["Intrusion detected. Engaging countermeasures.", "Unauthorised handshake. Tracing source.", "You should not be here."],
    stage: ["Layer compromised. Re-routing.", "Sector lost. Raising defences.", "Impressive. It will not happen again."],
    error: ["Anomaly logged. Trace rising.", "Wrong. I see you now.", "Pattern mismatch. Closing in."],
    counter: ["Counter-intrusion executed.", "Rewriting your work.", "Reversing your progress."]
  };

  // ---------------------------------------------------------------------------
  // Sound: tiny synthesised cues, only when the game's sound is on
  // ---------------------------------------------------------------------------
  let ac = null;
  function blip(freq, dur = 0.08, type = "sine", vol = 0.05, slide = 0) {
    const h = H();
    if (!h || !h.sfxOn()) return;
    try {
      ac = ac || new (window.AudioContext || window.webkitAudioContext)();
      if (ac.state === "suspended") ac.resume();
      const t = ac.currentTime;
      const o = ac.createOscillator();
      const g = ac.createGain();
      o.type = type;
      o.frequency.setValueAtTime(freq, t);
      if (slide) o.frequency.exponentialRampToValueAtTime(Math.max(40, freq * slide), t + dur);
      g.gain.setValueAtTime(vol, t);
      g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
      o.connect(g);
      g.connect(ac.destination);
      o.start(t);
      o.stop(t + dur + 0.02);
    } catch {
      /* no audio */
    }
  }
  const SFX = {
    tap: () => blip(880, 0.04, "square", 0.025),
    turn: () => blip(520, 0.05, "triangle", 0.04, 1.4),
    error: () => { blip(160, 0.22, "sawtooth", 0.06, 0.6); blip(110, 0.25, "square", 0.03); },
    stage: () => { blip(660, 0.09, "triangle", 0.05); setTimeout(() => blip(990, 0.12, "triangle", 0.05), 90); setTimeout(() => blip(1320, 0.18, "sine", 0.05), 190); },
    counter: () => blip(240, 0.3, "sawtooth", 0.05, 0.5),
    win: () => [523, 659, 784, 1046].forEach((f, i) => setTimeout(() => blip(f, 0.22, "triangle", 0.06), i * 110)),
    fail: () => [330, 262, 196].forEach((f, i) => setTimeout(() => blip(f, 0.28, "sawtooth", 0.05), i * 140)),
    probe: () => blip(1200, 0.05, "sine", 0.04, 0.7),
    key: () => { blip(880, 0.1, "triangle", 0.06); setTimeout(() => blip(1760, 0.16, "sine", 0.05), 80); }
  };

  // ---------------------------------------------------------------------------
  // State
  // ---------------------------------------------------------------------------
  const S = {
    built: false,
    open: false,
    tab: "protocols",
    sel: 1,
    m: null,
    ticket: "",
    practice: false,
    timer: 0,
    timeLeft: 0,
    paused: false,
    block: 0, // input blocked until (intro/transition)
    overlay: null,
    raf: 0,
    last: 0,
    anim: {},
    parts: [],
    banner: null,
    flash: 0,
    flashCol: "#ff3b5c",
    shake: 0,
    feed: [],
    mem: null,
    draft: [],
    busy: false,
    phaseShown: "",
    startedAt: 0,
    retryTimer: 0
  };
  let root;
  let board;
  let bctx;
  let dpr = 1;

  const h = (tag, cls, html) => {
    const e = document.createElement(tag);
    if (cls) e.className = cls;
    if (html != null) e.innerHTML = html;
    return e;
  };
  const esc = (t) => String(t).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);

  // ---------------------------------------------------------------------------
  // DOM
  // ---------------------------------------------------------------------------
  function build() {
    if (S.built) return;
    S.built = true;
    root = h("section", "cx");
    root.id = "cyber";
    root.hidden = true;
    root.setAttribute("aria-label", "Cyber Infiltration");
    root.innerHTML = `
      <div class="cx-grid" aria-hidden="true"></div>
      <div class="cx-hub">
        <header class="cx-head">
          <button class="cx-back" type="button" data-cx="exit"><i aria-hidden="true"></i><span>Exit</span></button>
          <div class="cx-title"><b>CYBER INFILTRATION</b><small>AI security breach program</small></div>
          <div class="cx-op"><span class="cx-link" data-cx-link></span><span class="cx-opname" data-cx-opname>Operator</span><span class="cx-badges" data-cx-badges>0 / 8</span></div>
        </header>
        <nav class="cx-tabs" role="tablist">
          <button type="button" role="tab" data-cx="tab" data-tab="protocols" aria-selected="true">Protocols</button>
          <button type="button" role="tab" data-cx="tab" data-tab="loadout" aria-selected="false">Loadout</button>
        </nav>
        <div class="cx-body">
          <div class="cx-protocols" data-cx-pane="protocols">
            <div class="cx-rail" data-cx-rail></div>
            <article class="cx-brief" data-cx-brief></article>
          </div>
          <div class="cx-loadout" data-cx-pane="loadout" hidden></div>
        </div>
      </div>
      <div class="cx-mission" hidden>
        <header class="cx-hud">
          <div class="cx-hud-l"><b data-cx-mname></b><small data-cx-ai></small></div>
          <div class="cx-pips" data-cx-pips></div>
          <div class="cx-hud-r">
            <div class="cx-timer" data-cx-timer>--:--</div>
            <div class="cx-trace"><span>TRACE</span><i><b data-cx-trace></b></i></div>
            <button class="cx-pause" type="button" data-cx="pause" aria-label="Pause"><i></i><i></i></button>
          </div>
        </header>
        <div class="cx-stage">
          <div class="cx-boardwrap"><canvas class="cx-board"></canvas></div>
          <aside class="cx-side">
            <div class="cx-rule"><b data-cx-kind></b><p data-cx-rule></p><p class="cx-rule-x" data-cx-rulex></p></div>
            <div class="cx-stat" data-cx-stat></div>
            <div class="cx-feed" data-cx-feed aria-live="polite"></div>
          </aside>
        </div>
      </div>
      <div class="cx-modal" hidden><div class="cx-card" data-cx-card></div></div>`;
    document.body.appendChild(root);
    board = root.querySelector(".cx-board");
    bctx = board.getContext("2d");
    root.addEventListener("click", onClick);
    board.addEventListener("pointerdown", onBoardDown);
    board.style.touchAction = "none";
    document.addEventListener("visibilitychange", () => {
      if (document.hidden && S.open && S.m && !S.m.done && !S.m.failed && !S.overlay) pause();
    });
    window.addEventListener("resize", () => S.open && sizeBoard());
    // Escape (desktop) / Back: pause a mission, close a dialog, or leave the hub
    window.addEventListener("keydown", (e) => {
      if (!S.open || e.key !== "Escape") return;
      e.preventDefault();
      e.stopImmediatePropagation();
      if (S.overlay === "pause") resume();
      else if (S.overlay === "result" || S.overlay === "msg") {
        hideModal();
        showHub();
      } else if (S.overlay === "abort") hideModal();
      else if (S.m && !S.m.done && !S.m.failed) pause();
      else if (!S.overlay) close();
    }, true);
  }

  function q(sel) {
    return root.querySelector(sel);
  }

  // ---------------------------------------------------------------------------
  // Open / close
  // ---------------------------------------------------------------------------
  function open() {
    build();
    const host = H();
    if (host) host.connect();
    S.open = true;
    root.hidden = false;
    document.body.classList.add("cx-on");
    showHub();
    refreshState();
    submitPending();
    clearInterval(S.retryTimer);
    S.retryTimer = setInterval(() => {
      renderLink();
      submitPending();
    }, 15000);
  }

  function close() {
    if (S.m && !S.m.done && !S.m.failed && S.overlay !== "result") {
      if (!confirmAbort()) return;
    }
    S.open = false;
    S.m = null;
    root.hidden = true;
    document.body.classList.remove("cx-on");
    cancelAnimationFrame(S.raf);
    S.raf = 0;
    clearInterval(S.retryTimer);
  }

  function confirmAbort() {
    showModal(`<h3>Abort the breach?</h3><p>The mission is lost and nothing is paid.</p><div class="cx-btns"><button type="button" class="cx-btn" data-cx="resume">Keep hacking</button><button type="button" class="cx-btn danger" data-cx="abort">Abort</button></div>`, "abort");
    return false;
  }

  // ---------------------------------------------------------------------------
  // Server state
  // ---------------------------------------------------------------------------
  function state() {
    const host = H();
    const c = host && host.save && host.save.cyber;
    const base = { cleared: [], best: {}, fx: [], titles: [], badges: [], title: "", repeatsLeft: C.REPEATS_PER_DAY, open: 1 };
    if (!c || (c.acc && host.accountId() && c.acc !== host.accountId())) return base;
    return { ...base, ...c };
  }

  function refreshState() {
    const host = H();
    renderLink();
    if (!host) return;
    const tryIt = (n) => {
      if (!S.open) return;
      if (!host.online()) {
        if (n > 0) setTimeout(() => tryIt(n - 1), 1500);
        return;
      }
      host.request("cyber:state", {}).then((r) => {
        if (r && r.ok && r.cyber) {
          host.save.cyber = { ...r.cyber, acc: host.accountId() };
          host.saveGame();
        }
        renderLink();
        if (S.open && !S.m) renderHub();
      });
    };
    tryIt(8);
  }

  function renderLink() {
    if (!root) return;
    const host = H();
    const on = Boolean(host && host.online());
    const l = q("[data-cx-link]");
    l.className = `cx-link ${on ? "on" : "off"}`;
    l.textContent = on ? "SECURE LINK" : "OFFLINE";
    l.title = on ? "Rewards are verified by the server" : "Practice only: rewards need a connection";
  }

  // ---------------------------------------------------------------------------
  // Hub
  // ---------------------------------------------------------------------------
  function showHub() {
    S.m = null;
    S.overlay = null;
    q(".cx-hub").hidden = false;
    q(".cx-mission").hidden = true;
    q(".cx-modal").hidden = true;
    renderHub();
    loop();
  }

  function renderHub() {
    const st = state();
    const host = H();
    q("[data-cx-opname]").textContent = st.title || "Operator";
    q("[data-cx-badges]").textContent = `${st.badges.length} / 8 badges`;
    const open = Math.max(1, st.open || 1);
    if (S.sel > open) S.sel = open;
    const rail = q("[data-cx-rail]");
    rail.innerHTML = C.TIERS.map((t) => {
      const cleared = st.cleared.includes(t.id);
      const locked = t.id > open;
      const cls = ["cx-tier", cleared ? "done" : "", locked ? "locked" : "", t.id === S.sel ? "sel" : "", t.boss ? "boss" : ""].join(" ");
      return `<button type="button" class="${cls}" data-cx="tier" data-tier="${t.id}" ${locked ? 'aria-disabled="true"' : ""}>
        <span class="cx-tier-n">${String(t.id).padStart(2, "0")}</span>
        <span class="cx-tier-name">${esc(t.name)}</span>
        <span class="cx-tier-ai">${esc(t.ai)}</span>
        <span class="cx-tier-st">${cleared ? "BREACHED" : locked ? "LOCKED" : "OPEN"}</span>
      </button>`;
    }).join("");
    const t = C.tierOf(S.sel);
    const rw = C.REWARDS[t.id];
    const cleared = st.cleared.includes(t.id);
    const items = [];
    items.push(`<li><b>${rw.coins.toLocaleString("en-US")}</b> coins on the first breach</li>`);
    if (rw.skin && host && host.skin(rw.skin)) {
      const sk = host && host.skin(rw.skin);
      items.push(`<li class="rare">Exclusive ship: <b>${esc(sk ? sk.name : rw.skin)}</b></li>`);
    }
    if (rw.fx) items.push(`<li class="rare">${esc(FX_NAMES[rw.fx])}</li>`);
    if (rw.title) items.push(`<li>Title: <b>${esc(rw.title)}</b></li>`);
    items.push(`<li>Badge: ${esc(t.name)}</li>`);
    const online = host && host.online();
    const stages = t.stages.map((s) => `<span class="cx-chip${s.phase ? " phase" : ""}">${esc(s.phase ? `${s.phase} · ` : "")}${KIND[s.kind].short}</span>`).join("");
    q("[data-cx-brief]").innerHTML = `
      <div class="cx-brief-top"><span class="cx-brief-n">PROTOCOL ${String(t.id).padStart(2, "0")}</span>${t.timer ? `<span class="cx-brief-t">${Math.floor(t.timer / 60)}:${String(t.timer % 60).padStart(2, "0")} LIMIT</span>` : '<span class="cx-brief-t">NO CLOCK</span>'}<span class="cx-brief-t">TRACE LIMIT ${t.maxTrace}</span></div>
      <h3>${esc(t.name)}</h3>
      <p class="cx-brief-ai">Defender: <b>${esc(t.ai)}</b></p>
      <p class="cx-brief-m">${esc(t.mechanic)}</p>
      <div class="cx-chips">${stages}</div>
      <ul class="cx-rewards">${items.join("")}</ul>
      <p class="cx-brief-note">${cleared ? `Breached. Best score ${(st.best[t.id] || 0).toLocaleString("en-US")}. Replays pay ${C.REPEAT_COINS(t.id)} coins (${st.repeatsLeft} left today).` : online ? "Rewards are verified by the server from your recorded moves." : "Offline: you can practise, but rewards need a connection."}</p>
      <button type="button" class="cx-go" data-cx="begin">${online ? "BEGIN BREACH" : "PRACTISE OFFLINE"}<i aria-hidden="true"></i></button>`;
    renderLoadout();
  }

  function renderLoadout() {
    const st = state();
    const host = H();
    const pane = q("[data-cx-pane=loadout]");
    if (!host) return (pane.innerHTML = "");
    const save = host.save;
    const fxRow = ["", "datastream", "glitchfire"].map((id) => {
      const owned = !id || st.fx.includes(id);
      const on = (save.cyberFx || "") === id;
      return `<button type="button" class="cx-opt${on ? " on" : ""}" data-cx="fx" data-fx="${id}" ${owned ? "" : "disabled"}>${id ? esc(FX_NAMES[id].replace(" engine", "")) : "Standard"}${owned ? "" : "<small>locked</small>"}</button>`;
    }).join("");
    const scanOwned = st.fx.includes("holoscan");
    const titles = ["", ...st.titles].map((t) => `<button type="button" class="cx-opt${(st.title || "") === t ? " on" : ""}" data-cx="title" data-title="${esc(t)}">${t ? esc(t) : "None"}</button>`).join("");
    const ships = C.CYBER_SKINS.filter((id) => host.skin(id)).map((id) => {
      const sk = host.skin(id);
      const owned = host.ownsSkin(id);
      const on = save.equippedSkin === id;
      return `<button type="button" class="cx-opt ship${on ? " on" : ""}" data-cx="ship" data-ship="${id}" ${owned ? "" : "disabled"}>${esc(sk ? sk.name : id)}<small>${owned ? (on ? "equipped" : "tap to equip") : `protocol ${String(sk ? sk.cyber : "?").padStart(2, "0")}`}</small></button>`;
    }).join("");
    pane.innerHTML = `
      <section><h4>Engine effect</h4><div class="cx-opts">${fxRow}</div></section>
      <section><h4>Cockpit</h4><div class="cx-opts"><button type="button" class="cx-opt${save.cyberScan && scanOwned ? " on" : ""}" data-cx="scan" ${scanOwned ? "" : "disabled"}>Holo Scan ${save.cyberScan && scanOwned ? "on" : "off"}${scanOwned ? "" : "<small>protocol 07</small>"}</button></div></section>
      <section><h4>Title</h4><div class="cx-opts">${titles}</div></section>${ships ? `
      <section><h4>Hacker ships</h4><div class="cx-opts">${ships}</div></section>` : ""}`;
  }

  // ---------------------------------------------------------------------------
  // Clicks (hub, modal, side controls)
  // ---------------------------------------------------------------------------
  function onClick(e) {
    const b = e.target.closest("[data-cx]");
    if (!b || b.disabled || b.getAttribute("aria-disabled") === "true") return;
    const act = b.getAttribute("data-cx");
    const host = H();
    SFX.tap();
    switch (act) {
      case "exit":
        close();
        break;
      case "tab":
        S.tab = b.getAttribute("data-tab");
        root.querySelectorAll("[data-cx=tab]").forEach((x) => x.setAttribute("aria-selected", String(x === b)));
        root.querySelectorAll("[data-cx-pane]").forEach((p) => (p.hidden = p.getAttribute("data-cx-pane") !== S.tab));
        break;
      case "tier":
        S.sel = Number(b.getAttribute("data-tier"));
        renderHub();
        break;
      case "begin":
        begin(S.sel);
        break;
      case "fx":
        host.save.cyberFx = b.getAttribute("data-fx");
        host.saveGame();
        renderLoadout();
        break;
      case "scan":
        host.save.cyberScan = !host.save.cyberScan;
        host.saveGame();
        renderLoadout();
        break;
      case "title":
        if (!host.online()) {
          host.toast({ title: "Offline", text: "Connect to change your title." });
          break;
        }
        host.request("cyber:title", { title: b.getAttribute("data-title") }).then((r) => {
          if (r && r.cyber) host.save.cyber = { ...r.cyber, acc: host.accountId() };
          renderHub();
        });
        break;
      case "ship":
        if (host.equipSkin(b.getAttribute("data-ship"))) {
          host.toast({ title: "Ship equipped", text: (host.skin(b.getAttribute("data-ship")) || {}).name || "" });
          renderLoadout();
        }
        break;
      case "pause":
        pause();
        break;
      case "resume":
        resume();
        break;
      case "restart":
        hideModal();
        begin(S.m ? S.m.tier : S.sel);
        break;
      case "abort":
        S.m = null;
        hideModal();
        showHub();
        break;
      case "hub":
        hideModal();
        showHub();
        break;
      case "practice":
        hideModal();
        startMission(S.pendingTier || S.sel, "", true);
        break;
      case "retrylink":
        hideModal();
        begin(S.pendingTier || S.sel);
        break;
      case "next":
        hideModal();
        S.sel = Math.min(8, (S.m ? S.m.tier : S.sel) + 1);
        showHub();
        break;
      case "sym":
        if (S.m && S.m.p.kind === "logic" && S.draft.length < S.m.p.len && !S.draft.includes(Number(b.getAttribute("data-sym")))) {
          S.draft.push(Number(b.getAttribute("data-sym")));
          renderSide();
        }
        break;
      case "clear":
        S.draft = [];
        renderSide();
        break;
      case "send":
        if (S.m && S.m.p.kind === "logic" && S.draft.length === S.m.p.len) {
          const g = S.draft.slice();
          S.draft = [];
          play(g);
        }
        break;
      case "dial":
        play([Number(b.getAttribute("data-dial")), Number(b.getAttribute("data-d"))]);
        break;
      case "replay":
        if (S.m && S.m.p.kind === "memory") startMemoryShow(0.2);
        break;
      default:
        break;
    }
  }

  // ---------------------------------------------------------------------------
  // Starting a mission: from the server when online, practice otherwise
  // ---------------------------------------------------------------------------
  function begin(tier) {
    const host = H();
    S.pendingTier = tier;
    if (host && host.online()) {
      if (S.busy) return;
      S.busy = true;
      showModal(`<h3>Establishing secure link</h3><p class="cx-typing">Requesting a mission from the server…</p>`, "wait");
      host.request("cyber:start", { tier }).then((r) => {
        S.busy = false;
        if (r && r.ok && r.seed) {
          hideModal();
          startMission(r.tier, r.seed, false, r.ticket);
        } else if (r && r.offline) offerPractice("The secure server is unreachable.");
        else {
          showModal(`<h3>Mission refused</h3><p>${esc((r && r.error) || "The server said no.")}</p><div class="cx-btns"><button type="button" class="cx-btn" data-cx="hub">Back</button></div>`, "msg");
        }
      });
      return;
    }
    offerPractice("You're offline, so this breach can't earn rewards.");
  }

  function offerPractice(why) {
    showModal(`<h3>No secure link</h3><p>${esc(why)}</p><p class="cx-dim">Practice runs the same mission rules locally. Rewards are only paid for missions the server hands out.</p><div class="cx-btns"><button type="button" class="cx-btn" data-cx="retrylink">Retry link</button><button type="button" class="cx-btn primary" data-cx="practice">Practise</button></div>`, "msg");
  }

  function startMission(tier, seed, practice, ticket = "") {
    const s = seed || `practice-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
    S.m = C.createMission(s, tier);
    S.ticket = ticket;
    S.practice = practice;
    S.timeLeft = S.m.def.timer;
    S.paused = false;
    S.anim = {};
    S.parts = [];
    S.feed = [];
    S.draft = [];
    S.flash = 0;
    S.phaseShown = "";
    S.startedAt = now();
    q(".cx-hub").hidden = true;
    q(".cx-mission").hidden = false;
    q("[data-cx-mname]").textContent = `${String(S.m.tier).padStart(2, "0")} · ${S.m.def.name}${practice ? " · PRACTICE" : ""}`;
    q("[data-cx-ai]").textContent = S.m.def.ai;
    root.classList.toggle("omega", Boolean(S.m.def.boss));
    sizeBoard();
    say("start");
    enterStage(true);
    loop();
  }

  function enterStage(first) {
    const m = S.m;
    S.anim = {};
    S.draft = [];
    S.mem = null;
    const spec = m.def.stages[m.stage];
    if (spec.phase && spec.phase !== S.phaseShown) {
      S.phaseShown = spec.phase;
      S.block = now() + 2300;
      S.banner = { text: spec.phase, sub: C.OMEGA_PHASES[spec.phase], t: now(), dur: 2300, big: true };
    } else {
      S.block = now() + (first ? 900 : 700);
      S.banner = { text: first ? "LINK ESTABLISHED" : `STAGE ${m.stage + 1}`, sub: KIND[m.p.kind].name, t: now(), dur: first ? 1100 : 900 };
    }
    if (!first && m.adapt) feed(m.def.ai, C.aiRead(m));
    renderPips();
    renderSide();
    if (m.p.kind === "memory") setTimeout(() => S.m === m && startMemoryShow(0), Math.max(0, S.block - now()));
  }

  // ---------------------------------------------------------------------------
  // Moves
  // ---------------------------------------------------------------------------
  function play(mv) {
    const m = S.m;
    if (!m || m.done || m.failed || S.paused || S.overlay || now() < S.block) return;
    const kind = m.p.kind;
    const keysBefore = kind === "hunt" ? m.p.state.found.length : 0;
    const res = C.move(m, mv);
    if (!res.ok) return;
    const host = H();
    if (res.error) {
      S.flash = 1;
      S.flashCol = "#ff3b5c";
      S.shake = 8;
      SFX.error();
      if (host) host.buzz(40);
      say("error");
      if (kind === "memory" && !res.failed) setTimeout(() => S.m === m && startMemoryShow(0.25), 650);
    } else if (kind === "hunt") {
      if (res.stageDone || m.p.state.found.length > keysBefore) SFX.key();
      else SFX.probe();
    } else SFX.turn();
    if (res.traced) feed(m.def.ai, "Inefficient routing detected. Trace +0.25.");
    if (res.countered) {
      S.flash = 0.8;
      S.flashCol = "#ff2e8a";
      S.shake = 5;
      SFX.counter();
      say("counter");
    }
    if (res.failed) return endMission(false, res.why);
    if (res.stageDone) {
      burst();
      SFX.stage();
      if (host) host.buzz(25);
      say("stage");
      if (res.missionDone) return endMission(true);
      enterStage(false);
      return;
    }
    renderSide();
  }

  function burst(x, y, col = "#2ff3ff", n = 36) {
    const w = board.width / dpr;
    const hh = board.height / dpr;
    for (let i = 0; i < n; i += 1) {
      const a = Math.random() * Math.PI * 2;
      const v = 60 + Math.random() * 220;
      S.parts.push({ x: x ?? w / 2, y: y ?? hh / 2, vx: Math.cos(a) * v, vy: Math.sin(a) * v, life: 0.6 + Math.random() * 0.5, age: 0, col, s: 1 + Math.random() * 2.5 });
    }
    if (S.parts.length > 160) S.parts.splice(0, S.parts.length - 160);
  }

  function say(kind) {
    const m = S.m;
    if (!m) return;
    const lines = AI_LINES[kind];
    feed(m.def.ai, lines[Math.floor(Math.random() * lines.length)]);
  }

  function feed(who, text) {
    S.feed.push({ who, text, t: now() });
    if (S.feed.length > 3) S.feed.shift();
    const el = q("[data-cx-feed]");
    if (el) el.innerHTML = S.feed.map((f) => `<p><b>${esc(f.who)}</b> ${esc(f.text)}</p>`).join("");
  }

  // ---------------------------------------------------------------------------
  // Ending: the server checks the recorded moves
  // ---------------------------------------------------------------------------
  function endMission(win, why = "") {
    const m = S.m;
    const host = H();
    if (!win) {
      SFX.fail();
      const reason = why === "time" ? "The clock ran out. The AI sealed every port." : why === "traced" ? "Trace reached 100%. The AI found you and cut the link." : why === "out of attempts" ? "Every transmission was used. The sequence locked." : why === "out of probes" ? "The probe budget is spent. The keys stay hidden." : "The link was lost.";
      showModal(`<h3 class="bad">BREACH FAILED</h3><p>${esc(reason)}</p><p class="cx-dim">Stage ${m.stage + 1} of ${m.def.stages.length}. Nothing is paid for a failed breach.</p><div class="cx-btns"><button type="button" class="cx-btn" data-cx="hub">Protocols</button><button type="button" class="cx-btn primary" data-cx="restart">Retry</button></div>`, "result");
      return;
    }
    SFX.win();
    burst(undefined, undefined, "#ffd56a", 60);
    const local = C.score(m);
    if (S.practice || !S.ticket) {
      showModal(resultHtml({ title: "PRACTICE BREACH COMPLETE", score: local, lines: ["Practice runs aren't paid. Connect and start a protocol online to earn its rewards."] }), "result");
      return;
    }
    showModal(`<h3>Verifying with the server</h3><p class="cx-typing">Your ${m.moves} moves are being replayed by the secure server…</p>`, "wait");
    const entry = { acc: host.accountId(), ticket: S.ticket, log: m.log, tier: m.tier, at: Date.now() };
    submit(entry).then((r) => {
      if (S.m !== m) return;
      if (r && r.ok) showReward(r, m);
      else if (r && r.offline) {
        queuePending(entry);
        showModal(resultHtml({ title: "BREACH COMPLETE", score: local, lines: ["The connection dropped, so the server hasn't checked it yet.", "Your moves are saved on this phone and will be sent automatically when you're back online (within 3 hours)."] }), "result");
      } else {
        showModal(`<h3 class="bad">NOT ACCEPTED</h3><p>${esc((r && r.error) || "The server couldn't verify this mission.")}</p><div class="cx-btns"><button type="button" class="cx-btn" data-cx="hub">Protocols</button><button type="button" class="cx-btn primary" data-cx="restart">Retry</button></div>`, "result");
      }
    });
  }

  function submit(entry) {
    const host = H();
    if (!host || !host.online() || (entry.acc && host.accountId() !== entry.acc)) return Promise.resolve({ ok: false, offline: true });
    return host.request("cyber:finish", { ticket: entry.ticket, log: entry.log }).then((r) => {
      if (r && r.cyber) host.save.cyber = { ...r.cyber, acc: host.accountId() };
      return r;
    });
  }

  function queuePending(entry) {
    const host = H();
    const list = (host.save.cyberPending || []).filter((x) => x.ticket !== entry.ticket);
    list.push(entry);
    host.save.cyberPending = list.slice(-3);
    host.saveGame();
  }

  // send missions that were finished while offline (same account only)
  function submitPending() {
    const host = H();
    if (!host || !host.online() || S.busy) return;
    const list = (host.save.cyberPending || []).filter((x) => Date.now() - x.at < 3 * 3600 * 1000);
    const mine = list.filter((x) => x.acc === host.accountId());
    if (!mine.length) {
      if (list.length !== (host.save.cyberPending || []).length) {
        host.save.cyberPending = list;
        host.saveGame();
      }
      return;
    }
    const e = mine[0];
    S.busy = true;
    submit(e).then((r) => {
      S.busy = false;
      if (r && r.offline) return;
      host.save.cyberPending = (host.save.cyberPending || []).filter((x) => x.ticket !== e.ticket);
      host.saveGame();
      if (r && r.ok) {
        host.toast({ title: "Breach verified", text: `${C.tierOf(e.tier).name}: +${(r.reward && r.reward.coins) || 0} coins` });
        if (S.open && !S.m) renderHub();
      }
    });
  }

  function showReward(r, m) {
    const host = H();
    const g = r.reward || {};
    const lines = [];
    if (g.coins) lines.push(`<b class="gold">+${g.coins.toLocaleString("en-US")}</b> coins`);
    if (g.skin && host.skin(g.skin)) lines.push(`Exclusive ship unlocked: <b class="rare">${esc((host.skin(g.skin) || {}).name || g.skin)}</b>`);
    if (g.fx) lines.push(`Unlocked: <b class="rare">${esc(FX_NAMES[g.fx])}</b> (equip it in Loadout)`);
    if (g.title) lines.push(`Title earned: <b>${esc(g.title)}</b>`);
    if (g.badge) lines.push(`Badge: ${esc(m.def.name)}`);
    if (!g.first && !g.coins) lines.push("Today's paid replays are used up. The breach still counts for your best score.");
    showModal(resultHtml({ title: m.def.boss ? "OMEGA SECURITY CORE DEFEATED" : "BREACH VERIFIED", score: r.score, lines, raw: true, next: g.first && m.tier < 8 }), "result");
    if (S.open) renderHub();
  }

  function resultHtml({ title, score, lines, raw, next }) {
    const m = S.m;
    const stats = m ? m.stats.map((s) => `<li><span>${KIND[s.kind].short}</span><span>${s.moves} moves</span><span>${s.errors ? `${s.errors} err` : "clean"}</span></li>`).join("") : "";
    return `<h3 class="good">${esc(title)}</h3>
      <div class="cx-score"><small>SCORE</small><b>${Number(score || 0).toLocaleString("en-US")}</b></div>
      <ul class="cx-statlist">${stats}</ul>
      ${lines.map((l) => `<p>${raw ? l : esc(l)}</p>`).join("")}
      <div class="cx-btns"><button type="button" class="cx-btn" data-cx="hub">Protocols</button>${next ? '<button type="button" class="cx-btn primary" data-cx="next">Next protocol</button>' : '<button type="button" class="cx-btn primary" data-cx="restart">Play again</button>'}</div>`;
  }

  // ---------------------------------------------------------------------------
  // Pause / modal
  // ---------------------------------------------------------------------------
  function pause() {
    if (!S.m || S.m.done || S.m.failed) return;
    S.paused = true;
    showModal(`<h3>Link suspended</h3><p class="cx-dim">The clock is stopped. The AI waits.</p><div class="cx-btns col"><button type="button" class="cx-btn primary" data-cx="resume">Resume</button><button type="button" class="cx-btn" data-cx="restart">Restart protocol</button><button type="button" class="cx-btn danger" data-cx="abort">Abort mission</button></div>`, "pause");
  }

  function resume() {
    S.paused = false;
    hideModal();
    S.last = now();
    if (S.m && S.m.p.kind === "memory" && S.mem && S.mem.showing) startMemoryShow(0.3);
  }

  function showModal(html, kind) {
    S.overlay = kind;
    const md = q(".cx-modal");
    q("[data-cx-card]").innerHTML = html;
    md.hidden = false;
    md.className = `cx-modal ${kind}`;
  }

  function hideModal() {
    S.overlay = null;
    q(".cx-modal").hidden = true;
  }

  // ---------------------------------------------------------------------------
  // HUD and side panel
  // ---------------------------------------------------------------------------
  function renderPips() {
    const m = S.m;
    q("[data-cx-pips]").innerHTML = m.def.stages.map((s, i) => `<span class="cx-pip ${i < m.stage ? "done" : i === m.stage ? "now" : ""}"><i></i><small>${esc(s.phase || KIND[s.kind].short)}</small></span>`).join("");
  }

  function renderSide() {
    const m = S.m;
    if (!m) return;
    const p = m.p;
    const k = KIND[p.kind];
    const spec = p.spec;
    q("[data-cx-kind]").textContent = k.name;
    q("[data-cx-rule]").textContent = k.rule;
    const extra = [];
    if (spec.coupled && !spec.hidden && k.coupled) extra.push(k.coupled);
    if (spec.hidden && k.hidden) extra.push(k.hidden);
    if (spec.torus && k.torus) extra.push(k.torus);
    if (spec.locks && k.locks) extra.push(k.locks);
    if (spec.counter && k.counter) extra.push(k.counter);
    if (spec.lie && k.lie) extra.push(k.lie);
    if (spec.reverse && k.reverse) extra.push(k.reverse);
    if (spec.entangle && k.entangle) extra.push(k.entangle);
    if (spec.harmonic && k.harmonic) extra.push(k.harmonic);
    q("[data-cx-rulex]").textContent = extra.join(" ");
    const stat = [];
    let ctl = "";
    if (p.kind === "firewall") {
      stat.push(`Layer <b>${Math.min(p.layers, p.state.layer + 1)} / ${p.layers}</b>`);
      ctl = `<div class="cx-pat">${patternSvg(p)}</div>`;
    } else if (p.kind === "logic") {
      stat.push(`Transmissions left <b>${p.tries - p.state.guesses.length}</b>`);
      ctl = `<div class="cx-syms">${[...Array(p.syms).keys()].map((i) => `<button type="button" class="cx-sym" data-cx="sym" data-sym="${i}" ${S.draft.includes(i) ? "disabled" : ""}>${symSvg(i)}</button>`).join("")}</div>
        <div class="cx-btns"><button type="button" class="cx-btn" data-cx="clear">Clear</button><button type="button" class="cx-btn primary" data-cx="send" ${S.draft.length === p.len ? "" : "disabled"}>Transmit</button></div>`;
    } else if (p.kind === "signal") {
      const names = ["FREQ", "PHASE", "GAIN", "HARM"];
      ctl = `<div class="cx-dials">${[...Array(p.dials).keys()].map((i) => `<div class="cx-dial"><small>${names[i]}</small><button type="button" data-cx="dial" data-dial="${i}" data-d="-1">−</button><b>${p.state.v[i]}</b><button type="button" data-cx="dial" data-dial="${i}" data-d="1">+</button></div>`).join("")}</div>`;
    } else if (p.kind === "hunt") {
      stat.push(`Probes left <b>${p.budget - p.state.probes.length}</b>`, `Keys <b>${p.state.found.length} / ${p.keys.length}</b>`);
    } else if (p.kind === "memory") {
      stat.push(`Entered <b>${p.state.pos} / ${p.expect.length}</b>`);
      ctl = `<div class="cx-btns"><button type="button" class="cx-btn" data-cx="replay">Replay sequence</button></div>`;
    } else if (p.kind === "pattern") {
      stat.push(`Sequence <b>${Math.min(p.rounds, p.state.round + 1)} / ${p.rounds}</b>`);
    } else if (p.kind === "quantum") {
      const ok = p.edges.filter(([a, b], i) => (p.state.q[a] === p.state.q[b] ? 0 : 1) === p.rules[i]).length;
      stat.push(`Links stable <b>${ok} / ${p.edges.length}</b>`);
    }
    if (["cipher", "firewall", "circuit", "quantum", "signal"].includes(p.kind)) stat.push(`Moves <b>${p.moves}</b>`);
    if (p.counter) stat.push(`<span class="warn">AI strikes every ${p.counter} moves</span>`);
    q("[data-cx-stat]").innerHTML = `<div class="cx-statrow">${stat.map((x) => `<span>${x}</span>`).join("")}</div>${ctl}`;
  }

  // a small diagram of the firewall's flip pattern (or "?" when it's undocumented)
  function patternSvg(p) {
    if (p.hidden) return '<svg viewBox="0 0 50 50" aria-label="Unknown pattern"><rect x="1" y="1" width="48" height="48" rx="6" fill="none" stroke="#ffb648" stroke-dasharray="4 3"/><text x="25" y="33" text-anchor="middle" fill="#ffb648" font-size="22" font-weight="700">?</text></svg>';
    const cells = C.PATTERNS[p.pattern];
    let out = '<svg viewBox="0 0 50 50" aria-label="Flip pattern">';
    for (let y = -2; y <= 2; y += 1) for (let x = -2; x <= 2; x += 1) {
      const on = cells.some(([dx, dy]) => dx === x && dy === y);
      out += `<rect x="${(x + 2) * 10 + 1}" y="${(y + 2) * 10 + 1}" width="8" height="8" rx="2" fill="${on ? "#2ff3ff" : "rgba(140,170,200,0.14)"}"/>`;
    }
    return `${out}</svg>`;
  }

  const SYM_COL = ["#2ff3ff", "#ffb648", "#ff5c8a", "#9f7bff", "#3dff9a", "#ffffff", "#ff8a3d"];
  function symPath(i, x, y, r) {
    // circle, triangle, square, diamond, hexagon, star, cross
    const pts = (n, rot = -Math.PI / 2, rr = r) => [...Array(n).keys()].map((k) => [x + Math.cos(rot + (k / n) * Math.PI * 2) * rr, y + Math.sin(rot + (k / n) * Math.PI * 2) * rr]);
    switch (i % 7) {
      case 0: return { circle: [x, y, r * 0.85] };
      case 1: return { poly: pts(3, -Math.PI / 2, r * 1.05) };
      case 2: return { poly: pts(4, Math.PI / 4, r * 1.05) };
      case 3: return { poly: pts(4, 0, r * 1.05) };
      case 4: return { poly: pts(6, 0, r) };
      case 5: return { poly: [...Array(10).keys()].map((k) => [x + Math.cos(-Math.PI / 2 + (k / 10) * Math.PI * 2) * (k % 2 ? r * 0.45 : r * 1.05), y + Math.sin(-Math.PI / 2 + (k / 10) * Math.PI * 2) * (k % 2 ? r * 0.45 : r * 1.05)]) };
      default: return { cross: [x, y, r] };
    }
  }
  function symSvg(i) {
    const s = symPath(i, 12, 12, 8);
    const c = SYM_COL[i % SYM_COL.length];
    if (s.circle) return `<svg viewBox="0 0 24 24"><circle cx="12" cy="12" r="${s.circle[2]}" fill="${c}"/></svg>`;
    if (s.cross) return `<svg viewBox="0 0 24 24"><path d="M5 9h5V4h4v5h5v4h-5v5h-4v-5H5z" transform="rotate(45 12 12)" fill="${c}"/></svg>`;
    return `<svg viewBox="0 0 24 24"><polygon points="${s.poly.map((p) => p.map((v) => v.toFixed(1)).join(",")).join(" ")}" fill="${c}"/></svg>`;
  }
  function drawSym(g, i, x, y, r, alpha = 1) {
    const s = symPath(i, x, y, r);
    g.save();
    g.globalAlpha *= alpha;
    g.fillStyle = SYM_COL[i % SYM_COL.length];
    g.beginPath();
    if (s.circle) g.arc(s.circle[0], s.circle[1], s.circle[2], 0, Math.PI * 2);
    else if (s.cross) {
      g.translate(x, y);
      g.rotate(Math.PI / 4);
      const a = r * 0.3;
      g.rect(-r, -a, r * 2, a * 2);
      g.rect(-a, -r, a * 2, r * 2);
    } else s.poly.forEach(([px, py], k) => (k ? g.lineTo(px, py) : g.moveTo(px, py)));
    g.fill();
    g.restore();
  }

  // ---------------------------------------------------------------------------
  // Memory sequence playback
  // ---------------------------------------------------------------------------
  function startMemoryShow(delay) {
    const m = S.m;
    if (!m || m.p.kind !== "memory") return;
    const step = clamp(0.62 - m.p.lvl * 0.05, 0.34, 0.6);
    S.mem = { showing: true, t0: now() + delay * 1000, step: step * 1000 };
    S.block = S.mem.t0 + m.p.seq.length * S.mem.step + 150;
  }

  // ---------------------------------------------------------------------------
  // Board: sizing, drawing, hit tests
  // ---------------------------------------------------------------------------
  function sizeBoard() {
    const wrap = q(".cx-boardwrap");
    if (!wrap) return;
    const r = wrap.getBoundingClientRect();
    dpr = Math.min(2.5, window.devicePixelRatio || 1);
    board.width = Math.max(10, Math.round(r.width * dpr));
    board.height = Math.max(10, Math.round(r.height * dpr));
    board.style.width = `${r.width}px`;
    board.style.height = `${r.height}px`;
  }

  // geometry of the current puzzle in CSS pixels; used by both draw and hit
  function layout(p, W, Hh) {
    const pad = 14;
    const L = { W, H: Hh, pad };
    if (p.kind === "cipher") {
      const keyW = 64;
      const rowH = Math.min(58, (Hh - pad * 2) / p.n);
      const slot = Math.min(rowH * 0.95, (W - pad * 2 - keyW - 40) / 5);
      const w = slot * 5;
      L.x0 = (W - (w + keyW + 26)) / 2 + 20;
      L.y0 = (Hh - rowH * p.n) / 2;
      Object.assign(L, { rowH, slot, w, keyX: L.x0 + w + 26, keyW });
    } else if (["firewall", "hunt", "memory"].includes(p.kind)) {
      const cols = p.kind === "memory" ? p.cols : p.n;
      const rows = p.kind === "memory" ? p.rows : p.n;
      const cell = Math.min((W - pad * 2 - (p.kind === "firewall" ? 50 : 0)) / cols, (Hh - pad * 2) / rows);
      L.cell = cell;
      L.x0 = (W - cell * cols) / 2 + (p.kind === "firewall" ? 20 : 0);
      L.y0 = (Hh - cell * rows) / 2;
      L.cols = cols;
      L.rows = rows;
    } else if (p.kind === "circuit") {
      const cell = Math.min((W - pad * 2 - 80) / p.w, (Hh - pad * 2) / p.h);
      L.cell = cell;
      L.x0 = (W - cell * p.w) / 2;
      L.y0 = (Hh - cell * p.h) / 2;
    } else if (p.kind === "pattern") {
      const box = Math.min(64, (W - pad * 2) / 6.6);
      L.box = box;
      L.y0 = Hh * 0.3;
      L.x0 = (W - box * 6 - 10 * 5) / 2;
      const ob = Math.min(86, (W - pad * 2 - 30) / 4);
      L.ob = ob;
      L.oy = Hh * 0.64;
      L.ox = (W - ob * 4 - 30) / 2;
    } else if (p.kind === "quantum") {
      const s = Math.min(W - pad * 2, Hh - pad * 2);
      L.s = s;
      L.x0 = (W - s) / 2;
      L.y0 = (Hh - s) / 2;
      L.r = clamp(s * 0.055, 14, 24);
    } else if (p.kind === "logic") {
      L.rowH = Math.min(40, (Hh - pad * 2) / p.tries);
      L.sym = L.rowH * 0.36;
      L.x0 = W / 2 - (p.len * L.rowH + 90) / 2;
      L.y0 = (Hh - L.rowH * p.tries) / 2;
    } else if (p.kind === "signal") {
      L.x0 = pad + 10;
      L.y0 = pad + 10;
      L.w = W - pad * 2 - 20;
      L.h = Hh - pad * 2 - 20;
    }
    return L;
  }

  function onBoardDown(e) {
    const m = S.m;
    if (!m || S.overlay || S.paused) return;
    e.preventDefault();
    const r = board.getBoundingClientRect();
    const x = e.clientX - r.left;
    const y = e.clientY - r.top;
    const p = m.p;
    const L = layout(p, r.width, r.height);
    let mv = null;
    if (p.kind === "cipher") {
      const row = Math.floor((y - L.y0) / L.rowH);
      if (row >= 0 && row < p.n && x >= L.x0 - 30 && x <= L.x0 + L.w + 30) mv = [row, x < L.x0 + L.w / 2 ? -1 : 1];
    } else if (["firewall", "hunt", "memory"].includes(p.kind)) {
      const cx = Math.floor((x - L.x0) / L.cell);
      const cy = Math.floor((y - L.y0) / L.cell);
      if (cx >= 0 && cy >= 0 && cx < L.cols && cy < L.rows) mv = [cy * L.cols + cx];
    } else if (p.kind === "circuit") {
      const cx = Math.floor((x - L.x0) / L.cell);
      const cy = Math.floor((y - L.y0) / L.cell);
      if (cx >= 0 && cy >= 0 && cx < p.w && cy < p.h) {
        const c = cy * p.w + cx;
        if (p.locked.includes(c)) {
          S.anim.deny = { c, t: now() };
          blip(140, 0.08, "square", 0.03);
        } else mv = [c];
      }
    } else if (p.kind === "pattern") {
      for (let i = 0; i < 4; i += 1) {
        const ox = L.ox + i * (L.ob + 10);
        if (x >= ox && x <= ox + L.ob && y >= L.oy && y <= L.oy + L.ob * 0.8) mv = [i];
      }
    } else if (p.kind === "quantum") {
      let best = -1;
      let bd = 1e9;
      p.pos.forEach(([px, py], i) => {
        const d = Math.hypot(L.x0 + px * L.s - x, L.y0 + py * L.s - y);
        if (d < bd) {
          bd = d;
          best = i;
        }
      });
      if (bd < L.r * 1.8) mv = [best];
    }
    if (mv) play(mv);
  }

  // ---------------------------------------------------------------------------
  // The loop
  // ---------------------------------------------------------------------------
  function loop() {
    if (S.raf) return;
    S.last = now();
    const tick = () => {
      S.raf = 0;
      if (!S.open) return;
      const t = now();
      const dt = Math.min(0.05, (t - S.last) / 1000);
      S.last = t;
      if (S.m && !q(".cx-mission").hidden) {
        step(dt, t);
        draw(t, dt);
        // a phone that can't keep up for ~2 s switches to Lite effects (no glow)
        if (!S.lite && !S.paused && !S.overlay) {
          S.slow = dt > 0.024 ? (S.slow || 0) + dt : Math.max(0, (S.slow || 0) - dt * 0.5);
          if (S.slow > 2) S.lite = true;
        }
      }
      S.raf = requestAnimationFrame(tick);
    };
    S.raf = requestAnimationFrame(tick);
  }

  function step(dt, t) {
    const m = S.m;
    if (!m) return;
    const live = !m.done && !m.failed && !S.paused && !S.overlay;
    if (live && m.def.timer && t > S.block) {
      S.timeLeft -= dt;
      if (S.timeLeft <= 0) {
        S.timeLeft = 0;
        m.failed = true;
        m.why = "time";
        endMission(false, "time");
      }
    }
    const tm = q("[data-cx-timer]");
    if (m.def.timer) {
      const s = Math.ceil(S.timeLeft);
      tm.textContent = `${Math.floor(s / 60)}:${String(s % 60).padStart(2, "0")}`;
      tm.classList.toggle("low", S.timeLeft < 30);
    } else tm.textContent = "NO CLOCK";
    q("[data-cx-trace]").style.width = `${clamp((m.trace / m.maxTrace) * 100, 0, 100)}%`;
    q(".cx-trace").classList.toggle("hot", m.trace / m.maxTrace >= 0.66);
    S.flash = Math.max(0, S.flash - dt * 2.2);
    S.shake = Math.max(0, S.shake - dt * 40);
    for (const pt of S.parts) {
      pt.age += dt;
      pt.x += pt.vx * dt;
      pt.y += pt.vy * dt;
      pt.vx *= 1 - dt * 2.4;
      pt.vy *= 1 - dt * 2.4;
    }
    S.parts = S.parts.filter((pt) => pt.age < pt.life);
    if (S.mem && S.mem.showing && t > S.mem.t0 + m.p.seq.length * S.mem.step) S.mem.showing = false;
  }

  // eased display value that follows a target
  function ease(key, target, dt, speed = 14) {
    const a = S.anim;
    if (a[key] == null) a[key] = target;
    a[key] = lerp(a[key], target, 1 - Math.exp(-dt * speed));
    return a[key];
  }

  function draw(t, dt) {
    const g = bctx;
    const W = board.width / dpr;
    const Hh = board.height / dpr;
    g.setTransform(dpr, 0, 0, dpr, 0, 0);
    g.clearRect(0, 0, W, Hh);
    const m = S.m;
    const p = m.p;
    if (S.shake) g.translate((Math.random() - 0.5) * S.shake, (Math.random() - 0.5) * S.shake);
    drawBoardBg(g, W, Hh, t);
    const L = layout(p, W, Hh);
    const fn = DRAW[p.kind];
    if (fn) fn(g, p, L, t, dt);
    // particles
    g.save();
    g.globalCompositeOperation = "lighter";
    for (const pt of S.parts) {
      const k = 1 - pt.age / pt.life;
      g.globalAlpha = k;
      g.fillStyle = pt.col;
      g.fillRect(pt.x - pt.s / 2, pt.y - pt.s / 2, pt.s, pt.s);
    }
    g.restore();
    // error / countermeasure flash
    if (S.flash > 0) {
      g.save();
      g.globalAlpha = S.flash * 0.5;
      g.strokeStyle = S.flashCol;
      g.lineWidth = 6;
      g.strokeRect(3, 3, W - 6, Hh - 6);
      g.globalAlpha = S.flash * 0.08;
      g.fillStyle = S.flashCol;
      g.fillRect(0, 0, W, Hh);
      g.restore();
    }
    // banner
    const b = S.banner;
    if (b) {
      const k = (t - b.t) / b.dur;
      if (k >= 1) S.banner = null;
      else {
        const a = k < 0.15 ? k / 0.15 : k > 0.8 ? (1 - k) / 0.2 : 1;
        g.save();
        g.globalAlpha = a;
        g.fillStyle = "rgba(4,7,12,0.82)";
        g.fillRect(0, Hh / 2 - (b.big ? 52 : 34), W, b.big ? 104 : 68);
        if (b.big) drawOmegaCore(g, W / 2, Hh / 2, 46, t, a);
        g.fillStyle = b.big ? "#ffd56a" : "#2ff3ff";
        g.font = `700 ${b.big ? 26 : 20}px "Roboto Condensed","Arial Narrow",sans-serif`;
        g.textAlign = "center";
        g.textBaseline = "middle";
        g.fillText(b.big ? `OMEGA · ${b.text}` : b.text, W / 2, Hh / 2 - (b.big ? 14 : 8));
        g.font = `500 ${b.big ? 13 : 12}px "Roboto Condensed","Arial Narrow",sans-serif`;
        g.fillStyle = "rgba(220,235,250,0.85)";
        g.fillText(b.sub || "", W / 2, Hh / 2 + (b.big ? 18 : 14));
        g.restore();
      }
    }
  }

  function drawBoardBg(g, W, Hh, t) {
    const grd = g.createLinearGradient(0, 0, 0, Hh);
    grd.addColorStop(0, "#0b111b");
    grd.addColorStop(1, "#070b12");
    g.fillStyle = grd;
    g.fillRect(0, 0, W, Hh);
    g.strokeStyle = "rgba(120,160,200,0.05)";
    g.lineWidth = 1;
    for (let x = 0; x < W; x += 24) {
      g.beginPath();
      g.moveTo(x + 0.5, 0);
      g.lineTo(x + 0.5, Hh);
      g.stroke();
    }
    for (let y = 0; y < Hh; y += 24) {
      g.beginPath();
      g.moveTo(0, y + 0.5);
      g.lineTo(W, y + 0.5);
      g.stroke();
    }
    // slow scan band
    const sy = ((t / 4200) % 1) * (Hh + 80) - 40;
    const sg = g.createLinearGradient(0, sy - 40, 0, sy + 40);
    sg.addColorStop(0, "rgba(47,243,255,0)");
    sg.addColorStop(0.5, "rgba(47,243,255,0.035)");
    sg.addColorStop(1, "rgba(47,243,255,0)");
    g.fillStyle = sg;
    g.fillRect(0, sy - 40, W, 80);
    if (S.m && S.m.def.boss) drawOmegaCore(g, W * 0.5, Hh * 0.5, Math.min(W, Hh) * 0.46, t, 0.09);
  }

  function drawOmegaCore(g, x, y, r, t, alpha) {
    g.save();
    g.globalAlpha = alpha;
    g.translate(x, y);
    g.lineWidth = 2;
    for (let i = 0; i < 3; i += 1) {
      g.save();
      g.rotate((t / 1000) * (0.25 + i * 0.18) * (i % 2 ? -1 : 1));
      g.strokeStyle = i === 1 ? "#ffd56a" : "#2ff3ff";
      g.setLineDash([r * 0.18, r * 0.07]);
      g.beginPath();
      g.arc(0, 0, r * (1 - i * 0.22), 0, Math.PI * 2);
      g.stroke();
      g.restore();
    }
    g.setLineDash([]);
    g.fillStyle = "#ffd56a";
    g.beginPath();
    for (let k = 0; k < 6; k += 1) {
      const a = (k / 6) * Math.PI * 2 + t / 1600;
      const px = Math.cos(a) * r * 0.22;
      const py = Math.sin(a) * r * 0.22;
      if (k) g.lineTo(px, py);
      else g.moveTo(px, py);
    }
    g.closePath();
    g.fill();
    g.restore();
  }

  // glow is the costliest canvas effect on phones: Lite drops it
  function glow(g, col, blur) {
    if (S.lite) return;
    g.shadowColor = col;
    g.shadowBlur = blur;
  }

  // alien glyphs: 12 symbols built from strokes on a 3x3 lattice
  const GLYPH = [
    [[0, 0, 2, 0], [1, 0, 1, 2], [0, 2, 2, 2]], [[0, 0, 2, 2], [2, 0, 0, 2], [1, 0, 1, 1]], [[0, 1, 2, 1], [1, 0, 1, 2], [0, 0, 0, 1]], [[0, 0, 1, 2], [1, 2, 2, 0], [0, 1, 2, 1]],
    [[0, 0, 2, 0], [2, 0, 2, 2], [2, 2, 0, 2], [0, 2, 1, 1]], [[1, 0, 0, 1], [0, 1, 1, 2], [1, 2, 2, 1], [2, 1, 1, 0]], [[0, 0, 0, 2], [0, 1, 2, 0], [0, 1, 2, 2]], [[0, 2, 1, 0], [1, 0, 2, 2], [0, 1, 2, 1], [1, 1, 1, 2]],
    [[0, 0, 2, 0], [0, 2, 2, 2], [1, 0, 1, 1], [1, 2, 2, 1]], [[0, 0, 2, 2], [0, 2, 1, 1], [2, 0, 2, 1]], [[0, 1, 1, 0], [1, 0, 2, 1], [0, 2, 2, 2], [1, 1, 1, 2]], [[0, 0, 1, 1], [1, 1, 2, 0], [1, 1, 1, 2], [0, 2, 2, 2]]
  ];
  function drawGlyph(g, i, x, y, s, col, lw = 2) {
    g.strokeStyle = col;
    g.lineWidth = lw;
    g.lineCap = "round";
    const k = s / 2;
    g.beginPath();
    for (const [a, b, c, d] of GLYPH[i % GLYPH.length]) {
      g.moveTo(x - k + a * k, y - k + b * k);
      g.lineTo(x - k + c * k, y - k + d * k);
    }
    g.stroke();
  }

  function roundRect(g, x, y, w, hh, r) {
    g.beginPath();
    if (g.roundRect) g.roundRect(x, y, w, hh, r);
    else g.rect(x, y, w, hh);
  }

  const DRAW = {
    cipher(g, p, L, t, dt) {
      for (let r = 0; r < p.n; r += 1) {
        const y = L.y0 + r * L.rowH + L.rowH / 2;
        // the drum scrolls toward its offset; unwrap so it takes the short way
        const tgt = p.state.off[r];
        let cur = S.anim[`c${r}`] ?? tgt;
        let d = tgt - mod(cur, p.m);
        if (d > p.m / 2) d -= p.m;
        if (d < -p.m / 2) d += p.m;
        cur = lerp(cur, cur + d, 1 - Math.exp(-dt * 16));
        S.anim[`c${r}`] = cur;
        roundRect(g, L.x0 - 4, y - L.rowH * 0.44, L.w + 8, L.rowH * 0.88, 8);
        g.fillStyle = "rgba(14,22,34,0.95)";
        g.fill();
        g.strokeStyle = "rgba(120,160,200,0.18)";
        g.lineWidth = 1;
        g.stroke();
        g.save();
        roundRect(g, L.x0 - 4, y - L.rowH * 0.44, L.w + 8, L.rowH * 0.88, 8);
        g.clip();
        const base = Math.floor(cur);
        const frac = cur - base;
        for (let c = -3; c <= 3; c += 1) {
          const xx = L.x0 + L.w / 2 + (c - frac) * L.slot;
          const gi = p.rings[r][mod(base + c, p.m)];
          const dist = Math.abs(c - frac);
          const read = dist < 0.5;
          g.globalAlpha = clamp(1 - dist * 0.28, 0.2, 1);
          drawGlyph(g, gi, xx, y, L.slot * 0.42, read ? (gi === p.key[r] ? "#3dff9a" : "#e6f4ff") : "rgba(150,180,210,0.55)", read ? 2.4 : 1.6);
        }
        g.restore();
        g.globalAlpha = 1;
        // read slot frame
        const matched = p.rings[r][p.state.off[r]] === p.key[r];
        g.strokeStyle = matched ? "#3dff9a" : "#2ff3ff";
        g.lineWidth = 1.5;
        glow(g, g.strokeStyle, 8);
        g.strokeRect(L.x0 + L.w / 2 - L.slot / 2, y - L.rowH * 0.4, L.slot, L.rowH * 0.8);
        g.shadowBlur = 0;
        // arrows
        g.fillStyle = "rgba(200,225,250,0.55)";
        g.font = '600 16px "Roboto Condensed",sans-serif';
        g.textAlign = "center";
        g.textBaseline = "middle";
        g.fillText("‹", L.x0 - 16, y);
        g.fillText("›", L.x0 + L.w + 16, y);
        // key
        roundRect(g, L.keyX, y - L.rowH * 0.38, L.keyW * 0.7, L.rowH * 0.76, 6);
        g.fillStyle = matched ? "rgba(61,255,154,0.12)" : "rgba(233,180,64,0.1)";
        g.fill();
        g.strokeStyle = matched ? "#3dff9a" : "#e9b440";
        g.stroke();
        drawGlyph(g, p.key[r], L.keyX + L.keyW * 0.35, y, L.slot * 0.36, matched ? "#3dff9a" : "#ffd56a", 2.2);
        // links
        if (!p.hidden) {
          for (const j of p.links[r]) {
            const y2 = L.y0 + j * L.rowH + L.rowH / 2;
            const xx = L.x0 - 30 - (r % 2) * 6;
            g.strokeStyle = "rgba(159,123,255,0.75)";
            g.lineWidth = 1.5;
            g.beginPath();
            g.moveTo(xx + 4, y);
            g.lineTo(xx, y);
            g.lineTo(xx, y2);
            g.lineTo(xx + 4, y2);
            g.stroke();
            g.fillStyle = "#9f7bff";
            g.beginPath();
            g.arc(xx + 4, y2, 2.4, 0, Math.PI * 2);
            g.fill();
          }
        }
      }
      g.fillStyle = "rgba(233,180,64,0.8)";
      g.font = '600 11px "Roboto Condensed",sans-serif';
      g.textAlign = "center";
      g.fillText("KEY", L.keyX + L.keyW * 0.35, L.y0 - 8);
    },

    firewall(g, p, L, t, dt) {
      const grid = p.state.grid;
      // stacked plates: layers still to break
      for (let l = p.layers - 1; l >= 0; l -= 1) {
        const gone = l < p.state.layer;
        const x = L.x0 - 34;
        const y = L.y0 + 8 + l * 16;
        roundRect(g, x, y, 18, 10, 3);
        g.fillStyle = gone ? "rgba(61,255,154,0.25)" : l === p.state.layer ? "#2ff3ff" : "rgba(47,243,255,0.35)";
        g.fill();
      }
      for (let c = 0; c < p.n * p.n; c += 1) {
        const cx = c % p.n;
        const cy = Math.floor(c / p.n);
        const x = L.x0 + cx * L.cell;
        const y = L.y0 + cy * L.cell;
        const on = grid[c] === 1;
        const v = ease(`f${p.state.layer}:${c}`, on ? 1 : 0, dt, 18);
        const s = L.cell * 0.82;
        roundRect(g, x + (L.cell - s) / 2, y + (L.cell - s) / 2, s, s, 7);
        g.fillStyle = `rgba(${lerp(16, 30, v)},${lerp(24, 200, v)},${lerp(36, 220, v)},${lerp(0.9, 0.95, v)})`;
        g.fill();
        if (v > 0.05) {
          glow(g, "#2ff3ff", 14 * v);
          g.strokeStyle = `rgba(160,250,255,${0.8 * v})`;
          g.lineWidth = 1.5;
          g.stroke();
          g.shadowBlur = 0;
        } else {
          g.strokeStyle = "rgba(120,160,200,0.2)";
          g.lineWidth = 1;
          g.stroke();
        }
        if (p.sealed.includes(c)) {
          g.strokeStyle = "rgba(233,180,64,0.85)";
          g.lineWidth = 1.5;
          const k = s * 0.2;
          g.beginPath();
          g.moveTo(x + L.cell / 2 - k, y + L.cell / 2 - k);
          g.lineTo(x + L.cell / 2 + k, y + L.cell / 2 + k);
          g.moveTo(x + L.cell / 2 + k, y + L.cell / 2 - k);
          g.lineTo(x + L.cell / 2 - k, y + L.cell / 2 + k);
          g.stroke();
        }
      }
    },

    circuit(g, p, L, t, dt) {
      const on = C.powered(p, p.state);
      const cs = L.cell;
      for (let c = 0; c < p.w * p.h; c += 1) {
        const x = L.x0 + (c % p.w) * cs;
        const y = L.y0 + Math.floor(c / p.w) * cs;
        // tiles always animate clockwise: count quarter turns continuously
        const seen = S.anim[`rs${c}`];
        if (seen == null) {
          S.anim[`rs${c}`] = p.state.rot[c];
          S.anim[`rc${c}`] = p.state.rot[c];
        } else if (seen !== p.state.rot[c]) {
          S.anim[`rc${c}`] += mod(p.state.rot[c] - seen, 4);
          S.anim[`rs${c}`] = p.state.rot[c];
        }
        const ang = ease(`r${c}`, S.anim[`rc${c}`], dt, 20);
        roundRect(g, x + 2, y + 2, cs - 4, cs - 4, 6);
        g.fillStyle = p.locked.includes(c) ? "rgba(40,34,20,0.9)" : "rgba(14,22,34,0.95)";
        g.fill();
        g.strokeStyle = "rgba(120,160,200,0.16)";
        g.lineWidth = 1;
        g.stroke();
        g.save();
        g.translate(x + cs / 2, y + cs / 2);
        g.rotate(ang * (Math.PI / 2));
        const lit = on.has(c);
        g.lineCap = "round";
        for (let b = 0; b < 4; b += 1) {
          if (!(p.mask[c] & (1 << b))) continue;
          const a = (b - 1) * (Math.PI / 2);
          g.strokeStyle = lit ? "#2ff3ff" : "rgba(150,175,200,0.5)";
          g.lineWidth = lit ? cs * 0.13 : cs * 0.1;
          if (lit) glow(g, "#2ff3ff", 10);
          g.beginPath();
          g.moveTo(0, 0);
          g.lineTo(Math.cos(a) * cs * 0.5, Math.sin(a) * cs * 0.5);
          g.stroke();
          g.shadowBlur = 0;
          if (lit) {
            // current flowing along the conduit
            const f = ((t / 500) % 1) * cs * 0.5;
            g.fillStyle = "#e8ffff";
            g.beginPath();
            g.arc(Math.cos(a) * f, Math.sin(a) * f, cs * 0.04, 0, Math.PI * 2);
            g.fill();
          }
        }
        g.fillStyle = lit ? "#bff9ff" : "rgba(150,175,200,0.6)";
        g.beginPath();
        g.arc(0, 0, cs * 0.09, 0, Math.PI * 2);
        g.fill();
        g.restore();
        if (p.locked.includes(c)) {
          g.fillStyle = "#e9b440";
          for (const [ox, oy] of [[6, 6], [cs - 6, 6], [6, cs - 6], [cs - 6, cs - 6]]) {
            g.beginPath();
            g.arc(x + ox, y + oy, 2, 0, Math.PI * 2);
            g.fill();
          }
        }
        if (S.anim.deny && S.anim.deny.c === c && t - S.anim.deny.t < 300) {
          g.strokeStyle = `rgba(255,59,92,${1 - (t - S.anim.deny.t) / 300})`;
          g.lineWidth = 2;
          g.strokeRect(x + 2, y + 2, cs - 4, cs - 4);
        }
      }
      // source and core
      const sy = L.y0 + Math.floor(p.src / p.w) * cs + cs / 2;
      const ey = L.y0 + Math.floor(p.dst / p.w) * cs + cs / 2;
      const solved = C.solvedNow(p);
      g.fillStyle = "#2ff3ff";
      glow(g, "#2ff3ff", 14);
      g.beginPath();
      g.moveTo(L.x0 - 30, sy - 10);
      g.lineTo(L.x0 - 8, sy);
      g.lineTo(L.x0 - 30, sy + 10);
      g.closePath();
      g.fill();
      g.shadowBlur = 0;
      const ex = L.x0 + p.w * cs + 22;
      g.strokeStyle = solved ? "#3dff9a" : "#e9b440";
      g.lineWidth = 2;
      glow(g, g.strokeStyle, solved ? 18 : 6);
      g.beginPath();
      for (let k = 0; k < 6; k += 1) {
        const a = (k / 6) * Math.PI * 2 + t / 1400;
        const px = ex + Math.cos(a) * 13;
        const py = ey + Math.sin(a) * 13;
        if (k) g.lineTo(px, py);
        else g.moveTo(px, py);
      }
      g.closePath();
      g.stroke();
      g.shadowBlur = 0;
      g.fillStyle = "rgba(220,235,250,0.7)";
      g.font = '600 10px "Roboto Condensed",sans-serif';
      g.textAlign = "center";
      g.fillText("SOURCE", L.x0 - 20, sy + 24);
      g.fillText("CORE", ex, ey + 26);
    },

    pattern(g, p, L, t, dt) {
      const qd = p.qs[Math.min(p.state.round, p.rounds - 1)];
      g.textAlign = "center";
      g.textBaseline = "middle";
      g.fillStyle = "rgba(200,225,250,0.6)";
      g.font = '600 12px "Roboto Condensed",sans-serif';
      g.fillText("INTERCEPTED SEQUENCE", L.x0 + (L.box * 6 + 50) / 2, L.y0 - 18);
      for (let i = 0; i < 6; i += 1) {
        const x = L.x0 + i * (L.box + 10);
        roundRect(g, x, L.y0, L.box, L.box, 8);
        g.fillStyle = i < 5 ? "rgba(14,22,34,0.95)" : "rgba(47,243,255,0.08)";
        g.fill();
        g.strokeStyle = i < 5 ? "rgba(120,160,200,0.25)" : "#2ff3ff";
        g.lineWidth = 1.5;
        if (i === 5) g.setLineDash([5, 4]);
        g.stroke();
        g.setLineDash([]);
        g.fillStyle = i < 5 ? "#e6f4ff" : "#2ff3ff";
        g.font = `700 ${L.box * 0.46}px "Roboto Mono","DejaVu Sans Mono",monospace`;
        g.fillText(i < 5 ? qd.shown[i].toString(16).toUpperCase() : "?", x + L.box / 2, L.y0 + L.box / 2 + 1);
      }
      for (let i = 0; i < 4; i += 1) {
        const x = L.ox + i * (L.ob + 10);
        roundRect(g, x, L.oy, L.ob, L.ob * 0.8, 10);
        g.fillStyle = "rgba(18,28,42,0.98)";
        g.fill();
        g.strokeStyle = "rgba(233,180,64,0.55)";
        g.stroke();
        g.fillStyle = "#ffd56a";
        g.font = `700 ${L.ob * 0.38}px "Roboto Mono","DejaVu Sans Mono",monospace`;
        g.fillText(qd.options[i].toString(16).toUpperCase(), x + L.ob / 2, L.oy + L.ob * 0.4);
      }
    },

    logic(g, p, L, t) {
      const rows = p.state.guesses;
      g.textBaseline = "middle";
      for (let i = 0; i < p.tries; i += 1) {
        const y = L.y0 + i * L.rowH + L.rowH / 2;
        roundRect(g, L.x0 - 8, y - L.rowH * 0.42, p.len * L.rowH + 100, L.rowH * 0.84, 6);
        g.fillStyle = i === rows.length ? "rgba(47,243,255,0.07)" : "rgba(14,22,34,0.9)";
        g.fill();
        const gs = rows[i];
        const draft = i === rows.length ? S.draft : null;
        for (let k = 0; k < p.len; k += 1) {
          const x = L.x0 + k * L.rowH + L.rowH / 2;
          if (gs) drawSym(g, gs.g[k], x, y, L.sym);
          else if (draft && draft[k] != null) drawSym(g, draft[k], x, y, L.sym);
          else {
            g.strokeStyle = "rgba(120,160,200,0.22)";
            g.lineWidth = 1;
            g.beginPath();
            g.arc(x, y, L.sym * 0.6, 0, Math.PI * 2);
            g.stroke();
          }
        }
        if (gs) {
          const fx = L.x0 + p.len * L.rowH + 14;
          for (let k = 0; k < p.len; k += 1) {
            const x = fx + (k % 4) * 13;
            const yy = y + (k >= 4 ? 7 : p.len > 4 ? -5 : 0);
            g.beginPath();
            g.arc(x, yy, 4.2, 0, Math.PI * 2);
            if (k < gs.exact) {
              g.fillStyle = "#2ff3ff";
              g.fill();
            } else if (k < gs.exact + gs.partial) {
              g.strokeStyle = "#ffb648";
              g.lineWidth = 1.6;
              g.stroke();
            } else {
              g.fillStyle = "rgba(120,160,200,0.15)";
              g.fill();
            }
          }
        }
      }
    },

    signal(g, p, L, t) {
      roundRect(g, L.x0, L.y0, L.w, L.h, 10);
      g.fillStyle = "rgba(6,12,18,0.96)";
      g.fill();
      g.strokeStyle = "rgba(120,160,200,0.2)";
      g.stroke();
      const mid = L.y0 + L.h / 2;
      const amp = L.h / 2 / 6;
      g.strokeStyle = "rgba(120,160,200,0.12)";
      g.beginPath();
      g.moveTo(L.x0, mid);
      g.lineTo(L.x0 + L.w, mid);
      g.stroke();
      const trace = (vals, col, lw, noise, dash) => {
        g.strokeStyle = col;
        g.lineWidth = lw;
        if (dash) g.setLineDash(dash);
        g.beginPath();
        for (let i = 0; i <= 120; i += 1) {
          const x = i / 120;
          let y = C.wave(vals, x + t / 6000);
          if (noise) y += (Math.sin(i * 21.6 + t / 90) * 0.5 + Math.sin(i * 6.8 + t / 140) * 0.5) * noise * 2.2;
          const px = L.x0 + x * L.w;
          const py = mid - y * amp;
          if (i) g.lineTo(px, py);
          else g.moveTo(px, py);
        }
        g.stroke();
        if (!dash && !S.lite) {
          g.globalAlpha = 0.18;
          g.lineWidth = lw * 4;
          g.stroke();
          g.globalAlpha = 1;
        }
        g.setLineDash([]);
      };
      trace(p.target, "rgba(233,180,64,0.85)", 2.2, p.noise, [6, 4]);
      trace(p.state.v, "#2ff3ff", 2, 0);
      const match = p.state.v.filter((v, i) => v === p.target[i]).length / p.dials;
      g.fillStyle = "rgba(200,225,250,0.7)";
      g.font = '600 11px "Roboto Condensed",sans-serif';
      g.textAlign = "left";
      g.fillText(`LOCK ${Math.round(match * 100)}%`, L.x0 + 10, L.y0 + 16);
    },

    memory(g, p, L, t) {
      const showing = S.mem && S.mem.showing;
      let lit = -1;
      if (showing && t >= S.mem.t0) {
        const i = Math.floor((t - S.mem.t0) / S.mem.step);
        const f = ((t - S.mem.t0) % S.mem.step) / S.mem.step;
        if (i < p.seq.length && f < 0.72) lit = p.seq[i];
      }
      for (let c = 0; c < p.cols * p.rows; c += 1) {
        const x = L.x0 + (c % p.cols) * L.cell;
        const y = L.y0 + Math.floor(c / p.cols) * L.cell;
        const s = L.cell * 0.78;
        const on = c === lit;
        g.beginPath();
        const cx = x + L.cell / 2;
        const cy = y + L.cell / 2;
        for (let k = 0; k < 6; k += 1) {
          const a = (k / 6) * Math.PI * 2 + Math.PI / 6;
          const px = cx + Math.cos(a) * s * 0.5;
          const py = cy + Math.sin(a) * s * 0.5;
          if (k) g.lineTo(px, py);
          else g.moveTo(px, py);
        }
        g.closePath();
        g.fillStyle = on ? "#2ff3ff" : "rgba(14,22,34,0.95)";
        if (on) glow(g, "#2ff3ff", 22);
        g.fill();
        g.shadowBlur = 0;
        g.strokeStyle = on ? "#e8ffff" : "rgba(120,160,200,0.25)";
        g.lineWidth = 1.5;
        g.stroke();
      }
      g.fillStyle = showing ? "#ffd56a" : "#2ff3ff";
      g.font = '700 12px "Roboto Condensed",sans-serif';
      g.textAlign = "center";
      g.fillText(showing ? "OBSERVE" : p.reverse ? "INPUT · REVERSED" : "INPUT", L.W / 2, L.y0 - 8);
    },

    quantum(g, p, L, t) {
      const P = (i) => [L.x0 + p.pos[i][0] * L.s, L.y0 + p.pos[i][1] * L.s];
      p.edges.forEach(([a, b], i) => {
        const [ax, ay] = P(a);
        const [bx, by] = P(b);
        const ok = (p.state.q[a] === p.state.q[b] ? 0 : 1) === p.rules[i];
        g.strokeStyle = ok ? "rgba(47,243,255,0.85)" : "rgba(255,91,120,0.75)";
        g.lineWidth = ok ? 2.2 : 1.8;
        if (ok) glow(g, "#2ff3ff", 6);
        if (p.rules[i]) g.setLineDash([7, 6]);
        g.beginPath();
        g.moveTo(ax, ay);
        g.lineTo(bx, by);
        g.stroke();
        g.setLineDash([]);
        g.shadowBlur = 0;
        const mx = (ax + bx) / 2;
        const my = (ay + by) / 2;
        g.fillStyle = "#0a1018";
        g.beginPath();
        g.arc(mx, my, 9, 0, Math.PI * 2);
        g.fill();
        g.fillStyle = ok ? "#bff9ff" : "#ff9ab0";
        g.font = '700 12px "Roboto Condensed",sans-serif';
        g.textAlign = "center";
        g.textBaseline = "middle";
        g.fillText(p.rules[i] ? "≠" : "=", mx, my + 1);
      });
      // entanglement arcs
      p.pair.forEach((j, i) => {
        if (j < i) return;
        const [ax, ay] = P(i);
        const [bx, by] = P(j);
        g.strokeStyle = "rgba(159,123,255,0.7)";
        g.lineWidth = 1.5;
        g.setLineDash([2, 4]);
        g.beginPath();
        g.moveTo(ax, ay);
        g.quadraticCurveTo((ax + bx) / 2 + (by - ay) * 0.25, (ay + by) / 2 - (bx - ax) * 0.25, bx, by);
        g.stroke();
        g.setLineDash([]);
      });
      for (let i = 0; i < p.n; i += 1) {
        const [x, y] = P(i);
        const one = p.state.q[i] === 1;
        const v = ease(`q${i}`, one ? 1 : 0, 1 / 60, 14);
        g.beginPath();
        g.arc(x, y, L.r, 0, Math.PI * 2);
        g.fillStyle = `rgb(${lerp(10, 70, v)},${lerp(40, 30, v)},${lerp(56, 120, v)})`;
        glow(g, one ? "#9f7bff" : "#2ff3ff", 12);
        g.fill();
        g.shadowBlur = 0;
        g.strokeStyle = one ? "#c9b6ff" : "#2ff3ff";
        g.lineWidth = 2;
        g.stroke();
        g.fillStyle = "#ffffff";
        g.font = `700 ${L.r * 0.7}px "Roboto Condensed",sans-serif`;
        g.textAlign = "center";
        g.textBaseline = "middle";
        g.fillText(one ? "|1⟩" : "|0⟩", x, y + 1);
        if (p.pair[i] >= 0) {
          g.fillStyle = "#9f7bff";
          g.beginPath();
          g.arc(x + L.r * 0.8, y - L.r * 0.8, 3.5, 0, Math.PI * 2);
          g.fill();
        }
      }
    },

    hunt(g, p, L) {
      const probed = new Map(p.state.probes.map((x) => [x.c, x.d]));
      for (let c = 0; c < p.n * p.n; c += 1) {
        const x = L.x0 + (c % p.n) * L.cell;
        const y = L.y0 + Math.floor(c / p.n) * L.cell;
        const found = p.state.found.includes(c);
        roundRect(g, x + 2, y + 2, L.cell - 4, L.cell - 4, 5);
        g.fillStyle = found ? "rgba(255,213,106,0.18)" : probed.has(c) ? "rgba(47,243,255,0.08)" : "rgba(14,22,34,0.95)";
        g.fill();
        g.strokeStyle = found ? "#ffd56a" : "rgba(120,160,200,0.18)";
        g.lineWidth = 1;
        g.stroke();
        g.textAlign = "center";
        g.textBaseline = "middle";
        if (found) {
          g.strokeStyle = "#ffd56a";
          g.lineWidth = 2;
          glow(g, "#ffd56a", 10);
          g.beginPath();
          g.arc(x + L.cell * 0.4, y + L.cell / 2, L.cell * 0.13, 0, Math.PI * 2);
          g.moveTo(x + L.cell * 0.53, y + L.cell / 2);
          g.lineTo(x + L.cell * 0.75, y + L.cell / 2);
          g.lineTo(x + L.cell * 0.75, y + L.cell * 0.62);
          g.stroke();
          g.shadowBlur = 0;
        } else if (probed.has(c)) {
          const d = probed.get(c);
          g.fillStyle = d <= 1 ? "#ff7a5c" : d <= 3 ? "#ffd56a" : "#2ff3ff";
          g.font = `700 ${L.cell * 0.42}px "Roboto Mono","DejaVu Sans Mono",monospace`;
          g.fillText(String(d), x + L.cell / 2, y + L.cell / 2 + 1);
        } else {
          g.fillStyle = "rgba(120,160,200,0.25)";
          g.fillRect(x + L.cell / 2 - 1, y + L.cell / 2 - 1, 2, 2);
        }
      }
    }
  };

  // ---------------------------------------------------------------------------
  // Hook up the menu button
  // ---------------------------------------------------------------------------
  function hook() {
    const b = document.getElementById("cyberBtn");
    if (!b || b.__cx) return;
    b.__cx = true;
    b.addEventListener("click", open);
  }
  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", hook);
  else hook();

  // for tests and debugging
  window.RGCyber = { open, close, state: S, begin, startMission, play, layout, endMission, submitPending };
})();
