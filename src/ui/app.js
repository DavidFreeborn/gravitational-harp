// Application controller.

import { Dynamics } from '../physics/dynamics.js';
import { G, TAU, meanMotion } from '../physics/kepler.js';
import { stringProps, pluckModes, designString, preferredLength, MATERIALS, DEFAULT_MOBILITY, contactWidth, stringLength } from '../physics/strings.js';
import { AudioEngine, renderOffline, encodeWav, PREROLL } from '../audio/engine.js';
import { Transport } from '../audio/transport.js';
import { frequency, noteName, keyFifths, KEY_NAMES, equalFrequency, centsDifference } from '../music/pitch.js';
import { parseABC } from '../music/abc.js';
import { readMidi, writeMidi } from '../music/midi.js';
import { createScore, scoreEvents, secondsPerTick, ticksPerBar, beatTicks, TPQ, loopSeconds, cloneScore, sortNotes } from '../music/score.js';
import { compileScore, describeReport } from '../compile/compiler.js';
import { emptyDoc, normaliseDoc, cloneDoc, serialise, History, encodeLink, decodeLink, assignIds, retuneAll, beatSeconds, barSeconds, isCompound } from '../state.js';
import { HarpView } from '../render/harpview.js';
import { ScoreView } from '../render/scoreview.js';
import { partColor, christmasSeason } from '../render/colors.js';
import { Editor } from './edit.js';
import { SCORES } from '../presets/scores.js';
import { SYSTEMS } from '../presets/systems.js';

/* global __COMPILER_WORKER__, __PRESETS__ */
const WORKER_SOURCE = typeof __COMPILER_WORKER__ !== 'undefined' ? __COMPILER_WORKER__ : null;
const PRECOMPILED = typeof __PRESETS__ !== 'undefined' ? __PRESETS__ : null;
const DENSE = 700; // notes per loop above which the instrument becomes crowded
const AUTOSAVE_KEY = 'gravitational-harp:last';
const $ = (id) => document.getElementById(id);
const DEFAULT_PIECE = christmasSeason() ? 'jingle-bells' : 'pachelbel';
const FESTIVE_KEY = 'gravitational-harp:decorations';
const LEVELS = [['pp', 0.45], ['p', 0.65], ['mp', 0.82], ['mf', 1], ['f', 1.22], ['ff', 1.45]];

function el(tag, attrs = {}, ...children) {
  const e = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs)) {
    if (v === undefined || v === null || v === false) continue;
    if (k === 'class') e.className = v;
    else if (k === 'text') e.textContent = v;
    else if (k.startsWith('on')) e.addEventListener(k.slice(2), v);
    else if (v === true) e.setAttribute(k, '');
    else e.setAttribute(k, v);
  }
  for (const c of children.flat()) if (c !== null && c !== undefined) e.append(c.nodeType ? c : document.createTextNode(c));
  return e;
}
const fmt = (x, d = 2) => (Number.isFinite(x) ? x.toFixed(d) : '–');
function sci(x, digits = 2) {
  if (!Number.isFinite(x) || x === 0) return String(x);
  const e = Math.floor(Math.log10(Math.abs(x)));
  const m = x / 10 ** e;
  return `${m.toFixed(digits)} × 10${superscript(e)}`;
}
function superscript(n) { return String(n).split('').map((c) => '⁰¹²³⁴⁵⁶⁷⁸⁹'['0123456789'.indexOf(c)] ?? (c === '-' ? '⁻' : c)).join(''); }
function slug(s) { return (s || 'harp').normalize('NFKD').replace(/[^\w\s-]/g, '').trim().replace(/\s+/g, '-').toLowerCase() || 'harp'; }
const EMBEDDED = (() => { try { return window.self !== window.top; } catch { return true; } })();
function download(blob, name) {
  const url = URL.createObjectURL(blob);
  const a = el('a', { href: url, download: name });
  document.body.append(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 4000);
}

// Plays the score itself (before or without a harp), through the same synthesis.
class ScoreSequencer {
  constructor(app) { this.app = app; this.cacheKey = null; this.list = []; }
  _events() {
    const sc = this.app.doc.score;
    const key = this.app.scoreRevision;
    if (key !== this.cacheKey) { this.list = scoreEvents(sc); this.cacheKey = key; }
    return this.list;
  }
  events(u0, u1, out = []) {
    const sc = this.app.doc.score;
    if (!sc) return out;
    const spt = secondsPerTick(sc);
    const L = sc.length * spt;
    const list = this._events();
    for (let k = Math.floor(u0 / L); k * L < u1; k++) {
      for (const e of list) {
        const u = k * L + e.t * spt;
        if (u >= u0 && u < u1) out.push({ u, note: e.p, part: e.part });
      }
    }
    return out.sort((a, b) => a.u - b.u);
  }
  reset() {}
}

export class App {
  constructor() {
    this.engine = new AudioEngine();
    this.transport = new Transport(this.engine);
    this.history = new History();
    this.options = { labels: false, trails: true, snap: true };
    this.viewName = 'harp';
    this.activePartIndex = 0;
    this.scoreRevision = 0;
    this.edit = new Editor(this);
    this.virtualStrings = new Map();
    this.harpView = new HarpView($('harp-canvas'), this);
    this.scoreView = new ScoreView($('roll'), $('roll-canvas'), $('roll-spacer'), this);
    this.sequencer = new ScoreSequencer(this);
    this.transport.onEvent((ev, when, p) => {
      if (p.kind === 'harp') this.harpView.queuePluck(ev, p.string, p.planet, this.transport.rate);
    });
    this._buildStatic();
    this._bindUI();
    this._initDecorations();
    this._startTimers();
    new ResizeObserver(() => this._resize()).observe($('harp-pane'));
    window.addEventListener('resize', () => this._fitField());
    this._fitField();
    new ResizeObserver(() => { if (this.viewName === 'score') this.scoreView.layout(); }).observe($('score-pane'));
    this._loadInitial();
  }

  // ================================================================= document
  get doc() { return this._doc; }

  loadDoc(doc, { label = null, keepHistory = true, presetId = null } = {}) {
    if (label && this._doc && keepHistory) this.history.push(cloneDoc(this._doc));
    if (!keepHistory) this.history.clear();
    this._doc = doc;
    if (doc.nextId === undefined) assignIds(doc);
    this.presetId = presetId;
    this.activePartIndex = 0;
    this.selection = null;
    this.harpView.selection = null;
    this.harpView.view.auto = true;
    this.scoreRevision++;
    this.transport.rate = 1;
    $('tempo').value = 0;
    this.engine.setSettings({ reverb: doc.sound.reverb, mobility: doc.sound.mobility });
    this._rebuild();
    this.transport.seek(0);
    this.scoreView.setScore();
    this._syncAll();
    if (this.viewName === 'score' && !doc.score) this.setView('harp');
    if (label) this._autosave();
  }

  _rebuild() {
    const d = this._doc;
    this.dyn = new Dynamics(d);
    this.harpView.setDoc(d, this.dyn);
    this._attachSource();
    this._prepareSounds();
  }

  _attachSource() {
    if (this.viewName === 'score' && this._doc.score) {
      this.transport.attach(this.sequencer, (ev) => this._resolveScore(ev));
    } else {
      this.transport.attach(this.dyn, (ev) => this._resolveHarp(ev));
    }
  }

  _resolveHarp(ev) {
    const s = this._doc.strings[ev.string], p = this._doc.planets[ev.planet];
    if (!s || !p) return null;
    const R = this.harpView.extent();
    const x = s.x1 + ev.s * (s.x2 - s.x1);
    return { kind: 'harp', string: s, planet: p, voiceKey: s.id, beta: ev.s, width: this._width(s, p, ev.s), depth: p.depth, level: 1, pan: Math.max(-0.8, Math.min(0.8, (0.85 * x) / R)) };
  }

  // Contact width of a planet on a string (see contactWidth in strings.js).
  _width(s, p, beta) {
    return contactWidth(p.radius, p.depth || 2e-3, beta, stringLength(s));
  }

