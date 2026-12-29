'use strict';
/*
 * Go with the Flow — ambient sound engine for Jibo (v1.0.0).
 *
 * A faithful port of the synthesis engine from Miraenda's
 * "Go with the Flow" Space (the ambient-sounds Space): every
 * soundscape is 100% live Web Audio synthesis — tones and
 * filtered noise shaped in code; there are no audio files.
 * Recipes, levels and timings are the Space's own, unchanged.
 *
 * The only adaptations for Jibo are structural:
 *  - the engine is a factory (createEngine) with no DOM: the
 *    Space's syncUI() calls became an onChange callback, and
 *    the sleep timer reports through onSleepTick;
 *  - optional Web Audio pieces are guarded (the compressor,
 *    context resume/suspend): if one is missing on Jibo's
 *    Chrome 53 the engine degrades instead of throwing;
 *  - shutdown() tears everything down at once for close().
 *
 * ES2015 only (Jibo is Chrome 53 / Node 6) — the Space code
 * was already written in plain ES5 style, so the builders
 * below are near-verbatim.
 */

var NAMES = {
  thunderstorm: 'Thunderstorm',
  rain: 'Rain',
  ocean: 'Ocean Waves',
  forest: 'Forest',
  fireplace: 'Fireplace',
  bowls: 'Tibetan Singing Bowls',
  robot: 'Robot Sounds',
  cat: 'Cat Purrs',
  fireplace2: 'Fireplace II',
  scifi: 'Sci-Fi',
  aquatic: 'Aquatic Life',
  tapping: 'Soft Tapping',
  crinkling: 'Crinkling',
  brushing: 'Brushing',
  pageturns: 'Page Turns',
  droplets: 'Water Droplets',
  whisper: 'Whisper',
  dreamy: 'Dreamy',
  greensleeves: 'Greensleeves'
};
var ASMR_IDS = ['brushing', 'crinkling', 'pageturns', 'tapping', 'droplets', 'whisper'];
var FIREPLACE_IDS = ['fireplace', 'fireplace2'];
/* The Folk folder's tunes, alphabetical. More traditional
   tunes join this list as they are added; the folder screen
   and the engine pick them up from here. */
var FOLK_IDS = ['greensleeves'];
/* The main screen's order: the Space's main-view order, with
   the two folders standing where their cards stand. */
var MAIN_IDS = ['thunderstorm', 'rain', 'ocean', 'forest', 'fireplace', 'bowls',
  'robot', 'cat', 'scifi', 'aquatic'];

