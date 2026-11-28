// Where the game finds its online server (multiplayer, live scoreboard).
//
// Leave it empty when the game is opened from the server itself
// (node server.js, then http://your-server/). For the Android app or any
// other copy of the game, put your deployed server address here, for example:
//   window.STAR_DEFENDER_SERVER = "https://star-defender.onrender.com";
window.STAR_DEFENDER_SERVER = "https://rocket-guardian-server.onrender.com";

// Secure mode: the public half of the server's signing key, printed by
// node tools/make-keys.js (the private half goes only into the server's
// ENTITLEMENT_PRIVATE_KEY setting, never here). With it set, the Star Pass and
// owner-only items unlock only with an entitlement signed by your server; the
// old on-phone Star Pass check is switched off. This key is public: it can
// only check signatures, not make them.
window.STAR_DEFENDER_PUBLIC_KEY = "TnxWksgh724oa6amHUfBtoI3fyJ5l49QMvlnCfiQ91A";

// VOICE CHAT (online 1v1). Phones connect straight to each other through Google's
// free STUN servers. Some mobile networks block that; for those, add a TURN relay
// (for example from metered.ca or Twilio), like this:
// window.STAR_DEFENDER_ICE = [{ urls: "turn:your.turn.server:3478", username: "user", credential: "pass" }];
window.STAR_DEFENDER_ICE = window.STAR_DEFENDER_ICE || [];