  _virtualString(p) {
    const key = `${p}|${this._doc.tuning.system}|${this._doc.tuning.a4}|${this._doc.tuning.tonic}`;
    let s = this.virtualStrings.get(key);
    if (!s) {
      const f = frequency(p, this._doc.tuning);
      const l = preferredLength(f);
      s = { x1: 0, y1: 0, x2: l, y2: 0, ...designString(f, l), note: p, id: 'v' + p };
      this.virtualStrings.set(key, s);
    }
    return s;
  }

  _resolveScore(ev) {
    const sc = this._doc.score;
    const part = sc.parts[ev.part];
    const vs = this._virtualString(ev.note), depth = 2e-3 * (part?.level ?? 1);
    return { kind: 'score', string: vs, voiceKey: 'v' + ev.note, beta: 0.32, width: contactWidth(0.025, depth, 0.32, stringLength(vs)), depth, level: 1, pan: Math.max(-0.6, Math.min(0.6, (ev.note - 66) / 36)) };
  }

  // Render the sounds a Kepler harp will need, in the background.
  _prepareSounds() {
    if (!this.engine.ready || this._doc.dynamics.mode !== 'kepler') return;
    const seen = new Set();
    this.dyn.table?.forEach((tb, pi) => {
      const p = this._doc.planets[pi];
      for (const c of tb.list) {
        const s = this._doc.strings[c.k];
        const key = s.id + '|' + Math.round(c.s * 192) + '|' + p.radius + '|' + p.depth;
        if (seen.has(key)) continue;
        seen.add(key);
        this.engine.prepare(s, c.s, this._width(s, p, c.s));
      }
    });
  }

  // Undoable change to the instrument.
  mutate(label, fn) {
    const before = cloneDoc(this._doc);
    try {
      fn(this._doc);
    } catch (err) {
      this._doc = before;
      this._rebuild();
      this._syncAll();
      this.status(err.message);
      return false;
    }
    this.history.push(before);
    this._afterChange();
    return true;
  }

  beginEdit() { this._editSnapshot = cloneDoc(this._doc); }
  endEdit() {
    if (this._editSnapshot) this.history.push(this._editSnapshot);
    this._editSnapshot = null;
    this._afterChange();
  }

  liveChange() {
    this.dyn = new Dynamics(this._doc);
    this.harpView.dyn = this.dyn;
    this.harpView.modelChanged();
    this._attachSource();
    const now = performance.now();
    if (!this._lastLiveInspector || now - this._lastLiveInspector > 120) {
      this._lastLiveInspector = now;
      this._renderInspector();
    }
  }

  _afterChange() {
    this.presetId = null;
    this._rebuild();
    this._syncAll();
    this._autosave();
  }

  // Keep the user's own instrument across visits (not the presets).
  _autosave() {
    clearTimeout(this._saveTimer);
    this._saveTimer = setTimeout(() => {
      try {
        if (this.presetId) localStorage.setItem(AUTOSAVE_KEY, JSON.stringify({ preset: this.presetId }));
        else localStorage.setItem(AUTOSAVE_KEY, JSON.stringify(serialise(this._doc)));
      } catch { /* storage unavailable or full */ }
    }, 400);
  }

  // Score edits
  mutateScore(label, fn) {
    const before = cloneDoc(this._doc);
    fn(this._doc.score);
    sortNotes(this._doc.score);
    this.history.push(before);
    this._scoreChanged();
  }
  beginScoreEdit() { this._editSnapshot = cloneDoc(this._doc); }
  endScoreEdit() {
    if (this._editSnapshot) this.history.push(this._editSnapshot);
    this._editSnapshot = null;
    sortNotes(this._doc.score);
    this._scoreChanged();
  }
  scoreLiveChange(final = false) {
    this.scoreRevision++;
    if (final) { sortNotes(this._doc.score); this._scoreChanged(); return; }
    this.requestFrame();
  }
  _scoreChanged() {
    this.presetId = null;
    this.scoreRevision++;
    this._doc.scoreChanged = true;
    if (this.transport.playing && this.viewName === 'score') this.transport.invalidate();
    this._syncAll();
    this._autosave();
  }

  undo() {
    const prev = this.history.undo(cloneDoc(this._doc));
    if (!prev) return;
    this._restore(prev);
    this.status('Undone');
  }
  redo() {
    const next = this.history.redo(cloneDoc(this._doc));
    if (!next) return;
    this._restore(next);
    this.status('Redone');
  }
  _restore(d) {
    this._doc = d;
    this.presetId = null;
    this.scoreRevision++;
    this.engine.setSettings({ reverb: d.sound.reverb, mobility: d.sound.mobility });
    if (this.selection) {
      const list = this.selection.type === 'planet' ? d.planets : d.strings;
      if (!list.some((o) => o.id === this.selection.id)) this.selection = null;
    }
    this.harpView.selection = this.selection;
    this._rebuild();
    if (this.viewName === 'score') this.scoreView.layout();
    this._syncAll();
    this._autosave();
  }

  // ================================================================= selection
  select(sel) { this.harpView.select(sel); }
  onSelection(obj, type) {
    this.selection = obj ? { type, id: obj.id } : null;
    this._renderInspector();
  }

  // ================================================================= views
  setView(name) {
    if (name === 'score' && !this._doc.score) {
      this.mutate('Start a score', (d) => {
        d.score = createScore({ title: d.title, bars: 4, bpm: d.tempo.bpm, meter: [d.tempo.beatsPerBar, d.tempo.beatUnit], parts: [{ name: 'Melody', level: 1, notes: [] }] });
      });
    }
    this.viewName = name;
    const harp = name === 'harp';
    $('tab-harp').setAttribute('aria-selected', String(harp));
    $('tab-score').setAttribute('aria-selected', String(!harp));
    $('tab-harp').tabIndex = harp ? 0 : -1;
    $('tab-score').tabIndex = harp ? -1 : 0;
    $('harp-pane').hidden = !harp;
    $('score-pane').hidden = harp;
    $('harp-tools').hidden = !harp;
    $('score-tools').hidden = harp;
    $('inspector').hidden = !harp;
    $('score-panel').hidden = harp;
    this._attachSource();
    if (this.transport.playing) this.transport.invalidate();
    if (!harp) { this.scoreView.layout(true); this._renderScorePanel(); }
    else this._resize();
    this.requestFrame();
  }

  // ================================================================= transport
  async togglePlay() {
    if (this.transport.playing) { this.transport.pause(); this._syncTransport(); return; }
    try {
      await this.transport.play();
      this._prepareSounds();
    } catch (err) {
      this.status('Audio could not start: ' + err.message);
    }
    this._syncTransport();
    this.requestFrame();
  }

  restart() {
    this.dyn.reset();
    this.transport.seek(0);
    this.harpView.clearPlucks();
    this.requestFrame();
  }

  seekTick(t) {
    const sc = this._doc.score;
    if (!sc) return;
    const L = loopSeconds(sc);
    const u0 = this.transport.clock();
    const loop = Math.floor(u0 / L);
    this.transport.seek(loop * L + t * secondsPerTick(sc));
    this.harpView.clearPlucks();
    this.requestFrame();
  }

  setRate(v) {
    const rate = Math.pow(2, v);
    this.transport.setRate(rate);
    this._syncTempo();
  }

  // ================================================================= audio helpers
  async audition(s) {
    if (!this.engine.ready) return;
    this.engine.audition(s, 0.33, 0.012);
    this.harpView.queuePluck({ u: this.transport.clock(), s: 0.33 }, s, { part: this._partOfString(s), depth: 2e-3 }, this.transport.rate);
    this.requestFrame();
  }
  auditionPitch(p) {
    if (!this.engine.ready) { this.engine.init().then(() => this.engine.audition(this._virtualString(p))).catch(() => {}); return; }
    this.engine.audition(this._virtualString(p));
  }
  _partOfString(s) {
    const g = s.group;
    const p = this._doc.planets.find((q) => q.group === g && g !== undefined);
    return p ? p.part : 0;
  }

  // ================================================================= helpers used by views
  keyFifths() {
    const sc = this._doc.score;
    if (sc) return keyFifths(sc.key.tonic, sc.key.mode);
    return keyFifths(this._doc.tuning.tonic, 'major');
  }
  scaleForNewStrings() {
    const sc = this._doc.score;
    if (sc) return { tonic: sc.key.tonic, mode: sc.key.mode };
    return { tonic: this._doc.tuning.tonic, mode: 'major' };
  }
  activePart() {
    const n = this._doc.score ? this._doc.score.parts.length : 6;
    return Math.min(this.activePartIndex, Math.max(0, n - 1));
  }
  setActivePart(i) { this.activePartIndex = i; this._renderParts(); this.requestFrame(); }

