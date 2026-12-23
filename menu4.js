// Rocket Guardian - main menu v4 additions.
// Rank + XP numbers, season bar, reward/offer timers, ship inspection,
// pilots-online strip with invite, news, Continue, event card, sound toggle.
// Every action goes through the game's existing buttons (data-go), so nothing
// new touches saves, progress or game logic.
(function () {
  "use strict";
  var $ = function (id) { return document.getElementById(id); };
  var lobby = $("artLobby");
  if (!lobby) return;
  var ui = lobby.querySelector(".m3-ui");
  if (!ui) return;
  var store = {
    get: function (k, d) { try { var v = localStorage.getItem(k); return v == null ? d : v; } catch (e) { return d; } },
    set: function (k, v) { try { localStorage.setItem(k, v); } catch (e) { /* private mode */ } }
  };
  var setText = function (el, v) { if (typeof el === "string") el = $(el); v = String(v); if (el && el.__v !== v) { el.__v = v; el.textContent = v; } };
  var pad = function (n) { return (n < 10 ? "0" : "") + n; };
  var data = function () { try { return window.RGLobby && window.RGLobby.get(); } catch (e) { return null; } };
  var tap = function () { try { window.RGLobby && window.RGLobby.tap(); } catch (e) { /* no sound */ } };
  var go = function (id) { var t = $(id); if (t) t.click(); };

  // ---------------- ranks (same ladder as the classic lobby) ----------------
  var RANKS = [[1, "Rookie", "#9fb3cf"], [5, "Cadet", "#7fd0ff"], [10, "Pilot", "#6cf0b0"], [20, "Ace", "#ffd24a"], [35, "Veteran", "#ff9a4a"], [50, "Commander", "#ff6a8a"], [75, "Legend", "#c69bff"]];
  function rankFor(level) { var r = RANKS[0]; for (var i = 0; i < RANKS.length; i++) if (level >= RANKS[i][0]) r = RANKS[i]; return r; }

  // ---------------- season: weekly, ends Monday 00:00 local ----------------
  function season() {
    var now = new Date(), end = new Date(now);
    end.setHours(0, 0, 0, 0);
    end.setDate(end.getDate() + ((8 - end.getDay()) % 7 || 7));
    var left = end - now;
    var epoch = new Date(2026, 0, 5); // first season week
    var n = Math.max(1, Math.floor((end - epoch) / (7 * 864e5)));
    return { n: n, left: left, pct: Math.max(0, Math.min(1, 1 - left / (7 * 864e5))) };
  }
  function span(ms) {
    var d = Math.floor(ms / 864e5), h = Math.floor(ms % 864e5 / 36e5), m = Math.floor(ms % 36e5 / 6e4);
    return d > 0 ? d + "d " + h + "h" : h > 0 ? h + "h " + m + "m" : m + "m";
  }

  // ---------------- build the new pieces ----------------
  function el(html) { var t = document.createElement("template"); t.innerHTML = html.trim(); return t.content.firstChild; }
  var ICON = {
    news: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M3 10v4h3l6 4V6L6 10z" fill="currentColor"/><path d="M15.5 8.5a5 5 0 0 1 0 7M18 6a8.5 8.5 0 0 1 0 12" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"/></svg>',
    snd: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M3 10v4h3l6 4V6L6 10z" fill="currentColor"/><path class="w" d="M15.5 9a4 4 0 0 1 0 6M18 6.5a7.5 7.5 0 0 1 0 11" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"/><path class="x" d="M16 9l5 6M21 9l-5 6" stroke="currentColor" stroke-width="2" stroke-linecap="round"/></svg>',
    users: '<svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="9" cy="8" r="3.2" fill="currentColor"/><path d="M2.5 19c.6-3.6 3.3-5.5 6.5-5.5s5.9 1.9 6.5 5.5z" fill="currentColor"/><circle cx="17" cy="9" r="2.5" fill="currentColor" opacity=".7"/><path d="M15.5 13.6c3 .2 5.2 1.9 5.9 5.4h-4" fill="currentColor" opacity=".7"/></svg>'
  };

  // profile: rank badge + XP numbers
  var lvrow = ui.querySelector(".m3-lvrow");
  if (lvrow) {
    lvrow.insertBefore(el('<em class="m4-rank" id="m4Rank" data-no-i18n>Rookie</em>'), lvrow.firstChild);
    lvrow.appendChild(el('<small class="m4-xpn" id="m4XpN" data-no-i18n>0 / 0 XP</small>'));
  }
  // season bar (Star Pass)
  ui.appendChild(el('<button class="m4-season" data-go="passBtn" type="button"><span class="m4-season-top"><b id="m4SeasonN" data-no-i18n>Season 1</b><em id="m4SeasonPass">Star Pass</em><small id="m4SeasonLeft" data-no-i18n>--</small></span><i class="m4-season-bar"><i id="m4SeasonBar"></i></i></button>'));
  // New Arsenal: the six showcase guns, playable at once
  var ars = el('<button class="m4-ars" id="m4Arsenal" type="button"><span class="m4-ars-tag">New</span><span class="m4-ars-txt"><b>6 New Guns</b><small>Try them free</small></span></button>');
  ars.addEventListener("click", function () { tap(); try { window.RGLobby.arsenal(); } catch (e) { /* game still loading */ } });
  ui.appendChild(ars);
  // Continue (last mode played)
  var play = ui.querySelector(".m3-play");
  var cont = el('<button class="m4-continue" id="m4Continue" type="button"><span class="m4-cont-ic" aria-hidden="true"></span><span class="m4-cont-txt"><small>Continue</small><b id="m4ContName" data-no-i18n>Campaign</b></span><i class="m3-chev" aria-hidden="true"></i></button>');
  if (play) play.insertAdjacentElement("afterend", cont);
  // event card (right, under the promo)
  ui.appendChild(el('<button class="m4-event" id="m4Event" type="button"><span class="m4-ev-tag">Event</span><b id="m4EvTitle" data-no-i18n>Royale Wheel</b><small id="m4EvSub" data-no-i18n>Spin for prizes</small><em id="m4EvLeft" data-no-i18n></em></button>'));
  // pilots online + invite
  ui.appendChild(el('<div class="m4-friends"><span class="m4-fr-ic" aria-hidden="true">' + ICON.users + '</span><span class="m4-fr-txt"><b id="m4FrCount" data-no-i18n>Offline</b><small>Play with friends</small></span><button class="m4-fr-btn" id="m4Invite" type="button">Invite</button><button class="m4-fr-btn m4-fr-go" data-go="multiBtn" type="button">Play together</button></div>'));
  // rail: News + Settings
  var rail = ui.querySelector(".m3-rail");
  if (rail) {
    var how = rail.querySelector(".m4-how");
    var news = el('<button class="m3-side m4-news" id="m4NewsBtn" type="button"><span class="m4-svg">' + ICON.news + '</span><span>News</span><em class="ax-dot" id="m4NewsDot" hidden>!</em></button>');
    rail.insertBefore(news, how || null);
    rail.appendChild(el('<button class="m3-side m4-set" data-go="settingsBtn" type="button"><img src="menu3/gear.webp" alt="" draggable="false"><span>Settings</span></button>'));
  }
  // sound toggle in the top bar (before the mail icon)
  var top = ui.querySelector(".m3-top");
  var mail = top && top.querySelector('[data-nova="mail"]');
  if (top) top.insertBefore(el('<button class="m3-icon m4-snd" id="m4Snd" type="button" aria-label="Sound on/off">' + ICON.snd + '</button>'), mail || null);
  // ship inspection: hotspot on the hero ship + panel
  var stage = lobby.querySelector(".art-stage");
  if (stage) stage.appendChild(el('<button class="m4-shiphot" id="m4ShipHot" type="button" aria-label="Inspect ship"><span>Inspect ship</span></button>'));
  lobby.appendChild(el('<div class="m4-inspect" id="m4Inspect" hidden><div class="m4-in-card"><small class="m4-in-tag">Your ship</small><b id="m4InName" data-no-i18n>Nova Wing</b><span class="m4-in-class" id="m4InClass" data-no-i18n>Balanced</span><div class="m4-in-power"><small>Power</small><b id="m4InPower" data-no-i18n>1000</b></div><div class="m4-in-stats"><label>Speed<i><i id="m4StSpd"></i></i></label><label>Hull<i><i id="m4StHull"></i></i></label><label>Damage<i><i id="m4StDmg"></i></i></label><label>Fire rate<i><i id="m4StRate"></i></i></label></div><div class="m4-in-btns"><button type="button" id="m4InShips">Change ship</button><button type="button" id="m4InUp">Upgrade</button></div><small class="m4-in-hint">Drag to look around</small></div><button class="m4-in-back" id="m4InBack" type="button" aria-label="Back">← Back</button></div>'));
  // news panel
  var NEWS = [
    { id: 6, t: "Cosmic Journey", d: "Five new space zones built in 3D: Blue Nebula, Crystal Galaxy, Asteroid Frontier, Alien Galaxy and Cosmic Core. The universe changes as you fly further." },
    { id: 5, t: "New hangar menu", d: "A new main menu with ship inspection, season progress, reward timers and quick Continue." },
    { id: 4, t: "Enemy fleet arrives", d: "21 new enemy ships with their own attacks, plus three new boss ships." },
    { id: 3, t: "Wing guns", d: "Wing guns now lock onto your ship with arms, recoil and muzzle flashes." },
    { id: 2, t: "Smoother on every device", d: "Big performance boost on phones and large monitors." }
  ];
  var NEWS_TOP = NEWS[0].id;
  lobby.appendChild(el('<div class="m4-newsbox" id="m4News" hidden><div class="m4-nb-card"><header><b>News</b><button type="button" id="m4NewsClose" aria-label="Close">✕</button></header><ul>' +
    NEWS.map(function (n) { return '<li><b>' + n.t + '</b><p>' + n.d + '</p></li>'; }).join("") +
    '</ul><footer><button type="button" data-go="howBtn" id="m4NewsHow">How to play</button></footer></div></div>'));

  // ---------------- behaviour ----------------
  // Continue: remember the last mode the player opened
  var MODES = { campaignBtn: "Campaign", qmMenuBtn: "Quick Match", multiBtn: "Multiplayer", paradoxBtn: "Paradox", cyberBtn: "Cyber Ops", forgeBtn: "Boss Forge", challengesBtn: "Challenges", startBtn: "Endless Run" };
  document.addEventListener("click", function (e) {
    var b = e.target.closest && e.target.closest("#artLobby [data-go], #artLobby [data-launch-go]");
    if (!b || b.id === "m4Continue") return;
    var id = b.getAttribute("data-go") || b.getAttribute("data-launch-go");
    if (MODES[id]) store.set("rgLastMode", id);
  }, true);
  cont.addEventListener("click", function () {
    var id = store.get("rgLastMode", "campaignBtn");
    tap();
    if (id === "startBtn") { var p = ui.querySelector(".m3-play"); if (p) p.click(); return; }
    go(id);
  });
  // sound: one switch for sound effects and music
  function soundOn() { var s = $("soundToggle"), m = $("musicToggle"); return !!((s && s.checked) || (m && m.checked)); }
  $("m4Snd").addEventListener("click", function () {
    var want = !soundOn();
    ["soundToggle", "musicToggle"].forEach(function (id) { var c = $(id); if (c && c.checked !== want) c.click(); });
    if (want) tap();
    paintSound();
  });
  function paintSound() { var b = $("m4Snd"); if (b) b.classList.toggle("off", !soundOn()); }
  // invite: share the game, or copy the link
  $("m4Invite").addEventListener("click", function () {
    tap();
    var url = location.origin + location.pathname;
    var msg = "Fly with me in Rocket Guardian!";
    if (navigator.share) { navigator.share({ title: "Rocket Guardian", text: msg, url: url }).catch(function () {}); return; }
    var done = function () { var b = $("m4Invite"); if (b) { b.textContent = "Link copied!"; setTimeout(function () { b.textContent = "Invite"; }, 1600); } };
    if (navigator.clipboard && navigator.clipboard.writeText) navigator.clipboard.writeText(msg + " " + url).then(done, done); else done();
  });
  // event card: mirrors the live event ribbon, otherwise the Royale Wheel
  $("m4Event").addEventListener("click", function () { tap(); go("royaleChip"); });
  // news
  function openNews(on) {
    var box = $("m4News");
    box.hidden = !on;
    if (on) { store.set("rgNewsSeen", String(NEWS_TOP)); var dot = $("m4NewsDot"); if (dot) dot.hidden = true; tap(); }
  }
  $("m4NewsBtn").addEventListener("click", function () { openNews(true); });
  $("m4NewsClose").addEventListener("click", function () { openNews(false); });
  $("m4News").addEventListener("click", function (e) { if (e.target === this) openNews(false); });
  $("m4NewsHow").addEventListener("click", function () { openNews(false); });
  // ship inspection
  var look = { x: 0, y: 0, drag: null };
  function inspect(on) {
    lobby.classList.toggle("inspecting", on);
    $("m4Inspect").hidden = !on;
    if (on) { paintShip(); tap(); }
    look.x = look.y = 0;
    lobby.style.setProperty("--ix", "0");
    lobby.style.setProperty("--iy", "0");
  }
  $("m4ShipHot").addEventListener("click", function () { inspect(true); });
  $("m4InBack").addEventListener("click", function () { inspect(false); });
  $("m4InShips").addEventListener("click", function () { inspect(false); go("shopBtn"); });
  $("m4InUp").addEventListener("click", function () { inspect(false); go("upgradesBtn"); });
  document.addEventListener("keydown", function (e) { if (e.key === "Escape") { if (lobby.classList.contains("inspecting")) inspect(false); if (!$("m4News").hidden) openNews(false); } });
  var insp = $("m4Inspect");
  insp.addEventListener("pointerdown", function (e) {
    if (e.target.closest(".m4-in-card, .m4-in-back")) return;
    look.drag = { x: e.clientX, y: e.clientY, ox: look.x, oy: look.y };
    try { insp.setPointerCapture(e.pointerId); } catch (err) { /* old browser */ }
  });
  insp.addEventListener("pointermove", function (e) {
    if (!look.drag) return;
    look.x = Math.max(-1, Math.min(1, look.drag.ox + (e.clientX - look.drag.x) / (innerWidth * 0.35)));
    look.y = Math.max(-1, Math.min(1, look.drag.oy + (e.clientY - look.drag.y) / (innerHeight * 0.35)));
    lobby.style.setProperty("--ix", look.x.toFixed(3));
    lobby.style.setProperty("--iy", look.y.toFixed(3));
  });
  ["pointerup", "pointercancel"].forEach(function (t) { insp.addEventListener(t, function () { look.drag = null; }); });
  function bar(id, v) { var e = $(id); if (e) e.style.transform = "scaleX(" + Math.max(0.05, Math.min(1, ((Number(v) || 1) - 0.6) / 1.0)).toFixed(3) + ")"; }
  function paintShip() {
    var d = data() || {};
    setText("m4InName", d.skin || d.ship || "Nova Wing");
    setText("m4InClass", (d.ship || "Balanced").replace(/\s*Ship$/i, "") + " class");
    var s = d.stats || { speed: 1, health: 1, damage: 1, fire: 1 };
    setText("m4InPower", Math.round((s.speed + s.health + s.damage + s.fire) * 250 + (d.level || 1) * 12).toLocaleString());
    bar("m4StSpd", s.speed); bar("m4StHull", s.health); bar("m4StDmg", s.damage); bar("m4StRate", s.fire);
  }

  // ---------------- live values (twice a second while the menu shows) ----------------
  function refresh() {
    var d = data();
    if (d) {
      var r = rankFor(d.level || 1);
      var rk = $("m4Rank");
      if (rk) { setText(rk, r[1]); rk.style.setProperty("--rk", r[2]); }
      if (d.need) setText("m4XpN", Math.floor(d.xp || 0).toLocaleString() + " / " + Math.floor(d.need).toLocaleString() + " XP");
      var net = d.net === "online";
      setText("m4FrCount", net ? Math.max(1, d.online || 1).toLocaleString() + " pilots online" : d.net === "connecting" ? "Connecting..." : "Offline");
      var fr = ui.querySelector(".m4-friends"); if (fr) fr.classList.toggle("off", !net);
      setText("m4SeasonPass", d.pass ? "★ Star Pass active" : "Get Star Pass");
      var sp = $("m4SeasonPass"); if (sp) sp.classList.toggle("on", !!d.pass);
    }
    var se = season();
    setText("m4SeasonN", "Season " + se.n);
    setText("m4SeasonLeft", "Ends in " + span(se.left));
    var sb = $("m4SeasonBar"); if (sb) sb.style.transform = "scaleX(" + Math.max(0.03, se.pct).toFixed(3) + ")";
    // promo offer ends with the season week
    var pe = $("m4PromoEnds"); if (pe) setText(pe, "Ends in " + span(se.left));
    // daily reward timer (the game shows the ready state through the gift dot)
    var gift = $("axGiftDot"), ready = !!(gift && !gift.hidden);
    var now = new Date(), mid = new Date(now); mid.setHours(24, 0, 0, 0);
    var left = Math.max(0, Math.floor((mid - now) / 1000));
    var ds = $("m4DailySub");
    if (ds) { setText(ds, ready ? "Ready to claim!" : "Next reward in " + pad(Math.floor(left / 3600)) + ":" + pad(Math.floor(left % 3600 / 60)) + ":" + pad(left % 60)); ds.classList.toggle("ready", ready); }
    // event card: the live event if there is one, otherwise the Royale Wheel
    var ev = lobby.querySelector(".ax-event");
    var evOn = ev && !ev.hidden && ev.textContent.trim();
    if (evOn) {
      setText("m4EvTitle", (ev.querySelector("b") || ev).textContent.trim());
      setText("m4EvSub", ((ev.querySelector("small") || {}).textContent || "").trim());
    } else {
      var free = $("royaleFreeBadge");
      setText("m4EvTitle", "Royale Wheel");
      setText("m4EvSub", free && !free.hidden ? "Free spin ready!" : "Spin for coins and skins");
    }
    setText("m4EvLeft", "Ends in " + span(se.left));
    // Continue label
    var last = store.get("rgLastMode", "campaignBtn");
    setText("m4ContName", MODES[last] || "Campaign");
    // news dot
    var nd = $("m4NewsDot"); if (nd) nd.hidden = Number(store.get("rgNewsSeen", "0")) >= NEWS_TOP;
    paintSound();
  }
  refresh();
  setInterval(function () { if (lobby.offsetWidth) refresh(); }, 1000);
})();
