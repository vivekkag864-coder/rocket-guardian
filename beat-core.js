// Star Defender Beat Battle rules, shared by the game (solo runs) and the
// online simulation (arena-core.js, which the game server runs).
// Pure logic: no audio, no DOM, no network.
//
//  - Timing windows: how close to a beat a tap must be for PERFECT / GREAT.
//  - Beat Charge: what fills the meter, with a per-second cap so nothing can
//    be farmed, and rhythm bonuses that count once per beat and only while
//    the pilot is actually fighting.
//  - Overdrive: needs a full meter, lasts a few seconds, then cools down; it
//    can't be started again while running or cooling, and the meter is spent.
//  - Song sections (the hand-made beat map): intro, groove, build, drop and
//    break, counted in bars. Drops are where the music and the arena explode.
//  - The online song: picked from the room code so every pilot in a match
//    hears the same track on the same timeline.
(function (root, factory) {
  const api = factory();
  if (typeof module === "object" && module.exports) module.exports = api;
  root.StarBeat = api;
})(typeof globalThis !== "undefined" ? globalThis : this, function () {
  "use strict";

  // Seconds either side of a beat. Generous on purpose: phones add touch and
  // audio delay (the game also subtracts the audio output delay it can see,
  // and Settings has a timing offset for Bluetooth headphones).
  const WINDOWS = { perfect: 0.075, great: 0.15 };

  // Solo play.
  const CHARGE = {
    max: 100,
    perSecond: 12, // most the meter can gain in any one second, from anything
    kill: { drone: 4, hunter: 4, charger: 4, shielder: 5, asteroid: 1, treasure: 8, elite: 14, boss: 25 },
    bossDamage: 35, // a boss's or mini-boss's whole hull is worth this much
    perfect: 2.5,
    great: 1.2,
    streakStep: 0.1, // +10% rhythm bonus per beat in the streak...
    streakMax: 10, //   ...up to double
    engagedFor: 3 // rhythm bonuses only count within 3 s of hitting an enemy
  };
  const OVERDRIVE = { time: 8, cooldown: 15, damage: 1.3, rate: 1.25, guard: 0.6, guardRadius: 90 };

  // Online (the authoritative simulation uses these; clients only show them).
  const ONLINE = {
    time: 7,
    cooldown: 14,
    perSecond: 14,
    kill: { drone: 6, hunter: 8, charger: 8, treasure: 12, boss: 30 },
    rivalHit: 0.35, // per point of damage dealt to the rival in PvP
    enemyHit: 0.25, // per bullet that hits an enemy
    damage: 1.3,
    rate: 1.25,
    guard: 0.6
  };

  // The beat maps: [section, bars], played in a loop.
  const SECTIONS = {
    standard: [["intro", 4], ["groove", 8], ["build", 4], ["drop", 8], ["break", 4]],
    boss: [["groove", 4], ["build", 4], ["drop", 8]],
    classic: [["groove", 12], ["build", 4], ["drop", 8]]
  };

  const ONLINE_SONGS = ["disco", "edm", "phonk", "party", "dhol"];

  function clamp(v, a, b) {
    return Math.max(a, Math.min(b, v));
  }

  // Signed distance (s) from `now` to the nearest beat, given the last beat
  // that has been heard and the beat length. Negative = early for the next beat.
  function nearestOffset(now, lastBeat, beatLen) {
    if (!(beatLen > 0) || !Number.isFinite(lastBeat)) return Infinity;
    let off = (now - lastBeat) % beatLen;
    if (off < 0) off += beatLen;
    return off > beatLen / 2 ? off - beatLen : off;
  }

  // Which beat (counting from the last heard one) a tap at `now` belongs to.
  function beatIndexAt(now, lastBeat, lastIndex, beatLen) {
    if (!(beatLen > 0)) return lastIndex;
    return lastIndex + Math.round((now - lastBeat) / beatLen);
  }

  function judge(offset, windows = WINDOWS) {
    const a = Math.abs(offset);
    if (a <= windows.perfect) return "PERFECT";
    if (a <= windows.great) return "GREAT";
    return "MISS";
  }

  function newState() {
    return { value: 0, bucket: CHARGE.perSecond, at: 0, od: 0, cd: 0, streak: 0, lastBeat: -1, engagedAt: -99, total: 0 };
  }

  // Adds charge through the per-second cap. Returns what was really added.
  function addCharge(s, amount, now, perSecond = CHARGE.perSecond, max = CHARGE.max) {
    if (!s || !(amount > 0) || s.od > 0) return 0;
    const dt = Math.max(0, now - (s.at || 0));
    s.bucket = Math.min(perSecond, (s.bucket ?? perSecond) + dt * perSecond);
    s.at = now;
    const gain = Math.min(amount, s.bucket, max - s.value);
    if (gain <= 0) return 0;
    s.bucket -= gain;
    s.value = Math.min(max, s.value + gain);
    s.total += gain;
    return gain;
  }

  // A tap judged against the beat. Counts once per beat: more taps on the
  // same beat are ignored (no mashing). MISS breaks the streak. The bonus only
  // fills the meter while the pilot is fighting (hit an enemy recently).
  function rhythm(s, grade, beat, now) {
    if (!s || beat === s.lastBeat) return { counted: false, gain: 0, streak: s ? s.streak : 0 };
    s.lastBeat = beat;
    if (grade === "MISS") {
      const had = s.streak;
      s.streak = 0;
      return { counted: true, gain: 0, streak: 0, broke: had };
    }
    s.streak = Math.min(99, s.streak + 1);
    const engaged = now - s.engagedAt <= CHARGE.engagedFor;
    const base = grade === "PERFECT" ? CHARGE.perfect : CHARGE.great;
    const mul = 1 + Math.min(CHARGE.streakMax, s.streak - 1) * CHARGE.streakStep;
    const gain = engaged ? addCharge(s, base * mul, now) : 0;
    return { counted: true, gain, streak: s.streak };
  }

  function canOverdrive(s) {
    return Boolean(s) && s.value >= CHARGE.max - 1e-6 && !(s.od > 0) && !(s.cd > 0);
  }

  function startOverdrive(s, cfg = OVERDRIVE) {
    if (!canOverdrive(s)) return false;
    s.od = cfg.time;
    s.value = 0;
    return true;
  }

  // Returns "ended" on the frame the Overdrive runs out (cooldown starts).
  function tickOverdrive(s, dt, cfg = OVERDRIVE) {
    if (!s) return "";
    if (s.od > 0) {
      s.od = Math.max(0, s.od - dt);
      if (s.od === 0) {
        s.cd = cfg.cooldown;
        return "ended";
      }
      return "";
    }
    if (s.cd > 0) s.cd = Math.max(0, s.cd - dt);
    return "";
  }

  function cycleBars(list) {
    return list.reduce((a, [, bars]) => a + bars, 0);
  }

  // The section a bar (counted from the song's start) falls in.
  function sectionAt(list, bar) {
    const total = cycleBars(list);
    let b = ((Math.floor(bar) % total) + total) % total;
    for (let i = 0; i < list.length; i += 1) {
      if (b < list[i][1]) return { index: i, name: list[i][0], bar: b, bars: list[i][1] };
      b -= list[i][1];
    }
    return { index: 0, name: list[0][0], bar: 0, bars: list[0][1] };
  }

  // The first bar of the next drop at or after `bar` (for Overdrive's forced drop).
  function nextDropBar(list, bar) {
    for (let k = 0; k < cycleBars(list) * 2; k += 1) {
      const s = sectionAt(list, bar + k);
      if (s.name === "drop" && s.bar === 0) return bar + k;
    }
    return bar;
  }

  function onlineSong(code, round = 0) {
    let h = 7;
    for (const ch of String(code || "")) h = (h * 31 + ch.charCodeAt(0)) >>> 0;
    return ONLINE_SONGS[(h + (round >>> 0)) % ONLINE_SONGS.length];
  }


  // ---------------------------------------------------------------------------
  // Beat tracking for the player's own songs (run once when a song is added).
  //  1. Onset envelope: how much the loudness jumps, ~86 times a second, with
  //     the bass band counted extra (kicks).
  //  2. Tempo: autocorrelation of the envelope between 60 and 200 BPM, with a
  //     gentle preference for 90-150 BPM so it doesn't pick half or double.
  //  3. Beats: dynamic programming (Ellis 2007): the best chain of onsets that
  //     stays close to the tempo, so the beats follow the song even when it
  //     drifts a little.
  //  4. Downbeat: the beat of the four with the strongest bass.
  //  5. Beat map: the loudness of each bar; the loudest stretches are drops,
  //     the 2 bars before a drop are the build, the quietest are breaks.
  // Input: mono samples (any rate, ~11 kHz is plenty). Pure maths, no audio API.
  // ---------------------------------------------------------------------------
  function onsetEnvelope(x, sr) {
    const hop = Math.max(32, Math.round(sr / 86));
    const fps = sr / hop;
    const n = Math.floor(x.length / hop);
    const energy = new Float32Array(n);
    const lowE = new Float32Array(n);
    const a = Math.exp((-2 * Math.PI * 150) / sr);
    let yl = 0;
    for (let f = 0; f < n; f += 1) {
      let e = 0;
      let el = 0;
      const o = f * hop;
      for (let i = 0; i < hop; i += 1) {
        const v = x[o + i];
        yl = (1 - a) * v + a * yl;
        e += v * v;
        el += yl * yl;
      }
      energy[f] = e;
      lowE[f] = el;
    }
    const env = new Float32Array(n);
    const low = new Float32Array(n);
    let pe = Math.log(1e-9 + energy[0]);
    let pl = Math.log(1e-9 + lowE[0]);
    for (let f = 1; f < n; f += 1) {
      const le = Math.log(1e-9 + energy[f]);
      const ll = Math.log(1e-9 + lowE[f]);
      low[f] = Math.max(0, ll - pl);
      env[f] = Math.max(0, le - pe) + 1.5 * low[f];
      pe = le;
      pl = ll;
    }
    // take away the slow average (about half a second), keep the jumps, normalise
    const w = Math.max(2, Math.round(fps * 0.5));
    const out = new Float32Array(n);
    let sum = 0;
    for (let f = 0; f < n; f += 1) {
      sum += env[f];
      if (f >= w) sum -= env[f - w];
      const mean = sum / Math.min(f + 1, w);
      out[f] = Math.max(0, env[f] - mean);
    }
    let m = 0;
    let q = 0;
    for (let f = 0; f < n; f += 1) {
      m += out[f];
      q += out[f] * out[f];
    }
    m /= Math.max(1, n);
    const sd = Math.sqrt(Math.max(1e-12, q / Math.max(1, n) - m * m));
    for (let f = 0; f < n; f += 1) out[f] /= sd;
    return { env: out, low, energy, fps, hop };
  }

  // autocorrelation at a fractional lag
  function acAt(env, l) {
    const li = Math.floor(l);
    const fr = l - li;
    const n = env.length - li - 1;
    if (n <= 0) return 0;
    let s = 0;
    for (let t = 0; t < n; t += 1) s += env[t] * (env[t + li] * (1 - fr) + env[t + li + 1] * fr);
    return s / n;
  }

  // Tempo: every candidate is scored by the autocorrelation at its beat and
  // at twice, four times, half and a quarter of it (bars and subdivisions),
  // so a syncopated kick doesn't pull it to 2/3 or 4/5 of the real tempo.
  function estimateTempo(env, fps, minBpm = 60, maxBpm = 200) {
    let best = 120;
    let bestV = -Infinity;
    let sum = 0;
    let count = 0;
    const score = (bpm) => {
      const l = (fps * 60) / bpm;
      return acAt(env, l) + 0.5 * acAt(env, 2 * l) + 0.25 * acAt(env, 4 * l) + 0.5 * acAt(env, l / 2) + 0.25 * acAt(env, l / 4);
    };
    for (let bpm = minBpm; bpm <= maxBpm; bpm += 0.5) {
      const v = score(bpm);
      sum += v;
      count += 1;
      const w = Math.exp(-0.5 * Math.pow(Math.log2(bpm / 120) / 0.9, 2));
      if (v * w > bestV) {
        bestV = v * w;
        best = bpm;
      }
    }
    // fine search around the winner on the beat lag itself
    let fine = best;
    let fineV = -Infinity;
    for (let bpm = best - 0.6; bpm <= best + 0.6; bpm += 0.05) {
      const v = acAt(env, (fps * 60) / bpm);
      if (v > fineV) {
        fineV = v;
        fine = bpm;
      }
    }
    const mean = sum / Math.max(1, count);
    return { period: (fps * 60) / fine, bpm: fine, conf: mean > 0 ? score(best) / mean : 0 };
  }

  function trackBeats(env, period, tightness = 300) {
    const n = env.length;
    const score = new Float32Array(n);
    const back = new Int32Array(n).fill(-1);
    const lo = Math.max(1, Math.round(period * 0.5));
    const hi = Math.max(lo + 1, Math.round(period * 2));
    for (let t = 0; t < n; t += 1) {
      let best = -Infinity;
      let bi = -1;
      for (let tau = Math.max(0, t - hi); tau <= t - lo; tau += 1) {
        const r = Math.log((t - tau) / period);
        const v = score[tau] - tightness * r * r;
        if (v > best) {
          best = v;
          bi = tau;
        }
      }
      score[t] = env[t] + (bi >= 0 && best > 0 ? best : 0);
      back[t] = bi >= 0 && best > 0 ? bi : -1;
    }
    // the last beat: the best score in the final beat period
    let end = n - 1;
    let ev = -Infinity;
    for (let t = Math.max(0, n - Math.round(period)); t < n; t += 1) {
      if (score[t] > ev) {
        ev = score[t];
        end = t;
      }
    }
    const frames = [];
    for (let t = end; t >= 0; t = back[t]) {
      frames.push(t);
      if (back[t] < 0) break;
    }
    frames.reverse();
    return frames;
  }

  function percentile(sorted, p) {
    if (!sorted.length) return 0;
    return sorted[Math.min(sorted.length - 1, Math.max(0, Math.round(p * (sorted.length - 1))))];
  }

  // "i" intro, "g" groove, "b" build, "d" drop, "k" break: one letter per bar
  function barMap(rms) {
    const n = rms.length;
    const sorted = Array.from(rms).sort((a, b) => a - b);
    const med = percentile(sorted, 0.5);
    const hi = percentile(sorted, 0.75);
    const lo = percentile(sorted, 0.3);
    const m = new Array(n).fill("g");
    for (let i = 0; i < n; i += 1) {
      if (rms[i] >= hi && rms[i] >= med * 1.12) m[i] = "d";
      else if (rms[i] <= lo && rms[i] < med * 0.85) m[i] = "k";
    }
    // a drop is at least 2 bars; a lone loud bar is just groove
    for (let i = 0; i < n; i += 1) if (m[i] === "d" && m[i - 1] !== "d" && m[i + 1] !== "d") m[i] = "g";
    // the 2 bars before a drop build up to it
    for (let i = 1; i < n; i += 1) {
      if (m[i] === "d" && m[i - 1] !== "d") for (let k = i - 1; k >= Math.max(0, i - 2) && m[k] !== "d"; k -= 1) m[k] = "b";
    }
    // quiet bars at the very start are the intro
    for (let i = 0; i < n && m[i] === "k"; i += 1) m[i] = "i";
    return m.join("");
  }

  const BAR_NAMES = { i: "intro", g: "groove", b: "build", d: "drop", k: "break" };

  // the section a bar is in, from a bar map string (bars before the first are intro)
  function barSection(map, bar) {
    if (!map || bar < 0 || bar >= map.length) return { index: 0, name: bar < 0 ? "intro" : "groove", bar: 0, bars: 1 };
    const c = map[bar];
    let start = bar;
    while (start > 0 && map[start - 1] === c) start -= 1;
    let end = bar;
    while (end + 1 < map.length && map[end + 1] === c) end += 1;
    return { index: start, name: BAR_NAMES[c] || "groove", bar: bar - start, bars: end - start + 1 };
  }

  let FLUX_TILT = 0.6;
  let FUSE = 0.7;
  function setFluxTilt(v, fuse) {
    FLUX_TILT = v;
    if (fuse !== undefined) FUSE = fuse;
  }

  // Spectral flux: how much every frequency band gets louder from one moment
  // to the next (a 512-point FFT every ~12 ms). Much steadier than plain
  // loudness on songs without hard drums. Runs in steps (`step(frames)`) so a
  // phone can analyse a whole song without freezing the screen.
  function fluxTracker(x, sr, N = 512, tilt = FLUX_TILT) {
    const hop = Math.max(32, Math.round(sr / 86));
    const n = Math.max(0, Math.floor((x.length - N) / hop));
    const win = new Float32Array(N);
    for (let i = 0; i < N; i += 1) win[i] = 0.5 - 0.5 * Math.cos((2 * Math.PI * i) / N);
    const bits = Math.round(Math.log2(N));
    const rev = new Uint32Array(N);
    for (let i = 0; i < N; i += 1) {
      let r = 0;
      for (let k = 0; k < bits; k += 1) r |= ((i >> k) & 1) << (bits - 1 - k);
      rev[i] = r;
    }
    const cos = new Float32Array(N / 2);
    const sin = new Float32Array(N / 2);
    for (let i = 0; i < N / 2; i += 1) {
      cos[i] = Math.cos((2 * Math.PI * i) / N);
      sin[i] = -Math.sin((2 * Math.PI * i) / N);
    }
    const re = new Float32Array(N);
    const im = new Float32Array(N);
    const prev = new Float32Array(N / 2);
    const out = new Float32Array(n);
    // band weights: higher bands count less (tilt 0 = flat, 1 = equal per octave),
    // so the beat follows kick and bass rather than bright hi-hats
    const wt = new Float32Array(N / 2);
    for (let k = 1; k < N / 2; k += 1) wt[k] = Math.pow(k, -tilt);
    let f = 0;
    return {
      hop,
      fps: sr / hop,
      frames: n,
      offset: N / 2 / sr,
      env: out,
      done: () => f >= n,
      progress: () => (n ? f / n : 1),
      step(count) {
        const end = Math.min(n, f + count);
        for (; f < end; f += 1) {
          const o = f * hop;
          for (let i = 0; i < N; i += 1) {
            re[rev[i]] = x[o + i] * win[i];
            im[rev[i]] = 0;
          }
          for (let size = 2; size <= N; size <<= 1) {
            const half = size >> 1;
            const st = N / size;
            for (let i = 0; i < N; i += size) {
              for (let j = 0; j < half; j += 1) {
                const k = j * st;
                const a = i + j;
                const c = a + half;
                const tr = re[c] * cos[k] - im[c] * sin[k];
                const ti = re[c] * sin[k] + im[c] * cos[k];
                re[c] = re[a] - tr;
                im[c] = im[a] - ti;
                re[a] += tr;
                im[a] += ti;
              }
            }
          }
          let sum = 0;
          for (let k = 1; k < N / 2; k += 1) {
            const m = Math.log(1 + 100 * Math.sqrt(re[k] * re[k] + im[k] * im[k]));
            const d = m - prev[k];
            if (d > 0) sum += d * wt[k];
            prev[k] = m;
          }
          out[f] = sum;
        }
      }
    };
  }

  // remove the slow average (about half a second), keep the jumps, unit spread
  function normaliseEnvelope(raw, fps) {
    const n = raw.length;
    const w = Math.max(2, Math.round(fps * 0.5));
    const out = new Float32Array(n);
    let sum = 0;
    for (let f = 0; f < n; f += 1) {
      sum += raw[f];
      if (f >= w) sum -= raw[f - w];
      out[f] = Math.max(0, raw[f] - sum / Math.min(f + 1, w));
    }
    let m = 0;
    let q = 0;
    for (let f = 0; f < n; f += 1) {
      m += out[f];
      q += out[f] * out[f];
    }
    m /= Math.max(1, n);
    const sd = Math.sqrt(Math.max(1e-12, q / Math.max(1, n) - m * m));
    for (let f = 0; f < n; f += 1) out[f] /= sd;
    return out;
  }

  // everything after the flux: tempo, beats, downbeat, beat map, loudness per beat
  function finishAnalysis(x, sr, flux) {
    const duration = x.length / sr;
    const oe = onsetEnvelope(x, sr);
    const { low, energy, hop } = oe;
    // both views of the rhythm together: spectral flux (steady on soft songs)
    // and the loudness/bass jumps (good on drum patterns), lined up in time
    const fluxEnv = normaliseEnvelope(flux.env, flux.fps);
    const env = new Float32Array(fluxEnv.length);
    const shift = flux.offset * oe.fps;
    for (let f = 0; f < env.length; f += 1) {
      const g = Math.round(f + shift);
      env[f] = FUSE * fluxEnv[f] + (1 - FUSE) * (g < oe.env.length ? oe.env[g] : 0);
    }
    const tempo = estimateTempo(env, flux.fps);
    let beats;
    let clear = tempo.conf >= 1.15 && env.length > flux.fps * 8;
    if (clear) {
      const frames = trackBeats(env, tempo.period);
      beats = new Float32Array(frames.length);
      for (let i = 0; i < frames.length; i += 1) beats[i] = (frames[i] * flux.hop) / sr + flux.offset;
      if (beats.length < duration * (tempo.bpm / 60) * 0.5) clear = false;
    }
    let bpm = Math.round(tempo.bpm * 10) / 10;
    if (!clear) {
      // no clear beat (speech, ambient): a steady 120 BPM so the game still has one
      bpm = 120;
      const k = Math.floor(duration / 0.5);
      beats = new Float32Array(k);
      for (let i = 0; i < k; i += 1) beats[i] = i * 0.5;
    }
    const frameOf = (t) => Math.min(energy.length - 1, Math.max(0, Math.round((t * sr) / hop)));
    // phase check: kicks and bass mark the beat. If the bass is clearly
    // stronger half a beat later (a bright off-beat pulled the tracker), shift.
    if (clear && beats.length > 8) {
      const bass = (t) => {
        const f = frameOf(t);
        return low[f] + low[Math.min(low.length - 1, f + 1)];
      };
      let on = 0;
      let off = 0;
      for (let i = 0; i + 1 < beats.length; i += 1) {
        on += bass(beats[i]);
        off += bass((beats[i] + beats[i + 1]) / 2);
      }
      if (off > on * 1.15) {
        const moved = new Float32Array(beats.length - 1);
        for (let i = 0; i + 1 < beats.length; i += 1) moved[i] = (beats[i] + beats[i + 1]) / 2;
        beats = moved;
      }
    }
    // downbeat: the phase of 4 with the strongest bass
    let downbeat = 0;
    let dv = -1;
    for (let ph = 0; ph < 4; ph += 1) {
      let s = 0;
      for (let i = ph; i < beats.length; i += 4) {
        const f = frameOf(beats[i]);
        s += low[f] + low[Math.min(low.length - 1, f + 1)];
      }
      if (s > dv) {
        dv = s;
        downbeat = ph;
      }
    }
    // loudness of each beat (0..255) so the game can hit harder in loud parts
    const beatRms = new Float32Array(beats.length);
    for (let i = 0; i < beats.length; i += 1) {
      const f0 = frameOf(beats[i]);
      const f1 = Math.max(f0 + 1, frameOf(i + 1 < beats.length ? beats[i + 1] : beats[i] + 0.5));
      let e = 0;
      for (let f = f0; f < f1; f += 1) e += energy[f];
      beatRms[i] = Math.sqrt(e / (f1 - f0));
    }
    const sortedB = Array.from(beatRms).sort((a, b) => a - b);
    const top = percentile(sortedB, 0.95) || 1;
    const level = new Uint8Array(beats.length);
    for (let i = 0; i < beats.length; i += 1) level[i] = Math.round(clamp(beatRms[i] / top, 0, 1) * 255);
    // loudness of each bar -> beat map
    const bars = Math.max(0, Math.floor((beats.length - downbeat - 1) / 4));
    const rms = new Float32Array(bars);
    for (let b = 0; b < bars; b += 1) {
      let e = 0;
      for (let k = 0; k < 4; k += 1) e += beatRms[downbeat + b * 4 + k] * beatRms[downbeat + b * 4 + k];
      rms[b] = Math.sqrt(e / 4);
    }
    return { bpm, clear, conf: Math.round(tempo.conf * 100) / 100, beats, level, downbeat, map: barMap(rms), duration };
  }

  function analyzeSong(x, sr) {
    const flux = fluxTracker(x, sr);
    flux.step(flux.frames);
    return finishAnalysis(x, sr, flux);
  }

  // the same, in steps: `pause()` (a promise) is awaited between steps so the
  // page keeps drawing; `progress(0..1)` reports how far it is
  async function analyzeSongAsync(x, sr, pause, progress, chunk = 300) {
    const flux = fluxTracker(x, sr);
    while (!flux.done()) {
      flux.step(chunk);
      if (progress) progress(flux.progress() * 0.9);
      if (pause) await pause();
    }
    const out = finishAnalysis(x, sr, flux);
    if (progress) progress(1);
    return out;
  }

  // The player's fix for a song whose beat was found wrong: tempo 2 puts a beat
  // between every two (it was found at half speed), 0.5 keeps every other one
  // (found at double speed), shift moves every beat half way to the next (it
  // locked onto the off-beat). Always worked out from the original analysis,
  // so fixes can be undone. Returns new beats, levels, downbeat, map and BPM.
  function fixBeats(orig, tempo, shift) {
    const src = Array.from(orig.beats || []);
    const lv = Array.from(orig.level || []);
    let beats = src.slice();
    let level = lv.slice();
    let db = orig.downbeat || 0;
    if (shift && beats.length > 1) {
      const b2 = [];
      const l2 = [];
      for (let i = 0; i + 1 < beats.length; i += 1) {
        b2.push((beats[i] + beats[i + 1]) / 2);
        l2.push(Math.round(((level[i] || 0) + (level[i + 1] || 0)) / 2));
      }
      beats = b2;
      level = l2;
    }
    if (tempo === 2 && beats.length > 1) {
      const b2 = [];
      const l2 = [];
      for (let i = 0; i < beats.length; i += 1) {
        b2.push(beats[i]);
        l2.push(level[i] || 0);
        if (i + 1 < beats.length) {
          b2.push((beats[i] + beats[i + 1]) / 2);
          l2.push(level[i] || 0);
        }
      }
      beats = b2;
      level = l2;
      db *= 2;
    } else if (tempo === 0.5 && beats.length > 3) {
      // keep the beats in step with the downbeat
      const start = db % 2;
      const b2 = [];
      const l2 = [];
      for (let i = start; i < beats.length; i += 2) {
        b2.push(beats[i]);
        l2.push(Math.max(level[i] || 0, level[i + 1] || 0));
      }
      beats = b2;
      level = l2;
      db = Math.floor(db / 2);
    }
    db = beats.length ? ((db % 4) + 4) % 4 : 0;
    const gaps = [];
    for (let i = 1; i < beats.length; i += 1) gaps.push(beats[i] - beats[i - 1]);
    gaps.sort((a, b) => a - b);
    const med = gaps.length ? gaps[gaps.length >> 1] : 0.5;
    const bpm = med > 0 ? Math.round((600 / med)) / 10 : orig.bpm;
    const bars = Math.max(0, Math.floor((beats.length - db - 1) / 4));
    const rms = new Float32Array(bars);
    for (let b = 0; b < bars; b += 1) {
      let e = 0;
      for (let k = 0; k < 4; k += 1) {
        const v = (level[db + b * 4 + k] || 0) / 255;
        e += v * v;
      }
      rms[b] = Math.sqrt(e / 4);
    }
    return { beats: Float32Array.from(beats), level: Uint8Array.from(level), downbeat: db, map: barMap(rms), bpm };
  }

  return {
    fixBeats,
    WINDOWS,
    CHARGE,
    OVERDRIVE,
    ONLINE,
    SECTIONS,
    ONLINE_SONGS,
    clamp,
    nearestOffset,
    beatIndexAt,
    judge,
    newState,
    addCharge,
    rhythm,
    canOverdrive,
    startOverdrive,
    tickOverdrive,
    cycleBars,
    sectionAt,
    nextDropBar,
    onlineSong,
    onsetEnvelope,
    estimateTempo,
    trackBeats,
    barMap,
    barSection,
    fluxTracker,
    setFluxTilt,
    analyzeSong,
    analyzeSongAsync
  };
});
