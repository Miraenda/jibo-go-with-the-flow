'use strict';
/*
 * Go with the Flow — a 5x1 skill for Jibo (v1.2.2).
 *
 * v1.2.2 makes the theme splash remember (Dec 24, 2026):
 * the theme last chosen on the splash is kept in the
 * Knowledge folder alongside the saved mixes, the splash
 * opens standing on that theme (Miraenda the first time),
 * and if nobody taps a card within ten seconds the skill
 * goes in on the remembered theme by itself. Tapping a
 * card still goes straight in, and saves that theme as
 * the remembered one.
 *
 * v1.2.1 adds the Folk folder (Dec 24, 2026): a third
 * folder on the main screen holding traditional tunes —
 * Greensleeves first, synthesized note by note in the
 * engine like every other sound — and gives the two
 * Fireplace sounds their own icon colours each, the way
 * the ASMR sub-sounds have theirs.
 *
 * v1.2.0 adds Miraenda's theme system (Dec 24, 2026): the
 * skill opens on a "Select your theme" splash — Miraenda
 * (the purple family palette), Light and Dark (the
 * ambient-sounds Space's light and dark looks) — and every
 * screen then renders in the chosen theme. The palettes and
 * the per-sound icon colours are the ones sampled from her
 * three look mockups; tiles carry the Space's little icons
 * in tinted squares, a playing tile keeps its icon, the
 * Fireplace sounds wear flame icons inside their folder
 * (the folder tiles keep the folder icon), and each saved
 * mix wears a star in a colour picked when it was saved.
 *
 * Miraenda's ambient-sounds Space, ported to Jibo: every
 * soundscape is live Web Audio synthesis (see engine.js — the
 * Space's own recipes and levels, unchanged; there are no
 * audio files). Sounds layer and mix exactly as in the Space,
 * each with its own level; the Fireplace and ASMR folders
 * open their own screens, and sounds started inside a folder
 * keep playing when you go Back. The ASMR Echo routes only
 * the ASMR sounds through the Space's filtered delay. A sleep
 * timer fades everything out and stops it. The Save button
 * stores the current mix under a name typed on an on-screen
 * keyboard; the Favorites folder holds up to twelve mixes,
 * kept on disk between runs, and plays one back with a tap.
 *
 * The main screen's tiles stand in alphabetical order.
 * Twelve tiles fill a page; the rest spill onto a second
 * page, reached by the Next button in the bottom row (the
 * Favorites tile, once a mix exists, leads page 1 and
 * pushes one more tile over). Four
 * folder screens, a sleep timer slider and a dark pastel
 * orange Quit. Each screen's title
 * is Miraenda's Cinzel wordmark for it (purple with gold trim,
 * art/wordmark-*.png, loaded as a texture like Petal Power's
 * art; the plain text title is the fallback if a texture
 * fails). Buttons are 97px tall, as on
 * Miraenda's other skills. The screen is drawn with PIXI
 * (Jibo's face renderer) on a 1280x720 view, following the
 * Listening Library / Petal Power structure. The audio
 * context is created on the first tap (the first sound
 * started), never at load. ES2015 only (Chrome 53 / Node 6).
 */
const jibo = require('jibo');
const path = require('path');
const fs = require('fs');
const { BeSkill } = require('@be/be-framework');
const engineModule = require('./engine');
const NAMES = engineModule.NAMES;
const ASMR_IDS = engineModule.ASMR_IDS;
const FIREPLACE_IDS = engineModule.FIREPLACE_IDS;
const FOLK_IDS = engineModule.FOLK_IDS;
/* Jibo's PIXI is a runtime global; read it in open(), when the
   face renderer is up — not at module load. */
let PIXI = null;

/* ================= Colours: the three themes =================
 * The palettes are Miraenda's, sampled pixel-by-pixel from her
 * three Go with the Flow look mockups (Dec 24, 2026) — the same
 * values the approved theme mockups were rendered from
 * (build/mockup-work/render_from_refs.py, its PAL dict). The
 * skill opens on the splash standing in the remembered
 * theme (Miraenda the first time); tapping a theme card on
 * the splash restyles every screen. */
const GLYPH_L = { asmr: 0x9060B0, aquatic: 0x2080A0, cat: 0xC070A0,
  dreamy: 0x9080D0, fireplace: 0xE08030, forest: 0x50A050,
  ocean: 0x30A090, rain: 0x4090C0, robot: 0x9080C0,
  scifi: 0x3090B0, bowls: 0xC09020, thunder: 0x7070C0,
  folk: 0x3E9E4F, greensleeves: 0x3E9E4F };
const GLYPH_D = { asmr: 0xC0B0F0, aquatic: 0x70B0E0, cat: 0xE0A0C0,
  dreamy: 0xB0A0E0, fireplace: 0xF0A050, forest: 0x70C080,
  ocean: 0x50C0C0, rain: 0x80C0E0, robot: 0x9090E0,
  scifi: 0x60C0E0, bowls: 0xE0C060, thunder: 0x70B0E0,
  folk: 0x6FD67E, greensleeves: 0x6FD67E };
const TINT_M = { asmr: 0xE8E0E0, aquatic: 0xD8E0E0, cat: 0xF0E0E0,
  dreamy: 0xE8E0E8, fireplace: 0xF8E0D0, forest: 0xE0E8D8,
  ocean: 0xD8E8E0, rain: 0xE0E8E8, robot: 0xE8E0E8,
  scifi: 0xD8E8E0, bowls: 0xF0E8C8, thunder: 0xE8E0E8,
  folk: 0xDFF0DC, greensleeves: 0xDFF0DC };
const TINT_L = { asmr: 0xD8D8E8, aquatic: 0xC8D8E8, cat: 0xE0D8E0,
  dreamy: 0xD8D8E8, fireplace: 0xE0D8D0, forest: 0xD0E0D8,
  ocean: 0xC8E0E0, rain: 0xD0E0E8, robot: 0xD8D8E8,
  scifi: 0xC8E0E8, bowls: 0xE0E0D0, thunder: 0xD0D8E8,
  folk: 0xD4E8D2, greensleeves: 0xD4E8D2 };
const TINT_D = { asmr: 0x303850, aquatic: 0x283850, cat: 0x383848,
  dreamy: 0x303850, fireplace: 0x383830, forest: 0x284038,
  ocean: 0x204048, rain: 0x283850, robot: 0x283850,
  scifi: 0x203850, bowls: 0x384038, thunder: 0x283850,
  folk: 0x223C2A, greensleeves: 0x223C2A };
const ASMR_COL_L = { brushing: 0x7A9E8A, crinkling: 0xC49A3A,
  pageturns: 0x8A7AB8, tapping: 0xB07A8A, droplets: 0x5A9EC4,
  whisper: 0x9080D0 };
const ASMR_COL_D = { brushing: 0xA3CBB5, crinkling: 0xE8C96A,
  pageturns: 0xB8A8E0, tapping: 0xE0A3B5, droplets: 0x8EC8EE,
  whisper: 0xD8B8D0 };
/* The Fireplace sounds' own icon colours, one per sound
   like the ASMR sub-sounds' (Miraenda, Dec 24, 2026):
   Fireplace keeps the fireplace orange, Fireplace II takes
   a warm gold. New fireplaces get their own entries here. */
const FP_COL_L = { fireplace: 0xE08030, fireplace2: 0xC9A227 };
const FP_COL_D = { fireplace: 0xF0A050, fireplace2: 0xE8C96A };

const THEMES = {
  miraenda: {
    bgTop: 0xF3EAF9, bgBot: 0xF3EAF9, blobTl: 0xECDDF8, blobBr: 0xEFE3E4,
    tile: 0xD6EAF8, border: 0xC9A227, name: 0x2E103F, muted: 0x786684,
    quit: 0xD98A44, quitT: 0xFAF0D7, quitB: null,
    stop: 0xFFFFFF, stopT: 0x2E103F, stopB: 0xD8C9A8,
    save: 0x6A1B9A, saveT: 0xFAF0D7, back: 0x6A1B9A, backT: 0xFAF0D7,
    track: 0xCBB8E8, knob: 0xC9A227, filled: 0xC9A227,
    playFill: 0x6A1B9A, playName: 0xFAF0D7, playLabel: 0xC9A227,
    volTrack: 0xCBB8E8, volFill: 0xC9A227, volKnob: 0xC9A227,
    echo: 0xC9A227, echoT: 0x2E103F,
    del: 0xFFFFFF, delT: 0x786684, delB: 0xD8C9A8,
    panel: 0xFFFAF0, panelB: 0xC9A227, key: 0xFFFFFF, keyB: 0xD8C9A8,
    input: 0xFFFFFF, veil: 0x9D8BA9, veilA: 185, rule: 0xC9A227,
    deep: 0x43105F, goldDeep: 0x9A7B14, folder: 0xFAD0BD,
    splashCard: 0xFFFAF0,
    glyph: GLYPH_L, tint: TINT_M, asmr: ASMR_COL_L, fp: FP_COL_L
  },
  light: {
    bgTop: 0xDFE7EE, bgBot: 0xCDD9E4, blobTl: 0xE6EDF3, blobBr: 0xC3D2DF,
    tile: 0xF4F7FA, border: 0xB9C8D6, name: 0x1C2836, muted: 0x667789,
    quit: 0xF4F7FA, quitT: 0x1C2836, quitB: 0xB9C8D6,
    stop: 0xB03A2E, stopT: 0xFFFFFF, stopB: null,
    save: 0x1C2836, saveT: 0xFFFFFF, back: 0x1C2836, backT: 0xFFFFFF,
    track: 0xB9C8D6, knob: 0x1C2836, filled: 0x1C2836,
    playFill: 0x1C2836, playName: 0xFFFFFF, playLabel: null,
    volTrack: 0xB9C8D6, volFill: null, volKnob: null,
    echo: 0x1C2836, echoT: 0xFFFFFF,
    del: 0xF4F7FA, delT: 0x667789, delB: 0xB9C8D6,
    panel: 0xF4F7FA, panelB: 0xB9C8D6, key: 0xFFFFFF, keyB: 0xB9C8D6,
    input: 0xFFFFFF, veil: 0x1C2836, veilA: 95, rule: 0xB9C8D6,
    deep: 0x1C2836, goldDeep: 0x1C2836, folder: 0xF4F7FA,
    splashCard: 0xF4F7FA,
    glyph: GLYPH_L, tint: TINT_L, asmr: ASMR_COL_L, fp: FP_COL_L
  },
  dark: {
    bgTop: 0x0B131F, bgBot: 0x080D13, blobTl: 0x101A29, blobBr: 0x0D1622,
    tile: 0x17222F, border: 0x2E4257, name: 0xE7EEF6, muted: 0x8C9EB0,
    quit: 0x17222F, quitT: 0xE7EEF6, quitB: 0x2E4257,
    stop: 0xB03A2E, stopT: 0xFFFFFF, stopB: null,
    save: 0x2E4257, saveT: 0xFFFFFF, back: 0x2E4257, backT: 0xFFFFFF,
    track: 0x2E4257, knob: 0xE7EEF6, filled: 0xE7EEF6,
    playFill: 0x2E4257, playName: 0xE7EEF6, playLabel: null,
    volTrack: 0x17222F, volFill: null, volKnob: null,
    echo: 0x2E4257, echoT: 0xFFFFFF,
    del: 0x17222F, delT: 0x8C9EB0, delB: 0x2E4257,
    panel: 0x1E2C3D, panelB: 0x2E4257, key: 0x17222F, keyB: 0x2E4257,
    input: 0x17222F, veil: 0x080D15, veilA: 160, rule: 0x8C9EB0,
    deep: 0xE7EEF6, goldDeep: 0xE7EEF6, folder: 0x17222F,
    splashCard: 0x17222F,
    glyph: GLYPH_D, tint: TINT_D, asmr: ASMR_COL_D, fp: FP_COL_D
  }
};
const THEME_ORDER = ['miraenda', 'light', 'dark'];
const THEME_LABELS = { miraenda: 'Miraenda', light: 'Light', dark: 'Dark' };
/* the splash heading is gold on every background, and the
   Miraenda card's label is her usual purple (the approved
   splash mockups) */