  describePeriod(o) {
    const P = TAU / meanMotion(G * this._doc.star.mass, o.a);
    const real = P / this.transport.rate;
    if (!this._doc.score) return `period ${real.toFixed(2)} s`;
    const beat = beatSeconds(this._doc);
    const beats = P / beat;
    const r = Math.round(beats * 4) / 4;
    const beatStr = Math.abs(beats - r) < 1e-6 ? `${r} beat${r === 1 ? '' : 's'}` : `${beats.toFixed(2)} beats`;
    return `period ${beatStr} (${real.toFixed(2)} s)`;
  }

  hoverInfo(hit, px, py) {
    const tip = $('hover-tip');
    if (!hit) { tip.hidden = true; return; }
    const fifths = this.keyFifths();
    let text;
    if (hit.type === 'string') {
      const s = hit.obj, p = stringProps(s);
      text = `${s.note !== null && s.note !== undefined ? noteName(s.note, fifths) : 'String'} · ${fmt(p.f1, 1)} Hz · ${fmt(p.l * 100, 1)} cm · ${MATERIALS[s.material].name.toLowerCase()}${s.w > 1.05 ? ', wound' : ''}`;
    } else {
      text = `Planet · ${this.describePeriod(hit.obj)}`;
      const sc = this._doc.score;
      if (sc && sc.parts[hit.obj.part]) text += ` · ${sc.parts[hit.obj.part].name}`;
    }
    tip.textContent = text;
    tip.hidden = false;
    const W = $('harp-pane').clientWidth;
    tip.style.left = Math.min(px + 14, W - tip.offsetWidth - 6) + 'px';
    tip.style.top = Math.max(4, py - 34) + 'px';
  }

  // ================================================================= frame loop
  requestFrame() {
    if (this._raf) return;
    this._raf = requestAnimationFrame(() => this._frame());
  }

  _frame() {
    this._raf = null;
    this.transport.tick();
    const u = this.transport.clock();
    if (this.viewName === 'harp') {
      this.harpView.draw(u);
    } else if (this._doc.score) {
      const sc = this._doc.score;
      const L = loopSeconds(sc);
      this.scoreView.playTick = this.transport.playing || u > 0 ? ((u % L) + L) % L / secondsPerTick(sc) : null;
      if (this.transport.playing) this.scoreView.follow(this.scoreView.playTick);
      this.scoreView.draw();
    }
    const now = performance.now();
    if (!this._lastReadout || now - this._lastReadout > 90) { this._lastReadout = now; this._syncPosition(u); }
    if (this.transport.playing || this.harpView.animating) this.requestFrame();
  }

  _startTimers() {
    // A worker clock keeps scheduling going when the tab is in the background.
    try {
      const src = 'setInterval(() => postMessage(0), 25);';
      const w = new Worker(URL.createObjectURL(new Blob([src], { type: 'text/javascript' })));
      w.onmessage = () => this.transport.tick();
    } catch {
      setInterval(() => this.transport.tick(), 25);
    }
    setInterval(() => { if (this._doc?.dynamics.mode === 'nbody' && this.transport.playing) this._syncEnergy(); }, 1000);
  }

  // On wide screens, size the field so that it, its toolbar and the transport
  // fit in the window without scrolling (narrow screens use a square field).
  _fitField() {
    const field = document.querySelector('.field');
    if (innerWidth <= 900) { field.style.height = ''; return; }
    const top = field.getBoundingClientRect().top + scrollY;
    const transport = document.querySelector('.transport').offsetHeight;
    const h = Math.max(300, Math.min(940, innerHeight - top - transport - 14));
    field.style.height = h + 'px';
  }

  _resize() {
    this.harpView.resize();
    this.requestFrame();
  }

  // ================================================================= UI sync
  _syncAll() {
    const d = this._doc;
    $('piece-title').textContent = d.score?.title || d.title;
    $('piece-title').hidden = !!this.presetId;
    $('library').value = this.presetId || '';
    const preset = [...SCORES, ...SYSTEMS].find((p) => p.id === this.presetId);
    const note = preset ? (preset.note || preset.build?.note || '') : '';
    $('piece-note').textContent = preset ? (d.note || note) : '';
    $('piece-note').hidden = !preset;
    $('undo').disabled = !this.history.canUndo;
    $('redo').disabled = !this.history.canRedo;
    $('stale').hidden = !(d.score && d.scoreChanged);
    $('export-midi').disabled = false;
    this._syncSettings();
    this._syncTempo();
    this._syncTransport();
    this._renderInspector();
    if (this.viewName === 'score') this._renderScorePanel();
    this._describe();
    this.requestFrame();
  }

  _describe() {
    const d = this._doc;
    const orbits = new Set(d.planets.map((p) => `${p.a.toPrecision(6)}|${p.e.toPrecision(4)}|${p.w.toFixed(3)}`)).size;
    $('harp-canvas').setAttribute('aria-label', `${d.score?.title || d.title}: a star with ${d.planets.length} planet${d.planets.length === 1 ? '' : 's'} on ${orbits} orbit${orbits === 1 ? '' : 's'} and ${d.strings.length} string${d.strings.length === 1 ? '' : 's'}.`);
    $('harp-canvas').setAttribute('role', 'img');
    $('harp-description').textContent = 'Each time a planet crosses a string it plucks it. Use the panel to inspect and edit planets and strings, or the keyboard shortcuts listed under Keyboard and editing.';
  }

  _syncTransport() {
    $('play').textContent = this.transport.playing ? 'Pause' : 'Play';
    $('play').setAttribute('aria-pressed', String(this.transport.playing));
  }

  _syncTempo() {
    const d = this._doc;
    const r = this.transport.rate;
    const bpm = d.score ? d.score.bpm : d.tempo.bpm;
    $('tempo-out').textContent = d.score ? `${Math.round(bpm * r)} bpm` : `${Math.round(r * 100)}%`;
    $('tempo-out').title = d.score ? 'crotchets (quarter notes) per minute' : 'speed relative to the design';
    $('tempo').setAttribute('aria-valuetext', `${d.score ? Math.round(bpm * r) + ' beats per minute' : Math.round(r * 100) + ' per cent speed'}, star mass ${sci(d.star.mass * r * r)} kilograms`);
    $('tempo').title = `The tempo is set by the star’s mass: ${sci(d.star.mass * r * r)} kg`;
  }

  _syncPosition(u) {
    const d = this._doc;
    let text;
    if (d.score) {
      const sc = d.score;
      const spt = secondsPerTick(sc);
      const L = sc.length * spt;
      const t = (((u % L) + L) % L) / spt;
      const bar = ticksPerBar(sc.meter), beat = beatTicks(sc.meter);
      const b = Math.floor(t / bar), bt = Math.floor((t - b * bar) / beat);
      text = `Bar ${b + 1} · beat ${bt + 1}`;
      const loop = Math.floor(u / L) + 1;
      if (loop > 1) text += ` · loop ${loop}`;
    } else {
      const s = u / this.transport.rate;
      text = `${Math.floor(s / 60)}:${(s % 60).toFixed(1).padStart(4, '0')}`;
    }
    if (text !== this._posText) { this._posText = text; $('position').textContent = text; }
  }

