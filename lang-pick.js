// Picks the player's language file before i18n.js runs (kept out of index.html
// so the app's content-security policy can forbid inline scripts).
// Load only the player's language (same choice as i18n.js: saved setting, else phone language).
    (function () {
      var C = window.SD_I18N_CODES || [], A = { ms: "id", tl: "fil", ur: "hi", gl: "es", ca: "es", no: "nb", nn: "nb", iw: "he", bs: "hr", cnr: "sr-Latn" };
      var ok = function (c) { return C.indexOf(c) >= 0; };
      var pick = function () {
        var s; try { s = localStorage.getItem("sdLang"); } catch (e) {}
        if (s && s !== "auto") return s;
        var L = navigator.languages && navigator.languages.length ? navigator.languages : [navigator.language || "en"];
        for (var i = 0; i < L.length; i++) {
          var l = String(L[i]).toLowerCase(), b = l.split("-")[0];
          if (b === "zh" && /-(tw|hk|mo|hant)/.test(l)) { if (ok("zh-TW")) return "zh-TW"; continue; }
          if (b === "sr" && /-(latn|me)\b/.test(l) && ok("sr-Latn")) return "sr-Latn";
          if (ok(b)) return b;
          if (A[b] && ok(A[b])) return A[b];
        }
        return "en";
      };
      var c = pick();
      if (c !== "en" && ok(c)) document.write('<script src="i18n-lang/' + c + '.js?v=rc-1"><\/script>');
    })();