const SPLASH_GOLD = 0xC9A227, SPLASH_MIRAENDA_LABEL = 0x6A1B9A;
/* a saved mix's star colour: picked at random from this
   palette (the themes' own icon hues) at the moment the mix
   is saved — excluding the colours used by the other mixes
   on the same Favorites page, so two stars on one page never
   share a colour while unused colours remain (a colour used
   on another page may be used again) — and stored with the
   mix from then on */
const STAR_COLORS = [0xC9A227, 0x9060B0, 0x2080A0, 0xC070A0, 0x9080D0,
  0xE08030, 0x50A050, 0x30A090, 0x4090C0, 0x9080C0, 0x3090B0, 0xC09020];

/* the current theme and the family-palette aliases the
   screens were written against, refreshed by applyTheme() */
let themeName = 'miraenda';
let T = THEMES.miraenda;
let PURPLE = 0x6A1B9A, PURPLE_DEEP = 0x43105F, PURPLE_MID = 0x8E44AD;
let GOLD = 0xC9A227, GOLD_DEEP = 0x9A7B14;
let BG = 0xF3EAF9, CREAM = 0xFAF0D7, PAPER = 0xFFFAF0;
let INK = 0x2E103F, DIM = 0x6D5A7A;
let LILAC = 0xEAD9FB, LILAC_DIM = 0xD9C2F2;
let BLUE = 0xD6EAF8, PEACH = 0xFAD0BD;
let QUIT_ORANGE = 0xD98A44;
function applyTheme(name) {
  if (!THEMES[name]) return;
  themeName = name;
  T = THEMES[name];
  PURPLE = T.save; PURPLE_DEEP = T.deep; PURPLE_MID = T.save;
  GOLD = T.border; GOLD_DEEP = T.goldDeep;
  BG = T.bgTop; CREAM = T.saveT; PAPER = T.panel;
  INK = T.name; DIM = T.muted;
  BLUE = T.tile; PEACH = T.folder;
  QUIT_ORANGE = T.quit;
}
/* fg blended over bg by a (0..1 of fg) — the mockups' tint mix */
function blendHex(fg, bg, a) {
  const r = Math.round(((fg >> 16) & 255) * a + ((bg >> 16) & 255) * (1 - a));
  const g = Math.round(((fg >> 8) & 255) * a + ((bg >> 8) & 255) * (1 - a));
  const b = Math.round((fg & 255) * a + (bg & 255) * (1 - a));
  return (r << 16) | (g << 8) | b;
}
const FONT_HEAD = 'Proxima Nova Soft', FONT_BODY = 'Proxima Nova';
const FONT_SERIF = 'Georgia, "Times New Roman", serif';
const FONT_CINZEL = 'Cinzel, Georgia, "Times New Roman", serif';

const W = 1280, H = 720;
const BTN_H = 97;

/* Saved mixes persist as JSON in the skill's Knowledge
   folder (the Petal Power pattern), capped at twelve. */
const MAX_MIXES = 12;
const MAX_NAME_LEN = 24;
const SAVE_DIR = '/opt/jibo/Knowledge/go-with-the-flow';
const SAVE_FILE = SAVE_DIR + '/saved.json';
const THEME_FILE = SAVE_DIR + '/theme.json';
/* how long the theme splash waits for a tap before going
   in on the remembered theme (Miraenda, Dec 24, 2026) */
const SPLASH_TIMEOUT_MS = 10000;

/* ================= Small helpers ================= */
function makeText(str, size, color, opts) {
  opts = opts || {};
  const style = { fontFamily: opts.font || FONT_HEAD, fontSize: size, fill: color,
    fontWeight: opts.weight || 'bold', align: opts.align || 'center' };
  if (opts.wrap) { style.wordWrap = true; style.wordWrapWidth = opts.wrap; }
  if (opts.lineHeight) style.lineHeight = opts.lineHeight;
  const t = new PIXI.Text(str, style);
  t.anchor.set(0.5, 0.5);
  return t;
}
function roundRect(g, x, y, w, h, r) { g.drawRoundedRect(x, y, w, h, r); return g; }
function clearLayer(layer) {
  while (layer.children.length) layer.removeChild(layer.children[0]);
}
function fmtCountdown(ms) {
  if (!ms || ms <= 0) return '';
  const s = Math.ceil(ms / 1000);
  const m = Math.floor(s / 60);
  const r = s % 60;
  return m + ':' + (r < 10 ? '0' : '') + r;
}
/* Saved mixes are kept in alphabetical order by name
   (case-insensitive), on load and on every save, so the
   Favorites screen always shows them sorted. Returns a new
   array; the mix objects themselves are shared, so a
   selection held elsewhere stays valid. */
function sortMixes(mixes) {
  return mixes.slice().sort(function (a, b) {
    const an = (a.name || '').toLowerCase();
    const bn = (b.name || '').toLowerCase();
    if (an < bn) return -1;
    if (an > bn) return 1;
    return 0;
  });
}

/* ================= Tile icons =================
 * The Space's little icons, drawn as line glyphs in a tinted
 * square at a tile's left (the look of Miraenda's three look
 * mockups, whose renderer — build/mockup-work/
 * render_from_refs.py — carries the same drawings). Glyph
 * coordinates live in a ~44px box centred on the origin and
 * are scaled to the square. Folder tiles always wear the
 * folder glyph; the Fireplace SOUNDS wear flames (Fireplace
 * II's over crossed logs, as in the Space), each in its own
 * colour from the theme's fireplace table; Greensleeves
 * wears an eighth note in green; a saved mix
 * wears a star in its own stored colour. */
const GLYPH_KEY = { thunderstorm: 'thunder', rain: 'rain', ocean: 'ocean',
  forest: 'forest', fireplace: 'fireplace', fireplace2: 'fireplace',
  bowls: 'bowls', robot: 'robot', cat: 'cat', scifi: 'scifi',
  aquatic: 'aquatic', dreamy: 'dreamy', greensleeves: 'greensleeves' };
const ASMR_KEY = { brushing: 'brushing', crinkling: 'crinkling',
  pageturns: 'pageturns', tapping: 'tapping', droplets: 'droplets',
  whisper: 'whisper' };
/* the Fireplace sounds draw their icon colour from the
   theme's per-sound fireplace table (T.fp), not the shared
   glyph table — each fireplace its own colour */
const FIREPLACE_KEY = { fireplace: 'fireplace', fireplace2: 'fireplace2' };
const SOUND_ICON = { thunderstorm: 'storm', rain: 'rain', ocean: 'waves',
  forest: 'tree', fireplace: 'flame', fireplace2: 'flame_logs',
  bowls: 'bowl', robot: 'robot', cat: 'cat', scifi: 'ufo',
  aquatic: 'fish', dreamy: 'moon', brushing: 'brush',
  crinkling: 'zigzag', pageturns: 'page', tapping: 'tapping',
  droplets: 'droplet', whisper: 'whisper', greensleeves: 'note' };