  _syncSettings() {
    const d = this._doc;
    const mode = d.dynamics.mode === 'spiral' ? d.dynamics.law : d.dynamics.mode;
    $('mode').value = mode;
    $('spiral-fields').hidden = d.dynamics.mode !== 'spiral';
    $('direction-row').hidden = d.dynamics.law === 'gw';
    $('nbody-fields').hidden = d.dynamics.mode !== 'nbody';
    $('timescale').value = Math.log10(d.dynamics.timescale);
    $('timescale-out').textContent = `${Math.round(d.dynamics.timescale)} s`;
    $('direction').value = String(d.dynamics.direction);
    const q = d.planets.length ? d.planets.reduce((a, p) => a + Math.log10(Math.max(1e-12, p.massRatio)), 0) / d.planets.length : -6;
    $('massratio').value = q;
    $('massratio-out').textContent = `${sci(Math.pow(10, q), 1)} of the star`;
    $('mode-note').textContent = {
      kepler: 'Fixed orbits repeat exactly, so a loop never drifts.',
      drag: 'Each orbit shrinks or grows by a factor e every timescale. Eccentricity and orientation are held fixed. Edits restart the motion.',
      gw: 'Orbits decay as a⁴ = a₀⁴ − 4βt; the outermost planet reaches the star after one timescale. Edits restart the motion.',
      nbody: 'Planets attract each other and the star. Orbits evolve, so the music drifts. Edits restart the motion.',
    }[mode];
    $('temperament').value = d.tuning.system;
    $('tuning-tonic').value = String(d.tuning.tonic);
    $('a4').value = d.tuning.a4;
    $('reverb').value = d.sound.reverb;
    $('reverb-out').textContent = `${Math.round(d.sound.reverb * 100)}%`;
    const sv = -Math.log10(d.sound.mobility / DEFAULT_MOBILITY);
    $('sustain').value = sv;
    $('sustain-out').textContent = `middle C ${fmt(this._ringTime(d.sound.mobility), 1)} s`;
    this._syncEnergy();
  }

  _ringTime(mobility) {
    const s = this._virtualString(60);
    const m = pluckModes(s, { beta: 0.32, mobility, maxModes: 1 });
    return 6.9078 / m.decay[0];
  }

  _syncEnergy() {
    if (this._doc.dynamics.mode !== 'nbody') { $('energy-out').textContent = ''; return; }
    const err = this.dyn.energyError();
    $('energy-out').textContent = `Relative energy error of the integration: ${err < 1e-14 ? '< 10⁻¹⁴' : sci(err, 1)}${this.dyn.collisions ? ` · ${this.dyn.collisions} collision${this.dyn.collisions > 1 ? 's' : ''}` : ''}`;
  }

  // ================================================================= inspector
  _renderInspector() {
    const body = $('inspector-body');
    const d = this._doc;
    const sel = this.selection ? (this.selection.type === 'planet' ? d.planets : d.strings).find((o) => o.id === this.selection.id) : null;
    const active = document.activeElement;
    const focusId = active && body.contains(active) ? active.id : null;
    body.replaceChildren();
    if (!sel) {
      $('inspector-heading').textContent = 'Instrument';
      body.append(this._summary());
    } else if (this.selection.type === 'planet') {
      body.append(...this._planetInspector(sel));
    } else {
      body.append(...this._stringInspector(sel));
    }
    if (focusId && $(focusId)) $(focusId).focus();
  }

  _summary() {
    const d = this._doc;
    const r = this.transport.rate;
    const frag = document.createDocumentFragment();
    const dl = el('dl', { class: 'facts' });
    const add = (k, v) => dl.append(el('dt', { text: k }), el('dd', { text: v }));
    add('Star', `${sci(d.star.mass * r * r)} kg, radius ${fmt(d.star.radius * 100, 1)} cm`);
    const orbits = new Set(d.planets.map((p) => `${p.a.toPrecision(6)}|${p.e.toPrecision(4)}|${p.w.toFixed(3)}`)).size;
    add('Planets', `${d.planets.length} on ${orbits} orbit${orbits === 1 ? '' : 's'}`);
    add('Strings', String(d.strings.length));
    if (d.score) {
      const bars = d.score.length / ticksPerBar(d.score.meter);
      add('Loop', `${bars} bar${bars === 1 ? '' : 's'}, ${fmt(loopSeconds(d.score) / r, 1)} s`);
      const notes = new Set(scoreEvents(d.score).map((e) => e.t * 128 + e.p)).size;
      add('Notes per loop', String(notes));
    }
    frag.append(dl);
    if (d.report && d.score && !d.scoreChanged) {
      const rows = describeReport(d.report, d.score);
      if (rows.length) {
        frag.append(el('h3', { text: 'Orbits' }));
        const ul = el('ul', { class: 'orbit-list' });
        for (const row of rows) ul.append(el('li', {}, el('span', { class: 'who', text: row.parts.join(', ') }), el('br'), row.text, row.why ? el('span', { class: 'why', text: ` (${row.why})` }) : null));
        frag.append(ul);
      }
    }
    frag.append(el('p', { class: 'note', text: d.planets.length || d.strings.length
      ? 'Select a planet or a string to inspect and edit it. Use the Planet and String tools above the field to add more.'
      : 'Empty. Add planets and strings with the tools above the field, or write a score in the Score view and build a harp from it.' }));
    return frag;
  }

  _planetInspector(p) {
    const d = this._doc;
    const sc = d.score;
    const partName = sc && sc.parts[p.part] ? sc.parts[p.part].name : null;
    $('inspector-heading').textContent = partName ? `Planet · ${partName}` : 'Planet';
    const P = TAU / meanMotion(G * d.star.mass, p.a);
    const beat = beatSeconds(d);
    const out = [];
    const fields = el('div', { class: 'fields' });
    const unit = sc ? beat : 1;
    const period = el('input', { type: 'number', id: 'pl-period', min: sc ? '0.25' : '0.1', step: sc ? '0.25' : '0.01', value: +(P / unit).toFixed(3) });
    period.addEventListener('change', () => {
      const v = +period.value;
      if (v > 0) this.edit.setPlanetPeriod(p, v * unit, this.transport.clock());
    });
    fields.append(row('Period', el('span', { class: 'with-unit' }, period, el('span', { class: 'unit', text: sc ? `beats · ${fmt(P / this.transport.rate, 2)} s` : 's' })), 'pl-period'));
    const ecc = el('input', { type: 'range', id: 'pl-ecc', min: '0', max: '0.9', step: '0.01', value: p.e });
    const eccOut = el('output', { text: fmt(p.e, 2) });
    ecc.addEventListener('input', () => { eccOut.textContent = fmt(+ecc.value, 2); });
    ecc.addEventListener('change', () => this.edit.setPlanet(p, { e: +ecc.value < 0.01 ? 0 : +ecc.value }, 'Change eccentricity'));
    fields.append(row('Eccentricity', el('span', { class: 'slider-inline' }, ecc, eccOut), 'pl-ecc'));
    const ori = el('input', { type: 'range', id: 'pl-w', min: '0', max: '360', step: '1', value: Math.round(((p.w * 180) / Math.PI + 360) % 360) });
    const oriOut = el('output', { text: `${ori.value}°` });
    ori.addEventListener('input', () => { oriOut.textContent = `${ori.value}°`; });
    ori.addEventListener('change', () => this.edit.setPlanet(p, { w: (+ori.value * Math.PI) / 180 }, 'Turn orbit'));
    fields.append(row('Periapsis', el('span', { class: 'slider-inline' }, ori, oriOut), 'pl-w'));
    const dir = el('select', { id: 'pl-dir' }, el('option', { value: '1', text: 'Anticlockwise' }), el('option', { value: '-1', text: 'Clockwise' }));
    dir.value = String(p.dir);
    dir.addEventListener('change', () => this.edit.setPlanet(p, { dir: +dir.value }, 'Reverse orbit'));
    fields.append(row('Direction', dir, 'pl-dir'));
    const depth = el('input', { type: 'range', id: 'pl-depth', min: '0.5', max: '4', step: '0.1', value: (p.depth * 1000).toFixed(1) });
    const depthOut = el('output', { text: `${fmt(p.depth * 1000, 1)} mm` });
    depth.addEventListener('input', () => { depthOut.textContent = `${fmt(+depth.value, 1)} mm`; });
    depth.addEventListener('change', () => this.edit.setPlanet(p, { depth: +depth.value / 1000 }, 'Change pluck depth'));
    fields.append(row('Pluck depth', el('span', { class: 'slider-inline' }, depth, depthOut), 'pl-depth'));
    const n = sc ? sc.parts.length : 6;
    const part = el('select', { id: 'pl-part' });
    for (let i = 0; i < Math.max(n, p.part + 1); i++) part.append(el('option', { value: String(i), text: sc && sc.parts[i] ? sc.parts[i].name : `Colour ${i + 1}` }));
    part.value = String(p.part);
    part.addEventListener('change', () => this.edit.setPlanet(p, { part: +part.value }, 'Change colour'));
    fields.append(row(sc ? 'Part' : 'Colour', part, 'pl-part'));
    out.push(fields);
    const facts = el('dl', { class: 'facts' });
    const add = (k, v) => facts.append(el('dt', { text: k }), el('dd', { text: v }));
    add('Semi-major axis', `${fmt(p.a * 100, 1)} cm`);
    add('Periapsis, apoapsis', `${fmt(p.a * (1 - p.e) * 100, 1)} cm, ${fmt(p.a * (1 + p.e) * 100, 1)} cm`);
    add('Mean speed', `${fmt((TAU * p.a) / (P / this.transport.rate) * 100, 1)} cm/s`);
    if (d.dynamics.mode === 'nbody') add('Mass', `${sci(p.massRatio * d.star.mass * this.transport.rate ** 2)} kg`);
    out.push(facts);
    out.push(el('div', { class: 'button-row' }, el('button', { type: 'button', text: 'Delete planet', onclick: () => this.edit.deleteSelection(this.selection) })));
    return out;
  }

