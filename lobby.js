// Rocket Guardian lobby: keeps the main screen in step with the save and
// forwards each control to the game's original menu button (data-go="<id>").
(function () {
  "use strict";
  var lobby = document.getElementById("lobby");
  if (!lobby) return;
  window.RGArtLobby = lobby.classList.contains("art-on");
  var $ = function (id) { return document.getElementById(id); };
  var fmt = function (n) {
    n = Math.floor(Number(n) || 0);
    if (n >= 1e6) return (n / 1e6).toFixed(n >= 1e7 ? 0 : 1).replace(/\.0$/, "") + "M";
    if (n >= 1e5) return Math.round(n / 1e3) + "K";
    return n.toLocaleString("en-US");
  };
  var RANKS = [[1, "Rookie"], [5, "Cadet"], [10, "Pilot"], [20, "Ace"], [35, "Veteran"], [50, "Commander"], [75, "Legend"]];
  var setText = function (id, v) { var el = $(id); v = String(v); if (el && el.__v !== v) { el.__v = v; el.textContent = v; } };
  var setW = function (id, pct) { var el = $(id); if (el) el.style.transform = "scaleX(" + Math.max(0.02, Math.min(1, pct / 100)).toFixed(3) + ")"; };

  // ---- controls: press feel, sound, then the real button ----
  lobby.addEventListener("pointerdown", function (e) {
    var b = e.target.closest("[data-go], [data-play], [data-play-close], [data-nova], [data-more], [data-more-close], [data-launch-go], .ax-hot");
    if (b) b.classList.add("is-down");
  });
  var release = function () { lobby.querySelectorAll(".is-down").forEach(function (b) { b.classList.remove("is-down"); }); };
  lobby.addEventListener("pointerup", release);
  lobby.addEventListener("pointercancel", release);
  lobby.addEventListener("pointerleave", release);
  // ---- PLAY: the mode-select screen behind LAUNCH ----
  var play = $("rgPlay");
  // painted menu: PLAY launches the rocket first, then the mode screen opens
  var launchBusy = false;
  function launchThenPlay() {
    var art = $("artLobby");
    var calm = window.matchMedia && matchMedia("(prefers-reduced-motion: reduce)").matches;
    if (!art || calm || launchBusy) { openPlay(); return; }
    launchBusy = true;
    art.classList.remove("landing");
    art.classList.add("launching");
    try { window.RGLobby && window.RGLobby.tap("launch"); } catch (err) { /* no sound */ }
    try { navigator.vibrate && navigator.vibrate([30, 40, 60]); } catch (err) { /* */ }
    setTimeout(function () { launchBusy = false; openPlay(true); }, 1450);
  }
  // painted menu: PLAY / Campaign launch the rocket, then start the run
  function launchThenGo(id) {
    var art = $("artLobby"), t = $(id);
    var calm = window.matchMedia && matchMedia("(prefers-reduced-motion: reduce)").matches;
    if (!t) return;
    if (!art || calm || launchBusy) { t.click(); return; }
    launchBusy = true;
    art.classList.remove("landing");
    art.classList.add("launching");
    try { window.RGLobby && window.RGLobby.tap("launch"); } catch (err) { /* no sound */ }
    try { navigator.vibrate && navigator.vibrate([30, 40, 60]); } catch (err) { /* */ }
    setTimeout(function () {
      launchBusy = false;
      t.click();
      setTimeout(function () { art.classList.remove("launching"); }, 400);
    }, 1450);
  }
  function landRocket() {
    var art = $("artLobby");
    if (!art || !art.classList.contains("launching")) return;
    art.classList.remove("launching");
    art.classList.add("landing");
    setTimeout(function () { art.classList.remove("landing"); }, 1000);
  }
  function openPlay(quiet) {
    if (!play) { var s = $("startBtn"); if (s) s.click(); return; }
    play.hidden = false;
    play.classList.remove("in"); void play.offsetWidth; play.classList.add("in");
    lobby.classList.add("play-open");
    window.RGPlayOpen = true;
    if (!quiet) { try { window.RGLobby && window.RGLobby.tap("launch"); } catch (err) { /* no sound */ } }
  }
  function closePlay() { window.RGPlayOpen = false; if (play) { play.hidden = true; lobby.classList.remove("play-open"); } landRocket(); }
  window.RGPlay = { open: openPlay, close: closePlay };
  document.addEventListener("keydown", function (e) { if (e.key === "Escape" && play && !play.hidden) { e.stopImmediatePropagation(); closePlay(); } }, true);
  // ---- MORE: every other mode and screen, one tap away ----
  var more = $("rgMore");
  function openMore() { if (!more) return; more.hidden = false; more.classList.remove("in"); void more.offsetWidth; more.classList.add("in"); lobby.classList.add("play-open"); window.RGPlayOpen = true; }
  function closeMore() { if (!more) return; more.hidden = true; if (!play || play.hidden) { lobby.classList.remove("play-open"); window.RGPlayOpen = false; } }
  document.addEventListener("keydown", function (e) { if (e.key === "Escape" && more && !more.hidden) { e.stopImmediatePropagation(); closeMore(); } }, true);
  var mailSeen = false;
  lobby.addEventListener("click", function (e) {
    if (e.target.closest("[data-more]")) { openMore(); try { window.RGLobby.tap(); } catch (err) { /* */ } return; }
    if (e.target.closest("[data-more-close]")) { closeMore(); try { window.RGLobby.tap(); } catch (err) { /* */ } return; }
    var nv = e.target.closest("[data-nova]");
    if (nv) {
      if (nv.getAttribute("data-nova") === "mail") mailSeen = true;
      var line = ($("lbTalk") || {}).textContent || "";
      try { window.RGLobby.brief("talk", line); } catch (err) { /* */ }
      return;
    }
    if (more && !more.hidden && more.contains(e.target.closest("[data-go]") || document.body)) closeMore();
    var lg = e.target.closest("[data-launch-go]");
    if (lg) { launchThenGo(lg.getAttribute("data-launch-go")); return; }
    if (e.target.closest("[data-play]")) { if (e.target.closest(".art-lobby")) launchThenPlay(); else openPlay(); return; }
    if (e.target.closest("[data-play-close]")) { closePlay(); try { window.RGLobby.tap(); } catch (err) { /* */ } return; }
    var b = e.target.closest("[data-go]");
    if (!b) return;
    if (play && !play.hidden && play.contains(b)) closePlay();
    var t = $(b.getAttribute("data-go"));
    if (!t) return;
    try { window.RGLobby && window.RGLobby.tap(b.getAttribute("data-sfx")); } catch (err) { /* no sound */ }
    t.click();
  });

  // ---- flight control line: what matters first, otherwise a rotating tip ----
  var TIPS = [
    "Skim past enemy fire to charge Chrono Surge.",
    "Bosses open two safe lanes. Watch for the markers.",
    "Dash makes you untouchable for a moment.",
    "Upgrades carry over between runs.",
    "Quick Match pairs you with a pilot in seconds."
  ];
  var tipAt = 0, lastTip = 0;
  function comms(d) {
    var now = Date.now();
    if (now - lastTip < 7000) return;
    lastTip = now;
    var gift = $("lbGiftTag"), spin = $("lbSpinTag");
    var line = d && d.missions > 0 ? d.missions + (d.missions === 1 ? " mission reward is" : " mission rewards are") + " waiting." :
      gift && !gift.hidden ? "Your daily supply drop is ready." :
      spin && !spin.hidden ? "A free turn on the Royale Wheel is ready." :
      TIPS[tipAt++ % TIPS.length];
    var el = $("lbTalk");
    if (!el || el.textContent === line) return;
    el.classList.remove("is-new");
    void el.offsetWidth;
    el.textContent = line;
    el.classList.add("is-new");
  }

  // ---- data ----
  var stat = function (v) { return ((Number(v) || 1) - 0.7) / 0.9 * 100; };
  function refresh() {
    var d = null;
    try { d = window.RGLobby && window.RGLobby.get(); } catch (e) { d = null; }
    if (d) {
      setText("lbName", d.name);
      setText("lbLvl", d.level);
      setW("lbXp", d.pct || 0);
      var rank = RANKS[0][1];
      for (var i = 0; i < RANKS.length; i++) if (d.level >= RANKS[i][0]) rank = RANKS[i][1];
      setText("lbRank", rank);
      setText("lbCoins", fmt(d.coins));
      setText("lbDia", fmt(d.diamonds));
      setText("lbKeys", fmt(d.keys));
      setText("lbShip", d.skin || d.ship || "Nova Wing");
      setText("lbClass", (d.ship || "Balanced").replace(/\s*Ship$/i, ""));
      setText("lbSector", d.sector || "");
      if (d.stats) {
        setW("lbStSpd", stat(d.stats.speed));
        setW("lbStHull", stat(d.stats.health));
        setW("lbStDmg", stat(d.stats.damage));
        setW("lbStRate", stat(d.stats.fire));
      }
      setText("lbBest", d.best > 0 ? "Best wave " + d.wave : "First flight");
      setText("rpBest", d.best > 0 ? "Best wave " + d.wave : "First flight");
      // painted menu: live values in the painted plates
      setText("axName", d.name);
      setText("axLv", "Lv. " + d.level);
      var xp = $("axXp"); if (xp) xp.style.transform = "scaleX(" + Math.max(0.02, Math.min(1, d.pct / 100)).toFixed(3) + ")";
      setText("axCoins", fmt(d.coins));
      setText("axDia", fmt(d.diamonds));
      setText("apName", d.name);
      setText("apLv", "Lv. " + d.level);
      var apx = $("apXp"); if (apx) apx.style.transform = "scaleX(" + Math.max(0.02, Math.min(1, d.pct / 100)).toFixed(3) + ")";
      setText("apCoins", fmt(d.coins));
      setText("apDia", fmt(d.diamonds));
      var giftOn = !!($("lbGiftTag") && !$("lbGiftTag").hidden);
      var now = new Date(), mid = new Date(now); mid.setHours(24, 0, 0, 0);
      var left = Math.max(0, Math.floor((mid - now) / 1000));
      var p2 = function (n) { return (n < 10 ? "0" : "") + n; };
      setText("axTimer", giftOn ? "READY!" : p2(Math.floor(left / 3600)) + ":" + p2(Math.floor(left % 3600 / 60)) + ":" + p2(left % 60));
      var t = $("axTimer"); if (t) t.classList.toggle("ready", giftOn);
      var md = $("axMisDot"); if (md) md.hidden = !(d.missions > 0);
      var gd = $("axGiftDot"); if (gd) gd.hidden = !giftOn;
      var ml = $("axMailDot"); if (ml) ml.hidden = mailSeen;
      var on = $("axOnline");
      if (on) {
        var net = d.net === "online";
        setText("axOnline", net ? "Online: " + fmt(Math.max(1, d.online || 1)) : d.net === "connecting" ? "Connecting..." : "Offline");
        on.classList.toggle("off", !net);
      }
      setText("lbPassSub", d.pass ? "Active" : "Every skin, gun and ship");
      lobby.classList.toggle("has-pass", !!d.pass);
      var mt = $("lbMissionTag"); if (mt) mt.hidden = !(d.missions > 0);
    }
    var royaleFree = $("royaleFreeBadge"), spinTag = $("lbSpinTag");
    if (spinTag) spinTag.hidden = !(royaleFree && !royaleFree.hidden);
    var dot = $("loginDot"), gift = $("lbGiftTag");
    if (gift) gift.hidden = !(dot && !dot.hidden);
    // season: weekly, ends Monday 00:00 local time
    var now = new Date(), end = new Date(now);
    end.setHours(0, 0, 0, 0);
    end.setDate(end.getDate() + ((8 - end.getDay()) % 7 || 7));
    var left = end - now, dd = Math.floor(left / 864e5), hh = Math.floor((left % 864e5) / 36e5), mm = Math.floor((left % 36e5) / 6e4);
    setText("lbEvent", dd > 0 ? dd + "d " + hh + "h" : hh + "h " + mm + "m");
    setW("lbSeason", (1 - left / (7 * 864e5)) * 100);
    comms(d);
  }

  // ---- the game logo sits in the header, scaled to fit it ----
  function fitLogo() {
    var logo = $("title"), menu = $("menu"), slot = lobby.querySelector(".lb-brand-space");
    if (!logo || !menu || !slot) return;
    var w = logo.offsetWidth || 600, h = logo.offsetHeight || 140;
    var room = slot.getBoundingClientRect(), box = menu.getBoundingClientRect();
    var k = Math.max(0.16, Math.min(0.95, Math.min((room.width || 180) / w, (room.height || 40) / h)));
    menu.style.setProperty("--lb-logo", k.toFixed(3));
    menu.style.setProperty("--lb-logo-x", Math.round(room.left - box.left + (room.width - w * k) / 2) + "px");
    menu.style.setProperty("--lb-logo-y", Math.round(room.top - box.top + (room.height - h * k) / 2) + "px");
  }
  var fitSoon = function () { setTimeout(fitLogo, 120); };
  window.addEventListener("resize", fitSoon);
  window.addEventListener("orientationchange", fitSoon);
  if (document.fonts && document.fonts.ready) document.fonts.ready.then(fitLogo);
  fitLogo();
  setTimeout(fitLogo, 700);

  refresh();
  setInterval(function () {
    var menu = $("menu");
    if (menu && menu.classList.contains("active")) refresh();
  }, 500);

  // ---- parallax: the hangar leans a little with the pointer or the phone ----
  (function () {
    var menu = $("menu"), tx = 0, ty = 0, x = 0, y = 0, raf = 0;
    if (!menu || (window.matchMedia && matchMedia("(prefers-reduced-motion: reduce)").matches)) return;
    function tick() {
      raf = 0;
      x += (tx - x) * 0.12; y += (ty - y) * 0.12;
      menu.style.setProperty("--mx", x.toFixed(2) + "px");
      menu.style.setProperty("--my", y.toFixed(2) + "px");
      if (Math.abs(tx - x) > 0.05 || Math.abs(ty - y) > 0.05) raf = requestAnimationFrame(tick);
    }
    function aim(nx, ny) { tx = Math.max(-1, Math.min(1, nx)) * -14; ty = Math.max(-1, Math.min(1, ny)) * -8; if (!raf) raf = requestAnimationFrame(tick); }
    window.addEventListener("pointermove", function (e) {
      if (!menu.classList.contains("active") || e.pointerType === "touch") return;
      aim(e.clientX / innerWidth * 2 - 1, e.clientY / innerHeight * 2 - 1);
    }, { passive: true });
    window.addEventListener("deviceorientation", function (e) {
      if (!menu.classList.contains("active") || e.gamma == null) return;
      var land = Math.abs(window.orientation || 0) === 90 || innerWidth > innerHeight;
      aim(((land ? e.beta : e.gamma) || 0) / 25, ((land ? e.gamma : e.beta - 40) || 0) / 30);
    }, { passive: true });
  })();
})();