function drawGlyph(g, icon, color, s, squareFill) {
  function P(pts, close) {
    g.moveTo(pts[0][0] * s, pts[0][1] * s);
    for (let i = 1; i < pts.length; i++) g.lineTo(pts[i][0] * s, pts[i][1] * s);
    if (close) g.closePath();
  }
  function L(x1, y1, x2, y2) { g.moveTo(x1 * s, y1 * s); g.lineTo(x2 * s, y2 * s); }
  function E(cx, cy, rx, ry, fill) {
    if (fill) g.beginFill(color);
    g.drawEllipse(cx * s, cy * s, rx * s, ry * s);
    if (fill) g.endFill();
  }
  function A(cx, cy, r, a0, a1) { g.arc(cx * s, cy * s, r * s, a0, a1, false); }
  g.lineStyle(3 * s, color, 1);
  switch (icon) {
    case 'folder':
      roundRect(g, -19 * s, -13 * s, 38 * s, 28 * s, 4 * s);
      L(-19, -13, -8, -13); L(-8, -19, 3, -19); L(3, -19, 19, -19);
      break;
    case 'fish': {
      const pts = [];
      for (let a = 0; a <= 360; a += 15) {
        const rad = a * Math.PI / 180;
        pts.push([16 * Math.cos(rad), 9 * Math.sin(rad)]);
      }
      P(pts, false);
      L(-14, 0, -21, -8); L(-14, 0, -21, 8);
      E(9, -1, 2, 2, true);
      break;
    }
    case 'cat':
      E(0, 4, 13, 13, false);
      P([[-12, -6], [-12, -18], [-3, -11]], true);
      P([[12, -6], [12, -18], [3, -11]], true);
      E(-4.5, 2.5, 1.5, 1.5, true); E(4.5, 2.5, 1.5, 1.5, true);
      P([[-2, 7], [2, 7], [0, 10]], true);
      break;
    case 'moon':
      g.beginFill(color); g.drawCircle(0, 0, 14 * s); g.endFill();
      g.beginFill(squareFill); g.drawEllipse(9 * s, -5 * s, 13 * s, 15 * s); g.endFill();
      g.beginFill(color);
      P([[11, -16], [13, -11], [18, -9], [13, -7], [11, -2], [9, -7], [4, -9], [9, -11]], true);
      g.endFill();
      break;
    case 'tree':
      P([[0, -19], [11, -4], [5, -4], [14, 9], [-14, 9], [-5, -4], [-11, -4]], true);
      L(0, 9, 0, 18);
      break;
    case 'waves':
      [-7, 5].forEach(function (yy) {
        const pts = [];
        for (let i = 0; i <= 40; i += 4) {
          pts.push([-20 + i, yy + 4 * Math.sin(i / 40 * 2 * Math.PI)]);
        }
        P(pts, false);
      });
      break;
    case 'rain':
      A(-7, 1, 9, Math.PI * 0.5, Math.PI * 1.65);
      A(3, -3, 10, Math.PI, Math.PI * 2);
      L(-13, 9, 13, 9);
      [-9, 0, 9].forEach(function (dx) { L(dx, 10, dx - 3, 17); });
      break;
    case 'robot':
      roundRect(g, -14 * s, -6 * s, 28 * s, 22 * s, 5 * s);
      L(0, -6, 0, -14); E(0, -16, 2, 2, true);
      E(-5.5, 4.5, 1.5, 1.5, true); E(5.5, 4.5, 1.5, 1.5, true);
      L(-5, 11, 5, 11);
      break;
    case 'ufo':
      A(0, -6, 8, Math.PI, Math.PI * 2);
      L(-8, -6, 8, -6);
      A(0, 1, 19, 0, Math.PI);
      [-8, 0, 8].forEach(function (dx) { E(dx, 3, 2, 2, true); });
      break;
    case 'bowl':
      A(0, 4, 17, 0, Math.PI);
      L(-17, 4, 17, 4); L(8, -6, 18, -15); E(18.5, -15.5, 2.5, 2.5, true);
      break;
    case 'storm':
      A(-7, -6, 9, Math.PI * 0.5, Math.PI * 1.65);
      A(3, -10, 10, Math.PI, Math.PI * 2);
      L(-13, 4, 13, 4);
      g.beginFill(color);
      P([[3, 7], [-3, 15], [1, 15], [-2, 21], [6, 12], [2, 12]], true);
      g.endFill();
      break;
    case 'flame':
      P([[0, -20], [6, -8], [12, -2], [12, 8], [7, 16], [0, 19], [-7, 16],
        [-12, 8], [-11, -2], [-5, -8], [-2, -14]], true);
      E(0, 9.5, 4, 5.5, true);
      break;
    case 'flame_logs':
      P([[0, -21], [5, -11], [10, -6], [10, 2], [6, 8], [0, 10], [-6, 8],
        [-10, 2], [-9, -6], [-4, -11], [-2, -16]], true);
      L(-14, 15, 14, 10); L(-13, 10, 13, 15);
      break;
    case 'star': {
      const pts = [];
      for (let i = 0; i < 10; i++) {
        const r = i % 2 === 0 ? 17 : 7;
        const a = -Math.PI / 2 + i * Math.PI / 5;
        pts.push([r * Math.cos(a), r * Math.sin(a)]);
      }
      P(pts, true);
      break;
    }
    case 'note':
      /* an eighth note (Greensleeves, and the Folk tunes to
         come): a filled head, its stem, and a filled flag */
      g.beginFill(color);
      E(-5, 11, 7.5, 5.5, false);
      g.endFill();
      L(2, 10, 2, -15);
      g.beginFill(color);
      P([[2, -15], [10, -11], [11, -4], [2.5, -8.5]], true);
      g.endFill();
      break;
    case 'brush':
      [-11, 0, 11].forEach(function (dx) {
        L(dx, -16, dx, 4); L(dx, 8, dx - 3, 17); L(dx, 8, dx + 3, 17);
      });
      break;
    case 'zigzag':
      [-8, 4].forEach(function (yy) {
        const pts = [];
        for (let i = 0; i < 5; i++) pts.push([-18 + i * 9, yy + (i % 2 ? 6 : -6)]);
        P(pts, false);
      });
      break;
    case 'page':
      P([[0, -12], [-17, -16], [-17, 13], [0, 17]], true);
      P([[0, -12], [17, -16], [17, 13], [0, 17]], true);
      L(0, -12, 0, 17);
      break;
    case 'tapping':
      [-12, 0, 12].forEach(function (dx) {
        E(dx, 9, 3, 3, true);
        A(dx, -3, 9, Math.PI * 1.1, Math.PI * 1.9);
      });
      break;
    case 'droplet': {
      const pts = [];
      for (let a = 0; a < 360; a += 15) {
        const rad = a * Math.PI / 180;
        pts.push([11 * Math.sin(rad) * (1 - 0.35 * Math.cos(rad)),
          4 - 13 * Math.cos(rad)]);
      }
      P(pts, true);
      L(0, -17, 0, -8);
      break;
    }
    case 'whisper':
      [7, 13, 19].forEach(function (r) { A(0, 0, r, -0.9, 0.9); });
      E(-11, 0, 3, 3, true);
      break;
  }
}

/* Shrink a text object to fit a width (the mockup renderer
   shrinks the font the same way); a no-op where the text
   already fits or its width is unknown. */
function fitWidth(t, availW) {
  if (t && t.width && availW > 0 && t.width > availW) {
    const k = availW / t.width;
    t.scale.set(k, k);
  }
}

/* An icon in its tinted square, drawn into a tile container
   at the square's left position (tile-local coordinates). */
function tileIcon(c, icon, glyphColor, tintColor, sq, sx) {
  const g = new PIXI.Graphics();
  g.beginFill(tintColor);
  roundRect(g, sx, -sq / 2, sq, sq, 14); g.endFill();
  c.addChild(g);
  const ig = new PIXI.Graphics();
  ig.position.set(sx + sq / 2, 0);
  drawGlyph(ig, icon, glyphColor, sq / 68, tintColor);
  c.addChild(ig);
}

/* ================= The skill ================= */
class GoWithTheFlow extends BeSkill {
  constructor() {
    super(...arguments);
    this.closed = false;
    this.screen = 'main'; /* 'main' | 'fireplace' | 'asmr' | 'folk' | 'saved' | 'savename' */
    this.mainPage = 1; /* the main screen's page: 1 | 2 (the
       tiles past the twelfth live on page 2) */
    this.engine = engineModule.createEngine();
    const self = this;
    this.engine.onChange = function () {
      if (!self.closed && self.mainLayer) self.buildScreen(self.screen);
    };
    this.engine.onSleepTick = function (ms) { self.updateSleepTexts(ms); };
    /* layers */
    this.bgG = null;
    this.mainLayer = null; this.fireplaceLayer = null; this.asmrLayer = null;
    this.folkLayer = null;
    this.savedLayer = null; this.nameLayer = null;
    this.splashLayer = null;
    /* the theme the splash itself is standing on — the one
       remembered from last time (Miraenda until a theme has
       been chosen and saved); a theme is only chosen by
       tapping a card there, or by the splash's ten-second
       wait running out on the remembered theme */
    this.splashBg = 'miraenda';
    this.rememberedTheme = 'miraenda';
    /* the splash's auto-launch timer, running while the
       splash is up; splashTimeoutMs is the ten seconds, a
       field so the smoke test can shorten the wait */
    this.splashTimer = null;
    this.splashTimeoutMs = SPLASH_TIMEOUT_MS;
    /* wordmark textures, keyed 'main' | 'fireplace' | 'asmr'
       | 'folk' | 'saved'; null until loadWordmarks()
       finishes (or fails — the header then falls back to
       the plain text title) */
    this.wordmarkTextures = null;
    /* text objects the sleep tick keeps current (rebuilt per screen) */
    this.tickTexts = [];
    /* saved mixes (loaded from disk in open()), the one-shot
       status notice the header shows once, and the name being
       typed on the save-name keyboard */
    this.savedMixes = [];
    this.selectedMix = null;
    this.notice = null;
    this.nameText = '';
  }

  open(result) {
    const self = this;
    this.closed = false;
    /* every launch starts on the splash, standing in the
       theme remembered from last time (Miraenda until one
       has been chosen) until a card is tapped */
    this.loadRememberedTheme();
    applyTheme(this.rememberedTheme);
    this.splashBg = this.rememberedTheme;
    this.loadSavedMixes();
    if (this.view) return; /* already open (framework refresh) */
    PIXI = global.PIXI;
    const views = jibo.face && jibo.face.views;
    if (!views || !views.createView || !views.changeView || !PIXI) {
      this.exit({ noElementsOfSurprise: true });
      return;
    }
    this.view = views.createView('View', {
      viewConfig: { type: 'View', id: 'go-with-the-flow', category: 'gui', ignoreSwipeDown: true, transitionStageOnly: true },
      componentConfigs: []
    });
    if (!this.view) { this.exit({ noElementsOfSurprise: true }); return; }
    try { this.view.viewStateStacked = true; } catch (e) {}
    this.view.addAction(views.ActionData.CALLBACK, { callback: function () {
      self.exit({ noElementsOfSurprise: true });
    } }, true, false, views.GESTURE.SWIPE_DOWN);
    views.changeView({ addView: this.view, transitionOpen: views.TRANSITION.IN, transitionClose: views.TRANSITION.OUT },
      function () {},
      function () {},
      function () {
        if (self.closed) return;
        self.buildStage();
        self.loadWordmarks(function () {
          if (self.closed) return;
          self.showScreen('splash');
        });
      });
  }