  _stringInspector(s) {
    const d = this._doc;
    const fifths = this.keyFifths();
    const p = stringProps(s);
    $('inspector-heading').textContent = s.note !== null && s.note !== undefined ? `String · ${noteName(s.note, fifths)}` : 'String';
    const out = [];
    const fields = el('div', { class: 'fields' });
    const note = el('select', { id: 'st-note' });
    for (let m = 108; m >= 24; m--) note.append(el('option', { value: String(m), text: noteName(m, fifths) }));
    note.value = String(s.note ?? 60);
    note.addEventListener('change', () => this.edit.setStringNote(s, +note.value));
    fields.append(row('Note', note, 'st-note'));
    const mat = el('select', { id: 'st-mat' });
    for (const m of Object.values(MATERIALS)) mat.append(el('option', { value: m.key, text: m.name }));
    mat.value = s.material;
    mat.addEventListener('change', () => this.edit.setStringMaterial(s, mat.value));
    fields.append(row('Material', mat, 'st-mat'));
    const dia = el('input', { type: 'number', id: 'st-d', min: '0.1', max: '3', step: '0.01', value: (s.d * 1000).toFixed(2) });
    dia.addEventListener('change', () => { const v = +dia.value; if (v >= 0.1 && v <= 3) this.edit.setStringGauge(s, { d: v / 1000 }); });
    fields.append(row('Core diameter', el('span', { class: 'with-unit' }, dia, el('span', { class: 'unit', text: 'mm' })), 'st-d'));
    const wind = el('input', { type: 'number', id: 'st-w', min: '1', max: '30', step: '0.1', value: (s.w || 1).toFixed(1) });
    wind.addEventListener('change', () => { const v = +wind.value; if (v >= 1 && v <= 30) this.edit.setStringGauge(s, { w: v }); });
    fields.append(row('Winding', el('span', { class: 'with-unit' }, wind, el('span', { class: 'unit', text: '× core mass' })), 'st-w'));
    out.push(fields);
    const facts = el('dl', { class: 'facts' });
    const add = (k, v) => facts.append(el('dt', { text: k }), el('dd', { text: v }));
    const et = equalFrequency(s.note ?? 69, d.tuning.a4);
    const cents = centsDifference(p.f1, et);
    add('Frequency', `${fmt(p.f1, 2)} Hz${Math.abs(cents) > 0.05 ? ` (${cents > 0 ? '+' : ''}${fmt(cents, 1)} cents from equal temperament)` : ''}`);
    add('Length', `${fmt(p.l * 100, 1)} cm`);
    add('Tension', `${fmt(s.T, 1)} N`);
    add('Stress', `${fmt(p.stress / 1e6, 0)} MPa, ${Math.round(p.stressRatio * 100)}% of breaking`);
    add('Linear density', `${fmt(p.mu * 1000, 3)} g/m`);
    add('Inharmonicity B', sci(p.B, 1));
    const m = pluckModes(s, { beta: 0.33, mobility: d.sound.mobility, maxModes: 1 });
    add('Ring time (−60 dB)', `${fmt(6.9078 / m.decay[0], 1)} s`);
    out.push(facts);
    if (p.stressRatio > 0.65) out.push(el('p', { class: 'error', text: 'Over-stressed: this string would be at risk of breaking.' }));
    else if (p.B > 3e-3) out.push(el('p', { class: 'note', text: 'Very stiff for its length: its overtones are noticeably sharp, so it sounds bell-like. A longer string would sound purer.' }));
    else if (s.T < 10) out.push(el('p', { class: 'note', text: 'Very slack: a longer string or a heavier winding would hold its pitch better.' }));
    out.push(el('div', { class: 'button-row' },
      el('button', { type: 'button', text: 'Pluck', onclick: async () => { await this.engine.init(); this.audition(s); } }),
      el('button', { type: 'button', text: 'Delete string', onclick: () => this.edit.deleteSelection(this.selection) })));
    return out;
  }

  // ================================================================= score panel
  _renderScorePanel() {
    const sc = this._doc.score;
    if (!sc) return;
    $('score-title').value = sc.title;
    $('meter').value = `${sc.meter[0]}/${sc.meter[1]}`;
    $('bars').value = Math.round(sc.length / ticksPerBar(sc.meter));
    $('bpm').value = sc.bpm;
    $('key-tonic').value = String(sc.key.tonic);
    $('key-mode').value = sc.key.mode;
    this._renderParts();
    const r = this._doc.report;
    $('build-report').textContent = this._doc.scoreChanged || !r ? 'Edit the score, then build: the planets, orbits and strings are designed to play it exactly.'
      : `Built: ${r.planets} planet${r.planets === 1 ? '' : 's'}, ${r.strings} string${r.strings === 1 ? '' : 's'} for ${r.notes} note${r.notes === 1 ? '' : 's'}, checked against the score.`;
  }

  _renderParts() {
    const sc = this._doc.score;
    const box = $('parts');
    if (!sc) return;
    const active = this.activePart();
    const focusId = document.activeElement && box.contains(document.activeElement) ? document.activeElement.id : null;
    box.replaceChildren();
    sc.parts.forEach((part, i) => {
      const radio = el('input', { type: 'radio', name: 'active-part', id: `part-radio-${i}`, checked: i === active, 'aria-label': `Write in ${part.name}` });
      radio.addEventListener('change', () => this.setActivePart(i));
      const sw = el('span', { class: 'swatch', style: `background:${partColor(i)}` });
      const name = el('input', { type: 'text', id: `part-name-${i}`, value: part.name, maxlength: '40', 'aria-label': `Name of part ${i + 1}` });
      name.addEventListener('change', () => this.mutateScore('Rename part', (s) => { s.parts[i].name = name.value || `Part ${i + 1}`; }));
      const lvl = el('select', { id: `part-level-${i}`, 'aria-label': `Dynamic of ${part.name}` });
      for (const [k, v] of LEVELS) lvl.append(el('option', { value: String(v), text: k }));
      const nearest = LEVELS.reduce((a, b) => (Math.abs(b[1] - part.level) < Math.abs(a[1] - part.level) ? b : a));
      lvl.value = String(nearest[1]);
      lvl.addEventListener('change', () => this.mutateScore('Change dynamic', (s) => { s.parts[i].level = +lvl.value; }));
      const del = el('button', { type: 'button', class: 'icon', id: `part-del-${i}`, 'aria-label': `Remove ${part.name}`, title: `Remove ${part.name}`, text: '×', disabled: sc.parts.length === 1 });
      del.addEventListener('click', () => {
        this.mutateScore('Remove part', (s) => { s.parts.splice(i, 1); });
        this.activePartIndex = Math.max(0, Math.min(this.activePartIndex, this._doc.score.parts.length - 1));
        this._renderParts();
      });
      const count = el('span', { class: 'count', text: `${part.notes.length}` , title: 'Notes in this part' });
      box.append(el('div', { class: 'part' + (i === active ? ' active' : '') }, el('label', { class: 'pick', for: `part-radio-${i}` }, radio, sw), name, lvl, count, del));
    });
    if (focusId && $(focusId)) $(focusId).focus();
  }

