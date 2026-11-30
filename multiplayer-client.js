// Star Defender online client. Connects by itself, in this order:
//   1. a Star Defender game server (STAR_DEFENDER_SERVER in online-config.js, or
//      the server the page was loaded from)
//   2. the claude.ai shared room, when the game runs as a published artifact
//      (one player's browser hosts each match)
//   3. offline
// Both online paths give the game the same events: status, online, room,
// state, emote, board, live, dropped.
(function (root) {
  "use strict";

  const Arena = root.StarDefenderArena;
  const Board = root.StarDefenderScoreboard;
  const PROBE_TIMEOUT = 4500;

  function createClient(options = {}) {
    const listeners = new Map();
    const api = {
      kind: "connecting", // connecting | server | room | offline
      connected: false,
      label: "Connecting...",
      you: null,
      online: 0,
      playing: 0,
      rooms: [],
      room: null,
      state: null,
      prevState: null,
      board: null,
      live: [],
      rtt: 0,
      serverUrl: "",
      boardWritable: true,
      start,
      on,
      watch,
      quickMatch,
      createRoom,
      joinRoom,
      leaveRoom,
      setReady,
      setMode,
      startMatch,
      sendInput,
      sendEmote,
      sendVoice,
      submitScore,
      sendLive,
      endLive,
      updateProfile,
      retry,
      findMatch,
      cancelMatch,
      startPractice,
      request,
      relogin,
      rehello,
      googleNonce,
      googleSignIn,
      googleConfirm,
      facebookSignIn,
      unlinkProvider,
      logout,
      googleClientId: "",
      facebookAppId: "",
      account: null, // { id, role, rating } from the server
      integrity: null, // { mode, ok } from the server (Play Integrity)
      search: null, // Quick Match search: { since, phase, rival, stats, error }
      practice: false,
      reconnecting: false
    };
    let transport = null;
    let started = false;
    let watching = { rooms: false, board: false };
    let retryTimer = null;

    function on(name, fn) {
      if (!listeners.has(name)) listeners.set(name, new Set());
      listeners.get(name).add(fn);
      return () => listeners.get(name)?.delete(fn);
    }

    function emit(name, payload, extra) {
      for (const fn of listeners.get(name) || []) {
        try {
          fn(payload, extra);
        } catch (error) {
          console.error(error);
        }
      }
    }

    function profile() {
      const p = (options.getProfile && options.getProfile()) || {};
      return {
        id: String(p.id || ""),
        name: p.name || "Pilot",
        avatar: p.avatar || "",
        skin: p.skin || "nova",
        weapon: p.weapon || "laser",
        ship: p.ship || "balanced",
        pass: Boolean(p.pass)
      };
    }

    function setStatus(kind, connected, label) {
      api.kind = kind;
      api.connected = connected;
      api.label = label;
      emit("status", { kind, connected, label });
    }

    // What the page sees (from a transport, or from a practice match).
    const view = {
      room(d) {
        const prev = api.room;
        api.room = d || null;
        if (!d) {
          api.state = null;
          api.prevState = null;
        }
        emit("room", api.room);
        if (d && (!prev || prev.status !== d.status)) api.lastStateAt = performance.now();
        if (d && prev && prev.status !== d.status) emit("phase", d.status);
        if (d && !prev) emit("phase", d.status);
        if (d && api.search && !d.practice) {
          // In our new duel room: the search is over once the battle runs.
          if (api.search.phase === "searching" && d.players.length >= 2) setSearch({ phase: "found", rival: rivalFrom(d) });
          if (api.search && api.search.phase === "found" && (d.status === "playing" || d.status === "ended")) setSearch(null);
        }
      },
      state(snap) {
        api.lastStateAt = snap.at;
        api.prevState = api.state;
        api.state = snap;
        emit("state", snap);
      }
    };

    function rivalFrom(room) {
      const p = room.players.find((x) => x.id !== api.you);
      return p ? { name: p.name, avatar: p.avatar, skin: p.skin, rating: p.rating, bot: p.bot } : (api.search && api.search.rival) || null;
    }

    function setSearch(patch) {
      api.search = patch === null ? null : { ...(api.search || {}), ...patch };
      emit("search", api.search);
    }

    // Shared handling of what a transport receives.
    const sink = {
      welcome(d) {
        api.you = d.id || api.you;
        if (Number.isFinite(d.online)) api.online = d.online;
        emit("online", { count: api.online, rooms: api.rooms });
      },
      online(d) {
        if (Number.isFinite(d.count)) api.online = d.count;
        if (Number.isFinite(d.playing)) api.playing = d.playing;
        if (Array.isArray(d.rooms)) api.rooms = d.rooms;
        emit("online", { count: api.online, rooms: api.rooms, playing: api.playing });
      },
      room(d) {
        if (practice) {
          // A real match found while practising: the practice ends right away.
          if (!d) return;
          stopPractice("found");
        }
        view.room(d);
      },
      state(d) {
        if (practice) return;
        const snap = Arena.decodeSnapshot(d);
        if (!snap) return;
        snap.at = performance.now();
        view.state(snap);
      },
      matched(d) {
        if (!d) return;
        if (practice) stopPractice("found");
        if (d.you) api.you = d.you;
        setSearch({ phase: "found", rival: d.rival || null, waited: d.waited || 0 });
        if (d.room && (!api.room || api.room.code !== d.room.code)) view.room(d.room);
      },
      queue(d) {
        if (api.search && d) setSearch({ stats: { searching: d.searching || 0, online: d.online || 0, playing: d.playing || 0 } });
      },
      reconnecting(on) {
        api.reconnecting = Boolean(on);
        emit("reconnecting", api.reconnecting);
      },
      emote(d) {
        emit("emote", d);
      },
      voice(d) {
        emit("voice", d);
      },
      board(d) {
        api.board = d;
        emit("board", d);
      },
      // fresh signed entitlements pushed by the server (owner tools, a Google
      // notification, an owner login)
      ent(d) {
        if (d && typeof d.ent === "string" && options.onEntitlement) options.onEntitlement(d.ent, d);
      },
      // a fresh signed wallet (coins from an online match, owner tools)
      wal(d) {
        if (d && typeof d.wal === "string" && options.onWallet) options.onWallet(d.wal);
      },
      // AdMob confirmed a rewarded ad to the server: send the reward now
      adok(d) {
        if (options.onAdConfirmed) options.onAdConfirmed(d || {});
      },
      live(d) {
        api.live = Array.isArray(d) ? d : [];
        emit("live", api.live);
      },
      dropped(reason) {
        api.reconnecting = false;
        if (practice) return;
        api.room = null;
        api.state = null;
        emit("room", null);
        emit("dropped", reason);
      }
    };

    // ---- Quick Match ------------------------------------------------------
    // Searching keeps going until a rival is found or the player cancels: if
    // the connection isn't up yet, or the server doesn't answer, it retries.
    let searchTimer = null;
    let searchRating = 1000;
    function findMatch(rating) {
      searchRating = Math.round(Number(rating)) || 1000;
      if (api.search && api.search.phase !== "failed") return Promise.resolve({ ok: true, already: true });
      setSearch({ since: Date.now(), phase: "searching", rival: null, stats: null, error: "" });
      return askQueue();
    }

    async function askQueue() {
      clearTimeout(searchTimer);
      if (!api.search || api.search.phase !== "searching") return { ok: false };
      if (!transport || !api.connected) {
        // Not online yet: keep trying while the player waits (they can practise meanwhile).
        searchTimer = setTimeout(askQueue, 1000);
        return { ok: true, waiting: true };
      }
      if (api.kind === "server" && Array.isArray(api.features) && !api.features.includes("queue")) {
        // An older game server without the matchmaking queue: use its public
        // PvP rooms instead (the duel starts when a second pilot joins).
        if (api.room) return { ok: true };
        const old = await call("quick", { mode: "pvp", profile: profile() }).then(afterJoin);
        if (!old.ok && api.search && api.search.phase === "searching") searchTimer = setTimeout(askQueue, 1500);
        return old;
      }
      const reply = await transport.call("queue", { mode: "pvp", rating: searchRating, profile: profile() });
      if (!api.search || api.search.phase !== "searching") return reply || { ok: false };
      if (!reply || !reply.ok) {
        if (reply && reply.error === "You're already in a match.") {
          setSearch({ phase: "failed", error: reply.error });
          return reply;
        }
        searchTimer = setTimeout(askQueue, 1500);
        return reply || { ok: false };
      }
      if (reply.searchingNow) setSearch({ stats: { searching: reply.searchingNow, online: reply.online || 0 } });
      // Re-confirm now and then, so a dropped request or a reconnect never
      // leaves the player waiting on a queue that forgot them.
      searchTimer = setTimeout(askQueue, 6000);
      return reply;
    }

    function cancelMatch() {
      clearTimeout(searchTimer);
      const had = Boolean(api.search);
      // waiting alone in an old-style public room: leave it too
      const waitingRoom = had && api.room && !practice && api.room.status === "lobby" && api.room.players.length < 2;
      setSearch(null);
      if (waitingRoom) leaveRoom();
      if (had && transport) transport.notify("unqueue", {});
    }

    // ---- Practice against a bot (clearly a bot, never shown as a player) ---
    let practice = null;
    function startPractice() {
      if (practice) return { ok: true };
      if (api.room && (api.room.status === "playing" || api.room.status === "countdown")) return { ok: false, error: "You're in a match." };
      const id = "you";
      const arena = Arena.createRoom({ code: "BOT", mode: "pvp", isPublic: false, max: 2, practice: true });
      Arena.addPlayer(arena, id, profile());
      const skins = ["nova", "alienhive", "mechafalcon", "zerocore", "quantumblade"];
      Arena.addPlayer(arena, "bot", { name: "Practice Bot", avatar: "B", skin: skins[Math.floor(Math.random() * skins.length)], weapon: "laser", ship: "balanced" });
      const bot = arena.players.find((p) => p.id === "bot");
      bot.bot = true;
      bot.ready = true;
      practice = { arena, id, realYou: api.you, last: performance.now(), tick: 0, lastInfo: "" };
      api.you = id;
      api.practice = true;
      Arena.start(arena);
      practice.timer = setInterval(practiceTick, 1000 / 30);
      practiceTick();
      emit("practice", true);
      return { ok: true };
    }

    function practiceTick() {
      const pr = practice;
      if (!pr) return;
      const now = performance.now();
      let behind = Math.min(1, Math.max(0, (now - pr.last) / 1000));
      pr.last = now;
      do {
        const step = Math.min(0.1, behind);
        Arena.setInput(pr.arena, "bot", Arena.botInput(pr.arena, "bot"));
        Arena.tick(pr.arena, step);
        behind -= step;
      } while (behind > 1e-6);
      pr.tick += 1;
      const info = Arena.roomInfo(pr.arena);
      const json = JSON.stringify(info);
      if (json !== pr.lastInfo) {
        pr.lastInfo = json;
        view.room(info);
      }
      if (pr.tick % 2 === 0) {
        const snap = Arena.decodeSnapshot(Arena.encodeSnapshot(pr.arena));
        snap.at = performance.now();
        view.state(snap);
      }
    }

    function stopPractice(reason) {
      const pr = practice;
      if (!pr) return;
      clearInterval(pr.timer);
      practice = null;
      api.practice = false;
      api.you = pr.realYou;
      api.room = null;
      api.state = null;
      api.prevState = null;
      emit("practice", false, reason);
      emit("room", null);
    }

    // Closing or leaving the page mid-match: say goodbye, so the rival wins at
    // once instead of waiting out the reconnect grace.
    if (typeof root.addEventListener === "function") {
      root.addEventListener("pagehide", (ev) => {
        if (ev && ev.persisted) return;
        const r = api.room;
        if (!r || practice || !transport || (r.status !== "playing" && r.status !== "countdown")) return;
        try {
          transport.notify("leave", {});
        } catch {
          // already gone
        }
      });
    }

    // In a match, tell the other side we're still here once a second (the
    // server and the host drop players who go silent).
    setInterval(() => {
      const r = api.room;
      if (!r || practice || !transport || (r.status !== "playing" && r.status !== "countdown")) return;
      transport.notify("hb", {});
    }, 1000);

    // Watchdog: if a match stops sending updates for 8 seconds (the host's
    // phone slept, the network dropped without closing), leave it cleanly and
    // say so, instead of showing a frozen game.
    setInterval(() => {
      const r = api.room;
      if (!r || practice || !transport || typeof transport.stalled !== "function") return;
      if (r.status !== "playing" && r.status !== "countdown") return;
      if (performance.now() - (api.lastStateAt || 0) > 8000) {
        api.lastStateAt = performance.now();
        transport.stalled();
      }
    }, 1000);

    async function start() {
      if (started) return api;
      started = true;
      setStatus("connecting", false, "Connecting...");
      const server = await findServer();
      if (server) {
        useServer(server);
        return api;
      }
      const roomT = await tryRoom();
      if (roomT) {
        transport = roomT;
        return api;
      }
      goOffline();
      return api;
    }

    function goOffline() {
      transport = null;
      setStatus("offline", false, "Offline");
      clearTimeout(retryTimer);
      if (serverCandidates().length) retryTimer = setTimeout(retry, 30000);
    }

    async function retry() {
      clearTimeout(retryTimer);
      if (transport && api.connected) return;
      if (api.kind === "room" && transport) return;
      setStatus("connecting", false, "Connecting...");
      const server = await findServer();
      if (server) useServer(server);
      else goOffline();
    }

    function serverCandidates() {
      const list = [];
      const configured = String(root.STAR_DEFENDER_SERVER || "").trim().replace(/\/+$/, "");
      if (/^https?:\/\//i.test(configured)) list.push(configured);
      const loc = root.location;
      if (loc && /^https?:$/.test(loc.protocol) && !/claude\.ai$|claudeusercontent\.com$/i.test(loc.hostname)) list.push(loc.origin);
      return [...new Set(list)];
    }

    async function findServer() {
      for (const base of serverCandidates()) {
        try {
          const ctrl = typeof AbortController === "function" ? new AbortController() : null;
          const timer = setTimeout(() => ctrl && ctrl.abort(), PROBE_TIMEOUT);
          const res = await fetch(`${base}/api/status`, { cache: "no-store", signal: ctrl ? ctrl.signal : undefined });
          clearTimeout(timer);
          if (!res.ok) continue;
          const info = await res.json();
          if (info && info.game === "star-defender") return base;
        } catch {
          // not reachable from here
        }
      }
      return "";
    }

    function useServer(base) {
      api.serverUrl = base;
      transport = createServerTransport(base, sink, {
        status: (connected, label) => setStatus("server", connected, label),
        hello: (resume) => sayHello(resume, false).then((r) => {
          if (r && r.ok) api.features = Array.isArray(r.features) ? r.features : [];
          if (r && r.you && !practice) api.you = r.you;
          else if (r && r.you && practice) practice.realYou = r.you;
          if (watching.rooms || watching.board) transport.notify("watch", watching);
          if (api.search && api.search.phase === "searching") askQueue();
          return r;
        }),
        rtt: (ms) => (api.rtt = ms),
        inMatch: () => Boolean(api.room && !practice && (api.room.status === "playing" || api.room.status === "countdown")),
        failed: () => goOffline()
      });
    }

    // The account is a server-issued id + secret token kept by the game. With
    // none (or one the server doesn't know any more) the server makes a new one.
    // A device session (sid + rotating refresh token, short-lived access
    // token) comes first; the recovery secret is the fallback. When a signed-in
    // device's session has ended, no new account is made: the game asks the
    // player to sign in again (onSessionLost).
    async function sayHello(resume, retried) {
      const auth = options.getAuth ? options.getAuth() : null;
      const guestOk = options.mayCreateGuest ? options.mayCreateGuest() : true;
      const r = await transport.call("hello", { id: profile().id, profile: profile(), resume, auth: auth || undefined, newAccount: !auth && guestOk });
      if (r && typeof r.googleClientId === "string") api.googleClientId = r.googleClientId;
      if (r && typeof r.facebookAppId === "string") api.facebookAppId = r.facebookAppId;
      if (r && r.authError && r.authError !== "busy" && !r.account && options.onSessionLost) {
        const again = options.onSessionLost(r.authError);
        if (again && !retried) return sayHello(resume, true);
        return afterHello(r);
      }
      if (r && r.authError === "unknown" && !retried && options.onAccount) {
        options.onAccount(null);
        return sayHello(resume, true);
      }
      return afterHello(r);
    }

    // Say hello again on the open connection (after logout, or after the
    // player chose to play as a guest), so the server picks up the new state.
    function rehello() {
      if (api.kind !== "server" || !transport) return Promise.resolve(null);
      return sayHello(null, false).then((r) => {
        if (r && Array.isArray(r.features)) api.features = r.features;
        return r;
      });
    }

    // ---- Google Sign-In (the server checks the Google ID token itself) ----
    function googleNonce() {
      if (api.kind !== "server" || !transport) return Promise.resolve({ ok: false, error: "Connect to the internet to sign in." });
      return transport.call("auth:nonce", {}).then((r) => r || { ok: false, error: "No reply from the server." });
    }
    function afterSignIn(r) {
      if (r && r.ok && r.account) {
        api.account = { id: r.account.id, role: r.account.role, rating: r.account.rating, ownerLogin: Boolean(r.account.ownerLogin), ownerPassword: r.account.ownerPassword !== false, ownerCode: Boolean(r.account.ownerCode) };
        if (options.onAccount) options.onAccount(r.account);
        if (typeof r.ent === "string" && options.onEntitlement) options.onEntitlement(r.ent, r.account);
        if (typeof r.wal === "string" && options.onWallet) options.onWallet(r.wal);
      }
      return r || { ok: false, error: "No reply from the server." };
    }
    function googleSignIn(idToken, intent) {
      if (api.kind !== "server" || !transport) return Promise.resolve({ ok: false, error: "Connect to the internet to sign in." });
      return transport.call("auth:google", { idToken: String(idToken || ""), intent: intent === "link" ? "link" : "signin" }).then(afterSignIn);
    }
    // ---- Facebook Login (the server checks the access token with Meta itself) ----
    function facebookSignIn(accessToken, intent) {
      if (api.kind !== "server" || !transport) return Promise.resolve({ ok: false, error: "Connect to the internet to sign in." });
      return transport.call("auth:facebook", { accessToken: String(accessToken || ""), intent: intent === "link" ? "link" : "signin" }).then(afterSignIn);
    }
    function unlinkProvider(provider) {
      if (api.kind !== "server" || !transport) return Promise.resolve({ ok: false, error: "Connect to the internet first." });
      return transport.call("auth:unlink", { provider: provider === "facebook" ? "facebook" : "google" }).then((r) => {
        if (r && r.ok && r.account && options.onAccount) options.onAccount(r.account);
        return r || { ok: false, error: "No reply from the server." };
      });
    }
    function googleConfirm(choice) {
      if (api.kind !== "server" || !transport) return Promise.resolve({ ok: false, error: "Connect to the internet to sign in." });
      return transport.call("auth:confirm", { choice: choice === "switch" ? "switch" : "keep" }).then(afterSignIn);
    }
    function logout(sid) {
      if (api.kind !== "server" || !transport) return Promise.resolve({ ok: true, offline: true });
      return transport.call("auth:logout", { sid: String(sid || "") }).then((r) => {
        api.account = null;
        return r || { ok: true };
      });
    }

    function afterHello(r) {
      if (r && r.account) {
        api.account = { id: r.account.id, role: r.account.role, rating: r.account.rating, ownerLogin: Boolean(r.account.ownerLogin), ownerPassword: r.account.ownerPassword !== false, ownerCode: Boolean(r.account.ownerCode) };
        if (options.onAccount) options.onAccount(r.account);
      }
      if (r && r.integrity && typeof r.integrity === "object") api.integrity = { mode: String(r.integrity.mode || "off"), ok: Boolean(r.integrity.ok) };
      if (r && typeof r.ent === "string" && options.onEntitlement) options.onEntitlement(r.ent, r.account || {});
      if (r && typeof r.wal === "string" && options.onWallet) options.onWallet(r.wal);
      return r;
    }

    // Sign in again on the open connection with other account credentials (a
    // recovery code). Unlike the first hello, an unknown code never makes a
    // new account: the connection stays on the account it had.
    function relogin(auth) {
      if (api.kind !== "server" || !transport) return Promise.resolve({ ok: false, error: "Needs the game server." });
      return transport.call("hello", { id: profile().id, profile: profile(), auth, newAccount: false }).then((r) => {
        if (!r || !r.ok || r.authError || !r.account || !auth || r.account.id !== auth.id) return { ok: false, error: "That code didn't work.", reply: r };
        if (Array.isArray(r.features)) api.features = r.features;
        afterHello(r);
        return r;
      });
    }

    async function tryRoom() {
      const claude = root.claude;
      if (!claude || typeof claude.use !== "function") return null;
      try {
        const [room, db, user] = await Promise.all([
          claude.use("room").catch(() => null),
          claude.use("db").catch(() => null),
          claude.use("user").catch(() => null)
        ]);
        if (!room) return null;
        return await createRoomTransport({ room, db, user, sink, profile, setStatus });
      } catch {
        return null;
      }
    }

    // Requests the game makes for accounts, the Star Pass, run tickets and the
    // owner tools. The server checks every one of them.
    function request(t, d) {
      if (!/^(pass:verify|run:start|ent:refresh|wallet:(sync|buy|upgrade|keys|diamonds|royale|royaleclaim|royaletrade|shipup|droneup|login|evolve|evoship|evostage)|cyber:(state|start|finish|title)|forge:(mine|save|delete|start|finish)|diamond:packs|cloud:(get|put)|integrity:(nonce|verify)|account:rotate|account:delete|owner:[a-z-]+)$/.test(String(t))) return Promise.resolve({ ok: false, error: "Unknown request." });
      if (api.kind !== "server") return Promise.resolve({ ok: false, error: "Needs the game server." });
      return call(t, d || {});
    }

    function call(t, d) {
      if (!transport) return Promise.resolve({ ok: false, error: api.kind === "connecting" ? "Still connecting, try again in a moment." : "You're offline." });
      return transport.call(t, d);
    }

    function notify(t, d) {
      if (transport) transport.notify(t, d);
    }

    function watch(flags) {
      watching = { rooms: Boolean(flags.rooms), board: Boolean(flags.board) };
      notify("watch", watching);
    }

    function updateProfile() {
      if (practice) {
        Arena.setProfile(practice.arena, practice.id, profile());
        return;
      }
      notify("profile", profile());
    }

    function quickMatch(mode) {
      return call("quick", { mode, profile: profile() }).then(afterJoin);
    }

    function createRoom(mode, isPublic) {
      return call("create", { mode, isPublic, profile: profile() }).then(afterJoin);
    }

    function joinRoom(code) {
      return call("join", { code, profile: profile() }).then(afterJoin);
    }

    function afterJoin(reply) {
      if (reply && reply.ok) {
        if (reply.you) api.you = reply.you;
        sink.room(reply.room);
      }
      return reply || { ok: false, error: "No reply." };
    }

    function leaveRoom() {
      if (practice) {
        stopPractice("leave");
        return;
      }
      const had = Boolean(api.room);
      notify("leave", {});
      if (had) sink.room(null);
    }

    function setReady(ready) {
      notify("ready", { ready });
    }

    function setMode(mode) {
      notify("mode", { mode });
    }

    function startMatch() {
      if (practice) return Promise.resolve(Arena.start(practice.arena) ? { ok: true } : { ok: false, error: "Can't start right now." });
      return call("start", {});
    }

    let lastInput = "";
    let lastInputAt = 0;
    function sendInput(input) {
      if (!api.room || api.room.status !== "playing") return;
      const d = { dx: Math.round(input.dx * 100) / 100, dy: Math.round(input.dy * 100) / 100, f: input.fire ? 1 : 0, o: input.od ? 1 : 0 };
      if (practice) {
        Arena.setInput(practice.arena, practice.id, d);
        return;
      }
      const key = `${d.dx},${d.dy},${d.f},${d.o}`;
      const now = performance.now();
      if (key === lastInput && now - lastInputAt < 500) return;
      if (now - lastInputAt < 40 && key !== "0,0,0,0") return;
      lastInput = key;
      lastInputAt = now;
      notify("input", d);
    }

    function sendEmote(k) {
      if (practice) {
        emit("emote", { id: practice.id, k });
        return;
      }
      notify("emote", { k });
    }

    // Voice chat set-up messages (WebRTC). Only a real game server can carry
    // them; the claude.ai shared room and practice matches have no voice.
    function sendVoice(d) {
      if (api.kind !== "server" || practice) return false;
      notify("voice", d);
      return true;
    }

    function submitScore(run) {
      return call("score", { ...run, name: profile().name, avatar: profile().avatar, skin: run.skin || profile().skin });
    }

    let lastLiveAt = 0;
    function sendLive(run) {
      const now = performance.now();
      if (now - lastLiveAt < 1500) return;
      lastLiveAt = now;
      notify("live", { ...run, name: profile().name });
    }

    function endLive() {
      lastLiveAt = 0;
      notify("live:end", {});
    }

    return api;
  }

  // -------------------------------------------------------------------------
  // Game server over a plain WebSocket
  // -------------------------------------------------------------------------
  function createServerTransport(base, sink, hooks) {
    const wsUrl = base.replace(/^http/i, "ws") + "/ws";
    let ws = null;
    let seq = 0;
    const waiting = new Map();
    let attempts = 0;
    let closedByUs = false;
    let pingTimer = null;
    let wasInRoom = false;
    let seat = null; // { code, token } of the room we sit in
    let resuming = null; // { until } while trying to take the seat back
    let lastRtt = 0;

    function connect() {
      hooks.status(false, attempts ? "Reconnecting..." : "Connecting...");
      try {
        ws = new WebSocket(wsUrl);
      } catch {
        scheduleReconnect();
        return;
      }
      ws.onopen = () => {
        attempts = 0;
        hooks.status(true, "Online");
        const wanted = resuming && seat ? { code: seat.code, token: seat.token } : undefined;
        hooks.hello(wanted).then((r) => {
          if (!wanted) return;
          const ok = r && r.resumed;
          resuming = null;
          sink.reconnecting(false);
          if (ok) {
            wasInRoom = true;
            if (r.room) sink.room(r.room);
          } else {
            seat = null;
            wasInRoom = false;
            sink.dropped("Connection lost, and the match had already ended.");
          }
        });
        clearInterval(pingTimer);
        const ping = () => {
          const t = performance.now();
          call("ping", { t, rtt: lastRtt }).then((r) => {
            if (r && r.t) {
              lastRtt = Math.round(performance.now() - r.t);
              hooks.rtt(lastRtt);
            }
          });
        };
        ping();
        pingTimer = setInterval(ping, 3000);
      };
      ws.onmessage = (ev) => {
        let msg;
        try {
          msg = JSON.parse(ev.data);
        } catch {
          return;
        }
        if (msg.t === "reply") {
          const w = waiting.get(msg.id);
          if (w) {
            waiting.delete(msg.id);
            clearTimeout(w.timer);
            w.resolve(msg.d);
          }
          return;
        }
        if (msg.t === "room") {
          wasInRoom = Boolean(msg.d);
          if (!msg.d) seat = null;
        }
        if (msg.t === "seat") {
          seat = msg.d && msg.d.code ? { code: String(msg.d.code), token: String(msg.d.token || "") } : null;
          return;
        }
        const fn = sink[msg.t];
        if (fn) fn(msg.d);
      };
      ws.onclose = () => {
        clearInterval(pingTimer);
        for (const w of waiting.values()) {
          clearTimeout(w.timer);
          w.resolve({ ok: false, error: "Connection lost." });
        }
        waiting.clear();
        if (closedByUs) return;
        const now = performance.now();
        // Lost mid-match: try to take our seat back (the server holds it for
        // 10 seconds and pauses the duel). Retry fast until then.
        if (!resuming && wasInRoom && seat && hooks.inMatch()) {
          resuming = { until: now + 9500 };
          sink.reconnecting(true);
        }
        if (resuming) {
          if (now < resuming.until) {
            hooks.status(false, "Reconnecting...");
            setTimeout(connect, 700);
            return;
          }
          resuming = null;
          seat = null;
          sink.reconnecting(false);
        }
        if (wasInRoom) {
          wasInRoom = false;
          sink.dropped("Connection to the game server was lost.");
        }
        scheduleReconnect();
      };
      ws.onerror = () => {};
    }

    function scheduleReconnect() {
      attempts += 1;
      hooks.status(false, "Reconnecting...");
      if (attempts > 6) {
        hooks.failed();
        return;
      }
      setTimeout(connect, Math.min(10000, 600 * 2 ** attempts));
    }

    function send(obj) {
      if (!ws || ws.readyState !== 1) return false;
      ws.send(JSON.stringify(obj));
      return true;
    }

    function call(t, d) {
      return new Promise((resolve) => {
        const id = ++seq;
        if (!send({ t, d, id })) return resolve({ ok: false, error: "Not connected yet." });
        const timer = setTimeout(() => {
          waiting.delete(id);
          resolve({ ok: false, error: "The server did not answer." });
        }, 8000);
        waiting.set(id, { resolve, timer });
      });
    }

    function notify(t, d) {
      send({ t, d });
    }

    connect();
    return {
      call,
      notify,
      stalled() {
        // The match went silent: treat the socket as lost right away (a dead
        // connection can take a long time to report its own close), then
        // reconnect.
        const old = ws;
        if (!old || resuming) return;
        const lost = old.onclose;
        old.onclose = null;
        old.onmessage = null;
        try {
          old.close();
        } catch {
          // already closed
        }
        if (lost) lost();
      },
      close() {
        closedByUs = true;
        if (ws) ws.close();
      }
    };
  }

  // -------------------------------------------------------------------------
  // claude.ai shared room: presence carries lobby info, inputs and snapshots;
  // the host's browser runs the match with the same arena rules as the server.
  // -------------------------------------------------------------------------
  async function createRoomTransport({ room, db, user, sink, profile, setStatus }) {
    const pid = `p${Math.random().toString(36).slice(2, 10)}`;
    let uid = null;
    try {
      uid = user ? await user.id() : null;
    } catch {
      uid = null;
    }
    let lobbyPresence = { sd: 1, pid };
    let named = null; // the match room we are in
    let hosting = null; // { arena, timer, tick }
    let hostPeer = null;
    let lastInfoJson = "";
    let emoteCount = 0;
    const emoteSeen = new Map();
    let boardEntries = [];
    let boardUnsub = null;
    let watching = { rooms: false, board: false };
    let liveOn = false;

    function setLobby(patch) {
      lobbyPresence = { ...lobbyPresence, ...patch };
      for (const k of Object.keys(patch)) if (patch[k] === null) delete lobbyPresence[k];
      room.presence(patch).catch(() => {});
    }

    function lobbyProfile() {
      const p = profile();
      return { name: Arena.cleanText(p.name, 16, "Pilot"), av: p.avatar || "", sk: p.skin, ps: p.pass ? 1 : 0 };
    }

    setLobby({ sd: 1, pid, ...lobbyProfile() });

    function lobbyPeers() {
      return room.peers().filter((peer) => peer.presence && peer.presence.sd === 1);
    }

    function publishOnline() {
      const peers = lobbyPeers();
      const rooms = [];
      const live = [];
      for (const peer of peers) {
        const pr = peer.presence;
        if (pr.host && typeof pr.host === "object" && pr.host.code) {
          const h = pr.host;
          if (h.n < Arena.MAX_PLAYERS && (h.st === "lobby" || h.st === "ended" || (h.st === "playing" && h.m === "coop"))) {
            rooms.push({ code: String(h.code).slice(0, 8), mode: h.m === "pvp" ? "pvp" : "coop", status: h.st, n: Number(h.n) || 1, max: Arena.MAX_PLAYERS, host: Arena.cleanText(pr.name, 16, "Pilot"), wave: Number(h.w) || 1 });
          }
        }
        if (pr.live && typeof pr.live === "object") {
          live.push({ id: String(pr.pid || peer.peer), name: Arena.cleanText(pr.name, 16, "Pilot"), avatar: Arena.cleanText(pr.av, 2, "").toUpperCase(), skin: Arena.cleanId(pr.sk, 24), pass: Boolean(pr.ps), score: Math.max(0, Math.floor(Number(pr.live.s) || 0)), wave: Math.max(1, Math.floor(Number(pr.live.w) || 1)), sector: Arena.cleanText(pr.live.sec, 24, ""), since: 0 });
        }
      }
      const playing = peers.filter((p) => p.presence.inMatch).length;
      sink.online({ count: Math.max(1, peers.length), playing, rooms });
      sink.live(live.sort((a, b) => b.score - a.score));
    }

    room.onPeers(() => publishOnline(), () => setStatus("room", false, "Room unavailable"));
    room.onConnection((c) => setStatus("room", c, c ? "Online here" : "Connecting..."), () => setStatus("room", false, "Room unavailable"));
    sink.welcome({ id: pid, online: 1 });

    // ---- leaderboard (db) --------------------------------------------------
    function emitBoard() {
      const lists = Board.boardLists(boardEntries, Date.now(), 50);
      const full = lists._full;
      sink.board({
        selfId: uid,
        day: lists.day,
        week: lists.week,
        players: lists.players,
        todayPlayers: lists.todayPlayers,
        all: lists.all,
        today: lists.today,
        weekly: lists.weekly,
        me: uid ? { all: Board.rankOf(full.all, uid), today: Board.rankOf(full.today, uid), weekly: Board.rankOf(full.weekly, uid), best: boardEntries.find((e) => e.id === uid)?.best || 0 } : null
      });
    }

    function watchBoard(on) {
      if (!db) return;
      if (on && !boardUnsub) {
        try {
          boardUnsub = db.collection("scores").orderBy("best", "desc").limit(300).onSnapshot((snap) => {
            boardEntries = snap.docs.map((doc) => Board.sanitizeEntry({ ...doc.data(), id: doc.id }));
            emitBoard();
          }, () => {
            boardUnsub = null;
          });
        } catch {
          boardUnsub = null;
        }
      }
    }

    let writing = Promise.resolve();
    function submitScore(run) {
      if (!db || !uid) return Promise.resolve({ ok: false, error: "Scores can't be saved here." });
      if (!Board.plausibleRun(run)) return Promise.resolve({ ok: false, error: "Score rejected." });
      const job = writing.then(async () => {
        const ref = db.doc(`scores/${uid}`);
        let prev = boardEntries.find((e) => e.id === uid) || null;
        if (!prev) {
          try {
            const snap = await ref.get();
            if (snap.exists) prev = { ...snap.data(), id: uid };
          } catch {
            prev = null;
          }
        }
        const p = profile();
        const next = Board.applyRun(prev, run, { id: uid, name: p.name, avatar: p.avatar, skin: run.skin || p.skin, pass: p.pass });
        try {
          await ref.set(next);
          return { ok: true, entry: next };
        } catch (error) {
          return { ok: false, error: "This shared page is view-only for you, so your score stays on this device.", readOnly: true };
        }
      });
      writing = job.catch(() => {});
      return job;
    }

    // ---- match rooms -------------------------------------------------------
    function compactInfo(arena) {
      const info = Arena.roomInfo(arena);
      return {
        c: info.code,
        m: info.mode,
        pub: info.isPublic ? 1 : 0,
        s: info.status,
        h: info.hostId,
        as: info.autoStart,
        cs: info.canStart ? 1 : 0,
        du: info.duel ? 1 : 0,
        mx: info.max,
        ro: info.rounds ? [info.rounds.bestOf, info.rounds.round, info.rounds.last ? info.rounds.last.n : 0, info.rounds.last ? info.rounds.last.winner || "" : "", info.rounds.last ? info.rounds.last.reason : ""] : null,
        pl: info.players.map((p) => [p.id, p.slot, p.name, p.avatar, p.color, p.skin, p.weapon, p.ship, p.pass ? 1 : 0, p.ready ? 1 : 0, Number.isFinite(p.rating) ? p.rating : 0, Number.isFinite(p.wins) ? p.wins : -1]),
        r: info.results ? { ...info.results, players: info.results.players.map((x) => [x.id, x.name, x.score, x.kills, x.deaths, Number.isFinite(x.wins) ? x.wins : -1]) } : null
      };
    }

    function expandInfo(ci) {
      if (!ci || typeof ci !== "object") return null;
      const players = (Array.isArray(ci.pl) ? ci.pl : []).slice(0, Arena.MAX_PLAYERS).map((p) => ({
        id: String(p[0]),
        slot: Number(p[1]) || 0,
        name: Arena.cleanText(p[2], 16, "Pilot"),
        avatar: Arena.cleanText(p[3], 2, "").toUpperCase(),
        color: /^#[0-9a-f]{6}$/i.test(p[4]) ? p[4] : "#63d7ff",
        skin: Arena.cleanId(p[5], 24),
        weapon: Arena.cleanId(p[6], 24),
        ship: Arena.cleanId(p[7], 16),
        pass: Boolean(p[8]),
        ready: Boolean(p[9]),
        rating: Number(p[10]) > 0 ? Math.round(Number(p[10])) : undefined,
        wins: Number(p[11]) >= 0 ? Math.floor(Number(p[11])) : undefined,
        host: String(p[0]) === String(ci.h)
      }));
      let results = null;
      if (ci.r && typeof ci.r === "object") {
        results = {
          mode: ci.r.mode === "pvp" ? "pvp" : "coop",
          reason: String(ci.r.reason || "").slice(0, 20),
          win: Boolean(ci.r.win),
          wave: Number(ci.r.wave) || 1,
          teamScore: Number(ci.r.teamScore) || 0,
          time: Number(ci.r.time) || 0,
          winner: ci.r.winner ? String(ci.r.winner) : null,
          players: (Array.isArray(ci.r.players) ? ci.r.players : []).slice(0, Arena.MAX_PLAYERS).map((x, i) => {
            const pl = players.find((p) => p.id === String(x[0]));
            return { id: String(x[0]), name: Arena.cleanText(x[1], 16, "Pilot"), score: Number(x[2]) || 0, kills: Number(x[3]) || 0, deaths: Number(x[4]) || 0, wins: Number(x[5]) >= 0 ? Math.floor(Number(x[5])) : undefined, place: i + 1, color: pl ? pl.color : "#63d7ff", skin: pl ? pl.skin : "nova", avatar: pl ? pl.avatar : "" };
          }),
          draw: Boolean(ci.r.draw),
          rounds: ci.r.rounds && typeof ci.r.rounds === "object" ? { bestOf: Number(ci.r.rounds.bestOf) || 5, played: Number(ci.r.rounds.played) || 0, log: Array.isArray(ci.r.rounds.log) ? ci.r.rounds.log.slice(0, 9).map((x) => (x ? String(x) : null)) : [] } : null
        };
      }
      return {
        code: String(ci.c || "").slice(0, 8),
        mode: ci.m === "pvp" ? "pvp" : "coop",
        isPublic: Boolean(ci.pub),
        status: ["lobby", "countdown", "playing", "ended"].includes(ci.s) ? ci.s : "lobby",
        hostId: String(ci.h || ""),
        autoStart: Number(ci.as) || 0,
        duel: ci.du ? 1 : 0,
        rounds: Array.isArray(ci.ro) ? { bestOf: Number(ci.ro[0]) || 5, round: Number(ci.ro[1]) || 1, last: Number(ci.ro[2]) > 0 ? { n: Number(ci.ro[2]), winner: ci.ro[3] ? String(ci.ro[3]) : null, reason: String(ci.ro[4] || "") } : null } : null,
        max: Number(ci.mx) >= 1 && Number(ci.mx) <= Arena.MAX_PLAYERS ? Number(ci.mx) : Arena.MAX_PLAYERS,
        canStart: Boolean(ci.cs),
        results,
        players
      };
    }

    function myGuestPresence(extra) {
      const p = profile();
      return { r: "g", pid, prof: { name: p.name, avatar: p.avatar, skin: p.skin, weapon: p.weapon, ship: p.ship, pass: p.pass ? 1 : 0 }, ...extra };
    }

    async function leaveNamed(silent) {
      if (hosting) {
        clearInterval(hosting.timer);
        hosting = null;
        setLobby({ host: null });
      }
      setLobby({ inMatch: null });
      const n = named;
      named = null;
      hostPeer = null;
      lastInfoJson = "";
      if (n) {
        try {
          await n.leave();
        } catch {
          // already gone
        }
      }
      if (!silent) sink.room(null);
    }

    async function host(mode, isPublic, opts = {}) {
      await leaveNamed(true);
      const code = opts.code || Arena.makeCode();
      try {
        named = await room.join(`sd-${code.toLowerCase()}`);
      } catch {
        named = null;
        return { ok: false, error: "Couldn't open a room here." };
      }
      const arena = Arena.createRoom({ code, mode, isPublic, ...(opts.duel ? { duel: true, max: 2 } : {}) });
      const p = profile();
      Arena.addPlayer(arena, pid, p);
      hosting = { arena, tick: 0, last: performance.now(), pidByPeer: new Map(), lastPresence: 0, gone: new Map(), ratings: opts.ratings || null, onFull: opts.onFull || null };
      setLobby({ inMatch: 1 });
      named.onPeers((change) => {
        if (!hosting) return;
        for (const peer of change.left) {
          hosting.gone.delete(peer.peer);
          const gone = hosting.pidByPeer.get(peer.peer);
          if (gone) {
            hosting.pidByPeer.delete(peer.peer);
            Arena.removePlayer(hosting.arena, gone);
          }
        }
        for (const peer of [...change.joined, ...change.updated]) readEmote(peer);
      });
      hosting.timer = setInterval(hostTick, 1000 / 30);
      pushHostInfo(true);
      return { ok: true, room: Arena.roomInfo(arena), you: pid };
    }

    function hostTick() {
      if (!hosting || !named) return;
      const h = hosting;
      const now = performance.now();
      // A browser slows timers down in a background tab (about once a
      // second): catch the match up in small steps so it keeps real time for
      // the guests instead of crawling.
      let behind = Math.min(1, Math.max(0, (now - h.last) / 1000));
      const late = behind > 0.1;
      h.last = now;
      // Guests: join, inputs, ready flags, profile changes. Guests tick a
      // heartbeat every second, so one that has said nothing for 10 seconds in
      // a match (30 in the lobby) lost its connection or was put to sleep:
      // it leaves the game instead of standing frozen in it.
      const wall = Date.now();
      const quietLimit = h.arena.status === "playing" || h.arena.status === "countdown" ? 10000 : 30000;
      for (const peer of named.peers()) {
        if (peer.isMe) continue;
        const pr = peer.presence;
        if (!pr || pr.r !== "g" || typeof pr.pid !== "string") continue;
        const gid = Arena.cleanId(pr.pid, 16);
        if (!gid) continue;
        // Let go earlier: only back in if it has spoken since (it reconnected).
        if (h.gone.has(peer.peer)) {
          if (!(peer.updatedAt > h.gone.get(peer.peer))) continue;
          h.gone.delete(peer.peer);
        }
        if (typeof peer.updatedAt === "number" && wall - peer.updatedAt > quietLimit) {
          h.gone.set(peer.peer, peer.updatedAt);
          if (h.pidByPeer.has(peer.peer)) {
            h.pidByPeer.delete(peer.peer);
            Arena.removePlayer(h.arena, gid);
          }
          continue;
        }
        if (!h.pidByPeer.has(peer.peer)) {
          const res = Arena.addPlayer(h.arena, gid, pr.prof || {});
          if (res.ok) h.pidByPeer.set(peer.peer, gid);
          else continue;
        }
        const pin = pr.in && typeof pr.in === "object" ? pr.in : {};
        Arena.setInput(h.arena, gid, pin);
        Arena.setReady(h.arena, gid, Boolean(pr.rd));
        if (pr.prof) Arena.setProfile(h.arena, gid, pr.prof);
      }
      // A Quick Match duel starts by itself the moment the rival is in.
      if (h.arena.duel) {
        for (const pl of h.arena.players) if (h.ratings && h.ratings[pl.id] && pl.rating !== h.ratings[pl.id]) pl.rating = h.ratings[pl.id];
        if (!h.autoStarted && h.arena.status === "lobby" && h.arena.players.length === 2) {
          h.autoStarted = true;
          for (const pl of h.arena.players) pl.ready = true;
          Arena.start(h.arena);
          if (h.onFull) h.onFull(h.arena);
        }
      }
      do {
        const step = Math.min(0.1, behind);
        Arena.tick(h.arena, step);
        behind -= step;
      } while (behind > 1e-6);
      h.tick += 1;
      const a = h.arena;
      const active = a.status === "playing" || a.status === "countdown" || a.status === "ended";
      // Local events straight to this page.
      const info = Arena.roomInfo(a);
      const infoJson = JSON.stringify(info);
      if (infoJson !== lastInfoJson) {
        lastInfoJson = infoJson;
        sink.room(info);
      }
      if (h.tick % 2 === 0 || late) {
        const ci = compactInfo(a);
        const ciSize = JSON.stringify(ci).length;
        const snap = active ? Arena.encodeSnapshot(a, Math.max(1200, 3900 - ciSize - 120)) : null;
        if (snap) sink.state(snap);
        named.presence({ r: "h", pid, info: ci, snap, emo: [emoteCount, h.lastEmote || 0] }).catch(() => {});
        if (h.tick % 30 === 0) pushHostInfo(false);
      }
    }

    function pushHostInfo(force) {
      if (!hosting) return;
      const a = hosting.arena;
      if (!a.isPublic) return;
      const host = { code: a.code, m: a.mode, n: a.players.length, st: a.status, w: a.wave };
      const json = JSON.stringify(host);
      if (!force && json === hosting.lastHostJson) return;
      hosting.lastHostJson = json;
      setLobby({ host });
    }

    async function join(code) {
      const clean = String(code || "").trim().toUpperCase().replace(/[^A-Z0-9]/g, "").slice(0, 8);
      if (!clean) return { ok: false, error: "Enter a room code." };
      await leaveNamed(true);
      try {
        named = await room.join(`sd-${clean.toLowerCase()}`);
      } catch {
        named = null;
        return { ok: false, error: "Couldn't reach that room." };
      }
      await named.presence(myGuestPresence({ in: { dx: 0, dy: 0, f: 0 }, rd: 0, emo: [emoteCount, 0] })).catch(() => {});
      setLobby({ inMatch: 1 });
      const n = named;
      const found = await new Promise((resolve) => {
        let done = false;
        const finish = (v) => {
          if (done) return;
          done = true;
          clearTimeout(timer);
          resolve(v);
        };
        const check = () => {
          const h = n.peers().find((peer) => !peer.isMe && peer.presence && peer.presence.r === "h");
          if (!h) return;
          const info = expandInfo(h.presence.info);
          if (info && info.players.some((p) => p.id === pid)) finish({ peer: h, info });
          else if (info && info.players.length >= Arena.MAX_PLAYERS) finish({ full: true });
        };
        const un = n.onPeers(check);
        const timer = setTimeout(() => {
          un();
          finish(null);
        }, 7000);
        check();
      });
      if (named !== n) return { ok: false, error: "Left." };
      if (!found || found.full) {
        await leaveNamed(true);
        return { ok: false, error: found && found.full ? "That room is full." : "No game with that code right now." };
      }
      hostPeer = found.peer.peer;
      startHeartbeat(n);
      n.onPeers((change) => {
        if (named !== n) return;
        if (change.left.some((peer) => peer.peer === hostPeer)) {
          leaveNamed(true);
          sink.dropped("The host left the game.");
          return;
        }
        const h = change.peers.find((peer) => peer.peer === hostPeer);
        if (h && change.updated.includes(h)) readHost(h);
        for (const peer of [...change.joined, ...change.updated]) readEmote(peer);
      });
      readHost(found.peer);
      return { ok: true, room: found.info, you: pid };
    }

    // A guest's presence only changes when its controls change, so it also
    // ticks a small counter every second: the host can tell "standing still"
    // from "gone".
    function startHeartbeat(n) {
      clearInterval(heartbeat);
      let hb = 0;
      heartbeat = setInterval(() => {
        if (named !== n || hosting) {
          clearInterval(heartbeat);
          heartbeat = null;
          return;
        }
        hb = (hb + 1) % 1000;
        n.presence({ hb }).catch(() => {});
      }, 1000);
    }

    function readHost(peer) {
      const pr = peer.presence || {};
      const info = expandInfo(pr.info);
      if (info && !info.players.some((p) => p.id === pid)) {
        // The host let us go (we were away too long): say so, don't keep
        // showing a match we are no longer in.
        leaveNamed(true);
        sink.dropped("You were away too long, so you left the match.");
        return;
      }
      if (info) {
        const json = JSON.stringify(info);
        if (json !== lastInfoJson) {
          lastInfoJson = json;
          sink.room(info);
        }
      }
      if (pr.snap && typeof pr.snap === "object") {
        if (pr.snap !== readHost.lastSnap) {
          readHost.lastSnap = pr.snap;
          sink.state(pr.snap);
        }
      }
    }

    function readEmote(peer) {
      const pr = peer.presence || {};
      const key = pr.pid || peer.peer;
      if (!Array.isArray(pr.emo)) {
        // a pilot who hasn't sent anything yet: their first emote (count 1) must play
        if (pr.r && !emoteSeen.has(key)) emoteSeen.set(key, 0);
        return;
      }
      const [count, k] = pr.emo;
      const seen = emoteSeen.get(key);
      emoteSeen.set(key, count);
      if (seen === undefined || seen === count || !(k >= 0 && k < (Arena.EMOTE_COUNT || 32))) return;
      sink.emote({ id: String(pr.pid || ""), k });
    }

    async function quick(mode) {
      const want = mode === "pvp" ? "pvp" : "coop";
      const open = lobbyPeers()
        .filter((peer) => !peer.isMe && peer.presence.host && peer.presence.host.m === want && peer.presence.host.n < Arena.MAX_PLAYERS && ["lobby", "ended", "playing"].includes(peer.presence.host.st) && (peer.presence.host.st !== "playing" || want === "coop"))
        .sort((a, b) => (b.presence.host.st === "lobby") - (a.presence.host.st === "lobby") || b.presence.host.n - a.presence.host.n);
      for (const peer of open.slice(0, 2)) {
        const res = await join(peer.presence.host.code);
        if (res.ok) return res;
      }
      return host(want, true);
    }

    let heartbeat = null;

    function guestPatch(patch) {
      if (named && !hosting) named.presence(patch).catch(() => {});
    }

    // ---- Quick Match over the shared room ---------------------------------
    // A searching pilot puts q = { r: rating, t: when they started, w: the
    // rating gap they accept (it grows while they wait) } in their lobby
    // presence. Every searcher runs the same pairing over the same list, so
    // both sides of a pair agree without messaging: in order of who searched
    // first, each takes the closest rating within reach. Then each marks whom
    // it picked (q.p), the pilot with the smaller id hosts, and both use a room
    // code made from the pair. If the other side doesn't show up in a few
    // seconds, both go back to searching.
    let seeking = null;
    const CODE_CHARS = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";
    function pairCode(a, b) {
      const key = [a, b].sort().join("|");
      let h = 2166136261;
      for (let i = 0; i < key.length; i += 1) h = Math.imul(h ^ key.charCodeAt(i), 16777619) >>> 0;
      let code = "";
      for (let i = 0; i < 5; i += 1) {
        code += CODE_CHARS[h % CODE_CHARS.length];
        h = (Math.floor(h / CODE_CHARS.length) ^ Math.imul(h, 2654435761)) >>> 0;
      }
      return code;
    }

    function seekWindow() {
      const sec = Math.floor((Date.now() - seeking.since) / 1000);
      return sec >= 6 ? 9999 : 150 * (1 + sec);
    }

    function publishSeek() {
      if (!seeking) return;
      const q = { r: seeking.rating, t: seeking.since, w: seekWindow() };
      if (seeking.claim) q.p = seeking.claim;
      const json = JSON.stringify(q);
      if (json === seeking.lastQ) return;
      seeking.lastQ = json;
      setLobby({ q });
    }

    function startSeeking(rating) {
      if (seeking) {
        seeking.rating = rating;
        publishSeek();
        return;
      }
      seeking = { rating, since: Date.now(), claim: null, claimAt: 0, busy: false, lastQ: "" };
      publishSeek();
      seeking.timer = setInterval(seekTick, 250);
      seekTick();
    }

    function stopSeeking(leave) {
      if (!seeking) return;
      const s = seeking;
      clearInterval(s.timer);
      seeking = null;
      setLobby({ q: null });
      // cancelled while opening a duel: leave it, so no one is pulled in
      if (leave && s.busy) leaveNamed(false);
    }

    function searchers() {
      const list = [{ pid, r: seeking.rating, t: seeking.since, w: seekWindow(), p: seeking.claim, me: true }];
      for (const peer of lobbyPeers()) {
        if (peer.isMe) continue;
        const pr = peer.presence;
        const q = pr.q;
        if (!q || typeof q !== "object" || typeof pr.pid !== "string" || pr.pid === pid) continue;
        // in a game already, unless it is opening ours
        if (pr.inMatch && q.p !== pid) continue;
        list.push({ pid: pr.pid, r: Number(q.r) || 1000, t: Number(q.t) || 0, w: Number(q.w) || 150, p: typeof q.p === "string" ? q.p : null, name: Arena.cleanText(pr.name, 16, "Pilot"), av: Arena.cleanText(pr.av, 2, ""), sk: Arena.cleanId(pr.sk, 24) });
      }
      return list;
    }

    function choosePartner(list) {
      // Someone already picked me: take it (the one I picked, if several did).
      const claimers = list.filter((x) => !x.me && x.p === pid).sort((a, b) => a.t - b.t);
      if (claimers.length) return claimers.find((x) => x.pid === seeking.claim) || claimers[0];
      const free = list.filter((x) => !x.p || x.me).sort((a, b) => a.t - b.t || (a.pid < b.pid ? -1 : 1));
      const used = new Set();
      for (const a of free) {
        if (used.has(a.pid)) continue;
        let best = null;
        for (const b of free) {
          if (b.pid === a.pid || used.has(b.pid)) continue;
          const gap = Math.abs(a.r - b.r);
          if (gap > Math.max(a.w, b.w)) continue;
          if (!best || gap < best.gap || (gap === best.gap && b.t < best.b.t)) best = { b, gap };
        }
        if (!best) continue;
        used.add(a.pid);
        used.add(best.b.pid);
        if (a.me) return best.b;
        if (best.b.me) return a;
      }
      return null;
    }

    async function seekTick() {
      if (!seeking || seeking.busy) return;
      const list = searchers();
      sink.queue({ searching: list.length, online: Math.max(1, lobbyPeers().length) });
      const partner = choosePartner(list);
      if (!partner) {
        if (seeking.claim) {
          seeking.claim = null;
          publishSeek();
        }
        publishSeek();
        return;
      }
      if (seeking.claim !== partner.pid) {
        seeking.claim = partner.pid;
        seeking.claimAt = Date.now();
        publishSeek();
      }
      // Go when it is mutual, or when they haven't picked anyone else.
      const mutual = partner.p === pid;
      if (!mutual && Date.now() - seeking.claimAt < 900) return;
      if (partner.p && partner.p !== pid) return;
      seeking.busy = true;
      const s = seeking;
      const code = pairCode(pid, partner.pid);
      const rival = { name: partner.name || "Pilot", avatar: partner.av || "", skin: partner.sk || "nova", rating: partner.r };
      let res;
      if (pid < partner.pid) {
        res = await new Promise((resolve) => {
          let done = false;
          const finish = (v) => {
            if (done) return;
            done = true;
            clearTimeout(wait);
            resolve(v);
          };
          const wait = setTimeout(() => finish({ ok: false }), 7000);
          host("pvp", false, { code, duel: true, ratings: { [pid]: s.rating }, onFull: (arena) => {
            const guest = arena.players.find((x) => x.id !== pid);
            if (guest && hosting) hosting.ratings[guest.id] = partner.r;
            finish({ ok: true });
          } }).then((r) => {
            if (!r.ok) finish(r);
          });
        });
      } else {
        res = await join(code);
      }
      if (seeking !== s) return; // cancelled meanwhile (and left)
      if (res.ok) {
        stopSeeking(false);
        sink.matched({ rival, waited: Date.now() - s.since, you: pid });
        return;
      }
      // They didn't make it: back to searching (keep our place in the line).
      await leaveNamed(false);
      if (seeking !== s) return;
      s.busy = false;
      s.claim = null;
      s.lastQ = "";
      publishSeek();
    }

    const api = {
      call(t, d) {
        switch (t) {
          case "quick":
            return quick(d.mode);
          case "create":
            return host(d.mode === "pvp" ? "pvp" : "coop", Boolean(d.isPublic));
          case "queue":
            if (named && hosting && (hosting.arena.status === "playing" || hosting.arena.status === "countdown")) return Promise.resolve({ ok: false, error: "You're already in a match." });
            if (named && !seeking) leaveNamed(false);
            startSeeking(Math.round(Number(d.rating)) || 1000);
            return Promise.resolve({ ok: true, searching: true, searchingNow: searchers().length, online: Math.max(1, lobbyPeers().length) });
          case "unqueue":
            stopSeeking(true);
            return Promise.resolve({ ok: true });
          case "join":
            return join(d.code);
          case "start":
            if (!hosting) return Promise.resolve({ ok: false, error: "Only the host can start." });
            return Promise.resolve(Arena.start(hosting.arena) ? { ok: true } : { ok: false, error: hosting.arena.mode === "pvp" ? "PvP needs two pilots." : "Can't start right now." });
          case "score":
            return submitScore(d);
          case "ping":
            return Promise.resolve({ t: d.t });
          default:
            api.notify(t, d);
            return Promise.resolve({ ok: true });
        }
      },
      notify(t, d) {
        switch (t) {
          case "unqueue":
            stopSeeking(true);
            return;
          case "watch":
            watching = d;
            if (d.board) watchBoard(true);
            publishOnline();
            if (d.board && boardEntries.length) emitBoard();
            return;
          case "profile":
            setLobby(lobbyProfile());
            if (hosting) Arena.setProfile(hosting.arena, pid, profile());
            else guestPatch(myGuestPresence({}));
            return;
          case "leave":
            leaveNamed(false);
            return;
          case "ready":
            if (hosting) Arena.setReady(hosting.arena, pid, d.ready);
            else guestPatch({ rd: d.ready ? 1 : 0 });
            return;
          case "mode":
            if (hosting) Arena.setMode(hosting.arena, d.mode);
            return;
          case "input":
            if (hosting) Arena.setInput(hosting.arena, pid, d);
            else guestPatch({ in: { dx: d.dx, dy: d.dy, f: d.f, o: d.o ? 1 : 0 } });
            return;
          case "emote": {
            const k = Math.floor(Number(d.k));
            if (!(k >= 0 && k < (Arena.EMOTE_COUNT || 32))) return;
            emoteCount += 1;
            if (hosting) hosting.lastEmote = k;
            else guestPatch({ emo: [emoteCount, k] });
            sink.emote({ id: pid, k });
            return;
          }
          case "live":
            liveOn = true;
            setLobby({ live: { s: Math.floor(Number(d.score) || 0), w: Math.floor(Number(d.wave) || 1), sec: Arena.cleanText(d.sector, 24, "") }, sk: Arena.cleanId(d.skin, 24) || lobbyPresence.sk });
            return;
          case "live:end":
            if (liveOn) setLobby({ live: null });
            liveOn = false;
            return;
          default:
        }
      },
      stalled() {
        // No word from the host for a while (their phone slept or lost its
        // connection without leaving): leave and tell the player.
        if (hosting || !named) return;
        leaveNamed(true);
        sink.dropped("Lost touch with the host.");
      },
      close() {
        leaveNamed(true);
      }
    };
    setStatus("room", room.connected(), room.connected() ? "Online here" : "Connecting...");
    if (db) watchBoard(true);
    return api;
  }

  root.StarDefenderOnline = { createClient };
})(typeof window !== "undefined" ? window : globalThis);