  close(done) {
    this.closed = true;
    this.stopSplashTimer();
    try { this.engine.shutdown(); } catch (e) {}
    const finish = function () { done(); };
    this.view = null;
    try {
      jibo.face.views.changeView({ removeAll: true, leaveEmpty: true }, finish, finish);
    } catch (e) { finish(); }
  }

  quitSkill() { this.exit({ noElementsOfSurprise: true }); }

  /* ---------- wordmark textures ---------- */
  /* Asset URI for a package file, the Petal Power way:
     PathUtils against the asset pack, file:// as fallback. */
  res(rel) {
    try { return jibo.utils.PathUtils.getAssetUri(rel, this.assetPack); }
    catch (e) { return 'file://' + path.join(__dirname, rel); }
  }

  /* Load the five Cinzel wordmarks (art/wordmark-*.png).
     Guarded throughout: no loader, a loader error, or a
     missing texture just leaves that screen on its text
     title. done() runs exactly once, even if the loader
     never calls back (a 3s safety net). */
  loadWordmarks(done) {
    const self = this;
    let finished = false;
    const finish = function () { if (!finished) { finished = true; done(); } };
    this.wordmarkTextures = {};
    let loader = null;
    try {
      if (PIXI && PIXI.loaders && PIXI.loaders.Loader) loader = new PIXI.loaders.Loader();
    } catch (e) { loader = null; }
    if (!loader) { finish(); return; }
    try {
      loader.add('main', this.res('art/wordmark-go-with-the-flow.png'));
      loader.add('fireplace', this.res('art/wordmark-fireplace.png'));
      loader.add('asmr', this.res('art/wordmark-asmr.png'));
      loader.add('folk', this.res('art/wordmark-folk.png'));
      loader.add('saved', this.res('art/wordmark-saved.png'));
      loader.add('wave', this.res('art/wave-mark.png'));
      loader.load(function (l, resources) {
        try {
          Object.keys(resources || {}).forEach(function (k) {
            const r = resources[k];
            if (r && r.texture) self.wordmarkTextures[k] = r.texture;
          });
        } catch (e) {}
        finish();
      });
    } catch (e) { finish(); return; }
    setTimeout(finish, 3000);
  }

  /* ---------- stage + shared drawing ---------- */
  buildStage() {
    const stage = this.view.stage;
    this.bgG = new PIXI.Graphics();
    stage.addChild(this.bgG);
    this.drawBackground();
    const mk = function () { const c = new PIXI.Container(); stage.addChild(c); return c; };
    this.mainLayer = mk();
    this.fireplaceLayer = mk();
    this.asmrLayer = mk();
    this.folkLayer = mk();
    this.savedLayer = mk();
    this.nameLayer = mk();
    this.splashLayer = mk();
  }

  /* The theme's background: its top-to-bottom gradient with
     the two soft colour blobs of the look mockups. While the
     splash is up, the background is the splash's own theme. */
  drawBackground() {
    if (!this.bgG) return;
    const g = this.bgG;
    const th = this.screen === 'splash' ? THEMES[this.splashBg] : T;
    g.clear();
    const BANDS = 36;
    for (let i = 0; i < BANDS; i++) {
      g.beginFill(blendHex(th.bgBot, th.bgTop, i / (BANDS - 1)));
      g.drawRect(0, Math.floor(i * H / BANDS), W, Math.ceil(H / BANDS) + 1);
      g.endFill();
    }
    g.beginFill(th.blobTl, 0.5); g.drawCircle(80, 40, 340); g.endFill();
    g.beginFill(th.blobBr, 0.5); g.drawCircle(1140, 650, 280); g.endFill();
  }

  showScreen(name) {
    if (name !== 'saved') this.selectedMix = null;
    this.screen = name;
    this.drawBackground();
    this.buildScreen(name);
    const map = { main: this.mainLayer, fireplace: this.fireplaceLayer, asmr: this.asmrLayer,
      folk: this.folkLayer, saved: this.savedLayer, savename: this.nameLayer, splash: this.splashLayer };
    Object.keys(map).forEach(function (k) { if (map[k]) map[k].visible = (k === name); });
    /* the name popup floats over the main screen, dimmed */
    if (name === 'savename' && this.mainLayer) this.mainLayer.visible = true;
    /* the splash's ten-second wait runs only while the
       splash is the screen showing */
    if (name === 'splash') this.startSplashTimer();
    else this.stopSplashTimer();
  }

  buildScreen(name) {
    if (name === 'main') this.buildMain();
    else if (name === 'fireplace') this.buildFireplace();
    else if (name === 'asmr') this.buildAsmr();
    else if (name === 'folk') this.buildFolk();
    else if (name === 'saved') this.buildSaved();
    else if (name === 'savename') this.buildSaveName();
    else if (name === 'splash') this.buildSplash();
  }

  /* ---------- the theme splash ---------- */
  /* Shown when the skill starts: the wordmark, "Select your
     theme" in gold, and the three theme cards, each with a
     little preview of its own look. The splash stands on
     the remembered theme. Tapping a card goes straight
     into the skill in that theme and saves it as the
     remembered one; with no tap within ten seconds the
     skill goes in on the remembered theme by itself. */
  selectTheme(name) {
    this.stopSplashTimer();
    if (THEMES[name]) {
      this.rememberedTheme = name;
      this.persistRememberedTheme();
    }
    applyTheme(name);
    this.showScreen('main');
  }

  /* The splash's ten-second wait: when it runs out with
     the splash still up, the skill enters on the
     remembered theme, exactly as if that card was tapped. */
  startSplashTimer() {
    const self = this;
    this.stopSplashTimer();
    this.splashTimer = setTimeout(function () {
      self.splashTimer = null;
      if (self.closed || self.screen !== 'splash') return;
      self.selectTheme(self.rememberedTheme);
    }, this.splashTimeoutMs);
  }

  stopSplashTimer() {
    if (this.splashTimer) {
      clearTimeout(this.splashTimer);
      this.splashTimer = null;
    }
  }

  /* One card's mini preview: a tiny home screen in the
     card's own theme — a playing block, plain tiles, and a
     bottom row, in that theme's colours. */
  splashMini(layer, cp, x, y, w, h, key) {
    const g = new PIXI.Graphics();
    g.lineStyle(2, cp.border, 1);
    g.beginFill(cp.bgBot); roundRect(g, x, y, w, h, 12); g.endFill();
    layer.addChild(g);
    const tw = (w - 30) / 2;
    const peach = 0xF0D0B0;
    const blocks = key === 'miraenda'
      ? [cp.playFill, cp.tile, peach, cp.tile, cp.save, cp.quit]
      : [cp.playFill, cp.tile, cp.tile, cp.tile, cp.stop, cp.save];
    for (let i = 0; i < blocks.length; i++) {
      const bx = x + 10 + (i % 2) * (tw + 10);
      const by = y + 12 + Math.floor(i / 2) * 64;
      const b = new PIXI.Graphics();
      b.lineStyle(1, cp.border, 1);
      b.beginFill(blocks[i]); roundRect(b, bx, by, tw, 54, 8); b.endFill();
      layer.addChild(b);
    }
  }

  buildSplash() {
    const layer = this.splashLayer;
    if (!layer) return;
    clearLayer(layer);
    const self = this;
    /* the wordmark (the skill's own art, as on the home
       screen), or the text title if the texture is missing */
    const tex = this.wordmarkTextures ? this.wordmarkTextures.main : null;
    let drew = false;
    if (tex && tex.width && tex.height) {
      try {
        const sc = Math.min(900 / tex.width, 78 / tex.height);
        const spr = new PIXI.Sprite(tex);
        spr.anchor.set(0.5, 0.5);
        spr.scale.set(sc, sc);
        spr.position.set(640, 81);
        layer.addChild(spr);
        drew = true;
      } catch (e) { drew = false; }
    }
    if (!drew) {
      const t = makeText('Go with the Flow', 56, T.name, { font: FONT_SERIF, weight: 'normal' });
      t.position.set(640, 81);
      layer.addChild(t);
    }
    const heading = makeText('Select your theme', 34, SPLASH_GOLD, {});
    heading.position.set(640, 195);
    layer.addChild(heading);
    THEME_ORDER.forEach(function (key, i) {
      const cp = THEMES[key];
      const x = 64 + i * 396;
      const cardFill = key === 'dark' ? cp.tile : cp.panel;
      const card = new PIXI.Container();
      card.position.set(x + 180, 435);
      const g = new PIXI.Graphics();
      g.lineStyle(2, cp.border, 1);
      g.beginFill(cardFill); roundRect(g, -180, -165, 360, 330, 18); g.endFill();
      card.addChild(g);
      const label = makeText(THEME_LABELS[key], 28,
        key === 'miraenda' ? SPLASH_MIRAENDA_LABEL : cp.name, {});
      label.position.set(0, -127);
      card.addChild(label);
      card.interactive = true; card.buttonMode = true;
      card.hitArea = new PIXI.Rectangle(-180, -165, 360, 330);
      card.on('pointerdown', function () { card.scale.set(0.97, 0.97); });
      card.on('pointerup', function () { card.scale.set(1, 1); });
      card.on('pointerupoutside', function () { card.scale.set(1, 1); });
      card.on('pointertap', function () { self.selectTheme(key); });
      layer.addChild(card);
      self.splashMini(layer, cp, x + 28, 345, 304, 215, key);
    });
  }