  async build() {
    const sc = this._doc.score;
    if (!sc) return;
    if (!scoreEvents(sc).length) { this.status('Add some notes first.'); return; }
    const count = new Set(scoreEvents(sc).map((e) => e.t * 128 + e.p)).size;
    $('build').disabled = true;
    $('build-report').textContent = 'Designing orbits and strings…';
    this.status(count > DENSE ? `Designing orbits and strings for ${count} notes. This is a dense score, so it may take a few seconds and some notes may not fit.` : 'Designing orbits and strings…');
    try {
      const { doc, report } = await this._compile(cloneScore(sc), { tuning: { ...this._doc.tuning, tonic: sc.key.tonic }, sound: this._doc.sound });
      doc.sound = { ...this._doc.sound };
      doc.built = true;
      doc.scoreChanged = false;
      doc.tempo = { bpm: sc.bpm, beatsPerBar: sc.meter[0], beatUnit: sc.meter[1] };
      doc.dynamics = { ...this._doc.dynamics, mode: 'kepler' };
      const wasPlaying = this.transport.playing;
      this.loadDoc(doc, { label: 'Build harp' });
      if (report.failures.length || !report.verification.ok) {
        this.status(`Built, but ${report.failures.length || report.verification.missing.length} note(s) could not be given a string; the score is too dense here.`);
      } else {
        this.status(`Built: ${report.planets} planets and ${report.strings} strings play ${report.notes} notes exactly.`);
      }
      this.setView('harp');
      if (wasPlaying) this.transport.seek(0);
    } catch (err) {
      this.status('Could not build: ' + err.message);
    } finally {
      $('build').disabled = false;
      this._renderScorePanel();
    }
  }

  // Compile in a worker when possible, so that the page stays responsive.
  _compile(score, opts) {
    if (!WORKER_SOURCE || typeof Worker === 'undefined') return Promise.resolve(compileScore(score, opts));
    if (!this._worker) {
      this._worker = new Worker(URL.createObjectURL(new Blob([WORKER_SOURCE], { type: 'text/javascript' })));
      this._jobs = new Map();
      this._worker.onmessage = (e) => {
        const job = this._jobs.get(e.data.id);
        this._jobs.delete(e.data.id);
        if (!job) return;
        if (e.data.error) job.reject(new Error(e.data.error)); else job.resolve(e.data.result);
      };
      this._worker.onerror = (e) => { for (const j of this._jobs.values()) j.reject(new Error(e.message || 'worker failed')); this._jobs.clear(); this._worker = null; };
    }
    const id = (this._jobId = (this._jobId || 0) + 1);
    return new Promise((resolve, reject) => { this._jobs.set(id, { resolve, reject }); this._worker.postMessage({ id, score, opts }); });
  }

  // ================================================================= files
  async openFile(file) {
    const name = file.name.toLowerCase();
    try {
      if (name.endsWith('.mid') || name.endsWith('.midi')) {
        const score = readMidi(await file.arrayBuffer(), { name: file.name.replace(/\.midi?$/i, '') });
        this._loadScore(score, 'Open MIDI');
      } else if (name.endsWith('.abc') || name.endsWith('.txt')) {
        this._loadScore(parseABC(await file.text()), 'Open ABC');
      } else {
        const doc = normaliseDoc(JSON.parse(await file.text()));
        this.loadDoc(doc, { label: 'Open file' });
        this.status(`Opened ${file.name}`);
      }
    } catch (err) {
      this.status(`Could not open ${file.name}: ${err.message}`);
    }
  }

  _loadScore(score, label) {
    const d = emptyDoc();
    d.title = score.title;
    d.score = score;
    d.tuning.tonic = score.key.tonic;
    d.tempo = { bpm: score.bpm, beatsPerBar: score.meter[0], beatUnit: score.meter[1] };
    d.scoreChanged = true;
    this.loadDoc(d, { label });
    this.setView('score');
    this.build();
  }

  save() {
    const blob = new Blob([JSON.stringify(serialise(this._doc), null, 1)], { type: 'application/json' });
    download(blob, `${slug(this._doc.score?.title || this._doc.title)}.harp.json`);
    this.status(EMBEDDED ? 'Saving… if nothing downloads, this viewer blocks downloads: open the page in its own tab.' : 'Saved a copy to your downloads.');
  }

  async share() {
    let hash;
    if (this.presetId) hash = `#piece=${this.presetId}`;
    else hash = '#h=' + (await encodeLink(serialise(this._doc)));
    const url = location.href.split('#')[0] + hash;
    this._ownHash = hash;
    history.replaceState(null, '', hash);
    try {
      await navigator.clipboard.writeText(url);
      this.status(url.length > 8000 ? 'Link copied (it is long; saving a file may be easier to share).' : 'Link copied.');
    } catch {
      this.status('Copy this link from the address bar.');
    }
  }

  async exportAudio() {
    const d = this._doc;
    await this.engine.init().catch(() => {});
    const btn = $('export-wav');
    btn.disabled = true;
    try {
      const rate = this.transport.rate;
      const looped = d.dynamics.mode === 'kepler' && d.score && d.built;
      const L = looped ? loopSeconds(d.score) : 40;
      const tail = looped ? 10 : 6;
      const dyn = new Dynamics(d);
      const startU = looped ? -tail * rate : 0;
      const evs = [];
      if (looped) {
        // steady state: include the previous loop's ringing notes, keep the last L seconds
        dyn.events(0, L, evs);
        const shifted = [];
        for (const e of evs) { shifted.push(e); if (e.u >= L - tail * rate) shifted.push({ ...e, u: e.u - L }); }
        evs.length = 0; evs.push(...shifted.filter((e) => e.u >= startU));
      } else {
        for (let u = 0; u < L * rate; u += 0.5) dyn.events(u, Math.min(u + 0.5, L * rate), evs);
      }
      const offset = looped ? tail : 0;
      const items = evs.map((e) => { const r = this._resolveHarp(e); return r && { ...r, when: e.u / rate + offset }; }).filter(Boolean);
      const duration = (looped ? L / rate + tail : L + tail);
      this.status('Rendering audio…');
      const buf = await renderOffline({ events: items, duration, settings: { ...this.engine.settings, volume: 0.8 }, sampleRate: 48000, onProgress: (f) => this.status(`Rendering audio… ${Math.round(f * 100)}%`) });
      const wav = encodeWav(buf, looped ? tail : 0, looped ? L / rate : null);
      download(wav, `${slug(d.score?.title || d.title)}.wav`);
      this.status(looped ? 'Exported one loop as a WAV file; it repeats seamlessly.' : 'Exported 40 seconds as a WAV file.');
    } catch (err) {
      this.status('Audio export failed: ' + err.message);
    } finally {
      btn.disabled = false;
    }
  }

  exportMidi() {
    const d = this._doc;
    let score = d.score;
    if (!score || !d.built || d.scoreChanged) score = this._harpToScore();
    download(new Blob([writeMidi(score)], { type: 'audio/midi' }), `${slug(score.title)}.mid`);
    this.status(d.score && d.built && !d.scoreChanged ? 'Exported the score as MIDI.' : 'Exported 32 bars of what the harp plays as MIDI.');
  }

  // Transcribe what the instrument plays (32 bars at the reference tempo) into a score.
  _harpToScore() {
    const d = this._doc;
    const bpm = d.score ? d.score.bpm : d.tempo.bpm;
    const meter = d.score ? d.score.meter : [d.tempo.beatsPerBar, d.tempo.beatUnit];
    const sc = createScore({ title: d.score?.title || d.title, meter, bpm, bars: 32, parts: [] });
    const spt = 60 / (bpm * TPQ);
    const dyn = new Dynamics(d);
    const evs = [];
    for (let u = 0; u < sc.length * spt; u += 0.5) dyn.events(u, Math.min(u + 0.5, sc.length * spt), evs);
    const parts = new Map();
    for (const e of evs) {
      const p = d.planets[e.planet], s = d.strings[e.string];
      const k = p.part || 0;
      if (!parts.has(k)) parts.set(k, { name: d.score?.parts[k]?.name || `Planets ${k + 1}`, level: 1, notes: [] });
      parts.get(k).notes.push({ t: Math.round(e.u / spt), d: TPQ / 2, p: s.note ?? 60 });
    }
    sc.parts = [...parts.values()];
    if (!sc.parts.length) sc.parts.push({ name: 'Empty', level: 1, notes: [] });
    return sortNotes(sc);
  }

