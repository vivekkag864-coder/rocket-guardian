// The loading screen shown when the game opens: key art, a loading bar that
// follows the game's files as they arrive and tips, then opens the game by
// itself. Full screen and the landscape lock follow the first tap in the menu
// (browsers only allow both straight after a tap). game.js sends "sd:ready" when it has
// started and listens for "sd:start". This file must stay small and load first.
(function () {
  "use strict";
  var root = document.getElementById("bootScreen");
  if (!root) return;
  var body = document.body;
  var fill = document.getElementById("bootFill");
  var pct = document.getElementById("bootPct");
  var status = document.getElementById("bootStatus");
  var tip = document.getElementById("bootTip");
  body.classList.add("booting");

  var TIPS = [
    "Tip: skim past enemy shots to charge your Chrono Surge.",
    "Tip: tap Fire on the beat for PERFECT and fill your Beat Charge.",
    "Tip: four taps in a row on the beat start GROOVE: kills score ×1.5.",
    "Tip: Quick Match finds you a 1v1 online duel in seconds.",
    "Tip: a full Beat meter lets you start Overdrive with the OD button.",
    "Tip: bosses show two green SAFE lanes before a drop barrage."
  ];
  var EXPECTED = 16; // the game's script files
  var loaded = 0;
  var shown = 0;
  var ready = false;
  var wantStart = false;
  var done = false;
  var t0 = Date.now();
  var MIN_MS = 1400; // long enough to see the screen, short enough not to annoy

  document.addEventListener("load", function (e) {
    if (e.target && e.target.tagName === "SCRIPT") loaded += 1;
  }, true);

  var tipAt = Math.floor(Math.random() * TIPS.length);
  function nextTip() {
    if (!tip) return;
    tip.textContent = TIPS[tipAt % TIPS.length];
    tipAt += 1;
  }
  nextTip();
  var tipTimer = setInterval(nextTip, 2800);

  function target() {
    // the files are most of it; the last part is the game starting up
    var files = Math.min(1, loaded / EXPECTED) * 0.85;
    var time = Math.min(1, (Date.now() - t0) / MIN_MS);
    var real = ready ? 1 : files;
    return Math.min(real, ready ? time : 0.97);
  }

  function frame() {
    if (done) return;
    var goal = target();
    shown += (goal - shown) * 0.18;
    if (goal - shown < 0.004) shown = goal;
    if (fill) fill.style.transform = "scaleX(" + shown.toFixed(3) + ")";
    if (pct) pct.textContent = Math.round(shown * 100) + "%";
    if (ready && shown >= 0.999) {
      if (!root.classList.contains("boot-ready")) {
        root.classList.add("boot-ready");
        if (status) status.textContent = "Ready";
        // no "Tap to start": go straight in once everything is loaded
        start();
      }
    }
    requestAnimationFrame(frame);
  }
  requestAnimationFrame(frame);

  function markReady() {
    if (ready) return;
    var go = function () { ready = true; };
    // wait for the game's fonts a little, never for long (offline phones)
    if (document.fonts && document.fonts.ready) {
      var t = setTimeout(go, 2500);
      document.fonts.ready.then(function () { clearTimeout(t); go(); }, go);
    } else go();
  }
  window.addEventListener("sd:ready", markReady);
  if (window.SD_READY) markReady();

  function finish() {
    if (done) return;
    done = true;
    clearInterval(tipTimer);
    root.classList.add("boot-out");
    body.classList.remove("booting");
    setTimeout(function () { if (root.parentNode) root.parentNode.removeChild(root); }, 520);
  }

  function start() {
    if (done) return;
    if (!root.classList.contains("boot-ready")) {
      wantStart = true;
      return;
    }
    // inside the tap, so full screen and the landscape lock are allowed
    try { window.dispatchEvent(new Event("sd:start")); } catch (e) { /* old WebView */ }
    finish();
  }

  root.addEventListener("click", start);
  root.addEventListener("keydown", function (e) {
    if (e.key === "Enter" || e.key === " ") { e.preventDefault(); start(); }
  });
  document.addEventListener("keydown", function (e) {
    if (!done && root.classList.contains("boot-ready") && (e.key === "Enter" || e.key === " ")) start();
  });

  // the game can close it (for example a test starting a run straight away)
  window.SDBoot = { dismiss: finish, isOpen: function () { return !done; } };
})();