  /* Screen furniture shared by all three screens: the title
     (Miraenda's Cinzel wordmark as a sprite, centred at the
     top and scaled into the header band — maxW wide, at most
     80px tall, proportions kept; the plain text title if the
     texture is missing), the gold rule under it, the
     now-playing line, and the sleep countdown at the top
     right (kept current by the engine's sleep tick). */
  header(layer, title, wordmarkKey, maxW, statusOverride) {
    /* the Cinzel wordmark art is the Miraenda theme's header;
       Light and Dark carry the title as text, as in their
       look mockups (a serif title on the home screen, Cinzel
       on the folder screens) */
    const tex = (themeName === 'miraenda' && this.wordmarkTextures && wordmarkKey)
      ? this.wordmarkTextures[wordmarkKey] : null;
    let drewWordmark = false;
    if (tex && tex.width && tex.height) {
      try {
        const sc = Math.min(maxW / tex.width, 62 / tex.height);
        const wmW = tex.width * sc;
        /* the main page also carries the wave mark at the
           start of the wordmark, the pair centred together */
        const waveTex = (wordmarkKey === 'main' && this.wordmarkTextures)
          ? this.wordmarkTextures.wave : null;
        let waveW = 0;
        if (waveTex && waveTex.width && waveTex.height) waveW = waveTex.width * (74 / waveTex.height);
        const total = (waveW ? waveW + 16 : 0) + wmW;
        let cx = 640 - total / 2;
        if (waveW) {
          const wspr = new PIXI.Sprite(waveTex);
          const wsc = 74 / waveTex.height;
          wspr.anchor.set(0.5, 0.5);
          wspr.scale.set(wsc, wsc);
          wspr.position.set(cx + waveW / 2, 84);
          layer.addChild(wspr);
          cx += waveW + 16;
        }
        const spr = new PIXI.Sprite(tex);
        spr.anchor.set(0.5, 0.5);
        spr.scale.set(sc, sc);
        spr.position.set(cx + wmW / 2, 84);
        layer.addChild(spr);
        drewWordmark = true;
      } catch (e) { drewWordmark = false; }
    }
    if (!drewWordmark) {
      if (themeName !== 'miraenda' && wordmarkKey === 'main') {
        /* the Light/Dark home title: the wave bars and a
           serif title, the pair centred together */
        const bars = [[2, 24, 14, 0xC47B3A], [13, 16, 30, 0xE09A4E],
          [24, 8, 46, 0xF2A65E], [35, 14, 34, 0xE8C96A],
          [46, 20, 22, 0xCBB98A], [57, 24, 14, 0xA8A29A],
          [68, 27, 8, 0x8A8A8A]];
        const measure = makeText(title, 60, T.name, { font: FONT_SERIF, weight: 'normal' });
        const tw = measure.width || 430;
        let bx = 640 - (74 + 11 + tw) / 2;
        const bg2 = new PIXI.Graphics();
        bars.forEach(function (b) {
          bg2.beginFill(b[3]);
          roundRect(bg2, bx + b[0], 58 + b[1], 6, b[2], 3);
          bg2.endFill();
        });
        layer.addChild(bg2);
        const t = makeText(title, 60, T.name, { font: FONT_SERIF, weight: 'normal' });
        t.anchor.set(0, 0.5);
        t.position.set(bx + 85, 92);
        layer.addChild(t);
      } else if (themeName !== 'miraenda') {
        const t = makeText(title.toUpperCase(), 54, T.name,
          { font: FONT_CINZEL, weight: 'normal' });
        t.position.set(640, 88);
        layer.addChild(t);
      } else {
        const t = makeText(title, 44, PURPLE, {});
        t.position.set(640, 84);
        layer.addChild(t);
      }
    }
    const rule = new PIXI.Graphics();
    rule.beginFill(T.rule); rule.drawRect(340, 134, 600, 4); rule.endFill();
    layer.addChild(rule);
    const names = this.engine.activeNames();
    /* a pending notice (from the Save button) is shown once,
       in place of the usual status line, then cleared */
    let statusStr;
    if (this.notice) { statusStr = this.notice; this.notice = null; }
    else if (statusOverride) { statusStr = statusOverride; }
    else {
      statusStr = names.length ? 'Now playing: ' + names.join(' + ')
        : 'Nothing playing — tap a sound to begin';
    }
    const status = makeText(statusStr, 21, DIM, { wrap: 1120, font: FONT_BODY, weight: 'normal' });
    status.position.set(640, 162);
    layer.addChild(status);
    const cd = makeText(fmtCountdown(this.engine.sleepRemainingMs()), 24, PURPLE_DEEP, {});
    cd.position.set(1175, 162);
    layer.addChild(cd);
    this.tickTexts = [cd];
    return cd;
  }

  updateSleepTexts(ms) {
    const s = fmtCountdown(ms);
    this.tickTexts.forEach(function (t) { if (t) t.text = s; });
  }

  /* A tappable rounded button with centred text (the family
     button pattern). Returns the container. */
  button(layer, cx, cy, w, h, label, opts, fn) {
    opts = opts || {};
    const c = new PIXI.Container();
    c.position.set(cx, cy);
    const g = new PIXI.Graphics();
    if (opts.edge) g.lineStyle(2, opts.edge, 1);
    g.beginFill(opts.fill === undefined ? PURPLE : opts.fill);
    roundRect(g, -w / 2, -h / 2, w, h, 14); g.endFill();
    c.addChild(g);
    const t = makeText(label, opts.size || 30, opts.color === undefined ? CREAM : opts.color,
      { wrap: opts.wrap || 0 });
    c.addChild(t);
    c.interactive = true; c.buttonMode = true;
    c.hitArea = new PIXI.Rectangle(-w / 2, -h / 2, w, h);
    c.on('pointerdown', function () { c.scale.set(0.96, 0.96); });
    c.on('pointerup', function () { c.scale.set(1, 1); });
    c.on('pointerupoutside', function () { c.scale.set(1, 1); });
    c.on('pointertap', function () { fn(); });
    layer.addChild(c);
    return c;
  }

  /* A level slider: tap or drag on the track sets the level.
     It redraws itself as it goes and never rebuilds the
     screen, so a drag is never interrupted. Colours default
     to the theme's slider colours; a playing tile passes its
     own (the mockups colour a playing tile's slider with the
     sound's colour where the theme does). */
  slider(layer, cx, cy, w, value, fn, colors) {
    const cols = colors || { track: T.track, fill: T.filled, knob: T.knob };
    const c = new PIXI.Container();
    c.position.set(cx, cy);
    const g = new PIXI.Graphics();
    c.addChild(g);
    const knob = new PIXI.Graphics();
    c.addChild(knob);
    let scrubbing = false;
    function draw(v) {
      g.clear();
      g.beginFill(cols.track); roundRect(g, -w / 2, -7, w, 14, 7); g.endFill();
      g.beginFill(cols.fill); roundRect(g, -w / 2, -7, Math.max(14, w * v), 14, 7); g.endFill();
      knob.clear();
      knob.lineStyle(3, GOLD_DEEP, 1);
      knob.beginFill(cols.knob); knob.drawCircle(-w / 2 + w * v, 0, 13); knob.endFill();
    }
    draw(value);
    function setFromEvent(ev) {
      let p = null;
      try { p = ev.data.getLocalPosition(c); } catch (e) {}
      if (!p) return;
      let v = (p.x + w / 2) / w;
      v = Math.max(0, Math.min(1, v));
      draw(v);
      fn(v);
    }
    c.interactive = true; c.buttonMode = true;
    c.hitArea = new PIXI.Rectangle(-w / 2, -20, w, 40);
    c.on('pointerdown', function (ev) {
      scrubbing = true;
      if (ev && ev.stopPropagation) { try { ev.stopPropagation(); } catch (e) {} }
      setFromEvent(ev);
    });
    c.on('pointermove', function (ev) { if (scrubbing) setFromEvent(ev); });
    const end = function () { scrubbing = false; };
    c.on('pointerup', end);
    c.on('pointerupoutside', end);
    c.on('pointertap', function (ev) {
      if (ev && ev.stopPropagation) { try { ev.stopPropagation(); } catch (e) {} }
    });
    layer.addChild(c);
    return c;
  }

  /* The sleep timer as a slider (the main pages' bottom
     right, in place of the old Off / 15 / 30 / 60 buttons):
     the skill's slider track with four stops; a tap or drag
     snaps to the nearest stop and sets the timer exactly as
     the buttons did — Off is no timer. The word Sleep sits
     above the track, and the picked stop's label is bold. */
  sleepSlider(layer) {
    const self = this;
    const stops = [0, 15, 30, 60];
    const labels = ['Off', '15', '30', '60'];
    const cx = 1039, cy = 640, w = 374;
    const label = makeText('Sleep', 26, INK, {});
    label.position.set(cx, 606);
    layer.addChild(label);
    let curIdx = stops.indexOf(this.engine.sleepMinutes());
    if (curIdx < 0) curIdx = 0;
    const c = new PIXI.Container();
    c.position.set(cx, cy);
    const g = new PIXI.Graphics();
    c.addChild(g);
    const knob = new PIXI.Graphics();
    c.addChild(knob);
    const labelObjs = [];
    stops.forEach(function (min, i) {
      const t = makeText(labels[i], 19, i === curIdx ? INK : DIM,
        { font: FONT_BODY, weight: i === curIdx ? 'bold' : 'normal' });
      t.position.set(-w / 2 + (w / 3) * i, 34);
      c.addChild(t);
      labelObjs.push(t);
    });
    function draw(idx) {
      const v = idx / 3;
      g.clear();
      g.beginFill(T.track); roundRect(g, -w / 2, -7, w, 14, 7); g.endFill();
      g.beginFill(T.filled); roundRect(g, -w / 2, -7, Math.max(14, w * v), 14, 7); g.endFill();
      stops.forEach(function (min, i) {
        g.beginFill(DIM); g.drawCircle(-w / 2 + (w / 3) * i, 0, 4); g.endFill();
      });
      knob.clear();
      knob.lineStyle(3, GOLD_DEEP, 1);
      knob.beginFill(T.knob); knob.drawCircle(-w / 2 + w * v, 0, 13); knob.endFill();
      labelObjs.forEach(function (t, i) {
        const on = i === idx;
        t.style.fill = on ? INK : DIM;
        t.style.fontWeight = on ? 'bold' : 'normal';
      });
    }
    draw(curIdx);
    let scrubbing = false;
    function setFromEvent(ev) {
      let p = null;
      try { p = ev.data.getLocalPosition(c); } catch (e) {}
      if (!p) return;
      let idx = Math.round((p.x + w / 2) / (w / 3));
      idx = Math.max(0, Math.min(3, idx));
      draw(idx);
      self.engine.setSleepTimer(stops[idx]);
    }
    c.interactive = true; c.buttonMode = true;
    c.hitArea = new PIXI.Rectangle(-w / 2, -26, w, 68);
    c.on('pointerdown', function (ev) {
      scrubbing = true;
      if (ev && ev.stopPropagation) { try { ev.stopPropagation(); } catch (e) {} }
      setFromEvent(ev);
    });
    c.on('pointermove', function (ev) { if (scrubbing) setFromEvent(ev); });
    const end = function () { scrubbing = false; };
    c.on('pointerup', end);
    c.on('pointerupoutside', end);
    c.on('pointertap', function (ev) {
      if (ev && ev.stopPropagation) { try { ev.stopPropagation(); } catch (e) {} }
    });
    layer.addChild(c);
    return c;
  }