  // ================================================================= status
  status(msg) {
    const s = $('status');
    s.textContent = msg;
    s.classList.add('visible');
    clearTimeout(this._statusTimer);
    this._statusTimer = setTimeout(() => s.classList.remove('visible'), 4500);
  }

  // ================================================================= presets
  loadPreset(id, opts = {}) {
    const sp = SCORES.find((p) => p.id === id);
    if (sp) {
      let doc;
      if (PRECOMPILED && PRECOMPILED[id]) doc = cloneDoc(PRECOMPILED[id]);
      else { const score = parseABC(sp.abc); doc = compileScore(score, { tuning: { system: 'equal', a4: 440, tonic: score.key.tonic } }).doc; }
      const score = doc.score;
      doc.built = true;
      doc.scoreChanged = false;
      doc.tempo = { bpm: score.bpm, beatsPerBar: score.meter[0], beatUnit: score.meter[1] };
      doc.sound = { reverb: 0.3, mobility: DEFAULT_MOBILITY };
      this.loadDoc(doc, { label: opts.label ?? 'Open piece', keepHistory: opts.keepHistory ?? true, presetId: id });
      return;
    }
    const sys = SYSTEMS.find((p) => p.id === id);
    if (sys) {
      const doc = sys.build();
      this.loadDoc(doc, { label: opts.label ?? 'Open piece', keepHistory: opts.keepHistory ?? true, presetId: id });
      $('piece-note').textContent = doc.note || '';
      $('piece-note').hidden = false;
    }
  }

  // A link opened in a tab that already shows the instrument.
  async _loadFromHash() {
    const h = location.hash;
    if (h === this._ownHash) return;
    try {
      if (h.startsWith('#piece=')) { const id = decodeURIComponent(h.slice(7)); if (id !== this.presetId) this.loadPreset(id); }
      else if (h.startsWith('#h=')) this.loadDoc(normaliseDoc(await decodeLink(h.slice(3))), { label: 'Open link' });
    } catch {
      this.status('The link could not be read.');
    }
  }

  async _loadInitial() {
    const h = location.hash;
    try {
      if (h.startsWith('#piece=')) { this.loadPreset(decodeURIComponent(h.slice(7)), { keepHistory: false, label: null }); }
      else if (h.startsWith('#h=')) { this.loadDoc(normaliseDoc(await decodeLink(h.slice(3))), { keepHistory: false }); }
      else {
        let saved = null;
        try { saved = localStorage.getItem(AUTOSAVE_KEY); } catch { /* unavailable */ }
        const parsed = (() => { try { return saved ? JSON.parse(saved) : null; } catch { return null; } })();
        if (parsed && parsed.preset) this.loadPreset(String(parsed.preset), { keepHistory: false, label: null });
        else if (parsed) {
          try { this.loadDoc(normaliseDoc(parsed), { keepHistory: false }); this.status('Your last instrument has been restored. Choose a piece to start afresh.'); }
          catch { this.loadPreset(DEFAULT_PIECE, { keepHistory: false, label: null }); }
        } else this.loadPreset(DEFAULT_PIECE, { keepHistory: false, label: null });
      }
    } catch (err) {
      this.loadPreset(DEFAULT_PIECE, { keepHistory: false, label: null });
      this.status('The link could not be read, so the default piece is shown.');
    }
    if (!this._doc) this.loadPreset(DEFAULT_PIECE, { keepHistory: false, label: null });
    this._resize();
  }

  // Christmas decorations: on from 1 December to Twelfth Night unless the
  // visitor has chosen otherwise; the choice is remembered.
  _initDecorations() {
    let stored = null;
    try { stored = localStorage.getItem(FESTIVE_KEY); } catch { /* unavailable */ }
    const on = stored === null ? christmasSeason() : stored === '1';
    $('opt-festive').checked = on;
    this.harpView.setFestive(on);
  }

  // ================================================================= UI wiring
  _buildStatic() {
    const lib = $('library');
    lib.append(el('option', { value: '', text: 'Your instrument', disabled: true }));
    const group = (label, list) => { const g = el('optgroup', { label }); for (const p of list) g.append(el('option', { value: p.id, text: `${p.title} · ${p.short}` })); return g; };
    const pieces = group('Pieces', SCORES.filter((p) => !p.group));
    const christmas = group('Christmas', SCORES.filter((p) => p.group === 'christmas'));
    const physics = group('Physics', SYSTEMS);
    if (christmasSeason()) lib.append(christmas, pieces, physics); else lib.append(pieces, christmas, physics);
    for (const sel of [$('key-tonic'), $('tuning-tonic')]) KEY_NAMES.forEach((n, i) => sel.append(el('option', { value: String(i), text: n })));
  }