function createEngine() {
  var asmrBus = null, echoDelay = null, echoWet = null, echoFeedback = null;
  var echoOn = false, echoLevel = 0.45;

  var actx = null;
  var master = null;
  var masterVol = 0.7;
  var whiteBuf = null;
  var brownBuf = null;
  var active = {}; // id -> { gain, cleanup:[fn], timers:[id], alive:bool }

  var api = {
    onChange: null,    // fn() — active set / echo / timer state changed
    onSleepTick: null, // fn(remainingMs) — sleep countdown updates
    /* fields, not constants, so tests can shorten the waits
       (the Listening Library does the same with its retry delay) */
    sleepFadeSec: 4,
    sleepTickMs: 500
  };

  function emitChange() { if (api.onChange) { try { api.onChange(); } catch (e) {} } }

  function ensureCtx() {
    if (actx) {
      if (actx.state === 'suspended' && actx.resume) { try { actx.resume(); } catch (e) {} }
      return true;
    }
    var AC = null;
    if (typeof window !== 'undefined' && window) AC = window.AudioContext || window.webkitAudioContext;
    if (!AC && typeof AudioContext !== 'undefined') AC = AudioContext;
    if (!AC && typeof webkitAudioContext !== 'undefined') AC = webkitAudioContext;
    if (!AC) return false;
    try { actx = new AC(); } catch (e) { actx = null; return false; }
    /* The compressor is a safety net on the Space; if Jibo's
       browser lacks it, run the master straight to the output. */
    var dest = actx.destination;
    try {
      if (actx.createDynamicsCompressor) {
        var comp = actx.createDynamicsCompressor();
        comp.threshold.value = -18;
        comp.knee.value = 22;
        comp.ratio.value = 8;
        comp.connect(actx.destination);
        dest = comp;
      }
    } catch (e) { dest = actx.destination; }
    master = actx.createGain();
    master.gain.value = masterVol * 0.9;
    master.connect(dest);
    // ASMR bus + gentle echo (delay with filtered feedback)
    asmrBus = actx.createGain(); asmrBus.gain.value = 1; asmrBus.connect(master);
    echoDelay = actx.createDelay(1); echoDelay.delayTime.value = 0.27;
    var echoLp = filt('lowpass', 1800);
    echoFeedback = gn(0.32);
    echoWet = gn(0);
    asmrBus.connect(echoDelay); echoDelay.connect(echoLp); echoLp.connect(echoFeedback); echoFeedback.connect(echoDelay);
    echoLp.connect(echoWet); echoWet.connect(master);

    var len = actx.sampleRate * 3;
    whiteBuf = actx.createBuffer(1, len, actx.sampleRate);
    var wd = whiteBuf.getChannelData(0);
    for (var i = 0; i < len; i++) wd[i] = Math.random() * 2 - 1;
    brownBuf = actx.createBuffer(1, len, actx.sampleRate);
    var bd = brownBuf.getChannelData(0);
    var last = 0;
    for (var j = 0; j < len; j++) {
      var w = Math.random() * 2 - 1;
      last = (last + 0.02 * w) / 1.02;
      bd[j] = last * 3.2;
    }
    return true;
  }

  function applyEcho() {
    if (!echoWet || !actx) return;
    var wet = echoOn ? echoLevel * 0.55 : 0;
    echoWet.gain.setTargetAtTime(wet, actx.currentTime, 0.15);
    if (echoFeedback) echoFeedback.gain.setTargetAtTime(echoOn ? 0.28 + echoLevel * 0.22 : 0.2, actx.currentTime, 0.15);
  }
  function noise(buf) {
    var s = actx.createBufferSource();
    s.buffer = buf || whiteBuf;
    s.loop = true;
    s.playbackRate.value = 0.92 + Math.random() * 0.16;
    return s;
  }
  function filt(type, freq, q) {
    var f = actx.createBiquadFilter();
    f.type = type; f.frequency.value = freq; if (q) f.Q.value = q;
    return f;
  }
  function gn(v) { var g = actx.createGain(); g.gain.value = v; return g; }
  function lfo(freq, amount, param) {
    var o = actx.createOscillator();
    o.type = 'sine'; o.frequency.value = freq;
    var g = gn(amount);
    o.connect(g); g.connect(param);
    o.start();
    return o;
  }
  function later(entry, fn, ms) {
    var id = setTimeout(function () { if (entry.alive) fn(); }, ms);
    entry.timers.push(id);
    return id;
  }
  function every(entry, fn, ms) {
    var id = setInterval(function () { if (entry.alive) fn(); }, ms);
    entry.timers.push(id);
    return id;
  }

  /* ---------- Sound builders: each returns nothing, wires into "out" ---------- */

  function buildRain(entry, out, level) {
    var src = noise();
    var hp = filt('highpass', 280);
    var lp = filt('lowpass', 950);
    var g = gn(0.30 * level);
    src.connect(hp); hp.connect(lp); lp.connect(g); g.connect(out);
    src.start();
    var hiss = noise();
    var bp = filt('bandpass', 4200, 0.6);
    var hg = gn(0.045 * level);
    hiss.connect(bp); bp.connect(hg); hg.connect(out);
    hiss.start();
    entry.cleanup.push(function () { try { src.stop(); hiss.stop(); } catch (e) {} });
  }

  function thunderRumble(entry, out) {
    if (!entry.alive) return;
    var t = actx.currentTime;
    var src = noise(brownBuf);
    src.playbackRate.value = 0.5 + Math.random() * 0.25;
    var lp = filt('lowpass', 110 + Math.random() * 60);
    var g = gn(0);
    src.connect(lp); lp.connect(g); g.connect(out);
    var peak = 0.55 + Math.random() * 0.4;
    var dur = 3 + Math.random() * 2.5;
    g.gain.setValueAtTime(0, t);
    g.gain.linearRampToValueAtTime(peak, t + 0.35 + Math.random() * 0.3);
    g.gain.exponentialRampToValueAtTime(0.001, t + dur);
    var tone = actx.createOscillator();
    tone.type = 'sine'; tone.frequency.value = 44 + Math.random() * 10;
    var tg = gn(0);
    tone.connect(tg); tg.connect(out);
    tg.gain.setValueAtTime(0, t);
    tg.gain.linearRampToValueAtTime(0.20, t + 0.5);
    tg.gain.exponentialRampToValueAtTime(0.001, t + dur * 0.9);
    src.start(); tone.start();
    src.stop(t + dur + 0.2); tone.stop(t + dur + 0.2);
    later(entry, function () { thunderRumble(entry, out); }, 9000 + Math.random() * 15000);
  }
  function buildThunderstorm(entry, out) {
    buildRain(entry, out, 0.55);
    later(entry, function () { thunderRumble(entry, out); }, 1800);
  }

  function buildOcean(entry, out) {
    function swell(rate, baseF, depth, vol, phase) {
      var src = noise();
      var lp = filt('lowpass', baseF);
      var g = gn(vol * 0.55);
      src.connect(lp); lp.connect(g); g.connect(out);
      var o1 = actx.createOscillator(); o1.type = 'sine'; o1.frequency.value = rate;
      var og1 = gn(depth); o1.connect(og1); og1.connect(lp.frequency); o1.start();
      var o2 = actx.createOscillator(); o2.type = 'sine'; o2.frequency.value = rate;
      var og2 = gn(vol * 0.45); o2.connect(og2); og2.connect(g.gain);
      o2.start(actx.currentTime + phase);
      src.start();
      entry.cleanup.push(function () { try { src.stop(); o1.stop(); o2.stop(); } catch (e) {} });
    }
    swell(0.075, 520, 260, 0.5, 0);
    swell(0.052, 380, 170, 0.32, 4);
  }

  function chirp(entry, out) {
    if (!entry.alive) return;
    var t = actx.currentTime + 0.05;
    var notes = 2 + Math.floor(Math.random() * 3);
    var base = 2600 + Math.random() * 900;
    for (var n = 0; n < notes; n++) {
      var o = actx.createOscillator();
      o.type = 'sine';
      var st = t + n * 0.22;
      var f0 = base + Math.random() * 500;
      o.frequency.setValueAtTime(f0, st);
      o.frequency.exponentialRampToValueAtTime(f0 * (0.78 + Math.random() * 0.12), st + 0.13);
      var g = gn(0);
      o.connect(g); g.connect(out);
      g.gain.setValueAtTime(0, st);
      g.gain.linearRampToValueAtTime(0.05, st + 0.03);
      g.gain.exponentialRampToValueAtTime(0.001, st + 0.17);
      o.start(st); o.stop(st + 0.2);
    }
    later(entry, function () { chirp(entry, out); }, 2600 + Math.random() * 5200);
  }
  function buildForest(entry, out) {
    var wind = noise();
    var lp = filt('lowpass', 420);
    var wg = gn(0.055);
    wind.connect(lp); lp.connect(wg); wg.connect(out);
    wind.start();
    lfo(0.06, 0.028, wg.gain);
    lfo(0.045, 130, lp.frequency);
    var leaves = noise();
    var hp = filt('highpass', 3200);
    var lg = gn(0.012);
    leaves.connect(hp); hp.connect(lg); lg.connect(out);
    leaves.start();
    entry.cleanup.push(function () { try { wind.stop(); leaves.stop(); } catch (e) {} });
    later(entry, function () { chirp(entry, out); }, 1200);
  }

  function pop(entry, out) {
    if (!entry.alive) return;
    var t = actx.currentTime;
    var src = actx.createBufferSource();
    src.buffer = whiteBuf;
    src.playbackRate.value = 0.8 + Math.random() * 0.9;
    var bp = filt('bandpass', 1100 + Math.random() * 1900, 1.1);
    var g = gn(0);
    src.connect(bp); bp.connect(g); g.connect(out);
    var peak = 0.05 + Math.random() * 0.17;
    var dur = 0.03 + Math.random() * 0.06;
    g.gain.setValueAtTime(peak, t);
    g.gain.exponentialRampToValueAtTime(0.001, t + dur);
    src.start(t, Math.random() * 2);
    src.stop(t + dur + 0.05);
    if (Math.random() < 0.3) later(entry, function () { popOnce(entry, out); }, 70 + Math.random() * 90);
    later(entry, function () { pop(entry, out); }, 90 + Math.random() * 650);
  }
  function popOnce(entry, out) {
    if (!entry.alive) return;
    var t = actx.currentTime;
    var src = actx.createBufferSource();
    src.buffer = whiteBuf;
    var bp = filt('bandpass', 1500 + Math.random() * 1500, 1.2);
    var g = gn(0);
    src.connect(bp); bp.connect(g); g.connect(out);
    g.gain.setValueAtTime(0.04 + Math.random() * 0.08, t);
    g.gain.exponentialRampToValueAtTime(0.001, t + 0.05);
    src.start(t, Math.random() * 2);
    src.stop(t + 0.1);
  }
  function buildFireplace(entry, out) {
    var body = noise(brownBuf);
    var lp = filt('lowpass', 240);
    var bg = gn(0.34);
    body.connect(lp); lp.connect(bg); bg.connect(out);
    body.start();
    var air = noise();
    var lp2 = filt('lowpass', 520);
    var ag = gn(0.035);
    air.connect(lp2); lp2.connect(ag); ag.connect(out);
    air.start();
    entry.cleanup.push(function () { try { body.stop(); air.stop(); } catch (e) {} });
    later(entry, function () { pop(entry, out); }, 300);
  }

  var BOWL_FREQS = [174, 196, 146.83, 220, 164.81];
  var bowlIdx = 0;
  function bowlStrike(entry, out) {
    if (!entry.alive) return;
    var base = BOWL_FREQS[bowlIdx % BOWL_FREQS.length];
    bowlIdx++;
    var t = actx.currentTime;
    var partials = [ [1, 0.14], [2.01, 0.065], [2.74, 0.032], [3.76, 0.016], [5.4, 0.007] ];
    partials.forEach(function (p) {
      var o = actx.createOscillator();
      o.type = 'sine'; o.frequency.value = base * p[0];
      var g = gn(0);
      o.connect(g); g.connect(out);
      g.gain.setValueAtTime(p[1], t);
      g.gain.exponentialRampToValueAtTime(0.0008, t + 7.5);
      o.start(t); o.stop(t + 7.6);
    });
    later(entry, function () { bowlStrike(entry, out); }, 7500 + Math.random() * 5500);
  }
  function buildBowls(entry, out) {
    var drone = actx.createOscillator();
    drone.type = 'sine'; drone.frequency.value = 87.3;
    var dg = gn(0.014);
    drone.connect(dg); dg.connect(out);
    drone.start();
    entry.cleanup.push(function () { try { drone.stop(); } catch (e) {} });
    bowlStrike(entry, out);
  }

  /* Robot sounds: soft sine beeps and a low sleepy hum.
     No speech, no square waves, kept deliberately quiet. */
  var ROBOT_NOTES = [261.63, 293.66, 329.63, 392.0, 440.0];
  function robotBeep(entry, out, when, freq, peak) {
    var o = actx.createOscillator();
    o.type = 'sine'; o.frequency.value = freq;
    var lp = filt('lowpass', 1150);
    var g = gn(0);
    o.connect(lp); lp.connect(g); g.connect(out);
    g.gain.setValueAtTime(0, when);
    g.gain.linearRampToValueAtTime(peak, when + 0.16);
    g.gain.setValueAtTime(peak, when + 0.34);
    g.gain.linearRampToValueAtTime(0, when + 0.95);
    o.start(when); o.stop(when + 1.0);
  }
  function robotPhrase(entry, out) {
    if (!entry.alive) return;
    var t = actx.currentTime + 0.05;
    var i = Math.floor(Math.random() * ROBOT_NOTES.length);
    var f = ROBOT_NOTES[i];
    robotBeep(entry, out, t, f, 0.042);
    var r = Math.random();
    if (r < 0.45) {
      // sleepy two-note reply, a step down
      var j = Math.max(0, i - 1 - Math.floor(Math.random() * 2));
      robotBeep(entry, out, t + 0.85, ROBOT_NOTES[j], 0.036);
    } else if (r < 0.58) {
      // gentle servo sigh: a slow, quiet downward glide
      var o = actx.createOscillator();
      o.type = 'sine';
      o.frequency.setValueAtTime(320, t + 0.2);
      o.frequency.exponentialRampToValueAtTime(175, t + 1.5);
      var g = gn(0);
      o.connect(g); g.connect(out);
      g.gain.setValueAtTime(0, t + 0.2);
      g.gain.linearRampToValueAtTime(0.011, t + 0.55);
      g.gain.linearRampToValueAtTime(0, t + 1.5);
      o.start(t + 0.2); o.stop(t + 1.55);
    }
    later(entry, function () { robotPhrase(entry, out); }, 4200 + Math.random() * 5200);
  }
  function buildRobot(entry, out) {
    var hum = actx.createOscillator();
    hum.type = 'sine'; hum.frequency.value = 72;
    var hg = gn(0.02);
    hum.connect(hg); hg.connect(out);
    hum.start();
    var hum2 = actx.createOscillator();
    hum2.type = 'sine'; hum2.frequency.value = 144;
    var hg2 = gn(0.007);
    hum2.connect(hg2); hg2.connect(out);
    hum2.start();
    var breathe = lfo(0.14, 0.007, hg.gain);
    entry.cleanup.push(function () { try { hum.stop(); hum2.stop(); breathe.stop(); } catch (e) {} });
    later(entry, function () { robotPhrase(entry, out); }, 900);
    later(entry, function () { robotServo(entry, out); }, 2600);
    later(entry, function () { jiboNoise(entry, out); }, 1700);
  }

  /* Servo whirs: a small motor spinning up, moving, and settling.
     Triangle wave through a lowpass, kept soft — movement, not machinery. */
  function robotServo(entry, out) {
    if (!entry.alive) return;
    var t = actx.currentTime + 0.05;
    var moves = 1 + Math.floor(Math.random() * 3);
    var when = t;
    for (var m = 0; m < moves; m++) {
      (function (start, dur, f0, f1) {
        var o = actx.createOscillator();
        o.type = 'triangle';
        o.frequency.setValueAtTime(f0, start);
        o.frequency.exponentialRampToValueAtTime(f1, start + dur * 0.55);
        o.frequency.exponentialRampToValueAtTime(f0 * 0.9, start + dur);
        var lp = filt('lowpass', 850);
        var g = gn(0);
        o.connect(lp); lp.connect(g); g.connect(out);
        g.gain.setValueAtTime(0, start);
        g.gain.linearRampToValueAtTime(0.02, start + 0.09);
        g.gain.setValueAtTime(0.02, start + Math.max(0.1, dur - 0.12));
        g.gain.linearRampToValueAtTime(0, start + dur);
        // faint gear noise riding along with the motor
        var nsrc = actx.createBufferSource();
        nsrc.buffer = whiteBuf; nsrc.loop = true;
        var bp = filt('bandpass', 1900, 1.4);
        var ng = gn(0);
        nsrc.connect(bp); bp.connect(ng); ng.connect(out);
        ng.gain.setValueAtTime(0, start);
        ng.gain.linearRampToValueAtTime(0.006, start + 0.09);
        ng.gain.linearRampToValueAtTime(0, start + dur);
        o.start(start); o.stop(start + dur + 0.05);
        nsrc.start(start); nsrc.stop(start + dur + 0.05);
      })(when, 0.45 + Math.random() * 0.6, 170 + Math.random() * 90, 340 + Math.random() * 180);
      when += 0.55 + Math.random() * 0.7;
    }
    later(entry, function () { robotServo(entry, out); }, 5000 + Math.random() * 6500);
  }

  /* Jibo-style wordless noises, synthesized: happy chirps and trills,
     curious rising hums, thinking ticks, listening blips. No speech. */
  function jiboTone(out, start, f0, f1, dur, peak, type) {
    var o = actx.createOscillator();
    o.type = type || 'sine';
    o.frequency.setValueAtTime(f0, start);
    if (f1 && f1 !== f0) o.frequency.exponentialRampToValueAtTime(f1, start + dur);
    var lp = filt('lowpass', 2100);
    var g = gn(0);
    o.connect(lp); lp.connect(g); g.connect(out);
    g.gain.setValueAtTime(0, start);
    g.gain.linearRampToValueAtTime(peak, start + Math.min(0.06, dur * 0.3));
    g.gain.setValueAtTime(peak, start + Math.max(0.02, dur - 0.09));
    g.gain.linearRampToValueAtTime(0, start + dur);
    o.start(start); o.stop(start + dur + 0.05);
  }
  /* Jibo noises retuned to measurements from Jibo's real sound files
     (jibo-anim-db-animations, BEam repo): fundamental pitch contours,
     durations and pulse counts as measured. Still fully synthesized —
     no recordings. Peaks stay at the same quiet level as before. */

  // One voiced tone following a pitch contour: points are [offsetSec, Hz].
  // harm adds a 2nd-harmonic oscillator at that relative level.
  // pulses > 1 chops the gain into that many voiced pulses spread over
  // pulsesSpan seconds (defaults to the whole duration), then fades.
  function jiboContour(out, start, points, dur, peak, harm, pulses, pulsesSpan) {
    var lp = filt('lowpass', 2600);
    var g = gn(0);
    lp.connect(g); g.connect(out);
    function makeOsc(mult, level) {
      var o = actx.createOscillator();
      o.type = 'sine';
      o.frequency.setValueAtTime(points[0][1] * mult, start);
      for (var k = 1; k < points.length; k++) {
        o.frequency.linearRampToValueAtTime(points[k][1] * mult, start + points[k][0]);
      }
      var og = gn(level);
      o.connect(og); og.connect(lp);
      o.start(start); o.stop(start + dur + 0.05);
    }
    makeOsc(1, 1);
    if (harm > 0) makeOsc(2, harm);
    if (pulses && pulses > 1) {
      var span = pulsesSpan || dur;
      var seg = span / pulses;
      g.gain.setValueAtTime(0, start);
      for (var p = 0; p < pulses; p++) {
        var ps = start + p * seg;
        g.gain.linearRampToValueAtTime(peak, ps + seg * 0.35);
        g.gain.linearRampToValueAtTime(peak * 0.22, ps + seg);
      }
      if (span < dur) {
        g.gain.linearRampToValueAtTime(peak * 0.4, start + span + (dur - span) * 0.4);
        g.gain.linearRampToValueAtTime(0, start + dur);
      }
    } else {
      g.gain.setValueAtTime(0, start);
      g.gain.linearRampToValueAtTime(peak, start + Math.min(0.05, dur * 0.25));
      g.gain.setValueAtTime(peak, start + Math.max(0.03, dur - 0.07));
      g.gain.linearRampToValueAtTime(0, start + dur);
    }
  }
  // A staircase of short stepped notes, one jiboTone per step.
  function jiboSteps(out, start, freqs, stepDur, peak, harm) {
    for (var i = 0; i < freqs.length; i++) {
      jiboTone(out, start + i * stepDur, freqs[i], freqs[i], stepDur, peak);
      if (harm > 0) jiboTone(out, start + i * stepDur, freqs[i] * 2, freqs[i] * 2, stepDur, peak * harm);
    }
  }

  // Question / curious chirp: 0.38s, glides up 430 -> 850 Hz with a
  // slight fall at the very end, with harmonics.
  function jiboQuestion(out, t) {
    jiboContour(out, t, [[0, 430], [0.30, 850], [0.38, 790]], 0.38, 0.028, 0.35, 0);
  }
  // Happy chirp: 0.9s, ~850 falling to 400 Hz with a dip in the middle,
  // bright harmonics, about 4 pulses.
  function jiboHappy(out, t) {
    jiboContour(out, t, [[0, 850], [0.30, 620], [0.45, 480], [0.60, 560], [0.90, 400]], 0.9, 0.03, 0.5, 4);
  }
  // Laugh: ~1.8s, 6 voiced pulses in the first second or so,
  // pitch moving 235 up to 450 Hz.
  function jiboLaugh(out, t) {
    jiboContour(out, t, [[0, 235], [0.55, 320], [1.10, 400], [1.80, 450]], 1.8, 0.03, 0.3, 6, 1.15);
  }
  // Giggle: 0.39s, 3-4 quick pulses rising 275 to 480 Hz.
  function jiboGiggle(out, t) {
    jiboContour(out, t, [[0, 275], [0.39, 480]], 0.39, 0.028, 0.35, 3 + Math.floor(Math.random() * 2));
  }
  // Greeting arpeggio: 0.92s, ~9 short stepped notes descending,
  // around 900 to 1000 Hz.
  function jiboGreeting(out, t) {
    var freqs = [];
    for (var i = 0; i < 9; i++) freqs.push(1000 - i * 12.5);
    jiboSteps(out, t, freqs, 0.92 / 9, 0.026, 0.2);
  }
  // Completion chime: 1.0s, ascending staircase of pure tones
  // from 610 to 1050 Hz, 9 steps (measured range 8-11).
  function jiboCompletion(out, t) {
    var freqs = [];
    for (var i = 0; i < 9; i++) freqs.push(610 + i * 55);
    jiboSteps(out, t, freqs, 1.0 / 9, 0.026, 0);
  }
  // Thinking set: a 0.08s tick at ~440 Hz; a 0.15s pulse at ~880 Hz;
  // a flat "um" hum of 0.46s at ~180 Hz. One of the three each time.
  function jiboThinking(out, t) {
    var pick = Math.random();
    if (pick < 0.34) {
      jiboTone(out, t, 440, 440, 0.08, 0.024, 'triangle');
    } else if (pick < 0.67) {
      jiboTone(out, t, 880, 880, 0.15, 0.026);
    } else {
      jiboContour(out, t, [[0, 180], [0.46, 180]], 0.46, 0.026, 0.3, 0);
    }
  }
  // Listening blip: 0.24s rising 220 to 350 Hz, plus a tiny
  // 0.03s blip at ~1160 Hz just after.
  function jiboListening(out, t) {
    jiboContour(out, t, [[0, 220], [0.24, 350]], 0.24, 0.026, 0.25, 0);
    jiboTone(out, t + 0.34, 1160, 1160, 0.03, 0.02);
  }
  // Whistle: 1.73s near-pure tone rising in stages from 1050 to 1225 Hz.
  function jiboWhistle(out, t) {
    var dur = 1.73;
    var stages = [1050, 1100, 1155, 1195, 1225];
    var seg = dur / stages.length;
    var o = actx.createOscillator();
    o.type = 'sine';
    o.frequency.setValueAtTime(stages[0], t);
    for (var k = 1; k < stages.length; k++) {
      o.frequency.setValueAtTime(stages[k - 1], t + k * seg - 0.04);
      o.frequency.linearRampToValueAtTime(stages[k], t + k * seg + 0.04);
    }
    var lp = filt('lowpass', 2600);
    var g = gn(0);
    o.connect(lp); lp.connect(g); g.connect(out);
    g.gain.setValueAtTime(0, t);
    g.gain.linearRampToValueAtTime(0.024, t + 0.08);
    g.gain.setValueAtTime(0.024, t + dur - 0.12);
    g.gain.linearRampToValueAtTime(0, t + dur);
    o.start(t); o.stop(t + dur + 0.05);
  }
  // Processing: a 2.68s pattern of scattered soft blips and ticks
  // at irregular intervals.
  function jiboProcessing(out, t) {
    var at = 0.05;
    while (at < 2.45) {
      var f = 600 + Math.random() * 800;
      if (Math.random() < 0.5) {
        jiboTone(out, t + at, f, f * (0.92 + Math.random() * 0.16), 0.05 + Math.random() * 0.04, 0.014 + Math.random() * 0.006);
      } else {
        jiboTone(out, t + at, 440 + Math.random() * 460, 0, 0.03, 0.016, 'triangle');
      }
      at += 0.12 + Math.random() * 0.3;
    }
  }

  var JIBO_NOISES = [
    jiboQuestion, jiboHappy, jiboLaugh, jiboGiggle, jiboGreeting,
    jiboCompletion, jiboThinking, jiboListening, jiboWhistle, jiboProcessing
  ];
  function jiboNoise(entry, out) {
    if (!entry.alive) return;
    var t = actx.currentTime + 0.05;
    JIBO_NOISES[Math.floor(Math.random() * JIBO_NOISES.length)](out, t);
    later(entry, function () { jiboNoise(entry, out); }, 3800 + Math.random() * 5600);
  }


  /* ---------- Cat purrs: randomized cats ----------
     Each "cat" is a pulsed low voice: a low oscillator stack whose
     volume throbs at purr rate (~20-30 pulses a second). Cats differ
     in pitch, pulse rate, size and loudness. A cat purrs for a while,
     fades out, there's a pause, then a different cat takes over —
     and sometimes a second cat joins in alongside the first. */
  var PURR_CATS = [
    { freq: 47,  rate: 20, vol: 0.60, cutoff: 290 },  // big, deep, rumbly
    { freq: 66,  rate: 24, vol: 0.47, cutoff: 430 },  // classic mid purr
    { freq: 86,  rate: 27, vol: 0.34, cutoff: 580 },  // soft, gentle
    { freq: 104, rate: 31, vol: 0.29, cutoff: 740 },  // bright, quick, young
    { freq: 41,  rate: 18, vol: 0.64, cutoff: 250 },  // old, slow, very deep
    { freq: 76,  rate: 29, vol: 0.38, cutoff: 520 }   // steady middle cat
  ];
  function purrVoice(entry, out, cat, volScale) {
    var nodes = [];
    var lp = filt('lowpass', cat.cutoff);
    var trem = gn(0.55);
    var env = gn(0);
    lp.connect(trem); trem.connect(env); env.connect(out);
    // voice: fundamental + octave + a breath of filtered noise
    var o1 = actx.createOscillator(); o1.type = 'sine'; o1.frequency.value = cat.freq;
    var g1 = gn(0.5); o1.connect(g1); g1.connect(lp); o1.start(); nodes.push(o1);
    var o2 = actx.createOscillator(); o2.type = 'triangle'; o2.frequency.value = cat.freq * 2;
    var g2 = gn(0.16); o2.connect(g2); g2.connect(lp); o2.start(); nodes.push(o2);
    var nsrc = noise(); nsrc.playbackRate.value = 0.4;
    var nbp = filt('bandpass', cat.freq * 4, 0.8);
    var ng = gn(0.10); nsrc.connect(nbp); nbp.connect(ng); ng.connect(lp); nsrc.start(); nodes.push(nsrc);
    // the purr pulse: LFO throb on the tremolo gain
    var lfoO = actx.createOscillator(); lfoO.type = 'sine'; lfoO.frequency.value = cat.rate;
    var lfoG = gn(0.45); lfoO.connect(lfoG); lfoG.connect(trem.gain); lfoO.start(); nodes.push(lfoO);
    // slow breathing swell over the top
    var brO = actx.createOscillator(); brO.type = 'sine'; brO.frequency.value = 0.22 + Math.random() * 0.12;
    var brG = gn(cat.vol * volScale * 0.18); brO.connect(brG); brG.connect(env.gain); brO.start(); nodes.push(brO);
    var now = actx.currentTime;
    env.gain.setValueAtTime(0, now);
    return {
      fadeIn: function (sec) { env.gain.linearRampToValueAtTime(cat.vol * volScale, actx.currentTime + sec); },
      fadeOutAndStop: function (sec) {
        var stopAt = actx.currentTime + sec;
        try { env.gain.cancelScheduledValues(actx.currentTime); env.gain.setValueAtTime(env.gain.value, actx.currentTime); env.gain.linearRampToValueAtTime(0, stopAt); } catch (e) {}
        setTimeout(function () { nodes.forEach(function (n) { try { n.stop(); } catch (e) {} }); try { env.disconnect(); } catch (e) {} }, (sec + 0.3) * 1000);
      }
    };
  }
  function catSession(entry, out, lastIdx) {
    if (!entry.alive) return;
    var idx;
    do { idx = Math.floor(Math.random() * PURR_CATS.length); } while (idx === lastIdx);
    var cat = PURR_CATS[idx];
    var voice = purrVoice(entry, out, cat, 1);
    entry.cleanup.push(function () { voice.fadeOutAndStop(0.2); });
    voice.fadeIn(1.4);
    var dur = 9000 + Math.random() * 15000; // purrs for a while: ~9-24s
    // sometimes a second cat joins in for part of the session
    if (Math.random() < 0.38) {
      later(entry, function () {
        if (!entry.alive) return;
        var j2;
        do { j2 = Math.floor(Math.random() * PURR_CATS.length); } while (j2 === idx);
        var v2 = purrVoice(entry, out, PURR_CATS[j2], 0.55 + Math.random() * 0.25);
        entry.cleanup.push(function () { v2.fadeOutAndStop(0.2); });
        v2.fadeIn(1.8);
        later(entry, function () { v2.fadeOutAndStop(2.2); }, 6000 + Math.random() * 7000);
      }, 2500 + Math.random() * 3500);
    }
    later(entry, function () {
      voice.fadeOutAndStop(2.4);
      later(entry, function () { catSession(entry, out, idx); }, 1800 + Math.random() * 4200); // quiet gap, then a new cat
    }, dur);
  }
  function buildCat(entry, out) {
    catSession(entry, out, -1);
  }

  /* ---------- Fireplace II: a different recipe ----------
     No brown-noise bed. Built from individual crackle grains —
     tiny resonant noise bursts — over a thin, flickering ember
     hiss, with an occasional deep log pop (a falling sine thump). */
  function crackleGrain(entry, out) {
    if (!entry.alive) return;
    var t = actx.currentTime;
    var burst = 1 + Math.floor(Math.random() * 4);
    for (var i = 0; i < burst; i++) {
      var st = t + i * (0.03 + Math.random() * 0.07);
      var src = actx.createBufferSource();
      src.buffer = whiteBuf; src.playbackRate.value = 0.9 + Math.random() * 0.5;
      var bp = filt('bandpass', 1700 + Math.random() * 2900, 7);
      var g = gn(0);
      src.connect(bp); bp.connect(g); g.connect(out);
      var peak = 0.05 + Math.random() * 0.15;
      g.gain.setValueAtTime(peak, st);
      g.gain.exponentialRampToValueAtTime(0.001, st + 0.025 + Math.random() * 0.03);
      src.start(st, Math.random() * 2); src.stop(st + 0.09);
      if (Math.random() < 0.3) { // woody "thock" under some grains
        var o = actx.createOscillator(); o.type = 'sine';
        o.frequency.setValueAtTime(340 + Math.random() * 160, st);
        o.frequency.exponentialRampToValueAtTime(120, st + 0.06);
        var og = gn(0); o.connect(og); og.connect(out);
        og.gain.setValueAtTime(0.035, st);
        og.gain.exponentialRampToValueAtTime(0.001, st + 0.07);
        o.start(st); o.stop(st + 0.09);
      }
    }
    later(entry, function () { crackleGrain(entry, out); }, 60 + Math.random() * 480);
  }
  function logPop(entry, out) {
    if (!entry.alive) return;
    var t = actx.currentTime;
    var o = actx.createOscillator(); o.type = 'sine';
    o.frequency.setValueAtTime(130, t);
    o.frequency.exponentialRampToValueAtTime(38, t + 0.28);
    var g = gn(0); o.connect(g); g.connect(out);
    g.gain.setValueAtTime(0.30, t);
    g.gain.exponentialRampToValueAtTime(0.001, t + 0.34);
    o.start(t); o.stop(t + 0.4);
    var src = actx.createBufferSource(); src.buffer = whiteBuf;
    var lp = filt('lowpass', 500);
    var ng = gn(0); src.connect(lp); lp.connect(ng); ng.connect(out);
    ng.gain.setValueAtTime(0.12, t);
    ng.gain.exponentialRampToValueAtTime(0.001, t + 0.16);
    src.start(t, Math.random() * 2); src.stop(t + 0.2);
    later(entry, function () { logPop(entry, out); }, 7000 + Math.random() * 12000);
  }
  function buildFireplace2(entry, out) {
    var hiss = noise();
    var bp = filt('bandpass', 5600, 0.6);
    var hg = gn(0.016);
    hiss.connect(bp); bp.connect(hg); hg.connect(out);
    hiss.start();
    // ember hiss flickers like the fire is breathing
    every(entry, function () {
      if (actx) hg.gain.setTargetAtTime(0.009 + Math.random() * 0.016, actx.currentTime, 0.25);
    }, 700);
    var glow = noise();
    var lp = filt('lowpass', 150);
    var gg = gn(0.05);
    glow.connect(lp); lp.connect(gg); gg.connect(out);
    glow.start();
    entry.cleanup.push(function () { try { hiss.stop(); glow.stop(); } catch (e) {} });
    later(entry, function () { crackleGrain(entry, out); }, 200);
    later(entry, function () { logPop(entry, out); }, 3500);
  }

  /* ---------- Sci-Fi: spaceship ambience, doors, beeps, whooshes ---------- */
  function scifiDoor(entry, out) {
    if (!entry.alive) return;
    var t = actx.currentTime;
    var src = noise(); src.loop = false;
    var bp = filt('bandpass', 500, 1.1);
    var g = gn(0);
    src.connect(bp); bp.connect(g); g.connect(out);
    bp.frequency.setValueAtTime(420, t);
    bp.frequency.exponentialRampToValueAtTime(2500, t + 0.32);
    bp.frequency.exponentialRampToValueAtTime(600, t + 0.72);
    g.gain.setValueAtTime(0, t);
    g.gain.linearRampToValueAtTime(0.14, t + 0.22);
    g.gain.linearRampToValueAtTime(0, t + 0.75);
    src.start(t); src.stop(t + 0.8);
    // the little confirmation chirp the door makes as it seals
    later(entry, function () {
      if (!entry.alive) return;
      jiboTone(out, actx.currentTime, 1320, 990, 0.12, 0.016, 'sine');
    }, 780);
    later(entry, function () { scifiDoor(entry, out); }, 10000 + Math.random() * 14000);
  }
  function scifiBeeps(entry, out) {
    if (!entry.alive) return;
    var t = actx.currentTime + 0.05;
    var scale = [880, 987.77, 1108.7, 1318.5, 1568];
    var n = 1 + Math.floor(Math.random() * 3);
    for (var i = 0; i < n; i++) {
      var f = scale[Math.floor(Math.random() * scale.length)];
      jiboTone(out, t + i * 0.24, f, f, 0.11, 0.02, 'sine');
    }
    later(entry, function () { scifiBeeps(entry, out); }, 3400 + Math.random() * 6200);
  }
  function scifiWhoosh(entry, out) {
    if (!entry.alive) return;
    var t = actx.currentTime;
    var dur = 1.6 + Math.random() * 1.2;
    var src = noise(); src.loop = false;
    var bp = filt('bandpass', 300, 1.6);
    var g = gn(0);
    src.connect(bp); bp.connect(g); g.connect(out);
    var up = Math.random() < 0.5;
    bp.frequency.setValueAtTime(up ? 280 : 2100, t);
    bp.frequency.exponentialRampToValueAtTime(up ? 2100 : 280, t + dur);
    g.gain.setValueAtTime(0, t);
    g.gain.linearRampToValueAtTime(0.07, t + dur * 0.45);
    g.gain.linearRampToValueAtTime(0, t + dur);
    src.start(t); src.stop(t + dur + 0.1);
    later(entry, function () { scifiWhoosh(entry, out); }, 13000 + Math.random() * 16000);
  }
  function buildScifi(entry, out) {
    // spaceship underneath: low engine hum + slow air circulation
    var hum = actx.createOscillator(); hum.type = 'sine'; hum.frequency.value = 55;
    var hg = gn(0.045); hum.connect(hg); hg.connect(out); hum.start();
    var hum2 = actx.createOscillator(); hum2.type = 'sine'; hum2.frequency.value = 110.7;
    var hg2 = gn(0.016); hum2.connect(hg2); hg2.connect(out); hum2.start();
    var air = noise();
    var lp = filt('lowpass', 340);
    var ag = gn(0.028); air.connect(lp); lp.connect(ag); ag.connect(out); air.start();
    var airLfo = lfo(0.05, 0.011, ag.gain);
    entry.cleanup.push(function () { try { hum.stop(); hum2.stop(); air.stop(); airLfo.stop(); } catch (e) {} });
    later(entry, function () { scifiDoor(entry, out); }, 2400);
    later(entry, function () { scifiBeeps(entry, out); }, 1100);
    later(entry, function () { scifiWhoosh(entry, out); }, 6000);
  }

  /* ---------- Aquatic Life: dolphins & whales ----------
     Fully synthesized, no recordings. Underwater bed underneath,
     dolphin whistles and echolocation click trains close by, and
     long, low whale song phrases drifting through from a distance. */
  function whalePhrase(entry, out) {
    if (!entry.alive) return;
    var t = actx.currentTime + 0.05;
    // A phrase is 2-4 long moans / whoops, each a slow pitch glide.
    var notes = 2 + Math.floor(Math.random() * 3);
    var when = t;
    for (var i = 0; i < notes; i++) {
      (function (start, dur, f0, f1) {
        var o = actx.createOscillator();
        o.type = 'sine';
        o.frequency.setValueAtTime(f0, start);
        o.frequency.exponentialRampToValueAtTime(f1, start + dur * 0.65);
        o.frequency.exponentialRampToValueAtTime(f0 * (0.88 + Math.random() * 0.2), start + dur);
        var lp = filt('lowpass', 900);
        var g = gn(0);
        o.connect(lp); lp.connect(g); g.connect(out);
        g.gain.setValueAtTime(0, start);
        g.gain.linearRampToValueAtTime(0.075, start + dur * 0.28);
        g.gain.setValueAtTime(0.075, start + dur * 0.68);
        g.gain.linearRampToValueAtTime(0, start + dur);
        // soft harmonic an octave-ish up, much quieter
        var o2 = actx.createOscillator();
        o2.type = 'sine';
        o2.frequency.setValueAtTime(f0 * 2.02, start);
        o2.frequency.exponentialRampToValueAtTime(f1 * 2.02, start + dur * 0.65);
        var g2b = gn(0);
        o2.connect(g2b); g2b.connect(out);
        g2b.gain.setValueAtTime(0, start);
        g2b.gain.linearRampToValueAtTime(0.016, start + dur * 0.3);
        g2b.gain.linearRampToValueAtTime(0, start + dur);
        o.start(start); o.stop(start + dur + 0.05);
        o2.start(start); o2.stop(start + dur + 0.05);
      })(when, 2.2 + Math.random() * 2.4, 82 + Math.random() * 130, 140 + Math.random() * 260);
      when += 2.6 + Math.random() * 2.2;
    }
    later(entry, function () { whalePhrase(entry, out); }, (when - t) * 1000 + 5000 + Math.random() * 9000);
  }
  function dolphinWhistle(entry, out) {
    if (!entry.alive) return;
    var t = actx.currentTime + 0.05;
    var phrases = 1 + Math.floor(Math.random() * 2);
    var when = t;
    for (var p = 0; p < phrases; p++) {
      (function (start, dur, f0, f1, f2) {
        var o = actx.createOscillator();
        o.type = 'sine';
        o.frequency.setValueAtTime(f0, start);
        o.frequency.exponentialRampToValueAtTime(f1, start + dur * 0.55);
        o.frequency.exponentialRampToValueAtTime(f2, start + dur);
        var g = gn(0);
        o.connect(g); g.connect(out);
        g.gain.setValueAtTime(0, start);
        g.gain.linearRampToValueAtTime(0.028, start + 0.08);
        g.gain.setValueAtTime(0.028, start + Math.max(0.1, dur - 0.1));
        g.gain.linearRampToValueAtTime(0, start + dur);
        o.start(start); o.stop(start + dur + 0.05);
      })(when, 0.5 + Math.random() * 0.7, 2400 + Math.random() * 1400, 5200 + Math.random() * 2400, 3000 + Math.random() * 1800);
      when += 0.7 + Math.random() * 0.6;
    }
    later(entry, function () { dolphinWhistle(entry, out); }, 3800 + Math.random() * 6800);
  }
  function dolphinClicks(entry, out) {
    if (!entry.alive) return;
    var t = actx.currentTime + 0.02;
    var count = 10 + Math.floor(Math.random() * 16);
    var span = 0.28 + Math.random() * 0.35;
    for (var i = 0; i < count; i++) {
      var st = t + (i / count) * span + Math.random() * 0.008;
      var src = actx.createBufferSource();
      src.buffer = whiteBuf;
      var bp = filt('bandpass', 3400 + Math.random() * 1800, 1.2);
      var g = gn(0);
      src.connect(bp); bp.connect(g); g.connect(out);
      var peak = 0.035 + Math.random() * 0.035;
      // clicks accelerate slightly, like an approaching dolphin buzz
      g.gain.setValueAtTime(peak, st);
      g.gain.exponentialRampToValueAtTime(0.001, st + 0.018);
      src.start(st, Math.random() * 2);
      src.stop(st + 0.03);
    }
    later(entry, function () { dolphinClicks(entry, out); }, 5200 + Math.random() * 8200);
  }
  function aquaticBubble(entry, out) {
    if (!entry.alive) return;
    var t = actx.currentTime;
    var n = 1 + Math.floor(Math.random() * 4);
    for (var i = 0; i < n; i++) {
      var st = t + i * (0.09 + Math.random() * 0.12);
      var o = actx.createOscillator();
      o.type = 'sine';
      var f0 = 380 + Math.random() * 320;
      o.frequency.setValueAtTime(f0, st);
      o.frequency.exponentialRampToValueAtTime(f0 * 1.9, st + 0.09);
      var g = gn(0);
      o.connect(g); g.connect(out);
      g.gain.setValueAtTime(0.014, st);
      g.gain.exponentialRampToValueAtTime(0.001, st + 0.1);
      o.start(st); o.stop(st + 0.12);
    }
    later(entry, function () { aquaticBubble(entry, out); }, 2600 + Math.random() * 5200);
  }
  function buildAquatic(entry, out) {
    // underwater bed: muffled, slow-moving water
    var bed = noise(brownBuf);
    var lp = filt('lowpass', 320);
    var bg = gn(0.16);
    bed.connect(lp); lp.connect(bg); bg.connect(out);
    bed.start();
    var wash = noise();
    var lp2 = filt('lowpass', 640);
    var wg = gn(0.028);
    wash.connect(lp2); lp2.connect(wg); wg.connect(out);
    wash.start();
    var swell = lfo(0.07, 0.011, wg.gain);
    entry.cleanup.push(function () { try { bed.stop(); wash.stop(); swell.stop(); } catch (e) {} });
    later(entry, function () { whalePhrase(entry, out); }, 1400);
    later(entry, function () { dolphinWhistle(entry, out); }, 700);
    later(entry, function () { dolphinClicks(entry, out); }, 2600);
    later(entry, function () { aquaticBubble(entry, out); }, 1800);
  }


  /* ---------- ASMR: quiet, close-up triggers, all synthesized ---------- */
  function tapOnce(out, when, vol) {
    var src = actx.createBufferSource(); src.buffer = whiteBuf;
    var bp = filt('bandpass', 1700 + Math.random() * 900, 1.6);
    var g = gn(0); src.connect(bp); bp.connect(g); g.connect(out);
    g.gain.setValueAtTime(vol, when); g.gain.exponentialRampToValueAtTime(0.001, when + 0.045);
    src.start(when, Math.random() * 2); src.stop(when + 0.06);
    var o = actx.createOscillator(); o.type = 'sine'; o.frequency.setValueAtTime(300 + Math.random() * 80, when); o.frequency.exponentialRampToValueAtTime(140, when + 0.05);
    var og = gn(0); o.connect(og); og.connect(out);
    og.gain.setValueAtTime(vol * 0.7, when); og.gain.exponentialRampToValueAtTime(0.001, when + 0.055);
    o.start(when); o.stop(when + 0.07);
  }
  function tapPattern(entry, out) {
    if (!entry.alive) return;
    var t = actx.currentTime + 0.05; var n = 3 + Math.floor(Math.random() * 5); var when = t;
    for (var i = 0; i < n; i++) { tapOnce(out, when, 0.028 + Math.random() * 0.022); when += 0.14 + Math.random() * 0.16; }
    later(entry, function () { tapPattern(entry, out); }, (when - t) * 1000 + 1100 + Math.random() * 2400);
  }
  function buildTapping(entry, out) { later(entry, function () { tapPattern(entry, out); }, 350); }

  function crinkleCluster(entry, out) {
    if (!entry.alive) return;
    var t = actx.currentTime + 0.03; var n = 6 + Math.floor(Math.random() * 10); var when = t;
    for (var i = 0; i < n; i++) {
      (function (st) {
        var src = actx.createBufferSource(); src.buffer = whiteBuf; src.playbackRate.value = 1 + Math.random() * 0.6;
        var bp = filt('bandpass', 3200 + Math.random() * 2800, 1.1);
        var g = gn(0); src.connect(bp); bp.connect(g); g.connect(out);
        var v = 0.012 + Math.random() * 0.022;
        g.gain.setValueAtTime(v, st); g.gain.exponentialRampToValueAtTime(0.001, st + 0.025 + Math.random() * 0.03);
        src.start(st, Math.random() * 2); src.stop(st + 0.07);
      })(when);
      when += 0.04 + Math.random() * 0.11;
    }
    later(entry, function () { crinkleCluster(entry, out); }, (when - t) * 1000 + 700 + Math.random() * 1900);
  }
  function buildCrinkling(entry, out) { later(entry, function () { crinkleCluster(entry, out); }, 300); }

  function buildBrushing(entry, out) {
    var src = noise(); var bp = filt('bandpass', 950, 0.7); var g = gn(0.032);
    src.connect(bp); bp.connect(g); g.connect(out); src.start();
    var stroke = lfo(0.22, 0.016, g.gain); var sweep = lfo(0.11, 320, bp.frequency);
    entry.cleanup.push(function () { try { src.stop(); stroke.stop(); sweep.stop(); } catch (e) {} });
  }

  function pageTurnOnce(entry, out) {
    if (!entry.alive) return;
    var t = actx.currentTime; var dur = 0.65 + Math.random() * 0.25;
    var src = noise(); src.loop = false;
    var bp = filt('bandpass', 750, 0.9); var g = gn(0);
    src.connect(bp); bp.connect(g); g.connect(out);
    bp.frequency.setValueAtTime(750, t); bp.frequency.exponentialRampToValueAtTime(2300, t + dur * 0.55); bp.frequency.exponentialRampToValueAtTime(1000, t + dur);
    g.gain.setValueAtTime(0, t); g.gain.linearRampToValueAtTime(0.05, t + dur * 0.4); g.gain.linearRampToValueAtTime(0, t + dur);
    src.start(t); src.stop(t + dur + 0.05);
    later(entry, function () { pageTurnOnce(entry, out); }, 5500 + Math.random() * 6000);
  }
  function buildPageturns(entry, out) { later(entry, function () { pageTurnOnce(entry, out); }, 1400); }

  function dropletOnce(entry, out) {
    if (!entry.alive) return;
    var t = actx.currentTime + 0.02;
    var o = actx.createOscillator(); o.type = 'sine';
    var f0 = 820 + Math.random() * 260;
    o.frequency.setValueAtTime(f0, t); o.frequency.exponentialRampToValueAtTime(f0 * 0.52, t + 0.09);
    var g = gn(0); o.connect(g); g.connect(out);
    g.gain.setValueAtTime(0.055, t); g.gain.exponentialRampToValueAtTime(0.001, t + 0.12);
    o.start(t); o.stop(t + 0.14);
    var ring = actx.createOscillator(); ring.type = 'sine'; ring.frequency.value = f0 * 1.9;
    var rg = gn(0); ring.connect(rg); rg.connect(out);
    rg.gain.setValueAtTime(0.012, t + 0.02); rg.gain.exponentialRampToValueAtTime(0.001, t + 0.4);
    ring.start(t + 0.02); ring.stop(t + 0.45);
    later(entry, function () { dropletOnce(entry, out); }, 900 + Math.random() * 2100);
  }
  function buildDroplets(entry, out) { later(entry, function () { dropletOnce(entry, out); }, 500); }

  function buildWhisper(entry, out) {
    // Breathy whisper-like air: filtered noise shaped into soft
    // hushed syllable-like swells. No voice, no words.
    var src = noise(); var bp = filt('bandpass', 1250, 0.9); var g = gn(0.014);
    src.connect(bp); bp.connect(g); g.connect(out); src.start();
    var breath = lfo(0.07, 0.005, g.gain);
    entry.cleanup.push(function () { try { src.stop(); breath.stop(); } catch (e) {} });
    every(entry, function () {
      if (!actx) return;
      var now = actx.currentTime;
      // a hushed phrase: a few quick soft swells, then quiet
      if (Math.random() < 0.42) { g.gain.setTargetAtTime(0.004 + Math.random() * 0.006, now, 0.22); return; }
      var pulses = 2 + Math.floor(Math.random() * 4); var at = now;
      for (var i = 0; i < pulses; i++) {
        var d = 0.14 + Math.random() * 0.16;
        g.gain.setTargetAtTime(0.02 + Math.random() * 0.014, at, 0.05);
        g.gain.setTargetAtTime(0.006, at + d, 0.06);
        bp.frequency.setTargetAtTime(900 + Math.random() * 950, at, 0.05);
        at += d + 0.07 + Math.random() * 0.09;
      }
    }, 1150);
  }

  /* ---------- Dreamy: slow, warm synth-pad sleep sound ----------
     Soft detuned triangle/sine pads through a low, slowly breathing
     lowpass filter. Chords last about 16 seconds each and melt into
     the next over a long 5-second crossfade — no beat, no melody
     up front, just gentle harmonic movement. A faint note an octave
     up shimmers in now and then, very quiet. Fully synthesized. */
  var DREAMY_CHORDS = [
    [130.81, 196.00, 246.94, 329.63],  // Cmaj7:  C3 G3 B3 E4
    [110.00, 164.81, 196.00, 261.63],  // Am7:    A2 E3 G3 C4
    [174.61, 220.00, 261.63, 329.63],  // Fmaj7:  F3 A3 C4 E4
    [146.83, 196.00, 246.94, 293.66],  // Gadd:   D3 G3 B3 D4 (soft, open)
    [130.81, 164.81, 196.00, 293.66],  // Cmaj9:  C3 E3 G3 D4
    [98.00, 146.83, 196.00, 246.94]     // G:      G2 D3 G3 B3, settling low
  ];
  function dreamyPadVoice(entry, dest, freq, t, dur, fade, peak) {
    // two detuned triangles per note — the detune is the warmth
    [-7, 6].forEach(function (cents) {
      var o = actx.createOscillator();
      o.type = 'triangle';
      o.frequency.value = freq;
      o.detune.value = cents;
      var g = gn(0);
      o.connect(g); g.connect(dest);
      g.gain.setValueAtTime(0, t);
      g.gain.linearRampToValueAtTime(peak, t + fade);
      g.gain.setValueAtTime(peak, t + Math.max(fade, dur - fade));
      g.gain.linearRampToValueAtTime(0, t + dur);
      o.start(t); o.stop(t + dur + 0.1);
      entry.cleanup.push(function () { try { o.stop(); } catch (e) {} });
    });
    // a pure sine underneath each note, quieter, for body
    var sub = actx.createOscillator();
    sub.type = 'sine'; sub.frequency.value = freq;
    var sg = gn(0);
    sub.connect(sg); sg.connect(dest);
    sg.gain.setValueAtTime(0, t);
    sg.gain.linearRampToValueAtTime(peak * 0.7, t + fade);
    sg.gain.setValueAtTime(peak * 0.7, t + Math.max(fade, dur - fade));
    sg.gain.linearRampToValueAtTime(0, t + dur);
    sub.start(t); sub.stop(t + dur + 0.1);
    entry.cleanup.push(function () { try { sub.stop(); } catch (e) {} });
  }
  function dreamyChord(entry, dest, idx) {
    if (!entry.alive) return;
    var chord = DREAMY_CHORDS[idx % DREAMY_CHORDS.length];
    var t = actx.currentTime;
    var dur = 16, fade = 5;
    chord.forEach(function (freq) { dreamyPadVoice(entry, dest, freq, t, dur, fade, 0.028); });
    later(entry, function () { dreamyChord(entry, dest, idx + 1); }, (dur - fade) * 1000);
  }
  function dreamyShimmer(entry, dest, idx) {
    if (!entry.alive) return;
    var chord = DREAMY_CHORDS[idx % DREAMY_CHORDS.length];
    var f = chord[Math.floor(Math.random() * chord.length)] * 2;
    var t = actx.currentTime + 0.05;
    var o = actx.createOscillator();
    o.type = 'sine'; o.frequency.value = f;
    var g = gn(0);
    o.connect(g); g.connect(dest);
    g.gain.setValueAtTime(0, t);
    g.gain.linearRampToValueAtTime(0.012, t + 1.6);
    g.gain.linearRampToValueAtTime(0, t + 4.5);
    o.start(t); o.stop(t + 4.6);
    entry.cleanup.push(function () { try { o.stop(); } catch (e) {} });
    later(entry, function () { dreamyShimmer(entry, dest, idx + 1); }, 6000 + Math.random() * 7000);
  }
  function buildDreamy(entry, out) {
    var lp = filt('lowpass', 820);
    var pad = gn(0.95);
    lp.connect(pad); pad.connect(out);
    // the filter breathes very slowly, opening and closing a little
    var breathe = lfo(0.045, 170, lp.frequency);
    entry.cleanup.push(function () { try { breathe.stop(); } catch (e) {} });
    dreamyChord(entry, lp, 0);
    later(entry, function () { dreamyShimmer(entry, lp, 0); }, 3500);
  }

  /* Greensleeves: the traditional melody, played note by
     note on a soft synthesized voice — a warm sine with a
     breath of its octave above, each note swelling in and
     easing out before the next, in the pitched family of
     the bowls and the robot sounds. The tune is centuries
     old and public domain. [frequency, beats] pairs, a
     beat a quarter note; a 0 frequency is a rest. */
  var GREENSLEEVES_BEAT = 0.44;
  var GREENSLEEVES = [
    [440.00, 1], [523.25, 1.5], [587.33, 0.5], [659.25, 1],
    [698.46, 0.5], [659.25, 1.5], [587.33, 0.5], [493.88, 1],
    [392.00, 1.5], [440.00, 0.5], [493.88, 1], [523.25, 0.5],
    [440.00, 1.5], [440.00, 0.5], [415.30, 1], [440.00, 0.5],
    [493.88, 1.5], [415.30, 0.5], [329.63, 2], [0, 2],
    [440.00, 1], [523.25, 1.5], [587.33, 0.5], [659.25, 1],
    [698.46, 0.5], [659.25, 1.5], [587.33, 0.5], [493.88, 1],
    [392.00, 1.5], [440.00, 0.5], [493.88, 1], [523.25, 0.5],
    [440.00, 1.5], [415.30, 0.5], [369.99, 1], [415.30, 0.5],
    [440.00, 2.5], [0, 3]
  ];
  function greensleevesNote(entry, out, when, freq, slotSec) {
    var dur = slotSec * 0.94;
    var o = actx.createOscillator();
    o.type = 'sine'; o.frequency.value = freq;
    var o2 = actx.createOscillator();
    o2.type = 'sine'; o2.frequency.value = freq * 2;
    var g2 = gn(0.14);
    var lp = filt('lowpass', 1500);
    var g = gn(0);
    o.connect(lp); o2.connect(g2); g2.connect(lp);
    lp.connect(g); g.connect(out);
    var peak = 0.05;
    g.gain.setValueAtTime(0, when);
    g.gain.linearRampToValueAtTime(peak, when + Math.min(0.09, dur * 0.3));
    g.gain.setValueAtTime(peak, when + Math.max(0.1, dur - 0.14));
    g.gain.linearRampToValueAtTime(0, when + dur);
    o.start(when); o.stop(when + dur + 0.05);
    o2.start(when); o2.stop(when + dur + 0.05);
  }
  function greensleevesPass(entry, out) {
    if (!entry.alive) return;
    var t = actx.currentTime + 0.06;
    var total = 0;
    GREENSLEEVES.forEach(function (n) {
      var slot = n[1] * GREENSLEEVES_BEAT;
      if (n[0] > 0) greensleevesNote(entry, out, t + total, n[0], slot);
      total += slot;
    });
    later(entry, function () { greensleevesPass(entry, out); }, total * 1000);
  }
  function buildGreensleeves(entry, out) {
    greensleevesPass(entry, out);
  }

  var BUILDERS = {
    thunderstorm: buildThunderstorm,
    rain: function (e, o) { buildRain(e, o, 1); },
    ocean: buildOcean,
    forest: buildForest,
    fireplace: buildFireplace,
    bowls: buildBowls,
    robot: buildRobot,
    cat: buildCat,
    fireplace2: buildFireplace2,
    scifi: buildScifi,
    aquatic: buildAquatic,
    tapping: buildTapping,
    crinkling: buildCrinkling,
    brushing: buildBrushing,
    pageturns: buildPageturns,
    droplets: buildDroplets,
    whisper: buildWhisper,
    dreamy: buildDreamy,
    greensleeves: buildGreensleeves
  };

  var mixLevels = {};
  Object.keys(NAMES).forEach(function (id) { mixLevels[id] = 0.9; });
  ASMR_IDS.forEach(function (id) { mixLevels[id] = 0.8; });

  function startSound(id) {
    if (active[id]) return;
    if (!ensureCtx()) return;
    var g = gn(0);
    if (ASMR_IDS.indexOf(id) !== -1 && asmrBus) g.connect(asmrBus); else g.connect(master);
    var entry = { gain: g, cleanup: [], timers: [], alive: true };
    active[id] = entry;
    try { BUILDERS[id](entry, g); } catch (e) { /* builder failed; tear down */ stopSound(id); return; }
    var t = actx.currentTime;
    g.gain.setValueAtTime(0, t);
    g.gain.linearRampToValueAtTime(mixLevels[id], t + 1.4);
    emitChange();
  }
  function stopSound(id) {
    var entry = active[id];
    if (!entry) return;
    delete active[id];
    entry.alive = false;
    entry.timers.forEach(function (t) { clearTimeout(t); clearInterval(t); });
    var g = entry.gain;
    if (actx) {
      var t = actx.currentTime;
      try {
        g.gain.cancelScheduledValues(t);
        g.gain.setValueAtTime(g.gain.value, t);
        g.gain.linearRampToValueAtTime(0, t + 0.9);
      } catch (e) {}
    }
    setTimeout(function () {
      entry.cleanup.forEach(function (fn) { try { fn(); } catch (e) {} });
      try { g.disconnect(); } catch (e) {}
    }, 1000);
    emitChange();
  }
  function stopAll() {
    Object.keys(active).forEach(stopSound);
    setSleepTimer(0);
  }
  function toggleSound(id) {
    if (active[id]) stopSound(id); else startSound(id);
  }

  /* ---------- Sleep timer (the Space's, minus its DOM) ---------- */
  var timerMinutes = 0;
  var timerDeadline = 0;
  var timerTick = null;
  var fadeTimeout = null;
  function sleepRemainingMs() {
    if (!timerMinutes) return 0;
    var ms = timerDeadline - Date.now();
    return ms > 0 ? ms : 0;
  }
  function setSleepTimer(min) {
    timerMinutes = min;
    if (timerTick) { clearInterval(timerTick); timerTick = null; }
    if (!min) {
      if (api.onSleepTick) { try { api.onSleepTick(0); } catch (e) {} }
      emitChange();
      return;
    }
    timerDeadline = Date.now() + min * 60000;
    function render() {
      var ms = timerDeadline - Date.now();
      if (ms <= 0) {
        clearInterval(timerTick); timerTick = null;
        timerMinutes = 0;
        if (api.onSleepTick) { try { api.onSleepTick(0); } catch (e) {} }
        fadeOutAndStop();
        return;
      }
      if (api.onSleepTick) { try { api.onSleepTick(ms); } catch (e) {} }
    }
    render();
    timerTick = setInterval(render, api.sleepTickMs);
    emitChange();
  }
  function fadeOutAndStop() {
    if (!actx || !master) { stopAll(); return; }
    var t = actx.currentTime;
    var ids = Object.keys(active);
    try {
      master.gain.cancelScheduledValues(t);
      master.gain.setValueAtTime(master.gain.value, t);
      master.gain.linearRampToValueAtTime(0, t + api.sleepFadeSec);
    } catch (e) {}
    if (fadeTimeout) clearTimeout(fadeTimeout);
    fadeTimeout = setTimeout(function () {
      fadeTimeout = null;
      ids.forEach(function (id) { if (active[id]) stopSound(id); });
      if (master) master.gain.value = masterVol * 0.9;
    }, (api.sleepFadeSec + 0.3) * 1000);
  }

  /* ---------- public face ---------- */
  api.start = startSound;
  api.stop = stopSound;
  api.toggle = toggleSound;
  api.stopAll = stopAll;
  api.isActive = function (id) { return !!active[id]; };
  api.activeIds = function () { return Object.keys(active); };
  api.activeNames = function () {
    return Object.keys(active).map(function (id) { return NAMES[id]; });
  };
  api.getMix = function (id) { return mixLevels[id]; };
  api.setMix = function (id, v) {
    if (!(id in mixLevels)) return;
    mixLevels[id] = Math.max(0, Math.min(1, v));
    var entry = active[id];
    if (entry && actx) entry.gain.gain.setTargetAtTime(mixLevels[id], actx.currentTime, 0.1);
  };
  api.getMaster = function () { return masterVol; };
  api.setMaster = function (v) {
    masterVol = Math.max(0, Math.min(1, v));
    if (master && actx) master.gain.setTargetAtTime(masterVol * 0.9, actx.currentTime, 0.05);
  };
  api.echoOn = function () { return echoOn; };
  api.setEcho = function (on) {
    echoOn = !!on;
    if (echoOn) ensureCtx();
    applyEcho();
    emitChange();
  };
  api.toggleEcho = function () { api.setEcho(!echoOn); };
  api.getEchoLevel = function () { return echoLevel; };
  api.setEchoLevel = function (v) {
    echoLevel = Math.max(0, Math.min(1, v));
    if (echoOn) applyEcho();
  };
  api.setSleepTimer = setSleepTimer;
  api.sleepMinutes = function () { return timerMinutes; };
  api.sleepRemainingMs = sleepRemainingMs;
  api.hasContext = function () { return !!actx; };
  /* close(): stop everything now — no fades, no waiting. */
  api.shutdown = function () {
    if (timerTick) { clearInterval(timerTick); timerTick = null; }
    timerMinutes = 0; timerDeadline = 0;
    if (fadeTimeout) { clearTimeout(fadeTimeout); fadeTimeout = null; }
    Object.keys(active).forEach(function (id) {
      var entry = active[id];
      delete active[id];
      entry.alive = false;
      entry.timers.forEach(function (t) { clearTimeout(t); clearInterval(t); });
      entry.cleanup.forEach(function (fn) { try { fn(); } catch (e) {} });
      try { entry.gain.disconnect(); } catch (e) {}
    });
    if (master && actx) {
      try {
        master.gain.cancelScheduledValues(actx.currentTime);
        master.gain.value = masterVol * 0.9;
      } catch (e) {}
    }
    if (actx && actx.suspend) { try { actx.suspend(); } catch (e) {} }
    emitChange();
  };

  return api;
}

module.exports = {
  createEngine: createEngine,
  NAMES: NAMES,
  ASMR_IDS: ASMR_IDS,
  FIREPLACE_IDS: FIREPLACE_IDS,
  FOLK_IDS: FOLK_IDS,
  MAIN_IDS: MAIN_IDS
};