  /* One soundscape tile. It carries the sound's little icon
     in a tinted square at its left, the name and state to the
     right of the square. Tapping toggles the sound; a playing
     sound KEEPS its icon in the same square (Miraenda, Dec 24,
     2026) and grows a level slider along the tile's bottom,
     starting right of the square so it never overlaps it. */
  soundTile(layer, cx, cy, w, h, id, nameSize) {
    const self = this;
    const on = this.engine.isActive(id);
    const c = new PIXI.Container();
    c.position.set(cx, cy);
    const g = new PIXI.Graphics();
    g.lineStyle(on ? 4 : 2, T.border, 1);
    g.beginFill(on ? T.playFill : T.tile);
    roundRect(g, -w / 2, -h / 2, w, h, 16); g.endFill();
    c.addChild(g);
    const big = h >= 150;
    const sq = big ? 84 : 68;
    const sx = -w / 2 + (big ? 24 : 15);
    const textX = sx + sq + (big ? 16 : 15);
    const asmrKey = ASMR_KEY[id] || null;
    const fpKey = FIREPLACE_KEY[id] || null;
    const glyphCol = asmrKey ? T.asmr[asmrKey]
      : fpKey ? T.fp[fpKey] : T.glyph[GLYPH_KEY[id]];
    const tintCol = (asmrKey || fpKey) ? blendHex(glyphCol, T.tile, 0.16)
      : T.tint[GLYPH_KEY[id]];
    tileIcon(c, SOUND_ICON[id], glyphCol, tintCol, sq, sx);
    const name = makeText(NAMES[id], nameSize || 26, on ? T.playName : INK,
      { wrap: w / 2 - textX - 10 });
    name.anchor.set(0, 0.5);
    name.position.set(textX, on ? -h / 2 + 34 : -16);
    fitWidth(name, w / 2 - textX - 10);
    c.addChild(name);
    const labelCol = T.playLabel !== null ? T.playLabel : glyphCol;
    const state = makeText(on ? 'Playing' : 'Tap to play', 20, on ? labelCol : DIM,
      { font: FONT_BODY, weight: 'normal' });
    state.anchor.set(0, 0.5);
    state.position.set(textX, on ? -h / 2 + 64 : 18);
    fitWidth(state, w / 2 - textX - 10);
    c.addChild(state);
    c.interactive = true; c.buttonMode = true;
    c.hitArea = new PIXI.Rectangle(-w / 2, -h / 2, w, h);
    c.on('pointertap', function () { self.engine.toggle(id); });
    layer.addChild(c);
    if (on) {
      const sliderRight = w / 2 - 25;
      const sliderW = sliderRight - textX;
      const fillCol = T.volFill !== null ? T.volFill : glyphCol;
      const knobCol = T.volKnob !== null ? T.volKnob : glyphCol;
      this.slider(layer, cx + textX + sliderW / 2, cy + h / 2 - 30, sliderW,
        this.engine.getMix(id), function (v) {
          self.engine.setMix(id, v);
        }, { track: T.volTrack, fill: fillCol, knob: knobCol });
    }
    return c;
  }

  /* A folder tile (Fireplace / ASMR / Folk / Favorites): tapping
     opens the folder's screen. Shows how many of its sounds
     are playing. The folder tiles wear the folder icon; the
     Favorites tile's square tints with the ASMR colour, as in
     the mockups. */
  folderTile(layer, cx, cy, w, h, label, ids, screenName, totalLabel) {
    const self = this;
    let count = 0;
    ids.forEach(function (id) { if (self.engine.isActive(id)) count++; });
    const on = count > 0;
    const c = new PIXI.Container();
    c.position.set(cx, cy);
    const g = new PIXI.Graphics();
    g.lineStyle(on ? 4 : 2, T.border, 1);
    g.beginFill(on ? T.playFill : T.tile);
    roundRect(g, -w / 2, -h / 2, w, h, 16); g.endFill();
    c.addChild(g);
    const sq = 68;
    const sx = -w / 2 + 15;
    const textX = sx + sq + 15;
    const glyphKey = screenName === 'fireplace' ? 'fireplace'
      : screenName === 'folk' ? 'folk' : 'asmr';
    tileIcon(c, 'folder', T.glyph[glyphKey], T.tint[glyphKey], sq, sx);
    const name = makeText(label, 26, on ? T.playName : INK, { wrap: w / 2 - textX - 10 });
    name.anchor.set(0, 0.5);
    name.position.set(textX, -16);
    fitWidth(name, w / 2 - textX - 10);
    c.addChild(name);
    const state = makeText(on ? count + (count === 1 ? ' sound' : ' sounds') + ' playing'
      : totalLabel, 20, on ? (T.playLabel !== null ? T.playLabel : T.glyph[glyphKey]) : DIM,
      { font: FONT_BODY, weight: 'normal' });
    state.anchor.set(0, 0.5);
    state.position.set(textX, 18);
    fitWidth(state, w / 2 - textX - 10);
    c.addChild(state);
    c.interactive = true; c.buttonMode = true;
    c.hitArea = new PIXI.Rectangle(-w / 2, -h / 2, w, h);
    c.on('pointertap', function () { self.showScreen(screenName); });
    layer.addChild(c);
    return c;
  }

  quitButton(layer, cx) {
    const self = this;
    return this.button(layer, cx, 640, 160, BTN_H, 'Quit',
      { fill: T.quit, color: T.quitT, edge: T.quitB || undefined },
      function () { self.quitSkill(); });
  }
  /* the folder screens carry the home screen's bottom trio
     in the home screen's places — Quit, Stop All, Save — and
     their Back button in the upper left corner */
  stopAllButton(layer, cx) {
    const self = this;
    return this.button(layer, cx || 305, 640, 190, BTN_H, 'Stop All',
      { fill: T.stop, color: T.stopT, edge: T.stopB || undefined },
      function () { self.engine.stopAll(); });
  }
  saveButton(layer, cx) {
    const self = this;
    return this.button(layer, cx || 480, 640, 140, BTN_H, 'Save',
      { fill: T.save, color: T.saveT }, function () { self.openSaveFlow(); });
  }
  backButtonTop(layer, cx) {
    const self = this;
    return this.button(layer, cx || 116, 88, 200, BTN_H, 'Back',
      { fill: T.back, color: T.backT }, function () { self.showScreen('main'); });
  }
  backButton(layer, cx) {
    const self = this;
    return this.button(layer, cx, 640, 200, BTN_H, 'Back',
      { fill: T.back, color: T.backT }, function () { self.showScreen('main'); });
  }

  /* ---------- the main screen (one or two pages) ---------- */
  buildMain() {
    const layer = this.mainLayer;
    if (!layer) return;
    clearLayer(layer);
    this.header(layer, 'Go with the Flow', 'main', 820);
    const self = this;
    const TW = 290, TH = 118;
    const colX = [181, 485, 789, 1093];
    const rowY = [247, 379, 511];
    /* The sound and folder tiles stand in alphabetical
       order. The Favorites tile leads the list, but only
       while at least one mix is saved. Twelve tiles fill a
       page; the rest spill onto page 2 — Thunderstorm alone
       while there are no mixes, the Singing Bowls and
       Thunderstorm once the Favorites tile takes a slot. */
    const hasFavorites = this.savedMixes.length > 0;
    const alpha = ['folder:asmr', 'aquatic', 'cat', 'dreamy',
      'folder:fireplace', 'folder:folk', 'forest', 'ocean', 'rain',
      'robot', 'scifi', 'bowls', 'thunderstorm'];
    const items = hasFavorites ? ['folder:saved'].concat(alpha) : alpha;
    const pageCount = Math.ceil(items.length / 12);
    if (this.mainPage > pageCount) this.mainPage = 1;
    const pageItems = items.slice((this.mainPage - 1) * 12, this.mainPage * 12);
    pageItems.forEach(function (item, i) {
      const cx = colX[i % 4], cy = rowY[Math.floor(i / 4)];
      if (item === 'folder:fireplace') {
        self.folderTile(layer, cx, cy, TW, TH, 'Fireplace', FIREPLACE_IDS, 'fireplace', '2 sounds — tap to open');
      } else if (item === 'folder:asmr') {
        self.folderTile(layer, cx, cy, TW, TH, 'ASMR', ASMR_IDS, 'asmr', '6 sounds — tap to open');
      } else if (item === 'folder:folk') {
        self.folderTile(layer, cx, cy, TW, TH, 'Folk', FOLK_IDS, 'folk',
          FOLK_IDS.length + (FOLK_IDS.length === 1 ? ' sound' : ' sounds') + ' — tap to open');
      } else if (item === 'folder:saved') {
        self.folderTile(layer, cx, cy, TW, TH, 'Favorites', [], 'saved', 'Your mixes — tap to open');
      } else {
        self.soundTile(layer, cx, cy, TW, TH, item, item === 'bowls' ? 23 : 26);
      }
    });
    /* bottom row: Quit, Stop All, Save, the page button
       (Next on page 1, Back on page 2), the sleep
       slider. The sleep countdown sits on the slider's label
       line, at its right end (see below). */
    this.quitButton(layer, 116);
    this.button(layer, 305, 640, 190, BTN_H, 'Stop All',
      { fill: T.stop, color: T.stopT, edge: T.stopB || undefined },
      function () { self.engine.stopAll(); });
    this.saveButton(layer);
    if (pageCount > 1) {
      if (this.mainPage === 2) {
        this.button(layer, 650, 640, 150, BTN_H, '‹ Back',
          { fill: T.save, color: T.saveT },
          function () { self.mainPage = 1; self.buildScreen('main'); });
      } else {
        this.button(layer, 650, 640, 150, BTN_H, 'Next ›',
          { fill: T.save, color: T.saveT },
          function () { self.mainPage = 2; self.buildScreen('main'); });
      }
    }
    this.sleepSlider(layer);
    /* the running countdown goes at the end of the slider:
       on the Sleep label line, right-aligned so its right
       edge ends on the 60's end line (1236) — the right edge
       of the "60" label under the slider — so the two numbers
       share one margin. Anchored at its right edge, so the
       end stays put as the digits change. Text in the theme's
       name colour, 26px and regular weight (the Sleep label's
       size, but not bold). Empty (invisible) when no timer
       is running. */
    const cd = makeText(fmtCountdown(this.engine.sleepRemainingMs()), 26, INK,
      { weight: 'normal' });
    cd.anchor.set(1, 0.5);
    cd.position.set(1236, 606);
    layer.addChild(cd);
    this.tickTexts.push(cd);
  }