  _bindUI() {
    $('tab-harp').addEventListener('click', () => this.setView('harp'));
    $('tab-score').addEventListener('click', () => this.setView('score'));
    for (const t of [$('tab-harp'), $('tab-score')]) t.addEventListener('keydown', (e) => {
      if (e.key === 'ArrowRight' || e.key === 'ArrowLeft') { const next = this.viewName === 'harp' ? 'score' : 'harp'; this.setView(next); $(`tab-${next}`).focus(); e.preventDefault(); }
    });
    $('tool-group').addEventListener('click', (e) => { const b = e.target.closest('button[data-tool]'); if (b) this.setTool(b.dataset.tool); });
    $('fit').addEventListener('click', () => this.harpView.fit());
    $('undo').addEventListener('click', () => this.undo());
    $('redo').addEventListener('click', () => this.redo());
    $('rebuild').addEventListener('click', () => this.build());
    $('play').addEventListener('click', () => this.togglePlay());
    $('restart').addEventListener('click', () => this.restart());
    $('tempo').addEventListener('input', () => this.setRate(+$('tempo').value));
    $('tempo').addEventListener('dblclick', () => { $('tempo').value = 0; this.setRate(0); });
    $('volume').addEventListener('input', () => {
      const v = +$('volume').value;
      this.engine.setSettings({ volume: v });
      $('volume-out').textContent = `${Math.round(v * 100)}%`;
    });
    $('grid').addEventListener('change', () => { this.scoreView.grid = +$('grid').value; this.requestFrame(); });
    $('zoom-in').addEventListener('click', () => this.scoreView.zoom(1.3));
    $('zoom-out').addEventListener('click', () => this.scoreView.zoom(1 / 1.3));

    $('library').addEventListener('change', () => { const id = $('library').value; if (id) { this.loadPreset(id); if (this.viewName === 'score' && !this._doc.score) this.setView('harp'); } });
    $('new').addEventListener('click', () => {
      const d = emptyDoc();
      d.score = createScore({ title: 'Untitled', bars: 4, bpm: 90, parts: [{ name: 'Melody', level: 1, notes: [] }, { name: 'Bass', level: 1, notes: [] }] });
      d.scoreChanged = true;
      this.loadDoc(d, { label: 'New' });
      this.status('New instrument. Draw planets and strings, or write a score and build it.');
    });
    $('open').addEventListener('click', () => $('file-input').click());
    $('file-input').addEventListener('change', () => { const f = $('file-input').files[0]; if (f) this.openFile(f); $('file-input').value = ''; });
    $('save').addEventListener('click', () => this.save());
    $('share').addEventListener('click', () => this.share());
    $('export-wav').addEventListener('click', () => this.exportAudio());
    $('export-midi').addEventListener('click', () => this.exportMidi());

    // score panel
    $('add-part').addEventListener('click', () => {
      this.mutateScore('Add part', (s) => { s.parts.push({ name: `Part ${s.parts.length + 1}`, level: 1, notes: [] }); });
      this.activePartIndex = this._doc.score.parts.length - 1;
      this._renderParts();
    });
    $('score-title').addEventListener('change', () => this.mutateScore('Rename', (s) => { s.title = $('score-title').value || 'Untitled'; }));
    $('meter').addEventListener('change', () => {
      const [n, dd] = $('meter').value.split('/').map(Number);
      this.mutateScore('Change metre', (s) => {
        const bars = Math.round(s.length / ticksPerBar(s.meter));
        s.meter = [n, dd];
        s.length = bars * ticksPerBar(s.meter);
      });
      this.scoreView.layout();
    });
    $('bars').addEventListener('change', () => {
      const b = Math.max(1, Math.min(64, Math.round(+$('bars').value || 1)));
      this.mutateScore('Change length', (s) => { s.length = b * ticksPerBar(s.meter); for (const p of s.parts) p.notes = p.notes.filter((x) => x.t < s.length); });
      this.scoreView.layout();
    });
    $('bpm').addEventListener('change', () => {
      const v = Math.max(20, Math.min(300, Math.round(+$('bpm').value || 90)));
      this.mutateScore('Change tempo', (s) => { s.bpm = v; });
    });
    $('key-tonic').addEventListener('change', () => this.mutateScore('Change key', (s) => { s.key.tonic = +$('key-tonic').value; }));
    $('key-mode').addEventListener('change', () => this.mutateScore('Change key', (s) => { s.key.mode = $('key-mode').value; }));
    $('build').addEventListener('click', () => this.build());
    $('import-abc').addEventListener('click', () => { $('abc-error').textContent = ''; $('abc-dialog').showModal(); $('abc-text').focus(); });
    $('abc-dialog').addEventListener('close', () => {
      if ($('abc-dialog').returnValue !== 'ok') return;
      try { this._loadScore(parseABC($('abc-text').value), 'Import ABC'); }
      catch (err) { $('abc-error').textContent = err.message; $('abc-dialog').showModal(); }
    });

    // settings
    $('mode').addEventListener('change', () => {
      const v = $('mode').value;
      this.mutate('Change motion', (d) => {
        if (v === 'kepler' || v === 'nbody') d.dynamics.mode = v;
        else { d.dynamics.mode = 'spiral'; d.dynamics.law = v; }
        if (v === 'nbody' && d.planets.every((p) => p.massRatio < 1e-6)) for (const p of d.planets) p.massRatio = 1e-3;
      });
      this.restart();
    });
    $('timescale').addEventListener('input', () => { $('timescale-out').textContent = `${Math.round(10 ** +$('timescale').value)} s`; });
    $('timescale').addEventListener('change', () => { this.mutate('Change timescale', (d) => { d.dynamics.timescale = 10 ** +$('timescale').value; }); this.restart(); });
    $('direction').addEventListener('change', () => { this.mutate('Change direction', (d) => { d.dynamics.direction = +$('direction').value; }); this.restart(); });
    $('massratio').addEventListener('input', () => { $('massratio-out').textContent = `${sci(10 ** +$('massratio').value, 1)} of the star`; });
    $('massratio').addEventListener('change', () => { this.mutate('Change masses', (d) => { for (const p of d.planets) p.massRatio = 10 ** +$('massratio').value; }); this.restart(); });
    const retune = (label, fn) => { this.mutate(label, (d) => { fn(d); retuneAll(d); }); this.virtualStrings.clear(); this.engine.cache.clear(); };
    $('temperament').addEventListener('change', () => retune('Change temperament', (d) => { d.tuning.system = $('temperament').value; }));
    $('tuning-tonic').addEventListener('change', () => retune('Change tonic', (d) => { d.tuning.tonic = +$('tuning-tonic').value; }));
    $('a4').addEventListener('change', () => { const v = +$('a4').value; if (v >= 380 && v <= 500) retune('Change pitch standard', (d) => { d.tuning.a4 = v; }); });
    $('reverb').addEventListener('input', () => {
      this._doc.sound.reverb = +$('reverb').value;
      this.engine.setSettings({ reverb: this._doc.sound.reverb });
      $('reverb-out').textContent = `${Math.round(this._doc.sound.reverb * 100)}%`;
    });
    $('sustain').addEventListener('input', () => { $('sustain-out').textContent = `middle C ${fmt(this._ringTime(DEFAULT_MOBILITY * 10 ** -$('sustain').value), 1)} s`; });
    $('sustain').addEventListener('change', () => {
      const mob = DEFAULT_MOBILITY * 10 ** -$('sustain').value;
      this._doc.sound.mobility = mob;
      this.engine.setSettings({ mobility: mob });
      this._prepareSounds();
      this._syncSettings();
    });
    $('opt-labels').addEventListener('change', () => { this.harpView.options.labels = $('opt-labels').checked; this.harpView.modelChanged(); });
    $('opt-trails').addEventListener('change', () => { this.harpView.options.trails = $('opt-trails').checked; this.requestFrame(); });
    $('opt-festive').addEventListener('change', () => {
      const on = $('opt-festive').checked;
      this.harpView.setFestive(on);
      try { localStorage.setItem(FESTIVE_KEY, on ? '1' : '0'); } catch { /* unavailable */ }
    });
    $('opt-snap').addEventListener('change', () => { this.options.snap = $('opt-snap').checked; });

    document.addEventListener('keydown', (e) => this._key(e));
    const warm = () => {
      document.removeEventListener('pointerdown', warm, true);
      document.removeEventListener('keydown', warm, true);
      this.engine.init().then(() => this._prepareSounds()).catch(() => {});
    };
    document.addEventListener('pointerdown', warm, true);
    document.addEventListener('keydown', warm, true);
    document.addEventListener('visibilitychange', () => this.transport.tick());
    window.addEventListener('hashchange', () => this._loadFromHash());
  }

  setTool(tool) {
    this.harpView.setTool(tool);
    for (const b of $('tool-group').querySelectorAll('button')) b.setAttribute('aria-pressed', String(b.dataset.tool === tool));
  }

  _key(e) {
    const t = e.target;
    const typing = t && (t.tagName === 'INPUT' && !['range', 'checkbox', 'radio', 'button'].includes(t.type) || t.tagName === 'TEXTAREA' || t.tagName === 'SELECT' || t.isContentEditable);
    if ($('abc-dialog').open) return;
    const mod = e.ctrlKey || e.metaKey;
    if (mod && (e.key === 'z' || e.key === 'Z')) { if (typing) return; e.preventDefault(); if (e.shiftKey) this.redo(); else this.undo(); return; }
    if (mod && (e.key === 'y' || e.key === 'Y')) { if (typing) return; e.preventDefault(); this.redo(); return; }
    if (typing || mod || e.altKey) return;
    const harp = this.viewName === 'harp';
    switch (e.key) {
      case ' ':
        if (t.tagName === 'BUTTON') return;
        e.preventDefault(); this.togglePlay(); break;
      case 'r': case 'R': this.restart(); break;
      case 'f': case 'F': if (harp) this.harpView.fit(); break;
      case 'v': case 'V': if (harp) this.setTool('select'); break;
      case 'p': case 'P': if (harp) this.setTool('planet'); break;
      case 's': case 'S': if (harp) this.setTool('string'); break;
      case '[': if (harp) this.harpView.cycle(-1); break;
      case ']': if (harp) this.harpView.cycle(1); break;
      case 'Escape':
        if (harp) { this.setTool('select'); this.select(null); } else { this.scoreView.selected.clear(); this.requestFrame(); }
        break;
      case 'Delete': case 'Backspace':
        if (harp) { if (this.selection) { e.preventDefault(); this.edit.deleteSelection(this.selection); } }
        else if (this.scoreView.deleteSelected()) e.preventDefault();
        break;
      case 'ArrowUp': case 'ArrowDown': case 'ArrowLeft': case 'ArrowRight': {
        if (t.type === 'range') return;
        const dx = e.key === 'ArrowLeft' ? -1 : e.key === 'ArrowRight' ? 1 : 0;
        const dy = e.key === 'ArrowUp' ? 1 : e.key === 'ArrowDown' ? -1 : 0;
        if (!harp) { if (this.scoreView.moveSelected(dx, dy * (e.shiftKey ? 12 : 1))) e.preventDefault(); }
        else if (this.selection?.type === 'string') { e.preventDefault(); this.edit.nudge(this.selection, dx * 0.005, dy * 0.005); }
        break;
      }
      case 'a': case 'A': break;
      default: break;
    }
  }
}

function row(label, control, id) {
  return el('label', { class: 'field-row', for: id }, el('span', { text: label }), control);
}

export { PREROLL };
