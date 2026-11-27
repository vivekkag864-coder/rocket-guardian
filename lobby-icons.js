// Rocket Guardian icon set. Drawn for this game on one 24-unit grid with one
// line weight (set in CSS), so every icon reads as part of the same family.
//   line icons: stroke = currentColor;  .a = soft accent fill;  .f = solid fill
//   resource icons (gem, coin, key) are small flat two-tone glyphs.
(function () {
  "use strict";
  var line = function (body) { return '<svg class="ri" viewBox="0 0 24 24" aria-hidden="true">' + body + "</svg>"; };
  var flat = function (body) { return '<svg class="rf" viewBox="0 0 24 24" aria-hidden="true">' + body + "</svg>"; };
  var STAR = function (cx, cy, r) {
    var p = [];
    for (var i = 0; i < 10; i++) {
      var a = -Math.PI / 2 + (i * Math.PI) / 5, k = i % 2 ? r * 0.45 : r;
      p.push((cx + Math.cos(a) * k).toFixed(2) + " " + (cy + Math.sin(a) * k).toFixed(2));
    }
    return "M" + p.join("L") + "Z";
  };
  var I = {
    gem: function () {
      return flat('<path d="M4.5 9.2 8 4.8h8l3.5 4.4L12 19.6z" fill="#d93a52"/><path d="M8 4.8h8l-2.2 4.4h-3.6z" fill="#ff7486"/><path d="M4.5 9.2h15L12 19.6z" fill="#b5243d"/><path d="M10.2 9.2 12 19.6l1.8-10.4z" fill="#e5506a"/><path d="M8.6 6.1 7 8.2" stroke="#ffd8de" stroke-width="1.1" stroke-linecap="round"/>');
    },
    coin: function () {
      return flat('<circle cx="12" cy="12.6" r="8" fill="#8f5f12"/><circle cx="12" cy="11.6" r="8" fill="#e3b24c"/><circle cx="12" cy="11.6" r="5.6" fill="none" stroke="#a8761c" stroke-width="1.1"/><path d="' + STAR(12, 11.7, 3.1) + '" fill="#fff0c2"/><path d="M6.6 8.4a6.4 6.4 0 0 1 3.4-2.8" stroke="#fff4d2" stroke-width="1.2" fill="none" stroke-linecap="round"/>');
    },
    key: function () {
      return flat('<circle cx="8.2" cy="9.4" r="4.6" fill="#c98a3e"/><circle cx="8.2" cy="9.4" r="1.7" fill="#3a2410"/><path d="M11.4 12.6 19.5 20.7" stroke="#c98a3e" stroke-width="2.6" stroke-linecap="round"/><path d="M15.6 16.8l2.2-2.2M17.9 19.1l1.6-1.6" stroke="#c98a3e" stroke-width="2.2" stroke-linecap="round"/><path d="M5.6 7.6a3 3 0 0 1 2-1.6" stroke="#f3cf98" stroke-width="1.1" fill="none" stroke-linecap="round"/>');
    },
    gear: function () {
      return line('<circle cx="12" cy="12" r="3"/><circle cx="12" cy="12" r="6.6"/><path d="M12 2.6v2.8M12 18.6v2.8M2.6 12h2.8M18.6 12h2.8M5.4 5.4l2 2M16.6 16.6l2 2M5.4 18.6l2-2M16.6 7.4l2-2"/>');
    },
    missions: function () {
      return line('<path class="a" d="M5.5 5h13v15.5h-13z"/><path d="M8.5 5H5.5v15.5h13V5h-3"/><path d="M9 3.5h6v3H9z"/><path d="M8.5 12l1.6 1.6 2.6-3.1M14.5 12.4h2M8.5 16.8h8"/>');
    },
    hangar: function () {
      return line('<path d="M3.5 8V3.5H8M16 3.5h4.5V8M3.5 16v4.5H8M16 20.5h4.5V16"/><path class="a" d="M12 5.8l2.9 6.4-.9 4h-4l-.9-4z"/><path d="M12 5.8l2.9 6.4-.9 4h-4l-.9-4zM9.1 12.6l-2.4 2.6M14.9 12.6l2.4 2.6M11 16.2l1 2 1-2"/>');
    },
    upgrade: function () {
      return line('<path class="a" d="M6 19.5l6-6 6 6z"/><path d="M6 12.5l6-6 6 6M6 19.5l6-6 6 6"/><path d="M12 3.5v1.5"/>');
    },
    trials: function () {
      return line('<path d="M6 21V3.5"/><path class="a" d="M6 4.5h11.5l-2.6 3.8 2.6 3.8H6z"/><path d="M6 4.5h11.5l-2.6 3.8 2.6 3.8H6"/>');
    },
    ranks: function () {
      return line('<path d="M3.5 20.5h17"/><path class="a" d="M9.5 20.5V10h5v10.5z"/><path d="M9.5 20.5V10h5v10.5M4.5 20.5v-6h5M14.5 20.5v-4h5"/><path class="f" d="' + STAR(12, 5.4, 2.4) + '"/>');
    },
    medal: function () {
      return line('<path d="M8 3.5l3.2 6.3M16 3.5l-3.2 6.3"/><circle class="a" cx="12" cy="15" r="5.5"/><circle cx="12" cy="15" r="5.5"/><path class="f" d="' + STAR(12, 15.1, 2.6) + '"/>');
    },
    planet: function () {
      return line('<circle class="a" cx="12" cy="12" r="5.6"/><circle cx="12" cy="12" r="5.6"/><ellipse cx="12" cy="12" rx="10" ry="3.4" transform="rotate(-24 12 12)"/>');
    },
    training: function () {
      return line('<circle cx="12" cy="12" r="7.5"/><circle class="a" cx="12" cy="12" r="3.4"/><circle cx="12" cy="12" r="3.4"/><path d="M12 2.5v4M12 17.5v4M2.5 12h4M17.5 12h4"/>');
    },
    pass: function () {
      return line('<path class="a" d="M12 2.8l8 4.6v9.2l-8 4.6-8-4.6V7.4z"/><path d="M12 2.8l8 4.6v9.2l-8 4.6-8-4.6V7.4z"/><path class="f" d="' + STAR(12, 12.2, 4.3) + '"/>');
    },
    wheel: function () {
      return line('<circle class="a" cx="12" cy="13" r="7.5"/><circle cx="12" cy="13" r="7.5"/><path d="M12 5.5v15M4.5 13h15M6.7 7.7l10.6 10.6M17.3 7.7 6.7 18.3"/><circle class="f" cx="12" cy="13" r="1.8"/><path class="f" d="M10.2 2.5h3.6L12 5.4z"/>');
    },
    crate: function () {
      return line('<path class="a" d="M4 8l8-4 8 4v8.5l-8 4-8-4z"/><path d="M4 8l8-4 8 4v8.5l-8 4-8-4zM4 8l8 4 8-4M12 12v8.5"/><path d="M8 6l8 4v3"/>');
    },
    store: function () {
      return line('<path class="a" d="M3.5 11.8 11.8 3.5h7.7v7.7l-8.3 8.3z"/><path d="M3.5 11.8 11.8 3.5h7.7v7.7l-8.3 8.3z"/><circle cx="15.8" cy="7.2" r="1.4"/>');
    },
    duel: function () {
      return line('<path d="M3.5 8.5h12M11.5 4.5l4 4-4 4M20.5 15.5h-12M12.5 11.5l-4 4 4 4"/>');
    },
    squad: function () {
      return line('<circle class="a" cx="8.5" cy="9" r="3.3"/><circle cx="8.5" cy="9" r="3.3"/><circle cx="16" cy="9.6" r="2.7"/><path d="M2.8 19.5c.6-3.3 2.8-5.2 5.7-5.2s5.1 1.9 5.7 5.2M14.5 14.5c.5-.1 1-.2 1.5-.2 2.4 0 4.2 1.6 4.7 4.4"/>');
    },
    paradox: function () {
      return line('<circle cx="9" cy="12" r="5.5"/><circle cx="15" cy="12" r="5.5"/><path class="a" d="M12 7.4a5.5 5.5 0 0 1 0 9.2 5.5 5.5 0 0 1 0-9.2z"/>');
    },
    launch: function () {
      return line('<path class="a" d="M13.8 4.4c3.4-.9 5.4-.7 5.8-.3.4.4.6 2.4-.3 5.8l-6.3 6.3-5.5-5.5z"/><path d="M13.8 4.4c3.4-.9 5.4-.7 5.8-.3.4.4.6 2.4-.3 5.8l-6.3 6.3-5.5-5.5z"/><circle cx="15.6" cy="8.4" r="1.5"/><path d="M7.9 11.1l-3.1.4-1.3 2.5 3.4.6M12.9 16.1l-.4 3.1-2.5 1.3-.6-3.4M7.6 17.4c-1.6.1-2.6 1.1-3.1 3.1 2-.5 3-1.5 3.1-3.1z"/>');
    }
  };
  window.RGIcons = I;
  var paint = function (root) {
    (root || document).querySelectorAll("[data-ic]").forEach(function (el) {
      var f = I[el.getAttribute("data-ic")];
      if (f && !el.firstElementChild) el.innerHTML = f();
    });
  };
  window.RGIcons.paint = paint;
  paint();
})();