  /* ---------- the Fireplace folder ---------- */
  buildFireplace() {
    const layer = this.fireplaceLayer;
    if (!layer) return;
    clearLayer(layer);
    this.header(layer, 'Fireplace', 'fireplace', 520);
    this.soundTile(layer, 330, 368, 560, 210, 'fireplace', 36);
    this.soundTile(layer, 950, 368, 560, 210, 'fireplace2', 36);
    this.backButtonTop(layer, 150);
    this.quitButton(layer, 130);
    this.stopAllButton(layer, 319);
    this.saveButton(layer, 494);
  }

  /* ---------- the Folk folder ---------- */
  /* Traditional tunes, one big tile each (the Fireplace
     folder's tile size), centred while the folder is small
     and standing in FOLK_IDS' alphabetical order — a new
     tune joins by joining that list. */
  buildFolk() {
    const layer = this.folkLayer;
    if (!layer) return;
    clearLayer(layer);
    this.header(layer, 'Folk', 'folk', 420);
    const self = this;
    const startX = 640 - (FOLK_IDS.length - 1) * 310;
    FOLK_IDS.forEach(function (id, i) {
      self.soundTile(layer, startX + i * 620, 368, 560, 210, id, 36);
    });
    this.backButtonTop(layer, 150);
    this.quitButton(layer, 130);
    this.stopAllButton(layer, 319);
    this.saveButton(layer, 494);
  }

  /* ---------- the ASMR folder ---------- */
  buildAsmr() {
    const layer = this.asmrLayer;
    if (!layer) return;
    clearLayer(layer);
    this.header(layer, 'ASMR', 'asmr', 340);
    const self = this;
    const colX = [231, 640, 1049];
    const rowY = [283, 468];
    ASMR_IDS.forEach(function (id, i) {
      self.soundTile(layer, colX[i % 3], rowY[Math.floor(i / 3)], 390, 160, id, 28);
    });
    /* bottom row: Back, the Echo switch, its level, Quit.
       The Echo routes only the ASMR sounds (engine-side). */
    this.backButtonTop(layer, 136);
    this.quitButton(layer, 116);
    this.stopAllButton(layer);
    this.saveButton(layer);
    const echoOn = this.engine.echoOn();
    this.button(layer, 824, 640, 200, BTN_H, echoOn ? 'Echo: On' : 'Echo: Off',
      echoOn ? { fill: T.echo, color: T.echoT } : { fill: PURPLE, color: CREAM },
      function () { self.engine.toggleEcho(); });
    const lab = makeText('Echo level', 20, DIM, { font: FONT_BODY, weight: 'normal' });
    lab.position.set(1094, 606);
    layer.addChild(lab);
    this.slider(layer, 1094, 650, 300, this.engine.getEchoLevel(), function (v) {
      self.engine.setEchoLevel(v);
    });
    const less = makeText('Less', 19, DIM, { font: FONT_BODY, weight: 'normal' });
    less.position.set(969, 680);
    layer.addChild(less);
    const more = makeText('More', 19, DIM, { font: FONT_BODY, weight: 'normal' });
    more.position.set(1219, 680);
    layer.addChild(more);
  }

  /* ---------- the remembered theme: persistence ---------- */
  /* The theme last chosen on the splash, kept as JSON in
     the same Knowledge folder as the saved mixes. Guarded
     like the mixes: a missing folder or a bad file just
     means the default, Miraenda. */
  loadRememberedTheme() {
    let theme = 'miraenda';
    try {
      const raw = fs.readFileSync(THEME_FILE, 'utf8');
      const data = JSON.parse(raw);
      if (data && THEMES[data.theme]) theme = data.theme;
    } catch (e) { theme = 'miraenda'; }
    this.rememberedTheme = theme;
    return theme;
  }

  persistRememberedTheme() {
    try { fs.mkdirSync(SAVE_DIR); } catch (e) {}
    try {
      fs.writeFileSync(THEME_FILE, JSON.stringify({ theme: this.rememberedTheme }));
    } catch (e) {}
  }

  /* ---------- saved mixes: persistence ---------- */
  /* Mixes live as JSON in the skill's Knowledge folder, the
     Petal Power pattern. Every read and write is guarded: a
     missing folder or a bad file just means no mixes. A mix
     is { name, sounds: [{id, vol}], echo, echoLevel, star }. The
     list is kept in alphabetical order by name (sortMixes,
     on load and on save). */
  loadSavedMixes() {
    this.savedMixes = [];
    try {
      const raw = fs.readFileSync(SAVE_FILE, 'utf8');
      const arr = JSON.parse(raw);
      if (Array.isArray(arr)) {
        const clean = [];
        arr.forEach(function (m) {
          if (m && typeof m.name === 'string' && Array.isArray(m.sounds)) {
            const sounds = [];
            m.sounds.forEach(function (sd) {
              if (sd && typeof sd.id === 'string' && NAMES[sd.id]) {
                sounds.push({ id: sd.id, vol: (typeof sd.vol === 'number')
                  ? Math.max(0, Math.min(1, sd.vol)) : 0.7 });
              }
            });
            if (sounds.length) {
              clean.push({ name: m.name.slice(0, MAX_NAME_LEN), sounds: sounds,
                echo: !!m.echo,
                echoLevel: (typeof m.echoLevel === 'number') ? m.echoLevel : 0.45,
                /* the mix's star colour, stored with it; a mix
                   saved before stars existed takes a palette
                   colour by its place in the list, so it is
                   the same colour on every load */
                star: (typeof m.star === 'number' && STAR_COLORS.indexOf(m.star) !== -1)
                  ? m.star : STAR_COLORS[clean.length % STAR_COLORS.length] });
            }
          }
        });
        this.savedMixes = sortMixes(clean).slice(0, MAX_MIXES);
      }
    } catch (e) { this.savedMixes = []; }
  }

  persistSavedMixes() {
    try { fs.mkdirSync(SAVE_DIR); } catch (e) {}
    try { fs.writeFileSync(SAVE_FILE, JSON.stringify(this.savedMixes)); } catch (e) {}
  }

  /* ---------- the Save button's flow ---------- */
  /* Nothing playing, or a full folder, is a one-line notice
     on the main screen; otherwise the keyboard opens. */
  openSaveFlow() {
    if (!this.engine.activeIds().length) {
      this.notice = 'Nothing to save — start a sound first';
      this.buildScreen('main');
      return;
    }
    if (this.savedMixes.length >= MAX_MIXES) {
      this.notice = 'Favorites is full — 12 mixes';
      this.buildScreen('main');
      return;
    }
    this.nameText = 'My Mix';
    this.showScreen('savename');
  }

  nameKey(value) {
    if (value === 'DEL') {
      this.nameText = this.nameText.slice(0, -1);
    } else if (value === ' ') {
      if (this.nameText.length && this.nameText.length < MAX_NAME_LEN &&
          this.nameText.charAt(this.nameText.length - 1) !== ' ') {
        this.nameText += ' ';
      }
    } else {
      if (this.nameText.length >= MAX_NAME_LEN) return;
      let ch = value;
      const prev = this.nameText.charAt(this.nameText.length - 1);
      if (this.nameText.length && prev !== ' ') ch = value.toLowerCase();
      this.nameText += ch;
    }
    this.buildScreen('savename');
  }

  confirmSaveName() {
    const self = this;
    let name = (this.nameText || '').trim();
    if (!name) name = 'My Mix';
    if (this.savedMixes.length >= MAX_MIXES) {
      this.notice = 'Favorites is full — 12 mixes';
      this.showScreen('main');
      return;
    }
    const sounds = this.engine.activeIds().map(function (id) {
      return { id: id, vol: self.engine.getMix(id) };
    });
    const mix = { name: name, sounds: sounds,
      echo: this.engine.echoOn(), echoLevel: this.engine.getEchoLevel(),
      star: STAR_COLORS[0] };
    this.savedMixes.push(mix);
    this.savedMixes = sortMixes(this.savedMixes);
    /* The mix's star colour, picked at random now, at the
       moment of saving, and stored with the mix for good.
       The no-duplicate rule is PER PAGE (Miraenda, Dec 24,
       2026): the new mix's colour must differ from the other
       mixes that will appear on the same Favorites page as
       it — colours used on other pages may be used again.
       Only when every palette colour is taken on its page
       may a colour repeat. (The Favorites screen currently
       shows every mix on one page, so its page is the whole
       list; FAV_PAGE_SIZE keeps the rule if that changes.) */
    const FAV_PAGE_SIZE = 12;
    const idx = this.savedMixes.indexOf(mix);
    const pageStart = Math.floor(idx / FAV_PAGE_SIZE) * FAV_PAGE_SIZE;
    const usedStars = this.savedMixes
      .slice(pageStart, pageStart + FAV_PAGE_SIZE)
      .filter(function (m) { return m !== mix; })
      .map(function (m) { return m.star; });
    let starPool = STAR_COLORS.filter(function (col) {
      return usedStars.indexOf(col) === -1;
    });
    if (!starPool.length) starPool = STAR_COLORS;
    mix.star = starPool[Math.floor(Math.random() * starPool.length)];
    this.persistSavedMixes();
    this.notice = 'Favorites "' + name + '"';
    this.showScreen('main');
  }

  /* ---------- the Favorites folder ---------- */
  /* The tile's second line: the mix's sound names, capped at
     four names plus a count of the rest. */
  mixSublabel(mix) {
    const names = mix.sounds.map(function (sd) { return NAMES[sd.id] || sd.id; });
    if (names.length > 4) {
      return names.slice(0, 4).join(' + ') + ' + ' + (names.length - 4) + ' more';
    }
    return names.join(' + ');
  }

  mixIsPlaying(mix) {
    const active = this.engine.activeIds().slice().sort();
    const ids = mix.sounds.map(function (sd) { return sd.id; }).sort();
    if (active.length !== ids.length) return false;
    for (let i = 0; i < ids.length; i++) {
      if (active[i] !== ids[i]) return false;
    }
    return true;
  }

  playMix(mix) {
    const self = this;
    this.engine.stopAll();
    mix.sounds.forEach(function (sd) {
      self.engine.setMix(sd.id, sd.vol);
      self.engine.start(sd.id);
    });
    if (mix.echo !== undefined) this.engine.setEcho(!!mix.echo);
    if (typeof mix.echoLevel === 'number') this.engine.setEchoLevel(mix.echoLevel);
  }

  /* Delete lives ONLY on the Favorites screen: it removes
     selected mix (the one last tapped there) and nothing else
     anywhere in the skill can be deleted. */
  deleteSelectedMix() {
    const mix = this.selectedMix;
    if (!mix) return;
    if (this.mixIsPlaying(mix)) this.engine.stopAll();
    const i = this.savedMixes.indexOf(mix);
    if (i >= 0) this.savedMixes.splice(i, 1);
    this.selectedMix = null;
    this.persistSavedMixes();
    if (this.screen === 'saved') this.buildScreen('saved');
  }

  deleteButton(layer, cx) {
    const self = this;
    const active = !!this.selectedMix;
    return this.button(layer, cx || 480, 640, 140, BTN_H, 'Delete',
      active ? { fill: 0xA31621, color: 0xFFFFFF }
             : { fill: T.del, color: T.delT, edge: T.delB || undefined },
      function () { self.deleteSelectedMix(); });
  }

  /* One saved-mix tile: themed like a sound tile, in the
     playing fill while its exact sound set is the one
     playing. It wears a star in the mix's own colour — the
     colour picked when the mix was saved and stored with it
     — in the icon square at its left, never the folder
     glyph. */
  mixTile(layer, cx, cy, w, h, mix, nameSize, subSize) {
    const self = this;
    const playing = this.mixIsPlaying(mix);
    const c = new PIXI.Container();
    c.position.set(cx, cy);
    const g = new PIXI.Graphics();
    g.lineStyle(playing ? 4 : 2, T.border, 1);
    g.beginFill(playing ? T.playFill : T.tile);
    roundRect(g, -w / 2, -h / 2, w, h, 16); g.endFill();
    c.addChild(g);
    const big = h >= 150;
    const sq = big ? 84 : 68;
    const sx = -w / 2 + (big ? 24 : 15);
    const textX = sx + sq + (big ? 16 : 15);
    const star = (typeof mix.star === 'number') ? mix.star : STAR_COLORS[0];
    tileIcon(c, 'star', star, blendHex(star, T.tile, 0.16), sq, sx);
    const name = makeText(mix.name, nameSize, playing ? T.playName : INK,
      { wrap: w / 2 - textX - 10 });
    name.anchor.set(0, 0.5);
    name.position.set(textX, -h * 0.14);
    fitWidth(name, w / 2 - textX - 10);
    c.addChild(name);
    const sub = makeText(this.mixSublabel(mix), subSize,
      playing ? (T.playLabel !== null ? T.playLabel : star) : DIM,
      { font: FONT_BODY, weight: 'normal', wrap: w / 2 - textX - 10 });
    sub.anchor.set(0, 0.5);
    sub.position.set(textX, h * 0.17);
    fitWidth(sub, w / 2 - textX - 10);
    c.addChild(sub);
    c.interactive = true; c.buttonMode = true;
    c.hitArea = new PIXI.Rectangle(-w / 2, -h / 2, w, h);
    c.on('pointertap', function () {
      if (self.mixIsPlaying(mix)) {
        self.engine.stopAll();
        self.selectedMix = null;
      } else {
        self.selectedMix = mix;
        self.playMix(mix);
      }
      if (self.screen === 'saved') self.buildScreen('saved');
    });
    layer.addChild(c);
    return c;
  }

  buildSaved() {
    const layer = this.savedLayer;
    if (!layer) return;
    clearLayer(layer);
    this.header(layer, 'Favorites', 'saved', 340,
      this.selectedMix ? ('Selected: ' + this.selectedMix.name)
                       : 'Tap a mix to play it');
    const self = this;
    const mixes = this.savedMixes;
    if (!mixes.length) {
      const t1 = makeText('No mixes saved yet', 30, INK, {});
      t1.position.set(640, 340);
      layer.addChild(t1);
      const t2 = makeText('Build a mix on the main page and tap Save', 22, DIM,
        { font: FONT_BODY, weight: 'normal' });
      t2.position.set(640, 388);
      layer.addChild(t2);
      this.backButtonTop(layer, 136);
      this.quitButton(layer, 116);
      this.stopAllButton(layer);
      this.deleteButton(layer);
      return;
    }
    /* tile size steps down as the folder fills: Fireplace
       size, then ASMR size, then the main-page grid. The
       buttons match the other screens: Back in the upper
       left, Quit and Stop All in their home places along
       the bottom, and Delete where Save sits elsewhere. */
    const n = mixes.length;
    let TW, TH, colX, rowY, nameSz, subSz, leftEdge;
    if (n <= 2) {
      TW = 560; TH = 210; colX = [330, 950]; rowY = [368];
      nameSz = 36; subSz = 24; leftEdge = 50;
    } else if (n <= 6) {
      TW = 390; TH = 160; colX = [231, 640, 1049]; rowY = [283, 468];
      nameSz = 28; subSz = 20; leftEdge = 36;
    } else {
      TW = 290; TH = 118; colX = [181, 485, 789, 1093]; rowY = [247, 379, 511];
      nameSz = 26; subSz = 19; leftEdge = 36;
    }
    const cols = colX.length;
    mixes.forEach(function (mix, i) {
      self.mixTile(layer, colX[i % cols], rowY[Math.floor(i / cols)],
        TW, TH, mix, nameSz, subSz);
    });
    this.backButtonTop(layer, leftEdge + 100);
    this.quitButton(layer, leftEdge + 80);
    this.stopAllButton(layer, leftEdge + 269);
    this.deleteButton(layer, leftEdge + 444);
  }

  /* ---------- the save-name popup ---------- */
  /* A cream panel over the dimmed main screen: the name in
     an entry box, a QWERTY keyboard under it (keys are the
     one place shorter than 97px, as in Listening Library),
     and Save / Cancel at the full button height. */
  kbKey(layer, cx, cy, w, label, value) {
    const self = this;
    return this.button(layer, cx, cy, w, 50, label,
      { fill: T.key, color: INK, edge: T.keyB, size: 24 },
      function () { self.nameKey(value); });
  }

  buildSaveName() {
    const layer = this.nameLayer;
    if (!layer) return;
    clearLayer(layer);
    const self = this;
    const dim = new PIXI.Graphics();
    dim.beginFill(T.veil, T.veilA / 255); dim.drawRect(0, 0, W, H); dim.endFill();
    layer.addChild(dim);
    const panel = new PIXI.Graphics();
    panel.lineStyle(3, T.panelB, 1);
    panel.beginFill(T.panel); roundRect(panel, 240, 115, 800, 550, 20); panel.endFill();
    layer.addChild(panel);
    const title = makeText('Name your mix', 34, INK, {});
    title.position.set(640, 160);
    layer.addChild(title);
    const box = new PIXI.Graphics();
    box.lineStyle(2, T.panelB, 1);
    box.beginFill(T.input); roundRect(box, 320, 190, 640, 84, 12); box.endFill();
    layer.addChild(box);
    const entry = makeText(this.nameText || '', 32, INK,
      { font: FONT_BODY, weight: 'normal' });
    entry.position.set(640, 232);
    layer.addChild(entry);
    const rows = ['QWERTYUIOP', 'ASDFGHJKL', 'ZXCVBNM'];
    rows.forEach(function (rowStr, r) {
      const y = 315 + r * 58;
      const letters = rowStr.split('');
      const totalW = letters.length * 70 - 8 + (r === 2 ? 108 : 0);
      let cx = 640 - totalW / 2 + 31;
      letters.forEach(function (ch) {
        self.kbKey(layer, cx, y, 62, ch, ch);
        cx += 70;
      });
      if (r === 2) self.kbKey(layer, cx + 19, y, 100, 'Del', 'DEL');
    });
    this.kbKey(layer, 640, 489, 340, 'Space', ' ');
    this.button(layer, 450, 592, 220, BTN_H, 'Save',
      { fill: T.save, color: T.saveT },
      function () { self.confirmSaveName(); });
    this.button(layer, 830, 592, 220, BTN_H, 'Cancel',
      { fill: T.key, color: INK, edge: T.keyB },
      function () { self.showScreen('main'); });
  }
}

module.exports = GoWithTheFlow;
